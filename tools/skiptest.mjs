// node tools/skiptest.mjs [STEP] : the glow planes that undrawn frames leave out on the way to a later scene (Engine.skip: plasma.js, planet.js).
// 1. The demo is run undrawn, as the scout does it, once with skip() and once without: the engine's whole state at every scene start must be the same.
// 2. Every STEP-th frame (default 7) of the two scenes is jumped to from the scene's start; half of these jumps first set out for a later scene
//    and are redirected on the way, as when somebody drags the slider. Picture + DAC against a straight run in which everything is drawn.
import fs from 'fs'; import { isDeepStrictEqual } from 'util';
import { Demo, FILES } from '../web/js/demo.js';
import { Engine } from '../web/js/engine.js';
const R = p => new URL('../' + p, import.meta.url), step = +(process.argv[2] || 7);
const xm = JSON.parse(fs.readFileSync(R('web/assets/xm_times.json'))), files = {};
for (const n of FILES) files[n] = new Uint8Array(fs.readFileSync(R('web/assets/' + n)));
const hash = v => { const f = v.frame, n = 320 * v.rows, p = v.dac; let h = 0x811c9dc5; for (let i = 0; i < n; i++) h = Math.imul(h ^ f[i], 0x1000193); for (let i = 0; i < p.length; i++) h = Math.imul(h ^ p[i], 0x1000193); return h; };
let fails = 0; const S = Demo.SCENES.map(s => s[0]);
const states = () => { const d = new Demo(xm, files), all = []; d.drawFrom = Infinity; d.onScene = i => { all[i] = d.snapshot(); }; const t = performance.now(); for (const v of d.frames()) if (v.k >= S[S.length - 1]) break; console.log(`undrawn run to the last scene: ${(performance.now() - t).toFixed(0)} ms`); return all; };
const skip = Engine.prototype.skip, less = states(); Engine.prototype.skip = () => false; const full = states(); Engine.prototype.skip = skip;
for (let i = 0; i < S.length; i++) if (!isDeepStrictEqual(less[i], full[i])) { fails++; console.log('FAIL state at the start of scene', i); }
console.log(`${fails ? 'FAIL' : 'ok  '} ${S.length} scene starts, ${fails} differing`);
const d = new Demo(xm, files), snaps = [], H = []; d.onScene = i => { snaps[i] = d.snapshot(); };
for (const v of d.frames()) { H[v.k] = hash(v); if (v.k >= S[3]) break; }
d.onScene = null;
for (const s of [0, 2]) {
  const a = S[s], end = S[s + 1]; let n = 0, bad = 0, turned = 0, back = 0;
  for (let k = end - 1; k >= a; k -= n < 6 ? 1 : step) {                   // the scene's last frames are drawn on every way
    d.restore(snaps[s]); let it = d.frames(d.script(s), a), v = null;
    if (n % 2) {
      const turn = n < 6 ? k : a + Math.floor((k - a) * ((k * 31) % 100) / 100); d.drawFrom = end + 500; do v = it.next().value; while (v.k < turn); turned++;
      if (!d.canReach(k) || v.k === k && v.quiet) { back++; d.restore(snaps[s]); it = d.frames(d.script(s), a); v = null; } }
    d.drawFrom = k; while (!v || v.k < k) v = it.next().value;
    n++; if (v.quiet || hash(v) !== H[k]) { bad++; if (bad < 6) console.log('differs', k); }
  }
  fails += bad; console.log(`${bad ? 'FAIL' : 'ok  '} scene ${s} ${Demo.SCENES[s][1].name}: ${n} jumps, ${turned} of them redirected on the way (${back} had to start again), ${bad} differing`);
}
process.exitCode = fails ? 1 : 0;
