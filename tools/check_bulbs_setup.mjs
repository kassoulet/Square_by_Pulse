import fs from 'fs'; import zlib from 'zlib';
// Scene 0x366f2 set-up check: the six object pairs of web/js/scenes/bulbs.js makePairs (position + matrix) against the oracle's
// objects found in memory after its first frame.  Usage: node tools/check_bulbs_setup.mjs
const P = new URL('../', import.meta.url).pathname;
const R = await import(P+'re/rc/x86rt.mjs');
const { RcScene, unpackInit } = await import(P+'re/rc/rcscene.mjs'); const { pakOpen } = await import(P+'web/js/pak.js');
const B = await import(P+'web/js/scenes/bulbs.js');
const pak = pakOpen(new Uint8Array(fs.readFileSync(P+'web/assets/SQUARE.PAK')));
const S = new RcScene(unpackInit(new Uint8Array(zlib.gunzipSync(fs.readFileSync(P+'re/rc/assets/rc366.bin.gz')))), pak);
const dv = new DataView(R.m8.buffer);
const E = { seed: dv.getUint32(0x1087a0, true), rand() { this.seed = (Math.imul(this.seed, 0x41c64e6d) + 0x3039) >>> 0; return (this.seed >>> 16) & 0x7fff; } };

const pairs = B.makePairs(E, ['3bulbe.dat', '3spike.dat', '1bulbe.dat', '1spike.dat'].map(n => pak.get(n)));
S.frame(0);
const found = [];
for (let a = 0x100000; a < 0x6400000; a += 4) {
  const nv = dv.getInt32(a, true), nf = dv.getInt32(a + 4, true);
  if ((nv === 467 && nf === 844) || (nv === 480 && nf === 480) || (nv === 151 && nf === 274) || (nv === 320 && nf === 320)) {
    const p8 = dv.getUint32(a + 8, true); if (p8 < 0x100000 || p8 > 0x6400000) continue;
    found.push([a, nv, Array.from({ length: 12 }, (_, k) => dv.getFloat32(a + 0x10 + 4 * k, true))]);
  }
}
if (process.env.V) for (const f of found) console.log(f[0].toString(16), f[1], f[2].map(x => x.toPrecision(7)).join(' '));
if (process.env.V) console.log('port:'); let d = 0;
const cps = found.filter(f => f[2].some(x => x !== 0));
pairs.forEach(([a, b], i) => { const p = [...a.pos, ...a.M]; if (process.env.V) console.log(i, p.map(x => x.toPrecision(7)).join(' '));
  for (const o of [2 * i, 2 * i + 1]) if (cps[o]) p.forEach((x, k) => { if (!Object.is(x, cps[o][2][k])) d++; }); });
console.log((d || cps.length !== 12 ? 'FAIL ' : 'ok   ') + 'bulbs set-up: ' + cps.length + ' object copies, ' + d + ' position/matrix values differ'); process.exitCode = d || cps.length !== 12 ? 1 : 0;
