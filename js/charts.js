/* NEBULA CONTROL — Area-Fill Temp Chart & Seamless Orthographic 3D/2D Bed Mesh v3 */
(function() {
  /* ==================== TEMPERATURE CHART ==================== */
  class TempChart {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.showNozzle = true;
      this.showBed = true;
      this.rangeSec = 300; // 5 / 15 / 30 / 60 min
      this.hoverX = -1;
      this.data = [];
      this.onHover = (e) => {
        const r = canvas.getBoundingClientRect();
        this.hoverX = e.clientX - r.left;
        this.draw();
      };
      this.onLeave = () => { this.hoverX = -1; this.draw(); };
      canvas.addEventListener("mousemove", this.onHover);
      canvas.addEventListener("mouseleave", this.onLeave);
      if (typeof ResizeObserver !== "undefined") {
        let raf = 0;
        this.ro = new ResizeObserver(() => {
          if (raf) cancelAnimationFrame(raf);
          raf = requestAnimationFrame(() => { raf = 0; this.draw(); });
        });
        this.ro.observe(canvas.parentElement || canvas);
      } else {
        this._winResize = () => this.draw();
        window.addEventListener("resize", this._winResize);
      }
    }

    destroy() {
      this.canvas.removeEventListener?.("mousemove", this.onHover);
      this.canvas.removeEventListener?.("mouseleave", this.onLeave);
      if (this.ro) { try { this.ro.disconnect(); } catch (_) {} }
      if (this._winResize) window.removeEventListener("resize", this._winResize);
    }

    update(history) { this.data = history || []; this.draw(); }

    draw() {
      const c = this.canvas;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = c.clientWidth || 380;
      const h = c.clientHeight || 150;
      if (c.width !== Math.floor(w * dpr) || c.height !== Math.floor(h * dpr)) {
        c.width = Math.floor(w * dpr);
        c.height = Math.floor(h * dpr);
      }
      const ctx = this.ctx;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      const pad = { l: 46, r: 10, t: 8, b: 22 };
      const pw = w - pad.l - pad.r;
      const ph = h - pad.t - pad.b;
      if (pw <= 10 || ph <= 10) { ctx.restore(); return; }

      const fin = (v) => (Number.isFinite(v) ? v : 0);
      const now = Date.now();
      const cutoff = now - this.rangeSec * 1000;
      const pts = this.data.filter(p => p && Number.isFinite(p.t) && p.t >= cutoff);

      let maxV = 80;
      for (const p of pts) {
        if (this.showNozzle) maxV = Math.max(maxV, fin(p.n), fin(p.nt));
        if (this.showBed) maxV = Math.max(maxV, fin(p.b), fin(p.bt));
      }
      maxV = Math.ceil((maxV + 20) / 50) * 50;

      // Subtle horizontal gridlines
      ctx.strokeStyle = "rgba(160,170,179,0.12)";
      ctx.lineWidth = 1;
      ctx.font = "600 11.5px Inter, sans-serif";
      ctx.fillStyle = "#A0AAB3";
      ctx.textAlign = "right";
      for (let i = 0; i <= 4; i++) {
        const y = pad.t + (ph * i) / 4;
        const val = Math.round(maxV * (1 - i / 4));
        ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
        ctx.fillText(val + "°", pad.l - 6, y + 4);
      }

      if (pts.length < 2) {
        ctx.fillStyle = "#64748B";
        ctx.font = "500 12.5px Inter, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(localStorage.getItem("nc_lang")==="en" ? "Collecting temperature history..." : "Gerçek sıcaklık geçmişi toplanıyor...", pad.l + pw / 2, pad.t + ph / 2);
        ctx.restore();
        return;
      }

      const tMin = pts[0].t;
      const tSpan = Math.max(1000, pts[pts.length - 1].t - tMin);
      const xOf = (t) => pad.l + ((t - tMin) / tSpan) * pw;
      const yOf = (v) => pad.t + ph - (Math.max(0, Math.min(maxV, fin(v))) / maxV) * ph;

      // Time ticks (first left-aligned, last right-aligned so labels never clip)
      ctx.fillStyle = "#8C98A4";
      ctx.font = "600 11px monospace";
      for (let i = 0; i <= 4; i++) {
        const ts = new Date(tMin + (tSpan * i) / 4);
        ctx.textAlign = i === 0 ? "left" : (i === 4 ? "right" : "center");
        ctx.fillText(ts.toTimeString().slice(0, 5), pad.l + (pw * i) / 4, h - 5);
      }

      const drawSeries = (key, color, fillRgba, dashed) => {
        ctx.save();
        if (!dashed && fillRgba) {
          const grad = ctx.createLinearGradient(0, pad.t, 0, pad.t + ph);
          grad.addColorStop(0, fillRgba);
          grad.addColorStop(1, "rgba(23,29,33,0)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(xOf(pts[0].t), pad.t + ph);
          for (let i = 0; i < pts.length; i++) ctx.lineTo(xOf(pts[i].t), yOf(pts[i][key]));
          ctx.lineTo(xOf(pts[pts.length - 1].t), pad.t + ph);
          ctx.closePath();
          ctx.fill();
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = dashed ? 1.3 : 2.2;
        if (dashed) ctx.setLineDash([5, 4]);
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) {
          const x = xOf(pts[i].t), y = yOf(pts[i][key]);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
      };

      if (this.showNozzle) {
        drawSeries("nt", "rgba(255,176,32,0.55)", null, true);
        drawSeries("n", "#FFB020", "rgba(255,176,32,0.18)", false);
      }
      if (this.showBed) {
        drawSeries("bt", "rgba(85,200,255,0.55)", null, true);
        drawSeries("b", "#55C8FF", "rgba(85,200,255,0.18)", false);
      }

      // Hover tooltip
      if (this.hoverX >= pad.l && this.hoverX <= w - pad.r) {
        const tHover = tMin + ((this.hoverX - pad.l) / pw) * tSpan;
        let lo = 0, hi = pts.length - 1;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (pts[mid].t < tHover) lo = mid + 1; else hi = mid; }
        if (lo > 0 && Math.abs(pts[lo - 1].t - tHover) < Math.abs(pts[lo].t - tHover)) lo--;
        const p = pts[lo];
        const px = xOf(p.t);
        ctx.strokeStyle = "rgba(244,246,248,0.3)";
        ctx.beginPath(); ctx.moveTo(px, pad.t); ctx.lineTo(px, pad.t + ph); ctx.stroke();

        const boxW = 156, boxH = 52;
        const bx = Math.max(4, px + boxW + 10 > w ? px - boxW - 8 : px + 8);
        ctx.fillStyle = "rgba(16,21,23,0.95)";
        ctx.strokeStyle = "#303A40";
        ctx.fillRect(bx, pad.t + 4, boxW, boxH);
        ctx.strokeRect(bx, pad.t + 4, boxW, boxH);
        ctx.textAlign = "left";
        ctx.font = "700 12px monospace";
        ctx.fillStyle = "#FFB020";
        ctx.fillText(`${localStorage.getItem("nc_lang")==="en" ? "Nozzle" : "Nozül"}: ${fin(p.n).toFixed(1)}/${fin(p.nt)}°C`, bx + 8, pad.t + 22);
        ctx.fillStyle = "#55C8FF";
        ctx.fillText(`${localStorage.getItem("nc_lang")==="en" ? "Bed" : "Tabla"}: ${fin(p.b).toFixed(1)}/${fin(p.bt)}°C`, bx + 8, pad.t + 42);
      }

      ctx.restore();
    }
  }

  /* ==================== ORTHOGRAPHIC 3D / 2D BED MESH ==================== */
  function heightColor(t) {
    t = Math.max(0, Math.min(1, t));
    if (t < 0.33) { const k = t / 0.33; return [0.12, 0.42 + k * 0.54, 0.96 - k * 0.28]; }
    if (t < 0.66) { const k = (t - 0.33) / 0.33; return [0.12 + k * 0.88, 0.96 - k * 0.14, 0.68 - k * 0.62]; }
    const k = (t - 0.66) / 0.34;
    return [1.0, 0.82 - k * 0.64, 0.06];
  }

  function makeMiniLabel(text, color) {
    const c = document.createElement("canvas");
    c.width = 96; c.height = 48;
    const ctx = c.getContext("2d");
    ctx.font = "700 24px Inter, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, 48, 24);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false }));
    sp.scale.set(30, 15, 1);
    return sp;
  }

  class BedMeshView {
    constructor(containerEl, opts = {}) {
      this.el = containerEl;
      this.seamlessBg = opts.seamlessBg !== false;
      this.mode = "3d";
      this.showPoints = true;
      this.zScale = 28;
      this.grid = null;
      this.dirty = true;
      this.theta = Math.PI * 0.24;
      this.phi = Math.PI * 0.32;
      this.zoomFactor = 1.0;
      this.webglOk = false;
      this.init();
    }

    init() {
      this.canvas2d = document.createElement("canvas");
      this.canvas2d.style.display = "none";
      this.el.appendChild(this.canvas2d);

      if (typeof THREE !== "undefined") {
        try {
          this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
          this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
          // Seamless card background (#171D21) when alpha transparent!
          this.renderer.setClearColor(0x171d21, this.seamlessBg ? 0 : 1);
          this.el.appendChild(this.renderer.domElement);

          this.scene = new THREE.Scene();
          this.camera = new THREE.OrthographicCamera(-120, 120, 80, -80, -1000, 2000);
          this.group = new THREE.Group();
          this.pointsGroup = new THREE.Group();
          this.scene.add(this.group);
          this.scene.add(this.pointsGroup);

          // Subtle reference base grid & labeled X/Y/Z axes
          const gridHelper = new THREE.GridHelper(180, 6, 0x303a40, 0x222b30);
          gridHelper.position.set(0, -24, 0);
          this.scene.add(gridHelper);

          // Explicit axes matching printer coordinates: X (red, +X), Y (green, back = -Z), Z (blue, up)
          const axOrigin = new THREE.Vector3(-92, -23, 92);
          this.scene.add(new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), axOrigin, 68, 0xef4444, 9, 5));
          this.scene.add(new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), axOrigin, 68, 0x39ff14, 9, 5));
          this.scene.add(new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), axOrigin, 68, 0x55c8ff, 9, 5));

          const lx = makeMiniLabel("X 220", "#EF4444"); lx.position.set(-16, -15, 96); this.scene.add(lx);
          const ly = makeMiniLabel("Y 220", "#39FF14"); ly.position.set(-92, -15, 14); this.scene.add(ly);
          const lz = makeMiniLabel("Z mm", "#55C8FF");  lz.position.set(-92, 56, 92);  this.scene.add(lz);

          this.bindDrag();
          this.webglOk = true;
        } catch (_) { this.mode = "2d"; }
      } else { this.mode = "2d"; }

      this.setMode(this.mode);
      if (typeof ResizeObserver !== "undefined") {
        let raf = 0;
        this.ro = new ResizeObserver(() => {
          if (raf) cancelAnimationFrame(raf);
          raf = requestAnimationFrame(() => { raf = 0; this.resize(); });
        });
        this.ro.observe(this.el);
      } else {
        this._winResize = () => this.resize();
        window.addEventListener("resize", this._winResize);
      }
      if (this.webglOk) this.loop(); // no always-on rAF when WebGL is unavailable (2D only)
    }

    destroy() {
      this.destroyed = true;
      if (this.rafId) cancelAnimationFrame(this.rafId);
      if (this.ro) { try { this.ro.disconnect(); } catch (_) {} }
      if (this._winResize) window.removeEventListener("resize", this._winResize);
      if (this.webglOk) {
        this.disposeMeshes();
        this.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
        this.renderer.dispose();
      }
    }

    disposeMeshes() {
      const geos = new Set(), mats = new Set();
      for (const grp of [this.group, this.pointsGroup]) {
        if (!grp) continue;
        while (grp.children.length) {
          const ch = grp.children.pop();
          if (ch.geometry) geos.add(ch.geometry);
          if (ch.material) mats.add(ch.material);
        }
      }
      geos.forEach(g => g.dispose());
      mats.forEach(m => m.dispose());
    }

    bindDrag() {
      const dom = this.renderer.domElement;
      let drag = false, lx = 0, ly = 0;
      dom.addEventListener("pointerdown", (e) => { drag = true; lx = e.clientX; ly = e.clientY; try { dom.setPointerCapture(e.pointerId); } catch (_) {} });
      dom.addEventListener("pointermove", (e) => {
        if (!drag) return;
        this.theta -= (e.clientX - lx) * 0.011;
        this.phi = Math.max(0.15, Math.min(Math.PI * 0.48, this.phi - (e.clientY - ly) * 0.011));
        lx = e.clientX; ly = e.clientY;
        this.autoFrame();
      });
      dom.addEventListener("pointerup", () => { drag = false; });
      dom.addEventListener("pointercancel", () => { drag = false; });
      dom.addEventListener("wheel", (e) => {
        e.preventDefault();
        this.zoomFactor = Math.max(0.6, Math.min(2.2, this.zoomFactor * (e.deltaY > 0 ? 0.92 : 1.08)));
        this.autoFrame();
      }, { passive: false });
    }

    resetView() {
      this.theta = Math.PI * 0.24;
      this.phi = Math.PI * 0.32;
      this.zoomFactor = 1.0;
      this.autoFrame();
    }

    setShowPoints(flag) {
      this.showPoints = !!flag;
      if (this.pointsGroup) { this.pointsGroup.visible = this.showPoints; this.dirty = true; }
    }

    /* Exact Orthographic 8-corner bounding-box fit -> 78-85% visual fill! */
    autoFrame() {
      if (!this.webglOk) return;
      const w = this.el.clientWidth || 320;
      const h = this.el.clientHeight || 160;
      const aspect = w / Math.max(1, h);

      const dir = new THREE.Vector3(
        Math.sin(this.phi) * Math.sin(this.theta),
        Math.cos(this.phi),
        Math.sin(this.phi) * Math.cos(this.theta)
      ).normalize();
      const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
      const up = new THREE.Vector3().crossVectors(dir, right).normalize();

      let maxW = 1, maxH = 1;
      const v = new THREE.Vector3();
      const halfY = this.grid ? Math.max(0, (this.grid.range / 2) * this.zScale) : 0;
      const yLo = Math.min(-28, -halfY - 6), yHi = Math.max(60, halfY + 6); // includes "Z mm" label height
      for (const x of [-96, 96]) for (const y of [yLo, yHi]) for (const z of [-96, 96]) {
        v.set(x, y, z);
        maxW = Math.max(maxW, Math.abs(v.dot(right)));
        maxH = Math.max(maxH, Math.abs(v.dot(up)));
      }

      // Target ~82% fill of the constraining viewport dimension
      const pad = 1.18 / this.zoomFactor;
      let halfH = maxH * pad;
      let halfW = halfH * aspect;
      if (halfW < maxW * pad) {
        halfW = maxW * pad;
        halfH = halfW / aspect;
      }

      this.camera.left = -halfW;
      this.camera.right = halfW;
      this.camera.top = halfH;
      this.camera.bottom = -halfH;
      this.camera.position.copy(dir.multiplyScalar(420));
      this.camera.lookAt(0, -4, 0);
      this.camera.updateProjectionMatrix();
      this.dirty = true;
    }

    resize() {
      const w = this.el.clientWidth || 320;
      const h = this.el.clientHeight || 160;
      if (this.webglOk) {
        this.renderer.setSize(w, h, false);
        this.autoFrame();
      }
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas2d.width = Math.floor(w * this.dpr);
      this.canvas2d.height = Math.floor(h * this.dpr);
      if (this.mode === "2d") this.draw2D();
    }

    setMode(mode) {
      this.mode = (mode === "3d" && this.webglOk) ? "3d" : "2d";
      if (this.webglOk) this.renderer.domElement.style.display = this.mode === "3d" ? "block" : "none";
      this.canvas2d.style.display = this.mode === "2d" ? "block" : "none";
      this.resize();
      if (this.mode === "2d") this.draw2D();
      else this.dirty = true;
    }

    clearMatrix() {
      this.grid = null;
      this.disposeMeshes();
      if (this.mode === "2d") this.draw2D();
      this.dirty = true;
    }

    setMatrix(probedMatrix) {
      if (!probedMatrix || !Array.isArray(probedMatrix.val) || !probedMatrix.val.length) { this.clearMatrix(); return null; }
      const q = (v) => Math.round(v * 10) / 10; // quantize X/Y to 0.1 mm (kills Klipper float jitter)
      const pts = probedMatrix.val
        .map(p => ({ x: q(parseFloat(p && p.x)), y: q(parseFloat(p && p.y)), z: parseFloat(p && p.z) }))
        .filter(p => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z));
      if (!pts.length) { this.clearMatrix(); return null; }
      const xs = [...new Set(pts.map(p => p.x))].sort((a, b) => a - b);
      const ys = [...new Set(pts.map(p => p.y))].sort((a, b) => a - b);
      const cols = xs.length, rows = ys.length;
      if (cols < 2 || rows < 2) { this.clearMatrix(); return null; }

      let min = 1e9, max = -1e9, sum = 0;
      for (const p of pts) { if (p.z < min) min = p.z; if (p.z > max) max = p.z; sum += p.z; }
      const mean = sum / pts.length;
      const zs = Array.from({ length: rows }, () => new Array(cols).fill(null)); // missing cells = mean (no fake zero spikes)
      for (const p of pts) {
        const ci = xs.indexOf(p.x), ri = ys.indexOf(p.y);
        if (ri >= 0 && ci >= 0) zs[ri][ci] = p.z;
      }
      this.grid = { rows, cols, xs, ys, zs, min, max, range: max - min, mean, count: pts.length };
      this.rebuild3D();
      if (this.mode === "2d") this.draw2D();
      return this.grid;
    }

    rebuild3D() {
      if (!this.webglOk || !this.grid) return;
      this.disposeMeshes();
      const { rows, cols, zs, min, max } = this.grid;
      const span = Math.max(0.01, max - min);
      const mid = (min + max) / 2;
      const geo = new THREE.PlaneGeometry(176, 176, cols - 1, rows - 1);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position;
      const colors = new Float32Array(pos.count * 3);

      const dotGeo = new THREE.SphereGeometry(2.6, 10, 10);
      const dotMat = new THREE.MeshBasicMaterial({ color: 0xf4f6f8 });

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const idx = r * cols + c;
          const sample = zs[rows - 1 - r][c];
          const z = sample ?? this.grid.mean;
          const py = (z - mid) * this.zScale;
          pos.setY(idx, py);
          const [cr, cg, cb] = heightColor((z - min) / span);
          colors[idx * 3] = cr; colors[idx * 3 + 1] = cg; colors[idx * 3 + 2] = cb;

          // Distinct visual marker for each real measured probe point
          if (sample === null) continue;
          const dot = new THREE.Mesh(dotGeo, dotMat);
          dot.position.set(pos.getX(idx), py + 1.2, pos.getZ(idx));
          this.pointsGroup.add(dot);
        }
      }
      geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      geo.computeVertexNormals();

      this.group.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.92 })));
      this.group.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x101517, wireframe: true, transparent: true, opacity: 0.48 })));
      this.pointsGroup.visible = this.showPoints;
      this.autoFrame();
    }

    draw2D() {
      const ctx = this.canvas2d.getContext("2d");
      const dpr = this.dpr || 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const w = this.canvas2d.width / dpr, h = this.canvas2d.height / dpr;
      ctx.clearRect(0, 0, w, h);
      if (!this.grid) {
        ctx.fillStyle = "#64748B"; ctx.font = "13px Inter, sans-serif"; ctx.textAlign = "center";
        ctx.fillText("Bed Mesh verisi bekleniyor...", w / 2, h / 2);
        return;
      }
      const { rows, cols, zs, min, max } = this.grid;
      const span = Math.max(0.01, max - min);
      const pad = 6;
      const cw = (w - pad * 2) / cols, ch = (h - pad * 2) / rows;
      ctx.font = `bold ${Math.max(8, Math.min(12, Math.floor(cw / 4.4)))}px monospace`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const z = zs[rows - 1 - r][c];
          if (z === null) continue;
          const [cr, cg, cb] = heightColor((z - min) / span);
          ctx.fillStyle = `rgb(${Math.round(cr*255)},${Math.round(cg*255)},${Math.round(cb*255)})`;
          ctx.fillRect(pad + c * cw + 1, pad + r * ch + 1, cw - 2, ch - 2);
          ctx.fillStyle = "#0B0F11";
          ctx.fillText(z.toFixed(2), pad + c * cw + cw / 2, pad + r * ch + ch / 2);
        }
      }
    }

    loop() {
      const tick = () => {
        if (this.destroyed) return;
        this.rafId = requestAnimationFrame(tick);
        if (document.hidden || this.mode !== "3d" || !this.dirty) return;
        this.dirty = false;
        this.renderer.render(this.scene, this.camera);
      };
      this.rafId = requestAnimationFrame(tick);
    }
  }

  window.TempChart = TempChart;
  window.BedMeshView = BedMeshView;
})();
