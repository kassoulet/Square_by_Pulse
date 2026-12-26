// node tools/seektest.mjs : the player's timeline and seek path in node (web/js/demo.js, as web/js/worker.js runs it).
// 1. One straight run of the whole script from frame 0: a hash of every frame (picture + DAC as shown); the first frame of every
//    scene; and, where GOLD (default ~/tmp/claude/pls_sqrf-agent) holds the golden frames of a scene (g_rcXXX/fNNNN.bin, from
//    tools/oracle_gold.mjs re/rc/assets/rcXXX.bin.gz), every frame of the chained run against them.
// 2. A second Demo seeks like the worker: back to a scene-start snapshot (Demo.snapshot/restore) and replays; each target frame must
//    hash the same as in the straight run.  Env SEEK=0 skips parts 2 and 3.
// 3. (env UNDRAWN=0 skips it) The scout's run: Demo.drawFrom = Infinity, no frame drawn except the last four of a scene. Then every scene is
//    run from the snapshot that run left at its start, all its frames drawn and compared with the straight run; in the scenes that keep
//    nothing in the frame buffers from picture to picture (ALONE) these buffers are put back before every frame to what the scene's first
//    frame left there (undrawn frames do not write them), so every frame is checked as the target of a jump that draws nothing else
//    (the last Demo.DRAWN frames are always drawn, so they are run on).
import fs from 'fs';
import { Demo, FILES } from '../web/js/demo.js';
const R = p => new URL('../' + p, import.meta.url);
const xm = JSON.parse(fs.readFileSync(R('web/assets/xm_times.json'))), files = {};
for (const n of FILES) files[n] = new Uint8Array(fs.readFileSync(R('web/assets/' + n)));
const FPS = +(process.env.FPS || 60);
const GOLD = FPS !== 30 ? '/nonexistent' : process.env.GOLD || process.env.HOME + '/tmp/claude/pls_sqrf-agent';
// FULL (default GOLD/full/gold): one uninterrupted Unicorn run of the original from boot (re/rc_gold.py with SNAPDIR, no LOAD/JUMP), whose
// present hook fires twice per flip: frame k = fNNNN.bin with NNNN = 2k, DAC writes tagged as in port_test (<= 2k before frame k).
// Every frame of the chained run is compared with it (pixels and the DAC shown) where it exists.
const FULL = FPS === 30 && process.env.FULL || GOLD + '/full/gold';
let fdac = []; try { fdac = JSON.parse(fs.readFileSync(FULL + '/dac.json')); } catch {}
let fp = new Uint8Array(768), fi = 0, fk = [0, 0];
const fullPal = k => { for (; fi < fdac.length && fdac[fi][0] <= 2 * k; fi++) { const [, p, v] = fdac[fi]; if (p === 968) fk = [v, 0]; else if (p === 969) { fp[fk[0] * 3 + fk[1]] = v; if (++fk[1] === 3) { fk[1] = 0; fk[0] = (fk[0] + 1) & 255; } } } return fp; };
const fstat = [];
// the golden captures of each scene call; the JUMP captures (started from a snapshot, not from the previous scene) are not the
// chained run's history: they are listed but not compared
const ASSET = ['rc29', 'rc366', 'rc305', 'rc1fa', 'rc2ed', 'rc31f', 'rc28f', 'rc243', 'rc34', 'rc33b', 'rc32a', 'rc2f4', 'rc338', 'rc32b', 'rc390'];
const JUMP = new Set(['rc29', 'rc366', 'rc305', 'rc1fa', 'rc2ed', 'rc338', 'rc32a']);
// rc32a (brain, first call) is not a JUMP-clock capture but, like every rc asset, it was entered through the harness's JUMP stub with the stack
// 4 bytes lower than main does (esp 0x14b0e8 vs 0x14b0ec): the scene's uninitialised up vector reads other stale bytes there (session 33).
// The port uses the full run's bytes, so that golden is not compared; the full-run comparison below covers the scene.   // rc29: JUMP from the boot snapshot taken at the opening's first flip (its seed is 481 draws into the scene)
const hash = (f, n, p) => { let h = 0x811c9dc5; for (let i = 0; i < n; i++) h = Math.imul(h ^ f[i], 0x1000193); for (let i = 0; i < p.length; i++) h = Math.imul(h ^ p[i], 0x1000193); return h >>> 0; };
const H = [], start = [], stat = []; let s0 = -1, k0 = 0, t0 = performance.now(), fails = 0;
{ const d = new Demo(xm, files, FPS);
  for (const { k, s, frame, rows, dac } of d.frames()) {
    if (s !== s0) { start[s] = k; s0 = s; stat[s] = { n: 0, bad: 0, gold: 0, ms: 0 }; k0 = k; }
    H[k] = hash(frame, 320 * rows, dac); const st = stat[s]; st.n++;
    { const f = `${FULL}/f${String(2 * k).padStart(4, '0')}.bin`, fs_ = fstat[s] ||= { n: 0, px: 0, pal: 0, palN: 0, first: [] };
      if (k < xm.length * FPS && fs.existsSync(f)) { const g = fs.readFileSync(f); fs_.n++;   // past the module end the harness kept the last row (no loop)
        let d = 0; for (let i = 0; i < g.length; i++) d += frame[i] !== g[i]; if (d) { fs_.px++; if (fs_.first.length < 5) fs_.first.push(k + ':' + d); }
        const lastTag = fdac.length ? fdac[fdac.length - 1][0] : -1; if (k >= 2 && 2 * k <= lastTag) { const P = fullPal(k); fs_.palN++; let dp = 0; for (let i = 0; i < 768; i++) dp += dac[i] !== P[i]; if (dp) fs_.pal++; } } }
    if (!JUMP.has(ASSET[s]) && k < xm.length * FPS) {   // past the module's end the harness kept the last row (no loop): its frames are not the original's
      const f = `${GOLD}/g_${ASSET[s]}/f${String(2 * (k - k0)).padStart(4, '0')}.bin`;
      if (fs.existsSync(f)) { const g = fs.readFileSync(f); st.gold++; let d = 0; for (let i = 0; i < g.length; i++) d += frame[i] !== g[i]; if (d) { st.bad++; if (process.env.LIST && st.bad <= 12) console.log(`  scene ${s} frame ${k - k0} (${k}): ${d} pixels differ`); } } }
  }
  for (let s = 0; s < ASSET.length; s++) { const st = stat[s]; fails += st.bad;
    console.log(`scene ${s} ${Demo.SCENES[s][1].name} (${ASSET[s]}): frames ${start[s]}-${start[s] + st.n - 1}, ` + (JUMP.has(ASSET[s]) ? (ASSET[s] === 'rc32a' ? 'golden entered with the stack 4 bytes lower: not compared' : 'JUMP-capture golden: not compared') : `${st.gold} compared with the golden, ${st.bad} differing`)); }
  for (let s = 0; s < ASSET.length; s++) { const f = fstat[s]; if (f && f.n) { fails += f.px + f.pal; console.log(`scene ${s} ${Demo.SCENES[s][1].name} vs the full run: ${f.n} frames, ${f.px} pixel-differing ${f.first.join(' ')}; DAC compared on ${f.palN}, ${f.pal} differing`); } }
  console.log(`straight run: ${H.length} frames, ${((performance.now() - t0) / H.length).toFixed(1)} ms/frame; scene starts [${start.join(', ')}]`);
  const want = d.start; if (want.join() !== start.join()) { console.log('the scene first frames in demo.js differ from the run: ' + want.join()); fails++; } }
