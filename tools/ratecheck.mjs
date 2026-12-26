// node tools/ratecheck.mjs [FPS] : the port's whole chained run (web/js/demo.js) at FPS pictures a second (argument or env FPS; default 60, the player's rate = one 60 Hz tick per flip,
// 30 = two) against the recompiled original (re/rc, offline oracle) run at the same rate, picture by picture (pixels + DAC as shown), in lockstep.
// The oracle is chained here: every scene call starts from its own entry snapshot (re/rc/assets), with the engine state the previous call
// left in the ORACLE's memory written over it (clock, song position, rand seed, palettes, fade, callbacks, stripes, texture and frame
// buffers, DAC), and the song position from the XM timing table. At FPS=30 this chained oracle can be checked against the port, which
// equals the original's uninterrupted run (tools/seektest.mjs).
// Env: FLIGHT=orig = the canyon flight as the original computes it (a thousandth of the position per DRAWN frame) on both sides; without
// it, at 60, both sides add half of it per frame (the oracle's constant 1000.0 at 0x1016a8 is written as 2000.0).  S1 = last scene to run.
import fs from 'fs'; import zlib from 'zlib';
import * as R from '../re/rc/x86rt.mjs';
import { RcScene, unpackInit } from '../re/rc/rcscene.mjs';
import { Demo, FILES } from '../web/js/demo.js';
const fps = +(process.argv[2] || process.env.FPS || 60), tpf = 60 / fps, orig = process.env.FLIGHT === 'orig';
const P = p => new URL('../' + p, import.meta.url), xm = JSON.parse(fs.readFileSync(P('web/assets/xm_times.json'))), files = {};
for (const n of FILES) files[n] = new Uint8Array(fs.readFileSync(P('web/assets/' + n)));
RcScene.ext['zebou.lzw'] = files['ZEBOU.LZW']; RcScene.ext['people.lzw'] = files['PEOPLE.LZW'];
const demo = new Demo(xm, files, fps); demo.E.holdFlight = !orig;
const ASSET = ['rc29', 'rc366', 'rc305', 'rc1fa', 'rc2ed', 'rc31f', 'rc28f', 'rc243', 'rc34', 'rc33b', 'rc32a', 'rc2f4', 'rc338', 'rc32b', 'rc390'];
const m = R.m8, u32 = a => R.rd32(a) >>> 0;
const songPos = t => demo.E.songPos(t);   // MIDASgetPlayStatus: the XM timing table, looping at the module's end
// the engine globals a scene call leaves to the next one: [address, bytes]
const GLOBALS = [[0x10ce28, 4], [0x10ce34, 4], [0x10ce4c, 8], [0x10ce88, 768], [0x1087a0, 4], [0x10600c, 4], [0x121390, 768], [0x121690, 16], [0x121810, 4],
  [0x111bfc, 0x60], [0x1084dc, 4], [0x131d40, 4], [0x108514, 8], [0x108358, 4], [0x12a044, 0x200]];
function take(pal, dacIdx) { const a = u32(0x10ce54), b = u32(0x10d188) - 0xa00, c = u32(0x10d18c) - 0xa00;
  return { g: GLOBALS.map(([p, n]) => m.slice(p, p + n)), mem: m.slice(a, a + 0x90000), back: m.slice(b, b + 0x4c400), back2: m.slice(c, c + 0x10e00), pal: pal.slice(), dac: dacIdx.slice() }; }
function give(s, S) { const a = u32(0x10ce54), b = u32(0x10d188) - 0xa00, c = u32(0x10d18c) - 0xa00;
  GLOBALS.forEach(([p], i) => m.set(s.g[i], p)); m.set(s.mem, a); m.set(s.back, b); m.set(s.back2, c); S.pal = s.pal.slice(); S.dac = s.dac.slice(); }
