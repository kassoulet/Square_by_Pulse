// Scene 0x33b7e (3:00.8 - 3:11.7): "embers".  Up to 625 points of a 25x25 grid are pushed through three noise fields into 3D, seen by a camera
// that floats on a noise path looking at another noise point, and drawn as soft 4x4 dots.  The dots feed a slowly decaying glow plane, which a
// 7-tap blur turns into a trail; the trail is laid over the stoned.raw picture through the silent.fad colour table.  From row 0xa60 of the music
// a zooming texture grid is drawn into the trail too.
import { f32, trunc, sqrt, noise, FB, W, SAT127, SAT255 } from '../engine.js';
import { gridMap, tableBlend, glowAdd, addDword } from '../gfx.js';

// normalise a 3-vector stored as float32 the way the C++ vector class does: length, 1/length, three products; zero length -> (1,0,0)
function normalize(v) {
  const len = f32(sqrt(v[1] * v[1] + v[0] * v[0] + v[2] * v[2]));
  if (len === 0) { v[0] = 1; v[1] = 0; v[2] = 0; return; }
  const inv = f32(1 / len); v[0] = f32(v[0] * inv); v[1] = f32(v[1] * inv); v[2] = f32(v[2] * inv);
}
const cross = (a, b) => [f32(a[1] * b[2] - a[2] * b[1]), f32(a[2] * b[0] - a[0] * b[2]), f32(a[0] * b[1] - a[1] * b[0])];

// 0x33af2: regular grid of texture coordinates centred on the texture, scale 2048/zoom, third component (b << 8) + 0x1000
export function zoomGrid(V, zoom, b) {
  const s = f32(2048 / zoom);
  for (let r = 0, k = 0; r < 26; r++) for (let c = 0; c < 41; c++, k += 3) {
    V[k] = trunc((r + -12.5) * s + 32768); V[k + 1] = trunc((c - 20) * s + 32768); V[k + 2] = (b << 8) + 0x1000;
  }
}
// 0x28e88: clamp the grid's coordinates to the box (x0,y0)-(x1,y1) of the texture (in texels)
export function clampGrid(V, x0, y0, x1, y1) {
  x0 <<= 8; y0 <<= 8; x1 <<= 8; y1 <<= 8;
  for (let k = 0; k < 26 * 41 * 3; k += 3) {
    if (x0 > V[k + 1]) V[k + 1] = x0; if (x1 < V[k + 1]) V[k + 1] = x1;
    if (y0 > V[k]) V[k] = y0; if (y1 < V[k]) V[k] = y1;
  }
}