if (process.env.SEEK !== '0') {
  const d = new Demo(xm, files, FPS), snaps = []; d.onScene = i => { if (!snaps[i]) snaps[i] = d.snapshot(); };
  let it = d.frames(), cur = -1, last = null;
  const step = () => { const r = it.next(); if (r.done) return false; cur = r.value.k; last = r.value; return true; };
  function seek(k) {
    const s = d.sceneOf(k); d.drawFrom = k;   // as the worker: the frames on the way are not drawn
    if (k < cur || (k === cur ? last.quiet : cur >= 0 && !d.canReach(k)) || (snaps[s] && d.start[s] > cur)) { d.restore(snaps[s]); it = d.frames(d.script(s), d.start[s]); cur = d.start[s] - 1; }
    while (cur < k && step());
    return hash(last.frame, 320 * last.rows, last.dac);
  }
  const N = H.length, T = [N - 1, N - 2, 100, start[3] + 10, start[1], start[7] + 500, start[2] - 1, 40, start[14] + 700, start[9] + 5, start[5], 0, start[12] + 60, start[11] - 1, N - 1];
  let bad = 0;
  for (const k of T) { const t = performance.now(), ok = seek(k) === H[k]; bad += !ok; console.log(`${ok ? 'ok  ' : 'FAIL'} seek to frame ${k} (scene ${d.sceneOf(k)}) ${(performance.now() - t).toFixed(0)} ms`); }
  console.log(bad ? bad + ' seeks differ' : `all ${T.length} seeks exact`); fails += bad;
  // part 3
  if (process.env.UNDRAWN !== '0') {
    const q = new Demo(xm, files, FPS), took = []; let t1 = performance.now(), t2 = t1, n = 0; q.drawFrom = Infinity;
    q.onScene = i => { if (i) took.push(Math.round(performance.now() - t2)); snaps[i] = q.snapshot(); t2 = performance.now(); };
    for (const { quiet } of q.frames()) n += quiet;
    console.log(`undrawn run: ${n} of ${H.length} frames not drawn, ${((performance.now() - t1) / 1000).toFixed(1)} s (ms per scene: ${took.join(' ')})`);
    const ALONE = new Set([1, 2, 3, 5, 8, 12, 14]), res = [];
    for (let s = 0; s < q.start.length; s++) {
      q.drawFrom = Infinity; q.onScene = null; q.restore(snaps[s]); let k = q.start[s], bad = 0, first = -1; const end = q.start[s + 1] ?? H.length, keep = new Uint8Array(q.E.frameMem.length);
      const it = q.frames(q.script(s), k); q.drawFrom = 0;
      for (; k < end; k++) { if (ALONE.has(s) && k > q.start[s] && k <= end - Demo.DRAWN) q.E.frameMem.set(keep); const v = it.next().value; if (k === q.start[s]) keep.set(q.E.frameMem); if (hash(v.frame, 320 * v.rows, v.dac) !== H[k]) { bad++; if (first < 0) first = k; } }
      res.push(bad); if (bad) console.log(`FAIL scene ${s} from the undrawn run's state: ${bad} of ${end - q.start[s]} frames differ, first ${first}`); fails += bad;
    }
    console.log(`all ${H.length} frames drawn again from the undrawn run's scene starts: ${res.reduce((a, b) => a + b)} differing`);
  }
}
process.exitCode = fails ? 1 : 0;
