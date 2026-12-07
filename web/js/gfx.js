// Drawing routines shared by several scenes.
import { W, rint, trunc } from './engine.js';

const P40 = 2 ** 40, P32 = 2 ** 32, P24 = 2 ** 24;

// 0x2bb83 / 0x2bcfc: grid texture mapper.  V = vertex grid (Int32Array, 3 ints per vertex: u, v, unused), cols+1 vertices per grid row;
// every grid cell is an 8x8 pixel block whose texture coordinates are interpolated bilinearly from its four corners.
// u and v are 8.8 fixed point; the texel is tex[(u>>8 & 255) << 8 | (v>>8 & 255)] (a 256x256 texture).
// The asm keeps both coordinates in one 40-bit register X = v * 2^24 + 0x800000 + u (u in the low 24 bits with a bias, v in the top 16)
// and adds both steps with one add/adc pair, so steps wrap modulo 2^40 exactly like that register; that is reproduced here with doubles.
export function gridMap(tex, dst, off, V, rows, cols, stride = W) {
  const vr = 3 * (cols + 1), step40 = (du, dv) => { let s = du + (dv & 0xffff) * P24; s %= P40; return s < 0 ? s + P40 : s; };
  for (let by = 0; by < rows; by++) for (let bx = 0; bx < cols; bx++) {
    const a = 3 * (by * (cols + 1) + bx), b = a + 3, c = a + vr, d = c + 3;
    const du = (V[b] - V[a]) | 0, dv = (V[b + 1] - V[a + 1]) | 0;                   // along the top edge
    const ddu = ((V[d] - V[c]) | 0) - du | 0, ddv = ((V[d + 1] - V[c + 1]) | 0) - dv | 0;   // change of the row step from top to bottom
    let px = step40(du >> 3, dv >> 3);                                                   // per pixel
    const pxStep = step40(ddu >> 6, ddv >> 6);                                           // added to px after each row
    const row = step40(((V[c] - V[a]) | 0) >> 3, ((V[c + 1] - V[a + 1]) | 0) >> 3);     // per row, down the left edge
    let X0 = (V[a + 1] & 0xffff) * P24 + 0x800000 + (V[a] & 0xffff);
    let o = off + by * 8 * stride + bx * 8;
    for (let y = 0; y < 8; y++, o += stride) {
      let X = X0;
      for (let x = 0; x < 8; x++) {
        dst[o + x] = tex[(X & 0xff00) | (Math.floor(X / P32) & 255)];
        X += px; if (X >= P40) X -= P40;
      }
      X0 += row; if (X0 >= P40) X0 -= P40;
      px += pxStep; if (px >= P40) px -= P40;
    }
  }
}

// 0x2a8e8 + the code it generates at 0x58000: radial zoom blur, in place.  Every pixel gets T[bilinear sample at (x,y) + (x-cx, y-cy)*k]
// added with saturation, T[i] = round(i*gain).  The order matters (in place): from row cy upward, the columns left of cx (right to left) of
// every row, then the columns from cx rightward; then the same from row cy+1 downward.
const WT = new Uint8Array(64 * 512);   // weight table: WT[f][d] = d*f/64 (d = -256..255, low byte)
for (let f = 0; f < 64; f++) for (let d = -256; d < 256; d++) WT[f * 512 + 256 + d] = trunc(d * f / 64) & 255;
export function zoomBlur(buf, off, cx, cy, gain, k) {
  const tx = new Int32Array(320), ty = new Int32Array(200), T = new Uint8Array(256);
  for (let x = 0; x < 320; x++) tx[x] = trunc((x - cx) * 64 * k);
  for (let y = 0; y < 200; y++) ty[y] = trunc((y - cy) * 64 * k);
  let acc = 0; for (let i = 0; i < 256; i++) { T[i] = rint(acc) & 255; acc += gain; }
  let px = trunc(cx), py = trunc(cy); px = px < 0 ? 0 : px > 319 ? 319 : px; py = py < 0 ? 0 : py > 199 ? 199 : py;
  const pix = i => buf[i] ?? 0;
  const one = (x, y) => {
    const fy = (ty[y] & 63) * 512 + 256, fx = (tx[x] & 63) * 512 + 256, o = off + ((ty[y] >> 6) + y) * W + x + (tx[x] >> 6);
    const a = pix(o), b = pix(o + W), c = pix(o + 1), d = pix(o + W + 1);
    const v1 = (a + WT[fy + b - a]) & 255, v2 = (c + WT[fy + d - c]) & 255, v = (v1 + WT[fx + v2 - v1]) & 255;
    const i = off + y * W + x, s = buf[i] + T[v]; buf[i] = s > 255 ? 255 : s;
  };
  for (const [y0, dir] of [[py, -1], [py + 1, 1]]) {
    for (let y = y0; y >= 0 && y < 200; y += dir) for (let x = px - 1; x >= 0; x--) one(x, y);
    for (let y = y0; y >= 0 && y < 200; y += dir) for (let x = px; x < 320; x++) one(x, y);
  }
}

// 0x2c475 / 0x2c4c0: blend a 320x200 picture into dst through a 256x256 colour table T (a .fad table in buffer 7):
// dst = T[((src >> 2) & mask) + row0][dst], mask 0x3f / row0 16 (0x2c475) or mask 0x1f / row0 48 (0x2c4c0)
export function tableBlend(dst, doff, src, soff, T, mask, row0) {
  for (let i = 0; i < 64000; i++) dst[doff + i] = T[((((src[soff + i] >> 2) & mask) + row0) << 8) | dst[doff + i]];
}

// 0x31c86: dst = SAT127[((dst >> 2) & 31) + src], computed four bytes at a time with one 32-bit add, so a byte's overflow carries into the next byte's sum
export function glowAdd(dst, doff, src, soff, SAT) {
  for (let i = 0; i < 64000; i += 4) {
    let c = 0;
    for (let k = 0; k < 4; k++) { const v = ((dst[doff + i + k] >> 2) & 31) + src[soff + i + k] + c; c = v >> 8; dst[doff + i + k] = SAT[v & 255]; }
  }
}

// x86 'add dword [p], v' on a byte buffer (little endian, carries between the bytes, the last carry is lost)
export function addDword(buf, p, v) {
  let c = 0; for (let k = 0; k < 4; k++, v >>>= 8) { const s = buf[p + k] + (v & 255) + c; buf[p + k] = s & 255; c = s >> 8; }
}
