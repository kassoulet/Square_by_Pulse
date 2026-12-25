// Unit check of ported engine routines against the original's code (offline oracle): run a recompiled scene asset to a frame, then for each
// case call the recompiled routine FN[addr] and the port on the same memory state, and compare the bytes they write and the rand() seed.
//   node tools/unit_oracle.mjs [ASSET=re/rc/assets/rc2f4.bin.gz] [FRAME=40]
import fs from 'fs'; import zlib from 'zlib';
import * as R from '../re/rc/x86rt.mjs';
import { FN, setRegs, getRegs } from '../re/rc/sqr.gen.mjs';
import { RcScene, unpackInit } from '../re/rc/rcscene.mjs'; import { pakOpen } from '../web/js/pak.js';
import { SAT127 } from '../web/js/engine.js';
import { blur13, planeTables, planeMix, rowShade, sparkle, stripes } from '../web/js/gfx.js';
import { DIV21 } from '../web/js/data.js';
import { f32 } from '../web/js/engine.js';
// a copy of the guest's 100 MB of memory that writes only the non-zero pages: the untouched ones take no real memory (full copies, one per
// case, pile up past 2 GB)
const copyMem = () => { const n = 0x6400000, c = new Uint8Array(n), q = new BigUint64Array(R.buf, 0, n >> 3);
  for (let p = 0; p < n; p += 4096) { let k = p >> 3; const e = k + 512; while (k < e && !q[k]) k++; if (k < e) c.set(R.m8.subarray(p, p + 4096), p); } return c; };
const [asset = 're/rc/assets/rc2f4.bin.gz', frame = 40] = process.argv.slice(2);
const pak = pakOpen(new Uint8Array(fs.readFileSync(new URL('../web/assets/SQUARE.PAK', import.meta.url))));
const S = new RcScene(unpackInit(new Uint8Array(zlib.gunzipSync(fs.readFileSync(asset)))), pak); S.frame(+frame);
const base = copyMem(), regs0 = getRegs(), sp0 = R.S.sp, f0 = R.f.slice();
const u32 = a => R.rd32(a) >>> 0, back = u32(0x10d188), back2 = u32(0x10d18c), arena = u32(0x10ce54);
const tex = k => arena + k * 0x10000, lut = u32(0x10ce80), fad = u32(0x10ce78);
// a minimal engine for the port: rand() on the guest seed, the stripe state read from guest memory
const engineAt0 = m => ({ file: n => pak.get(n.toLowerCase()) });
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
  R.m8.set(base); if (prep) prep(R.m8); const m = copyMem();   // the port's copy of the same state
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

// ---- the cube field engine (web/js/cubefield.js): build, animate, project, draw, each against the original on the same state ----
{
  const C3 = await import('../web/js/cubefield.js');
  const f32at = (mm, a) => new DataView(mm.buffer).getFloat32(a, true), i32at = (mm, a) => new DataView(mm.buffer).getInt32(a, true);
  const nv = R.rd32(0x108398), nf = R.rd32(0x10839c);
  // the port's mesh and engine from a memory image (vertex and face pointers become indices)
  const meshFrom = mm => {
    const vb = i32at(mm, 0x1316f8) >>> 0, fb = i32at(mm, 0x131700) >>> 0, cb = i32at(mm, 0x12f6d0) >>> 0;
    const M = { nv, nf, V: new Float32Array(nv * 3), C: new Float32Array(nv * 3), sx: new Int32Array(nv), sy: new Int32Array(nv), fv: new Int32Array(nf * 3), fn: new Float32Array(nf * 3),
      fc: new Int32Array(nf), ord: new Int32Array(nf), next: new Int32Array(nf), cell: new Float32Array(289 * 4), bucket: new Int32Array(0x800) };
    for (let i = 0; i < nv; i++) { for (let k = 0; k < 3; k++) { M.V[3 * i + k] = f32at(mm, vb + 32 * i + 4 * k); M.C[3 * i + k] = f32at(mm, vb + 32 * i + 12 + 4 * k); } M.sx[i] = i32at(mm, vb + 32 * i + 0x18); M.sy[i] = i32at(mm, vb + 32 * i + 0x1c); }
    for (let f = 0; f < nf; f++) { for (let k = 0; k < 3; k++) { M.fv[3 * f + k] = ((i32at(mm, fb + 52 * f + 4 * k) >>> 0) - vb) / 32; M.fn[3 * f + k] = f32at(mm, fb + 52 * f + 0x18 + 4 * k); }
      M.fc[f] = i32at(mm, fb + 52 * f + 0x24); const o = i32at(mm, fb + 52 * f + 0x30) >>> 0; M.ord[f] = o; M.next[f] = o >= fb && o < fb + 52 * nf ? (o - fb) / 52 + 1 : 0; }
    for (let i = 0; i < 289 * 4; i++) M.cell[i] = f32at(mm, cb + 4 * i);
    for (let k = 0; k < 0x800; k++) { const o = i32at(mm, 0x12f6d4 + 4 * k) >>> 0; M.bucket[k] = o ? (o - fb) / 52 + 1 : 0; }
    return M;
  };
  const engineAt = mm => { const E = engineFrom(mm); E.cam = Float32Array.from({ length: 12 }, (_, i) => f32at(mm, 0x12f410 + 4 * i)); E.planes = plTab(mm).map(t => t.slice());
    E.back = mm.subarray(back - 0xa00); E.back2 = mm.subarray(back2 - 0xa00); E.lut = mm.subarray(lut); return E; };
  const same = (name, a, b) => { let d = 0, first = -1; for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i]) && !(a[i] === b[i])) { d++; if (first < 0) first = i; }
    if (d) console.log('    ' + name + ': ' + d + ' differ, first #' + first + ' port ' + a[first] + ' original ' + b[first]); return d; };
  const call = (addr, regs, stack = []) => { R.S.sp = 8; R.f.fill(0); let esp = regs0.esp - 0x400; for (const v of stack) { esp -= 4; R.wr32(esp, v); } esp -= 4; R.wr32(esp, 0x3ff50005);
    setRegs({ ...regs0, eax: regs.eax | 0, ebx: regs.ebx | 0, ecx: regs.ecx | 0, edx: regs.edx | 0, esp }); FN[addr](); };
  const lists = M => { const L = []; for (let k = 0x7ff; k >= 0; k--) for (let f = M.bucket[k] - 1; f >= 0; f = M.next[f] - 1) L.push(k * 65536 + f); return L; };
  const report = (name, d, E) => { const seedOk = E.seed === (R.rd32(0x1087a0) >>> 0); console.log((d || !seedOk ? 'FAIL ' : 'ok   ') + name + ': ' + d + ' values differ' + (seedOk ? '' : ', rand seed differs')); fails += d > 0 || !seedOk; };
  // build
  R.m8.set(base); { const m = copyMem(), E = engineAt(m); const P = C3.buildCubeField(E); call(0x2d940, {}); const G = meshFrom(R.m8);
    const d = same('cells', P.cell, G.cell) + same('vertices', P.V, G.V) + same('face corners', P.fv, G.fv) + same('normals', P.fn, G.fn) + same('colours', P.fc, G.fc)
      + same('camera', E.cam, engineAt(R.m8).cam) + same('planes', E.planes.flatMap(t => [...t]), plTab(R.m8).flatMap(t => [...t]));
    report('buildCubeField 0x2d940', d, E); }
  // animate + project + draw on the frame's own mesh, at two times
  for (const t of [f32(3.7), f32(41.25)]) {
    R.m8.set(base); const m = copyMem(), E = engineAt(m), P = meshFrom(m);
    const vb = R.rd32(0x1316f8), fb = R.rd32(0x131700);
    C3.animateCubeField(E, P, t); call(0x2d706, {}, [new Uint32Array(Float32Array.of(t).buffer)[0]]); let G = meshFrom(R.m8);
    report('animateCubeField 0x2d706 t=' + t, same('vertices', P.V, G.V) + same('order', P.ord, G.ord), E);
    C3.projectCubeField(E, P); call(0x2d24c, { eax: vb, edx: fb, ebx: 0x12f410, ecx: nv }, [nf]); G = meshFrom(R.m8);
    report('projectCubeField 0x2d24c t=' + t, same('camera space', P.C, G.C) + same('sx', P.sx, G.sx) + same('sy', P.sy, G.sy) + same('buckets', P.bucket, G.bucket)
      + same('bucket lists', lists(P), lists(G)), E);
    C3.drawCubeField(E, P); call(0x2d510, {}); G = meshFrom(R.m8);
    report('drawCubeField 0x2d510 t=' + t, same('back', m.subarray(back, back + 64000), R.m8.subarray(back, back + 64000)) + same('back2', m.subarray(back2, back2 + 64000), R.m8.subarray(back2, back2 + 64000)) + same('buckets', P.bucket, G.bucket), E);
  }
  process.exitCode = fails ? 1 : 0;
}

