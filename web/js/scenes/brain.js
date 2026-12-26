// Scene 0x32a9a, called twice (3:11.7 - 3:19.8 up to row 0xb00, and 3:31.8 - 3:36.2 up to row 0xc0c): "brain".  The mesh braino2.dat,
// Gouraud shaded by a light on a noise path, seen by a camera circling it (noise path, radius 4.5), depth sorted into 128 buckets.
// On every beat (32 rows) its edges flash as antialiased lines scaled out from the centre; the frame decays into a glow plane and is laid
// over senseof.raw through the brain.fad colour table; the palette pulses with a sine and the beat.  From row 0xbe0 (second call) the
// screen flashes white every 3 rows, fading, and from row 0xc04 fades from black.
import { f32, trunc, noise, rnd, FB, W, SAT127 } from '../engine.js';
import { tableBlend, glowAdd } from '../gfx.js';
import { triSetup, gouraud, clipLine } from '../raster.js';
import { normalize, cross, dot } from '../vec.js';
import { BRAIN_UP } from '../staledata.js';

// 0x324c8: braino2.dat = vertex count, face count, edge count (u32 each, read just before each table), then the tables:
// vertices x, z, y (float32; y negated), faces 4 x u32 (3 vertex indices + one unused), edges 2 x u32.
// Face normals (cross product of two edges, normalised) are summed into the vertex normals, which are then normalised.
function loadMesh(E, name) {
  const f = E.file(name), dv = new DataView(f.buffer, f.byteOffset, f.byteLength); let p = 0;
  const u32 = () => { const v = dv.getUint32(p, true); p += 4; return v; }, flt = () => { const v = dv.getFloat32(p, true); p += 4; return v; };
  const nv = u32(), pos = new Float32Array(3 * nv), nrm = new Float32Array(3 * nv);
  const nf = u32(); const ne = u32();
  for (let i = 0; i < nv; i++) { pos[3 * i] = flt(); pos[3 * i + 2] = flt(); pos[3 * i + 1] = f32(-flt()); }
  const face = new Int32Array(3 * nf);
  const P = i => [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]];
  for (let k = 0; k < nf; k++) {
    const a = u32(), b = u32(), c = u32(); u32();
    face.set([a, b, c], 3 * k);
    const A = P(a), B = P(b), C = P(c);
    const e1 = [f32(A[0] - B[0]), f32(A[1] - B[1]), f32(A[2] - B[2])], e2 = [f32(C[0] - B[0]), f32(C[1] - B[1]), f32(C[2] - B[2])];
    const n = cross(e1, e2); normalize(n);
    for (const v of [a, b, c]) for (let j = 0; j < 3; j++) nrm[3 * v + j] = f32(nrm[3 * v + j] + n[j]);
  }
  const edge = new Int32Array(2 * ne); for (let k = 0; k < 2 * ne; k++) edge[k] = u32();
  for (let i = 0; i < nv; i++) { const n = [nrm[3 * i], nrm[3 * i + 1], nrm[3 * i + 2]]; normalize(n); nrm.set(n, 3 * i); }
  return { nv, nf, ne, pos, nrm, face, edge };   // (the loader also stores a fixed-light shade per vertex; every frame overwrites it)
}


