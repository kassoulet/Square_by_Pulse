// Scene 0x243a9 (from 132.8 s): "canyon".  A flight through a cave (the marching-cubes mesh of canyon.js, made at start-up) along a
// Catmull-Rom camera path (canyon.fpl).  Which faces exist changes as the flight goes on: canyon.fbp is a stream of toggles read every
// 0.25 path units.  Faces are depth-sorted into 2048 buckets, textured (ice.raw) and shaded by the angle to a wandering sun (a flare
// sprite, sunflare.raw, when the sun is not hidden), with antialiased edges.  The palette brightness pulses with the music (beat.dat
// after row 0x7c0); late in the scene ball-and-stick molecules (two noise wheels, ecstasy, caffeine) are drawn inverted over the cave
// and the pictures z1..z3 / s, rep, repsh (run-length coded, 0xfd..0xff transparent) are laid over it.
import { f32, trunc, noise, FB, SAT127 } from '../engine.js';
import { canyonField, canyonMesh } from '../canyon.js';
import { loadPath, pathCamera } from '../path.js';
import { triSetup, texGouraud, clipLine } from '../raster.js';
import { srcTableMix, nearestColour, shadeIndex, markPixel, isMarked, scaledSprite } from '../gfx.js';
import { rleEncode, rleDecode } from '../rle.js';
import { loadMol, newRing, ringShape, transformMol, drawMol } from '../molecule.js';
import { pow } from '../x87math.js';

const fromBits = b => new Float32Array(new Uint32Array([b]).buffer)[0];
const bits = new Int32Array(1), bitsF = new Float32Array(bits.buffer);
const asInt = x => { bitsF[0] = x; return bits[0]; };          // a float compared as an int, as the original does
const fist = v => (v > -2147483649 && v < 2147483648) ? Math.trunc(v) : -0x80000000;
// normalize in place, length over y, x, z (the original's order); a zero vector becomes (1, 0, 0)
function unit(V) {
  const l = f32(Math.sqrt(V[1] * V[1] + V[0] * V[0] + V[2] * V[2]));
  if (l === 0) { V[0] = 1; V[1] = 0; V[2] = 0; return; }
  const r = f32(1 / l); V[0] = f32(V[0] * r); V[1] = f32(V[1] * r); V[2] = f32(V[2] * r);
}
const enc = src => { const b = new Uint8Array(0x20000), n = rleEncode(b, 0, src, 0); return b.slice(0, n); };