// ---- camera paths (web/js/path.js) ----
{
  const PA = await import('../web/js/path.js');
  R.m8.set(base); const E = engineAt0(R.m8), P = PA.loadPath(E, 'cubes.fpl');
  const gn = R.rd32(0x11f0d8), keys = Float32Array.from({ length: (gn + 3) * 12 }, (_, i) => new DataView(R.m8.buffer).getFloat32(0x11c0d8 + 4 * i, true));
  P.keys.copyWithin(0, 12, 24);   // the scene copies key 1 over key 0 after loading
  let d = (P.n !== gn) + keys.reduce((s, v, i) => s + !Object.is(P.keys[i], v), 0);
  console.log((d ? 'FAIL ' : 'ok   ') + 'loadPath 0x228e0 (cubes.fpl, ' + P.n + ' keys): ' + d + ' values differ'); fails += d > 0;
  for (const [name, addr, fn] of [['pathCamera 0x22b23', 0x22b23, PA.pathCamera], ['pathBSpline 0x22a02', 0x22a02, PA.pathBSpline]]) {
    let bad = 0;
    for (const t of [0, 0.37, 1, 2.5, 7.123, gn - 0.01, gn].map(f32)) {
      R.m8.set(base); const out = new Float32Array(12); fn(P, t, out);
      R.S.sp = 8; R.f.fill(0); let esp = regs0.esp - 0x400; esp -= 4; R.wr32(esp, 0x12f410); esp -= 4; R.wr32(esp, new Uint32Array(Float32Array.of(t).buffer)[0]); esp -= 4; R.wr32(esp, 0x3ff50005);
      setRegs({ ...regs0, esp }); FN[addr]();
      for (let k = 0; k < 12; k++) if (!Object.is(out[k], new DataView(R.m8.buffer).getFloat32(0x12f410 + 4 * k, true))) { bad++; if (process.env.V) console.log('    t=' + t + ' #' + k + ' port ' + out[k] + ' original ' + new DataView(R.m8.buffer).getFloat32(0x12f410 + 4 * k, true)); }
    }
    console.log((bad ? 'FAIL ' : 'ok   ') + name + ' at 7 times: ' + bad + ' values differ'); fails += bad > 0;
  }
  process.exitCode = fails ? 1 : 0;
}

