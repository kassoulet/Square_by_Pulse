// node tools/seektest.mjs : the player's timeline and seek path in node (web/js/demo.js, as web/js/worker.js runs it).
// 1. One straight run of the whole script from frame 0: a hash of every frame (picture + DAC as shown); the first frame of every
//    scene; and, where GOLD (default /tmp/pls_sqrf-agent) holds the golden frames of a scene (g_rcXXX/fNNNN.bin, from
//    tools/oracle_gold.mjs re/rc/assets/rcXXX.bin.gz), every frame of the chained run against them.
// 2. A second Demo seeks like the worker: back to a scene-start snapshot (Demo.snapshot/restore) and replays; each target frame must
//    hash the same as in the straight run.  Env SEEK=0 skips part 2.
import fs from 'fs';
import { Demo, FILES } from '../web/js/demo.js';
const R = p => new URL('../' + p, import.meta.url);
const xm = JSON.parse(fs.readFileSync(R('web/assets/xm_times.json'))), files = {};
for (const n of FILES) files[n] = new Uint8Array(fs.readFileSync(R('web/assets/' + n)));
const GOLD = process.env.GOLD || '/tmp/pls_sqrf-agent';
// the golden captures of each scene call; the JUMP captures (started from a snapshot, not from the previous scene) are not the
// chained run's history: they are listed but not compared
const ASSET = ['rc29', 'rc366', 'rc305', 'rc1fa', 'rc2ed', 'rc31f', 'rc28f', 'rc243', 'rc34', 'rc33b', 'rc32a', 'rc2f4', 'rc338', 'rc32b', 'rc390'];
const JUMP = new Set(['rc366', 'rc305', 'rc1fa', 'rc2ed', 'rc338']);
const hash = (f, n, p) => { let h = 0x811c9dc5; for (let i = 0; i < n; i++) h = Math.imul(h ^ f[i], 0x1000193); for (let i = 0; i < p.length; i++) h = Math.imul(h ^ p[i], 0x1000193); return h >>> 0; };
const H = [], start = [], stat = []; let s0 = -1, k0 = 0, t0 = performance.now(), fails = 0;
{ const d = new Demo(xm, files);
  for (const { k, s, frame, rows, dac } of d.frames()) {
    if (s !== s0) { start[s] = k; s0 = s; stat[s] = { n: 0, bad: 0, gold: 0, ms: 0 }; k0 = k; }
    H[k] = hash(frame, 320 * rows, dac); const st = stat[s]; st.n++;
    if (!JUMP.has(ASSET[s]) && k < xm.length * 30) {   // past the module's end the harness kept the last row (no loop): its frames are not the original's
      const f = `${GOLD}/g_${ASSET[s]}/f${String(2 * (k - k0)).padStart(4, '0')}.bin`;
      if (fs.existsSync(f)) { const g = fs.readFileSync(f); st.gold++; let d = 0; for (let i = 0; i < g.length; i++) d += frame[i] !== g[i]; if (d) { st.bad++; if (process.env.LIST && st.bad <= 12) console.log(`  scene ${s} frame ${k - k0} (${k}): ${d} pixels differ`); } } }
  }
  for (let s = 0; s < ASSET.length; s++) { const st = stat[s]; fails += st.bad;
    console.log(`scene ${s} ${Demo.SCENES[s][1].name} (${ASSET[s]}): frames ${start[s]}-${start[s] + st.n - 1}, ` + (JUMP.has(ASSET[s]) ? 'JUMP-capture golden: not compared' : `${st.gold} compared with the golden, ${st.bad} differing`)); }
  console.log(`straight run: ${H.length} frames, ${((performance.now() - t0) / H.length).toFixed(1)} ms/frame; scene starts [${start.join(', ')}]`);
  const want = Demo.SCENES.map(x => x[0]); if (want.join() !== start.join()) { console.log('Demo.SCENES first frames differ from the run: ' + want.join()); fails++; } }
if (process.env.SEEK !== '0') {
  const d = new Demo(xm, files), snaps = []; d.onScene = i => { if (!snaps[i]) snaps[i] = d.snapshot(); };
  let it = d.frames(), cur = -1, last = null;
  const step = () => { const r = it.next(); if (r.done) return false; cur = r.value.k; last = r.value; return true; };
  function seek(k) {
    const s = Demo.sceneOf(k);
    if (k < cur || (snaps[s] && Demo.SCENES[s][0] > cur)) { d.restore(snaps[s]); it = d.frames(d.script(s), Demo.SCENES[s][0]); cur = Demo.SCENES[s][0] - 1; }
    while (cur < k && step());
    return hash(last.frame, 320 * last.rows, last.dac);
  }
  const N = H.length, T = [N - 1, N - 2, 100, start[3] + 10, start[1], start[7] + 500, start[2] - 1, 40, start[14] + 700, start[9] + 5, start[5], 0, start[12] + 60, start[11] - 1, N - 1];
  let bad = 0;
  for (const k of T) { const t = performance.now(), ok = seek(k) === H[k]; bad += !ok; console.log(`${ok ? 'ok  ' : 'FAIL'} seek to frame ${k} (scene ${Demo.sceneOf(k)}) ${(performance.now() - t).toFixed(0)} ms`); }
  console.log(bad ? bad + ' seeks differ' : `all ${T.length} seeks exact`); fails += bad;
}
process.exitCode = fails ? 1 : 0;