export class Embers {
  static entry = 0x33b7e;
  constructor(E) {
    this.cam = [0, 0, -5]; this.fwd = [0, 0, 1]; this.up = [0, 1, 0]; this.right = [1, 0, 0];
    this.t = 4; this.budget = 0; this.V = new Int32Array(26 * 41 * 3);
    E.poll();
    this.trail = [1, 2];                       // buffers 1 and 2: the trail and its next version, swapped every frame
    E.tex(1).fill(0, 0, 64000); E.tex(2).fill(0, 0, 64000);
    E.loadRaw('stoned.raw', E.tex(0), 320, 200, 256);
    E.fadeFromBlack(0); Object.assign(E.fade, { cur: 1, target: 0, step: f32(1 / 120) });
    E.loadFad('silent.fad');
    this.zoomRow = 0xa5f; this.zoom = f32(0.8);
    for (const [k, n] of [[3, 'krol1.raw'], [4, 'krol2.raw'], [5, 'krol3.raw']]) E.loadRaw(n, E.tex(k), 256, 256, 0, 0, 1);
  }
  step(E) {
    if (!(E.pos < 0xa7f)) { if (this.done) return false; this.done = true; E.invert = 0; E.back.fill(0, FB, FB + 64000); return false; }
    const back = E.back, t = this.t;
    back.fill(0, FB, FB + 64000);
    // three noise directions that move the points
    const N = [0, 1, 2].map(c => [noise(E, 10 * c + 0xb, f32(t * 0.4)), noise(E, 10 * c + 0x6e, f32(t * 0.3)), f32(noise(E, 10 * c + 0x37, f32(t * 0.5)) * 0.1)]);
    // camera: position on a noise path (radius 19.5), looking at a noise point 11 time units behind
    const s = f32(t * 0.4);
    const P = [noise(E, 0xb, s), noise(E, 0x15, s), noise(E, 0x1f, s)]; normalize(P);
    for (let i = 0; i < 3; i++) P[i] = f32(P[i] * 19.5);
    const s2 = f32(s + -11);
    const F = [0xb, 0x15, 0x1f].map((e, i) => f32(f32(noise(E, e, s2) * 2) - P[i])); normalize(F);
    const R = cross(this.up, F); normalize(R);
    const U = cross(F, R); normalize(U);
    this.cam = P; this.fwd = F; this.right = R; this.up = U;
    // points
    const dt = E.poll();
    this.t = f32(dt * 0.051 + this.t);
    this.budget += 4 * dt;
    let left = this.budget; const T = this.t;
    for (let r = 0; r < 25 && left > 0; r++) for (let c = 0; c < 25 && left > 0; c++) {
      const a = 2 * c, b = 3 * r; left--;
      const z = f32(noise(E, 0x29, f32(a * N[2][0] + b * N[2][1] + T * N[2][2])) * 9);
      const y = f32(noise(E, 0x47, f32(a * N[1][0] + b * N[1][1] + T * N[1][2])) * 9);
      const x = f32(noise(E, 0x17, f32(b * N[0][1] + a * N[0][0] + T * N[0][2])) * 9);
      const d = [f32(x - P[0]), f32(y - P[1]), f32(z - P[2])];
      const depth = f32(d[1] * F[1] + d[0] * F[0] + d[2] * F[2]);
      const cy = f32(d[1] * U[1] + d[0] * U[0] + d[2] * U[2]);
      const cx = f32(d[1] * R[1] + d[0] * R[0] + d[2] * R[2]);
      if (!(depth > 1)) continue;
      const k = 150 / depth, sx = trunc(k * 2 * cx + 160), sy = trunc(f32(k) * 1.2 * cy + 100);
      if (sx < 0 || sy < 0 || sx >= 316 || sy >= 196) continue;
      const o = FB + sy * W + sx;
      addDword(back, o, 0x050a0a05); addDword(back, o + W, 0x0a14140a); addDword(back, o + 2 * W, 0x0a14140a); addDword(back, o + 3 * W, 0x050a0a05);
    }
    // glow plane (the 200 rows below the frame) fed by the dots, blurred into the next trail
    const G = FB + 64000; glowAdd(back, G, back, FB, SAT127);
    const A = E.tex(this.trail[0]), B = E.tex(this.trail[1]);
    for (let i = 320; i < 0xf8c0; i++) B[i] = SAT255[((A[i - 1] + A[i + 1] + A[i - 320] + A[i + 320] + A[i] + A[i - 2] + A[i + 2]) >> 3) + back[G + i]];
    this.trail.reverse();
    // picture, trail through the colour table
    back.set(E.tex(0).subarray(0, 64000), FB);
    const fad = E.tex(7);
    tableBlend(back, FB, A, 0, fad, 0x3f, 16);
    // from row 0xa60: one zooming texture grid per music row (catching up), mapped into the old trail
    while (E.pos > this.zoomRow) {
      E.fade.force = 1; this.zoom = f32(this.zoom * 1.0051); this.zoomRow++;
      zoomGrid(this.V, f32(this.zoom * 1.3), E.pos - 0xa60); clampGrid(this.V, 0, 0, 256, 256);
    }
    if (E.pos >= 0xa60) {
      gridMap(E.tex(trunc(E.pos % 3 + 3) >> 2), A, 0, this.V, 25, 40);
      tableBlend(back, FB, A, 0, fad, 0x1f, 48);
    }
    E.present(back, FB, 200); return true;
  }
}
