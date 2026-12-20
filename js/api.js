/* NEBULA CONTROL — Live Creality Nebula Pad WS (:9999) & HTTP (:80) Client */
(function() {
  function isLoopbackHost(h) {
    return !h || h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]" || h === "0.0.0.0";
  }

  function defaultHost() {
    const saved = localStorage.getItem("nc_printer_ip");
    if (saved) return saved;
    const h = window.location.hostname;
    if (!isLoopbackHost(h)) return h;
    return "";
  }

  function cleanHost(raw) {
    let s = String(raw || "").trim();
    s = s.replace(/^[a-z]+:\/\//i, "").replace(/[\/?#].*$/, "");
    if (!s.startsWith("[")) s = s.replace(/:\d+$/, "");
    return s || "";
  }

  function parseJsonList(val) {
    if (Array.isArray(val)) return val;
    if (typeof val === "string") {
      const s = val.trim();
      if (!s || s === "[ ]") return [];
      try {
        const parsed = JSON.parse(s);
        return Array.isArray(parsed) ? parsed : [];
      } catch (_) {
        return [];
      }
    }
    return [];
  }

  function parseCurPosition(str) {
    if (typeof str !== "string") return { x: 0, y: 0, z: 0, valid: false };
    const mx = str.match(/X:\s*(-?\d+(?:\.\d+)?)/i);
    const my = str.match(/Y:\s*(-?\d+(?:\.\d+)?)/i);
    const mz = str.match(/Z:\s*(-?\d+(?:\.\d+)?)/i);
    if (!mx || !my || !mz) return { x: 0, y: 0, z: 0, valid: false };
    return { x: parseFloat(mx[1]), y: parseFloat(my[1]), z: parseFloat(mz[1]), valid: true };
  }

  function parseFileInfoList(host, ret) {
    if (!ret) return [];
    const raw = typeof ret === "string" ? ret : (ret.fileInfo || "");
    if (!raw) return [];
    const items = [];
    for (const entry of raw.split(";")) {
      if (!entry.trim()) continue;
      // dir:filename:size:layer_height:mtime:filament_mm:thumb  (filename may itself contain ':')
      let dir, name, size, layerHeight, mtime, filamentMm, thumbPath;
      const m = entry.match(/^([^:]+):(.+):(\d+):([0-9.]+):(\d+):(\d+):(.*)$/);
      if (m) {
        dir = m[1]; name = m[2]; size = parseInt(m[3], 10) || 0; layerHeight = parseFloat(m[4]) || 0;
        mtime = parseInt(m[5], 10) || 0; filamentMm = parseInt(m[6], 10) || 0; thumbPath = m[7] || "";
      } else {
        const p = entry.split(":");
        if (p.length < 6) continue;
        dir = p[0]; name = p[1]; size = parseInt(p[2], 10) || 0; layerHeight = parseFloat(p[3]) || 0;
        mtime = parseInt(p[4], 10) || 0; filamentMm = parseInt(p[5], 10) || 0; thumbPath = p.slice(6).join(":") || "";
      }
      const thumbBase = thumbPath ? thumbPath.split("/").pop() : "";
      items.push({
        dir,
        name,
        fullPath: dir + "/" + name,
        size,
        layerHeight,
        mtime,
        filamentMm,
        thumbUrl: thumbBase ? `http://${host}/downloads/humbnail/${encodeURIComponent(thumbBase)}` : "",
        downloadUrl: `http://${host}/downloads/gcode/${encodeURIComponent(name)}`
      });
    }
    return items;
  }

  class NebulaAPI {
    constructor() {
      this.host = defaultHost();
      this.ws = null;
      this.fastWs = null;
      this.fastReconnectTimer = null;
      this.lastFastPosMs = 0;
      this.connected = false;
      this.reconnectTimer = null;
      this.listeners = new Set();
      this.consoleListeners = new Set();
      this.tempHistory = []; // capped to 1800 points (~60 min at 2s sampling)
      this.lastTempSampleMs = 0;
      this.resetVolatileState();
    }

    resetVolatileState() {
      this.tempHistory = [];
      this.lastTempSampleMs = 0;
      this.state = {
        connected: false,
        hostname: "Ender-3 V3 KE",
        model: "F005",
        modelVersion: "",
        state: 4, // 0=init, 1=printing, 2=complete, 3=cancelled/fail, 4=idle, 5=paused
        printFileName: "",
        printProgress: 0,
        layer: 0,
        lastValidLayer: 0,
        TotalLayer: 0,
        printJobTime: 0,
        printLeftTime: 0,
        usedMaterialLength: 0,
        nozzleTemp: 0,
        targetNozzleTemp: 0,
        maxNozzleTemp: 300,
        bedTemp0: 0,
        targetBedTemp0: 0,
        maxBedTemp: 100,
        curFeedratePct: 100,
        curFlowratePct: 100,
        modelFanPct: 0,
        auxiliaryFanPct: 0,
        caseFanPct: 0,
        fan: 0,
        fanAuxiliary: 0,
        fanCase: 0,
        lightSw: 0,
        curPosition: { x: 0, y: 0, z: 0, valid: false },
        curZOffset: 0,
        realTimeSpeed: 0,
        realTimeFlow: 0,
        velocityLimits: 0,
        accelerationLimits: 0,
        cornerVelocityLimits: 0,
        accelToDecelLimits: 0,
        pressureAdvance: "",
        smoothTime: "",
        materialDetect: 0,
        materialStatus: 0,
        powerLoss: 0,
        totalJob: 0,
        totalUsageTime: 0,
        totalUsageMaterial: 0,
        err: { errcode: 0, key: 0 },
        objects: [],
        excluded_objects: [],
        current_object: "",
        probedMatrix: null,
        files: [],
        historyList: [],
        lastUpdateMs: 0
      };
    }

    onUpdate(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
    onConsole(fn) { this.consoleListeners.add(fn); return () => this.consoleListeners.delete(fn); }
    emit(kind) { for (const fn of this.listeners) fn(this.state, kind); }
    logConsole(dir, text) {
      const item = { t: new Date().toLocaleTimeString(), dir, text };
      for (const fn of this.consoleListeners) fn(item);
    }

    setHost(newHost) {
      const next = cleanHost(newHost);
      const changed = next !== this.host;
      this.disconnect();
      this.host = next;
      localStorage.setItem("nc_printer_ip", this.host);
      if (changed) { this.resetVolatileState(); this.emit(); }
      this.connect();
    }

    connect() {
      if (!this.host) return;
      if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
      if (this.ws && (this.ws.readyState === 0 || this.ws.readyState === 1)) return;
      const url = `ws://${this.host}:9999`;
      this.logConsole("sys", `WS -> ${url}`);
      let ws;
      try {
        ws = new WebSocket(url);
      } catch (e) {
        this.scheduleReconnect();
        return;
      }
      this.ws = ws;

      ws.onopen = () => {
        if (this.ws !== ws) return;
        this.connected = true;
        this.state.positionStamp = null;
        this.state.connected = true;
        this.logConsole("sys", "WS connected");
        this.requestAll();
        this.connectFastPos();
        this.emit();
      };

      ws.onclose = () => {
        if (this.ws !== ws) return; // stale socket from a previous host/connection
        this.connected = false;
        this.state.connected = false;
        this.logConsole("err", "WS disconnected");
        this.emit();
        this.scheduleReconnect();
      };

      ws.onerror = () => {
        if (this.ws !== ws) return;
        this.connected = false;
        this.state.connected = false;
        this.emit();
      };

      ws.onmessage = (ev) => {
        if (this.ws !== ws) return;
        let j;
        try { j = JSON.parse(ev.data); } catch (_) { return; }
        this.merge(j);
      };
    }

    disconnect() {
      if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
      this.disconnectFastPos();
      if (this.ws) {
        const old = this.ws;
        this.ws = null; // handlers above ignore any event from `old` from now on
        old.onopen = old.onclose = old.onerror = old.onmessage = null;
        try { old.close(); } catch (_) {}
      }
      this.connected = false;
      this.state.connected = false;
      this.emit();
    }

    connectFastPos() {
      if (this.fastReconnectTimer) { clearTimeout(this.fastReconnectTimer); this.fastReconnectTimer = null; }
      if (!this.host || (this.fastWs && (this.fastWs.readyState === 0 || this.fastWs.readyState === 1))) return;
      let fws;
      try { fws = new WebSocket(`ws://${this.host}:9998`); } catch (_) { return; }
      this.fastWs = fws;
      fws.onmessage = (ev) => {
        if (this.fastWs !== fws) return;
        let p;
        try { p = JSON.parse(ev.data); } catch (_) { return; }
        const s = this.state;
        const stamp = globalThis.performance?.now() ?? Date.now();
        if (Array.isArray(p.tq) && p.tq.length) {
          s.trapqBatch = p.tq;
          s.trapqPt = typeof p.pt === "number" ? p.pt : null;
          s.trapqPerfMs = stamp;
          if (typeof p.fp === "number" && p.fp > 0) s.filePosition = p.fp;
          this.lastFastPosMs = Date.now();
          this.emit("fast_tq");
          return;
        }
        if (typeof p.x !== "number" || typeof p.y !== "number" || typeof p.z !== "number") return;
        s.positionInterval = s.positionStamp == null ? null : stamp - s.positionStamp;
        s.positionStamp = stamp;
        if (typeof p.fp === "number" && p.fp >= 0) s.filePosition = p.fp;
        if (typeof p.pt === "number") { s.trapqPt = p.pt; s.trapqPerfMs = stamp; }
        s.curPosition = {
          x: p.x,
          y: p.y,
          z: p.z,
          valid: true,
          extruding: typeof p.e === "number" ? p.e === 1 : undefined,
          filePos: typeof p.fp === "number" ? p.fp : s.filePosition
        };
        if (typeof p.l === "number" && p.l >= 0) {
          if (p.l >= (s.layer || 0) || s.state !== 1) s.layer = p.l;
          if (p.l > 0) s.lastValidLayer = Math.max(s.lastValidLayer || 0, p.l);
        }
        this.lastFastPosMs = Date.now();
        this.emit("fast_pos");
      };
      fws.onclose = () => {
        if (this.fastWs !== fws) return;
        this.fastWs = null;
        if (this.connected && !this.fastReconnectTimer) {
          this.fastReconnectTimer = setTimeout(() => {
            this.fastReconnectTimer = null;
            if (this.connected) this.connectFastPos();
          }, 8000);
        }
      };
      fws.onerror = () => { try { fws.close(); } catch (_) {} };
    }

    disconnectFastPos() {
      if (this.fastReconnectTimer) { clearTimeout(this.fastReconnectTimer); this.fastReconnectTimer = null; }
      this.lastFastPosMs = 0;
      if (this.fastWs) {
        const old = this.fastWs;
        this.fastWs = null;
        old.onopen = old.onclose = old.onerror = old.onmessage = null;
        try { old.close(); } catch (_) {}
      }
    }

    scheduleReconnect() {
      if (this.reconnectTimer) return;
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        this.connect();
      }, 2500);
    }

    send(obj) {
      if (!this.ws || this.ws.readyState !== 1) return false;
      const txt = JSON.stringify(obj);
      this.ws.send(txt);
      this.logConsole("tx", txt);
      return true;
    }

    get(params) { return this.send({ method: "get", params }); }
    set(params) { return this.send({ method: "set", params }); }

    requestAll() {
      const cmds = [
        { ReqPrinterPara: 1 },
        { reqGcodeFile: 1 },
        { reqProbedMatrix: 1 },
        { reqHistory: 1 },
        { reqPrintObjects: 1 }
      ];
      cmds.forEach((p, idx) => setTimeout(() => this.get(p), idx * 90));
    }

    merge(d) {
      const s = this.state;
      s.lastUpdateMs = Date.now();
      const numFields = [
        "state", "printProgress", "TotalLayer", "printJobTime", "printLeftTime",
        "usedMaterialLength", "nozzleTemp", "targetNozzleTemp", "maxNozzleTemp",
        "bedTemp0", "targetBedTemp0", "maxBedTemp", "curFeedratePct", "curFlowratePct",
        "modelFanPct", "auxiliaryFanPct", "caseFanPct", "fan", "fanAuxiliary", "fanCase",
        "lightSw", "curZOffset", "realTimeSpeed", "realTimeFlow", "velocityLimits",
        "accelerationLimits", "cornerVelocityLimits", "accelToDecelLimits",
        "materialDetect", "materialStatus", "powerLoss", "totalJob", "totalUsageTime", "totalUsageMaterial"
      ];
      for (const k of numFields) {
        if (d[k] !== undefined && d[k] !== null && (typeof d[k] !== "string" || d[k].trim() !== "")) {
          const v = Number(d[k]);
          if (Number.isFinite(v)) s[k] = v;
        }
      }
      if (d.printId != null) s.printId = String(d.printId);
      // New job / idle: forget the previous print's last layer (prevents "100% at layer 0")
      if ((d.state != null && String(d.state).trim() && (s.state === 0 || s.state === 4)) || (typeof d.printFileName === "string" && d.printFileName && d.printFileName !== s.printFileName)) {
        s.lastValidLayer = 0;
      }
      if (d.layer !== undefined && d.layer !== null) {
        const lv = parseInt(d.layer, 10);
        if (!Number.isNaN(lv) && !(s.state === 1 && (Date.now() - this.lastFastPosMs <= 600) && lv < s.layer)) {
          s.layer = lv;
          if (lv > 0) s.lastValidLayer = lv;
        }
      }
      const strFields = ["hostname", "model", "modelVersion", "printFileName", "pressureAdvance", "smoothTime", "current_object"];
      for (const k of strFields) {
        if (typeof d[k] === "string") s[k] = d[k];
      }
      if (typeof d.curPosition === "string" && (Date.now() - this.lastFastPosMs > 600)) {
        const stamp = globalThis.performance?.now() ?? Date.now();
        s.positionInterval = s.positionStamp == null ? null : stamp - s.positionStamp;
        s.positionStamp = stamp;
        s.curPosition = parseCurPosition(d.curPosition);
      }
      if (d.err && typeof d.err === "object") s.err = d.err;
      if (d.objects !== undefined) s.objects = parseJsonList(d.objects);
      if (d.excluded_objects !== undefined) s.excluded_objects = parseJsonList(d.excluded_objects);
      if (d.probedMatrix === null || (d.probedMatrix && Array.isArray(d.probedMatrix.val))) s.probedMatrix = d.probedMatrix;
      if (d.retGcodeFileInfo) s.files = parseFileInfoList(this.host, d.retGcodeFileInfo);
      if (Array.isArray(d.historyList)) s.historyList = d.historyList;

      // Record temperature sample at most every 2s (capped at 1800 points = 60 min)
      const now = Date.now();
      if (now - this.lastTempSampleMs >= 2000 && (s.nozzleTemp > 0 || s.bedTemp0 > 0)) {
        this.lastTempSampleMs = now;
        this.tempHistory.push({
          t: now,
          n: s.nozzleTemp,
          nt: s.targetNozzleTemp,
          b: s.bedTemp0,
          bt: s.targetBedTemp0
        });
        if (this.tempHistory.length > 1800) this.tempHistory.shift();
      }
      this.emit();
    }

    gcodeDownloadUrl(filename) {
      const base = filename.split("/").pop();
      return `http://${this.host}/downloads/gcode/${encodeURIComponent(base)}`;
    }

    uploadGcode(file, onProgress) {
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const url = `http://${this.host}/upload/${encodeURIComponent(file.name)}`;
        xhr.open("POST", url, true);
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100));
        };
        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            this.get({ reqGcodeFile: 1 });
            resolve(xhr.responseText);
          } else {
            reject(new Error(`HTTP ${xhr.status}`));
          }
        };
        xhr.onerror = () => reject(new Error("Network error"));
        xhr.onabort = () => reject(new Error("Upload aborted"));
        xhr.ontimeout = () => reject(new Error("Upload timeout"));
        const fd = new FormData();
        fd.append("file", file, file.name);
        xhr.send(fd);
      });
    }
  }

  window.NebulaAPI = NebulaAPI;
})();