export class Canyon {
  static entry = 0x243a9;
  // the frame is not cleared: where the cave has a gap, the pixels of earlier frames stay
  static warm = 64;
  static warmNext = 0;                       // the scenes after it use nothing of its pictures
  cold(E) { E.back.fill(0, FB, FB + 0x12c00); }
  constructor(E) {
    Object.assign(E.fade, { cur: 1, step: fromBits(0x358637bd), target: 0, force: 1 });
    E.poll();
    this.path = loadPath(E, 'canyon.fpl');
    this.t = 0;                                // [ebp+0x2a]: the path position
    this.fbpT = 0;                             // [ebp-0x2]: the next path position at which the face stream advances
    // the mesh (built at start-up in the original); per face a visible flag, per vertex the number of visible faces using it
    this.M = canyonMesh(E, canyonField());
    const { nv, nf } = this.M;
    this.fvis = new Uint8Array(nf); this.vref = new Int32Array(nv);
    this.cam3 = new Float32Array(3 * nv);     // camera coordinates (+0x18), screen x, y (+0x30)
    this.sx = new Int32Array(nv); this.sy = new Int32Array(nv);
    this.fbp = 0;                              // read position in canyon.fbp
    this.fbpStream = E.file('canyon.fbp');     // unpacked once: doing it at every advance took 11 ms, a dropped picture each time
    // the pictures: z1..z3 (256 colours, then their palettes are overwritten) and s, rep, repsh, every byte | 0x80, run-length coded
    const pic = (name, ncol) => { const d = E.tex(2); E.loadRaw(name, d, 320, 200, ncol, 0, 0); for (let i = 0; i < 0xfa00; i++) d[i] |= 0x80; return enc(d); };
    this.rleZ = ['z1.raw', 'z2.raw', 'z3.raw'].map(n => pic(n, 256));
    const s = pic('s.raw', 0), rep = pic('rep.raw', 0), repsh = pic('repsh.raw', 0);
    E.palA[0] = E.palA[1] = E.palA[2] = 0;
    this.rleS = s; this.rleRep = rep; this.rleRepsh = repsh;
    // palettes and texture: ice.raw (palette, then the 256x256 texture into buffer 0), stoned.raw's palette, canyon.fad, z3.raw's colours 128..255
    const ice = E.file('ice.raw'); E.palA.set(ice.subarray(0, 0x300)); E.tex(0).set(ice.subarray(0x300, 0x10300));
    E.palA.set(E.file('stoned.raw').subarray(0, 0x300));
    E.loadFad('canyon.fad');
    E.palA.set(E.file('z3.raw').subarray(0, 0x180), 0x180);
    // beat.dat: a 32-byte header, then 5 bytes per row from 0x7c0 (the first is the beat)
    const bd = E.file('beat.dat'); this.beat = new Uint8Array(0x200); for (let i = 0; i < 0x200; i++) this.beat[i] = bd[0x20 + 5 * i];
    // sunflare.raw into buffer 1, halved, cut to a disc of radius 128
    const fl = E.tex(1); fl.set(E.file('sunflare.raw').subarray(0, 0x10000));
    for (let i = 0; i < 0x10000; i++) { fl[i] >>= 1; if (((i & 255) - 128) ** 2 + ((i >> 8) - 128) ** 2 > 0x4000) fl[i] = 0; }
    E.fade.target = 0; E.fade.step = f32(0.01);
    this.lastOffPos = 0;                       // [ebp-0x2a]
    this.xoff = new Int32Array(3); this.yoff = new Int32Array(3);   // the overlays' jitter (0x11f108 / 0x11f114: zeros)
    this.state = -1;                           // [ebp+0x32]: which molecule (-1 none yet)
    this.mols = [newRing(E), newRing(E), loadMol(E.file('ecstasy.mol')), loadMol(E.file('caffeine.mol'))];
    this.molCam = Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1);   // position, then the rows right, up, forward
    this.molT = 0;                             // [ebp-0x6]
    this.molBuf = new Uint8Array(0xfa00);
    // buffer 6 as a 4-row table for the molecules' colours over the cave: 0 = the cave, 1 = black, 2 = 0x7f, 3 = the colour nearest to
    // the inverse of the cave's
    const T = E.tex(6), A = E.palA;
    T.fill(0, 0x100, 0x200); T.fill(0x7f, 0x200, 0x300);
    for (let i = 0; i < 256; i++) T[i] = i;
    for (let i = 0; i < 256; i++) T[0x300 + i] = nearestColour(A, (63 - A[3 * i]) << 5, (63 - A[3 * i + 1]) << 5, (63 - A[3 * i + 2]) << 5);
    E.poll();
    this.phase = 0;
  }

  // canyon.fbp: (skip count, toggle count) pairs of 16-bit words over the face list; a toggled face changes its vertices' use counts
  advanceFaces(E) {
    const f = this.fbpStream, nf = this.M.nf, F = this.M.faces, R = this.vref, V = this.fvis;
    const u16 = () => { const v = f[this.fbp] | f[this.fbp + 1] << 8; this.fbp += 2; return v; };
    for (let k = 0; k < nf;) {
      k += u16(); let n = u16(), i = k; k += n;
      for (; n > 0; n--, i++) {
        const d = V[i] ? -1 : 1;
        R[F[3 * i]] += d; R[F[3 * i + 1]] += d; R[F[3 * i + 2]] += d; V[i] ^= 1;
      }
    }
  }

  step(E) {
    const back = E.back;
    if (this.phase === 0) {                    // the first frame: 240 black rows; then the beat state
      back.fill(0, FB, FB + 0x12c00); E.present(back, FB, 240);
      this.lastPos = E.pos; this.flash = 1; this.f46 = 0; this.f4a = 0; this.scale = 0;
      E.poll(); this.f2e = 1; this.phase = 1;
      return true;
    }
    if (!(this.path.n - 2 > this.t) || E.pos >= 0x920) {
      E.fadeFromWhite(1);
      Object.assign(E.fade, { cur: 1, target: 0, step: fromBits(0x3727c5ac), force: 1 }); E.invert = 0;
      return false;
    }
    const dt = E.poll();
    this.molT = f32(dt * f32(0.1) + this.molT);
    if (this.state === 0 || this.state === 1) ringShape(E, this.mols[this.state], this.molT);
    if (E.fade.cur === E.fade.target) { this.f2e = 0; E.fade.step = fromBits(0x3c888889); E.fadeFromColour(0, 0x3c, 0x1e, 0xd); }
    // the rows played since the last frame: brightness pulses (on beats from beat.dat between rows 0x7c0 and 0x9c0, else on fixed rows)
    while (this.lastPos < E.pos) {
      const p = ++this.lastPos;
      if (p >= 0x7c0 && p < 0x9c0) {
        const b = this.beat[p - 0x7c0];
        if (b === 5) { this.f4a = +!this.f4a; if (p < 0x8d0) E.fadeFromInverse(0x14); }
        if (b === 3) { this.flash = f32(this.flash + -1); this.f46 = +!this.f46; }
        if (b >= 4) this.flash = f32(this.flash + 3);
        if ((p & 15) === 8) this.f46 = +!this.f46;
        if ((p & 15) === 0) this.f4a = +!this.f4a;
      } else if (p >= 0x730) {
        this.f2e = 0;
        const m = p & 63;
        if (m === 0 || m === 0x18 || m === 0x30) this.flash = f32(this.flash + 4);
        else if (m === 8 || m === 0x20 || m === 0x38) this.flash = f32(this.flash + 2);
        else if (m === 4 || m === 0x1c || m === 0x34) this.flash = f32(1 + this.flash);
        else if (m === 2 || m === 0x1a || m === 0x32 || m === 6 || m === 0x1e || m === 0x36) this.flash = f32(this.flash + f32(0.35));
      }
    }
    this.flash = f32(pow(0.9, dt * 0.8) * this.flash);
    if (this.f2e === 0) {
      E.fade.cur = this.lastPos <= 0x730 ? 0 : f32(this.flash * 0.7 + -0.5);
      if (this.lastPos >= 0x8d0) E.fade.cur = 0;
    }
    const cam = this.cam || (this.cam = new Float32Array(12));
    pathCamera(this.path, this.t, cam);
    if (this.t >= this.fbpT) { this.fbpT = f32(this.fbpT + 0.25); this.advanceFaces(E); }
    const draw = !E.quiet;
    if (draw) this.projectMesh(cam);
    // the sun: 25 units ahead of the camera plus a noise wander
    const s = f32(this.t * 10);
    const wz = f32(noise(E, 0x48, s) * 20), wy = f32(noise(E, 0x3e, s) * 15), wx = f32(noise(E, 0x17, s) * 15);
    const rz = f32(cam[11] * 25), ry = f32(cam[10] * 25), rx = f32(cam[9] * 25);
    const Sz = f32(f32(cam[2] + rz) + wz), Sy = f32(f32(cam[1] + ry) + wy), Sx = f32(f32(cam[0] + rx) + wx);
    {
      const dz = f32(Sz - cam[2]), dy = f32(Sy - cam[1]), dx = f32(Sx - cam[0]);
      const cz = f32(dy * cam[10] + dx * cam[9] + dz * cam[11]), cy = f32(dy * cam[7] + dx * cam[6] + dz * cam[8]);
      const cx = f32(dy * cam[4] + dx * cam[3] + dz * cam[5]);
      let k = fist(trunc((cz + -2) * 3)); if (k >= 0x800) k = 0x7ff;
      if (k >= 0) {
        k = 0x7ff - k; const q = 200 / cz; this.sunInv = f32(q);
        this.sunX = fist(trunc(q * cx + 160)); this.sunY = fist(trunc(this.sunInv * cy + 100));
      }
      this.sunK = k;
    }
    // the faces, far to near: lit by the direction to the sun from their first corner (shadeIndex of the cosine and the depth), textured;
    // the edges as antialiased lines as bright as the face's mean shade; the sun's five test pixels marked when its bucket is reached
    if (draw) this.drawMesh(E, Sx, Sy, Sz);
    // the flight: 0.00611 per tick, plus a thousandth of the path position per drawn frame. That second part depends on the frame rate; at 60
    // pictures a second the original would reach the end of the path about 9 s before the music does. The port, which draws 60 (E.tpf = 1),
    // therefore adds half of it per frame, the speed of the 30-picture reference run: a choice of this port, not the original's code
    this.t = f32(dt * 0.00611 + this.t + this.t / (E.tpf === 1 && E.holdFlight ? 2000 : 1000));
    // after row 0x8d0: s, repsh, rep laid over with a jitter (new on every row), and the first 5 columns cleared
    if (E.pos > 0x8d0) {
      const X = this.xoff, Y = this.yoff;
      if (draw) {
        if (this.f46) rleDecode(back, FB + X[0] + 320 * Y[0], this.rleS, 0);
        if (this.f4a) rleDecode(back, FB - X[1] - 320 * Y[1], this.rleRepsh, 0);
        if (this.f4a) rleDecode(back, FB - X[2] + 320 * Y[2], this.rleRep, 0);
        for (let y = 0; y < 200; y++) back.fill(0, FB + 320 * y, FB + 320 * y + 5);
      }
      if (E.pos !== this.lastOffPos) {
        this.lastOffPos = E.pos;
        for (let i = 0; i < 3; i++) { X[i] = E.rand() % 5; Y[i] = E.rand() % 7; }
      }
    }
    // the molecules: one after another from row 0x780, drawn inverted over the cave until row 0x8c8, with z1..z3 over them
    if (this.state < 0 && E.pos >= 0x780) this.state = 0;
    if (this.state === 0 && E.pos >= 0x7d0) this.state = 1;
    if (this.state === 1 && E.pos >= 0x800) this.state = 2;
    if (this.state === 2 && E.pos >= 0x840) this.state = 3;
    if (this.state >= 0 && E.pos <= 0x8c8) this.molecule(E, dt);
    E.present(back, FB, 200);
    return true;
  }

  // the vertices in use: to the camera, and to the screen when z > 2; then the visible faces with all three corners at z > 2 into 2048
  // depth buckets (far first; within a bucket in face order). The original compares the bits of z with those of 2.0.
  projectMesh(cam) {
    const { pos, faces, nv, nf } = this.M, C = this.cam3, SX = this.sx, SY = this.sy, R = this.vref, vis = this.fvis;
    const [px, py, pz, rx, ry, rz, ux, uy, uz, fx, fy, fz] = cam;
    for (let v = nv - 1; v >= 0; v--) {
      if (!R[v]) continue;
      const o = 3 * v, dz = f32(pos[o + 2] - pz), dy = f32(pos[o + 1] - py), dx = f32(pos[o] - px);
      const cz = f32(dy * fy + dx * fx + dz * fz), cy = f32(dy * uy + dx * ux + dz * uz), cx = f32(dy * ry + dx * rx + dz * rz);
      C[o] = cx; C[o + 1] = cy; C[o + 2] = cz;
      if (cz > 2) { const q = 200 / cz; SX[v] = fist(trunc(q * cx + 160)); SY[v] = fist(trunc(f32(q) * cy + 100)); }   // fst: x uses the unrounded 200/z, y the stored float
    }
    const buckets = this.buckets || (this.buckets = Array.from({ length: 2048 }, () => []));
    for (const b of buckets) b.length = 0;
    for (let f = 0; f < nf; f++) {
      if (vis[f] === 0) continue;
      const za = C[3 * faces[3 * f] + 2], zb = C[3 * faces[3 * f + 1] + 2], zc = C[3 * faces[3 * f + 2] + 2];
      if (!(za > 2 && zb > 2 && zc > 2)) continue;
      let k = fist(trunc(za + zb + zc + -6)); if (k >= 0x800) k = 0x7ff;
      buckets[0x7ff - k].push(f);
    }
  }

  // the mesh and the sun's flare
  drawMesh(E, Sx, Sy, Sz) {
    const back = E.back, { pos, nrm, uv, faces } = this.M, C = this.cam3, SX = this.sx, SY = this.sy, buckets = this.buckets;
    const p = new Int32Array(6), attr = new Int32Array(9), L = new Float32Array(3), tex = E.tex(0), Fd = E.tex(7);
    for (let k = 0; k < 0x800; k++) {
      for (const f of buckets[k]) {
        const v0 = faces[3 * f], v1 = faces[3 * f + 1], v2 = faces[3 * f + 2];
        p[0] = SX[v0]; p[1] = SY[v0]; p[2] = SX[v1]; p[3] = SY[v1]; p[4] = SX[v2]; p[5] = SY[v2];
        if (triSetup(p) <= 0) continue;         // facing away (the original lights it first; nothing keeps that)
        L[2] = f32(Sz - pos[3 * v0 + 2]); L[1] = f32(Sy - pos[3 * v0 + 1]); L[0] = f32(Sx - pos[3 * v0]); unit(L);
        for (let i = 0; i < 3; i++) {
          const v = faces[3 * f + i], d = f32(L[1] * nrm[3 * v + 1] + L[0] * nrm[3 * v] + L[2] * nrm[3 * v + 2]);
          attr[i] = (shadeIndex(d, C[3 * v + 2]) >> 1) + 16;
          attr[3 + i] = fist(trunc(uv[2 * v])); attr[6 + i] = fist(trunc(uv[2 * v + 1]));
        }
        texGouraud(back, FB, attr, p, tex, Fd);
        let I = trunc((attr[0] + attr[1] + attr[2] - 0x30) / 6) & 255; if (I > 0x1c) I = 0x1c;
        if (I > 1) {
          clipLine(back, FB, p[0], p[1], p[2], p[3], E.lut, I, SAT127);
          clipLine(back, FB, p[4], p[5], p[2], p[3], E.lut, I, SAT127);
          clipLine(back, FB, p[4], p[5], p[0], p[1], E.lut, I, SAT127);
        }
      }
      if (k === this.sunK) {
        const x = this.sunX, y = this.sunY;
        markPixel(back, FB, x, y); markPixel(back, FB, x - 3, y); markPixel(back, FB, x + 3, y); markPixel(back, FB, x, y - 3); markPixel(back, FB, x, y + 3);
      }
    }
    // the flare, sized by how many of the five marks are still there
    if (this.sunK >= 0) {
      const x = this.sunX, y = this.sunY;
      const n = isMarked(back, FB, x, y) + isMarked(back, FB, x - 3, y) + isMarked(back, FB, x + 3, y) + isMarked(back, FB, x, y - 3) + isMarked(back, FB, x, y + 3);
      if (n) {
        const r = fist(trunc((n + 3) * this.sunInv * 2));
        scaledSprite(back, FB, x - r, y - r, x + r, y + r, E.tex(1), 0, 0x100, 0x100, 70 * n, SAT127);
      }
    }
  }

  molecule(E, dt) {
    const back = E.back, s = f32(this.t * 5), K = this.molCam;
    const a = f32(noise(E, 0x1f, s)), b = f32(noise(E, 0x15, s)), c = f32(noise(E, 0xb, s));
    const D = Float32Array.of(c, b, a); unit(D);
    const r = f32(noise(E, 0x29, f32(s * 2)) + 2);
    const P = [f32(D[0] * r), f32(D[1] * r), f32(D[2] * r)];
    K[0] = f32(P[0] * 4); K[1] = f32(P[1] * 4); K[2] = f32(P[2] * 4);
    const Fw = Float32Array.of(0 - K[0], 0 - K[1], 0 - K[2]); unit(Fw); K.set(Fw, 9);
    const U = K.subarray(6, 9), Rt = Float32Array.of(f32(U[1] * Fw[2] - U[2] * Fw[1]), f32(U[2] * Fw[0] - U[0] * Fw[2]), f32(U[0] * Fw[1] - U[1] * Fw[0]));
    unit(Rt); K.set(Rt, 3);
    const Up = Float32Array.of(f32(Fw[1] * Rt[2] - Fw[2] * Rt[1]), f32(Fw[2] * Rt[0] - Fw[0] * Rt[2]), f32(Fw[0] * Rt[1] - Fw[1] * Rt[0]));
    unit(Up); K.set(Up, 6);
    const o = this.mols[this.state], cs = f32(Math.cos(this.t)), sn = f32(Math.sin(this.t));
    o.M.set([cs, sn, 0, -sn, cs, 0, 0, 0, 1]);
    if (asInt(this.scale) < 0x3f800000) this.scale = f32(dt * 0.0061 + this.scale);
    if (asInt(this.scale) > 0x3f800000) this.scale = 1;
    if (E.quiet) return;
    transformMol(o, K.subarray(0, 3), K.subarray(3, 12));
    const mb = this.molBuf, sc = this.scale; mb.fill(0);
    drawMol(mb, 0, o, 1, 1, f32(sc * 0.5), f32(sc), 0, 0);
    drawMol(mb, 0, o, 2, 2, f32(sc * 0.4), f32(sc * 0.9), 0, 0);
    drawMol(mb, 0, o, 3, 3, f32(sc * 0.3), f32(sc * 0.8), 0, 0);
    srcTableMix(back, FB, mb, 0, E.tex(6));
    const k = this.state + (E.pos >= 0x8b8) + (E.pos >= 0x8c0) + (E.pos >= 0x8c8);
    if (k === 1 || k === 5) rleDecode(back, FB, this.rleZ[0], 0);
    if (k === 2 || k === 4) rleDecode(back, FB, this.rleZ[1], 0);
    if (k === 3) rleDecode(back, FB, this.rleZ[2], 0);
  }
}
