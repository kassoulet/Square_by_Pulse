// The planet of scene 0x305f7 (scenes/planet.js): its sphere mesh, the camera-space projection and drawing of it, the rotating ray grid
// that maps the sky texture, and the plasma that textures the planet (a grid warped by four sine pairs).
import { f32, trunc, sqrt, SAT127 } from './engine.js';
import { triSetup, flatFill, texGouraud, clipLine } from './raster.js';

const PI = 3.14159265493;   // the constant the code uses for pi (0x101cd1)
// x87 fistp after __CHP (0x3b700): truncation, and the "integer indefinite" 0x80000000 when out of range
const fist = v => (v > -2147483649 && v < 2147483648) ? Math.trunc(v) : -0x80000000;
const bits = new Int32Array(1), fbits = new Float32Array(bits.buffer);
const asInt = x => { fbits[0] = x; return bits[0]; };   // a float compared as a signed integer (cmp DWORD, imm)
const NEAR = 0x3ecccccd;                                 // 0.4f: vertices nearer than this are not projected

export const NV = 0x3e2, NF = 0x7c0, NFLAT = 928;

// 0x2f7d7 (start-up precalculation): a sphere of radius 4: poles (0,0,-4) and (0,0,4), 31 rings of 32 vertices.  Each vertex has a
// texture record: u, v = its x, y * 30 + 128 (a planar projection seen down the z axis) and a brightness, 16 on the first 15 rings,
// then 3 (ring - 14) + 30 up to 50.  Faces: a fan around each pole and two triangles per quad between rings; the first 928 faces
// (the pole -4 fan and 14 rows of quads, the dark half) come first.  (The routine also computes face and vertex normals, 0x2cff2,
// which this scene never reads: not ported.)
export function planetMesh() {
  const V = new Float32Array(NV * 3), tu = new Int32Array(NV), tv = new Int32Array(NV), tc = new Int32Array(NV), fv = new Int32Array(NF * 3);
  V[2] = -4; tu[0] = tv[0] = 0x80; tc[0] = 0x10;
  V[5] = 4; tu[1] = tv[1] = 0x80; tc[1] = 0x32;
  let k = 2;
  for (let i = 1; i < 32; i++) {
    const a = i * PI * 0.03125, r = f32(Math.sin(a) * 4), z = f32(-Math.cos(a) * 4);
    let c = 3 * (i - 14) + 30; if (c > 50) c = 50; if (i <= 15) c = 16;
    for (let j = 0; j < 32; j++, k++) {
      const b = j * PI * 2 * 0.03125, y = f32(Math.cos(b) * r), x = f32(Math.sin(b) * -r);
      V[3 * k] = x; V[3 * k + 1] = y; V[3 * k + 2] = z;
      tu[k] = trunc(x * f32(120) * f32(0.25) + 128); tv[k] = trunc(y * f32(120) * f32(0.25) + 128); tc[k] = c;
    }
  }
  let f = 0; const face = (a, b, c) => { fv[f++] = a; fv[f++] = b; fv[f++] = c; };
  for (let j = 0; j < 32; j++) face(0, j + 2, (j + 1) % 32 + 2);
  for (let r = 0; r < 30; r++) for (let j = 0; j < 32; j++) {
    const A = r * 32 + 2 + j, B = r * 32 + 34 + j, C = r * 32 + 34 + (j + 1) % 32, D = r * 32 + 2 + (j + 1) % 32;
    face(A, B, C); face(C, D, A);
  }
  for (let j = 0; j < 32; j++) face(1, (j + 1) % 32 + 962, j + 962);
  return { V, tu, tv, tc, fv, C: new Float32Array(NV * 3), sx: new Int32Array(NV), sy: new Int32Array(NV) };
}

