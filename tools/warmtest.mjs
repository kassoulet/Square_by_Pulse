// node tools/warmtest.mjs [scene ...] : jumps into the scenes whose pictures feed the next ones (static warm in web/js/scenes/*.js).
// demo.js starts drawing such a scene at a multiple of Demo.GRID frames, from emptied planes, at least `warm` frames before the wanted one.
// For every such starting point the scene is run as a jump does it (undrawn up to there, drawn from there on), and every frame a jump
// would take from that starting point is compared (picture + DAC) with the straight run, in which everything is drawn.
import fs from 'fs';
import { Demo, FILES } from '../web/js/demo.js';
const R = p => new URL('../' + p, import.meta.url);
const xm = JSON.parse(fs.readFileSync(R('web/assets/xm_times.json'))), files = {};
for (const n of FILES) files[n] = new Uint8Array(fs.readFileSync(R('web/assets/' + n)));
const hash = v => { const f = v.frame, n = 320 * v.rows, p = v.dac; let h = 0x811c9dc5; for (let i = 0; i < n; i++) h = Math.imul(h ^ f[i], 0x1000193); for (let i = 0; i < p.length; i++) h = Math.imul(h ^ p[i], 0x1000193); return h >>> 0; };
const only = process.argv.slice(2).map(Number), d = new Demo(xm, files), snaps = [], H = [], S = d.start, G = Demo.GRID;
d.onScene = i => { snaps[i] = d.snapshot(); };
for (const v of d.frames()) H[v.k] = hash(v);
d.onScene = null; let fails = 0, total = 0;
for (let s = 0; s < S.length; s++) {
  const w = Demo.SCENES[s][1].warm; if (!w || only.length && !only.includes(s)) continue;
  const a = S[s], end = S[s + 1] ?? H.length, lastStart = a + Math.floor((end - Demo.DRAWN - w - a) / G) * G; let n = 0, starts = 0; const bad = [];
  for (let g = a + G; g <= lastStart; g += G) {
    const to = g === lastStart ? end - 1 : g + w + G - 1;            // the frames a jump reaches from here
    d.restore(snaps[s]); d.drawFrom = Math.min(g + w, end - Demo.DRAWN); starts++;
    for (const v of d.frames(d.script(s), a)) { if (v.k >= g + w) { d.drawFrom = Math.min(v.k + 1, to); n++; if (v.quiet || hash(v) !== H[v.k]) bad.push(v.k - g); } if (v.k >= to) break; }
  }
  total += n; fails += bad.length;
  console.log(`${bad.length ? 'FAIL' : 'ok  '} scene ${s} ${Demo.SCENES[s][1].name}, warm ${w}: ${n} frames from ${starts} starting points, ${bad.length} differing` + (bad.length ? ` (latest ${Math.max(...bad)} frames after the start)` : ''));
}
console.log(`${total} frames, ${fails} differing`); process.exitCode = fails ? 1 : 0;