// ---- the molecule objects of scene 0x1faa1 (web/js/molecule.js): load, ring, ring shape, transform ----
{
  const MO = await import('../web/js/molecule.js');
  const dv = () => new DataView(R.m8.buffer), u = a => dv().getUint32(a, true);
  const molFrom = p => {   // the guest object at p in the port's layout
    const n = dv().getInt32(p, true), nb = dv().getInt32(p + 4, true), A = u(p + 0x24), B = u(p + 0x20);
    return { n, nb, head: Int32Array.from({ length: 8 }, (_, i) => dv().getInt32(p + 4 * i, true)), ai: Int32Array.from({ length: n * MO.ATOM }, (_, i) => dv().getInt32(A + 4 * i, true)),
      bonds: Int32Array.from({ length: 2 * nb }, (_, i) => dv().getInt32(B + 4 * i, true)), M: Float32Array.from({ length: 9 }, (_, i) => dv().getFloat32(p + 0x28 + 4 * i, true)),
      pos: Float32Array.from({ length: 3 }, (_, i) => dv().getFloat32(p + 0x4c + 4 * i, true)) };
  };
  const diff = (P, G) => ['head', 'ai', 'bonds', 'M', 'pos'].reduce((s, k) => { let d = 0; for (let i = 0; i < Math.max(P[k].length, G[k].length); i++) if (P[k][i] !== G[k][i]) { d++; if (process.env.V && d < 6) console.log('    ' + k + ' #' + i + ' port ' + P[k][i] + ' original ' + G[k][i]); } return s + d; }, 0);
  const callR = (addr, regs, stack = []) => { R.S.sp = 8; R.f.fill(0); let esp = regs0.esp - 0x400; for (const v of stack) { esp -= 4; R.wr32(esp, v); } esp -= 4; R.wr32(esp, 0x3ff50005);
    setRegs({ ...regs0, eax: regs.eax | 0, ebx: regs.ebx | 0, ecx: regs.ecx | 0, edx: regs.edx | 0, esp }); FN[addr](); return getRegs().eax >>> 0; };
  const E = { K: { tables: { noise: base.subarray(0x110be4) } } };
  const fbits = x => new Uint32Array(Float32Array.of(x).buffer)[0];
  const rep = (name, d) => { console.log((d ? 'FAIL ' : 'ok   ') + name + ': ' + d + ' values differ'); fails += d > 0; };
  for (const [file, ptr] of [['c6h12o5.mol', 0x1013a5], ['caffeine.mol', 0x1013b6], ['ecstasy.mol', 0x1013c8]]) {
    R.m8.set(base); const G = molFrom(callR(0x1e09c, { eax: ptr })), P = MO.loadMol(pak.get(file));
    rep('loadMol 0x1e09c (' + file + ', ' + P.n + ' atoms, ' + P.nb + ' bonds)', diff(P, G));
    // transform with a turned orientation, an offset position and a camera
    R.m8.set(base); const p = callR(0x1e09c, { eax: ptr }), Q = MO.loadMol(pak.get(file));
    const M = [0.8, -0.6, 0, 0.36, 0.48, -0.8, 0.48, 0.64, 0.6].map(f32), pos = [0.3, -1.25, 9.5].map(f32), cam = [0.1, 0.2, -3].map(f32), rows = [0.96, 0, -0.28, 0, 1, 0, 0.28, 0, 0.96].map(f32);
    M.forEach((v, i) => dv().setFloat32(p + 0x28 + 4 * i, v, true)); pos.forEach((v, i) => dv().setFloat32(p + 0x4c + 4 * i, v, true)); Q.M.set(M); Q.pos.set(pos);
    const C = 0x6300000; [...cam, ...rows].forEach((v, i) => dv().setFloat32(C + 4 * i, v, true));
    MO.transformMol(Q, Float32Array.from(cam), Float32Array.from(rows)); callR(0x1e55b, { eax: p, edx: C }, [0]);
    rep('transformMol 0x1e55b (' + file + ')', diff(Q, molFrom(p)));
  }
  R.m8.set(base); rep('newRing 0x1e427', diff(MO.newRing(E), molFrom(callR(0x1e427, {}))));
  for (const t of [0.5, 13.37, 77.1].map(f32)) {
    R.m8.set(base); const p = callR(0x1e427, {}), P = MO.newRing(E); MO.ringShape(E, P, t); callR(0x1e32b, { eax: p }, [fbits(t)]);
    rep('ringShape 0x1e32b t=' + t, diff(P, molFrom(p)));
  }
  // drawMol 0x1ea8f (bonds 0x1dcb6 + balls 0x1defb) on a transformed molecule, into back: far, near (atoms behind the camera, big balls), off to a side
  const asPort = G => { const o = { ...G, af: new Float32Array(G.ai.buffer) }; return o; };
  for (const [file, ptr] of [['c6h12o5.mol', 0x1013a5], ['caffeine.mol', 0x1013b6], ['ecstasy.mol', 0x1013c8]]) for (const [pos, args] of [
    [[0.3, -1.25, 9.5], [0, 0, 0.25, 0.7, 0, 0]], [[0.3, -1.25, 9.5], [0xff, 0xfe, 0.1, 0.4, 0, 0]], [[1, 0.5, -0.8], [0xff, 0xfe, 0.1, 0.4, 0, 0]],
    [[1, 0.5, -0.5], [0, 0, 0.25, 0.7, 0, 0]], [[-6, 3, 4], [0x12, 0x34, 0.25, 0.7, 13, -7]]]) {
    R.m8.set(base); const p = callR(0x1e09c, { eax: ptr });
    const M = [0.8, -0.6, 0, 0.36, 0.48, -0.8, 0.48, 0.64, 0.6].map(f32), cam = [0.1, 0.2, -3].map(f32), rows = [0.96, 0, -0.28, 0, 1, 0, 0.28, 0, 0.96].map(f32);
    M.forEach((v, i) => dv().setFloat32(p + 0x28 + 4 * i, v, true)); pos.map(f32).forEach((v, i) => dv().setFloat32(p + 0x4c + 4 * i, v, true));
    const C = 0x6300000; [...cam, ...rows].forEach((v, i) => dv().setFloat32(C + 4 * i, v, true));
    callR(0x1e55b, { eax: p, edx: C }, [0]);
    const m = copyMem(), o = asPort(molFrom(p)), [lc, bc, w, sc, dx, dy] = args;
    MO.drawMol(m, back, o, lc, bc, f32(w), f32(sc), dx, dy);
    callR(0x1ea8f, { eax: p, edx: lc, ebx: bc }, [dy, dx, fbits(f32(sc)), fbits(f32(w))]);
    let d = 0; for (let i = back - 0xa00; i < back + 64000 + 0xa00; i++) d += m[i] !== R.m8[i];
    let lit = 0; for (let i = back; i < back + 64000; i++) lit += R.m8[i] !== base[i];
    rep('drawMol 0x1ea8f (' + file + ' at ' + pos + ', colours ' + lc + '/' + bc + ', ' + lit + ' pixels changed)', d);
  }
  // motion: the scene's set-up values, two objects about to fall out (respawn), then the tick callback 0x1eb7f
  { R.m8.set(base); const m = copyMem(), E2 = engineFrom(m), S = MO.initMotion(E2);
    S.pos[1] = f32(-19.99); S.speed[0] = f32(0.03); S.pos[3 * 7 + 1] = f32(-19.98); S.speed[7] = f32(0.031);
    const put = (a, A) => A.forEach((v, i) => dv().setFloat32(a + 4 * i, v, true));
    put(0x11ab4c, S.pos); put(0x11ac00, S.M); put(0x11ae1c, S.R); put(0x11b038, S.speed); dv().setUint32(0x1087a0, E2.seed, true);
    for (let k = 0; k < 3; k++) { MO.motionTick(E2, S); callR(0x1eb7f, {}); }
    const get = (a, n) => Float32Array.from({ length: n }, (_, i) => dv().getFloat32(a + 4 * i, true));
    let d = 0; for (const [k, a] of [['pos', 0x11ab4c], ['M', 0x11ac00], ['R', 0x11ae1c], ['speed', 0x11b038]]) { const G = get(a, S[k].length); for (let i = 0; i < G.length; i++) if (!Object.is(G[i], S[k][i])) { d++; if (process.env.V && d < 6) console.log('    ' + k + ' #' + i + ' port ' + S[k][i] + ' original ' + G[i]); } }
    d += E2.seed !== (R.rd32(0x1087a0) >>> 0);
    rep('motionTick 0x1eb7f x3 (with 2 respawns)', d); }
  process.exitCode = fails ? 1 : 0;
}

