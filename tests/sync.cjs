const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.resolve(__dirname, "..");

async function main() {
  const out = [];
  const check = (name, pass, detail) => out.push({ name, pass: !!pass, detail });

  // Parse 3-layer synthetic G-code via worker to verify segFilePos UTF-8 byte offsets
  const wCode = fs.readFileSync(path.join(ROOT, "workers", "gcode-worker.js"), "utf8");
  let parsed = null;
  const wCtx = {
    self: { postMessage(m) { if (m.type === "done") parsed = m.data; } },
    Float32Array, Uint32Array, Uint16Array, Uint8Array, Math, Number, String, Array, Map, Set, Object, parseInt, parseFloat
  };
  vm.runInNewContext(wCode, wCtx);

  const lines = ["G90", "M83"];
  for (let lyr = 1; lyr <= 3; lyr++) {
    lines.push(`;LAYER:${lyr - 1}`);
    const z = (lyr * 0.2).toFixed(2);
    lines.push(`G0 X10 Y10 Z${z}`);
    for (let s = 1; s <= 40; s++) {
      lines.push(`G1 X${10 + s * 2} Y${10 + (s % 2) * 0.2} Z${z} E0.08 F3000`);
    }
  }
  await wCtx.self.onmessage({ data: { id: 1, text: lines.join("\n"), perfMode: false } });

  const vCode = fs.readFileSync(path.join(ROOT, "js", "viewer3d.js"), "utf8");
  const vCtx = {
    window: { addEventListener() {}, removeEventListener() {} },
    localStorage: { getItem: () => null, setItem: () => {} },
    document: {
      hidden: false,
      createElement: () => ({
        getContext: () => ({
          fillRect() {}, strokeRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {}
        })
      })
    },
    performance: { now: () => 1000 },
    requestAnimationFrame: () => 1,
    Float32Array, Math, Number, String, Array, Set, Object
  };
  vm.runInNewContext(vCode, vCtx);
  const v = new vCtx.window.GcodeViewer3D({ clientWidth: 800, clientHeight: 600, appendChild() {} });
  v.parsed = parsed;

  // S01: Stranded blue-trail self-heal via Klipper virtual_sdcard.file_position ceiling
  v.headSegIdx = 38;
  v.headSegT = 0.9;
  const o15 = 15 * 6;
  v.syncLiveState({
    jobKey: "part.gcode|",
    isPrinting: true,
    layer: 1,
    progress: 12,
    curPosition: {
      x: parsed.segPos[o15 + 3],
      y: -parsed.segPos[o15 + 5],
      z: parsed.segPos[o15 + 4],
      valid: true,
      extruding: true,
      filePos: parsed.segFilePos[15]
    }
  });
  check("S01 file_position self-heals stranded trail", v.headSegIdx >= 14 && v.headSegIdx <= 16, v.headSegIdx);

  // S02: Background-tab multi-layer catch-up (Layer 1 -> Layer 3)
  const o95 = 95 * 6;
  v.syncLiveState({
    jobKey: "part.gcode|",
    isPrinting: true,
    layer: 3,
    progress: 80,
    curPosition: {
      x: parsed.segPos[o95 + 3],
      y: -parsed.segPos[o95 + 5],
      z: parsed.segPos[o95 + 4],
      valid: true,
      extruding: true,
      filePos: parsed.segFilePos[95]
    }
  });
  check("S02 background-tab multi-layer catch-up", v.headSegIdx >= 94 && v.headSegIdx <= 96, v.headSegIdx);

  // S03: Lazy printId population mid-print does not reset headSegIdx or vanish layer
  const prevIdx = v.headSegIdx;
  v.syncLiveState({
    jobKey: "part.gcode|176999",
    isPrinting: true,
    layer: 3,
    progress: 80,
    curPosition: {
      x: parsed.segPos[o95 + 3],
      y: -parsed.segPos[o95 + 5],
      z: parsed.segPos[o95 + 4],
      valid: true,
      extruding: true,
      filePos: parsed.segFilePos[95]
    }
  });
  check("S03 lazy printId keeps active layer stable", v.headSegIdx === prevIdx, [prevIdx, v.headSegIdx]);

  // S04: Hybrid Method 2 native monitor-Hz trapq kinematic polynomial evaluation
  v.ingestTrapq([[100.0, 0.10, 50.0, 1000.0, 10.0, 20.0, 0.4, 1.0, 0.0, 0.0]], 100.0, 1000.0);
  const ok = v.evalClientTrapq(1050.0);
  check("S04 native-Hz trapq polynomial evaluation", ok && Math.abs(v.nozzleCurrent.x - 13.75) < 1e-6, v.nozzleCurrent.x);

  console.log(JSON.stringify(out, null, 2));
}

main();
