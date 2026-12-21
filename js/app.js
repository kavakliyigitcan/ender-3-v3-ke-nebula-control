/* NEBULA CONTROL — Main Application Controller */
(function() {
  const $ = (id) => document.getElementById(id);
  const api = new window.NebulaAPI();
  let viewer = null;
  let tempChart = null;
  let meshMini = null;
  let meshLarge = null;

  let activeView = "overview";
  let jogStep = 1;
  let fileViewMode = "grid";
  let loadedGcodeName = "";
  let gcodeLoadSeq = 0;
  let isBulkDeleting = false;
  let previewingOtherFile = false;
  let selectedFiles = new Set();
  let notifications = [];
  let sysEvents = [];
  let lastConnState = null;
  let lastPrintState = null;
  let lastMatStatus = 0;
  let lastErrCode = 0;
  let camIsLive = false;
  let camRotDeg = parseInt(localStorage.getItem("nc_cam_rot") || "0", 10) || 0;
  let sysMetrics = null;
  let sysMetricsTimer = null;
  let camAiTimer = null;

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function playAlertTone(kind = "ok") {
    if (localStorage.getItem("nc_alerts") !== "1") return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = kind === "err" ? 440 : 880;
      g.gain.value = 0.08;
      osc.connect(g); g.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.18);
      osc.onended = () => { try { ctx.close(); } catch (_) {} };
    } catch (_) {}
  }

  function sendDesktopAlert(title, body, kind = "ok") {
    addNotif(`${title}: ${body}`);
    playAlertTone(kind);
    if (localStorage.getItem("nc_alerts") !== "1") return;
    if ("Notification" in window && Notification.permission === "granted") {
      try { new Notification(title, { body }); } catch (_) {}
    }
  }

  function pushSysEvent(level, msg) {
    sysEvents.unshift({ t: new Date().toLocaleTimeString(), level, msg });
    if (sysEvents.length > 40) sysEvents.pop();
    renderSysEvents();
  }

  function renderSysEvents() {
    const el = $("sys-events-list");
    if (!el) return;
    if (!sysEvents.length) {
      el.innerHTML = `<div class="tl-item"><span class="h-dot off"></span><span style="color:var(--text-sec)">Henüz oturum olayı kaydedilmedi.</span></div>`;
      return;
    }
    el.innerHTML = sysEvents.map(e => `
      <div class="tl-item">
        <span class="h-dot ${esc(e.level)}" style="margin-top:5px"></span>
        <span class="tl-time">${esc(e.t)}</span>
        <span>${esc(e.msg)}</span>
      </div>
    `).join("");
  }

  function parseModelVersion(raw) {
    const out = { printerHw: "", printerSw: "", dwinHw: "", dwinSw: "" };
    if (!raw) return out;
    const grab = (k) => {
      const m = raw.match(new RegExp(k + "\\s*:\\s*([^;]*)", "i"));
      return m ? m[1].trim() : "";
    };
    out.printerHw = grab("printer hw ver");
    out.printerSw = grab("printer sw ver");
    out.dwinHw = grab("DWIN hw ver");
    out.dwinSw = grab("DWIN sw ver");
    return out;
  }

  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return `${h}s ${String(m).padStart(2, "0")}d`;
    if (m > 0) return `${m}d ${String(s).padStart(2, "0")}sn`;
    return `${s}sn`;
  }

  function fmtSize(bytes) {
    if (!bytes) return "--";
    if (bytes > 1048576) return (bytes / 1048576).toFixed(1) + " MB";
    return (bytes / 1024).toFixed(0) + " KB";
  }

  function toast(msg, kind = "ok") {
    const el = document.createElement("div");
    el.className = "toast" + (kind === "err" ? " err" : kind === "warn" ? " warn" : "");
    el.textContent = msg;
    $("toast-stack").appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  function addNotif(msg) {
    notifications.unshift({ t: new Date().toLocaleTimeString(), msg });
    if (notifications.length > 20) notifications.pop();
    $("notif-dot").classList.add("show");
  }

  function applyI18n() {
    const lang = localStorage.getItem("nc_lang") || "tr";
    document.documentElement.lang = lang;
    $("lang-code").textContent = lang.toUpperCase();
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const k = el.getAttribute("data-i18n");
      if (el.tagName === "INPUT") el.placeholder = window.t(k);
      else el.textContent = window.t(k);
    });
    // #job-name is dynamic: never let a language switch wipe the loaded G-code filename
    const jn = $("job-name");
    if (jn && !loadedGcodeName) jn.textContent = window.t("state_ready");
  }

  function openModal(title, bodyHtml, buttons) {
    $("modal-title").textContent = title;
    $("modal-body").innerHTML = bodyHtml;
    const modalSocket = api.ws;
    const modalState = api.state.state;
    const act = $("modal-actions");
    act.innerHTML = "";
    for (const b of buttons) {
      const btn = document.createElement("button");
      btn.className = "btn " + (b.cls || "");
      btn.textContent = b.label;
      btn.onclick = () => { if (!b.keepOpen) closeModal(); if (!b.onClick) return;
        if (api.ws !== modalSocket || (b.cls !== "btn-estop" && api.state.state !== modalState)) {
          toast("Bağlantı veya yazıcı durumu değişti. İşlemi yeniden açın.", "warn");
          return;
        }
        b.onClick(); };
      act.appendChild(btn);
    }
    $("modal-backdrop").classList.add("show");
  }
  function closeModal() { $("modal-backdrop").classList.remove("show"); }

  function sendCmd(params, okMsg, kind) {
    if (api.set(params)) { if (okMsg) toast(okMsg, kind); return true; }
    toast("Bağlantı yok — komut gönderilemedi", "err");
    return false;
  }

  function openRangeModal(title, current, min, max, step, unit, onApply, presets = []) {
    const chipsHtml = presets.length
      ? `<div class="preset-chips">${presets.map(p => `<button type="button" class="preset-chip" data-preset-val="${p}">${p} ${unit}</button>`).join("")}</div>`
      : "";
    openModal(title, `
      <div style="display:flex;align-items:center;gap:12px">
        <input type="range" id="m-rng" min="${min}" max="${max}" step="${step}" value="${current}" style="flex:1;accent-color:var(--accent)">
        <input type="number" id="m-num" min="${min}" max="${max}" step="${step}" value="${current}" class="search-input" style="width:90px;min-width:0;text-align:center">
        <span style="color:var(--text-sec)">${unit}</span>
      </div>
      ${chipsHtml}
    `, [
      { label: window.t("close") },
      { label: window.t("apply"), cls: "btn-solid-accent", onClick: () => {
        const raw = parseFloat($("m-num").value);
        if (!Number.isFinite(raw)) { toast("Geçersiz değer", "err"); return; }
        onApply(Math.min(max, Math.max(min, raw)));
      } }
    ]);
    const r = $("m-rng"), n = $("m-num");
    r.oninput = () => { n.value = r.value; };
    n.oninput = () => { r.value = n.value; };
    document.querySelectorAll("[data-preset-val]").forEach(b => b.onclick = () => {
      const v = b.dataset.presetVal;
      r.value = v; n.value = v;
    });
  }

  /* ==================== NAVIGATION ==================== */
  function switchView(name) {
    activeView = name;
    document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
    const target = $("view-" + name);
    if (target) target.classList.add("active");
    document.querySelectorAll(".nav-item").forEach(n => n.classList.toggle("active", n.dataset.view === name));
    document.body.classList.remove("mobile-nav-open");

    if (name === "overview" && viewer) setTimeout(() => viewer.resize(), 40);
    if (name === "calibration" && meshLarge) setTimeout(() => { meshLarge.resize(); if (api.state.probedMatrix) updateMeshViews(api.state.probedMatrix); }, 40);
    if (name === "files") api.get({ reqGcodeFile: 1 });
    if (name === "history") api.get({ reqHistory: 1 });
    if (name === "system") {
      renderSystemCenter(api.state, api.state.state === 1 || api.state.state === 5);
      startSysMetricsPolling();
    } else {
      stopSysMetricsPolling();
    }
  }

  let metricsRequest = 0;
  async function fetchSysMetrics() {
    const socket = api.ws, request = ++metricsRequest;
    if (activeView !== "system" || document.hidden) return;
    try {
      const r = await fetch(`http://${api.host}/downloads/original/sys_metrics.json?t=${Date.now()}`, { cache: "no-store" });
      if (r.ok) {
        const j = await r.json();
        if (socket !== api.ws || request !== metricsRequest) return;
        const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
        sysMetrics = {
          cpu_pct: n(j.cpu_pct), mem_total_kb: n(j.mem_total_kb), mem_used_kb: n(j.mem_used_kb),
          disk_total_kb: n(j.disk_total_kb), disk_used_kb: n(j.disk_used_kb), disk_free_kb: n(j.disk_free_kb),
          uptime_s: n(j.uptime_s), net_rx_bytes: n(j.net_rx_bytes), net_tx_bytes: n(j.net_tx_bytes),
          soc_temp_c: (j.soc_temp_c == null || !Number.isFinite(Number(j.soc_temp_c))) ? null : Number(j.soc_temp_c),
          sn: String(j.sn || ""), kernel: String(j.kernel || "")
        };
        renderSystemCenter(api.state, api.state.state === 1 || api.state.state === 5);
      }
    } catch (_) {}
  }
  function startSysMetricsPolling() {
    fetchSysMetrics();
    if (!sysMetricsTimer) sysMetricsTimer = setInterval(fetchSysMetrics, 5000);
  }
  function stopSysMetricsPolling() {
    if (sysMetricsTimer) { clearInterval(sysMetricsTimer); sysMetricsTimer = null; }
  }

  /* ==================== CAMERA & ESP32-S3 PRISM-S3 AI ==================== */
  function getEsp32BaseUrl() {
    const raw = getCamUrl();
    try {
      const u = new URL(raw);
      if (u.port === "81" && u.pathname.includes("stream")) return `${u.protocol}//${u.hostname}`;
    } catch (_) {}
    return null;
  }

  async function pollEsp32Ai() {
    const base = getEsp32BaseUrl();
    const bar = $("cam-ai-bar");
    if (!base || activeView !== "overview" || document.hidden) {
      if (bar && !base) bar.classList.remove("show");
      return;
    }
    try {
      const r = await fetch(`${base}/ai`, { cache: "no-store" });
      if (!r.ok) return;
      const d = await r.json();
      bar.classList.add("show");
      const stEl = $("cam-ai-state");
      const conf = Number(d.confidence || 0);
      stEl.textContent = `${d.state || "PRISM-S3"} (${Math.round(conf * 100)}%)`;
      stEl.className = "status-tag " + (d.class === 0 ? "done" : d.class === 1 || d.class === 2 ? "fail" : "cancel");
      $("cam-ai-fps").textContent = `${Number(d.fps || 0).toFixed(1)} fps • ${Number(d.frame_kb || 0).toFixed(1)} KB`;
      if (localStorage.getItem("nc_ai_autopause") === "1" && (d.class === 1 || d.class === 2) && conf >= 0.85 && api.state.state === 1) {
        window._aiFaultStreak = (window._aiFaultStreak || 0) + 1;
        if (window._aiFaultStreak >= 3) {
          window._aiFaultStreak = 0;
          api.set({ pause: 1 });
          sendDesktopAlert("PRISM-S3 AI Koruma", `${d.state || "Hata"} (%${Math.round(conf * 100)}) tespit edildi — baskı duraklatıldı!`, "err");
        }
      } else {
        window._aiFaultStreak = 0;
      }
    } catch (_) {
      bar.classList.remove("show");
    }
  }

  function applyCamRotation() {
    const img = $("cam-img");
    if (!img) return;
    if (!camRotDeg) { img.style.transform = ""; return; }
    // 90/270 deg swap the frame's width/height: scale so the rotated picture still fits the stage
    let k = 1;
    if (camRotDeg % 180 !== 0) {
      const st = $("cam-stage");
      const w = (st && st.clientWidth) || 1, h = (st && st.clientHeight) || 1;
      k = Math.max(0.2, Math.min(w / h, h / w));
    }
    img.style.transform = `rotate(${camRotDeg}deg) scale(${k.toFixed(3)})`;
  }

  /* ==================== CAMERA ==================== */
  function getCamUrl() {
    return localStorage.getItem("nc_cam_url") || `http://${api.host}:8080/?action=stream`;
  }

  function connectCamera() {
    if (!api.host) return;
    const url = getCamUrl();
    const img = $("cam-img");
    const stage = $("cam-stage");
    const empty = $("cam-empty");
    const dot = $("cam-dot");
    const txt = $("cam-status-text");

    img.classList.remove("live");
    stage.classList.add("offline");
    empty.classList.remove("hidden");
    dot.className = "status-dot connecting";
    txt.textContent = window.t("connecting");

    img.onload = () => {
      camIsLive = true;
      img.classList.add("live");
      stage.classList.remove("offline");
      empty.classList.add("hidden");
      dot.className = "status-dot online";
      txt.textContent = window.t("cam_live");
    };
    img.onerror = () => {
      camIsLive = false;
      img.classList.remove("live");
      stage.classList.add("offline");
      empty.classList.remove("hidden");
      dot.className = "status-dot offline";
      txt.textContent = window.t("cam_offline");
      $("cam-err-text").textContent = `${url} erişilemiyor.`;
    };
    const sep = url.includes("?") ? "&" : "?";
    img.src = url + sep + "t=" + Date.now();
    applyCamRotation();
    pollEsp32Ai();
    if (!camAiTimer) camAiTimer = setInterval(pollEsp32Ai, 3000);
  }

  function esp32Host() {
    const saved = localStorage.getItem("nc_esp32_ip");
    if (saved) return saved;
    const v = window.prompt("ESP32-S3 kamera IP adresi:", "");
    if (v && v.trim()) { localStorage.setItem("nc_esp32_ip", v.trim()); return v.trim(); }
    return "";
  }

  /* ==================== G-CODE LOADING INTO 3D VIEWER ==================== */
  function closePreview() {
    gcodeLoadSeq++;
    if (viewer) viewer.killWorker("Önizleme kapatıldı");
    $("v3d-loader").classList.remove("show");
    loadedGcodeName = "";
    previewingOtherFile = false;
    $("preview-notice").classList.remove("show");
    $("btn-close-preview").style.display = "none";
    $("v3d-obj-bar").style.display = "none";
    if (viewer) viewer.clearModel();
    const activeNow = api.state.state === 1 || api.state.state === 5;
    if (activeNow && api.state.printFileName) {
      // Back to the live print instead of flashing a false "Ready to Print" state
      loadGcodeIntoViewer(api.state.printFileName, false);
      return;
    }
    $("v3d-idle-bar").style.display = api.state.files && api.state.files.length ? "flex" : "none";
    $("job-name").textContent = window.t("state_ready");
    $("job-sub").textContent = "220 × 220 × 240 mm • PEI Tabla";
    $("v3d-layer-badge").innerHTML = `${window.t("layer")}<br>0 / 0`;
    toast("3D önizleme kapatıldı");
  }

  function finishGcodeLoad(base, parsed) {
    $("v3d-idle-bar").style.display = "none";
    const isActiveJob = api.state.state === 1 || api.state.state === 5;
    $("btn-close-preview").style.display = (!isActiveJob || previewingOtherFile) ? "inline-flex" : "none";
    const maxL = Math.max(1, parsed.meta.totalLayers || 1);
    const sl = $("v3d-layer-slider");
    sl.max = maxL;
    sl.value = maxL;
    viewer.followLive = true;
    const fl = $("v3d-follow-live");
    if (fl) fl.classList.add("active");
    $("v3d-layer-badge").innerHTML = `${window.t("layer")}<br>${maxL} / ${maxL}`;

    const parts = [];
    if (parsed.meta.filamentType) parts.push(parsed.meta.filamentType);
    if (parsed.meta.layerHeight) parts.push(`${parsed.meta.layerHeight.toFixed(2)} mm`);
    if (parsed.meta.estTimeStr) parts.push(parsed.meta.estTimeStr);
    parts.push(`${parsed.segCount.toLocaleString()} seg`);
    if (parsed.objects && parsed.objects.length) parts.push(`${parsed.objects.length} nesne`);
    $("job-name").textContent = base;
    $("job-sub").textContent = parts.join(" • ");
    updateExcludeBadge();

    if (isActiveJob) {
      viewer.syncLiveState({
        paused: api.state.state === 5,
        jobKey: api.state.printFileName + "|" + (api.state.printId || ""),
        isPrinting: !previewingOtherFile,
        layer: api.state.layer || api.state.lastValidLayer,
        progress: api.state.printProgress,
        curPosition: api.state.curPosition,
        currentObject: api.state.current_object,
        excludedObjects: api.state.excluded_objects
      });
    }
    toast(`3D model hazır: ${base} (${maxL} katman)`);
    if (parsed.meta.truncated) toast("Büyük dosya: önizleme seyrekleştirildi, bazı çizgiler gösterilmiyor", "warn");
  }

  async function loadGcodeIntoViewer(filename, isPreview = false) {
    if (!viewer || !filename) return;
    const seq = ++gcodeLoadSeq;
    const base = filename.split("/").pop();
    const url = api.gcodeDownloadUrl(base);
    const activeBase = (api.state.printFileName || "").split("/").pop();
    loadedGcodeName = base;
    previewingOtherFile = isPreview && (api.state.state === 1 || api.state.state === 5) && activeBase !== base;
    $("preview-notice").classList.toggle("show", previewingOtherFile);
    $("v3d-loader").classList.add("show");
    $("v3d-loader-msg").textContent = `G-code yükleniyor: ${base}`;

    try {
      const parsed = await viewer.loadGcodeUrl(url, (pct, msg) => {
        if (seq === gcodeLoadSeq) $("v3d-loader-msg").textContent = `${msg} (${pct}%)`;
      });
      if (seq !== gcodeLoadSeq) return;
      finishGcodeLoad(base, parsed);
    } catch (e) {
      if (seq !== gcodeLoadSeq) return;
      previewingOtherFile = false;
      $("preview-notice").classList.remove("show");
      loadedGcodeName = ""; // allow the auto-loader to retry (with back-off)
      lastLoadFailMs = Date.now();
      toast(`G-code yüklenemedi: ${e.message}`, "err");
    } finally {
      if (seq === gcodeLoadSeq) $("v3d-loader").classList.remove("show");
    }
  }

  async function loadLocalGcodeFile(file) {
    if (!viewer || !file) return;
    const seq = ++gcodeLoadSeq;
    viewer.killWorker("Yeni yerel dosya");
    loadedGcodeName = file.name;
    previewingOtherFile = (api.state.state === 1 || api.state.state === 5);
    $("preview-notice").classList.toggle("show", previewingOtherFile);
    $("v3d-loader").classList.add("show");
    $("v3d-loader-msg").textContent = `Yerel G-code okunuyor: ${file.name}`;
    try {
      const text = await file.text();
      if (seq !== gcodeLoadSeq) return;
      const parsed = await viewer.loadGcodeText(text, (pct, msg) => {
        if (seq === gcodeLoadSeq) $("v3d-loader-msg").textContent = `${msg} (${pct}%)`;
      });
      if (seq !== gcodeLoadSeq) return;
      finishGcodeLoad(file.name, parsed);
    } catch (e) {
      if (seq !== gcodeLoadSeq) return;
      previewingOtherFile = false;
      $("preview-notice").classList.remove("show");
      loadedGcodeName = "";
      toast(`Yerel G-code hatası: ${e.message}`, "err");
    } finally {
      if (seq === gcodeLoadSeq) $("v3d-loader").classList.remove("show");
    }
  }

  function getKnownObjects() {
    const byLow = new Map();
    for (const o of (api.state.objects || [])) {
      const name = typeof o === "string" ? o : (o && o.name ? o.name : "");
      if (name && !byLow.has(name.toLowerCase())) byLow.set(name.toLowerCase(), name);
    }
    // Never mix a previewed (non-active) file's objects into the live print's object list
    if (!previewingOtherFile && viewer && viewer.parsed && viewer.parsed.objects) {
      for (const o of viewer.parsed.objects) {
        if (o.name && !byLow.has(o.name.toLowerCase())) byLow.set(o.name.toLowerCase(), o.name);
      }
    }
    return [...byLow.values()];
  }

  function updateExcludeBadge() {
    const objs = getKnownObjects();
    const lbl = $("exclude-btn-lbl");
    if (lbl) lbl.textContent = objs.length ? `Nesneler (${objs.length})` : "Nesneler";
  }

  function openExcludeModal() {
    const objs = getKnownObjects();
    const excluded = new Set((api.state.excluded_objects || []).map(x => String(x).toLowerCase()));
    const isActive = (api.state.state === 1 || api.state.state === 5) && !previewingOtherFile;

    if (!objs.length) {
      openModal("Nesneler (Exclude Object)", `
        <p style="color:var(--text-sec)">Mevcut baskıda veya önizlenen G-code dosyasında <code>EXCLUDE_OBJECT</code> nesne etiketi bulunamadı.</p>
        <p style="color:var(--text-sec);font-size:12px">Not: Dilimleyicide (Creality Print / OrcaSlicer) <b>Label objects / Exclude object</b> seçeneği açık olmalıdır.</p>
      `, [{ label: window.t("close") }]);
      return;
    }

    const rows = objs.map((name) => {
      const isEx = excluded.has(name.toLowerCase());
      const safe = esc(name);
      return `
        <label style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border-radius:8px;background:var(--bg-surface);border:1px solid ${isEx ? 'var(--danger)' : 'var(--border)'};cursor:pointer">
          <span style="display:flex;align-items:center;gap:8px;min-width:0">
            <input type="checkbox" class="ex-chk" value="${safe}" ${isEx || !isActive ? 'disabled' : ''}>
            <b style="font-family:var(--mono);font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${safe}</b>
          </span>
          <span class="status-tag ${isEx ? 'fail' : 'done'}">${isEx ? 'İptal Edildi' : 'Aktif'}</span>
        </label>`;
    }).join("");

    const note = isActive
      ? `<p style="color:var(--text-sec);font-size:12.5px">Baskıdan çıkarmak istediğiniz nesneleri seçin. Seçilenler yazıcıya <code>excludeObjects</code> komutuyla gönderilir ve 3D'de kırmızı olur.</p>`
      : `<p style="color:var(--warn);font-size:12.5px">Şu an aktif baskı yok — Exclude Object yalnız baskı devam ederken veya duraklatıldığında çalışır. Önizlemeyi kaldırmak için 'Önizlemeyi Kapat' butonunu kullanabilirsiniz.</p>`;

    const btns = [{ label: window.t("close") }];
    if (!isActive && loadedGcodeName) {
      btns.push({ label: "Önizlemeyi Kapat", cls: "btn-danger", onClick: closePreview });
    }
    if (isActive) {
      btns.push({
        label: "Seçili Nesneleri İptal Et",
        cls: "btn-danger",
        onClick: () => {
          const picked = [...document.querySelectorAll(".ex-chk:checked")].map(el => el.value);
          if (!picked.length) { toast("Lütfen en az bir nesne seçin", "warn"); return; }
          openModal("Seçili Nesneleri İptal Et?", `<p style="color:var(--text-sec)"><b>${picked.map(esc).join(", ")}</b> baskıdan kalıcı olarak çıkarılacak. Onaylıyor musunuz?</p>`, [
            { label: window.t("close") },
            { label: window.t("confirm"), cls: "btn-danger", onClick: () => { if (api.set({ excludeObjects: picked })) toast(`İptal edildi: ${picked.join(", ")}`, "warn"); else toast("Bağlantı yok — komut gönderilemedi", "err"); } }
          ]);
        }
      });
    }
    openModal("Baskı Nesneleri (Exclude Object)", `${note}<div style="display:flex;flex-direction:column;gap:6px;max-height:280px;overflow-y:auto">${rows}</div>`, btns);
  }

  /* ==================== RENDER LIVE STATE ==================== */
  function updateMeshViews(matrix) {
    const resetStats = () => {
      for (const id of ["ms-min","ms-max","ms-range","mesh-sc-max","mesh-sc-min","mesh-large-stats"]) $(id).textContent = "--";
      $("mesh-large-stats").innerHTML = "--";
    };
    if (!matrix) {
      resetStats();
      if (meshMini) meshMini.clearMatrix();
      if (meshLarge) meshLarge.clearMatrix();
      return;
    }
    const stats = meshMini ? meshMini.setMatrix(matrix) : null;
    if (meshLarge) meshLarge.setMatrix(matrix);
    if (!stats) resetStats();
    if (stats) {
      $("ms-min").textContent = stats.min.toFixed(2) + " mm";
      $("ms-max").textContent = stats.max.toFixed(2) + " mm";
      $("ms-range").textContent = stats.range.toFixed(2) + " mm";
      $("mesh-sc-max").textContent = (stats.max >= 0 ? "+" : "") + stats.max.toFixed(2);
      $("mesh-sc-min").textContent = (stats.min >= 0 ? "+" : "") + stats.min.toFixed(2);
      $("mesh-large-stats").innerHTML = `Min: <b>${stats.min.toFixed(3)} mm</b> | Max: <b>${stats.max.toFixed(3)} mm</b> | Toplam Sapma: <b>${stats.range.toFixed(3)} mm</b> | Ortalama: <b>${stats.mean.toFixed(3)} mm</b> | Nokta: <b>${stats.count}</b>`;
    }
  }

  function updateBulkBtn() {
    const b = $("btn-files-bulk-del");
    if (!b) return;
    b.disabled = selectedFiles.size === 0;
    b.textContent = `Seçilenleri Sil (${selectedFiles.size})`;
  }

  // Single source of truth for what the Files view shows (also used by "Select All")
  function getVisibleFiles(files) {
    const q = ($("file-search").value || "").toLowerCase();
    const sort = $("file-sort").value;
    const list = (files || []).filter(f => f.name.toLowerCase().includes(q));
    if (sort === "name") list.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === "size") list.sort((a, b) => b.size - a.size);
    else list.sort((a, b) => b.mtime - a.mtime);
    return { all: list, shown: list.slice(0, fileViewMode === "grid" ? 80 : 120) };
  }

  function renderFiles(files) {
    // prune selections that no longer exist on the printer
    const present = new Set((files || []).map(f => f.fullPath));
    for (const fp of [...selectedFiles]) if (!present.has(fp)) selectedFiles.delete(fp);
    const vis = getVisibleFiles(files);
    const shown = new Set(vis.shown.map(f=>f.fullPath));
    for (const fp of selectedFiles) if (!shown.has(fp)) selectedFiles.delete(fp);
    updateBulkBtn();
    const list = vis.all;

    $("files-count").textContent = `(${list.length})`;
    const box = $("files-container");
    if (!list.length) {
      box.className = "";
      box.innerHTML = `<div style="padding:20px;text-align:center;color:var(--text-sec)">G-code dosyası bulunamadı.</div>`;
      return;
    }

    if (fileViewMode === "grid") {
      box.className = "files-grid";
      box.innerHTML = vis.shown.map(f => {
        const chk = selectedFiles.has(f.fullPath) ? "checked" : "";
        const safeName = esc(f.name);
        return `
        <div class="file-card" style="${chk ? 'border-color:var(--accent)' : ''}">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;font-size:12px;color:var(--text-sec)">
              <input type="checkbox" class="file-chk" data-fp="${encodeURIComponent(f.fullPath)}" ${chk}> Seç
            </label>
            <span style="font-size:11.5px;color:var(--text-sec)">${fmtSize(f.size)}</span>
          </div>
          ${f.thumbUrl ? `<img class="file-thumb" src="${esc(f.thumbUrl)}" alt="">` : ""}
          <div class="file-title">${safeName}</div>
          <div class="file-meta">
            <span>${f.layerHeight ? f.layerHeight.toFixed(2) + " mm" : "--"}</span>
            <span>${f.filamentMm ? (f.filamentMm / 1000).toFixed(2) + " m" : "--"}</span>
          </div>
          <div style="display:flex;gap:5px;margin-top:auto">
            <button class="btn btn-accent" style="flex:1;height:32px;font-size:12px" data-act-preview="${encodeURIComponent(f.name)}">${window.t("preview_3d")}</button>
            <button class="btn btn-solid-accent" style="flex:1;height:32px;font-size:12px" data-act-print="${encodeURIComponent(f.fullPath)}">${window.t("start_print")}</button>
            <a class="btn" style="height:32px;padding:0 9px;font-size:12px;text-decoration:none" href="${esc(f.downloadUrl)}" download="${safeName}" title="İndir">⬇</a>
            <button class="btn btn-danger" style="height:32px;padding:0 9px;font-size:12px" data-act-del="${encodeURIComponent(f.fullPath)}">✕</button>
          </div>
        </div>`;
      }).join("");
    } else {
      box.className = "";
      box.innerHTML = `<table class="data-table"><thead><tr><th style="width:36px"></th><th>Dosya</th><th>Boyut</th><th>Katman</th><th>Filament</th><th>İşlem</th></tr></thead><tbody>` +
        vis.shown.map(f => {
          const chk = selectedFiles.has(f.fullPath) ? "checked" : "";
          const safeName = esc(f.name);
          return `
          <tr>
            <td><input type="checkbox" class="file-chk" data-fp="${encodeURIComponent(f.fullPath)}" ${chk}></td>
            <td><b>${safeName}</b></td>
            <td>${fmtSize(f.size)}</td>
            <td>${f.layerHeight ? f.layerHeight.toFixed(2) + " mm" : "--"}</td>
            <td>${f.filamentMm ? (f.filamentMm / 1000).toFixed(2) + " m" : "--"}</td>
            <td style="display:flex;gap:5px">
              <button class="btn btn-accent" style="height:30px;font-size:12px" data-act-preview="${encodeURIComponent(f.name)}">3D</button>
              <button class="btn btn-solid-accent" style="height:30px;font-size:12px" data-act-print="${encodeURIComponent(f.fullPath)}">Başlat</button>
              <a class="btn" style="height:30px;padding:0 9px;font-size:12px;text-decoration:none" href="${esc(f.downloadUrl)}" download="${safeName}" title="İndir">⬇</a>
              <button class="btn btn-danger" style="height:30px;font-size:12px" data-act-del="${encodeURIComponent(f.fullPath)}">Sil</button>
            </td>
          </tr>`;
        }).join("") + `</tbody></table>`;
    }

    box.querySelectorAll(".file-thumb").forEach(img => { img.onerror = () => { img.hidden = true; }; });
    box.querySelectorAll(".file-chk").forEach(cb => cb.onchange = () => {
      const fp = decodeURIComponent(cb.dataset.fp);
      if (cb.checked) selectedFiles.add(fp); else selectedFiles.delete(fp);
      updateBulkBtn();
    });
    updateBulkBtn();

    box.querySelectorAll("[data-act-preview]").forEach(b => b.onclick = () => {
      const fn = decodeURIComponent(b.dataset.actPreview);
      switchView("overview");
      loadGcodeIntoViewer(fn, true);
    });
    box.querySelectorAll("[data-act-print]").forEach(b => b.onclick = () => {
      const fp = decodeURIComponent(b.dataset.actPrint);
      openModal("Baskıyı Başlat?", `<p style="color:var(--text-sec)"><b>${esc(fp.split("/").pop())}</b> yazdırılsın mı?</p>`, [
        { label: window.t("close") },
        { label: window.t("start_print"), cls: "btn-solid-accent", onClick: () => { api.set({ opGcodeFile: "printprt:" + fp }); toast("Baskı başlatıldı"); switchView("overview"); } }
      ]);
    });
    box.querySelectorAll("[data-act-del]").forEach(b => b.onclick = () => {
      const fp = decodeURIComponent(b.dataset.actDel);
      openModal("Dosyayı Sil?", `<p style="color:var(--text-sec)"><b>${esc(fp.split("/").pop())}</b> kalıcı olarak silinsin mi?</p>`, [
        { label: window.t("close") },
        { label: window.t("delete"), cls: "btn-danger", onClick: () => { api.set({ opGcodeFile: "deleteprt:" + fp }); selectedFiles.delete(fp); setTimeout(() => api.get({ reqGcodeFile: 1 }), 700); } }
      ]);
    });
  }

  function renderHistory(list) {
    const tb = $("history-tbody");
    if (!list || !list.length) {
      tb.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-sec)">Kayıt yok</td></tr>`;
      return;
    }
    tb.innerHTML = list.slice(0, 80).map(h => {
      const name = esc((h.filename || "").split("/").pop());
      const dt = h.starttime ? new Date(h.starttime * 1000).toLocaleString() : "--";
      const fil = h.usagematerial ? (h.usagematerial / 1000).toFixed(2) + " m" : "--";
      let tag = `<span class="status-tag cancel">${window.t("state_cancelled")}</span>`;
      if (h.printfinish === 1) tag = `<span class="status-tag done">${window.t("state_complete")}</span>`;
      else if (h.printfinish === 2 || h.printfinish === -1) tag = `<span class="status-tag fail">${window.t("state_failed")}</span>`;
      return `<tr><td><b>${name}</b></td><td>${dt}</td><td>${fmtTime(h.usagetime)}</td><td>${fil}</td><td>${tag}</td><td><button class="btn btn-danger" style="height:28px;padding:0 9px;font-size:12px" data-hist-del="${esc(h.id)}">✕</button></td></tr>`;
    }).join("");
    tb.querySelectorAll("[data-hist-del]").forEach(b => b.onclick = () => {
      const id = parseInt(b.dataset.histDel, 10);
      if (Number.isNaN(id)) return;
      api.set({ deleteHistory: [id] });
      toast("Kayıt silindi");
      setTimeout(() => api.get({ reqHistory: 1 }), 600);
    });
  }

  let lastFilesSig = "";
  let lastHistSig = "";
  let lastMeshSig = "";
  let lastChartTs = 0;
  let lastLoadFailMs = 0;
  let lastFastDomMs = 0;
  let panelHost = api.host;
  function onStateUpdate(s, kind) {
    // Fast-path for Method 2 raw trapq kinematic horizon batches (zero DOM churn!)
    if (kind === "fast_tq") {
      if (viewer && !previewingOtherFile && viewer.ingestTrapq) {
        viewer.ingestTrapq(s.trapqBatch, s.trapqPt, s.trapqPerfMs);
      }
      return;
    }
    // Fast-path for 66 Hz position packets: always update 3D state immediately, throttle heavy DOM layout & skip DOM while hidden!
    if (kind === "fast_pos" && panelHost === api.host) {
      const activeJob = s.state === 1 || s.state === 5;
      const dispLayer = s.state === 2 ? (s.lastValidLayer || s.TotalLayer) : s.layer;
      const pct = activeJob || s.state === 2 ? Math.max(0, Math.min(100, s.printProgress)) : 0;
      if (viewer && !previewingOtherFile) {
        viewer.syncLiveState({
          stamp: s.positionStamp,
          paused: s.state === 5,
          jobKey: s.printFileName + "|" + (s.printId || ""),
          isPrinting: activeJob,
          layer: dispLayer,
          progress: pct,
          curPosition: s.curPosition,
          currentObject: s.current_object,
          excludedObjects: s.excluded_objects
        });
      }
      if (typeof document !== "undefined" && document.hidden) return;
      const nowMs = Date.now();
      if (nowMs - lastFastDomMs < 65) return;
      lastFastDomMs = nowMs;
      if (s.curPosition.valid) {
        $("pos-x").textContent = s.curPosition.x.toFixed(2);
        $("pos-y").textContent = s.curPosition.y.toFixed(2);
        $("pos-z").textContent = s.curPosition.z.toFixed(2);
      }
      const hudLayer = (activeJob && dispLayer === 0 && viewer && viewer.activePrintLayer > 0) ? viewer.activePrintLayer : dispLayer;
      $("stat-layer").textContent = `${hudLayer} / ${s.TotalLayer || (viewer && viewer.parsed && viewer.parsed.meta.totalLayers) || 0}`;
      return;
    }
    if (panelHost !== api.host) {
      panelHost = api.host;
      sysMetrics = null;
      lastFilesSig = lastHistSig = lastMeshSig = null;
      selectedFiles.clear();
      lastChartTs = -1;
      lastLoadFailMs = 0;
      closePreview();
    }
    // Connection header & offline banner
    const dot = $("top-conn-dot");
    const txt = $("top-conn-text");
    $("offline-banner").classList.toggle("show", !s.connected);
    document.body.classList.toggle("is-offline", !s.connected);
    const sysPill = $("sys-conn-pill");
    if (sysPill) sysPill.className = "state-pill " + (s.connected ? "ready" : "error");
    if (s.connected) {
      dot.className = "status-dot online";
      txt.textContent = `Creality | ${window.t("connected")} (${api.host})`;
    } else {
      dot.className = "status-dot offline";
      txt.textContent = `Creality | ${window.t("disconnected")} (${api.host})`;
    }
    $("top-device-name").textContent = s.hostname || "Ender-3 V3 KE";
    const fwMatch = (s.modelVersion || "").match(/DWIN sw ver:([^;]+)/);
    $("side-fw-ver").textContent = `${s.model || "F005"} • ${fwMatch ? fwMatch[1] : "Klipper"}`;

    // Temperatures
    const setTemp = (valEl, tEl, stEl, cur, tgt) => {
      valEl.textContent = s.connected ? `${cur.toFixed(1)} °C` : `--.- °C`;
      tEl.textContent = `${tgt} °C`;
      if (!s.connected) { stEl.textContent = "--"; stEl.className = "temp-state"; }
      else if (tgt > 0 && cur < tgt - 1.5) { stEl.textContent = window.t("heating"); stEl.className = "temp-state heating"; }
      else if (tgt === 0 && cur > 45) { stEl.textContent = window.t("cooling"); stEl.className = "temp-state cooling"; }
      else if (tgt > 0 && cur > tgt + 1.5) { stEl.textContent = window.t("cooling"); stEl.className = "temp-state cooling"; }
      else if (tgt > 0) { stEl.textContent = window.t("stable"); stEl.className = "temp-state"; }
      else { stEl.textContent = window.t("idle"); stEl.className = "temp-state"; }
    };
    setTemp($("val-nozzle"), $("val-nozzle-t"), $("state-nozzle"), s.nozzleTemp, s.targetNozzleTemp);
    setTemp($("val-bed"), $("val-bed-t"), $("state-bed"), s.bedTemp0, s.targetBedTemp0);
    setTemp($("ck-nozzle"), $("ck-nozzle-t"), $("ck-nozzle-st"), s.nozzleTemp, s.targetNozzleTemp);
    setTemp($("ck-bed"), $("ck-bed-t"), $("ck-bed-st"), s.bedTemp0, s.targetBedTemp0);
    updateExcludeBadge();

    // Speed, Flow, Fan
    $("val-speed").textContent = `${s.curFeedratePct} %`;
    $("val-flow").textContent = `${s.curFlowratePct} %`;
    $("val-fan").textContent = `${s.modelFanPct} %`;

    // Track real session events for System Center timeline
    if (lastConnState !== s.connected) {
      lastConnState = s.connected;
      pushSysEvent(s.connected ? "ok" : "err", s.connected ? `WebSocket bağlandı (${api.host}:9999)` : `WebSocket bağlantısı kesildi (${api.host})`);
    }
    // Only compare print states once real printer telemetry has arrived (avoids a false "print complete" chime on page load)
    if (s.lastUpdateMs > 0) {
      if (lastPrintState !== null && lastPrintState !== s.state) {
        const names = { 0: "Başlatılıyor", 1: "Baskı Başladı", 2: "Baskı Tamamlandı", 3: "Baskı İptal Edildi", 4: "Boşta", 5: "Baskı Duraklatıldı" };
        pushSysEvent(s.state === 3 ? "warn" : "ok", `Yazıcı durumu: ${names[s.state] || s.state}`);
        if (s.state === 2) sendDesktopAlert("NEBULA CONTROL", "Baskı tamamlandı!", "ok");
      }
      lastPrintState = s.state;
    }
    if (s.materialStatus === 1 && lastMatStatus === 0) {
      pushSysEvent("err", "Filament bitti uyarısı!");
      sendDesktopAlert("NEBULA CONTROL", "Filament bitti! Baskı kontrol edilmeli.", "err");
    }
    lastMatStatus = s.materialStatus;
    const curErr = (s.err && s.err.errcode) ? s.err.errcode : 0;
    if (curErr !== 0 && curErr !== lastErrCode) {
      pushSysEvent("err", `Yazıcı hata kodu: ${curErr}`);
      sendDesktopAlert("NEBULA CONTROL", `Yazıcı hata kodu: ${curErr}`, "err");
    }
    lastErrCode = curErr;

    // Coordinates & Motion safety lock
    const printing = s.state === 1;
    const paused = s.state === 5;
    const activeJob = printing || paused;
    $("pos-x").textContent = s.curPosition.valid ? s.curPosition.x.toFixed(2) : "--";
    $("pos-y").textContent = s.curPosition.valid ? s.curPosition.y.toFixed(2) : "--";
    $("pos-z").textContent = s.curPosition.valid ? s.curPosition.z.toFixed(2) : "--";
    $("val-zoff").textContent = s.curZOffset.toFixed(2);
    $("cal-zoff-val").textContent = s.curZOffset.toFixed(3) + " mm";
    $("motion-lock-lbl").textContent = printing ? "🔒 Baskıda kilitli" : "";
    document.querySelectorAll("[data-jog]").forEach(b => { b.disabled = !s.connected || printing; });
    // Homing is unsafe on a printing OR paused job (gantry would crash into the half-printed part)
    document.querySelectorAll("[data-home]").forEach(b => { b.disabled = !s.connected || activeJob; });
    for (const id of ["btn-auto-level", "btn-pid-nozzle", "btn-pid-bed", "btn-cal-clear"]) {
      const el = $(id); if (el) el.disabled = !s.connected || activeJob;
    }
    const pwr = $("btn-power"); if (pwr) pwr.dataset.locked = activeJob ? "1" : "";
    if (!activeJob && previewingOtherFile) { previewingOtherFile = false; $("preview-notice").classList.remove("show"); }

    // Print state pill (hidden when idle so "Baskıya Hazır" is not duplicated!)
    const pill = $("job-state-pill");
    const stText = $("job-state-text");
    pill.className = "state-pill";
    if (printing) { pill.style.display = "inline-flex"; pill.classList.add("printing"); stText.textContent = window.t("state_printing"); }
    else if (paused) { pill.style.display = "inline-flex"; pill.classList.add("paused"); stText.textContent = window.t("state_paused"); }
    else if (s.state === 2) { pill.style.display = "inline-flex"; pill.classList.add("printing"); stText.textContent = window.t("state_complete"); }
    else if (s.state === 3) { pill.style.display = "inline-flex"; pill.classList.add("error"); stText.textContent = window.t("state_cancelled"); }
    else { pill.style.display = "none"; }

    $("btn-pause").disabled = !s.connected || !printing;
    $("btn-resume").disabled = !s.connected || !paused;
    $("btn-cancel").disabled = !s.connected || !activeJob;

    // Progress & Job info (NEVER use dProgress; preserve lastValidLayer on state==2)
    const dispLayer = s.state === 2 ? (s.lastValidLayer || s.TotalLayer) : s.layer;
    const pct = activeJob || s.state === 2 ? Math.max(0, Math.min(100, s.printProgress)) : 0;
    $("prog-pct").textContent = `${pct}%`;
    $("prog-bar").style.width = `${pct}%`;
    $("stat-elapsed").textContent = activeJob || s.state === 2 ? fmtTime(s.printJobTime) : "--";
    $("stat-remain").textContent = activeJob ? fmtTime(s.printLeftTime) : "--";
    $("stat-layer").textContent = `${dispLayer} / ${s.TotalLayer || 0}`;
    $("stat-eta").textContent = activeJob && s.printLeftTime > 0 ? new Date(Date.now() + s.printLeftTime * 1000).toTimeString().slice(0, 5) : "--";
    $("stat-fil").textContent = s.usedMaterialLength > 0 ? `${(s.usedMaterialLength / 1000).toFixed(2)} m` : "--";

    if (!activeJob || !s.connected || previewingOtherFile || !s.curPosition.valid) $("v3d-timing").style.display = "none";
    // Auto-load active G-code into 3D viewer
    if (activeJob && s.printFileName && !previewingOtherFile) {
      const base = s.printFileName.split("/").pop();
      if (base && base !== loadedGcodeName && Date.now() - lastLoadFailMs > 5000) {
        loadGcodeIntoViewer(base, false);
      }
    }
    if (viewer && !previewingOtherFile) {
      viewer.syncLiveState({
        stamp: s.positionStamp,
        paused: s.state === 5,
        jobKey: s.printFileName + "|" + (s.printId || ""),
        isPrinting: activeJob,
        layer: dispLayer,
        progress: pct,
        curPosition: s.curPosition,
        currentObject: s.current_object,
        excludedObjects: s.excluded_objects
      });
    }
    // Count Layer 1 properly in HUD even while Creality WS still reports layer=0 on first layer
    const hudLayer = (activeJob && dispLayer === 0 && viewer && viewer.activePrintLayer > 0) ? viewer.activePrintLayer : dispLayer;
    $("stat-layer").textContent = `${hudLayer} / ${s.TotalLayer || (viewer && viewer.parsed && viewer.parsed.meta.totalLayers) || 0}`;
    if (viewer && !previewingOtherFile && activeJob && viewer.followLive && viewer.parsed) {
      const totalL = Math.max(1, s.TotalLayer || viewer.parsed.meta.totalLayers || 1);
      const curL = Math.min(totalL, Math.max(0, hudLayer));
      const sl = $("v3d-layer-slider");
      sl.max = totalL;
      sl.value = curL;
      $("v3d-layer-badge").innerHTML = `${window.t("layer")}<br>${curL} / ${totalL}`;
    }

    // Update chart (only when a new 2s temp sample arrives), mesh, files, history, system
    const lastTs = api.tempHistory.length ? api.tempHistory[api.tempHistory.length - 1].t : 0;
    if (tempChart && lastTs !== lastChartTs) { lastChartTs = lastTs; tempChart.update(api.tempHistory); }
    if (s.probedMatrix && Array.isArray(s.probedMatrix.val)) {
      const sig = JSON.stringify(s.probedMatrix.val);
      if (sig !== lastMeshSig) { lastMeshSig = sig; updateMeshViews(s.probedMatrix); }
    } else if (lastMeshSig !== "") {
      lastMeshSig = "";
      updateMeshViews(null);
    }
    const fSig = s.files.map(f => `${f.fullPath}:${f.size}:${f.mtime}`).join("|");
    if (fSig !== lastFilesSig) {
      lastFilesSig = fSig;
      renderFiles(s.files);
      const rec = $("idle-recent-files");
      if (rec && !s.files.length) { rec.innerHTML = ""; if (!loadedGcodeName) $("v3d-idle-bar").style.display = "none"; }
      if (rec && s.files.length) {
        const top3 = [...s.files].sort((a, b) => b.mtime - a.mtime).slice(0, 3);
        rec.innerHTML = `<span style="font-size:11.5px;color:var(--text-sec)">Son:</span>` +
          top3.map(f => `<button class="recent-chip" data-recent="${encodeURIComponent(f.name)}" title="${esc(f.name)}">${esc(f.name)}</button>`).join("");
        rec.querySelectorAll("[data-recent]").forEach(b => b.onclick = () => loadGcodeIntoViewer(decodeURIComponent(b.dataset.recent), true));
        if (!loadedGcodeName) $("v3d-idle-bar").style.display = "inline-flex";
      }
    }
    const hSig = s.historyList.map(h => `${h.id}:${h.printfinish}:${h.usagetime}`).join("|");
    if (hSig !== lastHistSig) {
      lastHistSig = hSig;
      renderHistory(s.historyList);
    }

    if (activeView === "system") renderSystemCenter(s, activeJob);
  }

  function renderSystemCenter(s, activeJob) {
    // 1. Header status & timestamp
    $("sys-conn-dot").className = "status-dot " + (s.connected ? "online" : "offline");
    $("sys-conn-lbl").textContent = s.connected ? `Bağlı (${api.host})` : "Bağlantı Kesildi";
    $("sys-last-upd").textContent = "Son güncelleme: " + (s.lastUpdateMs ? new Date(s.lastUpdateMs).toLocaleTimeString() : "--");
    $("sys-model-badge").textContent = s.model || "F005";

    // 2. Device Identity + Parsed Firmware Badges (zero fake values)
    const fw = parseModelVersion(s.modelVersion);
    const m = sysMetrics;
    $("sys-id-grid").innerHTML = [
      ["Hostname", esc(s.hostname || "--")],
      ["IP Adresi", esc(api.host)],
      ["Donanım Modeli", esc(s.model || "F005")],
      ["Seri Numarası", m && m.sn ? esc(m.sn) : "API raporlamıyor"],
      ["Çalışma Süresi", m && m.uptime_s != null ? fmtTime(m.uptime_s) : "API raporlamıyor"],
      ["Bağlantı", s.connected ? "WebSocket :9999 Aktif" : "Çevrimdışı"]
    ].map(([k, v]) => `<div class="id-item"><span>${k}</span><b>${v}</b></div>`).join("");

    $("sys-fw-badges").innerHTML = [
      ["DWIN HW", fw.dwinHw || "Raporlanmıyor", !!fw.dwinHw],
      ["DWIN SW", fw.dwinSw || "Raporlanmıyor", !!fw.dwinSw],
      ["Printer HW", fw.printerHw || "Raporlanmıyor", !!fw.printerHw],
      ["Printer SW", fw.printerSw || "Raporlanmıyor", !!fw.printerSw]
    ].map(([k, v, ok]) => `<div class="fw-badge ${ok ? 'accent' : ''}"><span>${k}:</span><b>${esc(v)}</b></div>`).join("");

    // 3. System Health Diagnostics (10 real components)
    const hasErr = s.err && s.err.errcode && s.err.errcode !== 0;
    const health = [
      ["Klipper", s.connected ? "ok" : "off", s.connected ? "Çalışıyor" : "Bilinmiyor"],
      ["MCU (GD32F303)", s.connected && !hasErr ? "ok" : hasErr ? "err" : "off", s.connected ? (hasErr ? "Hata" : "Bağlı") : "Çevrimdışı"],
      ["Web Server", s.connected ? "ok" : "off", s.connected ? ":80 / :9999 Aktif" : "Erişilemiyor"],
      ["Ağ Bağlantısı", s.connected ? "ok" : "err", s.connected ? api.host : "Koptu"],
      ["Kamera", camIsLive ? "ok" : "off", camIsLive ? "Canlı Akış" : "Bağlı değil"],
      ["Nozül Sensörü", s.nozzleTemp > 0 ? "ok" : "off", s.nozzleTemp > 0 ? `${s.nozzleTemp.toFixed(1)} °C` : "Veri yok"],
      ["Tabla Sensörü", s.bedTemp0 > 0 ? "ok" : "off", s.bedTemp0 > 0 ? `${s.bedTemp0.toFixed(1)} °C` : "Veri yok"],
      ["Filament Sensörü", !s.connected ? "off" : (s.materialStatus ? "warn" : "ok"), !s.connected ? "Bilinmiyor" : (s.materialStatus ? "Filament Bitti!" : "Normal (Filament Var)")],
      ["Güç Kurtarma (PLR)", !s.connected ? "off" : (s.powerLoss ? "warn" : "ok"), !s.connected ? "Bilinmiyor" : (s.powerLoss ? "Kurtarma Bekliyor" : "Hazır")],
      ["Aktif Hata Kodu", hasErr ? "err" : "ok", hasErr ? `Kod ${s.err.errcode}` : "0 (Temiz)"]
    ];
    $("sys-health-grid").innerHTML = health.map(([lbl, st, val]) => `
      <div class="health-item">
        <span class="health-lbl"><span class="h-dot ${st}"></span>${lbl}</span>
        <span class="health-val">${esc(val)}</span>
      </div>
    `).join("");

    // 4. Live System Resources (Uses real /downloads/original/sys_metrics.json if deployed; honest N/A otherwise)
    const memPct = m && m.mem_total_kb > 0 ? Math.round((m.mem_used_kb / m.mem_total_kb) * 100) : 0;
    const diskPct = m && m.disk_total_kb > 0 ? Math.round((m.disk_used_kb / m.disk_total_kb) * 100) : 0;
    $("sys-res-grid").innerHTML = [
      ["CPU", m ? `${m.cpu_pct}%` : "N/A", m ? "Ingenic X2000 (/proc/stat)" : "Stok WS /proc/stat raporlamıyor", m ? m.cpu_pct : 0],
      ["RAM", m ? `${memPct}%` : "N/A", m ? `${(m.mem_used_kb/1024).toFixed(0)} / ${(m.mem_total_kb/1024).toFixed(0)} MB` : "Stok WS /proc/meminfo raporlamıyor", memPct],
      ["Depolama", m ? `${diskPct}%` : `${s.files.length} dosya`, m ? `${(m.disk_free_kb/1048576).toFixed(2)} / ${(m.disk_total_kb/1048576).toFixed(2)} GB boş (/usr/data)` : "Kapasite /df stok WS'de yok", diskPct],
      ["SoC Sıcaklığı", m && m.soc_temp_c != null ? `${m.soc_temp_c} °C` : "Sensör Yok", m ? "Ingenic X2000 çekirdeğinde termal sensör yok" : "Stok WS thermal raporlamıyor", 0],
      ["Ağ", s.connected ? "Aktif" : "Yok", m ? `${api.host} • RX ${(m.net_rx_bytes/1048576).toFixed(1)} MB / TX ${(m.net_tx_bytes/1048576).toFixed(1)} MB` : `${api.host} (WS :9999)`, s.connected ? 100 : 0],
      ["Uptime", m ? fmtTime(m.uptime_s) : "N/A", m ? "/proc/uptime (canlı)" : "Stok WS /proc/uptime raporlamıyor", 0]
    ].map(([t, val, sub, pct]) => `
      <div class="res-card">
        <div class="res-hdr"><span>${t}</span></div>
        <div class="res-val">${esc(val)}</div>
        ${pct > 0 ? `<div class="res-bar"><div class="res-bar-fill" style="width:${Math.min(100, pct)}%"></div></div>` : ""}
        <div class="res-sub">${esc(sub)}</div>
      </div>
    `).join("");

    // 5. Usage KPIs (real device counters + real historyList breakdown)
    const hist = s.historyList || [];
    const hOk = hist.filter(h => h.printfinish === 1).length;
    const hFail = hist.filter(h => h.printfinish === 2 || h.printfinish === -1).length;
    const hCancel = Math.max(0, hist.length - hOk - hFail);
    const avgSec = s.totalJob > 0 ? Math.round((s.totalUsageTime || 0) / s.totalJob) : 0;
    const rate = hist.length > 0 ? Math.round((hOk / hist.length) * 100) + "%" : "—";
    const emptySub = hist.length ? "Geçmiş kayıt" : "Geçmiş temiz (yeni baskı bekleniyor)";

    $("sys-kpi-grid").innerHTML = [
      ["Toplam Baskı", String(s.totalJob || 0), hist.length ? "Kayıtlı iş" : "Geçmiş boş"],
      ["Toplam Süre", fmtTime(s.totalUsageTime || 0), "Baskı zamanı"],
      ["Toplam Filament", `${((s.totalUsageMaterial || 0) / 1000).toFixed(2)} m`, "Harcanan metre"],
      ["Ortalama Süre", fmtTime(avgSec), "İş başına"],
      ["Başarılı", String(hOk), emptySub],
      ["İptal Edilen", String(hCancel), emptySub],
      ["Başarısız", String(hFail), emptySub],
      ["Başarı Oranı", rate, hist.length ? `${hist.length} kayıt üzerinden` : "İlk baskıdan sonra hesaplanır"]
    ].map(([lbl, num, sub]) => `
      <div class="kpi-box">
        <div class="kpi-num">${num}</div>
        <div class="kpi-lbl">${lbl}</div>
        <div style="font-size:11.5px;color:var(--text-muted)">${sub}</div>
      </div>
    `).join("");

    // 6. Hardware & Safety Limits (Read-Only)
    $("sys-hw-kv").innerHTML = [
      ["Baskı Hacmi", "220 × 220 × 240 mm"],
      ["Max Nozül Sıcaklığı", `${s.maxNozzleTemp || 300} °C`],
      ["Max Tabla Sıcaklığı", `${s.maxBedTemp || 100} °C`],
      ["Max Hız / İvme", `${s.velocityLimits || "--"} mm/s • ${s.accelerationLimits || "--"} mm/s²`],
      ["Donanım Modeli", esc(`${s.model || "F005"} (Ender-3 V3 KE)`)],
      ["İşlemci Mimarisi", "Ingenic X2000 (MIPS32r2 Dual-Core)"],
      ["Linux Kernel", m && m.kernel ? esc(m.kernel) : "4.4.94"],
      ["MCU", "GD32F303RET6 (Klipper)"],
      ["Sensörler", "CR-Touch, Filament, Nozül/Tabla NTC"]
    ].map(([k, v]) => `<div class="kv-row"><span>${k}</span><b>${v}</b></div>`).join("");

    // 6b. Kinematics & Printer Quick Controls (merged into System Center)
    $("kinematics-kv").innerHTML = [
      ["Max Hız", s.velocityLimits ? s.velocityLimits + " mm/s" : "--"],
      ["Max İvme", s.accelerationLimits ? s.accelerationLimits + " mm/s²" : "--"],
      ["Köşe Hızı", s.cornerVelocityLimits ? s.cornerVelocityLimits + " mm/s" : "--"],
      ["Pressure Advance", s.pressureAdvance || "--"],
      ["Smooth Time", s.smoothTime || "--"],
      ["Anlık Hız / Akış", `${s.realTimeSpeed.toFixed(1)} mm/s • ${s.realTimeFlow.toFixed(1)} mm³/s`]
    ].map(([k, v]) => `<div class="kv-row"><span>${k}</span><b>${esc(v)}</b></div>`).join("");
    $("btn-motor-off").disabled = !s.connected || activeJob;
    $("btn-extrude-in").disabled = !s.connected || activeJob;
    $("btn-extrude-out").disabled = !s.connected || activeJob;

    // 7. Service safety lock during active print
    $("sys-svc-lock").textContent = activeJob ? "🔒 Aktif baskıda riskli işlemler kilitli" : "";
    $("btn-restart-klipper").disabled = !s.connected || activeJob;
    $("btn-restart-fw").disabled = !s.connected || activeJob;
    $("sys-err-desc").textContent = hasErr
      ? `Aktif Hata Kodu: ${s.err.errcode} (key ${s.err.key}). Temizlemek fiziksel arızayı gidermez.`
      : "Aktif hata kodu yok. Temizlemek fiziksel arızayı gidermez.";
  }

  /* ==================== INIT & EVENT WIRING ==================== */
  window.addEventListener("DOMContentLoaded", () => {
    // Theme & Language & Settings
    if (localStorage.getItem("nc_theme") === "light") document.body.classList.add("theme-light");
    applyI18n();

    $("set-printer-ip").value = api.host;
    $("set-cam-url").value = getCamUrl();
    $("set-perf-mode").checked = localStorage.getItem("nc_perf_mode") === "1";
    $("set-blue-trail").checked = localStorage.getItem("nc_blue_trail") === "1";
    $("set-blue-trail").onchange = (e) => { if (viewer && viewer.setBlueTrail) viewer.setBlueTrail(e.target.checked); };
    $("set-alerts").checked = localStorage.getItem("nc_alerts") === "1";
    $("sidebar-printer-card").onclick = () => switchView("system");

    // Init 3D Viewer, Chart, Bed Mesh
    viewer = new window.GcodeViewer3D($("v3d-wrap"), {
      onFrame: (stamp, delay) => {
        const s = api.state;
        if (!s.connected || stamp !== s.positionStamp || previewingOtherFile || ![1,5].includes(s.state)) return;
        const label = $("v3d-timing");
        const gap = s.positionInterval == null ? "—" : Math.round(s.positionInterval);
        label.textContent = (localStorage.getItem("nc_lang")==="en" ? "Packet " : "Paket ") + gap + " ms · " +
          (localStorage.getItem("nc_lang")==="en" ? "Render " : "Çizim ") + Math.round(delay) + " ms";
        label.style.display = "inline-flex";
      },
      onObjectSelect: (objName) => {
        if (objName) {
          $("v3d-obj-name").textContent = objName;
          $("v3d-obj-bar").style.display = "inline-flex";
        } else {
          $("v3d-obj-bar").style.display = "none";
        }
      }
    });
    tempChart = new window.TempChart($("temp-chart"));
    meshMini = new window.BedMeshView($("mesh-mini"), { seamlessBg: true });
    meshLarge = new window.BedMeshView($("mesh-large"), { seamlessBg: false });

    // Navigation clicks (flat Calibration menu — no sub-items)
    document.querySelectorAll(".nav-item").forEach(btn => {
      btn.onclick = () => switchView(btn.dataset.view);
    });
    $("btn-sidebar-toggle").onclick = () => {
      if (window.innerWidth <= 640) document.body.classList.toggle("mobile-nav-open");
      else document.body.classList.toggle("sidebar-collapsed");
      setTimeout(() => { if (viewer) viewer.resize(); if (meshMini) meshMini.resize(); }, 220);
    };
    $("btn-top-settings").onclick = () => switchView("settings");

    // Topbar actions
    $("btn-lang").onclick = () => {
      const next = (localStorage.getItem("nc_lang") || "tr") === "tr" ? "en" : "tr";
      localStorage.setItem("nc_lang", next);
      lastFilesSig = ""; lastHistSig = "";
      applyI18n();
      onStateUpdate(api.state);
      if (viewer && viewer.parsed) {
        const sl = $("v3d-layer-slider");
        $("v3d-layer-badge").innerHTML = `${window.t("layer")}<br>${sl.value} / ${sl.max}`;
      }
    };
    $("btn-theme").onclick = () => {
      document.body.classList.toggle("theme-light");
      localStorage.setItem("nc_theme", document.body.classList.contains("theme-light") ? "light" : "dark");
    };
    $("btn-notif").onclick = () => {
      $("notif-dot").classList.remove("show");
      const html = notifications.length
        ? notifications.map(n => `<div class="kv-row"><span>${esc(n.t)}</span><b>${esc(n.msg)}</b></div>`).join("")
        : `<p style="color:var(--text-sec)">Yeni bildirim yok.</p>`;
      openModal("Bildirim Merkezi", html, [{ label: window.t("close") }]);
    };
    $("btn-power").onclick = () => {
      const locked = (api.state.state === 1 || api.state.state === 5);
      const note = locked
        ? `<p style="color:var(--warn)">🔒 Aktif baskı sırasında yeniden başlatma işlemleri kilitlidir. Acil durum için Acil Durdur butonunu kullanın.</p>`
        : `<p style="color:var(--text-sec)">Desteklenen Nebula Pad sistem işlemleri:</p>`;
      const btns = [];
      if (!locked) {
        btns.push({ label: "Klipper Yeniden Başlat", onClick: () => { sendCmd({ restartKlipper: 1 }, "Klipper yeniden başlatılıyor"); } });
        btns.push({ label: "Firmware Restart", cls: "btn-danger", onClick: () => { sendCmd({ restartFirmware: 1 }, "Firmware yeniden başlatılıyor", "warn"); } });
      }
      btns.push({ label: window.t("close") });
      openModal("Güç & Sistem", note, btns);
    };

    const exitMeshFs = () => { const mm = $("mesh-mini"); if (mm && mm.classList.contains("fullscreen")) { mm.classList.remove("fullscreen"); setTimeout(() => meshMini.resize(), 40); } };
    const exitViewerFs = () => { const vw = $("v3d-wrap"); if (vw && vw.classList.contains("fullscreen")) { vw.classList.remove("fullscreen"); setTimeout(() => viewer.resize(), 40); } };
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if ($("modal-backdrop").classList.contains("show")) { closeModal(); return; }
      exitMeshFs();
      exitViewerFs();
    });
    const meshExit = $("btn-mesh-fs-exit");
    if (meshExit) meshExit.onclick = exitMeshFs;
    $("btn-ws-retry").onclick = () => api.connect();
    $("modal-close").onclick = closeModal;
    $("modal-backdrop").onclick = (e) => { if (e.target.id === "modal-backdrop") closeModal(); };

    // 3D Viewer toolbars
    document.querySelectorAll("[data-tool]").forEach(b => b.onclick = () => {
      document.querySelectorAll("[data-tool]").forEach(x => x.classList.remove("active"));
      b.classList.add("active");
      viewer.setToolMode(b.dataset.tool);
    });
    document.querySelectorAll("[data-preset]").forEach(b => b.onclick = () => {
      document.querySelectorAll("[data-preset]").forEach(x => x.classList.remove("active"));
      b.classList.add("active");
      viewer.setPreset(b.dataset.preset);
    });
    $("v3d-zoom-in").onclick = () => viewer.zoom(0.85);
    $("v3d-zoom-out").onclick = () => viewer.zoom(1.18);
    $("v3d-reset").onclick = () => viewer.setPreset("iso");
    $("v3d-travel").onclick = (e) => {
      viewer.showTravel = !viewer.showTravel;
      e.currentTarget.classList.toggle("active", viewer.showTravel);
      if (viewer.travelLines) { viewer.travelLines.visible = viewer.showTravel; viewer.dirty = true; }
    };
    $("v3d-ghost").classList.toggle("active", viewer.showGhostShell);
    $("v3d-ghost").onclick = (e) => {
      viewer.setShowGhost(!viewer.showGhostShell);
      e.currentTarget.classList.toggle("active", viewer.showGhostShell);
    };
    $("v3d-fs").onclick = () => { $("v3d-wrap").classList.toggle("fullscreen"); setTimeout(() => viewer.resize(), 40); };
    $("v3d-colormode").onchange = (e) => viewer.setColorMode(e.target.value);
    $("v3d-follow-nozzle").onclick = (e) => {
      viewer.followNozzle = !viewer.followNozzle;
      e.currentTarget.classList.toggle("active", viewer.followNozzle);
    };
    $("v3d-layer-slider").oninput = (e) => {
      const lv = parseInt(e.target.value, 10);
      viewer.followLive = false;
      $("v3d-follow-live").classList.remove("active");
      $("v3d-layer-badge").innerHTML = `${window.t("layer")}<br>${lv} / ${e.target.max}`;
      viewer.setLayerCutoff(lv);
    };
    $("v3d-follow-live").onclick = (e) => {
      viewer.followLive = !viewer.followLive;
      e.currentTarget.classList.toggle("active", viewer.followLive);
      if (viewer.followLive && viewer.parsed) {
        const maxL = Math.max(1, viewer.parsed.meta.totalLayers || 1);
        const curL = (api.state.state === 1 || api.state.state === 5) && !previewingOtherFile
          ? Math.min(maxL, Math.max(0, api.state.layer || maxL))
          : maxL;
        $("v3d-layer-slider").value = curL;
        $("v3d-layer-badge").innerHTML = `${window.t("layer")}<br>${curL} / ${maxL}`;
      }
      viewer.recolorGeometry();
    };
    $("btn-idle-select").onclick = () => switchView("files");
    $("btn-idle-upload").onclick = () => { switchView("files"); $("file-input").click(); };
    $("btn-idle-local-3d").onclick = () => $("local-gcode-input").click();
    $("local-gcode-input").onchange = (e) => { if (e.target.files[0]) { loadLocalGcodeFile(e.target.files[0]); e.target.value = ""; } };
    $("btn-close-preview").onclick = closePreview;
    $("btn-open-exclude-list").onclick = openExcludeModal;
    $("btn-back-live").onclick = () => {
      previewingOtherFile = false;
      $("preview-notice").classList.remove("show");
      viewer.followLive = true;
      $("v3d-follow-live").classList.add("active");
      if (api.state.printFileName) loadGcodeIntoViewer(api.state.printFileName, false);
    };
    $("btn-exclude-obj").onclick = () => {
      const name = viewer.selectedObject;
      if (!name) return;
      if ((api.state.state !== 1 && api.state.state !== 5) || previewingOtherFile) {
        openModal("Önizleme Modu", `<p style="color:var(--text-sec)"><b>Exclude Object</b> yalnız aktif baskıdaki nesneler için çalışır. Şu an yalnızca 3D önizleme açık; önizlemeyi kapatmak ister misiniz?</p>`, [
          { label: window.t("close") },
          { label: "Önizlemeyi Kapat", cls: "btn-danger", onClick: closePreview }
        ]);
        return;
      }
      openModal(window.t("confirm_exclude_title"), `<p style="color:var(--text-sec)"><b>${esc(name)}</b> baskıdan çıkarılacak. Onaylıyor musunuz?</p>`, [
        { label: window.t("close") },
        { label: window.t("confirm"), cls: "btn-danger", onClick: () => { sendCmd({ excludeObjects: [name] }, `Nesne iptal edildi: ${name}`, "warn"); } }
      ]);
    };

    // Print controls
    $("btn-pause").onclick = () => { sendCmd({ pause: 1 }, "Duraklatma gönderildi"); };
    $("btn-resume").onclick = () => { sendCmd({ pause: 0 }, "Devam komutu gönderildi"); };
    $("btn-cancel").onclick = () => openModal(window.t("confirm_cancel_title"), `<p style="color:var(--text-sec)">${window.t("confirm_cancel_body")}</p>`, [
      { label: window.t("close") },
      { label: window.t("cancel"), cls: "btn-danger", onClick: () => { sendCmd({ stop: 1 }, "Baskı iptal edildi", "warn"); } }
    ]);
    $("btn-estop").onclick = () => openModal(window.t("confirm_estop_title"), `<p style="color:var(--danger-text,#FCA5A5)">${window.t("confirm_estop_body")}</p>`, [
      { label: window.t("close") },
      { label: window.t("estop"), cls: "btn-estop", onClick: () => { sendCmd({ restartFirmware: 1 }, "ACİL DURDURMA GÖNDERİLDİ!", "err"); } }
    ]);

    // Temp & Speed / Flow / Fan modals with quick preset chips
    $("btn-edit-nozzle").onclick = () => openRangeModal("Nozül Hedef Sıcaklığı", api.state.targetNozzleTemp, 0, api.state.maxNozzleTemp || 300, 1, "°C", v => api.set({ nozzleTempControl: Math.round(v) }), [0, 200, 215, 235, 250]);
    $("btn-edit-bed").onclick = () => openRangeModal("Tabla Hedef Sıcaklığı", api.state.targetBedTemp0, 0, api.state.maxBedTemp || 100, 1, "°C", v => api.set({ bedTempControl: { num: 0, val: Math.round(v) } }), [0, 50, 60, 70, 80]);
    $("btn-edit-speed").onclick = () => openRangeModal("Baskı Hızı", api.state.curFeedratePct, 10, 200, 5, "%", v => api.set({ setFeedratePct: Math.round(v) }), [50, 100, 125, 150]);
    $("btn-edit-flow").onclick = () => openRangeModal("Akış Oranı", api.state.curFlowratePct, 50, 150, 1, "%", v => api.set({ gcodeCmd: `M221 S${Math.round(v)}` }), [90, 95, 100, 105]);
    $("btn-edit-fan").onclick = () => openRangeModal("Model Fanı", api.state.modelFanPct, 0, 100, 5, "%", v => api.set({ gcodeCmd: `M106 P0 S${Math.round(v * 2.55)}` }), [0, 30, 60, 100]);

    // Camera controls (Bug #6 URL fix + rotate + PRISM-S3 labeling)
    $("btn-cam-retry").onclick = connectCamera;
    $("btn-cam-rot").onclick = () => {
      camRotDeg = (camRotDeg + 90) % 360;
      localStorage.setItem("nc_cam_rot", String(camRotDeg));
      applyCamRotation();
      toast(`Kamera açısı: ${camRotDeg}°`);
    };
    $("btn-cam-fs").onclick = () => {
      const st = $("cam-stage");
      if (document.fullscreenElement) document.exitFullscreen();
      else if (st.requestFullscreen) st.requestFullscreen();
    };
    $("btn-cam-snap").onclick = () => {
      try {
        const u = new URL(getCamUrl());
        const snapUrl = u.port === "81" ? `${u.protocol}//${u.hostname}/capture` : `${u.protocol}//${u.host}/?action=snapshot`;
        if (u.protocol === "http:" || u.protocol === "https:") window.open(snapUrl, "_blank", "noopener,noreferrer");
      } catch (_) {}
    };
    $("btn-cam-cfg").onclick = () => switchView("settings");
    const sendPrismLabel = async (cls, lblName) => {
      const base = getEsp32BaseUrl();
      if (!base) return;
      try {
        const r = await fetch(`${base}/label?cls=${cls}`);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const d = await r.json();
        toast(`PRISM-S3 ${lblName}: ${d.accepted ? "Kabul" : "Rollback"} (step ${d.steps})`);
        pollEsp32Ai();
      } catch (e) { toast(`PRISM-S3 hatası: ${e.message}`, "err"); }
    };
    $("btn-prism-ok").onclick = () => sendPrismLabel(0, "NORMAL");
    $("btn-prism-spag").onclick = () => sendPrismLabel(1, "SPAGETTİ");

    // Chart controls (KPI pills toggle sensor visibility)
    $("chart-range").onchange = (e) => { tempChart.rangeSec = parseInt(e.target.value, 10); tempChart.draw(); };
    $("kpi-nozzle").onclick = () => {
      tempChart.showNozzle = !tempChart.showNozzle;
      $("kpi-nozzle").classList.toggle("muted", !tempChart.showNozzle);
      tempChart.draw();
    };
    $("kpi-bed").onclick = () => {
      tempChart.showBed = !tempChart.showBed;
      $("kpi-bed").classList.toggle("muted", !tempChart.showBed);
      tempChart.draw();
    };

    // Bed Mesh controls (3D/2D, Points toggle, Reset, Fullscreen, Refresh)
    $("btn-mesh-3d").onclick = () => { meshMini.setMode("3d"); $("btn-mesh-3d").classList.add("active"); $("btn-mesh-2d").classList.remove("active"); };
    $("btn-mesh-2d").onclick = () => { meshMini.setMode("2d"); $("btn-mesh-2d").classList.add("active"); $("btn-mesh-3d").classList.remove("active"); };
    $("btn-mesh-pts").onclick = (e) => {
      meshMini.setShowPoints(!meshMini.showPoints);
      e.currentTarget.classList.toggle("active", meshMini.showPoints);
    };
    $("btn-mesh-reset").onclick = () => meshMini.resetView();
    $("btn-mesh-fs").onclick = () => { $("mesh-mini").classList.toggle("fullscreen"); setTimeout(() => meshMini.resize(), 40); };
    $("btn-mesh-refresh").onclick = () => { api.get({ reqProbedMatrix: 1 }); toast("Bed Mesh yenileniyor"); };
    $("btn-cal-3d").onclick = () => { meshLarge.setMode("3d"); $("btn-cal-3d").classList.add("btn-accent", "active"); $("btn-cal-2d").classList.remove("btn-accent", "active"); };
    $("btn-cal-2d").onclick = () => { meshLarge.setMode("2d"); $("btn-cal-2d").classList.add("btn-accent", "active"); $("btn-cal-3d").classList.remove("btn-accent", "active"); };
    $("btn-cal-refresh").onclick = () => api.get({ reqProbedMatrix: 1 });
    $("btn-cal-clear").onclick = () => openModal("Bed Mesh Sil?", `<p style="color:var(--text-sec)">Kayıtlı <code>[bed_mesh default]</code> temizlenecek.</p>`, [
      { label: window.t("close") },
      { label: window.t("clear_mesh"), cls: "btn-danger", onClick: () => { if (sendCmd({ rmProbedMatrix: 1 }, "Bed Mesh temizlendi", "warn")) { api.state.probedMatrix = null; lastMeshSig = ""; updateMeshViews(null); } } }
    ]);

    // Motion controls
    document.querySelectorAll("[data-step]").forEach(b => b.onclick = () => {
      document.querySelectorAll("[data-step]").forEach(x => x.classList.remove("active"));
      b.classList.add("active");
      jogStep = parseFloat(b.dataset.step);
    });
    document.querySelectorAll("[data-jog]").forEach(b => b.onclick = () => {
      const axis = b.dataset.jog[0];
      const sign = b.dataset.jog[1] === "-" ? "-" : "";
      const f = axis === "Z" ? 600 : 3000;
      api.set({ setPosition: `${axis}${sign}${jogStep} F${f}` });
    });
    document.querySelectorAll("[data-home]").forEach(b => b.onclick = () => api.set({ autohome: b.dataset.home }));
    $("btn-zoffset-quick").onclick = () => switchView("calibration");
    document.querySelectorAll("[data-zoff-confirm]").forEach(b => b.onclick = () => {
      const d = b.dataset.zoffConfirm;
      sendCmd({ setZOffset: d }, `Z Offset ${d} mm`);
    });
    document.querySelectorAll("[data-zoff]").forEach(b => b.onclick = () => { sendCmd({ setZOffset: b.dataset.zoff }, `Z Offset ${b.dataset.zoff}`); });

    // Control & Calibration page actions
    document.querySelectorAll("[data-preset-temp]").forEach(b => b.onclick = () => {
      const [n, bd] = b.dataset.presetTemp.split(",").map(Number);
      if (api.set({ nozzleTempControl: n }) && api.set({ bedTempControl: { num: 0, val: bd } })) toast(`Hedef: Nozül ${n}°C / Tabla ${bd}°C`);
      else toast("Bağlantı yok — komut gönderilemedi", "err");
    });
    $("btn-motor-off").onclick = () => { sendCmd({ gcodeCmd: "M84" }, "Motorlar kapatıldı"); };
    $("btn-save-para").onclick = () => { sendCmd({ savePara: 1 }, "Parametreler kaydedildi"); };
    $("btn-extrude-in").onclick = () => api.set({ gcodeCmd: "G91\nG1 E10 F300\nG90" });
    $("btn-extrude-out").onclick = () => api.set({ gcodeCmd: "G91\nG1 E-10 F300\nG90" });
    $("btn-cal-save-z").onclick = () => { sendCmd({ savePara: 1 }, "Z Offset kaydedildi (SAVE)"); };
    $("btn-auto-level").onclick = () => openModal("Auto Bed Leveling Başlat?", `<p style="color:var(--text-sec)">5×5 otomatik tabla taraması başlatılacak. Tabla temiz ve boş olmalıdır.</p>`, [
      { label: window.t("close") },
      { label: "Başlat", cls: "btn-solid-accent", onClick: () => { sendCmd({ autoLevel: 1 }, "Kalibrasyon isteği gönderildi"); } }
    ]);
    $("btn-pid-nozzle").onclick = () => openModal("Nozül Auto PID?", `<p style="color:var(--text-sec)">Nozül PID kalibrasyonu birkaç dakika sürer.</p>`, [
      { label: window.t("close") },
      { label: "Başlat", cls: "btn-accent", onClick: () => { sendCmd({ nozzleTempAutoPid: 1 }, "Kalibrasyon isteği gönderildi"); } }
    ]);
    $("btn-pid-bed").onclick = () => openModal("Tabla Auto PID?", `<p style="color:var(--text-sec)">Isıtıcı tabla PID kalibrasyonu başlatılacak.</p>`, [
      { label: window.t("close") },
      { label: "Başlat", cls: "btn-accent", onClick: () => { sendCmd({ bedTempAutoPid: 1 }, "Kalibrasyon isteği gönderildi"); } }
    ]);

    // Files & Upload
    $("file-search").oninput = () => renderFiles(api.state.files);
    $("file-sort").onchange = () => renderFiles(api.state.files);
    $("btn-files-grid").onclick = () => { fileViewMode = "grid"; $("btn-files-grid").classList.add("active"); $("btn-files-list").classList.remove("active"); renderFiles(api.state.files); };
    $("btn-files-list").onclick = () => { fileViewMode = "list"; $("btn-files-list").classList.add("active"); $("btn-files-grid").classList.remove("active"); renderFiles(api.state.files); };
    $("btn-files-refresh").onclick = () => api.get({ reqGcodeFile: 1 });
    $("btn-files-select-all").onclick = () => {
      const visible = getVisibleFiles(api.state.files).shown;
      const allSel = visible.length > 0 && visible.every(f => selectedFiles.has(f.fullPath));
      if (allSel) visible.forEach(f => selectedFiles.delete(f.fullPath));
      else visible.forEach(f => selectedFiles.add(f.fullPath));
      renderFiles(api.state.files);
    };
    $("btn-files-bulk-del").onclick = () => {
      if (!selectedFiles.size) { toast("Görünür dosya seçin", "warn"); return; }
      if (isBulkDeleting) return;
      const paths = [...selectedFiles];
      if (!paths.length) return;
      openModal("Toplu Dosya Silme", `<p style="color:var(--text-sec)">Seçili <b>${paths.length}</b> G-code dosyası yazıcıdan kalıcı olarak silinecek. Onaylıyor musunuz?</p>`, [
        { label: window.t("close") },
        {
          label: `Sil (${paths.length})`,
          cls: "btn-danger",
          onClick: async () => {
            if (isBulkDeleting) return;
            isBulkDeleting = true;
            $("btn-files-bulk-del").disabled = true;
            const socket = api.ws;
            let done = 0;
            for (const fp of paths) {
              if (socket !== api.ws) break;
              if (!api.set({ opGcodeFile: "deleteprt:" + fp })) break;
              selectedFiles.delete(fp);
              done++;
              await new Promise(r => setTimeout(r, 120));
            }
            isBulkDeleting = false;
            updateBulkBtn();
            toast(done + "/" + paths.length + " silme isteği gönderildi. Sonucu dosya listesinden kontrol edin.", "warn");
            setTimeout(() => { if (api.ws === socket) api.get({ reqGcodeFile: 1 }); }, 800);
          }
        }
      ]);
    };
    const dz = $("file-dropzone"), fi = $("file-input");
    dz.onclick = () => fi.click();
    dz.ondragover = (e) => { e.preventDefault(); dz.classList.add("dragover"); };
    dz.ondragleave = () => dz.classList.remove("dragover");
    dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove("dragover"); if (e.dataTransfer.files[0]) handleUpload(e.dataTransfer.files[0]); };
    fi.onchange = () => { if (fi.files[0]) { const f = fi.files[0]; fi.value = ""; handleUpload(f); } };
    async function handleUpload(file) {
      $("upload-progress").textContent = `Yükleniyor: ${file.name} (0%)`;
      try {
        await api.uploadGcode(file, p => { $("upload-progress").textContent = `Yükleniyor: ${file.name} (${p}%)`; });
        $("upload-progress").textContent = `Yüklendi: ${file.name}`;
        toast(`Yüklendi: ${file.name}`);
      } catch (e) {
        $("upload-progress").textContent = `Hata: ${e.message}`;
        toast(`Yükleme hatası: ${e.message}`, "err");
      }
    }

    // History, Console, System, Settings
    $("btn-hist-refresh").onclick = () => api.get({ reqHistory: 1 });
    $("btn-hist-clear").onclick = () => {
      const ids = (api.state.historyList || []).map(h => h.id).filter(id => id !== undefined && id !== null);
      if (!ids.length) { toast("Silinecek geçmiş kaydı yok"); return; }
      openModal("Baskı Geçmişini Temizle?", `<p style="color:var(--text-sec)">Toplam <b>${ids.length}</b> baskı geçmişi kaydı silinecek. Onaylıyor musunuz?</p>`, [
        { label: window.t("close") },
        {
          label: "Geçmişi Temizle",
          cls: "btn-danger",
          onClick: () => {
            api.set({ deleteHistory: ids });
            toast("Baskı geçmişi temizlendi", "warn");
            setTimeout(() => api.get({ reqHistory: 1 }), 700);
          }
        }
      ]);
    };
    $("btn-console-clear").onclick = () => { $("console-box").innerHTML = ""; };
    const sendConsole = () => {
      const cmd = $("console-input").value.trim();
      if (!cmd) return;
      api.set({ gcodeCmd: cmd });
      $("console-input").value = "";
    };
    $("btn-console-send").onclick = sendConsole;
    $("console-input").onkeydown = (e) => { if (e.key === "Enter") sendConsole(); };
    api.onConsole((c) => {
      const box = $("console-box");
      const div = document.createElement("div");
      div.className = "console-line " + c.dir;
      div.textContent = `[${c.t}] ${c.dir.toUpperCase()}: ${c.text}`;
      box.appendChild(div);
      if (box.childElementCount > 250) box.firstChild.remove();
      box.scrollTop = box.scrollHeight;
    });

    $("btn-sys-refresh").onclick = () => { api.requestAll(); toast("Sistem verileri yenilendi"); };
    $("btn-restart-klipper").onclick = () => openModal("Klipper Yeniden Başlat?", `<p style="color:var(--text-sec)">Klipper servisi yeniden başlatılacak ve kısa süreli bağlantı kopması yaşanacaktır.</p>`, [
      { label: window.t("close") },
      { label: "Yeniden Başlat", cls: "btn-accent", onClick: () => { api.set({ restartKlipper: 1 }); pushSysEvent("warn", "Klipper yeniden başlatma gönderildi"); toast("Klipper yeniden başlatılıyor"); } }
    ]);
    $("btn-restart-fw").onclick = () => openModal("Firmware Yeniden Başlat?", `<p style="color:#FCA5A5">MCU ve Klipper bağlantısı tamamen sıfırlanacaktır. Devam etmek istiyor musunuz?</p>`, [
      { label: window.t("close") },
      { label: "Firmware Restart", cls: "btn-danger", onClick: () => { api.set({ restartFirmware: 1 }); pushSysEvent("err", "Firmware yeniden başlatma gönderildi"); toast("Firmware yeniden başlatılıyor", "warn"); } }
    ]);
    $("btn-clean-err").onclick = () => { if (sendCmd({ cleanErr: 1 }, "Hata kodu temizleme gönderildi")) pushSysEvent("ok", "Hata kodu temizleme gönderildi"); };
    $("btn-copy-fw").onclick = () => {
      const txt = `NEBULA CONTROL | ${api.state.hostname} (${api.host}) | Model: ${api.state.model} | ${api.state.modelVersion}`;
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(() => toast("Firmware bilgisi kopyalandı")).catch(() => toast(txt));
      else toast(txt);
    };
    $("btn-export-diag").onclick = () => {
      const report = {
        exportedAt: new Date().toISOString(),
        host: api.host,
        device: { hostname: api.state.hostname, model: api.state.model, modelVersion: api.state.modelVersion },
        state: api.state,
        events: sysEvents
      };
      const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `nebula_diag_${Date.now()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast("Teşhis raporu indirildi");
    };

    $("btn-save-settings").onclick = () => {
      const ip = $("set-printer-ip").value.trim();
      if (!ip) return toast("Yazıcının IP adresini girin.", "warn");
      const cam = $("set-cam-url").value.trim();
      const perf = $("set-perf-mode").checked;
      const alerts = $("set-alerts").checked;
      const oldDefaultCam = `http://${api.host}:8080/?action=stream`;
      if (cam && cam !== oldDefaultCam) localStorage.setItem("nc_cam_url", cam); else localStorage.removeItem("nc_cam_url");
      localStorage.setItem("nc_alerts", alerts ? "1" : "0");
      if (alerts && "Notification" in window && Notification.permission === "default") {
        Notification.requestPermission().catch(() => {});
      }
      viewer.setPerfMode(perf);
      if (viewer.setBlueTrail) viewer.setBlueTrail($("set-blue-trail").checked);
      api.setHost(ip);
      connectCamera();
      toast("Ayarlar kaydedildi");
    };
    $("btn-use-esp32-cam").onclick = () => { const host = esp32Host(); if (host) $("set-cam-url").value = `http://${host}:81/stream`; };
    $("btn-use-nebula-cam").onclick = () => { $("set-cam-url").value = `http://${api.host}:8080/?action=stream`; };

    // Clean recovery when returning from another browser tab or unfocused/minimized Windows app
    const handleWakeUp = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (!api.connected) api.connect();
      else if (api.connectFastPos) api.connectFastPos();
      onStateUpdate(api.state);
      if (viewer && viewer.wakeUp) viewer.wakeUp();
      if (tempChart) tempChart.draw();
      if (meshMini) meshMini.dirty = true;
      if (meshLarge && activeView === "calibration") meshLarge.dirty = true;
    };
    document.addEventListener("visibilitychange", handleWakeUp);
    window.addEventListener("focus", handleWakeUp);

    // Connect live!
    window.nebulaApi = api;
    window.loadDemoGcode = (text) => {
      if (!viewer) return;
      loadedGcodeName = "Spiral_Demo_Vase.gcode";
      viewer.loadGcodeText(text).then(parsed => applyParsedGcode(parsed, loadedGcodeName, false)).catch(() => {});
    };
    api.onUpdate(onStateUpdate);
    api.connect();
    connectCamera();
    addNotif("NEBULA CONTROL hazır");
  });
})();
