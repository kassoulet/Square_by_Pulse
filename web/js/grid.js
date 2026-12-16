// The 41x26 vertex grid (global 0x12a544 in the original) used with the grid texture mapper gfx.js gridMap: 3 ints per vertex
// (texture coordinates in 8.8 fixed point, then a third value only some scenes use).  These routines fill or modify it.
import { f32, trunc, noise } from './engine.js';

export const COLS = 40, ROWS = 26;
export const newGrid = () => new Int32Array(3 * (COLS + 1) * ROWS);

// 0x28b7f: vertex (u, v) of every grid point from five noise curves of time t and the grid position
export function waveGrid(E, V, t, rows) {
  const n = (e, x) => noise(E, e, f32(x));   // the curves take a float argument
  for (let j = 0, k = 0; j < rows; j++) for (let i = 0; i <= COLS; i++, k += 3) {
    const s1 = f32(n(0x17, j * 0.4 + t) + n(0xb, i * 0.5 + t));
    const s2 = f32(n(0x48, (i + j) * 0.3 + t) + n(0x40, i * j * 0.008 + t * -2.35));
    V[k] = trunc(n(0x64, t - (s1 + s2) * 8) * 38400 + 32768);
    V[k + 1] = trunc(n(0xc8, (s1 - s2) * 8 + t * 1.24) * 38400 + 32768);
  }
}

// 0x28cfa: pull the grid toward the regular grid spanning (x0,y0)-(x1,y1) (texels): p = p*w + regular*(1-w)
export function blendGrid(V, w, x0, y0, x1, y1, rows) {
  const w1 = f32(1 - w); x0 <<= 8; y0 <<= 8; x1 <<= 8; y1 <<= 8;
  for (let r = 0, k = 0; r < rows; r++) {
    const gy = f32((y0 + trunc((y1 - y0) * r / (rows - 1))) * w1);
    for (let c = 0; c <= COLS; c++, k += 3) {
      const gx = x0 + trunc((x1 - x0) * c / COLS);
      V[k + 1] = trunc(gx * w1 + V[k + 1] * w);
      V[k] = trunc(V[k] * w + gy);
    }
  }
}
// 0x28dc5: the same with the two coordinates swapped on the way (v takes the old u), which turns the noise pattern by 90 degrees
export function blendGridSwap(V, w, x0, y0, x1, y1, rows) {
  const w1 = f32(1 - w); x0 <<= 8; y0 <<= 8; x1 <<= 8; y1 <<= 8;
  for (let r = 0, k = 0; r < rows; r++) {
    const gy = f32((y0 + trunc((y1 - y0) * r / (rows - 1))) * w1);
    for (let c = 0; c <= COLS; c++, k += 3) {
      const gx = x0 + trunc((x1 - x0) * c / COLS);
      V[k + 1] = trunc(gx * w1 + V[k] * w);
      V[k] = trunc(V[k + 1] * w + gy);
    }
  }
}

// 0x33af2: regular grid centred on the texture, scale 2048/zoom, third component (b << 8) + 0x1000
export function zoomGrid(V, zoom, b) {
  const s = f32(2048 / zoom);
  for (let r = 0, k = 0; r < ROWS; r++) for (let c = 0; c <= COLS; c++, k += 3) {
    V[k] = trunc((r + -12.5) * s + 32768); V[k + 1] = trunc((c - 20) * s + 32768); V[k + 2] = (b << 8) + 0x1000;
  }
}
// 0x28e88: clamp the grid: v (second coordinate) to [a, b], u (first) to [c, d] (texels)
export function clampGrid(V, a, c, b, d) {
  a <<= 8; b <<= 8; c <<= 8; d <<= 8;
  for (let k = 0; k < ROWS * (COLS + 1) * 3; k += 3) {
    if (a > V[k + 1]) V[k + 1] = a; if (b < V[k + 1]) V[k + 1] = b;
    if (c > V[k]) V[k] = c; if (d < V[k]) V[k] = d;
  }
}
