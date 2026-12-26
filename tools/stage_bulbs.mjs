import fs from 'fs'; import zlib from 'zlib';
// Scene 0x366f2 (web/js/scenes/bulbs.js, partial port): compare the port's state with the oracle's after flip N: the room grid, the
// objects' transformed vertices, rand seed, buffers, palette.  Usage: node tools/stage_bulbs.mjs N G  (G = oracle_gold.mjs output of rc366)
const P = new URL('../', import.meta.url).pathname;
const R = await import(P+'re/rc/x86rt.mjs');
const { RcScene, unpackInit } = await import(P+'re/rc/rcscene.mjs'); const { pakOpen } = await import(P+'web/js/pak.js');
const { Engine } = await import(P+'web/js/engine.js'); const { loadEntry } = await import(P+'tools/entry.mjs');
const { Bulbs } = await import(P+'web/js/scenes/bulbs.js');
const n = +process.argv[2];
const pak = pakOpen(new Uint8Array(fs.readFileSync(P+'web/assets/SQUARE.PAK')));
const S = new RcScene(unpackInit(new Uint8Array(zlib.gunzipSync(fs.readFileSync(P+'re/rc/assets/rc366.bin.gz')))), pak); S.frame(n);
const G = process.argv[3];
const xm = JSON.parse(fs.readFileSync(P+'web/assets/xm_times.json'));
const E = new Engine(xm, pak, {}, 2); loadEntry(E, G + '/entry');
{ const T = JSON.parse(fs.readFileSync(G + '/postrace.json')), Pr = Object.getPrototypeOf(E), sp0 = Pr.songPos;
  Pr.songPos = function (t) { let p = null; for (const [tk, ps] of T) { if (tk > t) break; p = ps; } return p ?? sp0.call(this, t); }; }
const Sc = new Bulbs(E); for (let k = 0; k <= n; k++) Sc.step(E);
const dv = new DataView(R.m8.buffer), u = a => dv.getUint32(a, true) >>> 0, i32 = a => dv.getInt32(a, true), fl = a => dv.getFloat32(a, true);
let d = 0; for (let i = 0; i < Sc.grid.length; i++) if (Sc.grid[i] !== i32(0x12a544 + 4 * i)) { if (!d) console.log('grid first', i, Sc.grid[i], i32(0x12a544 + 4 * i)); d++; }
console.log('grid differing', d, 'g port', Sc.g, 'orig', fl(0x131dbc));
const cps = []; for (let a = 0x6070000; a < 0x6400000; a += 4) { const nv = i32(a), nf = i32(a + 4); if (((nv === 467 && nf === 844) || (nv === 480 && nf === 480) || (nv === 151 && nf === 274) || (nv === 320 && nf === 320)) && u(a + 8) > 0x100000 && u(a + 8) < 0x6400000) cps.push(a); }
let dv2 = 0, nvis = 0;
Sc.pairs.flat().forEach((o, k) => { const vb = u(cps[k] + 8);
  if (!Object.is(o.pos[1], fl(cps[k] + 0x14))) { dv2++; console.log('pos.y', k, o.pos[1], fl(cps[k] + 0x14)); }
  for (let i = 0; i < o.nv; i++) { const r = vb + 72 * i;
    for (let c = 0; c < 3; c++) if (!Object.is(o.C[3 * i + c], fl(r + 0xc + 4 * c))) { if (dv2 < 3) console.log('C', k, i, c, o.C[3 * i + c], fl(r + 0xc + 4 * c)); dv2++; }
    if (o.vis[i] !== i32(r + 0x30)) dv2++; if (o.vis[i]) { nvis++; if (o.sx[i] !== i32(r + 0x3c) || o.sy[i] !== i32(r + 0x40) || o.zi[i] !== i32(r + 0x44)) dv2++; } } });
