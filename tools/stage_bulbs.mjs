import fs from 'fs'; import zlib from 'zlib';
// Scene 0x366f2 (web/js/scenes/bulbs.js, partial port): compare the port's state with the oracle's after flip N: the room grid, the
// objects' transformed vertices, rand seed, buffers, palette.  Usage: node tools/stage_bulbs.mjs N G  (G = oracle_gold.mjs output of rc366)
const P = new URL('../', import.meta.url).pathname;
const R = await import(P+'web/js/x86rt.mjs');
const { RcScene, unpackInit } = await import(P+'web/js/rcscene.mjs'); const { pakOpen } = await import(P+'web/js/pak.js');
const { Engine } = await import(P+'web/js/engine.js'); const { loadEntry } = await import(P+'tools/entry.mjs');
const { Bulbs } = await import(P+'web/js/scenes/bulbs.js');
const n = +process.argv[2];
const pak = pakOpen(new Uint8Array(fs.readFileSync(P+'web/assets/SQUARE.PAK')));
const S = new RcScene(unpackInit(new Uint8Array(zlib.gunzipSync(fs.readFileSync(P+'web/assets/rc366.bin.gz')))), pak); S.frame(n);
const G = process.argv[3];
const xm = JSON.parse(fs.readFileSync(P+'web/assets/xm_times.json'));
const E = new Engine(xm, pak, {}); loadEntry(E, G + '/entry');
{ const T = JSON.parse(fs.readFileSync(G + '/postrace.json')), Pr = Object.getPrototypeOf(E), sp0 = Pr.songPos;
  Pr.songPos = function (t) { let p = null; for (const [tk, ps] of T) { if (tk > t) break; p = ps; } return p ?? sp0.call(this, t); }; }
const Sc = new Bulbs(E); for (let k = 0; k <= n; k++) { Sc.step(E); if (k < n) E.present(E.back, 0xa00, 200); }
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
