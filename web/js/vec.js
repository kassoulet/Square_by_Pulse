// 3-vectors as the demo's C++ vector class computes them: float32 components, x87 at 53-bit precision (= JS doubles), a float32 store after each operation.
import { f32, sqrt } from './engine.js';

// length, 1/length, three products; a zero length (also sqrt of a negative or NaN sum, which the Watcom wrapper returns as 0) gives (1,0,0)
export function normalize(v) {
  const len = f32(sqrt(v[1] * v[1] + v[0] * v[0] + v[2] * v[2]));
  if (len === 0) { v[0] = 1; v[1] = 0; v[2] = 0; return; }
  const inv = f32(1 / len); v[0] = f32(v[0] * inv); v[1] = f32(v[1] * inv); v[2] = f32(v[2] * inv);
}
export const cross = (a, b) => [f32(a[1] * b[2] - a[2] * b[1]), f32(a[2] * b[0] - a[0] * b[2]), f32(a[0] * b[1] - a[1] * b[0])];
// dot product in the order the compiler emits it: (y*y' + x*x') + z*z'
export const dot = (a, b) => a[1] * b[1] + a[0] * b[0] + a[2] * b[2];
