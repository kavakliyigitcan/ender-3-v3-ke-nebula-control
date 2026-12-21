/* NEBULA CONTROL — Interactive Three.js 3D G-code Viewer v4 (CCW shaded ribbons, studio lighting, GPU progress shader) */
(function() {
  const BED_W = 220, BED_D = 220, BED_H = 240;
  const MAX_EXCLUDED = 64;

  const VERT_SHADER = `
    attribute vec4 aMeta; // x=layer, y=seqNorm, z=type, w=speedNorm
    attribute float aObjId;
    attribute float aFlow;
    varying vec3 vNormal;
    varying vec3 vViewPos;
    varying vec4 vMeta;
    varying float vObjId;
    varying float vFlow;
    varying float vWorldY;
    void main() {
      vMeta = aMeta;
      vObjId = aObjId;
      vFlow = aFlow;
      vWorldY = position.y;
      vNormal = normalize(normalMatrix * normal);
      vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
      vViewPos = -mvPos.xyz;
      gl_Position = projectionMatrix * mvPos;
    }
  `;

  // Pass 0 = solid printed/preview, Pass 1 = depth-tested translucent ghost, Pass 2 = ghost depth prepass
  const FRAG_SHADER = `
    precision highp float;
    uniform int uPass;
    uniform int uColorMode;      // 0=progress, 1=type, 2=speed, 3=layer
    uniform int uIsPrinting;
    uniform float uDoneLayer;
    uniform float uActiveLayer;
    uniform float uDoneSeq;
    uniform float uHeadSeq;
    uniform float uBlueStartSeq;
    uniform float uTrailSpan;
    uniform float uMaxVisLayer;
    uniform float uTotalLayers;
    uniform float uLayerH;
    uniform float uExcludedIds[${MAX_EXCLUDED}];
    uniform int uExcludedCount;

    varying vec3 vNormal;
    varying vec3 vViewPos;
    varying vec4 vMeta;
    varying float vObjId;
    varying float vFlow;
    varying float vWorldY;

    bool isExcluded(float id) {
      if (id < 0.5 || uExcludedCount <= 0) return false;
      for (int i = 0; i < ${MAX_EXCLUDED}; i++) {
        if (i >= uExcludedCount) break;
        if (abs(id - uExcludedIds[i]) < 0.25) return true;
      }
      return false;
    }

    void main() {
      float lyr = vMeta.x;
      float seq = vMeta.y;
      float tp  = vMeta.z;
      float spd = vMeta.w;

      if (lyr > uMaxVisLayer + 0.01) discard;

      bool isDone = true;
      bool isCurr = false;
      if (uIsPrinting == 1) {
        if (uHeadSeq >= 0.0) {
          // Path-locked segment-exact live tracking (works on Layer 1 when Creality still reports layer=0!)
          isDone = seq <= uHeadSeq;
          isCurr = isDone && (uHeadSeq - seq) <= uTrailSpan;
        } else {
          float effLayer = max(uDoneLayer, 1.0);
          isDone = lyr < effLayer - 0.1;
          isCurr = false;
        }
      }

      if (uPass == 0) {
        if (uIsPrinting == 1 && uColorMode == 0 && !isDone && !isCurr) discard;
      } else {
        if (uIsPrinting == 0 || uColorMode != 0 || isDone || isCurr) discard;
        if (tp > 2.5 && tp < 3.5) discard;       // hide internal infill in ghost shell
        if (uPass == 2) { gl_FragColor = vec4(0.0); return; }
      }

      // ---- Studio lighting (view-space): key + cool rim + warm fill + Blinn-Phong + fresnel sheen ----
      vec3 N = normalize(gl_FrontFacing ? vNormal : -vNormal);
      vec3 V = normalize(vViewPos);
      vec3 L1 = normalize(vec3(0.55, 0.85, 0.50));
      vec3 L2 = normalize(vec3(-0.65, 0.35, -0.55));
      vec3 L3 = normalize(vec3(-0.40, 0.50, 0.70));
      float d1 = max(dot(N, L1), 0.0);
      float d2 = max(dot(N, L2), 0.0);
      float d3 = max(dot(N, L3), 0.0);
      vec3 H = normalize(L1 + V);
      float spec = pow(max(dot(N, H), 0.0), 36.0) * 0.34;
      float hemi = 0.30 + 0.20 * N.y;
      float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
      float ridge = 0.93 + 0.07 * sin(fract(vWorldY / max(0.08, uLayerH)) * 6.28318);

      if (uPass == 1) {
        vec3 ghostBase = vec3(0.30, 0.36, 0.42) * (0.92 + 0.08 * mod(lyr, 2.0));
        if (isExcluded(vObjId)) ghostBase = vec3(0.62, 0.20, 0.20);
        vec3 gl = ghostBase * (0.45 + d1 * 0.65 + d2 * 0.25) * ridge + vec3(spec * 0.85) + vec3(0.18, 0.24, 0.28) * fres;
        gl_FragColor = vec4(gl, 0.20 + fres * 0.22);
        return;
      }

      vec3 baseCol = vec3(0.16, 0.92, 0.14);
      if (isExcluded(vObjId)) {
        baseCol = vec3(0.94, 0.24, 0.24);
      } else if (uColorMode == 0) {
        if (uIsPrinting == 1) {
          if (uBlueStartSeq >= 0.0 && seq >= uBlueStartSeq && seq <= uHeadSeq) { baseCol = vec3(0.18, 0.74, 1.0); spec *= 1.45; }
          else baseCol = vec3(0.16 + mod(lyr, 2.0) * 0.04, 0.91 - mod(lyr, 2.0) * 0.03, 0.14);
        } else {
          if (abs(lyr - uMaxVisLayer) < 0.5) baseCol = vec3(0.64, 1.0, 0.36);
          else baseCol = vec3(0.17 + mod(lyr, 2.0) * 0.04, 0.90 - mod(lyr, 2.0) * 0.03, 0.12);
        }
      } else if (uColorMode == 1) {
        if (tp < 0.5)       baseCol = vec3(0.58, 0.66, 0.74);
        else if (tp < 1.5)  baseCol = vec3(0.22, 0.98, 0.10);
        else if (tp < 2.5)  baseCol = vec3(0.30, 0.76, 1.00);
        else if (tp < 3.5)  baseCol = vec3(1.00, 0.68, 0.14);
        else if (tp < 4.5)  baseCol = vec3(0.98, 0.82, 0.10);
        else if (tp < 5.5)  baseCol = vec3(0.66, 0.54, 0.98);
        else                baseCol = vec3(0.45, 0.92, 0.62);
      } else if (uColorMode == 2) {
        baseCol = vec3(spd, 1.0 - abs(spd - 0.5) * 1.35, 1.0 - spd);
      } else if (uColorMode == 4) {
        // Volumetric flow mm³/s heatmap: blue (low) -> cyan -> green -> yellow -> red (high)
        float f = clamp(vFlow / 18.0, 0.0, 1.0);
        if (f < 0.25)      baseCol = mix(vec3(0.16, 0.42, 0.98), vec3(0.10, 0.85, 0.95), f * 4.0);
        else if (f < 0.50) baseCol = mix(vec3(0.10, 0.85, 0.95), vec3(0.22, 0.96, 0.28), (f - 0.25) * 4.0);
        else if (f < 0.75) baseCol = mix(vec3(0.22, 0.96, 0.28), vec3(1.00, 0.86, 0.10), (f - 0.50) * 4.0);
        else               baseCol = mix(vec3(1.00, 0.86, 0.10), vec3(0.98, 0.20, 0.18), (f - 0.75) * 4.0);
      } else {
        float t = clamp(lyr / max(1.0, uTotalLayers), 0.0, 1.0);
        baseCol = vec3(0.14 + t * 0.22, 0.55 + t * 0.45, 0.95 - t * 0.85);
      }

      vec3 lit = baseCol * (hemi + d1 * 0.66 + d2 * 0.20 + d3 * 0.12) * ridge + vec3(spec) + baseCol * fres * 0.14;
      gl_FragColor = vec4(lit, 1.0);
    }
  `;

  function makeAxisLabel(text, color) {
    const c = document.createElement("canvas");
    c.width = 64; c.height = 64;
    const ctx = c.getContext("2d");
    ctx.font = "800 42px Inter, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, 32, 34);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false }));
    sp.scale.set(16, 16, 1);
    return sp;
  }

  function makeBedTexture() {
    const c = document.createElement("canvas");
    c.width = 1024; c.height = 1024;
    const ctx = c.getContext("2d");

    const grad = ctx.createRadialGradient(512, 490, 60, 512, 512, 720);
    grad.addColorStop(0, "#1D252A");
    grad.addColorStop(1, "#12171B");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 1024);

    for (let i = 0; i < 9000; i++) {
      const gx = (i * 173 + 31) % 1024;
      const gy = (i * 317 + 79) % 1024;
      ctx.fillStyle = (i & 1) ? "rgba(255,255,255,0.028)" : "rgba(0,0,0,0.06)";
      ctx.fillRect(gx, gy, 2, 2);
    }

    const step = 1024 / 22;
    for (let i = 0; i <= 22; i++) {
      const p = i * step;
      const major = i % 5 === 0 || i === 0 || i === 22;
      ctx.strokeStyle = major ? "rgba(148,163,184,0.34)" : "rgba(148,163,184,0.12)";
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, 1024); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(1024, p); ctx.stroke();
    }

    ctx.fillStyle = "rgba(148,163,184,0.58)";
    ctx.font = "600 18px monospace";
    ctx.textAlign = "center";
    for (const mm of [50, 100, 150, 200]) {
      const px = (mm / 220) * 1024;
      ctx.fillText(String(mm), px, 1006);
      ctx.save();
      ctx.textAlign = "left";
      ctx.fillText(String(mm), 12, 1024 - px + 6);
      ctx.restore();
    }

    ctx.strokeStyle = "rgba(57,255,20,0.68)";
    ctx.lineWidth = 7;
    ctx.strokeRect(4, 4, 1016, 1016);

    ctx.fillStyle = "rgba(241,245,249,0.82)";
    ctx.font = "800 46px Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("CREALITY", 512, 956);
    ctx.fillStyle = "rgba(148,163,184,0.58)";
    ctx.font = "600 19px Inter, sans-serif";
    ctx.fillText("ENDER-3 V3 KE  •  220 × 220 × 240 mm", 512, 906);

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 8;
    return tex;
  }

  class GcodeViewer3D {
    constructor(containerEl, opts = {}) {
      this.el = containerEl;
      this.opts = opts;
      this.perfMode = localStorage.getItem("nc_perf_mode") === "1";
      this.webglOk = false;
      this.dirty = true;
      this.toolMode = "orbit";
      this.colorMode = "progress";
      this.showTravel = false;
      this.showGhostShell = localStorage.getItem("nc_show_ghost") !== "0";
      this.blueTrail = localStorage.getItem("nc_blue_trail") === "1";
      this.followLive = true;
      this.followNozzle = false;
      this.maxVisibleLayer = 99999;
      this.liveLayer = 0;
      this.liveProgress = 0;
      this.isPrinting = false;
      this.excludedSet = new Set();
      this.selectedObject = null;
      this.parsed = null;
      this.worker = null;
      this.pendingReject = null;
      this.reqId = 0;
      this.rafId = 0;
      this.userMoved = false;
      this.destroyed = false;
      this.lastTick = performance.now();
      this.excludedBuf = new Float32Array(MAX_EXCLUDED);

      const Vector = typeof THREE !== "undefined" ? THREE.Vector3 : class {
        constructor(x=0,y=0,z=0){ this.set(x,y,z); }
        set(x,y,z){ Object.assign(this,{x,y,z}); return this; }
        copy(v){ return this.set(v.x,v.y,v.z); }
        lerpVectors(a,b,t){ return this.set(a.x+(b.x-a.x)*t, a.y+(b.y-a.y)*t, a.z+(b.z-a.z)*t); }
      };
      this.nozzleTarget = new Vector();
      this.nozzleStart = new Vector();
      this.nozzleCurrent = new Vector();
      this.nozzleLerpElapsed = 0;
      this.nozzleLerpDur = 0.022;
      this.nozzleHasPos = false;
      this.pendingJump = null; this.headSegIdx = -1;
      this.headSegT = 0;
      this.missedMatches = 0;
      this.lastGoodMatchMs = 0;
      this.zBias = 0;
      this.zBiasReady = false;
      this.visSeq = -1;
      this.clientTrapq = [];
      this.clientPtBase = null;
      this.clientPerfBase = 0;
      this.jobFile = "";
      this.jobId = "";
      this.onExtrusionPath = false;
      this.prevWsPos = null;
      this.prevWsTimeMs = 0;
      this.lastWsMatchMs = 0;
      this.lastWsPosKey = "";
      this.currentObjectName = "";
      this.activePrintLayer = 0;

      this.target = new Vector(BED_W / 2, 16, -BED_D / 2);
      this.spherical = { radius: 420, theta: Math.PI * 0.21, phi: Math.PI * 0.34 };

      this.init();
    }

    init() {
      if (typeof THREE === "undefined") { this.init2DFallback(); return; }
      try {
        this.renderer = new THREE.WebGLRenderer({ antialias: !this.perfMode, alpha: false, powerPreference: "high-performance" });
        this.renderer.setPixelRatio(this.perfMode ? 1 : Math.min(window.devicePixelRatio || 1, 2));
        this.renderer.setClearColor(0x0b0f11, 1);
        this.el.appendChild(this.renderer.domElement);
        this.renderer.domElement.addEventListener("webglcontextlost", (e) => { e.preventDefault(); });
        this.renderer.domElement.addEventListener("webglcontextrestored", () => { this.dirty = true; });
        this.webglOk = true;
      } catch (_) {
        this.init2DFallback();
        return;
      }

      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(28, 1, 1, 4500);

      this.bedTexture = makeBedTexture();
      const bedGeo = new THREE.PlaneGeometry(BED_W, BED_D);
      const bedMat = new THREE.MeshBasicMaterial({ map: this.bedTexture });
      this.bedMesh = new THREE.Mesh(bedGeo, bedMat);
      this.bedMesh.rotation.x = -Math.PI / 2;
      this.bedMesh.position.set(BED_W / 2, 0, -BED_D / 2);
      this.scene.add(this.bedMesh);

      const baseGeo = new THREE.BoxGeometry(BED_W + 4, 4, BED_D + 4);
      const baseMat = new THREE.MeshBasicMaterial({ color: 0x10161a });
      const base = new THREE.Mesh(baseGeo, baseMat);
      base.position.set(BED_W / 2, -2.2, -BED_D / 2);
      this.scene.add(base);

      const boxGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(BED_W, BED_H, BED_D));
      const boxMat = new THREE.LineBasicMaterial({ color: 0x2b353b, transparent: true, opacity: 0.22 });
      this.volBox = new THREE.LineSegments(boxGeo, boxMat);
      this.volBox.position.set(BED_W / 2, BED_H / 2, -BED_D / 2);
      this.scene.add(this.volBox);

      const addAxis = (dir, len, hex, lbl, lblCol) => {
        const arrow = new THREE.ArrowHelper(dir.clone().normalize(), new THREE.Vector3(-4, 0.6, 4), len, hex, 11, 6);
        this.scene.add(arrow);
        const sp = makeAxisLabel(lbl, lblCol);
        sp.position.copy(dir.clone().normalize().multiplyScalar(len + 12)).add(new THREE.Vector3(-4, 0.6, 4));
        this.scene.add(sp);
      };
      addAxis(new THREE.Vector3(1, 0, 0), 54, 0xef4444, "X", "#EF4444");
      addAxis(new THREE.Vector3(0, 0, -1), 54, 0x39ff14, "Y", "#39FF14");
      addAxis(new THREE.Vector3(0, 1, 0), 54, 0x3b82f6, "Z", "#55C8FF");

      // Nozzle indicator: fully transparent-bucket meshes, always rendered above the ghost shell
      this.nozzleGroup = new THREE.Group();
      const mk = (geo, color, order, extra) => {
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial(Object.assign({ color, transparent: true, depthTest: false, depthWrite: false }, extra || {})));
        m.renderOrder = order;
        return m;
      };
      const tipGeo = new THREE.ConeGeometry(2.2, 5.5, 16);
      tipGeo.rotateX(Math.PI);
      tipGeo.translate(0, 2.75, 0);
      const bodyGeo = new THREE.CylinderGeometry(3.2, 2.2, 5.0, 16);
      bodyGeo.translate(0, 8.0, 0);
      const ringGeo = new THREE.RingGeometry(2.8, 4.2, 24);
      ringGeo.rotateX(-Math.PI / 2);
      ringGeo.translate(0, 0.35, 0);
      this.nozzleGroup.add(
        mk(bodyGeo, 0x334155, 11),
        mk(tipGeo, 0xffb020, 12),
        mk(ringGeo, 0x39ff14, 13, { side: THREE.DoubleSide, opacity: 0.88 })
      );
      if (this.nozzleGroup) this.nozzleGroup.visible = false;
      this.scene.add(this.nozzleGroup);

      this.modelGroup = new THREE.Group();
      this.scene.add(this.modelGroup);
      this.objBoxGroup = new THREE.Group();
      this.scene.add(this.objBoxGroup);

      this.bindPointer();
      this.resize();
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
      this.frameBed();
      this.startLoop();
    }

    init2DFallback() {
      this.webglOk = false;
      if (!this.el?.appendChild) return;
      this.canvas2d = document.createElement("canvas");
      this.el.appendChild(this.canvas2d);
      this.ctx2d = this.canvas2d.getContext("2d");
      if (typeof ResizeObserver !== "undefined") {
        this.ro = new ResizeObserver(() => this.resize());
        this.ro.observe(this.el);
      } else {
        this._winResize = () => this.resize();
        window.addEventListener("resize", this._winResize);
      }
      this.resize();
    }

    resize() {
      const w = this.el.clientWidth || 640;
      const h = this.el.clientHeight || 420;
      if (this.webglOk) {
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        if (!this.userMoved) this.frameModelOrBed(); // keep manual pan/zoom intact once the user touched the camera
        this.dirty = true;
      } else if (this.canvas2d) {
        this.canvas2d.width = w;
        this.canvas2d.height = h;
        this.render2D();
      }
    }

    fitBox(minX, maxX, minY, maxY, minZ, maxZ, pad = 1.22) {
      if (!this.webglOk) return;
      const cx = (minX + maxX) / 2;
      const cy = (minZ + maxZ) / 2;
      const cz = -(minY + maxY) / 2;
      this.target.set(cx, cy, cz);

      const { theta, phi } = this.spherical;
      const dir = new THREE.Vector3(
        Math.sin(phi) * Math.sin(theta),
        Math.cos(phi),
        Math.sin(phi) * Math.cos(theta)
      ).normalize();
      const upWorld = new THREE.Vector3(0, 1, 0);
      const right = new THREE.Vector3().crossVectors(upWorld, dir).normalize();
      const up = new THREE.Vector3().crossVectors(dir, right).normalize();

      const xs = [minX, maxX], ys = [minZ, maxZ], zs = [-minY, -maxY];
      let maxW = 1, maxH = 1, maxDepth = 0;
      const v = new THREE.Vector3();
      for (const x of xs) for (const y of ys) for (const z of zs) {
        v.set(x - cx, y - cy, z - cz);
        const pw = Math.abs(v.dot(right));
        const ph = Math.abs(v.dot(up));
        const pd = v.dot(dir);
        if (pw > maxW) maxW = pw;
        if (ph > maxH) maxH = ph;
        if (pd > maxDepth) maxDepth = pd;
      }

      const vFov = (this.camera.fov * Math.PI) / 180;
      const tanV = Math.tan(vFov / 2);
      const tanH = tanV * (this.camera.aspect || 1.5);
      const distV = (maxH * pad) / tanV;
      const distH = (maxW * pad) / tanH;
      this.spherical.radius = Math.max(60, Math.min(1100, Math.max(distV, distH) + maxDepth * 0.65));
      this.updateCamera();
    }

    frameBed() {
      this.spherical.theta = Math.PI * 0.21;
      this.spherical.phi = Math.PI * 0.34;
      this.fitBox(-6, BED_W + 6, -6, BED_D + 6, 0, 26, 1.24);
    }

    frameModelOrBed() {
      if (this.parsed && this.parsed.meta.bounds.maxX > this.parsed.meta.bounds.minX) {
        const b = this.parsed.meta.bounds;
        const span = Math.max(b.maxX - b.minX, b.maxY - b.minY, b.maxZ, 36);
        const margin = Math.max(18, span * 0.35);
        const minX = Math.max(0, b.minX - margin), maxX = Math.min(BED_W, b.maxX + margin);
        const minY = Math.max(0, b.minY - margin), maxY = Math.min(BED_D, b.maxY + margin);
        this.fitBox(minX, maxX, minY, maxY, 0, Math.max(12, b.maxZ + 6), 1.26);
      } else {
        this.frameBed();
      }
    }

    bindPointer() {
      const dom = this.renderer.domElement;
      dom.style.cursor = "grab";
      let dragging = false, btn = 0, lx = 0, ly = 0, moved = false;
      dom.addEventListener("contextmenu", (e) => e.preventDefault());
      dom.addEventListener("pointerdown", (e) => {
        dragging = true; btn = e.button; lx = e.clientX; ly = e.clientY; moved = false;
        dom.style.cursor = "grabbing";
        try { dom.setPointerCapture(e.pointerId); } catch (_) {}
      });
      dom.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        const dx = e.clientX - lx, dy = e.clientY - ly;
        if (Math.abs(dx) + Math.abs(dy) > 2) { moved = true; this.userMoved = true; }
        lx = e.clientX; ly = e.clientY;
        const isPan = btn === 2 || e.shiftKey || this.toolMode === "pan";
        if (isPan) {
          const scale = this.spherical.radius * 0.0014;
          const right = new THREE.Vector3(), up = new THREE.Vector3();
          this.camera.matrix.extractBasis(right, up, new THREE.Vector3());
          this.target.addScaledVector(right, -dx * scale);
          this.target.addScaledVector(up, dy * scale);
        } else {
          this.spherical.theta -= dx * 0.007;
          this.spherical.phi = Math.max(0.08, Math.min(Math.PI * 0.49, this.spherical.phi - dy * 0.007));
        }
        this.updateCamera();
      });
      const endDrag = (e) => {
        if (dragging && !moved && this.toolMode === "select") this.pickObject(e);
        dragging = false;
        dom.style.cursor = this.toolMode === "select" ? "pointer" : (this.toolMode === "pan" ? "move" : "grab");
      };
      dom.addEventListener("pointerup", endDrag);
      dom.addEventListener("pointercancel", endDrag);
      dom.addEventListener("wheel", (e) => {
        e.preventDefault();
        this.userMoved = true;
        this.spherical.radius = Math.max(45, Math.min(1100, this.spherical.radius * (e.deltaY > 0 ? 1.1 : 0.9)));
        this.updateCamera();
      }, { passive: false });
    }

    updateCamera() {
      if (!this.webglOk) return;
      const { radius, theta, phi } = this.spherical;
      this.camera.position.set(
        this.target.x + radius * Math.sin(phi) * Math.sin(theta),
        this.target.y + radius * Math.cos(phi),
        this.target.z + radius * Math.sin(phi) * Math.cos(theta)
      );
      this.camera.lookAt(this.target);
      this.dirty = true;
    }

    setPreset(name) {
      this.userMoved = false;
      if (name === "iso") { this.spherical.theta = Math.PI * 0.21; this.spherical.phi = Math.PI * 0.34; this.frameModelOrBed(); return; }
      if (name === "top") { this.spherical.theta = 0; this.spherical.phi = 0.06; }
      else if (name === "front") { this.spherical.theta = 0; this.spherical.phi = Math.PI * 0.46; }
      else if (name === "side") { this.spherical.theta = Math.PI * 0.5; this.spherical.phi = Math.PI * 0.46; }
      this.updateCamera();
    }

    zoom(mult) {
      this.userMoved = true;
      this.spherical.radius = Math.max(45, Math.min(1100, this.spherical.radius * mult));
      this.updateCamera();
    }

    setToolMode(mode) {
      this.toolMode = mode;
      if (this.webglOk) this.renderer.domElement.style.cursor = mode === "select" ? "pointer" : (mode === "pan" ? "move" : "grab");
    }
    setColorMode(mode) { this.colorMode = mode; this.updateUniforms(); }
    setShowGhost(enabled) {
      this.showGhostShell = !!enabled;
      localStorage.setItem("nc_show_ghost", this.showGhostShell ? "1" : "0");
      this.updateUniforms();
    }
    setBlueTrail(enabled) {
      this.blueTrail = !!enabled;
      localStorage.setItem("nc_blue_trail", this.blueTrail ? "1" : "0");
      this.updateUniforms();
    }

    ingestTrapq(batch, pt, perfMs) {
      if (!Array.isArray(batch) || !batch.length) return;
      if (!this.clientTrapq) this.clientTrapq = [];
      const lastT0 = this.clientTrapq.length ? this.clientTrapq[this.clientTrapq.length - 1][0] : -1;
      for (const mv of batch) {
        if (Array.isArray(mv) && mv.length >= 10 && mv[0] > lastT0 - 1e-5) {
          this.clientTrapq.push(mv);
        }
      }
      if (this.clientTrapq.length > 480) this.clientTrapq.splice(0, this.clientTrapq.length - 480);
      if (typeof pt === "number" && pt > 0) {
        const now = typeof perfMs === "number" ? perfMs : performance.now();
        if (this.clientPtBase == null || Math.abs((this.clientPtBase + (now - this.clientPerfBase) / 1000) - pt) > 0.08) {
          this.clientPtBase = pt;
          this.clientPerfBase = now;
        } else {
          const pred = this.clientPtBase + (now - this.clientPerfBase) / 1000;
          this.clientPtBase = pred * 0.8 + pt * 0.2;
          this.clientPerfBase = now;
        }
      }
      this.dirty = true;
    }

    evalClientTrapq(nowMs) {
      if (!this.clientTrapq || !this.clientTrapq.length || this.clientPtBase == null) return false;
      const pt = this.clientPtBase + (nowMs - this.clientPerfBase) / 1000;
      while (this.clientTrapq.length > 2 && (this.clientTrapq[0][0] + this.clientTrapq[0][1]) < (pt - 0.35)) {
        this.clientTrapq.shift();
      }
      for (let i = 0; i < this.clientTrapq.length; i++) {
        const mv = this.clientTrapq[i];
        const t0 = mv[0], dur = mv[1];
        if (pt < t0) break;
        if (pt <= t0 + dur) {
          const dt = pt - t0;
          const dist = (mv[2] + 0.5 * mv[3] * dt) * dt;
          const x = mv[4] + mv[7] * dist;
          const y = mv[5] + mv[8] * dist;
          const z = mv[6] + mv[9] * dist;
          this.nozzleCurrent.set(x, z, -y);
          this.nozzleTarget.copy(this.nozzleCurrent);
          return true;
        }
      }
      return false;
    }

    wakeUp() {
      this.lastTick = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (this.nozzleHasPos && this.nozzleCurrent && this.nozzleTarget) {
        this.nozzleCurrent.copy(this.nozzleTarget);
        this.nozzleStart?.copy(this.nozzleTarget);
        this.nozzleGroup?.position?.copy(this.nozzleCurrent);
      }
      if (this.parsed && this.headSegIdx >= 0) {
        this.visSeq = Math.max(0, Math.min(1, (this.headSegIdx + this.headSegT) / Math.max(1, this.parsed.segCount)));
        this.updateUniforms();
      }
      this.dirty = true;
    }
    setPerfMode(enabled) {
      this.perfMode = !!enabled;
      localStorage.setItem("nc_perf_mode", this.perfMode ? "1" : "0");
      if (this.webglOk) {
        this.renderer.setPixelRatio(this.perfMode ? 1 : Math.min(window.devicePixelRatio || 1, 2));
        this.dirty = true;
      }
    }

    startLoop() {
      const tick = (now) => {
        if (this.destroyed) return;
        this.rafId = requestAnimationFrame(tick);
        if (document.hidden) { this.lastTick = now; return; }
        const dt = Math.min(0.1, Math.max(0.001, (now - this.lastTick) / 1000));
        this.lastTick = now;

        if (this.nozzleGroup && this.nozzleGroup.visible && this.nozzleHasPos) {
          // Hybrid Method 1 + Method 2:
          // - Method 2 (144/240/60 Hz native monitor kinematics from raw trapq horizon when !perfMode)
          // - Method 1 (Direct lock at 66Hz pre-evaluated packets on tablets/perfMode, or linear glide on 4Hz stock fallback)
          let usedTrapq = false;
          if (!this.perfMode && this.isPrinting && !this.isPaused && this.evalClientTrapq(now)) {
            this.nozzleGroup.position.copy(this.nozzleCurrent);
            this.dirty = true;
            usedTrapq = true;
          }
          if (!usedTrapq && this.nozzleCurrent.distanceToSquared(this.nozzleTarget) > 0.0001) {
            if (!this.nozzleStart || (this.nozzleLerpDur || 0.022) <= 0.045) {
              this.nozzleCurrent.copy(this.nozzleTarget);
            } else {
              this.nozzleLerpElapsed += dt;
              const dur = Math.max(0.045, Math.min(0.30, this.nozzleLerpDur || 0.23));
              const u = Math.min(1, this.nozzleLerpElapsed / dur);
              this.nozzleCurrent.lerpVectors(this.nozzleStart, this.nozzleTarget, u);
            }
            this.nozzleGroup.position.copy(this.nozzleCurrent);
            this.dirty = true;
          }
          // 2. Self-healing smooth extrusion fill (snaps immediately if corrected backward or after tab wakeup)
          if (this.isPrinting && !this.isPaused && this.parsed && this.headSegIdx >= 0) {
            const tgtSeq = Math.max(0, Math.min(1, (this.headSegIdx + this.headSegT) / Math.max(1, this.parsed.segCount)));
            if (this.visSeq < 0 || tgtSeq < this.visSeq || (tgtSeq - this.visSeq) > 0.025) {
              this.visSeq = tgtSeq;
              this.updateUniforms();
            } else if (tgtSeq - this.visSeq > 1e-6) {
              this.visSeq += (tgtSeq - this.visSeq) * Math.min(1, dt * 32);
              if (tgtSeq - this.visSeq < 1e-5) this.visSeq = tgtSeq;
              this.updateUniforms();
            }
          }
          if (this.followNozzle && this.target.distanceToSquared(this.nozzleCurrent) > 0.0004) {
            this.target.lerp(this.nozzleCurrent, 1 - Math.exp(-14 * dt));
            this.updateCamera();
          }
        }

        if (!this.dirty) return;
        this.dirty = false;
        this.renderer.render(this.scene, this.camera);
        if (this.pendingFrameStamp != null) {
          const stamp = this.pendingFrameStamp;
          this.pendingFrameStamp = null;
          this.opts?.onFrame?.(stamp, performance.now() - stamp);
        }
      };
      this.rafId = requestAnimationFrame(tick);
    }

    clearModel() {
      this.parsed = null;
      this.selectedObject = null;
      this.solidMat = this.ghostDepthMat = this.ghostMat = null;
      this.solidMesh = this.ghostDepthMesh = this.ghostMesh = null;
      this.travelLines = null;
      this.userMoved = false;
      this.pendingJump = null; this.headSegIdx = -1;
      this.headSegT = 0;
      this.missedMatches = 0;
      this.lastGoodMatchMs = 0;
      this.zBias = 0;
      this.zBiasReady = false;
      this.visSeq = -1;
      this.clientTrapq = [];
      this.clientPtBase = null;
      this.onExtrusionPath = false;
      this.lastWsPosKey = "";
      this.activePrintLayer = 0;
      if (this.opts.onObjectSelect) this.opts.onObjectSelect(null);
      if (this.webglOk) {
        const disposedGeos = new Set();
        const disposeChild = (ch) => {
          if (ch.geometry && !disposedGeos.has(ch.geometry)) { ch.geometry.dispose(); disposedGeos.add(ch.geometry); }
          if (ch.material) ch.material.dispose();
        };
        while (this.modelGroup.children.length) disposeChild(this.modelGroup.children.pop());
        while (this.objBoxGroup.children.length) disposeChild(this.objBoxGroup.children.pop());
        this.frameBed();
      } else {
        this.render2D();
      }
    }

    loadGcodeUrl(url, onProgress) { return this.runWorker({ url, perfMode: this.perfMode }, onProgress); }
    loadGcodeText(text, onProgress) { return this.runWorker({ text, perfMode: this.perfMode }, onProgress); }

    killWorker(reason) {
      if (this.worker) { try { this.worker.terminate(); } catch (_) {} this.worker = null; }
      if (this.pendingReject) { const rj = this.pendingReject; this.pendingReject = null; rj(new Error(reason || "İptal edildi")); }
    }

    runWorker(payload, onProgress) {
      return new Promise((resolve, reject) => {
        this.killWorker("Yeni yükleme başlatıldı");
        const worker = new Worker("workers/gcode-worker.js?v=20261221a");
        this.worker = worker;
        this.pendingReject = reject;
        const id = ++this.reqId;
        const finish = () => { if (this.worker === worker) { try { worker.terminate(); } catch (_) {} this.worker = null; this.pendingReject = null; } };
        worker.onmessage = (ev) => {
          const m = ev.data;
          if (m.id !== id) return;
          if (m.type === "progress" && onProgress) onProgress(m.pct, m.msg);
          else if (m.type === "done") { finish(); try { this.buildFromParsed(m.data); resolve(m.data); } catch (err) { reject(err); } }
          else if (m.type === "error") { finish(); reject(new Error(m.error)); }
        };
        worker.onerror = (e) => { finish(); reject(new Error(e.message || "Worker error")); };
        worker.postMessage({ id, ...payload });
      });
    }

    buildFromParsed(data) {
      this.clearModel();
      this.parsed = data;
      this.maxVisibleLayer = data.meta.totalLayers || 1;
      if (!this.webglOk) { this.render2D(); return; }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(data.normals, 3));
      geo.setAttribute("aMeta", new THREE.BufferAttribute(data.metaAttr, 4));
      geo.setAttribute("aObjId", new THREE.BufferAttribute(data.objAttr, 1));
      if (data.flowAttr) geo.setAttribute("aFlow", new THREE.BufferAttribute(data.flowAttr, 1));
      geo.setIndex(new THREE.BufferAttribute(data.indices, 1));

      const lh = Math.max(0.08, data.meta.layerHeight || 0.2);
      const trailSpan = Math.min(0.004, Math.max(0.00035, 18 / Math.max(1, data.segCount)));
      const makeUniforms = (pass) => ({
        uPass: { value: pass },
        uColorMode: { value: 0 },
        uIsPrinting: { value: 0 },
        uDoneLayer: { value: 0 },
        uActiveLayer: { value: 1 },
        uDoneSeq: { value: 0 },
        uHeadSeq: { value: -1.0 },
        uBlueStartSeq: { value: -1.0 },
        uTrailSpan: { value: trailSpan },
        uMaxVisLayer: { value: this.maxVisibleLayer },
        uTotalLayers: { value: Math.max(1, data.meta.totalLayers || 1) },
        uLayerH: { value: lh },
        uExcludedIds: { value: this.excludedBuf },
        uExcludedCount: { value: 0 }
      });

      this.solidMat = new THREE.ShaderMaterial({
        vertexShader: VERT_SHADER, fragmentShader: FRAG_SHADER, uniforms: makeUniforms(0),
        side: THREE.DoubleSide, transparent: false, depthWrite: true
      });
      this.solidMesh = new THREE.Mesh(geo, this.solidMat);
      this.solidMesh.renderOrder = 1;
      this.modelGroup.add(this.solidMesh);

      this.ghostDepthMat = new THREE.ShaderMaterial({
        vertexShader: VERT_SHADER, fragmentShader: FRAG_SHADER, uniforms: makeUniforms(2),
        side: THREE.DoubleSide, colorWrite: false, depthWrite: true, transparent: false
      });
      this.ghostDepthMesh = new THREE.Mesh(geo, this.ghostDepthMat);
      this.ghostDepthMesh.renderOrder = 2;
      this.modelGroup.add(this.ghostDepthMesh);

      this.ghostMat = new THREE.ShaderMaterial({
        vertexShader: VERT_SHADER, fragmentShader: FRAG_SHADER, uniforms: makeUniforms(1),
        side: THREE.DoubleSide, transparent: true, depthWrite: false, depthFunc: THREE.LessEqualDepth
      });
      this.ghostMesh = new THREE.Mesh(geo, this.ghostMat);
      this.ghostMesh.renderOrder = 3;
      this.modelGroup.add(this.ghostMesh);

      if (data.travelCount > 0) {
        const tGeo = new THREE.BufferGeometry();
        tGeo.setAttribute("position", new THREE.BufferAttribute(data.travelPositions, 3));
        this.travelLines = new THREE.LineSegments(tGeo, new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.22 }));
        this.travelLines.visible = this.showTravel;
        this.modelGroup.add(this.travelLines);
      }

      for (const ob of data.objects) {
        if (ob.maxX <= ob.minX) continue;
        const bGeo = new THREE.BoxGeometry(Math.max(2, ob.maxX - ob.minX), Math.max(2, ob.maxZ - ob.minZ), Math.max(2, ob.maxY - ob.minY));
        const mesh = new THREE.Mesh(bGeo, new THREE.MeshBasicMaterial({ color: 0x39ff14, transparent: true, opacity: 0.0, depthWrite: false }));
        mesh.position.set((ob.minX + ob.maxX) / 2, (ob.minZ + ob.maxZ) / 2, -(ob.minY + ob.maxY) / 2);
        mesh.userData = { objId: ob.id, objName: ob.name };
        this.objBoxGroup.add(mesh);
      }

      this.frameModelOrBed();
      this.updateUniforms();
    }

    // Only advance on a close match in the reported layer. Travel moves
    // still drive the marker independently of the estimated extrusion path.
    matchNozzleToToolpath(px, py, pz, wsLayer, mvX, mvZ, filePos) {
      if (!this.parsed || !this.parsed.segPos || !this.parsed.layerBounds) return false;
      const { segPos, segLayers, segObjs, segFilePos, layerBounds, segCount, objects, meta } = this.parsed;
      const maxL = Math.max(1, meta.totalLayers || 1);
      const tz = -py; // Three.js Z = -printerY

      // Resolve Klipper's active EXCLUDE_OBJECT id case-insensitively
      let targetObjId = 0;
      if (this.currentObjectName && objects && objects.length) {
        const curLow = this.currentObjectName.toLowerCase();
        for (const ob of objects) {
          if (ob.name && ob.name.toLowerCase() === curLow) { targetObjId = ob.id; break; }
        }
      }

      if (wsLayer < 0 || wsLayer > maxL || !Number.isFinite(pz)) return false;
      const lh = meta.layerHeight || 0.2;
      // Track Bed Mesh Z bias smoothly so relative layer separation stays tight (prevents flashing Layer L+1 early!)
      const relZTol = this.zBiasReady ? Math.max(0.16, lh * 0.78) : Math.max(1.25, lh * 4.0);
      const absZTol = Math.max(1.35, lh * 4.5);

      const mvLen = Math.hypot(mvX, mvZ);
      const hasDir = mvLen > 0.25;
      const ux = hasDir ? mvX / mvLen : 0, uz = hasDir ? mvZ / mvLen : 0;
      const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();

      const scoreSegment = (i, prefLayer) => {
        if (targetObjId > 0 && segObjs && segObjs[i] > 0 && segObjs[i] !== targetObjId) return null;
        const o = i * 6;
        const ax = segPos[o], az = segPos[o + 2], bx = segPos[o + 3], bz = segPos[o + 5];
        const vx = bx - ax, vz = bz - az;
        const lenSq = vx * vx + vz * vz;
        let t = 0;
        if (lenSq > 1e-6) t = Math.max(0, Math.min(1, ((px - ax) * vx + (tz - az) * vz) / lenSq));
        const dx = px - (ax + vx * t), dz = tz - (az + vz * t);
        const dSq = dx * dx + dz * dz;
        if (dSq > 1.44) return null;
        const pathZ = segPos[o + 1] + t * (segPos[o + 4] - segPos[o + 1]);
        const rawDz = pz - pathZ;
        if (Math.abs(rawDz) > absZTol) return null;
        const zErr = this.zBiasReady ? Math.abs(rawDz - this.zBias) : Math.abs(rawDz);
        if (zErr > relZTol) return null;

        const lyr = segLayers[i];
        const lyrPen = (prefLayer > 0 && lyr !== prefLayer) ? 0.35 : 0;
        let dirPenalty = 0;
        if (hasDir && lenSq > 0.04) {
          const invL = 1 / Math.sqrt(lenSq);
          const dot = (vx * invL) * ux + (vz * invL) * uz;
          if (dot < -0.35) dirPenalty = 1.4;
          else if (dot > 0.5) dirPenalty = -0.25;
        }
        const seqPenalty = (this.headSegIdx >= 0) ? Math.min(1.2, Math.abs(i - this.headSegIdx) * 0.0012) : 0;
        return { i, t, dSq, rawDz, score: dSq + zErr * 0.4 + lyrPen + dirPenalty + seqPenalty };
      };

      // ---- TRACK A: Exact Klipper virtual_sdcard.file_position ceiling (mathematically prevents end-of-layer jumps & self-heals after background tabs!) ----
      if (typeof filePos === "number" && filePos > 0 && segFilePos && segFilePos.length === segCount && !meta.truncated) {
        // Binary search highest segment index whose G-code byte offset <= filePos + 96
        let lo = 0, hi = segCount - 1, maxQueued = 0;
        const targetFp = filePos + 96;
        while (lo <= hi) {
          const mid = (lo + hi) >>> 1;
          if (segFilePos[mid] <= targetFp) { maxQueued = mid; lo = mid + 1; }
          else hi = mid - 1;
        }
        const minQueued = Math.max(0, maxQueued - 260);

        // Self-heal immediately if headSegIdx ever drifted ahead of Klipper's SD reader OR lagged behind while tab was hidden!
        let selfHeal = false;
        if (this.headSegIdx > maxQueued) {
          this.headSegIdx = maxQueued;
          this.headSegT = 0;
          selfHeal = true;
        } else if (this.headSegIdx >= 0 && this.headSegIdx < minQueued - 80) {
          this.headSegIdx = minQueued;
          this.headSegT = 0;
          selfHeal = true;
        } else if (this.lastGoodMatchMs > 0 && (nowMs - this.lastGoodMatchMs) > 1200) {
          selfHeal = true;
        }

        const startI = (this.headSegIdx < 0 || selfHeal) ? minQueued : Math.max(minQueued, this.headSegIdx - 4);
        const endI = Math.min(segCount, maxQueued + 1);
        let best = null;
        for (let i = startI; i < endI; i++) {
          const cand = scoreSegment(i, 0);
          if (cand && (!best || cand.score < best.score)) best = cand;
        }
        if (best) {
          if (!selfHeal && this.headSegIdx >= 0 && (best.i < this.headSegIdx - 4 || (best.i === this.headSegIdx && best.t < this.headSegT - 0.05))) {
            return false;
          }
          this.headSegIdx = best.i;
          this.headSegT = best.t;
          this.activePrintLayer = segLayers[best.i] || 1;
          this.lastGoodMatchMs = nowMs;
          this.missedMatches = 0;
          if (best.dSq < 0.36) {
            this.zBias = this.zBiasReady ? (this.zBias * 0.85 + best.rawDz * 0.15) : best.rawDz;
            this.zBiasReady = true;
          }
          return true;
        }
        return false;
      }

      // ---- TRACK B: Stock :9999 4Hz fallback (when :9998 / filePos is absent) ----
      const candidates = wsLayer === 0
        ? [1, 0]
        : [wsLayer, ...(wsLayer < maxL ? [wsLayer + 1] : []), ...(wsLayer > 1 ? [wsLayer - 1] : [])];

      const searchRange = (minI, maxI, useLayerFloor) => {
        let best = null;
        for (const lyr of candidates) {
          const bo = lyr * 2;
          if (bo + 1 >= layerBounds.length) continue;
          let s0 = layerBounds[bo], s1 = layerBounds[bo + 1];
          if (s0 === 0xFFFFFFFF || s1 <= s0) continue;
          const effMin = useLayerFloor && lyr === (wsLayer || 1) && minI < s0 ? s0 : minI;
          const effMax = useLayerFloor && lyr === (wsLayer || 1) && maxI < s0 ? Math.min(s1, s0 + 180) : maxI;
          if (effMin > s0) s0 = effMin;
          if (effMax < s1) s1 = effMax;
          if (s1 <= s0) continue;

          for (let i = s0; i < s1; i++) {
            if (segLayers[i] !== lyr) continue;
            const cand = scoreSegment(i, wsLayer || 1);
            if (cand && (!best || cand.score < best.score)) best = cand;
          }
          if (best && best.score <= 1.0 && lyr === (wsLayer || 1)) break;
        }
        return best;
      };

      let hit = null;
      const longStale = this.lastGoodMatchMs > 0 && (nowMs - this.lastGoodMatchMs) > 2500;
      if (this.headSegIdx >= 0) {
        hit = searchRange(this.headSegIdx, Math.min(segCount, this.headSegIdx + 180), true);
        if (!hit && longStale) {
          this.zBiasReady = false;
          hit = searchRange(this.headSegIdx, segCount, true);
        }
      } else {
        hit = searchRange(0, segCount, false);
      }

      if (hit) {
        if (this.headSegIdx >= 0 && !longStale && (hit.i < this.headSegIdx || (hit.i === this.headSegIdx && hit.t < this.headSegT))) {
          return false;
        }
        this.missedMatches = 0;
        this.lastGoodMatchMs = nowMs;
        this.pendingJump = null;
        this.headSegIdx = hit.i;
        this.headSegT = hit.t;
        this.activePrintLayer = segLayers[hit.i] || 1;
        if (hit.dSq < 0.36) {
          this.zBias = this.zBiasReady ? (this.zBias * 0.85 + hit.rawDz * 0.15) : hit.rawDz;
          this.zBiasReady = true;
        }
        return true;
      }
      return false;
    }

    syncLiveState({ stamp, paused, jobKey, isPrinting, layer, progress, curPosition, currentObject, excludedObjects }) {
      let newJob = false;
      if (jobKey !== undefined) {
        const [rawFile, rawId] = String(jobKey).split("|");
        const normFile = (rawFile || "").split("/").pop();
        const normId = rawId || "";
        // Do NOT reset mid-print when printId lazily populates from "" -> "176..." for the same file!
        if (normFile && this.jobFile && normFile !== this.jobFile) newJob = true;
        else if (normId && this.jobId && normId !== this.jobId) newJob = true;
        else if (this.jobKey !== undefined && !normFile && !normId && jobKey !== this.jobKey) newJob = true;
        if (normFile) this.jobFile = normFile;
        if (normId) this.jobId = normId;
        this.jobKey = jobKey;
      }
      if (newJob || (!isPrinting && this.isPrinting)) {
        this.pendingJump = null; this.headSegIdx = -1; this.headSegT = 0; this.missedMatches = 0;
        this.lastGoodMatchMs = 0; this.zBias = 0; this.zBiasReady = false;
        this.visSeq = -1; this.clientTrapq = []; this.clientPtBase = null;
        if (!isPrinting) { this.jobFile = ""; this.jobId = ""; }
        this.onExtrusionPath = false; this.lastWsPosKey = "";
        this.prevWsPos = null; this.activePrintLayer = 0;
      }
      this.isPrinting = !!isPrinting;
      this.isPaused = !!paused;
      this.liveLayer = layer || 0;
      this.liveProgress = progress || 0;
      this.currentObjectName = currentObject || "";
      this.excludedSet = new Set((excludedObjects || []).map(x => String(x).toLowerCase()));

      {
        if (isPrinting && curPosition && curPosition.valid) {
          if (stamp != null && stamp !== this.lastFrameStamp) {
            this.pendingFrameStamp = stamp;
            this.lastFrameStamp = stamp;
          }
          const posKey = `${curPosition.x.toFixed(2)},${curPosition.y.toFixed(2)},${curPosition.z.toFixed(2)},${this.liveLayer},${this.currentObjectName}`;
          if (!this.nozzleHasPos || paused) {
            this.nozzleTarget?.set(curPosition.x, curPosition.z, -curPosition.y);
            this.nozzleStart?.copy(this.nozzleTarget);
            this.nozzleCurrent?.copy(this.nozzleTarget);
            this.nozzleGroup?.position?.copy(this.nozzleTarget);
            this.nozzleLerpElapsed = 1;
          }
          if (!paused && posKey !== this.lastWsPosKey) {
            const nowMs = performance.now();
            let mvX = 0, mvZ = 0;
            if (this.prevWsPos && nowMs > this.prevWsTimeMs) {
              mvX = curPosition.x - this.prevWsPos.x;
              mvZ = (-curPosition.y) - (-this.prevWsPos.y);
              const dtWs = (nowMs - this.prevWsTimeMs) / 1000;
              if (dtWs > 0.012 && dtWs < 0.8) {
                this.nozzleLerpDur = (this.nozzleLerpDur || 0.022) * 0.65 + dtWs * 0.35;
              }
            }
            this.prevWsPos = { x: curPosition.x, y: curPosition.y, z: curPosition.z };
            this.prevWsTimeMs = nowMs;
            this.lastWsPosKey = posKey;
            this.lastWsMatchMs = nowMs;

            // Smoothly glide nozzle cone purely from current visual pos -> real Klipper curPosition
            this.nozzleStart?.copy(this.nozzleCurrent || this.nozzleTarget);
            this.nozzleTarget?.set(curPosition.x, curPosition.z, -curPosition.y);
            this.nozzleLerpElapsed = 0;

            // Independently advance green extrusion fill ONLY when not in a non-extrusion travel move (e === 0)
            if (curPosition.extruding === false && this.headSegIdx >= 0) {
              this.onExtrusionPath = false;
            } else {
              this.onExtrusionPath = this.matchNozzleToToolpath(curPosition.x, curPosition.y, curPosition.z, this.liveLayer, mvX, mvZ, curPosition.filePos);
            }
          }
          if (!this.nozzleHasPos) {
            this.nozzleCurrent?.copy(this.nozzleTarget);
            this.nozzleGroup?.position?.copy(this.nozzleTarget);
          }
          this.nozzleHasPos = true;
          if (this.nozzleGroup) this.nozzleGroup.visible = true;
          this.dirty = true;
        } else {
          if (this.nozzleGroup) this.nozzleGroup.visible = false;
          this.nozzleHasPos = false;
        }
      }
      this.updateUniforms();
    }

    setLayerCutoff(layerNum) {
      this.maxVisibleLayer = layerNum;
      this.updateUniforms();
    }

    recolorGeometry() { this.updateUniforms(); }

    updateUniforms() {
      if (!this.parsed) return;
      if (!this.webglOk) { this.render2D(); return; }
      if (!this.solidMat || !this.ghostMat) return;

      const modeInt = this.colorMode === "type" ? 1 : this.colorMode === "speed" ? 2 : this.colorMode === "layer" ? 3 : this.colorMode === "flow" ? 4 : 0;
      this.excludedBuf.fill(0);
      let exCount = 0;
      for (const ob of this.parsed.objects) {
        if (this.excludedSet.has(ob.name.toLowerCase()) && exCount < MAX_EXCLUDED) this.excludedBuf[exCount++] = ob.id;
      }

      const maxL = this.parsed.meta.totalLayers || 1;
      const visL = this.followLive ? maxL : this.maxVisibleLayer;
      const hs = (this.isPrinting && this.headSegIdx >= 0)
        ? (this.visSeq >= 0 ? this.visSeq : Math.max(0, Math.min(1, (this.headSegIdx + this.headSegT) / Math.max(1, this.parsed.segCount))))
        : -1.0;

      // Exact 20.0 mm (2 cm) arc-length walkback behind the active nozzle tip when Blue Trail is enabled
      let blueStartSeq = -1.0;
      if (this.blueTrail && this.isPrinting && hs >= 0 && this.parsed.segPos && this.parsed.segCount > 0) {
        const sp = this.parsed.segPos;
        const total = this.parsed.segCount;
        const curF = hs * total;
        let idx = Math.min(total - 1, Math.max(0, Math.floor(curF)));
        let t = Math.max(0, Math.min(1, curF - idx));
        let remMm = 20.0;
        while (remMm > 0 && idx >= 0) {
          const o = idx * 6;
          const len = Math.hypot(sp[o + 3] - sp[o], sp[o + 4] - sp[o + 1], sp[o + 5] - sp[o + 2]);
          const cov = len * t;
          if (cov >= remMm && len > 1e-4) {
            t -= remMm / len;
            remMm = 0;
            break;
          }
          remMm -= cov;
          idx--;
          t = 1.0;
        }
        blueStartSeq = Math.max(0, (idx < 0 ? 0 : (idx + t)) / total);
      }

      for (const mat of [this.solidMat, this.ghostDepthMat, this.ghostMat]) {
        if (!mat) continue;
        const u = mat.uniforms;
        u.uColorMode.value = modeInt;
        u.uIsPrinting.value = this.isPrinting ? 1 : 0;
        u.uDoneLayer.value = this.liveLayer;
        if (u.uActiveLayer) u.uActiveLayer.value = this.activePrintLayer || this.liveLayer || 1;
        u.uDoneSeq.value = Math.max(0, Math.min(1, this.liveProgress / 100));
        u.uHeadSeq.value = hs;
        if (u.uBlueStartSeq) u.uBlueStartSeq.value = blueStartSeq;
        u.uMaxVisLayer.value = visL;
        u.uExcludedCount.value = exCount;
      }
      const showGhost = this.isPrinting && modeInt === 0 && this.showGhostShell;
      if (this.ghostDepthMesh) this.ghostDepthMesh.visible = showGhost;
      this.ghostMesh.visible = showGhost;
      this.dirty = true;
    }

    pickObject(ev) {
      if (!this.webglOk || !this.objBoxGroup.children.length) return;
      const rect = this.renderer.domElement.getBoundingClientRect();
      const mouse = new THREE.Vector2(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
      const rc = new THREE.Raycaster();
      rc.setFromCamera(mouse, this.camera);
      const hits = rc.intersectObjects(this.objBoxGroup.children);
      for (const ch of this.objBoxGroup.children) ch.material.opacity = 0.0;
      if (hits.length) {
        hits[0].object.material.opacity = 0.24;
        this.selectedObject = hits[0].object.userData.objName;
      } else {
        this.selectedObject = null;
      }
      this.dirty = true;
      if (this.opts.onObjectSelect) this.opts.onObjectSelect(this.selectedObject);
    }

    /* 2D fallback: real top-down projection of the parsed toolpaths with layer/progress colouring */
    render2D() {
      if (!this.ctx2d || !this.canvas2d) return;
      const ctx = this.ctx2d, w = this.canvas2d.width, h = this.canvas2d.height;
      ctx.fillStyle = "#0B0F11"; ctx.fillRect(0, 0, w, h);
      const pad = 20, s = Math.min((w - pad * 2) / BED_W, (h - pad * 2) / BED_D);
      const ox = (w - BED_W * s) / 2, oy = (h - BED_D * s) / 2;
      ctx.fillStyle = "#12171B"; ctx.fillRect(ox, oy, BED_W * s, BED_D * s);
      ctx.strokeStyle = "rgba(57,255,20,0.5)"; ctx.lineWidth = 2;
      ctx.strokeRect(ox, oy, BED_W * s, BED_D * s);
      if (!this.parsed) return;

      const { segCount, segPos: positions, segLayers, meta } = this.parsed;
      const maxL = meta.totalLayers || 1;
      const visL = this.followLive ? maxL : this.maxVisibleLayer;
      const step = Math.max(1, Math.floor(segCount / 60000));
      ctx.lineWidth = Math.max(1, s * 0.4);
      const buckets = { done: [], curr: [], todo: [] };
      for (let i = 0; i < segCount; i += step) {
        const lyr = segLayers[i];
        if (lyr > visL) continue;
        let k = "done";
        if (this.isPrinting && this.liveLayer > 0) {
          if (lyr === this.liveLayer) k = "curr"; else if (lyr > this.liveLayer) k = "todo";
        }
        buckets[k].push(i);
      }
      const draw = (list, color) => {
        ctx.strokeStyle = color; ctx.beginPath();
        for (const i of list) {
          const o = i * 6;
          ctx.moveTo(ox + positions[o] * s, oy + (BED_D + positions[o + 2]) * s);
          ctx.lineTo(ox + positions[o + 3] * s, oy + (BED_D + positions[o + 5]) * s);
        }
        ctx.stroke();
      };
      draw(buckets.done, "#2BE015");
      draw(buckets.curr, "#A8FF60");
      draw(buckets.todo, "rgba(120,135,150,0.35)");
      if (this.isPrinting && this.nozzleHasPos) {
        ctx.fillStyle = "#FFB020";
        ctx.beginPath();
        ctx.arc(ox + this.nozzleTarget.x * s, oy + (BED_D + this.nozzleTarget.z) * s, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    destroy() {
      this.destroyed = true;
      if (this.rafId) cancelAnimationFrame(this.rafId);
      if (this.ro) { try { this.ro.disconnect(); } catch (_) {} }
      if (this._winResize) window.removeEventListener("resize", this._winResize);
      this.killWorker("Görüntüleyici kapatıldı");
      if (this.webglOk) {
        this.clearModel();
        this.scene.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
        });
        if (this.bedTexture) this.bedTexture.dispose();
        this.renderer.dispose();
        if (this.renderer.domElement.parentNode) this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
      }
    }
  }

  window.GcodeViewer3D = GcodeViewer3D;
})();