console.log('object vertex values differing', dv2, 'visible', nvis);
console.log('seed', E.seed, u(0x1087a0), 'tick', E.tick, u(0x10ce4c), 'pos', E.pos);
const ar = u(0x10ce54); for (const k of [0, 1, 2, 3, 6, 7]) { let q = 0; for (let i = 0; i < SEG(); i++) if (E.mem[k * 0x10000 + i] !== R.m8[ar + k * 0x10000 + i]) q++; console.log('buf' + k, q); }
function SEG() { return 0x10000; }
let pd = 0; for (let i = 0; i < 768; i++) if (E.palA[i] !== R.m8[0x10ce88 + i]) pd++; console.log('palA differing', pd);
{ const back = u(0x10d188);
  const cmp = (name, A, ao, ga, len) => { let d = 0, f = -1; for (let i = 0; i < len; i++) if (A[ao + i] !== R.m8[ga + i]) { d++; if (f < 0) f = i; } console.log(name.padEnd(10), d, f >= 0 ? 'first (' + (f % 320) + ',' + Math.floor(f / 320) + ') port ' + A[ao + f] + ' orig ' + R.m8[ga + f] : ''); };
  cmp('back', E.back, 0xa00, back, 64000); cmp('lines', E.back, 0xa00 + 0xfa00, back + 0xfa00, 64000); cmp('buf4', E.mem, 0x40000, ar + 0x40000, 0xfa00); }
if (process.env.LD) { const back = u(0x10d188), L = []; for (let i = 0; i < 64000; i++) if (E.back[0xa00 + 0xfa00 + i] !== R.m8[back + 0xfa00 + i]) L.push((i % 320) + "," + Math.floor(i / 320) + ":" + E.back[0xa00 + 0xfa00 + i] + "/" + R.m8[back + 0xfa00 + i]); console.log("line diffs", L.slice(0, 60).join(" ")); }
if (process.env.V) { const L = []; for (let i = 0; i < 0x10000; i++) if (E.mem[0x40000 + i] !== R.m8[ar + 0x40000 + i]) L.push((i % 320) + ',' + Math.floor(i / 320) + ':' + E.mem[0x40000 + i] + '/' + R.m8[ar + 0x40000 + i]); console.log('buf4 diffs', L.length, L.slice(0, 20).join(' ')); }
{ const lp = u(0x10ce80); let q = 0, f = -1; for (let i = 0; i < 0x10000; i++) if (E.lut[i] !== R.m8[lp + i]) { q++; if (f < 0) f = i; } console.log('lut differing', q, f >= 0 ? 'first ' + f.toString(16) + ' port ' + E.lut[f] + ' orig ' + R.m8[lp + f] : '', 'lut at', lp.toString(16), 'buffers at', ar.toString(16)); }
if (process.env.STK) { const c0 = Sc.cam; let base = -1;
  for (let a = 0x6000000; a < 0x6400000 && base < 0; a += 4) { let ok = true; for (let k = 0; k < 12 && ok; k++) ok = Object.is(fl(a + 4 * k), c0[k]); if (ok) base = a - 0x280; }
  if (base < 0) for (let a = 0x100000; a < 0x6000000 && base < 0; a += 4) { let ok = true; for (let k = 0; k < 12 && ok; k++) ok = Object.is(fl(a + 4 * k), c0[k]); if (ok) base = a - 0x280; }
  console.log('scene esp', base.toString(16), 't', fl(base + 0x630), Sc.t, 'B', fl(base + 0x62c), Sc.B, 'A', fl(base + 0x5f0), Sc.A, 'z', fl(base + 0x628), Sc.z); }
if (process.env.ROWS) { const back = u(0x10d188); const rows = new Int32Array(200), more = new Int32Array(200); for (let i = 0; i < 64000; i++) { const a = E.back[0xa00 + 0xfa00 + i], b = R.m8[back + 0xfa00 + i]; if (a !== b) { rows[Math.floor(i / 320)]++; if (a > b) more[Math.floor(i / 320)]++; } }
  console.log('rows', [...rows].map((v, i) => v ? i + ':' + v + '/' + more[i] : '').filter(Boolean).join(' ')); console.log('back ptr', back.toString(16), 'buf4', (u(0x10ce54) + 0x40000).toString(16)); }