let left = null, S = null, nOracle = 0;
function enter(i) {
  const init = unpackInit(new Uint8Array(zlib.gunzipSync(fs.readFileSync(P(`re/rc/assets/${ASSET[i]}.bin.gz`)))));
  if (ASSET[i] === 'rc32a') init.esp += 4;   // captured through the JUMP stub, 4 bytes lower than main calls it (README): the scene reads a stale stack variable
  S = new RcScene(init, demo.E.K.pak); S.save = () => {};   // no checkpoints
  R.H.TPF = tpf; R.H.pos = () => R.wr32(0x10ce28, songPos(u32(0x10ce4c)));
  if (left) give(left, S); else {   // the first call: main's own state (as in the Demo constructor), not the snapshot's, which was taken after the scene's first frame
    const E = demo.E; for (const [p] of GLOBALS.slice(9, 10)) m.fill(0, p, p + 0x60); R.wr32(0x10ce4c, 0); R.wr32(0x10ce50, 0); R.wr32(0x1087a0, E.K.tables.seed | 0);
    R.wrf32(0x121690, 0); R.wrf32(0x121694, 0); R.wrf32(0x10600c, 0.01); R.wr32(0x12169c, 0); R.wr32(0x111bfc, 0x260d5); R.wr32(0x111c3c, 1); m.fill(0, 0x10ce88, 0x10ce88 + 768); m.fill(0, 0x121390, 0x121390 + 768); R.wr32(0x121810, 0);
    const a = u32(0x10ce54); m.fill(0, a, a + 0x80000);
    m.set(E.K.tables.lut, a + 0x80000);   // the start-up multiply table whole: a snapshot holds only the pages its own scene reads
    const b = u32(0x10d188) - 0xa00, c = u32(0x10d18c) - 0xa00; m.fill(0, b, b + 0x4c400); m.fill(0, c, c + 0x10e00); }
  if (fps === 60 && !orig) { if (ASSET[i] === 'rc243') { if (R.rdf32(0x1016a8) !== 1000) throw new Error('flight constant not found'); R.wrf32(0x1016a8, 2000); } }
}
const st = [], start = []; let cur = -1, t0 = performance.now(), total = 0, bad = 0;
const S1 = +(process.env.S1 || 14);
const report = s => { const x = st[s]; console.log(`scene ${s} ${Demo.SCENES[s][1].name}: frames ${start[s]}-${start[s] + x.n - 1} (${x.n}), ${x.px} pixel-differing, ${x.pal} DAC-differing${x.short ? `, the oracle ended ${x.short} frames earlier` : ''}${x.extra ? ', the oracle runs longer' : ''} ${x.first.join(' ')} [${((performance.now() - t0) / 1000).toFixed(0)} s]`); };
for (const { k, s, frame, rows, dac } of demo.frames()) {
  if (s > S1) break;
  if (s !== cur) {
    if (cur >= 0) { if (S.step()) { st[cur].extra = true; while (S.step()); } left = take(S.pal, S.dac); report(cur); }
    enter(s); cur = s; start[s] = k; st[s] = { n: 0, px: 0, pal: 0, first: [] };
  }
  const x = st[s]; x.n++; total++;
  if (!S.step()) { x.short = (x.short || 0) + 1; bad++; continue; }
  let d = +(S.rows !== rows) * 1e6; const g = S.screen; for (let i = 0, n = 320 * rows; i < n; i++) if (g[i] !== frame[i]) d++;
  let p = 0; for (let i = 0; i < 768; i++) if (S.palShown[i] !== dac[i]) p++;
  if (d) { x.px++; if (x.first.length < 4) x.first.push((k - start[s]) + ':' + d); }
  if (p && k >= 2) { x.pal++; if (x.first.length < 4) x.first.push((k - start[s]) + ':dac' + p); }
  if (d || (p && k >= 2)) bad++;
}
if (S.step()) st[cur].extra = true;
report(cur);
console.log(`fps ${fps}${orig ? ' (original flight)' : ''}: ${total} frames, ${bad} differing; first frames [${start.join(', ')}]; ${((performance.now() - t0) / 1000).toFixed(0)} s`);
process.exitCode = bad || st.some(x => x.extra) ? 1 : 0;
