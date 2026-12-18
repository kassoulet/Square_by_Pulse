// The canyon of scene 0x243a9: a 64x64x32 density field made once at start-up (0x216c8, before the first scene), then turned into a
// triangle mesh by marching cubes (0x2242d).  Field layout: F[z * 4096 + y * 64 + x], z 0..31, y and x 0..63; 255 = solid rock.
import { MCUBE } from './data.js';
import { noise } from './engine.js';

// the C library rand() (0x3b6cb: the same LCG as the engine's) on its own seed; srand(0x678) at 0x21701
export function cRand(seed) {
  const R = { seed: seed >>> 0, rand() { this.seed = (Math.imul(this.seed, 0x41c64e6d) + 0x3039) >>> 0; return (this.seed >>> 16) & 0x7fff; } };
  return R;
}

// 0x215bc(x0, y0, z0, x1, y1, z1): a ball of random densities 0..127 (rand() & 0x7f, one draw per cell inside) centred in the box,
// squared radius = the box's squared diagonal / 12; only inner cells (1..62, 1..62, 1..30) are written
function blob(F, R, x0, y0, z0, x1, y1, z1) {
  const cx = Math.trunc((x0 + x1) / 2), cy = Math.trunc((y0 + y1) / 2), cz = Math.trunc((z0 + z1) / 2);
  const r2 = Math.trunc(((x1 - x0) ** 2 + (y1 - y0) ** 2 + (z1 - z0) ** 2) / 12);
  for (let z = z0; z < z1; z++) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (x < 1 || x >= 63 || y < 1 || y >= 63 || z < 1 || z >= 31) continue;
    if ((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2 < r2) F[z * 4096 + y * 64 + x] = R.rand() & 0x7f;
  }
}

// 0x216c8: the field.  A tube around the centre (density 128 - 80 cos(0.75 d), d = the distance to (32, 32, 16) with z counted 3 times
// over, mirrored into the 8 octants), 20 random balls, a random +-32 on every inner cell (bytes wrap), then 6 passes of a 7-point average
export function canyonField() {
  const R = cRand(0x678);
  let F = new Uint8Array(0x20000).fill(255), G;
  for (let z = 1; z < 16; z++) for (let y = 1; y < 32; y++) {
    const b = 3 * (z - 16) ** 2 + (y - 32) ** 2;
    for (let x = 1; x < 32; x++) {
      const v = Math.trunc(128 - Math.cos(Math.sqrt(b + (x - 32) ** 2) * 0.75) * 80) & 255;
      for (const zz of [z, 31 - z]) for (const yy of [y, 63 - y]) for (const xx of [x, 63 - x]) F[zz * 4096 + yy * 64 + xx] = v;
    }
  }
  for (let i = 0; i < 20; i++) {
    const x = R.rand() & 63, y = R.rand() & 63, z = R.rand() & 31, r = (R.rand() & 7) + 7;
    blob(F, R, x - r, y - r, z - r, x + r, y + r, z + r);
  }
  for (let z = 1; z < 31; z++) for (let y = 1; y < 63; y++) for (let x = 1; x < 63; x++) { const i = z * 4096 + y * 64 + x; F[i] = F[i] + (R.rand() & 63) - 32; }
  G = F.slice();
  for (let pass = 0; pass < 6; pass++) {
    for (let z = 1; z < 31; z++) for (let y = 1; y < 63; y++) for (let x = 1; x < 63; x++) {
      const i = z * 4096 + y * 64 + x;
      G[i] = Math.trunc((F[i - 1] + F[i + 1] + F[i - 64] + F[i + 64] + F[i - 4096] + F[i + 4096] + F[i]) / 7);
    }
    [F, G] = [G, F];
  }
  return F;
}

// ---- 0x2242d: the mesh.  Marching cubes over the 63x63x31 cells (x fastest, then y, then z), then the normals ----
// Vertices: pos (x, y, z) = 4 * (cell corner) - (128, 128, 64) + the edge crossing; u, v = texture coordinates from noise; nrm = the
// smoothed normal.  Faces: three vertex numbers.  Limits as the original: 50000 vertices, 100000 faces.

const fx = Math.fround;
// the 12 cube edges as (corner a, corner b, axis that moves, the fixed offsets of the other two axes (0 or 4));
// corner k = (x + (k >> 2 & 1), y + (k >> 1 & 1), z + (k & 1)): 0x11b080 + 4k in the original
const EDGES = [[0, 4, 0, 0, 0], [1, 5, 0, 0, 4], [2, 6, 0, 4, 0], [3, 7, 0, 4, 4], [0, 2, 1, 0, 0], [1, 3, 1, 0, 4],
  [4, 6, 1, 4, 0], [5, 7, 1, 4, 4], [0, 1, 2, 0, 0], [2, 3, 2, 0, 4], [4, 5, 2, 4, 0], [6, 7, 2, 4, 4]];

