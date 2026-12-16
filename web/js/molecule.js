// The molecule objects of scene 0x1faa1 (ball-and-stick models: data\*.mol, plus a generated ring).  An object (0x58 bytes in the
// original) has a 0x20-byte header (atom count, bond count, then a bounding box: min xyz, max xyz), an orientation (3 rows of 3 floats,
// object+0x28) and a position (object+0x4c); its atoms are 11 dwords each (0x2c bytes) and its bonds two atom indices each.
import { f32, trunc, noise } from './engine.js';

export const ATOM = 11;   // dwords per atom: x y z, size, colour (raw), camera x y z, screen x y (ints), 200/z
export const A_X = 0, A_SIZE = 3, A_COL = 4, A_CX = 5, A_SX = 8, A_SY = 9, A_INV = 10;

function newMol(n, nb) {
  const buf = new ArrayBuffer(4 * ATOM * n);
  return { n, nb, head: new Int32Array(8), af: new Float32Array(buf), ai: new Int32Array(buf), bonds: new Int32Array(2 * nb),
    M: new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]), pos: new Float32Array(3) };
}

// 0x1e09c: load a .mol file: the header, then 20 bytes per atom (x y z, a size the loader replaces by 1.0, a colour), then the bonds
export function loadMol(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = dv.getInt32(0, true), nb = dv.getInt32(4, true), o = newMol(n, nb);
  for (let i = 0; i < 8; i++) o.head[i] = dv.getInt32(4 * i, true);
  let p = 0x20;
  for (let i = 0; i < n; i++, p += 20) for (let k = 0; k < 5; k++) o.ai[ATOM * i + k] = dv.getInt32(p + 4 * k, true);
  for (let i = 0; i < n; i++) o.af[ATOM * i + A_SIZE] = 1;
  for (let i = 0; i < 2 * nb; i++, p += 4) o.bonds[i] = dv.getInt32(p, true);
  return o;
}

// 0x1e1bf: a copy (header, orientation, position, atoms, bonds)
export function copyMol(s) {
  const o = newMol(s.n, s.nb);
  o.head.set(s.head); o.ai.set(s.ai); o.bonds.set(s.bonds); o.M.set(s.M); o.pos.set(s.pos);
  return o;
}

// 0x1e427: the generated wheel: 8 atoms, 7 bonds (i+1, 0) = spokes from the centre atom 0 to the others, bounding box (-1,-1,0)-(1,1,0),
// shaped by ringShape(o, 0)
export function newRing(E) {
  const o = newMol(8, 7);
  o.head[0] = 8; o.head[1] = 7;
  new Float32Array(o.head.buffer).set([-1, -1, 0, 1, 1, 0], 2);
  for (let i = 0; i < 7; i++) { o.bonds[2 * i] = i + 1; o.bonds[2 * i + 1] = 0; }
  ringShape(E, o, 0);
  return o;
}

// 0x1e32b: atom 0 (size 2) at the centre, the others around it at angle steps 2pi/(n-1) from a noise-driven start, radius
// 2 (1.7 + noise(5i, t)); z = 0
export function ringShape(E, o, t) {
  const A = o.af;
  A[0] = 0; A[1] = 0; A[2] = 0; A[A_SIZE] = 2;
  let ang = f32(noise(E, 0x17, t) * 0.5);
  for (let i = 1; i < o.n; i++) {
    const r = f32((noise(E, 5 * i, t) + 1.7) * 2);
    ang = f32(6.28318530986 / (o.n - 1) + ang);
    const k = ATOM * i; A[k + A_SIZE] = 1;
    A[k] = f32(Math.sin(ang) * r); A[k + 1] = f32(Math.cos(ang) * r); A[k + 2] = 0;
  }
}

// 0x1e55b: to the camera (cam: position, then 3 rows) and the screen.  C = camera rows times the orientation, d = position - camera,
// T = d in camera axes; each atom: camera coordinates C a + T; when z > 1.4, screen x, y = 200 x / z + 160, 200 y / z + 100.
export function transformMol(o, camPos, camRows) {
  const R = camRows, M = o.M, C = new Float32Array(9);
  for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) C[3 * k + j] = f32(R[3 * k] * M[j] + R[3 * k + 1] * M[3 + j] + R[3 * k + 2] * M[6 + j]);
  const d0 = f32(o.pos[0] - camPos[0]), d1 = f32(o.pos[1] - camPos[1]), d2 = f32(o.pos[2] - camPos[2]);
  const T = [0, 1, 2].map(k => f32(d1 * R[3 * k + 1] + d0 * R[3 * k] + d2 * R[3 * k + 2]));
  const A = o.af, I = o.ai;
  for (let i = 0, a = 0; i < o.n; i++, a += ATOM) {
    const x = A[a], y = A[a + 1], z = A[a + 2];
    const cz = f32(y * C[7] + x * C[6] + z * C[8]), cy = f32(y * C[4] + x * C[3] + z * C[5]), cx = f32(y * C[1] + x * C[0] + z * C[2]);
    A[a + A_CX] = f32(cx + T[0]); A[a + A_CX + 1] = f32(cy + T[1]); A[a + A_CX + 2] = f32(cz + T[2]);
    if (!(I[a + A_CX + 2] > 0x3fb33333)) { I[a + A_SX] = 0; I[a + A_SY] = 0; continue; }   // z <= 1.4 (an integer compare of the bits)
    const inv = f32(200 / A[a + A_CX + 2]); A[a + A_INV] = inv;
    I[a + A_SX] = trunc(inv * A[a + A_CX] + 160); I[a + A_SY] = trunc(inv * A[a + A_CX + 1] + 100);
  }
}