// ---- scene 0x305f7 (web/js/planet.js, orb.js, gfx.js box5/gstMix/fadMix, raster.js texGouraud), on the state of rc305 at a frame ----
for (const F of [60, 300]) {
  const PL = await import('../web/js/planet.js'), OR = await import('../web/js/orb.js'), GX = await import('../web/js/gfx.js');
  const S5 = new RcScene(unpackInit(new Uint8Array(zlib.gunzipSync(fs.readFileSync(new URL('../re/rc/assets/rc305.bin.gz', import.meta.url))))), pak); S5.frame(F);
  const base5 = copyMem(), regs5 = getRegs();
  const dv = () => new DataView(R.m8.buffer), u = a => dv().getUint32(a, true), fl = a => dv().getFloat32(a, true), i32 = a => dv().getInt32(a, true);
  const fbits = x => new Uint32Array(Float32Array.of(x).buffer)[0];
  const rep = (name, d) => { console.log((d ? 'FAIL ' : 'ok   ') + name + ' (rc305 frame ' + F + '): ' + d + ' values differ'); fails += d > 0; };
  const callR = (addr, regs, stack = []) => { R.S.sp = 8; R.f.fill(0); let esp = regs5.esp - 0x800; for (const v of stack) { esp -= 4; R.wr32(esp, v); } esp -= 4; R.wr32(esp, 0x3ff50005);
    setRegs({ ...regs5, eax: regs.eax | 0, ebx: regs.ebx | 0, ecx: regs.ecx | 0, edx: regs.edx | 0, esp }); FN[addr](); };
  const cmpB = (m, regions) => { let d = 0; for (const [a, n] of regions) for (let i = a; i < a + n; i++) if (m[i] !== R.m8[i]) { d++; if (process.env.V && d < 8) console.log('    0x' + i.toString(16) + ' port ' + m[i] + ' original ' + R.m8[i]); } return d; };
  const cmpA = (P, G, name) => { let d = 0; for (let i = 0; i < Math.max(P.length, G.length); i++) if (!Object.is(P[i], G[i])) { d++; if (process.env.V && d < 6) console.log('    ' + name + ' #' + i + ' port ' + P[i] + ' original ' + G[i]); } return d; };
  const back5 = u(0x10d188), ar = u(0x10ce54), T = k => ar + k * 0x10000, lut5 = u(0x10ce80), fad5 = u(0x10ce78), gst5 = u(0x10ce7c);
  const camAt = () => Float32Array.from({ length: 12 }, (_, i) => fl(0x12f410 + 4 * i));
  // the mesh (built at start-up by 0x2f7d7): vertex positions, texture records, face corners
  if (F === 60) {
    const M = PL.planetMesh(), vb = u(0x131b04), fb = u(0x131b08), tb = u(0x131b0c);
    let d = cmpA(M.V, Float32Array.from({ length: PL.NV * 3 }, (_, i) => fl(vb + 32 * (i / 3 | 0) + 4 * (i % 3))), 'V');
    // texture records: only those of the textured faces (the asset keeps only the memory pages the scene reads; the dark half's records are not read)
    const used = [...new Set(M.fv.slice(3 * PL.NFLAT))].sort((a, b) => a - b), pick = A => Int32Array.from(used, i => A[i]);
    d += cmpA(pick(M.tu), Int32Array.from(used, i => i32(tb + 24 * i)), 'u') + cmpA(pick(M.tv), Int32Array.from(used, i => i32(tb + 24 * i + 4)), 'v') + cmpA(pick(M.tc), Int32Array.from(used, i => i32(tb + 24 * i + 8)), 'c');
    d += cmpA(M.fv, Int32Array.from({ length: PL.NF * 3 }, (_, i) => (u(fb + 52 * (i / 3 | 0) + 4 * (i % 3)) - vb) / 32), 'faces');
    d += cmpA(M.fv, Int32Array.from({ length: PL.NF * 3 }, (_, i) => (u(fb + 52 * (i / 3 | 0) + 12 + 4 * (i % 3)) - tb) / 24), 'face records');
    rep('planetMesh 0x2f7d7', d);
    // the orb records (0x28ac0, at 0x1216a0)
    const O = OR.loadOrb({ file: n => pak.get(n) }, 'pulse.orb'), ob = u(0x1216a0), on = i32(0x1216a4);
    const G = []; for (let i = 0; i < on; i++) { const o = ob + 36 * i; G.push(i32(o), i32(o + 4), i32(o + 8), i32(o + 12), i32(o + 16), i32(o + 24), i32(o + 28), fl(o + 32)); }
    rep('loadOrb 0x28ac0', cmpA(O.flatMap(r => [r.x0, r.y0, r.x1, r.y1, r.type, r.n1, r.n2, r.phase]), G, 'orb'));
  }
  // rotMatrix 0x2c7ac and rayGrid 0x2ccc6 at two angles
  for (const [a, b, s, sh] of [[11.5, 8.2, 13.1, 5123.25], [13.9, 6.03, 30.5, -77.5]].map(v => v.map(f32))) {
    R.m8.set(base5); const out = new Float32Array(9), O = 0x6300000; PL.rotMatrix(a, b, out); callR(0x2c7ac, {}, [O, fbits(b), fbits(a)]);
    rep('rotMatrix 0x2c7ac (' + a + ', ' + b + ')', cmpA(out, Float32Array.from({ length: 9 }, (_, i) => fl(O + 4 * i)), 'M'));
    const G = new Int32Array(3 * 41 * 33); for (let i = 0; i < G.length; i++) G[i] = i32(0x12a544 + 4 * i);
    PL.rayGrid(G, out, s, sh, f32(1.5)); callR(0x2ccc6, { eax: O }, [fbits(f32(1.5)), fbits(sh), fbits(s)]);
    rep('rayGrid 0x2ccc6 (s ' + s + ')', cmpA(G, Int32Array.from({ length: G.length }, (_, i) => i32(0x12a544 + 4 * i)), 'grid'));
  }
  // waveInit 0x3028f (rand), plasmaGrid 0x30320 + 0x2bcfc into buffer 0
  { R.m8.set(base5); const E = engineFrom(copyMem()), W = PL.waveInit(E); callR(0x3028f, {});
    rep('waveInit 0x3028f', cmpA(W, Float32Array.from({ length: 128 }, (_, i) => fl(0x131b18 + 4 * i)), 'W') + (E.seed !== (R.rd32(0x1087a0) >>> 0))); }
  for (const t of [f32(2.25), f32(61.7)]) {
    R.m8.set(base5); const m = copyMem(), W = Float32Array.from({ length: 128 }, (_, i) => fl(0x131b18 + 4 * i)), G = new Int32Array(3 * 33 * 33);
    for (let i = 0; i < G.length; i++) G[i] = i32(0x12a544 + 4 * i);
    PL.plasmaGrid(G, W, t); GX.gridMap(m.subarray(T(1)), m, u(0x10ce74), G, 32, 32, 256); callR(0x30320, {}, [fbits(t)]);
    rep('plasmaGrid 0x30320 t=' + t, cmpA(G, Int32Array.from({ length: G.length }, (_, i) => i32(0x12a544 + 4 * i)), 'grid') + cmpB(m, [[u(0x10ce74), 0x10000]]));
  }
  // drawPlanet 0x2fc95 with and without lines
  for (const I of [0, 12]) {
    R.m8.set(base5); R.m8[0x103861] = I; const m = copyMem(), M = PL.planetMesh();
    PL.drawPlanet(m, back5, back5 + 0xfa00, M, camAt(), m.subarray(u(0x10ce74)), m.subarray(fad5), I, m.subarray(lut5));
    callR(0x2fc95, {}, [0]);
    const vb = u(0x131b04);
    let d = cmpB(m, [[back5, 64000], [back5 + 0xfa00, 64000]]);
    d += cmpA(M.C, Float32Array.from({ length: PL.NV * 3 }, (_, i) => fl(vb + 32 * (i / 3 | 0) + 12 + 4 * (i % 3))), 'C') + cmpA(M.sx, Int32Array.from({ length: PL.NV }, (_, i) => i32(vb + 32 * i + 24)), 'sx') + cmpA(M.sy, Int32Array.from({ length: PL.NV }, (_, i) => i32(vb + 32 * i + 28)), 'sy');
    rep('drawPlanet 0x2fc95 (lines ' + I + ')', d);
  }
  // gstMix 0x2bfee, fadMix 0x2c558 on the scene's planes (box5 0x2c1bb has no recompiled body to compare with: the oracle runs it as a hand-written native, re/pre.js BOX5)
  for (const [name, addr, regs, fn, out] of [
    ['gstMix 0x2bfee', 0x2bfee, { eax: back5, edx: T(4) + 0x400 }, m => GX.gstMix(m, back5, m, T(4) + 0x400, m.subarray(gst5)), back5],
    ['fadMix 0x2c558', 0x2c558, { eax: back5, edx: T(2), ebx: fad5 }, m => GX.fadMix(m, back5, m, T(2), m.subarray(fad5)), back5]]) {
    R.m8.set(base5); const m = copyMem(); fn(m); callR(addr, regs); rep(name, cmpB(m, [[out, 64000]]));
  }
  // satBlur 0x26493 as the scene calls it: ebx = trunc(1 + e), ecx = trunc(e + 1.5), stack trunc(e), trunc(e), gain, 200, 1, on pulse.raw's table
  if (F === 300) for (const e of [f32(98.2), f32(7.6), f32(0.9)]) {
    R.m8.set(base5); const pr = pak.get('pulse.raw').slice(0, 64000); for (let i = 0; i < 64000; i++) pr[i] >>= 1;
    const S = new Int32Array(64000); GX.summedArea(S, pr, 0, 200); const SA = 0x6300000; new Uint8Array(S.buffer).forEach((v, i) => { R.m8[SA + i] = v; });
    const n = Math.trunc(e), a = Math.trunc(1 + e), b = Math.trunc(e + 1.5), gain = Math.trunc(256 - e * 2), m = copyMem();
    GX.satBlur(m, back5 + 0xfa00, S, a, b, n, n, gain, 200, 1);
    callR(0x26493, { eax: back5 + 0xfa00, edx: SA, ebx: a, ecx: b }, [1, 200, gain, n, n]);
    rep('satBlur 0x26493 (pulse, e ' + e + ')', cmpB(m, [[back5 + 0xfa00, 64000]]));
  }
  // drawOrb 0x28a91 at clocks across the growing and the full phases
  for (const t of [0.05, 0.3, 0.62, 0.9, 1.4, 2.95, 4.2].map(f32)) for (const I of [12, 8]) {
    R.m8.set(base5); R.m8[0x103861] = I; const m = copyMem(), O = OR.loadOrb({ file: n => pak.get(n) }, 'pulse.orb');
    m.fill(0, back5, back5 + 64000); R.m8.fill(0, back5, back5 + 64000);
    OR.drawOrb(m, back5, O, t, m.subarray(lut5), I); callR(0x28a91, {}, [fbits(t)]);
    let lit = 0; for (let i = back5; i < back5 + 64000; i++) lit += R.m8[i] !== 0;
    rep('drawOrb 0x28a91 t=' + t + ' I=' + I + ' (' + lit + ' pixels lit)', cmpB(m, [[back5, 64000]]));
  }
}
process.exitCode = fails ? 1 : 0;

