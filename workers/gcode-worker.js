/* NEBULA CONTROL — High-Speed 3D Extrusion Ribbon G-code Worker v4 (CCW winding, exact arcs, chord accumulation) */
self.onmessage = async function(ev) {
  const { id, url, text, perfMode } = ev.data;
  try {
    let raw = text;
    if (!raw && url) {
      self.postMessage({ id, type: "progress", pct: 5, msg: "G-code indiriliyor..." });
      const res = await fetch(url);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const total = parseInt(res.headers.get("Content-Length") || "0", 10);
      if (res.body && res.body.getReader) {
        const reader = res.body.getReader();
        const chunks = [];
        let got = 0;
        let lastPct = 5;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          got += value.byteLength;
          if (total > 0) {
            const pct = Math.min(40, 5 + Math.round((got / total) * 35));
            if (pct - lastPct >= 5) {
              lastPct = pct;
              self.postMessage({ id, type: "progress", pct, msg: `İndiriliyor ${(got / 1048576).toFixed(1)} MB...` });
            }
          }
        }
        const merged = new Uint8Array(got);
        let off = 0;
        for (const c of chunks) { merged.set(c, off); off += c.byteLength; }
        chunks.length = 0;
        raw = new TextDecoder("utf-8").decode(merged);
      } else {
        raw = await res.text();
      }
    }
    if (!raw) throw new Error("Boş G-code dosyası");
    self.postMessage({ id, type: "progress", pct: 45, msg: "Ekstrüzyon yolları ayrıştırılıyor..." });
    const parsed = parseAndBuild3D(raw, !!perfMode, (pct, msg) => {
      self.postMessage({ id, type: "progress", pct, msg });
    });
    const transfers = [
      parsed.positions.buffer,
      parsed.normals.buffer,
      parsed.metaAttr.buffer,
      parsed.objAttr.buffer,
      parsed.flowAttr.buffer,
      parsed.indices.buffer,
      parsed.travelPositions.buffer,
      parsed.segPos.buffer,
      parsed.segLayers.buffer,
      parsed.segObjs.buffer,
      parsed.segFilePos.buffer,
      parsed.layerBounds.buffer
    ];
    self.postMessage({ id, type: "done", data: parsed }, transfers);
  } catch (err) {
    self.postMessage({ id, type: "error", error: err.message || String(err) });
  }
};

// Feature types: 0=default/perimeter, 1=outer wall, 2=inner wall, 3=infill, 4=support, 5=skirt/brim, 6=top/bottom
function classifyType(str) {
  const s = str.toLowerCase();
  if (s.includes("outer") || s.includes("external") || s.includes("wall-outer")) return 1;
  if (s.includes("inner") || s.includes("perimeter") || s.includes("wall-inner")) return 2;
  if (s.includes("support")) return 4;
  if (s.includes("skirt") || s.includes("brim") || s.includes("prime")) return 5;
  if (s.includes("top") || s.includes("bottom") || s.includes("solid")) return 6;
  if (s.includes("infill") || s.includes("fill")) return 3;
  return 0;
}

function countLines(text) {
  let n = 1, p = -1;
  while ((p = text.indexOf("\n", p + 1)) !== -1) n++;
  return n;
}

