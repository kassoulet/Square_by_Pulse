// Golden frames and entry state for tools/port_test.mjs from a recompiled-scene asset (offline oracle, no Unicorn run):
//   node tools/oracle_gold.mjs web/assets/rcXXX.bin.gz OUTDIR [N]
// Writes OUTDIR/fNNNN.bin (presented buffer, NNNN = 2n for flip n), OUTDIR/dac.json ([tag, port, value]; writes before flip n are tagged 2n,
// so port_test's "tags <= 2n" rule shows them with flip n), and OUTDIR/entry.json + entry.bin in re/entry_state.py's format, read from the
// asset's memory at the scene entry.  The assets were checked frame by frame (pixels + DAC) against the PC53 Unicorn goldens in session 15,
// so these files stand in for re/rc_gold.py + re/entry_state.py when /tmp has been wiped.  Pages the scene never reads are zero in the
// asset, hence zero in entry.bin too (the scene cannot depend on them).
// Also OUTDIR/postrace.json: (tick, song position) at each flip.  For a JUMP-capture asset (rc2ed, rc338: the scene started at tick 0 while the
// music player ran at its real place) the positions do not follow xm_times.json exactly; port_test then feeds them to the port (env POS=gold).
import fs from 'fs'; import zlib from 'zlib';
import * as R from '../web/js/x86rt.mjs';
import { RcScene, unpackInit } from '../web/js/rcscene.mjs'; import { pakOpen } from '../web/js/pak.js';
const [initf, out, N = 1e9] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const here = p => new URL('../web/assets/' + p, import.meta.url);
RcScene.ext['zebou.lzw'] = new Uint8Array(fs.readFileSync(here('ZEBOU.LZW'))); RcScene.ext['people.lzw'] = new Uint8Array(fs.readFileSync(here('PEOPLE.LZW')));
const S = new RcScene(unpackInit(new Uint8Array(zlib.gunzipSync(fs.readFileSync(initf)))), pakOpen(new Uint8Array(fs.readFileSync(here('SQUARE.PAK')))));

// entry state (same addresses as re/entry_state.py)
const u32 = a => R.rd32(a) >>> 0, i32 = a => R.rd32(a) | 0, f32 = a => R.rdf32(a), bytes = (a, n) => R.m8.slice(a, a + n);
const CB = { 0x260d5: 'palfade', 0x29a3b: 'plasmaFlicker', 0x2c9b1: 'stripes' };
const cbs = [...Array(8)].map((_, i) => { const f = u32(0x111bfc + 4 * i); return [f ? (CB[f] || f.toString(16)) : null, u32(0x111c1c + 4 * i), u32(0x111c3c + 4 * i)]; });
const arena = u32(0x10ce54), back = u32(0x10d188) - 0xa00, back2 = u32(0x10d18c) - 0xa00;
const J = { tick: u32(0x10ce4c), lastTick: u32(0x10ce50), pos: i32(0x10ce28), seed: u32(0x1087a0), invert: i32(0x121698),
  fade: { cur: f32(0x121690), target: f32(0x121694), step: f32(0x10600c), force: i32(0x12169c) },
  palA: [...bytes(0x10ce88, 768)], palB: [...bytes(0x121390, 768)], dac: new Array(768).fill(0), cbs, cbCounter: u32(0x10ce34), meshRuns: i32(0x1084dc), beatFlash: i32(0x131d40), blurX: i32(0x108514), blurY: i32(0x108518), flicker: f32(0x121810),
  stripes: { init: i32(0x108358), ...Object.fromEntries([['pos', 0x12a044], ['target', 0x12a0c4], ['val', 0x12a144], ['speed', 0x12a1c4]].map(([k, a]) => [k, [...Array(32)].map((_, i) => i32(a + 4 * i))])) },
  addr: { arena, back, back2 }, note: 'from ' + initf.split('/').pop() + ' (tools/oracle_gold.mjs); dac unknown at entry (zeros)' };
fs.writeFileSync(out + '/entry.json', JSON.stringify(J));
fs.writeFileSync(out + '/entry.bin', Buffer.concat([bytes(arena, 9 * 0x10000), bytes(back, 0x4c400), bytes(back2, 0x10e00)]));

// frames + DAC writes
const dac = []; let n = 0;
S.hooks(); const out0 = R.H.out; R.H.out = (p, v) => { out0(p, v); if (p === 0x3c8 || p === 0x3c9) dac.push([2 * n, p, v]); };
const posTrace = [];   // (tick, song position) at every flip: the positions the scene's polls saw
const pres0 = R.H.present; R.H.present = (buf, rows) => { pres0(buf, rows); posTrace.push([u32(0x10ce4c), i32(0x10ce28)]); fs.writeFileSync(out + '/f' + String(2 * n).padStart(4, '0') + '.bin', R.m8.subarray(buf, buf + 320 * rows)); n++; };
while (n < +N && S.step()) ;
fs.writeFileSync(out + '/dac.json', JSON.stringify(dac));
fs.writeFileSync(out + '/postrace.json', JSON.stringify(posTrace));
console.log(initf, 'entry tick', J.tick, 'pos', J.pos, '->', n, 'frames,', dac.length, 'DAC writes');