// ---- scene 0x366f2's callees (gfx.js gridMapShade / fadSubMix, planet.js drawPlanetWire), on the state of rc366 at a frame ----
for (const F of [200, 600]) {
  const PL = await import('../web/js/planet.js'), GX = await import('../web/js/gfx.js');
  const S6 = new RcScene(unpackInit(new Uint8Array(zlib.gunzipSync(fs.readFileSync(new URL('../re/rc/assets/rc366.bin.gz', import.meta.url))))), pak); S6.frame(F);
  const base6 = copyMem(), regs6 = getRegs();
  const dv = () => new DataView(R.m8.buffer), u = a => dv().getUint32(a, true), i32 = a => dv().getInt32(a, true);
  const fbits = x => new Uint32Array(Float32Array.of(x).buffer)[0];
  const rep = (name, d) => { console.log((d ? 'FAIL ' : 'ok   ') + name + ' (rc366 frame ' + F + '): ' + d + ' values differ'); fails += d > 0; };
  const callR = (addr, regs, stack = []) => { R.S.sp = 8; R.f.fill(0); let esp = regs6.esp - 0x800; for (const v of stack) { esp -= 4; R.wr32(esp, v); } esp -= 4; R.wr32(esp, 0x3ff50005);
    setRegs({ ...regs6, eax: regs.eax | 0, ebx: regs.ebx | 0, ecx: regs.ecx | 0, edx: regs.edx | 0, esp }); FN[addr](); };
  const cmpB = (m, regions) => { let d = 0; for (const [a, n] of regions) for (let i = a; i < a + n; i++) if (m[i] !== R.m8[i]) { d++; if (process.env.V && d < 8) console.log('    0x' + i.toString(16) + ' port ' + m[i] + ' original ' + R.m8[i]); } return d; };
  const back6 = u(0x10d188), ar = u(0x10ce54), T = k => ar + k * 0x10000, lut6 = u(0x10ce80), fad6 = u(0x10ce78);
  // gridMapShade 0x31888 on the frame's grid (and on a grid with a random shade coordinate), buffer 3 into back
  for (const rnd of [0, 1]) {
    R.m8.set(base6); if (rnd) { let s = 12345; for (let i = 0; i < 41 * 26; i++) { s = (Math.imul(s, 1103515245) + 12345) | 0; dv().setInt32(0x12a544 + 12 * i + 8, (s >> 8) & 0xfffff, true); } }
    const m = copyMem(), G = Int32Array.from({ length: 3 * 41 * 26 }, (_, i) => i32(0x12a544 + 4 * i));
    GX.gridMapShade(m.subarray(T(3)), m, back6, G, m.subarray(fad6)); callR(0x31888, { eax: T(3), edx: back6 });
    rep('gridMapShade 0x31888' + (rnd ? ' (random w)' : ''), cmpB(m, [[back6, 64000]]));
  }
  { R.m8.set(base6); const m = copyMem(); GX.fadSubMix(m, back6, m, T(2), m.subarray(fad6)); callR(0x2c50b, { eax: back6, edx: T(2), ebx: fad6 });
    rep('fadSubMix 0x2c50b', cmpB(m, [[back6, 64000]])); }
  // drawPlanetWire 0x30030 with a test camera and two squash factors
  for (const [s, I, pos] of [[1, 12, [0.5, -1, -12]], [0.35, 30, [3, 2, -6]]]) {
    R.m8.set(base6); R.m8[0x103861] = I; const CA = 0x6300000, cam = Float32Array.of(...pos, 0.96, 0, -0.28, 0, 1, 0, 0.28, 0, 0.96);
    cam.forEach((v, i) => dv().setFloat32(CA + 4 * i, v, true));
    const m = copyMem(), M = PL.planetMesh();
    PL.drawPlanetWire(m, back6, M, cam, f32(s), I, m.subarray(lut6)); callR(0x30030, { eax: CA }, [fbits(f32(s))]);
    let lit = 0; for (let i = back6; i < back6 + 64000; i++) lit += m[i] !== base6[i];
    rep('drawPlanetWire 0x30030 (s ' + s + ', ' + lit + ' pixels changed)', cmpB(m, [[back6, 64000]]));
  }
}
process.exitCode = fails ? 1 : 0;

