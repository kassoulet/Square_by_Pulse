// Scene 0x34674 (the last before the people): "tunnel".  A tube of 32 rings x 16 segments whose radii and twists come from noise
// curves, scrolling toward the camera, drawn twice per frame from two cameras on noise paths (the second one flying in from 11 units
// away): every segment as two flat-shaded triangles (lit by a wandering light, darker when far) with antialiased edges.  The result is
// mixed with fond.raw through tunnel.gst, the pictures s, rep, repsh (run-length coded) are laid over it with a jitter, and the palette
// pulses with a noise curve.  From row 0x9ae the krol1..3 pictures zoom in on the beats, and after row 0x9b0 the frame darkens.
import { f32, trunc, noise, rnd, FB, SAT127 } from '../engine.js';
import { triSetup, flatFill, clipLine } from '../raster.js';
import { srcTableMix, gridMap, tableBlend } from '../gfx.js';
import { newGrid, zoomGrid, clampGrid } from '../grid.js';
import { rleEncode, rleDecode } from '../rle.js';

const fist = v => (v > -2147483649 && v < 2147483648) ? Math.trunc(v) : -0x80000000;
function unit(V) {
  const l = f32(Math.sqrt(V[1] * V[1] + V[0] * V[0] + V[2] * V[2]));
  if (l === 0) { V[0] = 1; V[1] = 0; V[2] = 0; return; }
  const r = f32(1 / l); V[0] = f32(V[0] * r); V[1] = f32(V[1] * r); V[2] = f32(V[2] * r);
}
const enc = src => { const b = new Uint8Array(0x20000), n = rleEncode(b, 0, src, 0); return b.slice(0, n); };
const NREC = 0x440;   // 32 rings x 17 points x 2 records (the point, and the same point 1 unit further: only its screen position is used)

export class Tunnel {
  static entry = 0x34674;
  constructor(E) {
    const quiet = () => { E.fadeFromWhite(1000000); Object.assign(E.fade, { force: 0, step: 0, cur: 0, target: 0 }); };
    quiet(); quiet();
    E.loadRaw('fond.raw', E.tex(0), 320, 200, 256);
    // the two palette halves swapped
    const A = E.palA, lo = A.slice(0, 0x180); A.copyWithin(0, 0x180, 0x300); A.set(lo, 0x180);
    E.loadRaw('s.raw', E.tex(1), 320, 200, 0); E.loadRaw('rep.raw', E.tex(2), 320, 200, 0); E.loadRaw('repsh.raw', E.tex(3), 320, 200, 0);
    for (let k = 0; k < 4; k++) { const b = E.tex(k); for (let i = 0; i < 0xfa00; i++) b[i] |= 0x80; }
    A[0] = A[1] = A[2] = 0;
    this.rleS = enc(E.tex(1)); this.rleRep = enc(E.tex(2)); this.rleRepsh = enc(E.tex(3));
    this.cam = Float32Array.of(0, 0, -5, 1, 0, 0, 0, 1, 0, 0, 0, 1);   // position, then the rows right, up, forward
    this.rec = new Float32Array(NREC * 6); this.scr = new Int32Array(NREC * 2);   // per record: position, camera coordinates; screen x, y
    quiet();
    E.palB.set(A);                             // the palette the pulse scales (0x121390)
    E.tex(6).set(E.file('tunnel.gst').subarray(0, 0x10000));
    E.loadFad('tunnel.fad');
    E.loadRaw('krol1.raw', E.tex(3), 256, 256, 0, 0, 1); E.loadRaw('krol2.raw', E.tex(4), 256, 256, 0, 0, 1); E.loadRaw('krol3.raw', E.tex(5), 256, 256, 0, 0, 1);
    this.xoff = new Int32Array(3); this.yoff = new Int32Array(3);   // 0x131d68 / 0x131d74: zeros
    this.T = 3; this.u = 0; this.lastH = 0; this.dist = 11; this.beatPos = 0x9ad; this.zoom = f32(1.1); this.pic = 0;
    this.V = newGrid(); this.exit = 0;
  }
  step(E) {
    const back = E.back;
    if (this.exit) return false;
    if (E.pos >= 0x9c0) {
      back.fill(0, FB, FB + 0xfa00); E.present(back, FB, 200);
      E.invert = 0; E.fade.force = 1; this.exit = 1; return true;
    }
    const dt = E.poll();
    this.T = f32(dt * 0.04 + this.T);
    const us = dt * 0.151 + this.u; this.u = f32(us); const iu = fist(trunc(us));
    back.fill(0, FB, FB + 0xfa00);
    for (let pass = 0; pass < 2; pass++, this.T = f32(this.T + 15)) this.pass(E, pass, dt, iu);
    this.T = f32(this.T + -30);
    // the palette: the saved one times 0.6 + 0.4 sin(5T + rnd(0.8))
    const v = f32(this.T * 5), br = f32(Math.sin(rnd(E, f32(0.8)) + v) * 0.4 + 0.6);
    for (let i = 0; i < 768; i++) { let c = fist(trunc(E.palB[i] * br)); if (c < 0) c = 0; if (c > 63) c = 63; E.palA[i] = c; }
    E.fade.force = 1;
    const X = this.xoff, Y = this.yoff, draw = !E.quiet;
    if (draw) {
      srcTableMix(back, FB, E.tex(0), 0, E.tex(6));
      rleDecode(back, FB + X[0] + 320 * Y[0], this.rleS, 0);
      rleDecode(back, FB - X[1] - 320 * Y[1], this.rleRepsh, 0);
      rleDecode(back, FB - X[2] + 320 * Y[2], this.rleRep, 0);
      for (let y = 0; y < 200; y++) back.fill(0, FB + 320 * y, FB + 320 * y + 5);
    }
    const h = E.pos >> 1;
    if (h !== this.lastH) { this.lastH = h; for (let i = 0; i < 3; i++) { X[i] = E.rand() % 5; Y[i] = E.rand() % 7; } }
    // the beats from row 0x9ad: the zoom shrinks 1% per row, 5% more on rows 0, 2, 6, 8, 12, 14; the picture = row / 6 (0..2)
    while (E.pos > this.beatPos) {
      this.zoom = f32(this.zoom * 0.99);
      let k = this.beatPos - 0x9ad; this.beatPos++;
      if (k === 0 || k === 2 || k === 6 || k === 8 || k === 12 || k === 14) { E.fade.force = 1; this.zoom = f32(this.zoom * 0.95); }
      zoomGrid(this.V, f32(this.zoom * 1.3), 0); clampGrid(this.V, 0, 0, 256, 256);
      k = trunc(k / 6); if (k < 0) k = 0; if (k > 2) k = 2; this.pic = k;
    }
    if (draw && E.pos > 0x9b0) {
      const F = E.tex(7), row = (0x30 - 2 * (E.pos - 0x9b0)) << 8;
      for (let i = FB; i < FB + 0xfa00; i++) back[i] = F[row + back[i]];
    }
    if (draw && E.pos > 0x9ae) {
      gridMap(E.tex(3 + this.pic), back, FB + 0xfa00, this.V, 25, 40);
      tableBlend(back, FB, back, FB + 0xfa00, E.tex(7), 0x1f, 48);
    }
    E.present(back, FB, 200);
    return true;
  }

