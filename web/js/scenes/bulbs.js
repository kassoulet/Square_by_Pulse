// Scene 0x366f2: "bulbs".  Six pairs of flat-file objects (pair 0: 3bulbe + 3spike, the others 1bulbe + 1spike, textured from palflow.raw
// buffers 1 and 2 with environment coordinates from their normals) stand on a ring in an ellipsoid room (palflow's buffer 3 mapped
// through a ray grid, lit by three wandering lights), seen from a Catmull-Rom camera path (bjork.fpl); the objects rise and sink with
// the path.  The bulbs get AA wireframe edges, every visible face a glow sprite in a plane that is blended on; a planet wireframe hangs
// over everything, and in the middle of patterns 3..7 the pictures cr1..cr5.raw are stamped in with a jitter.
import { f32, trunc, rnd, noise } from '../engine.js';
import { loadObject, newBuckets, transformObject, ellipsoidGrid } from '../object3d.js';
import { gridMapShade, scaledSprite, tableBlend, fadSubMix } from '../gfx.js';
import { triSetup, flatFill, texGouraud, clipLine } from '../raster.js';
import { planetMesh, drawPlanetWire } from '../planet.js';
import { SAT127 } from '../engine.js';
import { loadPath, pathCamera } from '../path.js';
import { exp, ln } from '../x87math.js';

const PI = 3.14159265493;   // 0x102397
const NPAIRS = 6;           // [esp+0x5e4]

// Products with the literal zeros the compiler kept (x87 order; they only matter for the sign of zero)
const z = x => f32(0 * x);

// 0x36b5d..0x37821: per pair i, a fresh copy of the two objects with position, orientation and size; the second object of a pair
// shares the first one's position and matrix.  Order of the rand() draws: [i > 0: rnd(5) twice], rnd(55) twice, rnd(6), rnd(0.2),
// rnd(0.2), [i > 0: rnd(0.7)].
export function makePairs(E, files) {
  const pairs = [];
  for (let i = 0; i < NPAIRS; i++) {
    const a = loadObject(files[i ? 2 : 0]), b = loadObject(files[i ? 3 : 1]);
    if (i === 0) a.pos.set([0, 30, 0]);
    else {
      const ang = (i * PI * 2) / (NPAIRS - 1), c = Math.cos(ang), s = Math.sin(ang);
      const pz = f32((rnd(E, 5) + f32(19)) * c), px = f32((rnd(E, 5) + f32(19)) * s);
      a.pos.set([px, 30, pz]);
    }
    const v = [f32(rnd(E, 55)), f32(rnd(E, 55))];   // [esp+0x52c]: (v1, 0, v0), not kept by the scene (to check)
    // turn about y by rnd(6)
    const t = rnd(E, 6), ct = f32(Math.cos(t)), st = f32(Math.sin(t));
    let M = Float32Array.of(ct, 0, f32(-st), 0, 1, 0, st, 0, ct);
    // about z by a float-rounded rnd(0.2)
    { const u = f32(rnd(E, 0.2)), c = f32(Math.cos(u)), s = f32(Math.sin(u)), N = new Float32Array(9);
      for (let r = 0; r < 3; r++) {
        const m0 = M[3 * r], m1 = M[3 * r + 1], m2 = M[3 * r + 2], zz = z(m2);
        N[3 * r] = f32(m1 * f32(-s) + m0 * c + zz); N[3 * r + 1] = f32(m0 * s + m1 * c + zz); N[3 * r + 2] = f32(0 * m0 + 0 * m1 + m2);
      }
      M = N; }
    // about x by rnd(0.2) (unrounded)
    { const u = rnd(E, 0.2), c = f32(Math.cos(u)), s = f32(Math.sin(u)), N = new Float32Array(9);
      for (let r = 0; r < 3; r++) {
        const m0 = M[3 * r], m1 = M[3 * r + 1], m2 = M[3 * r + 2], y = z(m0);
        N[3 * r] = f32(0 * m1 + m0 + 0 * m2); N[3 * r + 1] = f32(m1 * c + y + m2 * f32(-s)); N[3 * r + 2] = f32(m1 * s + y + m2 * c);
      }
      M = N; }
    if (i > 0) { const k = f32(Math.abs(rnd(E, 0.7)) + 0.7); M = M.map(x => f32(x * k)); }
    a.M.set(M); b.pos.set(a.pos); b.M.set(M);
    a.tex = 1; b.tex = 2;   // face +0x1c: buffer 1 / buffer 2
    pairs.push([a, b]);
  }
  return pairs;
}