// ---- 0x35c40 (web/js/object3d.js loadObject), the four objects of scene 0x366f2 ----
{
  const OB = await import('../web/js/object3d.js');
  const S6 = new RcScene(unpackInit(new Uint8Array(zlib.gunzipSync(fs.readFileSync(new URL('../re/rc/assets/rc366.bin.gz', import.meta.url))))), pak); S6.frame(5);
  const base6 = copyMem(), regs6 = getRegs();
  const dv = () => new DataView(R.m8.buffer), u = a => dv().getUint32(a, true), i32 = a => dv().getInt32(a, true), fl = a => dv().getFloat32(a, true);
  for (const [name, ptr] of [['3bulbe.dat', 0x102308], ['3spike.dat', 0x102318], ['1bulbe.dat', 0x102328], ['1spike.dat', 0x102338]]) {
    R.m8.set(base6); R.S.sp = 8; R.f.fill(0); let esp = regs6.esp - 0x800; esp -= 4; R.wr32(esp, 0x3ff50005);
    setRegs({ ...regs6, eax: ptr, esp }); FN[0x35c40](); const o = getRegs().eax >>> 0;
    const P = OB.loadObject(pak.get(name)), nv = i32(o), nf = i32(o + 4), vb = u(o + 8), fb = u(o + 12);
    const G = { V: [], N: [], col: [], fv: [], f4: [], fn: [] };
    for (let i = 0; i < nv; i++) { for (let k = 0; k < 3; k++) { G.V.push(fl(vb + 72 * i + 4 * k)); G.N.push(fl(vb + 72 * i + 0x18 + 4 * k)); } G.col.push(i32(vb + 72 * i + 0x30)); }
    for (let f = 0; f < nf; f++) { for (let k = 0; k < 3; k++) { G.fv.push((u(fb + 36 * f + 4 * k) - vb) / 72); G.fn.push(fl(fb + 36 * f + 0x10 + 4 * k)); } G.f4.push(i32(fb + 36 * f + 12)); }
    let d = (P.nv !== nv) + (P.nf !== nf);
    for (const k of Object.keys(G)) for (let i = 0; i < G[k].length; i++) if (!Object.is(P[k][i], G[k][i])) { d++; if (process.env.V && d < 6) console.log('    ' + k + ' #' + i + ' port ' + P[k][i] + ' original ' + G[k][i]); }
    console.log((d ? 'FAIL ' : 'ok   ') + 'loadObject 0x35c40 (' + name + ', ' + nv + ' vertices, ' + nf + ' faces): ' + d + ' values differ'); fails += d > 0;
  }
  process.exitCode = fails ? 1 : 0;

  // 0x360e2 transformObject: 3bulbe and 1spike at two poses (one partly nearer than z = 2), into the depth buckets
  const fbits = x => new Uint32Array(Float32Array.of(x).buffer)[0], CA = 0x6300000;
  const rot = (a, b) => { const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
    return Float32Array.of(ca, 0, sa, sa * sb, cb, -ca * sb, -sa * cb, sb, ca * cb); };
  for (const [name, ptr, pos, a, b, g] of [['3bulbe.dat', 0x102308, [0.5, -0.3, 6], 0.7, 0.3, 0], ['1spike.dat', 0x102338, [0.2, 0.4, 14], -1.1, 2.2, 0.7]]) {
    R.m8.set(base6); R.S.sp = 8; R.f.fill(0); let esp = regs6.esp - 0x800; esp -= 4; R.wr32(esp, 0x3ff50005);
    setRegs({ ...regs6, eax: ptr, esp }); FN[0x35c40](); const o = getRegs().eax >>> 0;
    const P = OB.loadObject(pak.get(name)), cam = Float32Array.of(0.3, -0.2, 0, 0.96, 0, -0.28, 0, 1, 0, 0.28, 0, 0.96), M = rot(a, b);
    P.pos.set(pos); P.M.set(M); pos.forEach((v, i) => dv().setFloat32(o + 0x10 + 4 * i, v, true)); M.forEach((v, i) => dv().setFloat32(o + 0x1c + 4 * i, v, true));
    cam.forEach((v, i) => dv().setFloat32(CA + 4 * i, v, true)); dv().setFloat32(0x131dbc, g, true);
    const zbA = u(0x131db8); R.m8.fill(0, zbA, zbA + 0x2000);
    const zb = OB.newBuckets(); OB.transformObject(P, cam, f32(g), zb);
    esp = regs6.esp - 0x800; esp -= 4; R.wr32(esp, 0x3ff50005); R.S.sp = 8; R.f.fill(0);
    setRegs({ ...regs6, eax: o, edx: CA, esp }); FN[0x360e2]();
    const vb = u(o + 8), fb = u(o + 12); let d = 0, nvis = 0, nfz = 0;
    const bad = (what, p, q) => { if (!Object.is(p, q)) { d++; if (process.env.V && d < 6) console.log('    ' + what + ' port ' + p + ' original ' + q); } };
    for (let i = 0; i < P.nv; i++) {
      const r = vb + 72 * i;
      for (let k = 0; k < 3; k++) { bad('C' + i, P.C[3 * i + k], fl(r + 0xc + 4 * k)); bad('RN' + i, P.RN[3 * i + k], fl(r + 0x24 + 4 * k)); }
      bad('vis' + i, P.vis[i], i32(r + 0x30)); bad('u' + i, P.u[i], i32(r + 0x34)); bad('v' + i, P.v[i], i32(r + 0x38));
      if (P.vis[i]) { nvis++; bad('sx' + i, P.sx[i], i32(r + 0x3c)); bad('sy' + i, P.sy[i], i32(r + 0x40)); bad('zi' + i, P.zi[i], i32(r + 0x44)); }
    }
    for (let k = 0; k < 2048; k++) {
      const L = []; for (let f = u(zbA + 4 * k); f; f = u(f + 0x20)) L.push((f - fb) / 36);
      const Q = zb[k].map(e => e[1]).reverse(); nfz += Q.length;
      if (L.join() !== Q.join()) { d++; if (process.env.V) console.log('    bucket ' + k + ' port ' + Q + ' original ' + L); }
    }
    console.log((d ? 'FAIL ' : 'ok   ') + 'transformObject 0x360e2 (' + name + ', ' + nvis + '/' + P.nv + ' vertices projected, ' + nfz + ' faces bucketed): ' + d + ' values differ'); fails += d > 0;
  }
  // 0x2696d ellipsoidGrid: the room grid from two camera positions (the scene's sx = sz = 0x3991a2b4, k = 28.75)
  for (const [pos, s1, w] of [[[1, -0.5, 2], 1 / 64, 0.8], [[-20, 3, 30], 1 / 400, 0.35], [[75, 0, -10], 1 / 100, 1]]) {
    R.m8.set(base6); const cam = Float32Array.of(...pos, 0.96, 0, -0.28, 0.1, 0.99, 0, 0.28, -0.05, 0.96), LA = 0x6300100;
    const L = Float32Array.of(0.6, -0.64, 0.48, -0.8, 0, 0.6, 0, 0.6, -0.8);
    cam.forEach((v, i) => dv().setFloat32(CA + 4 * i, v, true)); L.forEach((v, i) => dv().setFloat32(LA + 4 * i, v, true));
    const s0 = new Float32Array(new Uint32Array([0x3991a2b4]).buffer)[0], G = new Int32Array(41 * 26 * 3);
    OB.ellipsoidGrid(G, cam, L, s0, f32(s1), s0, f32(28.75), f32(w));
    let esp = regs6.esp - 0x800; for (const v of [fbits(w), 0x41e60000, 0, 0x3991a2b4, fbits(s1), 0x3991a2b4]) { esp -= 4; R.wr32(esp, v); }
    esp -= 4; R.wr32(esp, 0x3ff50005); R.S.sp = 8; R.f.fill(0); setRegs({ ...regs6, eax: CA, edx: LA, esp }); FN[0x2696d]();
    let d = 0, lit = 0; for (let i = 0; i < G.length; i++) { const q = i32(0x12a544 + 4 * i); if (i % 3 === 2 && q > 0x1000) lit++;
      if (G[i] !== q) { d++; if (process.env.V && d < 6) console.log('    #' + i + ' port ' + G[i] + ' original ' + q); } }
    console.log((d ? 'FAIL ' : 'ok   ') + 'ellipsoidGrid 0x2696d (camera ' + pos + ', ' + lit + ' lit cells): ' + d + ' values differ'); fails += d > 0;
  }
  process.exitCode = fails ? 1 : 0;
}

