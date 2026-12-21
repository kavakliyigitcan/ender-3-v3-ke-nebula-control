/* NEBULA CONTROL — Extras Suite: First-Layer Z-Offset Strip, Bed Mesh Screw Assistant,
   Spool Tracker, Maintenance Counters, Webhook Alerts, AI Auto-Pause, Timelapse & Demo Mode */
(function() {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));

  /* ---------- 1. LocalStorage helpers ---------- */
  function readJson(k, fb) { try { const v = JSON.parse(localStorage.getItem(k) || ""); return v ?? fb; } catch (_) { return fb; } }
  function writeJson(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} }

  /* ---------- 2. Spool Tracker ---------- */
  function getSpools() {
    return readJson("nc_spools", [
      { id: "s1", name: "PLA+ Siyah", mat: "PLA", remG: 820, totalG: 1000, active: true }
    ]);
  }
  function renderSpools() {
    const el = $("spool-list");
    if (!el) return;
    const spools = getSpools();
    if (!spools.length) { el.innerHTML = `<span style="color:var(--text-dim)">Henüz makara eklenmedi.</span>`; return; }
    el.innerHTML = spools.map(s => {
      const pct = Math.max(0, Math.min(100, Math.round((s.remG / Math.max(1, s.totalG)) * 100)));
      return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px;border-radius:8px;background:var(--bg-surface);border:1px solid ${s.active ? 'var(--accent)' : 'var(--border)'}">
        <div style="min-width:0;flex:1">
          <div style="color:var(--text-main);font-weight:600">${esc(s.name)} <span style="color:var(--text-dim);font-weight:400">(${esc(s.mat)})</span></div>
          <div style="height:5px;margin-top:4px;border-radius:4px;background:var(--bg-card);overflow:hidden"><div style="height:100%;width:${pct}%;background:${pct < 15 ? 'var(--danger)' : 'var(--accent)'}"></div></div>
        </div>
        <span style="font-family:var(--mono);font-size:12px">${Math.round(s.remG)}g</span>
        <button type="button" class="btn" style="height:26px;padding:0 7px;font-size:11px" data-spool-act="${esc(s.id)}">${s.active ? "Aktif" : "Seç"}</button>
        <button type="button" class="btn btn-danger" style="height:26px;padding:0 7px;font-size:11px" data-spool-del="${esc(s.id)}">✕</button>
      </div>`;
    }).join("");
    el.querySelectorAll("[data-spool-act]").forEach(b => b.onclick = () => {
      const id = b.dataset.spoolAct;
      const list = getSpools().map(x => ({ ...x, active: x.id === id }));
      writeJson("nc_spools", list);
      renderSpools();
    });
    el.querySelectorAll("[data-spool-del]").forEach(b => b.onclick = () => {
      const id = b.dataset.spoolDel;
      writeJson("nc_spools", getSpools().filter(x => x.id !== id));
      renderSpools();
    });
  }
  function deductActiveSpool(mmUsed) {
    if (!mmUsed || mmUsed <= 0) return;
    // 1.75mm PLA approx ~2.98 g/m
    const grams = (mmUsed / 1000) * 2.98;
    const list = getSpools().map(s => s.active ? { ...s, remG: Math.max(0, s.remG - grams) } : s);
    writeJson("nc_spools", list);
    renderSpools();
  }

  /* ---------- 3. Maintenance Counters ---------- */
  const MAINT_ITEMS = [
    { id: "bed", label: "Tabla Temizliği (IPA)", intervalH: 25 },
    { id: "nozzle", label: "Nozül & Ekstrüder Kontrolü", intervalH: 100 },
    { id: "zrod", label: "Z Mili Yağlama & Kayış Gergi", intervalH: 150 }
  ];
  function renderMaint(totalUsageSec) {
    const el = $("maint-list");
    if (!el) return;
    const curH = (totalUsageSec || 0) / 3600;
    const done = readJson("nc_maint_base", {});
    el.innerHTML = MAINT_ITEMS.map(it => {
      const base = Number(done[it.id] || 0);
      const used = Math.max(0, curH - base);
      const due = used >= it.intervalH;
      return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px;border-radius:8px;background:var(--bg-surface);border:1px solid ${due ? 'var(--warn)' : 'var(--border)'}">
        <div>
          <div style="color:var(--text-main);font-weight:600">${esc(it.label)}</div>
          <div style="font-size:11.5px;font-family:var(--mono);color:${due ? 'var(--warn)' : 'var(--text-dim)'}">${used.toFixed(1)} / ${it.intervalH} saat</div>
        </div>
        <button type="button" class="btn" style="height:26px;padding:0 8px;font-size:11px" data-maint-reset="${esc(it.id)}">Sıfırla</button>
      </div>`;
    }).join("");
    el.querySelectorAll("[data-maint-reset]").forEach(b => b.onclick = () => {
      const d = readJson("nc_maint_base", {});
      d[b.dataset.maintReset] = curH;
      writeJson("nc_maint_base", d);
      renderMaint(totalUsageSec);
    });
  }

  /* ---------- 4. Bed Mesh Diff & 4-Corner Screw-Turn Assistant ---------- */
  function updateScrewAssistant(matrixObj) {
    const box = $("mesh-screw-assist");
    if (!box) return;
    if (!matrixObj || !Array.isArray(matrixObj.val) || matrixObj.val.length < 4) { box.style.display = "none"; return; }
    const pts = matrixObj.val;
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, sum = 0;
    for (const p of pts) {
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
      sum += Number(p.z || 0);
    }
    const avg = sum / pts.length;
    const range = Math.max(...pts.map(p => Number(p.z || 0))) - Math.min(...pts.map(p => Number(p.z || 0)));
    const prev = readJson("nc_prev_mesh_range", null);
    let diffTxt = "";
    if (typeof prev === "number" && Math.abs(prev - range) > 0.005) {
      const d = range - prev;
      diffTxt = ` • Önceki ölçüme göre: <b style="color:${d < 0 ? 'var(--accent)' : 'var(--warn)'}">${d > 0 ? "+" : ""}${d.toFixed(2)} mm</b>`;
    }
    if (Math.abs((prev ?? -1) - range) > 0.005) writeJson("nc_prev_mesh_range", range);

    const nearest = (tx, ty) => pts.reduce((b, p) => {
      const d = Math.hypot(p.x - tx, p.y - ty);
      return !b || d < b.d ? { p, d } : b;
    }, null).p;
    const corners = [
      { lbl: "Sol Ön (FL)", p: nearest(minX, minY) },
      { lbl: "Sağ Ön (FR)", p: nearest(maxX, minY) },
      { lbl: "Sol Arka (RL)", p: nearest(minX, maxY) },
      { lbl: "Sağ Arka (RR)", p: nearest(maxX, maxY) }
    ];
    // M4 screw pitch = 0.7 mm per full turn (positive Z = too high -> tighten/down CW)
    const cells = corners.map(c => {
      const dz = Number(c.p.z || 0) - avg;
      const turns = Math.abs(dz / 0.7);
      const dir = dz > 0.03 ? "↓ Sık" : dz < -0.03 ? "↑ Gevşet" : "✓ İyi";
      const col = Math.abs(dz) > 0.25 ? "var(--danger)" : Math.abs(dz) > 0.1 ? "var(--warn)" : "var(--accent)";
      return `<div style="padding:7px 9px;border-radius:7px;background:var(--bg-card);border:1px solid var(--border)">
        <div style="color:var(--text-sec);font-size:11.5px">${c.lbl}</div>
        <div style="font-family:var(--mono);font-size:13px;color:${col};font-weight:700">${dz >= 0 ? "+" : ""}${dz.toFixed(2)} mm · ${dir} (${turns.toFixed(2)} tur)</div>
      </div>`;
    }).join("");
    box.style.display = "block";
    box.innerHTML = `<div style="margin-bottom:8px;color:var(--text-main);font-weight:600">Köşe Vida Ayarı Yardımcısı <span style="font-weight:400;color:var(--text-sec)">(M4 • 0.7 mm/tur${diffTxt})</span></div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px">${cells}</div>`;
  }

  /* ---------- 5. Webhook Alert ---------- */
  function sendWebhook(msg) {
    const url = (localStorage.getItem("nc_webhook_url") || "").trim();
    if (!url || !/^https?:\/\//i.test(url)) return;
    const body = url.includes("discord") ? { content: msg } : { text: msg };
    fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => {});
  }

  /* ---------- 6. Browser Timelapse Recorder (zero Nebula Pad load) ---------- */
  const tlFrames = [];
  let lastTlLayer = -1;
  function captureTimelapseFrame() {
    if (localStorage.getItem("nc_timelapse") !== "1") return;
    const img = $("cam-img");
    if (!img || !img.complete || !img.naturalWidth) return;
    if (tlFrames.length >= 300) tlFrames.shift();
    try {
      const c = document.createElement("canvas");
      c.width = 640; c.height = 360;
      c.getContext("2d").drawImage(img, 0, 0, 640, 360);
      tlFrames.push(c.toDataURL("image/jpeg", 0.75));
    } catch (_) {}
  }
  async function exportTimelapse() {
    if (!tlFrames.length) { alert("Henüz yakalanmış timelapse karesi yok. Ayarlar'dan Timelapse'i açın ve kamera bağlayın."); return; }
    if (typeof MediaRecorder === "undefined") { alert("Tarayıcınız WebM MediaRecorder desteklemiyor."); return; }
    const c = document.createElement("canvas");
    c.width = 640; c.height = 360;
    const ctx = c.getContext("2d");
    const stream = c.captureStream(12);
    const rec = new MediaRecorder(stream, { mimeType: "video/webm" });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const done = new Promise(res => { rec.onstop = res; });
    rec.start();
    for (const url of tlFrames) {
      await new Promise(res => {
        const im = new Image();
        im.onload = () => { ctx.drawImage(im, 0, 0, 640, 360); setTimeout(res, 85); };
        im.onerror = res;
        im.src = url;
      });
    }
    rec.stop();
    await done;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(chunks, { type: "video/webm" }));
    a.download = `nebula_timelapse_${Date.now()}.webm`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }

  /* ---------- 7. Interactive Demo Mode (GitHub Pages / no printer needed) ---------- */
  let demoTimer = 0;
  function buildDemoGcode() {
    const out = [";filament_type = PLA", ";layer_height = 0.2", ";total layer number: 35", "G90", "M83"];
    let e = 0;
    for (let l = 0; l < 35; l++) {
      out.push(`;LAYER:${l}`);
      const z = ((l + 1) * 0.2).toFixed(2);
      const r = 32 + Math.sin(l * 0.25) * 3.5;
      out.push(`;TYPE:Outer wall`);
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        const x = (110 + Math.cos(a) * r).toFixed(2);
        const y = (110 + Math.sin(a) * r).toFixed(2);
        if (i === 0) out.push(`G0 X${x} Y${y} Z${z}`);
        else { e = 0.14; out.push(`G1 X${x} Y${y} Z${z} E${e} F3600`); }
      }
    }
    return out.join("\n");
  }
  function startDemoMode() {
    if (demoTimer) { clearInterval(demoTimer); demoTimer = 0; location.search = ""; return; }
    const api = window.nebulaApi;
    if (!api) return;
    api.disconnect();
    const gcode = buildDemoGcode();
    const mesh = [];
    for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) {
      mesh.push({ x: 20 + x * 45, y: 20 + y * 45, z: Math.round((Math.sin(x * 0.8) * 0.18 + Math.cos(y * 0.7) * 0.14) * 100) / 100 });
    }
    api.state.connected = true;
    api.state.hostname = "NEBULA-DEMO";
    api.state.model = "F005";
    api.state.state = 1;
    api.state.printFileName = "Spiral_Demo_Vase.gcode";
    api.state.TotalLayer = 35;
    api.state.targetNozzleTemp = 215;
    api.state.targetBedTemp0 = 60;
    api.state.nozzleTemp = 215.1;
    api.state.bedTemp0 = 60.0;
    api.state.curFeedratePct = 100;
    api.state.curFlowratePct = 100;
    api.state.modelFanPct = 85;
    api.state.curZOffset = 1.72;
    api.state.totalJob = 42;
    api.state.totalUsageTime = 112 * 3600;
    api.state.probedMatrix = { val: mesh };
    api.emit();
    if (window.loadDemoGcode) window.loadDemoGcode(gcode);

    let step = 0;
    demoTimer = setInterval(() => {
      step = (step + 1) % (35 * 48);
      const l = Math.floor(step / 48);
      const i = step % 48;
      const a = (i / 48) * Math.PI * 2;
      const r = 32 + Math.sin(l * 0.25) * 3.5;
      api.state.connected = true;
      api.state.layer = l + 1;
      api.state.printProgress = Math.round((step / (35 * 48)) * 100);
      api.state.printJobTime = Math.floor(step * 0.4);
      api.state.printLeftTime = Math.max(0, Math.floor((35 * 48 - step) * 0.4));
      api.state.usedMaterialLength = step * 2.1;
      api.state.curPosition = { x: 110 + Math.cos(a) * r, y: 110 + Math.sin(a) * r, z: (l + 1) * 0.2, valid: true, extruding: true };
      api.state.nozzleTemp = 215 + Math.sin(step * 0.1) * 0.4;
      api.state.bedTemp0 = 60 + Math.cos(step * 0.08) * 0.2;
      api.emit("fast_pos");
    }, 50);
  }

  /* ---------- 8. Boot Hooks ---------- */
  document.addEventListener("DOMContentLoaded", () => {
    const chkAi = $("set-ai-autopause");
    const chkTl = $("set-timelapse");
    const inpWh = $("set-webhook-url");
    if (chkAi) {
      chkAi.checked = localStorage.getItem("nc_ai_autopause") === "1";
      chkAi.onchange = () => localStorage.setItem("nc_ai_autopause", chkAi.checked ? "1" : "0");
    }
    if (chkTl) {
      chkTl.checked = localStorage.getItem("nc_timelapse") === "1";
      chkTl.onchange = () => localStorage.setItem("nc_timelapse", chkTl.checked ? "1" : "0");
    }
    if (inpWh) {
      inpWh.value = localStorage.getItem("nc_webhook_url") || "";
      inpWh.onchange = () => localStorage.setItem("nc_webhook_url", inpWh.value.trim());
    }
    const btnAddSpool = $("btn-add-spool");
    if (btnAddSpool) btnAddSpool.onclick = () => {
      const name = prompt("Makara adı (örn: PETG Turuncu):");
      if (!name || !name.trim()) return;
      const mat = (prompt("Malzeme (PLA / PETG / ABS):", "PLA") || "PLA").toUpperCase();
      const g = parseFloat(prompt("Ağırlık (gram):", "1000") || "1000");
      const list = getSpools();
      list.push({ id: "s" + Date.now(), name: name.trim(), mat, remG: g, totalG: g, active: !list.length });
      writeJson("nc_spools", list);
      renderSpools();
    };
    const btnTl = $("btn-export-timelapse");
    if (btnTl) btnTl.onclick = exportTimelapse;
    const btnDemo = $("btn-toggle-demo");
    if (btnDemo) btnDemo.onclick = startDemoMode;

    renderSpools();
    renderMaint(0);

    // Lightweight state observer (first-layer Z-offset bar, Bed Mesh screw helper, spool deduct, webhook, timelapse)
    let prevState = null, prevErr = 0, prevMat = 0, lastMeshRef = null;
    const checkState = () => {
      const api = window.nebulaApi;
      if (!api) return;
      const s = api.state;
      const flBar = $("first-layer-zbar");
      if (flBar) {
        const showFl = s.connected && s.state === 1 && (s.layer || 0) <= 2;
        flBar.style.display = showFl ? "flex" : "none";
        const fv = $("fl-zoff-val");
        if (fv) fv.textContent = `${Number(s.curZOffset || 0).toFixed(3)} mm`;
      }
      if (s.probedMatrix && s.probedMatrix !== lastMeshRef) {
        lastMeshRef = s.probedMatrix;
        updateScrewAssistant(s.probedMatrix);
      }
      if (s.lastUpdateMs > 0) {
        if (prevState === 1 && s.state === 2) {
          deductActiveSpool(s.usedMaterialLength || 0);
          sendWebhook(`✅ Baskı tamamlandı: ${s.printFileName || "Baskı"}`);
        }
        prevState = s.state;
        const errCode = (s.err && s.err.errcode) || 0;
        if (errCode && errCode !== prevErr) sendWebhook(`⚠️ Yazıcı hatası: ${errCode}`);
        prevErr = errCode;
        if (s.materialStatus === 1 && prevMat === 0) sendWebhook(`🧵 Filament bitti / sensör uyarısı!`);
        prevMat = s.materialStatus;
        if (s.state === 1 && s.layer !== lastTlLayer) { lastTlLayer = s.layer; captureTimelapseFrame(); }
      }
      renderMaint(s.totalUsageTime || 0);
    };
    setInterval(checkState, 1500);

    if (new URLSearchParams(location.search).get("demo") === "1") {
      setTimeout(startDemoMode, 400);
    }
  });
})();