export class Brain {
  static entry = 0x32a9a;
  // a quarter of every picture stays in the glow plane
  static warm = 16;
  cold(E) { E.back.fill(0, FB, FB + 128000); }
  constructor(E, end) {
    this.end = end;                      // the song position the call runs to (its argument)
    E.meshRuns++;                        // 0x1084dc
    E.fadeFromWhite(10000);
    this.M = loadMesh(E, 'braino2.dat');
    const nv = this.M.nv;
    this.shade = new Int32Array(nv); this.sx = new Int32Array(nv); this.sy = new Int32Array(nv); this.depth = new Int32Array(nv);
    const tex = E.tex(0);
    E.loadRaw('senseof.raw', tex, 320, 200, 256);
    E.palA.copyWithin(384, 0, 384);      // the picture's first 128 colours move to entries 128..255
    for (let i = 0; i < 0x10000; i++) tex[i] = (tex[i] * 2) & 255;
    // palette entries 0..127: a dim orange ramp; the pulse below scales this palette
    for (let i = 0; i < 128; i++) { E.palA[3 * i] = trunc(i * 0.5); E.palA[3 * i + 1] = trunc(i * 0.45); E.palA[3 * i + 2] = trunc(i * 0.4); }
    this.pal0 = E.palA.slice(); E.palB.set(E.palA);
    E.loadFad('brain.fad');
    E.fadeFromWhite(0x32);
    E.poll();
    this.T = 0; this.beat = 0; this.flashStep = 0; this.flash = 1; this.done = false; this.exit = 0;
    // the camera's up vector is an uninitialised local: its first value is whatever the stack held (the cross product with it only picks the
    // initial roll; garbage there gives a zero or NaN length, which normalises to (1,0,0))
    this.up = Array.from(BRAIN_UP[end === 0xb00 ? 0 : 1]);
  }
  step(E) {
    if (this.done) return this.leave(E);
    const back = E.back;
    if (!E.quiet) back.fill(0, FB, FB + 64000);
    // palette pulse: sine of the time, +1 on the first of every 8 beats, plus noise while inverted
    let k = f32(Math.sin(this.T * 0.1 * 5) * 0.4 + 0.6);
    if ((this.beat & 7) === 0) k = f32(1 + k);
    if (E.invert) k = f32(Math.abs(rnd(E, 2)) + k);
    for (let i = 0; i < 768; i++) { const v = trunc(this.pal0[i] * k); E.palA[i] = v < 0 ? 0 : v > 63 ? 63 : v; }
    E.fade.cur = 0; E.fade.force = 1;
    if (E.pos >= 0xbe0) {
      const q = trunc((E.pos - 0xbe0) / 3);
      if (q !== this.flashStep) {       // a white flash every 3 rows, each weaker
        this.flashStep = q; E.invert = 0; E.fadeFromBlack(0);
        E.fade.cur = f32(-this.flash); this.flash = f32(this.flash * 0.85);
        E.fade.target = 1; E.fade.step = f32(0.2);
      }
      if (E.pos >= 0xc04) {
        E.fade.cur = f32(1.0000100135803223); E.fade.target = 1;   // 0x3f800054
        E.fadeFromBlack(1000); E.palA.fill(0); E.fade.force = 1;
      }
    }
    const dt = E.poll();
    this.T = f32(dt * 0.11 + this.T);
    E.beatFlash = Math.max(E.beatFlash - dt, 0);
    const beat = E.pos >> 5;
    if (beat !== this.beat) {           // new beat: edge flash, a new blur centre for later scenes, invert toggle before row 0xbe0
      this.beat = beat; E.beatFlash = 200;
      E.blurX = trunc(rnd(E, 64) + 160); E.blurY = trunc(rnd(E, 32) + 100);
      if (E.pos < 0xbe0) { E.invert = E.invert ? 0 : 1; E.fadeFromInverse(20); } else E.invert = 0;
      rnd(E, 240);
    }
    // camera: position on a noise path at distance 4.5, looking at another noise point 11 time units behind
    const T = this.T;
    const P = [noise(E, 0xb, T), noise(E, 0x15, T), noise(E, 0x1f, T)]; normalize(P);
    for (let i = 0; i < 3; i++) P[i] = f32(P[i] * 4.5);
    const T2 = f32(T + -11);
    const F = [0xb, 0x15, 0x1f].map((e, i) => f32(f32(noise(E, e, T2) * 2) - P[i])); normalize(F);
    const R = cross(this.up, F); normalize(R);
    const U = cross(F, R); normalize(U); this.up = U;
    if (E.quiet) { E.present(back, FB, 200); if (E.pos >= this.end) this.done = true; return true; }
    // light direction on its own noise path
    const T3 = f32(T * 11 / 10);
    const L = [noise(E, 0x17, T3), noise(E, 0x21, T3), noise(E, 0x42, f32(T * 17 / 10))]; normalize(L);
    // vertices: camera space, perspective 70/z around (160,100), shade = 100 * N.L (at least 5); behind z = 0.5: shade 0 = not drawn
    const { pos, nrm, nv } = this.M, { shade, sx, sy, depth } = this;
    for (let i = 0; i < nv; i++) {
      const d = [f32(pos[3 * i] - P[0]), f32(pos[3 * i + 1] - P[1]), f32(pos[3 * i + 2] - P[2])];
      const cz = f32(dot(d, F)), cy = f32(dot(d, U)), cx = f32(dot(d, R));
      if (!(cz >= 0.5)) { shade[i] = 0; continue; }
      const s = f32(70 / cz);
      const sh = trunc(dot(L, [nrm[3 * i], nrm[3 * i + 1], nrm[3 * i + 2]]) * 100);
      shade[i] = sh < 5 ? 5 : sh;
      depth[i] = trunc(cz * 5); sx[i] = trunc(s * cx + 160); sy[i] = trunc(s * cy + 100);
    }
    // faces with three visible corners into 128 buckets by summed depth (1..127; each bucket a stack), drawn far to near
    const { face, nf } = this.M, head = new Int32Array(128).fill(-1), next = new Int32Array(nf);
    for (let f = 0; f < nf; f++) {
      const a = face[3 * f], b = face[3 * f + 1], c = face[3 * f + 2];
      if (!shade[a] || !shade[b] || !shade[c]) continue;
      let z = depth[a] + depth[b] + depth[c]; if (z <= 0) continue; if (z >= 128) z = 127;
      next[f] = head[z]; head[z] = f;
    }
    for (let z = 127; z >= 0; z--) for (let f = head[z]; f >= 0; f = next[f]) {
      const a = face[3 * f], b = face[3 * f + 1], c = face[3 * f + 2];
      const pts = [sx[c], sy[c], sx[b], sy[b], sx[a], sy[a]];
      if (triSetup(pts) > 0) gouraud(back, FB, [shade[c], shade[b], shade[a]], pts);
    }
    // edge flash: for 200 ticks after each beat, brightness flash/4 (none in the second half of the beat), scaled out by 1 + flash/200
    const I = (E.pos & 31) < 16 ? 0 : (E.beatFlash >> 2) & 255;
    const sc = f32(E.beatFlash / 200 + 1);
    if (E.beatFlash !== 0) {
      const { edge, ne } = this.M;
      for (let k = 0; k < ne; k++) {
        const a = edge[2 * k], b = edge[2 * k + 1];
        if (!(shade[a] > 0) || !(shade[b] > 0)) continue;
        const y1 = trunc((sy[b] - 100) * sc + 100), x1 = trunc((sx[b] - 160) * sc + 160);
        const y0 = trunc((sy[a] - 100) * sc + 100), x0 = trunc((sx[a] - 160) * sc + 160);
        clipLine(back, FB, x0, y0, x1, y1, E.lut, I, SAT127);
      }
    }
    // the frame decays into the glow plane below it, which becomes the frame; then the picture through the colour table
    const G = FB + 64000; glowAdd(back, G, back, FB, SAT127);
    back.copyWithin(FB, G, G + 64000);
    tableBlend(back, FB, E.tex(0), 0, E.tex(7), 0x1f, 48);
    E.present(back, FB, 200);
    if (E.pos >= this.end) this.done = true;
    return true;
  }
  // end of the call: fade state reset and two black frames
  leave(E) {
    if (this.exit === 0) {
      E.invert = 0;
      if (E.meshRuns !== 0) E.fadeFromWhite(0);
      E.fade.cur = 1; E.fade.step = f32(1e-5); E.fade.force = 1;   // 0x3727c5ac
      E.back.fill(0, FB, FB + 64000);
    }
    if (this.exit++ < 2) { E.present(E.back, FB, 200); return true; }
    return false;
  }
}
export class BrainFirst extends Brain { static entry = 0x32a9a; constructor(E) { super(E, 0xb00); } }
export class BrainSecond extends Brain { static entry = 0x32a9a; constructor(E) { super(E, 0xc0c); } }