  pass(E, p, dt, iu) {
    const C = this.cam, T = this.T, s = f32(T * 5);
    const a = f32(noise(E, 0x1f, s)), b = f32(noise(E, 0x15, s)), c = f32(noise(E, 0xb, s));
    const P = C.subarray(0, 3); P[0] = c; P[1] = b; P[2] = a; unit(P);
    if (p) {
      const d = this.dist; P[2] = f32(P[2] * d); P[1] = f32(P[1] * d); P[0] = f32(P[0] * d);
      const nd = d - dt * 0.04; this.dist = f32(nd); if (nd < 0.5) this.dist = 0.5;
    } else { P[2] = f32(P[2] * 11.5); P[1] = f32(P[1] * 11.5); P[0] = f32(P[0] * 11.5); }
    const s2 = f32(s + -11);
    const tz = f32(noise(E, 0x1f, s2) * 2), ty = f32(noise(E, 0x15, s2) * 2), tx = f32(noise(E, 0xb, s2) * 2);
    const F = Float32Array.of(tx - P[0], ty - P[1], tz - P[2]); unit(F); C.set(F, 9);
    const U = C.subarray(6, 9), R = Float32Array.of(U[1] * F[2] - U[2] * F[1], U[2] * F[0] - U[0] * F[2], U[0] * F[1] - U[1] * F[0]);
    unit(R); C.set(R, 3);
    const U2 = Float32Array.of(F[1] * R[2] - F[2] * R[1], F[2] * R[0] - F[0] * R[2], F[0] * R[1] - F[1] * R[0]); unit(U2); C.set(U2, 6);
    if (E.quiet) return;
    // the tube: ring j at z = 2 (u - iu) - 32 + 2j, radius 3 + 2 noise (mirrored to 6 - r on odd rings), twisted by 11 noise
    const Rc = this.rec, Sc = this.scr;
    let z = f32((this.u - iu) * 2 + -32), n = 0;
    for (let j = 0; j < 32; j++, z = f32(z + 2)) {
      let r = f32(f32(noise(E, 0xa, f32(Math.imul(j - iu, 0xd3) + T)) * 2) + 3);
      if ((iu + j) & 1) r = f32(-r + 6);
      const ang = f32(noise(E, 0x4b, f32(Math.imul(j - iu, 0x87) + T)) * 11);
      for (let i = 0; i <= 16; i++) {
        const th = ang + i * 3.14159265493 * 2 * 0.0625;
        const x = f32(Math.sin(th) * r), y = f32(Math.cos(th) * r);
        Rc[6 * n] = x; Rc[6 * n + 1] = y; Rc[6 * n + 2] = z; n++;
        Rc[6 * n] = x; Rc[6 * n + 1] = y; Rc[6 * n + 2] = f32(1 + z); n++;
      }
    }
    for (let k = 0; k < NREC; k++) {
      const o = 6 * k, dz = f32(Rc[o + 2] - C[2]), dy = f32(Rc[o + 1] - C[1]), dx = f32(Rc[o] - C[0]);
      const cz = f32(dy * C[10] + dx * C[9] + dz * C[11]), cy = f32(dy * C[7] + dx * C[6] + dz * C[8]), cx = f32(dy * C[4] + dx * C[3] + dz * C[5]);
      Rc[o + 3] = cx; Rc[o + 4] = cy; Rc[o + 5] = cz;
      if (cz > 0.5) { const q = 70 / cz; Sc[2 * k] = fist(trunc(q * cx + 160)); Sc[2 * k + 1] = fist(trunc(f32(q) * cy + 100)); }
    }
    const L = Float32Array.of(f32(noise(E, 1, T)), f32(noise(E, 2, T)), f32(noise(E, 3, T))); unit(L);
    // the segments: two triangles each (segments 0 and 8 of every ring left out), flat colour = the light times the depth level; a
    // triangle facing away is filled at full colour with two corners swapped; its edges as antialiased lines at the depth level
    const N = new Float32Array(3), poly = new Int32Array(6), back = E.back;
    const fill = col => { const a = triSetup(poly); return a <= 0 ? a : (flatFill(back, FB, col) ? a : -1); };
    const z0 = k => Rc[6 * k + 5] > 0.5;
    const pt = (i, k) => { poly[2 * i] = Sc[2 * k]; poly[2 * i + 1] = Sc[2 * k + 1]; };
    for (let j = 0, base = 0; j < 32; j++, base += 34) for (let i = 0; i < 16; i++) {
      if (i % 8 === 0) continue;
      const k0 = base + 2 * i, k1 = k0 + 1, k2 = k0 + 2, k3 = k0 + 3;
      const A0 = f32(Rc[6 * k0 + 3] - Rc[6 * k1 + 3]), A1 = f32(Rc[6 * k0 + 4] - Rc[6 * k1 + 4]), A2 = f32(Rc[6 * k0 + 5] - Rc[6 * k1 + 5]);
      const B0 = f32(Rc[6 * k2 + 3] - Rc[6 * k1 + 3]), B1 = f32(Rc[6 * k2 + 4] - Rc[6 * k1 + 4]), B2 = f32(Rc[6 * k2 + 5] - Rc[6 * k1 + 5]);
      N[2] = A0 * B1 - A1 * B0; N[1] = A2 * B0 - A0 * B2; N[0] = A1 * B2 - A2 * B1; unit(N);
      let I = fist(trunc(35 - Rc[6 * k0 + 5] * 2)); if (I < 2) I = 2; if (I > 32) I = 32;
      let col = fist(trunc((N[1] * L[1] + N[0] * L[0] + N[2] * L[2] + 1) * f32(I * (p + 2)) * 0.5)); if (col > 127) col = 127; if (col < 0) col = 0;
      if (z0(k0) && z0(k1) && z0(k2)) {
        pt(0, k0); pt(1, k1); pt(2, k2);
        if (fill(col >> 1) < 0) { swap(poly); fill(col); }
        clipLine(back, FB, poly[0], poly[1], poly[2], poly[3], E.lut, I, SAT127);
        clipLine(back, FB, poly[4], poly[5], poly[2], poly[3], E.lut, I, SAT127);
        clipLine(back, FB, poly[4], poly[5], poly[0], poly[1], E.lut, I, SAT127);
      }
      if (z0(k1) && z0(k2) && z0(k3)) {
        pt(0, k1); pt(1, k3); pt(2, k2);
        if (fill(col >> 1) < 0) { swap(poly); fill(col); }
        clipLine(back, FB, poly[0], poly[1], poly[2], poly[3], E.lut, I, SAT127);
        clipLine(back, FB, poly[4], poly[5], poly[2], poly[3], E.lut, I, SAT127);
      }
    }
  }
}
function swap(p) { let t = p[0]; p[0] = p[2]; p[2] = t; t = p[1]; p[1] = p[3]; p[3] = t; }