export function canyonMesh(E, F) {
  const pos = new Float32Array(3 * 50000), nrm = new Float32Array(3 * 50000), uv = new Float32Array(2 * 50000), next = new Int32Array(50000);
  const faces = new Int32Array(3 * 100000), head = new Int32Array(1024).fill(-1);
  let nv = 0, nf = 0;
  const O = new Float32Array(3);              // the edge crossing (0x11b0a0..a8): global, so an edge whose two corners are equal keeps the
  const c = new Float32Array(8), local = new Int32Array(12), p = new Float32Array(3);   // value its axis had from an earlier edge
  // 0x21a8c: the vertex at p: found by exact compare on its hash chain (0x21a60: (trunc(x) ^ trunc(y * z)) & 0x3ff), else a new one
  const vertex = () => {
    const h = (Math.trunc(p[0]) ^ fist(p[1] * p[2])) & 0x3ff;
    for (let v = head[h]; v >= 0; v = next[v]) if (pos[3 * v] === p[0] && pos[3 * v + 1] === p[1] && pos[3 * v + 2] === p[2]) return v;
    if (nv >= 50000) throw new Error('canyon: too many vertices');   // the original exits (0x3a21e)
    const v = nv++; pos.set(p, 3 * v); next[v] = head[h];
    const tx = fx(p[0] / 3), ty = fx(p[1] / 3), tz = fx(p[2] / 3);
    let s = fx(noise(E, 0, tx)); s = fx(noise(E, 10, ty) + s); uv[2 * v] = Math.trunc((noise(E, 20, tz) + s) * 50) + 128;
    s = fx(noise(E, 30, tx)); s = fx(noise(E, 40, ty) + s); uv[2 * v + 1] = Math.trunc((noise(E, 50, tz) + s) * 50) + 128;
    head[h] = v; return v;
  };
  for (let z = 0; z < 31; z++) for (let y = 0; y < 63; y++) for (let x = 0; x < 63; x++) {
    // 0x22021: the 8 corners as 120 - density (> 0 = inside the rock), the case number from their signs
    let m = 0;
    for (let k = 0; k < 8; k++) { c[k] = 120 - F[(z + (k & 1)) * 4096 + (y + (k >> 1 & 1)) * 64 + x + (k >> 2 & 1)]; if (c[k] > 0) m |= 1 << k; }
    const T = 38 * m;
    for (let i = 0; i < MCUBE[T]; i++) {
      const e = MCUBE[T + 1 + i], [a, b, ax, f1, f2] = EDGES[e];
      // 0x21cfc: the crossing on edge e: 4 a / (a - b) along its axis (not written when a = b), the other two axes fixed
      if (c[a] !== c[b]) O[ax] = c[a] * 4 / (c[a] - c[b]);
      O[ax === 0 ? 1 : 0] = f1; O[ax === 2 ? 1 : 2] = f2;
      for (let k = 0; k < 3; k++) if (O[k] < 0) O[k] = 0; else if (O[k] > 4) O[k] = 4;
      p[0] = x * 4 - 128 + O[0]; p[1] = y * 4 - 128 + O[1]; p[2] = z * 4 - 64 + O[2];
      local[e] = vertex();
    }
    for (let t = 0; t < MCUBE[T + 13]; t++) {   // 0x21c59: a face, unless two of its vertices are the same
      const a = local[MCUBE[T + 14 + 3 * t]], b = local[MCUBE[T + 15 + 3 * t]], d = local[MCUBE[T + 16 + 3 * t]];
      if (a === b || a === d || b === d) continue;
      if (nf >= 100000) throw new Error('canyon: too many faces');
      faces[3 * nf] = a; faces[3 * nf + 1] = b; faces[3 * nf + 2] = d; nf++;
    }
  }
  // the normals: each face's (v0 - v1) x (v2 - v1), normalised, added to its three vertices; then every vertex normal normalised
  const A = new Float32Array(3), B = new Float32Array(3), N = new Float32Array(3);
  const unit = (V, vx, vy, vz) => {           // f32 components, length over y, x, z (the original's order), (1, 0, 0) for a zero vector
    V[0] = vx; V[1] = vy; V[2] = vz;
    const l = fx(Math.sqrt(V[1] * V[1] + V[0] * V[0] + V[2] * V[2]));
    if (l === 0) { V[0] = 1; V[1] = 0; V[2] = 0; return; }
    const r = fx(1 / l); V[0] = V[0] * r; V[1] = V[1] * r; V[2] = V[2] * r;
  };
  for (let f = 0; f < nf; f++) {
    const i0 = 3 * faces[3 * f], i1 = 3 * faces[3 * f + 1], i2 = 3 * faces[3 * f + 2];
    unit(A, pos[i0] - pos[i1], pos[i0 + 1] - pos[i1 + 1], pos[i0 + 2] - pos[i1 + 2]);
    unit(B, pos[i2] - pos[i1], pos[i2 + 1] - pos[i1 + 1], pos[i2 + 2] - pos[i1 + 2]);
    unit(N, A[1] * B[2] - A[2] * B[1], A[2] * B[0] - A[0] * B[2], A[0] * B[1] - A[1] * B[0]);
    for (const i of [i0, i1, i2]) { nrm[i] += N[0]; nrm[i + 1] += N[1]; nrm[i + 2] += N[2]; }
  }
  for (let v = 0; v < nv; v++) { const i = 3 * v; unit(A, nrm[i], nrm[i + 1], nrm[i + 2]); nrm.set(A, i); }
  return { nv, nf, pos: pos.subarray(0, 3 * nv), nrm: nrm.subarray(0, 3 * nv), uv: uv.subarray(0, 2 * nv), faces: faces.subarray(0, 3 * nf) };
}
// fistp of a truncated value: int32, 0x80000000 when out of range
const fist = v => (v >= -2147483648 && v < 2147483648) ? Math.trunc(v) : -2147483648;