function parseAndBuild3D(text, perfMode, onPct) {
  const totalLines = countLines(text);
  const hasExplicitLayerTag = /;[ \t]*LAYER(?:_CHANGE|:)/.test(text);

  // Thin the retained path in order when the GPU budget is exhausted.
  const maxSegs = perfMode ? 80000 : 240000;
  let stride = 1, sourceSegment = 0, lastLayer = -1;
  const minSegLen = perfMode ? 0.65 : (totalLines > 400000 ? 0.45 : 0.18);
  const minSegSq = minSegLen * minSegLen;
  const arcStep = perfMode ? 1.2 : 0.65;

  let cap = Math.min(maxSegs, Math.max(16384, Math.floor(totalLines * 0.45)));
  let sPos = new Float32Array(cap * 6);
  let sLayer = new Uint32Array(cap);
  let sType = new Uint8Array(cap);
  let sSpeed = new Float32Array(cap);
  let sFlow = new Float32Array(cap);
  let sObj = new Uint16Array(cap);
  let sFilePos = new Uint32Array(cap);
  let segCount = 0;

  let tCap = Math.min(40000, Math.max(4096, Math.floor(totalLines * 0.08)));
  let tPos = new Float32Array(tCap * 6);
  let tCount = 0;

  function ensureCap() {
    if (segCount < cap) return;
    cap = Math.min(maxSegs, Math.floor(cap * 1.55) + 1024);
    const np = new Float32Array(cap * 6); np.set(sPos); sPos = np;
    const nl = new Uint32Array(cap); nl.set(sLayer); sLayer = nl;
    const nt = new Uint8Array(cap); nt.set(sType); sType = nt;
    const ns = new Float32Array(cap); ns.set(sSpeed); sSpeed = ns;
    const nfl = new Float32Array(cap); nfl.set(sFlow); sFlow = nfl;
    const no = new Uint16Array(cap); no.set(sObj); sObj = no;
    const nf = new Uint32Array(cap); nf.set(sFilePos); sFilePos = nf;
  }
  function pushTravel(ax, ay, az, bx, by, bz) {
    if (tCount >= 40000) return;
    if (tCount >= tCap) {
      tCap = Math.min(40000, Math.floor(tCap * 1.5) + 512);
      const nt = new Float32Array(tCap * 6); nt.set(tPos); tPos = nt;
    }
    const o = tCount * 6;
    tPos[o] = ax; tPos[o + 1] = az; tPos[o + 2] = -ay;
    tPos[o + 3] = bx; tPos[o + 4] = bz; tPos[o + 5] = -by;
    tCount++;
  }

  let absXYZ = true, absE = true;
  let x = 0, y = 0, z = 0, e = 0, f = 1500;
  let curLayer = 0, lastExtZ = -1;
  let curType = 0, curObjId = 0;
  const objMap = new Map();
  const objects = [];
  const zSamples = [];

  function getObj(name) {
    if (!name) return 0;
    if (objMap.has(name)) return objMap.get(name);
    const id = objects.length + 1;
    objMap.set(name, id);
    objects.push({ id, name, minX: 1e9, minY: 1e9, minZ: 1e9, maxX: -1e9, maxY: -1e9, maxZ: -1e9 });
    return id;
  }

  const meta = {
    filamentType: "", layerHeight: 0, totalLayers: 0, estTimeStr: "", filamentUsed: "",
    maxSpeed: 0, minSpeed: 1e9, maxFlow: 0, truncated: false,
    bounds: { minX: 1e9, minY: 1e9, minZ: 1e9, maxX: -1e9, maxY: -1e9, maxZ: -1e9 }
  };

  function pushExtSegment(ax, ay, az, bx, by, bz, flowMm3s = 0) {
    if (!hasExplicitLayerTag) {
      if (bz > lastExtZ + 0.04) { curLayer++; lastExtZ = bz; }
      else if (curLayer === 0) { curLayer = 1; lastExtZ = bz; }
    }
    if (zSamples.length < 3 && bz > 0 && (zSamples.length === 0 || Math.abs(bz - zSamples[zSamples.length - 1]) > 0.04)) zSamples.push(bz);

    const isPurge = hasExplicitLayerTag ? curLayer === 0 : (curLayer <= 1 && ((ax < 8 && bx < 8) || (ay < 8 && by < 8)));
    if (!isPurge) {
      const b = meta.bounds;
      if (ax < b.minX) b.minX = ax; if (bx < b.minX) b.minX = bx;
      if (ax > b.maxX) b.maxX = ax; if (bx > b.maxX) b.maxX = bx;
      if (ay < b.minY) b.minY = ay; if (by < b.minY) b.minY = by;
      if (ay > b.maxY) b.maxY = ay; if (by > b.maxY) b.maxY = by;
      if (az < b.minZ) b.minZ = az; if (bz < b.minZ) b.minZ = bz;
      if (az > b.maxZ) b.maxZ = az; if (bz > b.maxZ) b.maxZ = bz;
    }

    const firstInLayer = lastLayer !== curLayer;
    lastLayer = curLayer;
    if (sourceSegment++ % stride && !firstInLayer) return;
    if (segCount >= maxSegs) {
      meta.truncated = true;
      stride *= 2;
      let dst = 0;
      for (let j=0; j<segCount; j++) {
        if (j % 2 && sLayer[j] === sLayer[j-1]) continue;
        sPos.copyWithin(dst*6, j*6, j*6+6);
        sLayer[dst]=sLayer[j]; sType[dst]=sType[j];
        sSpeed[dst]=sSpeed[j]; sFlow[dst]=sFlow[j]; sObj[dst]=sObj[j]; sFilePos[dst]=sFilePos[j]; dst++;
      }
      segCount = dst;
      if (dst >= maxSegs) return;
    }
    ensureCap();
    const o = segCount * 6;
    sPos[o] = ax; sPos[o + 1] = az; sPos[o + 2] = -ay;
    sPos[o + 3] = bx; sPos[o + 4] = bz; sPos[o + 5] = -by;
    sLayer[segCount] = curLayer;
    sType[segCount] = curType;
    const spd = f / 60.0;
    sSpeed[segCount] = spd;
    sFlow[segCount] = flowMm3s;
    if (flowMm3s > meta.maxFlow && flowMm3s < 60) meta.maxFlow = flowMm3s;
    if (spd > 0) {
      if (spd > meta.maxSpeed) meta.maxSpeed = spd;
      if (spd < meta.minSpeed) meta.minSpeed = spd;
    }
    sObj[segCount] = curObjId;
    sFilePos[segCount] = curLineBytePos;
    if (curObjId > 0) {
      const ob = objects[curObjId - 1];
      if (ax < ob.minX) ob.minX = ax; if (bx < ob.minX) ob.minX = bx;
      if (ax > ob.maxX) ob.maxX = ax; if (bx > ob.maxX) ob.maxX = bx;
      if (ay < ob.minY) ob.minY = ay; if (by < ob.minY) ob.minY = by;
      if (ay > ob.maxY) ob.maxY = ay; if (by > ob.maxY) ob.maxY = by;
      if (az < ob.minZ) ob.minZ = az; if (bz < ob.minZ) ob.minZ = bz;
      if (az > ob.maxZ) ob.maxZ = az; if (bz > ob.maxZ) ob.maxZ = bz;
    }
    segCount++;
  }

  // Chord accumulation: short consecutive extrusions are merged instead of dropped
  let hasAnchor = false, anX = 0, anY = 0, anZ = 0;
  function flushAnchor() {
    if (hasAnchor) {
      const dx = x - anX, dy = y - anY, dz = z - anZ;
      if (dx * dx + dy * dy + dz * dz > 1e-6) pushExtSegment(anX, anY, anZ, x, y, z);
      hasAnchor = false;
    }
  }

  let inThumb = false;
  let pos = 0, lineNo = 0;
  let bytePos = (text.length > 0 && text.charCodeAt(0) === 0xFEFF) ? 3 : 0;
  let curLineBytePos = 0;
  const len = text.length;
  const strideCheck = Math.max(2000, Math.floor(totalLines / 15));

  while (pos < len) {
    let nl = text.indexOf("\n", pos);
    if (nl === -1) nl = len;
    curLineBytePos = bytePos;
    let lineBytes = nl < len ? 1 : 0;
    for (let bi = pos; bi < nl; bi++) {
      const cc = text.charCodeAt(bi);
      if (cc < 0x80) lineBytes += 1;
      else if (cc < 0x800) lineBytes += 2;
      else if (cc >= 0xD800 && cc <= 0xDBFF) { lineBytes += 4; bi++; }
      else lineBytes += 3;
    }
    bytePos += lineBytes;
    let line = text.substring(pos, nl);
    pos = nl + 1;
    lineNo++;
    if (lineNo % strideCheck === 0 && onPct) onPct(45 + Math.round((pos / len) * 35), "Katmanlar ayrıştırılıyor...");
    if (!line) continue;
    if (line.charCodeAt(line.length - 1) === 13) line = line.slice(0, -1);
    if (!line) continue;

    const semi = line.indexOf(";");
    if (semi !== -1) {
      const cmt = line.slice(semi + 1).trim();
      const cl = cmt.toLowerCase();
      if (cl.startsWith("thumbnail begin")) inThumb = true;
      else if (cl.startsWith("thumbnail end")) inThumb = false;

      if (cmt.startsWith("TYPE:")) {
        flushAnchor();
        curType = classifyType(cmt.slice(5));
      } else if (cmt.startsWith("MESH:")) {
        flushAnchor();
        const mn = cmt.slice(5).trim();
        if (mn && mn !== "NONMESH") curObjId = getObj(mn);
        else if (mn === "NONMESH") curObjId = 0;
      } else if (cmt.startsWith("LAYER:")) {
        flushAnchor();
        const lv = parseInt(cmt.slice(6).trim(), 10);
        if (!Number.isNaN(lv) && lv >= 0) curLayer = lv + 1;
      } else if (cmt.startsWith("LAYER_CHANGE")) {
        flushAnchor();
        curLayer++;
      } else if (!inThumb && cmt.length < 220 && (lineNo <= 600 || lineNo > totalLines - 800)) {
        const low = cl;
        if (!meta.filamentType && low.includes("filament_type")) {
          const m = cmt.match(/[:=]\s*([A-Za-z0-9+_ -]+)/);
          if (m) meta.filamentType = m[1].trim().split(";")[0];
        } else if (!meta.layerHeight && low.includes("layer_height") && !low.includes("first") && !low.includes("initial")) {
          const m = cmt.match(/[:=]\s*(\d+(?:\.\d+)?)/);
          if (m) meta.layerHeight = parseFloat(m[1]);
        } else if (!meta.totalLayers && (low.includes("total layer") || low.includes("layer_count") || low.includes("totallayer"))) {
          const m = cmt.match(/[:=]\s*(\d+)/);
          if (m) meta.totalLayers = parseInt(m[1], 10);
        } else if (!meta.estTimeStr && low.includes("estimated printing time")) {
          const m = cmt.match(/[:=]\s*(.+)$/);
          if (m) meta.estTimeStr = m[1].trim();
        } else if (!meta.filamentUsed && (low.includes("filament used [g]") || low.includes("filament used [mm]"))) {
          const m = cmt.match(/[:=]\s*(.+)$/);
          if (m) meta.filamentUsed = m[1].trim();
        }
      }
      line = line.slice(0, semi);
    }

    line = line.trim();
    if (!line) continue;

    if (line.startsWith("EXCLUDE_OBJECT_START")) {
      flushAnchor();
      const m = line.match(/NAME=(?:"([^"]+)"|'([^']+)'|(\S+))/);
      if (m) curObjId = getObj(m[1] || m[2] || m[3]);
      continue;
    }
    if (line.startsWith("EXCLUDE_OBJECT_END")) {
      flushAnchor();
      curObjId = 0;
      continue;
    }

    // Split command / args on first whitespace (space or tab)
    let sp = -1;
    for (let k = 0; k < line.length; k++) { if (line.charCodeAt(k) <= 32) { sp = k; break; } }
    let cmd = (sp === -1 ? line : line.slice(0, sp)).toUpperCase();
    if (cmd.charCodeAt(0) === 71 && cmd.length > 2) { // G00/G01/G02/G03 -> G0..G3
      const gn = parseInt(cmd.slice(1), 10);
      if (!Number.isNaN(gn)) cmd = "G" + gn;
    }

    if (cmd === "G90") { absXYZ = true; continue; }
    if (cmd === "G91") { absXYZ = false; continue; }
    if (cmd === "M82") { absE = true; continue; }
    if (cmd === "M83") { absE = false; continue; }
    if (cmd === "G92") {
      flushAnchor();
      const parts = line.slice(sp + 1).split(/\s+/);
      for (const p of parts) {
        const ax = p[0]; const v = parseFloat(p.slice(1));
        if (Number.isNaN(v)) continue;
        if (ax === "X" || ax === "x") x = v;
        else if (ax === "Y" || ax === "y") y = v;
        else if (ax === "Z" || ax === "z") z = v;
        else if (ax === "E" || ax === "e") e = v;
      }
      continue;
    }
    if (cmd !== "G0" && cmd !== "G1" && cmd !== "G2" && cmd !== "G3") continue;

    let nx = x, ny = y, nz = z, ne = e, hasE = false;
    let arcI = 0, arcJ = 0, hasIJ = false, arcR = 0, hasR = false;
    if (sp !== -1) {
      const parts = line.slice(sp + 1).split(/\s+/);
      for (let k = 0; k < parts.length; k++) {
        const p = parts[k];
        if (!p) continue;
        const ax = p.charCodeAt(0);
        const v = parseFloat(p.slice(1));
        if (!Number.isFinite(v)) continue;
        if (ax === 88 || ax === 120) nx = absXYZ ? v : x + v;
        else if (ax === 89 || ax === 121) ny = absXYZ ? v : y + v;
        else if (ax === 90 || ax === 122) nz = absXYZ ? v : z + v;
        else if (ax === 69 || ax === 101) { ne = absE ? v : e + v; hasE = true; }
        else if (ax === 70 || ax === 102) f = Math.max(0, v);
        else if (ax === 73 || ax === 105) { arcI = v; hasIJ = true; }
        else if (ax === 74 || ax === 106) { arcJ = v; hasIJ = true; }
        else if (ax === 82 || ax === 114) { arcR = v; hasR = true; }
      }
    }

    const dE = hasE ? (ne - e) : 0;

    // ---- G2 / G3 circular arcs (I/J or R) ----
    if ((cmd === "G2" || cmd === "G3") && (hasIJ || hasR)) {
      flushAnchor();
      let cx, cy;
      const chord = Math.hypot(nx - x, ny - y);
      if (hasIJ) { cx = x + arcI; cy = y + arcJ; }
      else {
        const R = Math.abs(arcR);
        const half = chord / 2;
        const h = Math.sqrt(Math.max(0, R * R - half * half));
        if (chord < 1e-6) { cx = x; cy = y; }
        else {
          const mx = (x + nx) / 2, my = (y + ny) / 2;
          const lx = -(ny - y) / chord, ly = (nx - x) / chord; // left of chord direction
          let sgn = (cmd === "G3") ? 1 : -1;
          if (arcR < 0) sgn = -sgn;
          cx = mx + lx * h * sgn; cy = my + ly * h * sgn;
        }
      }
      const r = Math.hypot(x - cx, y - cy);
      if (r > 0.01 && dE > 0.00001) {
        const a0 = Math.atan2(y - cy, x - cx);
        const a1 = Math.atan2(ny - cy, nx - cx);
        let da = a1 - a0;
        const TWO_PI = Math.PI * 2;
        if (cmd === "G2") { while (da > 0) da -= TWO_PI; if (chord < 1e-4 && da > -1e-9) da = -TWO_PI; }
        else { while (da < 0) da += TWO_PI; if (chord < 1e-4 && da < 1e-9) da = TWO_PI; }
        const arcLen = Math.abs(da) * r;
        const steps = Math.max(2, Math.min(96, Math.ceil(arcLen / arcStep)));
        let px0 = x, py0 = y, pz0 = z;
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          const ang = a0 + da * t;
          const px1 = (s === steps) ? nx : (cx + r * Math.cos(ang));
          const py1 = (s === steps) ? ny : (cy + r * Math.sin(ang));
          const pz1 = z + (nz - z) * t;
          pushExtSegment(px0, py0, pz0, px1, py1, pz1);
          px0 = px1; py0 = py1; pz0 = pz1;
        }
      } else if (dE <= 0 && chord > 1.0) {
        pushTravel(x, y, z, nx, ny, nz);
      }
      x = nx; y = ny; z = nz;
      if (hasE) e = ne;
      continue;
    }

    const dx = nx - x, dy = ny - y, dz = nz - z;
    const distSq = dx * dx + dy * dy + dz * dz;

    if (dE > 0.00001) {
      const segDist = Math.sqrt(distSq);
      const curFlow = segDist > 1e-4 ? (dE * 2.40528 / segDist) * (f / 60.0) : 0;
      if (hasAnchor) {
        const ax=x-anX, ay=y-anY, az=z-anZ;
        const dot=ax*dx+ay*dy+az*dz;
        if (dot<0 || dot*dot < 0.999*(ax*ax+ay*ay+az*az)*distSq) flushAnchor();
      }
      if (!hasAnchor) { hasAnchor = true; anX = x; anY = y; anZ = z; }
      const ddx = nx - anX, ddy = ny - anY, ddz = nz - anZ;
      if (ddx * ddx + ddy * ddy + ddz * ddz >= minSegSq) {
        pushExtSegment(anX, anY, anZ, nx, ny, nz, curFlow);
        anX = nx; anY = ny; anZ = nz;
      }
    } else {
      // travel / non-extruding move: finish pending chord at current position first
      flushAnchor();
      if (distSq > 1.0) pushTravel(x, y, z, nx, ny, nz);
    }

    x = nx; y = ny; z = nz;
    if (hasE) e = ne;
  }
  flushAnchor();

  if (curLayer > meta.totalLayers) meta.totalLayers = curLayer;
  if (meta.minSpeed > meta.maxSpeed) { meta.minSpeed = 0; meta.maxSpeed = 100; }
  if (!meta.layerHeight) {
    if (zSamples.length >= 3) meta.layerHeight = Math.round((zSamples[2] - zSamples[1]) * 1000) / 1000;
    else if (zSamples.length === 2) meta.layerHeight = Math.round((zSamples[1] - zSamples[0]) * 1000) / 1000;
  }
  const lh = Math.max(0.08, Math.min(0.4, meta.layerHeight || 0.2));
  if (!meta.layerHeight) meta.layerHeight = lh;
  const spdSpan = Math.max(1, meta.maxSpeed - meta.minSpeed);

  // ---- Build shaded 3D beveled extrusion bead (6 verts, 4 CCW triangles per segment) ----
  if (onPct) onPct(82, "3D ekstrüzyon geometrisi oluşturuluyor...");
  const vertCount = segCount * 6;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const metaAttr = new Float32Array(vertCount * 4); // [layer, seqNorm, type, speedNorm]
  const objAttr = new Float32Array(vertCount);
  const flowAttr = new Float32Array(vertCount);
  const flowMax = Math.max(1, meta.maxFlow || 12);
  const indices = new Uint32Array(segCount * 12);
  const invSeg = 1 / Math.max(1, segCount);

  for (let i = 0; i < segCount; i++) {
    const o = i * 6;
    const ax = sPos[o], ay = sPos[o + 1], az = sPos[o + 2];
    const bx = sPos[o + 3], by = sPos[o + 4], bz = sPos[o + 5];

    const dx = bx - ax, dz = bz - az;
    const hl = Math.hypot(dx, dz);
    let px, pz;
    if (hl < 1e-5) { px = 1; pz = 0; } else { px = -dz / hl; pz = dx / hl; }

    const tp = sType[i];
    const hw = (tp === 1 || tp === 6) ? 0.24 : (tp === 3 ? 0.17 : 0.21);
    const bh = lh * 0.92;

    const vBase = i * 6;
    const pBase = vBase * 3;

    positions[pBase]      = ax - px * hw; positions[pBase + 1]  = ay - bh; positions[pBase + 2]  = az - pz * hw;
    positions[pBase + 3]  = ax;           positions[pBase + 4]  = ay;      positions[pBase + 5]  = az;
    positions[pBase + 6]  = ax + px * hw; positions[pBase + 7]  = ay - bh; positions[pBase + 8]  = az + pz * hw;
    positions[pBase + 9]  = bx - px * hw; positions[pBase + 10] = by - bh; positions[pBase + 11] = bz - pz * hw;
    positions[pBase + 12] = bx;           positions[pBase + 13] = by;      positions[pBase + 14] = bz;
    positions[pBase + 15] = bx + px * hw; positions[pBase + 16] = by - bh; positions[pBase + 17] = bz + pz * hw;

    const nLen = Math.hypot(px, 0.42, pz) || 1;
    const nlx = -px / nLen, nly = 0.42 / nLen, nlz = -pz / nLen;
    const nrx =  px / nLen, nry = 0.42 / nLen, nrz =  pz / nLen;

    normals[pBase]      = nlx; normals[pBase + 1]  = nly; normals[pBase + 2]  = nlz;
    normals[pBase + 3]  = 0;   normals[pBase + 4]  = 1;   normals[pBase + 5]  = 0;
    normals[pBase + 6]  = nrx; normals[pBase + 7]  = nry; normals[pBase + 8]  = nrz;
    normals[pBase + 9]  = nlx; normals[pBase + 10] = nly; normals[pBase + 11] = nlz;
    normals[pBase + 12] = 0;   normals[pBase + 13] = 1;   normals[pBase + 14] = 0;
    normals[pBase + 15] = nrx; normals[pBase + 16] = nry; normals[pBase + 17] = nrz;

    const lyr = sLayer[i];
    const seq = i * invSeg;
    const spdN = Math.max(0, Math.min(1, (sSpeed[i] - meta.minSpeed) / spdSpan));
    const oid = sObj[i];
    const flowN = Math.max(0, Math.min(1, sFlow[i] / flowMax));
    const mBase = vBase * 4;
    for (let k = 0; k < 6; k++) {
      const mo = mBase + k * 4;
      metaAttr[mo] = lyr;
      metaAttr[mo + 1] = k < 3 ? seq : (i+1)*invSeg;
      metaAttr[mo + 2] = tp;
      metaAttr[mo + 3] = spdN;
      objAttr[vBase + k] = oid;
      flowAttr[vBase + k] = flowN;
    }

    // 4 CCW (outward-facing) triangles
    const iBase = i * 12;
    indices[iBase]      = vBase;     indices[iBase + 1]  = vBase + 1; indices[iBase + 2]  = vBase + 3;
    indices[iBase + 3]  = vBase + 1; indices[iBase + 4]  = vBase + 4; indices[iBase + 5]  = vBase + 3;
    indices[iBase + 6]  = vBase + 1; indices[iBase + 7]  = vBase + 2; indices[iBase + 8]  = vBase + 4;
    indices[iBase + 9]  = vBase + 2; indices[iBase + 10] = vBase + 5; indices[iBase + 11] = vBase + 4;
  }

  // Build compact per-segment path table + per-layer index bounds for 60 FPS path-locked live tracking
  const segPos = sPos.slice(0, segCount * 6);
  const segLayers = sLayer.slice(0, segCount);
  const segObjs = sObj.slice(0, segCount);
  const segFilePos = sFilePos.slice(0, segCount);
  const maxLyr = Math.max(1, meta.totalLayers || 1);
  const layerBounds = new Uint32Array((maxLyr + 2) * 2);
  layerBounds.fill(0xFFFFFFFF);
  for (let i = 0; i < segCount; i++) {
    const l = Math.min(maxLyr + 1, segLayers[i]);
    const bo = l * 2;
    if (layerBounds[bo] === 0xFFFFFFFF) layerBounds[bo] = i;
    layerBounds[bo + 1] = i + 1;
  }

  if (onPct) onPct(98, "Tamamlandı");
  return {
    segCount,
    positions,
    normals,
    metaAttr,
    objAttr,
    flowAttr,
    indices,
    segPos,
    segLayers,
    segObjs,
    segFilePos,
    layerBounds,
    travelCount: tCount,
    travelPositions: tPos.slice(0, tCount * 6),
    objects,
    meta
  };
}
