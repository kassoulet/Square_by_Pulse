// Unit check of ported engine routines against the original's code (offline oracle): run a recompiled scene asset to a frame, then for each
// case call the recompiled routine FN[addr] and the port on the same memory state, and compare the bytes they write and the rand() seed.
//   node tools/unit_oracle.mjs [ASSET=web/assets/rc2f4.bin.gz] [FRAME=40]
import fs from 'fs'; import zlib from 'zlib';
import * as R from '../web/js/x86rt.mjs';
import { FN, setRegs, getRegs } from '../web/js/sqr.gen.mjs';
import { RcScene, unpackInit } from '../web/js/rcscene.mjs'; import { pakOpen } from '../web/js/pak.js';
import { SAT127 } from '../web/js/engine.js';
import { blur13, planeTables, planeMix, rowShade, sparkle, stripes } from '../web/js/gfx.js';
import { DIV21 } from '../web/js/data.js';
const [asset = 'web/assets/rc2f4.bin.gz', frame = 40] = process.argv.slice(2);
const pak = pakOpen(new Uint8Array(fs.readFileSync(new URL('../web/assets/SQUARE.PAK', import.meta.url))));
const S = new RcScene(unpackInit(new Uint8Array(zlib.gunzipSync(fs.readFileSync(asset)))), pak); S.frame(+frame);
const base = R.m8.slice(0, 0x6400000), regs0 = getRegs(), sp0 = R.S.sp, f0 = R.f.slice();
const u32 = a => R.rd32(a) >>> 0, back = u32(0x10d188), back2 = u32(0x10d18c), arena = u32(0x10ce54);
const tex = k => arena + k * 0x10000, lut = u32(0x10ce80), fad = u32(0x10ce78);
// a minimal engine for the port: rand() on the guest seed, the stripe state read from guest memory
const engineFrom = m => {
  const dv = new DataView(m.buffer), E = { seed: dv.getUint32(0x1087a0, true), rand() { this.seed = (Math.imul(this.seed, 0x41c64e6d) + 0x3039) >>> 0; return (this.seed >>> 16) & 0x7fff; } };
  const arr = a => Int32Array.from({ length: 32 }, (_, i) => dv.getInt32(a + 4 * i, true));
  E.stripes = { init: dv.getInt32(0x108358, true), pos: arr(0x12a044), target: arr(0x12a0c4), val: arr(0x12a144), speed: arr(0x12a1c4) };
  return E;
};
const plTab = m => [0x111c5c, 0x111d5c, 0x111e5c].map(a => m.subarray(a, a + 256));
const cases = [
  ['blur13 0x2b6a6', 0x2b6a6, { eax: back + 0xfa00, edx: back }, [], (m, E) => blur13(m, back + 0xfa00, m, back, m.subarray(0x106e51)), [[back + 0xfa00, 64000]]],
  ['planeTables 0x1c8bb(40,12)', 0x1c8bb, {}, [0x41400000, 0x42200000], (m, E) => planeTables(plTab(m), 40, 12), [[0x111c5c, 0x300]]],
  ['planeTables 0x1c8bb(128,100)', 0x1c8bb, {}, [0x42c80000, 0x43000000], (m, E) => planeTables(plTab(m), 128, 100), [[0x111c5c, 0x300]]],
  ['planeMix 0x2b8e7', 0x2b8e7, { eax: back, edx: back2, ebx: back }, [], (m, E) => planeMix(m, back, m, back2, m, back, plTab(m), m.subarray(lut)), [[back, 64000]]],
  ['stripes 0x2c861 (step)', 0x2c861, { eax: 0, edx: 0x1e, ebx: 6, ecx: -4 }, [], (m, E) => stripes(E, null, 0, 0x1e, 6, -4), [[0x12a044, 0x200]]],
  ['stripes 0x2c861 (draw)', 0x2c861, { eax: 0x12a47c, edx: 0x22, ebx: 2, ecx: -3 }, [], (m, E) => stripes(E, m, 0x12a47c, 0x22, 2, -3), [[0x12a47c, 200], [0x12a044, 0x200]]],
  ['stripes 0x2c861 (first call)', 0x2c861, { eax: 0, edx: 0x1e, ebx: 6, ecx: -4 }, [], (m, E) => stripes(E, null, 0, 0x1e, 6, -4), [[0x12a044, 0x200], [0x108358, 4]], m => m.fill(1, 0x108358, 0x108359)],
  ['rowShade 0x2c154', 0x2c154, { eax: back, edx: 0x12a47c, ebx: 0x1234567 }, [], (m, E) => rowShade(m, back, m, 0x12a47c, 0x1234567, m.subarray(fad), m.subarray(0x10fbd4)), [[back, 64000]]],
  ['sparkle 0x2c02e', 0x2c02e, { eax: tex(5), edx: back, ebx: 0x89abc }, [], (m, E) => sparkle(E, m, tex(5), m, back, 0x89abc, m.subarray(0x110be4), SAT127), [[tex(5), 64000 + 4 * 320]]],
];
let fails = 0;
for (const [name, addr, regs, stack, port, regions, prep] of cases) {
  R.m8.set(base); if (prep) prep(R.m8); const m = R.m8.slice(0, 0x6400000);   // the port's copy of the same state
  setRegs({ ...regs0, eax: regs.eax | 0, ebx: regs.ebx | 0, ecx: regs.ecx | 0, edx: regs.edx | 0 }); R.S.sp = 8; R.f.fill(0);   // empty x87 stack, as at the real call sites
  let esp = regs0.esp - 0x400; for (const v of stack) { esp -= 4; R.wr32(esp, v); } esp -= 4; R.wr32(esp, 0x3ff50005);   // stack arguments in push order, then the return address
  setRegs({ ...getRegs(), esp });
  FN[addr]();
  const E = engineFrom(m); port(m, E);
  { const dv = new DataView(m.buffer), w = (a, A) => A.forEach((v, i) => dv.setInt32(a + 4 * i, v, true)), T = E.stripes;   // the port keeps the stripes in E: back into memory to compare
    w(0x12a044, T.pos); w(0x12a0c4, T.target); w(0x12a144, T.val); w(0x12a1c4, T.speed); dv.setInt32(0x108358, T.init, true); }
  let d = 0, first = -1; for (const [a, n] of regions) for (let i = a; i < a + n; i++) if (m[i] !== R.m8[i]) { d++; if (first < 0) first = i; }
  const seedOk = E.seed === (R.rd32(0x1087a0) >>> 0);
  if (d && process.env.V) { const L = []; for (const [a, n] of regions) for (let i = a; i < a + n && L.length < 12; i++) if (m[i] !== R.m8[i]) L.push('0x' + i.toString(16) + ':' + m[i] + '/' + R.m8[i]); console.log('  port/original', L.join(' ')); }
  console.log((d || !seedOk ? 'FAIL ' : 'ok   ') + name + ': ' + d + ' bytes differ' + (first >= 0 ? ' (first at 0x' + first.toString(16) + ')' : '') + (seedOk ? '' : ', rand seed differs'));
  fails += d > 0 || !seedOk;
}
process.exitCode = fails ? 1 : 0;