// 0x2fc95: the planet.  Every vertex into camera space (cam = position, then the rows of the camera matrix) and onto the screen
// (230/z around (160,100)) if it is farther than 0.4.  The dark-half faces are filled flat in colour F[0], the others textured with the
// plasma (tex) and shaded by their brightness through F; with a line intensity I, every face with all corners in front also gets its
// three edges as antialiased lines in the plane at loff (the dark half even when it faces away).
export function drawPlanet(back, off, loff, M, cam, tex, F, I, lut) {
  const { V, C, sx, sy, fv, tu, tv, tc } = M;
  for (let i = 0; i < NV; i++) {
    const dx = f32(V[3 * i] - cam[0]), dy = f32(V[3 * i + 1] - cam[1]), dz = f32(V[3 * i + 2] - cam[2]);
    const cz = f32(dy * cam[10] + dx * cam[9] + dz * cam[11]), cy = f32(dy * cam[7] + dx * cam[6] + dz * cam[8]), cx = f32(dy * cam[4] + dx * cam[3] + dz * cam[5]);
    C[3 * i] = cx; C[3 * i + 1] = cy; C[3 * i + 2] = cz;
    if (asInt(cz) > NEAR) { const q = 230 / cz; sx[i] = fist(q * cx + 160); sy[i] = fist(f32(q) * cy + 100); }   // x from the unrounded quotient (fst), y from its float
    else sx[i] = sy[i] = 0;
  }
  const p = new Int32Array(6), attr = new Int32Array(9);
  for (let f = 0; f < NF; f++) {
    const a = fv[3 * f], b = fv[3 * f + 1], c = fv[3 * f + 2];
    if (!(asInt(C[3 * a + 2]) > NEAR && asInt(C[3 * b + 2]) > NEAR && asInt(C[3 * c + 2]) > NEAR)) continue;
    p[0] = sx[a]; p[1] = sy[a]; p[2] = sx[b]; p[3] = sy[b]; p[4] = sx[c]; p[5] = sy[c];
    if (f < NFLAT) { if (triSetup(p) > 0) flatFill(back, off, F[0]); }
    else {
      if (!(triSetup(p) > 0)) continue;
      attr.set([tc[a], tc[b], tc[c], tu[a], tu[b], tu[c], tv[a], tv[b], tv[c]]);
      texGouraud(back, off, attr, p, tex, F);
    }
    if (I) {
      clipLine(back, loff, p[0], p[1], p[2], p[3], lut, I, SAT127);
      clipLine(back, loff, p[4], p[5], p[2], p[3], lut, I, SAT127);
      clipLine(back, loff, p[0], p[1], p[4], p[5], lut, I, SAT127);
    }
  }
}

// 0x2c7ac(a, b, out): the rotation matrix [ca cb, sa, -ca sb;  -sa cb, ca, sa sb;  sb, 0, cb] (sines and cosines rounded to floats)
export function rotMatrix(a, b, out) {
  const sa = f32(Math.sin(a)), ca = f32(Math.cos(a)), sb = f32(Math.sin(b)), cb = f32(Math.cos(b));
  out[0] = f32(ca * cb); out[1] = sa; out[2] = f32(-ca * sb);
  out[3] = f32(-sa * cb); out[4] = ca; out[5] = f32(sa * sb);
  out[6] = sb; out[7] = 0; out[8] = cb;
}

// 0x2ccc6(M, s, shift, g): texture coordinates of the 41x26 grid (0x12a544) for the sky: a ray through each grid point of a plane in
// front of the eye (s along row 2 of M, the grid spanning rows 0 and 1), scaled to length g * 32768: u = x + 32768 + shift, v = y + 32768
export function rayGrid(G, M, s, shift, g) {
  const d = [0, 1, 2].map(k => f32(s * M[6 + k] - M[k] * 20.5 - M[3 + k] * f32(13)));
  const len = f32(g * 32768);
  for (let row = 0, o = 0; row < 26; row++) {
    for (let col = 0; col < 41; col++, o += 3) {
      const q = f32(len / sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]));
      G[o] = fist(d[0] * q + 32768 + shift); G[o + 1] = fist(d[1] * q + 32768);
      for (let k = 0; k < 3; k++) d[k] = f32(d[k] + M[k]);
    }
    for (let k = 0; k < 3; k++) d[k] = f32(M[3 + k] - M[k] * f32(41) + d[k]);
  }
}

