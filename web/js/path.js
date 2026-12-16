// Camera paths (.fpl files): a count, then keys of 12 floats (position, then the camera's x, y and z axes), read by 0x228e0 into 0x11c0d8
// (count at 0x11f0d8), with the last key repeated three times after the end so the splines can run up to the count (callers clamp t to it).
import { f32, trunc } from './engine.js';
import { normalize, cross } from './vec.js';

// 0x228e0
export function loadPath(E, name) {
  const f = E.file(name), dv = new DataView(f.buffer, f.byteOffset, f.byteLength), n = dv.getInt32(0, true);
  const keys = new Float32Array(256 * 12);   // the original's key area (0x3000 bytes): at t = n the splines read key n+3 with weight 0
  for (let i = 0; i < n * 12; i++) keys[i] = dv.getFloat32(4 + 4 * i, true);
  for (let k = n; k < n + 3; k++) keys.copyWithin(12 * k, 12 * (n - 1), 12 * n);
  return { n, keys };
}

// key index and the powers of the fraction (float32 like the original's locals)
function segment(t) {
  let i = trunc(Math.floor(t)); const u = f32(t - i), u2 = f32(u * u), u3 = f32(u * u2);
  if (i < 0) i = 0;
  return { i, u, u2, u3 };
}

// 0x22a02(t, out): uniform cubic B-spline of the 12 components between keys i..i+3
export function pathBSpline(P, t, out) {
  const { i, u, u2, u3 } = segment(t);
  const a = u2 * 3, a32 = f32(a), b32 = f32(u * 3);
  const w0 = f32((a - u3 - b32 + 1) / 6), w1 = f32((u3 * 3 - u2 * 6 + 4) / 6), w2 = f32((u3 * -3 + a32 + b32 + 1) / 6), w3 = f32(u3 / 6);
  const K = P.keys, o = 12 * i;
  for (let k = 0; k < 12; k++) out[k] = f32(K[o + 12 + k] * w1 + K[o + k] * w0 + K[o + 24 + k] * w2 + K[o + 36 + k] * w3);
}

// 0x22b23(t, out): Catmull-Rom spline of the 12 components through keys i+1..i+2, then the axes made orthonormal again
// (z normalized, x = y cross z, y = z cross x)
export function pathCamera(P, t, out) {
  const { i, u, u2, u3 } = segment(t), K = P.keys, o = 12 * i;
  for (let k = 0; k < 12; k++) {
    const p0 = K[o + k], p1 = K[o + 12 + k], p2 = K[o + 24 + k], p3 = K[o + 36 + k];
    const p1x3 = p1 * 3, p1x3f = f32(p1x3);
    const a = f32((p1x3 - p0 - p2 * 3 + p3) / 6), b = f32((p0 - p1 * 2 + p2) * 0.5), c = f32((p0 * -2 - p1x3f + p2 * 6 - p3) / 6);
    out[k] = f32(a * u3 + b * u2 + c * u + p1);
  }
  const X = out.subarray(3, 6), Y = out.subarray(6, 9), Z = out.subarray(9, 12);
  normalize(Z); X.set(cross(Y, Z)); normalize(X); Y.set(cross(Z, X)); normalize(Y);
}