const SEG = 0x10000;
const fist = v => (v > -2147483649 && v < 2147483648) ? Math.trunc(v) : -0x80000000;
const bits = new Int32Array(1), fbits = new Float32Array(bits.buffer);
const asInt = x => { fbits[0] = x; return bits[0]; };
const S0 = (() => { bits[0] = 0x3991a2b4; return fbits[0]; })();   // the room's x and z coefficients (about 1 / 60^2)

export class Bulbs {
  static entry = 0x366f2;
  constructor(E) {
    // five 320x200 pictures (cr1..cr5.raw, shifted right by 1; not used before the scene's later phases: unchecked)
    this.cr = [1, 2, 3, 4, 5].map(k => { const b = new Uint8Array(0xfa00); E.loadRaw('cr' + k + '.raw', b, 320, 200, 0, 0, 1); return b; });
    // palflow.raw: the palette, then three 256x256 textures into buffers 1..3
    { const f = E.file('palflow.raw'); E.palA.set(f.subarray(0, 0x300)); for (let k = 1; k <= 3; k++) E.tex(k).set(f.subarray(0x300 + (k - 1) * SEG, 0x300 + k * SEG)); }
    this.files = ['3bulbe.dat', '3spike.dat', '1bulbe.dat', '1spike.dat'].map(n => E.file(n));
    this.zb = newBuckets();
    // a 64x64 radial ramp ([esp+0x5ec]): (512 - 8 sqrt(d^2 + 1)) / 2 at every second texel of a 128x128 disc, the root as exp(ln(.) / 2)
    this.ramp = new Uint8Array(0x1000);
    for (let x = 0; x < 128; x += 2) for (let y = 0; y < 128; y += 2) {
      const d2 = (x - 64) * (x - 64) + (y - 64) * (y - 64);
      let v = trunc(512 - exp(ln(d2 + 1) * 0.5) * 8); if (v < 0) v = 0; if (d2 > 0x1000) v = 0; if (v > 255) v = 255;
      this.ramp[(x >> 1) + y * 32] = v >> 1;
    }
    // a fade from white at 0.01 per tick: the fade state written directly (cur 1, target 0, step 0.01), then 0x26298(0)
    E.fade.cur = 1; E.fade.target = 0; E.fade.step = f32(0.01);
    E.fadeFromWhite(0);
    E.loadFad('bjork.fad');
    E.tex(6).set(E.file('bjork.gst').subarray(0, SEG));
    this.fadCol = new Uint8Array(256); for (let i = 0; i < 256; i++) this.fadCol[i] = E.tex(7)[0x3000 + ((i >> 2) << 8)];   // 0x131dc0
    this.pairs = makePairs(E, this.files);
    // plasma.raw into buffer 0 as 32 + clamp((b - 100) / 2, -16, 16)
    { const f = E.file('plasma.raw'), t = E.tex(0); for (let i = 0; i < SEG; i++) { let v = trunc((f[i] - 100) / 2); if (v < -16) v = -16; if (v > 16) v = 16; t[i] = v + 32; } }
    this.path = loadPath(E, 'bjork.fpl');
    this.cam = Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1);   // [esp+0x280]
    this.grid = new Int32Array(3 * 41 * 26);                          // 0x12a544
    this.L = new Float32Array(9);                                     // [esp+0x3dc]: the three light directions
    this.z = f32(60);    // [esp+0x628]: the objects' height, also the room's y radius
    this.t = 0;          // [esp+0x630]: the clock
    this.g = 0;          // 0x131dbc: the room light (0..1)
    this.M = planetMesh();
    this.exit = false;
  }
  step(E) {
    if (this.exit) { E.fadeFromInverse(10000); return false; }
    const back = E.back, FB = 0xa00;
    const dt = E.poll();
    const tu = dt * 0.0052 + this.t; this.t = f32(tu);
    let A = f32(Math.sin(tu * f32(13)) * 0.3 + 0.7 - this.g);    // [esp+0x5f0]
    let B = f32(Math.sin(this.t * f32(16) + f32(43)) * 1.2);    // [esp+0x62c]
    const row = E.pos;
    if (row > 0x1e0) {
      this.g = f32(this.g - dt * 0.0065); if (0 > this.g) this.g = 0;
      A = f32(A * this.g); B = f32(B * this.g + (1 - this.g));
    } else if (row > 0xc0 && asInt(this.g) < 0x3f800000) this.g = f32(dt * 0.00261 + this.g);
    this.A = A; this.B = B;
    let pt = f32(this.t * 1.195); const pn = f32(this.path.n); if (pt > pn) pt = pn;
    pathCamera(this.path, pt, this.cam);
    // (here the original formats p and z with sprintf and hands the text to 0x1c204, an empty routine: a debug print)
    let z = f32((pt - 10.5) * 30 + 30); if (z > 60) z = f32(60); if (!(z >= 30)) z = f32(30);
    this.z = z;
    if (!E.quiet) this.draw(E, A, B, z);
    E.present(back, FB, 200);
    if (E.pos >= 0x1ff) this.exit = true;
    return true;
  }
  // the frame: no state of the scene changes from here on
  draw(E, A, B, z) {
    const back = E.back, FB = 0xa00, P2 = FB + 0xfa00, F = E.tex(7);
    for (const b of this.zb) b.length = 0;
    for (const [a, b] of this.pairs) { a.pos[1] = z; b.pos[1] = z; transformObject(a, this.cam, this.g, this.zb); transformObject(b, this.cam, this.g, this.zb); }
    back.fill(0, FB + 0xfa00, FB + 0x1f400);
    if (0 < A) E.tex(4).fill(0, 0, 0xfa00);
    // the three lights: rows of Y(noise(0x17, 3t) * 7) then X(noise(0x48, 3t) * 7)
    const q = f32(this.t * f32(3));
    const a1 = noise(E, 0x17, q) * f32(7), c1 = f32(Math.cos(a1)), s1 = f32(Math.sin(a1));
    const a2 = noise(E, 0x48, q) * f32(7), c2 = f32(Math.cos(a2)), s2 = f32(Math.sin(a2));
    const Ra = [c1, 0, f32(-s1), 0, 1, 0, s1, 0, c1], ms2 = f32(-s2), L = this.L;
    const zz = k => f32(0 * Ra[k]);
    for (let c = 0; c < 3; c++) {
      L[c] = f32(0 * Ra[3 + c] + Ra[c] + 0 * Ra[6 + c]);
      L[3 + c] = f32(c2 * Ra[3 + c] + zz(c) + s2 * Ra[6 + c]);
      L[6 + c] = f32(ms2 * Ra[3 + c] + zz(c) + c2 * Ra[6 + c]);
    }
    ellipsoidGrid(this.grid, this.cam, L, S0, f32(1 / (z * z)), S0, f32(28.75), this.g);
    if (0 < this.g) gridMapShade(E.tex(3), back, FB, this.grid, E.tex(7));
    else back.fill(0, FB, FB + 0xfa00);
    // the faces, far to near: textured and shaded by the corners' sizes; the bulbs' edges as lines in the line plane (brighter when near);
    // with the glow on (A > 0, before row 0x1e0) a ramp sprite per face at its first corner into buffer 4
    const p = new Int32Array(6), attr = new Int32Array(9), glow = 0 < A && E.pos < 0x1e0;
    for (const list of this.zb) for (let n = list.length - 1; n >= 0; n--) {
      const [o, f] = list[n], a = o.fv[3 * f], b = o.fv[3 * f + 1], c = o.fv[3 * f + 2];
      p[0] = o.sx[c]; p[1] = o.sy[c]; p[2] = o.sx[b]; p[3] = o.sy[b]; p[4] = o.sx[a]; p[5] = o.sy[a];
      if (triSetup(p) <= 0 || !flatFill(back, P2, 0)) continue;   // 0x2b487(back + 0xfa00, colour 0): the face is filled black in the line plane first, hiding the edges behind it; none on screen: skipped
      let I = fist((32 - (o.C[3 * a + 2] + f32(-2)) * 0.2)); I = fist(Math.abs(B) * this.g * I); if (I > 0x20) I = 0x20;
      if (I > 0 && o.tex === 1) {
        clipLine(back, P2, p[0], p[1], p[2], p[3], E.lut, I, SAT127);
        clipLine(back, P2, p[4], p[5], p[2], p[3], E.lut, I, SAT127);
        clipLine(back, P2, p[4], p[5], p[0], p[1], E.lut, I, SAT127);
      }
      attr[0] = o.vis[c]; attr[1] = o.vis[b]; attr[2] = o.vis[a]; attr[3] = o.u[c]; attr[4] = o.u[b]; attr[5] = o.u[a];
      attr[6] = o.v[c]; attr[7] = o.v[b]; attr[8] = o.v[a];
      texGouraud(back, FB, attr, p, E.tex(o.tex), F);
      if (glow) {
        const x = o.C[3 * a], y = o.C[3 * a + 1], cz = o.C[3 * a + 2];
        if (asInt(cz) > 0x40400000) {
          const q = f32(230 / cz), sx = fist(x * q + f32(160)), sy = fist(y * q + f32(100)), r = fist(q);
          let br = fist(q * f32(4) * A); if (br > 0x100) br = 0x100;
          scaledSprite(E.mem, 4 * SEG, sx - r, sy - r, sx + r, sy + r, this.ramp, 0, 0x40, 0x40, br, SAT127);
        }
      }
    }
    for (const list of this.zb) list.length = 0;
    // the planet wireframe (camera at 1/15 of the scene's, squashed by z / 60), brightness 20 |B|, into the line plane
    const camW = Float32Array.from(this.cam); for (let k = 0; k < 3; k++) camW[k] = f32(this.cam[k] * f32(1 / 15));
    const IW = fist(Math.abs(B) * 20) & 255;
    drawPlanetWire(back, P2, this.M, camW, f32(z / f32(60)), IW, E.lut);
    if (!(0 <= B)) fadSubMix(back, FB, back, P2, F); else tableBlend(back, FB, back, P2, F, 0x1f, 48);
    if (0 < A) tableBlend(back, FB, E.mem, 4 * SEG, F, 0x1f, 48);
    // the pictures, in the middle of each pattern from 3 to 7 (rows 9..31), jittered by two noise curves
    const pos = E.pos, r = pos & 0x3f;
    if (r > 8 && r < 0x20 && pos > 0xc0 && pos < 0x200) {
      const k = (pos >> 6) - 3, m = f32(r * 11);
      let ox = fist(noise(E, 0xb, m) * f32(3) + f32(-1)), oy = fist(noise(E, 0x17, m) * f32(3) + f32(3));
      if (k >= 0 && k < 5) fadSubMix(back, FB + ox + oy * 320, this.cr[k], 0, F);
      ox = fist(noise(E, 0xb, m) * f32(3)); oy = fist(noise(E, 0x17, m) * f32(3));
      if (k >= 0 && k < 5) tableBlend(back, FB + ox + oy * 320, this.cr[k], 0, F, 0x1f, 48);
    }
  }
}