// 0x3028f: eight blocks of 16 floats (0x131b18; the scene uses four): [1..7] = random in [-1, 1), [0] = 20 / (1 + |[1] + .. + [8]|).
// [8] is never written (0 in the data segment) but read by both routines.
export function waveInit(E) {
  const W = new Float32Array(8 * 16);
  for (let c = 0; c < 8; c++) {
    for (let k = 1; k < 8; k++) W[16 * c + k] = f32((E.rand() * f32(2 ** -15) + f32(-0.5)) * f32(2));
    let s = 0; for (let k = 1; k <= 8; k++) s += W[16 * c + k];
    W[16 * c] = f32(20 / (Math.abs(s) + 1));
  }
  return W;
}

// 0x30320(t): the plasma grid: 33x33 vertices (x, y = index - 16.5), u = 20x + 128 + t + sum of four B0 (sin(B1 x + B2 t) + cos(B3 y + B4 t)),
// v = 20y + 128 - 30t + the same with B5..B8, in 8.8 fixed point; then the grid maps buffer 1 into the 256x256 texture (0x2bcfc)
export function plasmaGrid(G, W, t) {
  for (let i = 0, o = 0; i < 33; i++) for (let j = 0; j < 33; j++, o += 3) {
    const x = f32(i + f32(-16.5)), y = f32(j + f32(-16.5));
    let a = f32(x * 20 + 128 + t), b = f32(f32(y * 20) + 128 - t * 30);
    for (let k = 0; k < 4; k++) {
      const B = 16 * k;
      a = f32((Math.sin(W[B + 1] * x + W[B + 2] * t) + Math.cos(W[B + 3] * y + W[B + 4] * t)) * W[B] + a);
      b = f32((Math.sin(W[B + 5] * x + W[B + 6] * t) + Math.cos(W[B + 7] * y + W[B + 8] * t)) * W[B] + b);
    }
    G[o] = fist(a * 256); G[o + 1] = fist(b * 256);
  }
}

// 0x30030(cam, s): the planet mesh as a wireframe, squashed by s along y: every vertex into camera space and onto the screen if farther
// than 0.5 (a double compare here), then the three edges of every front-facing face with all corners in front as AA lines of intensity I
export function drawPlanetWire(dst, off, M, cam, s, I, lut) {
  const { V, C, sx, sy, fv } = M;
  for (let i = 0; i < NV; i++) {
    const y = f32(V[3 * i + 1] * s);
    const dx = f32(V[3 * i] - cam[0]), dy = f32(y - cam[1]), dz = f32(V[3 * i + 2] - cam[2]);
    const cz = f32(dy * cam[10] + dx * cam[9] + dz * cam[11]), cy = f32(dy * cam[7] + dx * cam[6] + dz * cam[8]), cx = f32(dy * cam[4] + dx * cam[3] + dz * cam[5]);
    C[3 * i] = cx; C[3 * i + 1] = cy; C[3 * i + 2] = cz;
    if (cz > 0.5) { const q = 230 / cz; sx[i] = fist(q * cx + 160); sy[i] = fist(f32(q) * cy + 100); }
    else sx[i] = sy[i] = 0;
  }
  const p = new Int32Array(6);
  for (let f = 0; f < NF; f++) {
    const a = fv[3 * f], b = fv[3 * f + 1], c = fv[3 * f + 2];
    if (!(C[3 * a + 2] > 0.5 && C[3 * b + 2] > 0.5 && C[3 * c + 2] > 0.5)) continue;
    p[0] = sx[a]; p[1] = sy[a]; p[2] = sx[b]; p[3] = sy[b]; p[4] = sx[c]; p[5] = sy[c];
    if (!(triSetup(p) > 0)) continue;
    clipLine(dst, off, p[0], p[1], p[2], p[3], lut, I, SAT127);
    clipLine(dst, off, p[4], p[5], p[2], p[3], lut, I, SAT127);
    clipLine(dst, off, p[0], p[1], p[4], p[5], lut, I, SAT127);
  }
}