// ---- scene 0x243a9's first callees (rle.js, gfx.js srcTableMix / nearestColour / shadeIndex / markPixel / isMarked), on the state of rc243 at a frame ----
{
  const F = 20, G = await import('../web/js/gfx.js'), RL = await import('../web/js/rle.js');
  const S3 = new RcScene(unpackInit(new Uint8Array(zlib.gunzipSync(fs.readFileSync(new URL('../re/rc/assets/rc243.bin.gz', import.meta.url))))), pak); S3.frame(F);
  const base3 = copyMem(), regs3 = getRegs(), u = a => R.rd32(a) >>> 0, bk = u(0x10d188), ar = u(0x10ce54);
  let fails = 0;
  const rep = (name, d) => { console.log((d ? 'FAIL ' : 'ok   ') + name + ' (rc243 frame ' + F + '): ' + d + ' values differ'); fails += d > 0; };
  const call = (addr, regs, stack = []) => { let esp = regs3.esp - 0x800; for (const v of stack) { esp -= 4; R.wr32(esp, v); } esp -= 4; R.wr32(esp, 0x3ff50005);
    R.S.sp = 8; R.f.fill(0); setRegs({ ...regs3, eax: regs.eax | 0, ebx: regs.ebx | 0, ecx: regs.ecx | 0, edx: regs.edx | 0, esp }); FN[addr](); return getRegs().eax | 0; };
  const diff = (m, a, n) => { let d = 0; for (let i = a; i < a + n; i++) d += m[i] !== R.m8[i]; return d; };
  // a test image with runs of 0xfd..0xff (long and short) between literal stretches, then encode / decode both ways
  const img = new Uint8Array(64000); { let s = 12345; for (let i = 0; i < 64000; i++) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; const r = s >>> 24;
    img[i] = (i % 5000) < 700 ? 0xff : (i % 3000) < 40 ? 0xfd + (i >> 12) % 3 : r < 8 ? 0xfe : r % 0xfd; } }
  const SRC = ar, ENC = ar + 0x20000, DST = ar + 0x50000;
  R.m8.set(base3); R.m8.set(img, SRC); let m = copyMem();
  call(0x2eb61, { eax: ENC, edx: SRC }); const end = RL.rleEncode(m, ENC, m, SRC);
  rep('rleEncode 0x2eb61 (' + (end - ENC) + ' bytes)', diff(m, ENC, 0x20000));
  const enc = R.m8.slice(ENC, end); R.m8.set(base3); R.m8.set(enc, ENC); m = copyMem();
  call(0x2ebdd, { eax: DST, edx: ENC }); RL.rleDecode(m, DST, m, ENC);
  let lost = 0; for (let i = 0; i < 64000; i++) lost += img[i] < 0xfd && m[DST + i] !== img[i];
  rep('rleDecode 0x2ebdd (' + lost + ' literal bytes not restored)', diff(m, DST, 64000) + lost);
  R.m8.set(base3); m = copyMem();
  call(0x2c439, { eax: bk, edx: ar + 0x10000, ebx: ar + 0x60000 }); G.srcTableMix(m, bk, m, ar + 0x10000, m.subarray((ar + 0x60000) & 0xffff0000));   // the table is the 64 KiB page of ebx (bl/bh are the index)
  rep('srcTableMix 0x2c439', diff(m, bk, 64000));
  let d = 0, n = 0;
  for (const [r, g, b] of [[0, 0, 0], [2047, 2047, 2047], [-40, 900, 3000], [1000, 300, 64], [513, 1500, 777], [31, 32, 33], [9999, -1, 1200]]) {
    R.m8.set(base3); const q = call(0x1d291, { eax: r, edx: g, ebx: b }) & 0xff; d += q !== G.nearestColour(base3.subarray(0x10ce88), r, g, b); n++; }
  rep('nearestColour 0x1d291 (' + n + ' colours)', d);
  d = 0; n = 0; const fb = v => new Uint32Array(Float32Array.of(v).buffer)[0];
  for (const x of [-0.2, 0, 0.13, 0.5, 1, 2.2, -1]) for (const y of [0, 10, 33.3, 100, -50]) {
    R.m8.set(base3); const q = call(0x21557, {}, [fb(y), fb(x)]); d += q !== G.shadeIndex(f32(x), f32(y)); n++; }
  rep('shadeIndex 0x21557 (' + n + ' pairs)', d);
  d = 0; n = 0;
  for (const [x, y] of [[0, 0], [319, 199], [320, 5], [-1, 5], [5, 200], [160, 100]]) {
    R.m8.set(base3); m = copyMem(); call(0x24331, { eax: x, edx: y }); G.markPixel(m, bk, x, y); d += diff(m, bk, 64000);
    const q = call(0x24362, { eax: x, edx: y }) & 0xff; d += q !== +G.isMarked(m, bk, x, y); n++; }
  rep('markPixel/isMarked 0x24331/0x24362 (' + n + ' points)', d);
  process.exitCode = process.exitCode || (fails ? 1 : 0);
}

// ---- the canyon (canyon.js): field 0x216c8 + mesh 0x2242d (run at start-up), against the mesh in the rc243 state at the scene entry ----
{
  const C = await import('../web/js/canyon.js'), { Engine } = await import('../web/js/engine.js');
  new RcScene(unpackInit(new Uint8Array(zlib.gunzipSync(fs.readFileSync(new URL('../re/rc/assets/rc243.bin.gz', import.meta.url))))), pak);
  const E = new Engine(JSON.parse(fs.readFileSync(new URL('../web/assets/xm_times.json', import.meta.url))), pak, {});
  const M = C.canyonMesh(E, C.canyonField());
  const dv = new DataView(R.m8.buffer), u = a => dv.getUint32(a, true), fl = a => dv.getFloat32(a, true);
  const nv = u(0x11c0b8), nf = u(0x11c0bc), VB = u(0x11b0ac), FB = u(0x11b0b0); let d = (nv !== M.nv) + (nf !== M.nf);
  for (let v = 0; v < Math.min(nv, M.nv); v++) { const r = VB + 64 * v;
    for (let k = 0; k < 3; k++) d += !Object.is(M.pos[3 * v + k], fl(r + 0xc + 4 * k)) + !Object.is(M.nrm[3 * v + k], fl(r + 0x24 + 4 * k));
    d += (M.uv[2 * v] !== fl(r)) + (M.uv[2 * v + 1] !== fl(r + 4)); }
  for (let f = 0; f < Math.min(nf, M.nf); f++) for (let k = 0; k < 3; k++) d += M.faces[3 * f + k] !== (u(FB + 24 * f + 4 * k) - VB) / 64;
  console.log((d ? 'FAIL ' : 'ok   ') + 'canyonField 0x216c8 + canyonMesh 0x2242d (' + M.nv + ' vertices, ' + M.nf + ' faces; positions, normals, u/v, faces): ' + d + ' values differ');
  if (d) process.exitCode = 1;
}

// ---- scene 0x31f0a's wireframe molecule 0x1e963 (molecule.js wireMol), on the state of rc31f at a frame ----
{
  const F = 30, MO = await import('../web/js/molecule.js');
  RcScene.ext['zebou.lzw'] = new Uint8Array(fs.readFileSync(new URL('../web/assets/ZEBOU.LZW', import.meta.url)));
  const S9 = new RcScene(unpackInit(new Uint8Array(zlib.gunzipSync(fs.readFileSync(new URL('../re/rc/assets/rc31f.bin.gz', import.meta.url))))), pak); S9.frame(F);
  const regs9 = getRegs(), dv = new DataView(R.m8.buffer), u = a => dv.getUint32(a, true), bk = u(0x10d188);
  // the dna object: found by its header (atom and bond counts of dna.mol)
  const o = MO.loadMol(pak.get('dna.mol')); let OA = 0;
  for (let a = 0x4000000; a < 0x6400000 && !OA; a += 4) if (dv.getInt32(a, true) === o.n && dv.getInt32(a + 4, true) === o.nb && u(a + 0x24) > 0x4000000) OA = a;
  o.ai.set(new Int32Array(R.m8.slice(u(OA + 0x24), u(OA + 0x24) + 44 * o.n).buffer));
  const m = copyMem();
  let esp = regs9.esp - 0x800; esp -= 4; R.wr32(esp, 0x3ff50005); R.S.sp = 8; R.f.fill(0); setRegs({ ...regs9, eax: OA, esp }); FN[0x1e963]();
  MO.wireMol(m, bk, o, m.subarray(u(0x10ce80)), SAT127);
  let d = 0; for (let i = bk; i < bk + 64000; i++) d += m[i] !== R.m8[i];
  let lit = 0; for (let j = 0; j < o.nb - 1; j++) lit += o.ai[11 * o.bonds[2 * j] + 7] > 0x40866666 && o.ai[11 * o.bonds[2 * j + 2] + 7] > 0x40866666;
  console.log((d ? 'FAIL ' : 'ok   ') + 'wireMol 0x1e963 (rc31f frame ' + F + ', ' + lit + ' of ' + o.nb + ' bonds drawn): ' + d + ' bytes differ');
  if (d) process.exitCode = 1;
}
