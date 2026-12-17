// Drawing routines shared by several scenes.
import { W, rint, trunc, f32 } from './engine.js';

const P40 = 2 ** 40, P32 = 2 ** 32, P24 = 2 ** 24;

// 0x2bb83 / 0x2bcfc: grid texture mapper.  V = vertex grid (Int32Array, 3 ints per vertex: u, v, unused), cols+1 vertices per grid row;
// every grid cell is an 8x8 pixel block whose texture coordinates are interpolated bilinearly from its four corners.
// u and v are 8.8 fixed point; the texel is tex[(u>>8 & 255) << 8 | (v>>8 & 255)] (a 256x256 texture).
// The asm keeps both coordinates in one 40-bit register X = v * 2^24 + 0x800000 + u (u in the low 24 bits with a bias, v in the top 16)
// and adds both steps with one add/adc pair, so steps wrap modulo 2^40 exactly like that register; that is reproduced here with doubles.
// hs = log2 of the block height: 3 (8x8 blocks, 0x2bb83 / 0x2bcfc) or 4 (8x16 blocks, 0x2be75: 30 block rows = 480 lines)
export function gridMap(tex, dst, off, V, rows, cols, stride = W, hs = 3) {
  const vr = 3 * (cols + 1), step40 = (du, dv) => { let s = du + (dv & 0xffff) * P24; s %= P40; return s < 0 ? s + P40 : s; };
  for (let by = 0; by < rows; by++) for (let bx = 0; bx < cols; bx++) {
    const a = 3 * (by * (cols + 1) + bx), b = a + 3, c = a + vr, d = c + 3;
    const du = (V[b] - V[a]) | 0, dv = (V[b + 1] - V[a + 1]) | 0;                   // along the top edge
    const ddu = ((V[d] - V[c]) | 0) - du | 0, ddv = ((V[d + 1] - V[c + 1]) | 0) - dv | 0;   // change of the row step from top to bottom
    let px = step40(du >> 3, dv >> 3);                                                   // per pixel
    const pxStep = step40(ddu >> (3 + hs), ddv >> (3 + hs));                             // added to px after each row
    const row = step40(((V[c] - V[a]) | 0) >> hs, ((V[c + 1] - V[a + 1]) | 0) >> hs);   // per row, down the left edge
    let X0 = (V[a + 1] & 0xffff) * P24 + 0x800000 + (V[a] & 0xffff);
    let o = off + (by << hs) * stride + bx * 8;
    for (let y = 0; y < 1 << hs; y++, o += stride) {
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

// 0x2c25b: scaled sprite.  The tex (tw x th) is stretched onto the screen rectangle x0..x1, y0..y1 (clipped to 320x200) and added:
// dst = SAT127[(ramp[texel] + dst) & 255], ramp[i] = brightness * i / 256 (8.8 accumulator, capped).  16.16 steps, column offsets precomputed.
export function scaledSprite(dst, doff, x0, y0, x1, y1, tex, toff, tw, th, bright, SAT) {
  const ramp = new Uint8Array(256); let a = 0;
  for (let i = 0; i < 256; i++) { ramp[i] = (a >>> 8) & 255; a = (a + bright) >>> 0; if (a >= 0x8000) a = 0x7fff; }
  if (x0 >= 320 || x1 <= 0 || y0 >= 200 || y1 <= 0) return;
  let w = (x1 - x0) | 0, h = (y1 - y0) | 0; if (w <= 0 || h <= 0) return;
  const dx = Math.floor((Math.imul(0x10000, tw) >>> 0) / (w >>> 0)), dy = Math.floor((Math.imul(0x10000, th) >>> 0) / (h >>> 0));
  let xs = 0, ys = 0, X1 = x0 + w, Y1 = y0 + h;
  if (x0 < 0) { xs = -Math.imul(x0, dx) | 0; x0 = 0; } if (X1 > 320) X1 = 320;
  if (y0 < 0) { ys = -Math.imul(y0, dy) | 0; y0 = 0; } if (Y1 > 200) Y1 = 200;
  w = X1 - x0; h = Y1 - y0; if (w <= 0 || h <= 0) return;
  const col = new Int32Array(w); for (let i = 0, e = xs; i < w; i++) { col[i] = e >> 16; e = ((e & 0xffff) + dx) | 0; }
  for (let r = 0, yy = ys, o = doff + x0 + y0 * 320; r < h; r++, o += 320) {
    let t = toff + Math.imul(yy >>> 16, tw) | 0; yy = (yy + dy) | 0;
    for (let i = 0; i < w; i++) { t = (t + col[i]) | 0; dst[o + i] = SAT[(ramp[tex[t]] + dst[o + i]) & 255]; }
  }
}

// 0x26673: integral image of a 320-wide picture (32-bit sums of everything above and to the left, inclusive)
export function integral(I, src, rows) {
  for (let y = 0, k = 0; y < rows; y++) { let s = 0; for (let x = 0; x < 320; x++, k++) { s = (s + src[k]) | 0; I[k] = y ? (s + I[k - 320]) | 0 : s; } }
}
// 0x26493: box blur from an integral image: box of rx+r2x by ry+r2y around each pixel, scaled by gain/area through a 8192-entry table.
// The borders keep the original's pointer arithmetic (the left border subtracts column 0, the right one stays on column 319).
export function boxBlur(dst, I, rx, ry, r2x, r2y, gain, rows, fromTop) {
  if (gain <= 0) { dst.fill(0, 0, rows * 320); return; }
  let area = Math.imul(r2x + rx, r2y + ry), s = 0; while ((area >> s) > 32) s++;
  const T = new Uint8Array(0x2000), step = ((gain << 8 << s) / area) | 0;
  let acc = 0; if (fromTop) acc = (0x400000 - Math.imul((area << 6) >> s, step)) | 0;
  for (let i = 0; i < 0x2000; i++) { if (acc < 0) acc = 0; if (acc > 0xffffff) acc = 0xffffff; T[i] = (acc >> 16) & 255; acc = (acc + step) | 0; }
  for (let y = 0, o = 0; y < rows; y++) {
    const top = Math.max(y - ry, 0) * 320, bot = Math.min(y + r2y, rows - 1) * 320;
    let tl = top, bl = bot, tr = top + r2x, br = bot + r2x, x = 0;
    const box = () => T[((I[tl] + I[br] - I[tr] - I[bl]) | 0) >> s];
    for (; x < rx; x++, tr++, br++) dst[o++] = box();
    for (; 0x13f - r2x > x; x++, tl++, bl++, tr++, br++) dst[o++] = box();
    for (; x < 320; x++, tl++, bl++) dst[o++] = box();
  }
}

// 0x2bac6: horizontal box blur of a byte picture, `width` taps centred on each pixel, then a brightness table (gain step per unit of sum);
// rows x (4*quads) pixels, source stride sstride, destination stride dstride (set by self-modifying code, 0x2bb7d)
export function rowBlur(dst, doff, src, soff, sstride, dstride, width, rows, quads, T, n, step) {
  for (let i = 0, a = 0; i < n; i++) { T[i] = (a >> 16) & 255; a += step; if (a >= 0x1000000) a = 0xffffff; }
  for (let r = 0; r < rows; r++) {
    let p = soff + r * sstride - (width >> 1), sum = 0;
    for (let k = 0; k < width; k++) sum = (sum + src[p + k]) & 0xffff;
    let o = doff + r * dstride;
    for (let k = 0; k < quads * 4; k++, p++) { dst[o + k] = T[sum]; sum = (sum + src[p + width] - src[p]) & 0xffff; }
  }
}

// 0x2b6a6: 13-tap blur (a diamond: 2+3+3+3+2 taps over five rows) of rows 2..196 from src into dst, through the table DIV21 (sum / 21).
// The window slides with a 16-bit running sum; each row writes 318 pixels starting at its column 0, and the taps it adds and drops are not
// centred, exactly as the original's unrolled loop does it.
export function blur13(dst, doff, src, soff, DIV21) {
  const S = src, A = p => S[p - 638] + S[p - 317] + S[p + 3] + S[p + 323] + S[p + 642], B = p => S[p - 641] + S[p - 322] + S[p - 2] + S[p + 318] + S[p + 639];
  for (let r = 0; r < 195; r++) {
    let si = soff + 0x280 + r * W, di = doff + 0x280 + r * W;
    let s = S[si - 640] + S[si - 639] + S[si - 320] + S[si - 319] + S[si - 318] + S[si] + S[si + 1] + S[si + 2] + S[si + 320] + S[si + 321] + S[si + 322] + S[si + 640] + S[si + 641];
    dst[di++] = DIV21[s & 0xffff]; s += A(si); si++;
    dst[di++] = DIV21[s & 0xffff]; s += A(si) - B(si); si++;
    for (let k = 0; k < 2 * 157; k++) { dst[di++] = DIV21[s & 0xffff]; s += A(si) - B(si); si++; }
    dst[di++] = DIV21[s & 0xffff]; s -= B(si); si++;
    dst[di++] = DIV21[s & 0xffff];
  }
}

// 0x1c8bb(a, b): the three 256-entry tables planeMix uses: k(i) = (1/(i+0.5) - 1/a)^2 * 20000b (a negative base scaled by 6 first), capped
// at 255; t1 = 128-k (>= 0), t2 = k folded at 128, t3 = 128-t1-t2 (>= 0)
export function planeTables(P, a, b) {
  const ia = f32(1 / a), bb = f32(b * 20000);
  for (let i = 0; i < 256; i++) {
    let v = f32(1 / (i + 0.5) - ia); if (0 > v) v = f32(v * 6);
    let k = trunc(v * v * bb); if (k > 255) k = 255;
    const t1 = Math.max(0x80 - k, 0), t2 = k > 0x80 ? 0x100 - k : k, t3 = Math.max(0x80 - t2 - t1, 0);
    P[0][i] = t1 & 255; P[1][i] = t2 & 255; P[2][i] = t3 & 255;
  }
}
// 0x2b8e7: dst = M[p0][t1[src]] + M[p1][t2[src]] + M[p2][t3[src]] (8-bit sum) for rows 4..195, where p0..p2 are three planes 0xfa00 apart
// (plane base pl), src picks the weights and M is the 64 KB multiply table
export function planeMix(dst, doff, src, soff, pl, poff, P, M) {
  for (let i = 0x500; i < 0x500 + 0xf000; i++) {
    const a = src[soff + i];
    dst[doff + i] = (M[(pl[poff + i] << 8) | P[0][a]] + M[(pl[poff + i + 0xfa00] << 8) | P[1][a]] + M[(pl[poff + i + 0x1f400] << 8) | P[2][a]]) & 255;
  }
}

// 0x2c154: every row through the colour table T (a .fad in buffer 7): dst = T[(rnd4[k] + shade[row]) & 255][dst], k a running index into the
// 2-bit random table (start `seed`, masked to 4096 every 4 pixels; the original does pixels 2,3 with entries k,k+1 and then pixels 0,1
// with k+2,k+3); shade = one byte per row
export function rowShade(dst, doff, shade, soff, seed, T, rnd4) {
  let k = seed;
  for (let y = 0, o = doff; y < 200; y++) {
    const c = shade[soff + y];
    for (let g = 0; g < 80; g++, o += 4) { k &= 0xfff; for (let j = 0; j < 4; j++) dst[o + j] = T[(((rnd4[k + ((j + 2) & 3)] + c) & 255) << 8) | dst[o + j]]; k += 4; }
  }
}

// 0x2c02e: sparkles.  dst (a 320x200 buffer) is halved, then wherever src beats the noise table a soft 4x4 blob is added (dword adds of
// 01 02 02 01 / 02 04 04 02 / 02 04 04 02 / 01 02 02 01, carries crossing bytes), each 4-pixel group is saturated (SAT) right after its
// blobs; 79 groups per row (the last 4 columns are cleared), 196 rows; the noise index restarts from rand() every 8 rows
export function sparkle(E, dst, doff, src, soff, seed, noiseT, SAT) {
  for (let i = 0; i < 64000; i++) dst[doff + i] >>= 1;
  let k = seed, o = doff, s = soff;
  for (let row = 196; ; ) {
    for (let g = 0; g < 79; g++, o += 4, s += 4) {
      k &= 0xfff;
      for (let j = 0; j < 4; j++) if (src[s + j] > noiseT[k + j]) {
        addDword(dst, o + j, 0x01020201); addDword(dst, o + j + W, 0x02040402); addDword(dst, o + j + 2 * W, 0x02040402); addDword(dst, o + j + 3 * W, 0x01020201);
      }
      for (let j = 0; j < 4; j++) dst[o + j] = SAT[dst[o + j]];
      k += 4;
    }
    dst.fill(0, o, o + 4); o += 4; s += 4;
    if (--row === 0) break;
    if ((row & 7) === 0) k = E.rand();
  }
}

// 0x2c861: 32 vertical stripes that wander toward random targets (state in E.stripes: pos/target in quarter pixels, value, speed).
// First call ever: random positions and targets, value b (odd stripes) or c (even), speed 2..5.  buf = null: move every stripe one step
// (the timer callback 0x2c9b1 does this every tick); else fill 200 bytes of buf with base + (rand & 7) and add each stripe's value at pos/4.
export function stripes(E, buf, off, base, b, c) {
  const S = E.stripes, rp = () => (E.rand() & 255) * 4 - 80;
  if (S.init) {
    S.init = 0;
    for (let i = 0; i < 32; i++) { S.pos[i] = rp(); S.target[i] = rp(); S.val[i] = (i & 1) ? b : c; S.speed[i] = (E.rand() & 3) + 2; }
  }
  if (!buf) {
    for (let i = 0; i < 32; i++) {
      if (S.pos[i] > S.target[i]) S.pos[i] -= S.speed[i]; else if (S.pos[i] < S.target[i]) S.pos[i] += S.speed[i];
      if (Math.abs(S.target[i] - S.pos[i]) < 5) S.target[i] = rp();
    }
    return;
  }
  for (let i = 0; i < 200; i++) buf[off + i] = ((E.rand() & 7) + base) & 255;
  for (let i = 0; i < 32; i++) { const p = S.pos[i]; if (p >= 0 && p < 0x320) buf[off + (p >> 2)] = (buf[off + (p >> 2)] + S.val[i]) & 255; }
}

// 0x26673: summed-area table of a 320-wide byte picture (rows rows) into S (int32 per pixel): S[y][x] = sum of src over rows 0..y, columns 0..x
export function summedArea(S, src, soff, rows) {
  for (let y = 0, o = 0; y < rows; y++) {
    let run = 0;
    for (let x = 0; x < 320; x++, o++) { run = (run + src[soff + o]) | 0; S[o] = y ? (run + S[o - 320]) | 0 : run; }
  }
}

// 0x26493: box blur through the summed-area table S into dst: per pixel the sum over rows (y-up, y+down] and columns (x-left, x+right]
// (rows clamped to 0..rows-1, columns: the box shrinks at the edges), scaled by gain/area through a 0x2000-entry ramp (the sum shifted
// right until area >> shift <= 32).  bias: the ramp starts at 0x400000 - area*64 >> shift * step instead of 0.  gain <= 0: dst cleared.
// The ramp lives at 0x11f16c (rewritten by every call; kept here in R).
const RAMP = new Uint8Array(0x2000);
export function satBlur(dst, doff, S, left, up, right, down, gain, rows, bias) {
  if (gain <= 0) { dst.fill(0, doff, doff + rows * 320); return; }
  const area = Math.imul(right + left, down + up);
  let shift = 0; while ((area >> shift) > 32) shift++;
  const step = trunc(((gain << 8) << shift) / area) | 0;
  let c = bias ? (0x400000 - Math.imul((area << 6) >> shift, step)) | 0 : 0;
  for (let i = 0; i < 0x2000; i++, c = (c + step) | 0) { if (c < 0) c = 0; if (c > 0xffffff) c = 0xffffff; RAMP[i] = (c >> 16) & 255; }
  for (let y = 0, o = doff; y < rows; y++) {
    const A = Math.max(y - up, 0) * 320, B = Math.min(y + down, rows - 1) * 320;
    const box = (l, r) => {
      const i = (S[A + l] + S[B + r] - S[A + r] - S[B + l]) >> shift;
      if (i < 0 || i >= 0x2000) throw new Error('satBlur: ramp index ' + i + ' outside the table');
      return RAMP[i];
    };
    let x = 0, l = 0, r = right;   // the left edge waits at column 0 for `left` pixels, the right edge stops once it reaches column 319
    for (; x < left; x++) dst[o++] = box(l, r++);
    for (; x < 319 - right; x++) dst[o++] = box(l++, r++);
    for (; x < 320; x++) dst[o++] = box(l++, r);
  }
}

// 0x2c1bb: five-tap blur of a 320x200 plane: dst = (((left + right) & 255) + up + down + centre) >> 3.  The asm forgets the carry of
// its first add (left + right), so that pair wraps at 256.  The rows above and below the plane are read from the memory around it.
export function box5(dst, doff, src, soff) {
  for (let i = 0; i < 64000; i++) {
    const s = soff + i;
    dst[doff + i] = ((((src[s - 1] + src[s + 1]) & 255) + src[s + 320] + src[s - 320] + src[s]) >> 3) & 255;
  }
}
// 0x2bfee: dst = G[dst << 8 | src] over 64000 bytes (G = a 256x256 table, the .gst in buffer 6)
export function gstMix(dst, doff, src, soff, G) {
  for (let i = 0; i < 64000; i++) dst[doff + i] = G[(dst[doff + i] << 8) | src[soff + i]];
}
// 0x2c558: dst = F[(((src >> 1) & 63) + 16) << 8 | dst] over 64000 bytes (F = the .fad table in buffer 7)
export function fadMix(dst, doff, src, soff, F) {
  for (let i = 0; i < 64000; i++) dst[doff + i] = F[((((src[soff + i] >> 1) & 63) + 16) << 8) | dst[doff + i]];
}
// 0x2c50b: dst = F[(48 - ((src >> 2) & 31)) << 8 | dst] over 64000 bytes (F = the .fad table: the darker the source, the brighter the row)
export function fadSubMix(dst, doff, src, soff, F) {
  for (let i = 0; i < 64000; i++) dst[doff + i] = F[((48 - ((src[soff + i] >> 2) & 31)) << 8) | dst[doff + i]];
}
// 0x31888: gridMap (40x25 blocks of 8x8 into a 320-wide frame) with a third, shading coordinate w (8.8, the vertices' third int):
// pixel = F[(w >> 8) << 8 | texel].  w is stepped like u and v but as a 16-bit value (an 8-bit fraction register plus a carry into
// the integer byte), so it wraps at 256.  The shade is read with the texel, before the steps.
export function gridMapShade(tex, dst, off, V, F) {
  const rows = 25, cols = 40, vr = 3 * (cols + 1), step40 = (du, dv) => { let s = du + (dv & 0xffff) * P24; s %= P40; return s < 0 ? s + P40 : s; };
  for (let by = 0; by < rows; by++) for (let bx = 0; bx < cols; bx++) {
    const a = 3 * (by * (cols + 1) + bx), b = a + 3, c = a + vr, d = c + 3;
    const du = (V[b] - V[a]) | 0, dv = (V[b + 1] - V[a + 1]) | 0, dw = (V[b + 2] - V[a + 2]) | 0;
    const ddu = ((V[d] - V[c]) | 0) - du | 0, ddv = ((V[d + 1] - V[c + 1]) | 0) - dv | 0, ddw = ((V[d + 2] - V[c + 2]) | 0) - dw | 0;
    let px = step40(du >> 3, dv >> 3), pw = (dw >> 3) & 0xffff;
    const pxStep = step40(ddu >> 6, ddv >> 6), pwStep = (ddw >> 6) & 0xffff;
    const row = step40(((V[c] - V[a]) | 0) >> 3, ((V[c + 1] - V[a + 1]) | 0) >> 3), rowW = (((V[c + 2] - V[a + 2]) | 0) >> 3) & 0xffff;
    let X0 = (V[a + 1] & 0xffff) * P24 + 0x800000 + (V[a] & 0xffff), W0 = V[a + 2] & 0xffff;
    let o = off + by * 8 * W + bx * 8;
    for (let y = 0; y < 8; y++, o += W) {
      let X = X0, w = W0;
      for (let x = 0; x < 8; x++) {
        dst[o + x] = F[(w & 0xff00) | tex[(X & 0xff00) | (Math.floor(X / P32) & 255)]];
        X += px; if (X >= P40) X -= P40; w = (w + pw) & 0xffff;
      }
      X0 += row; if (X0 >= P40) X0 -= P40; W0 = (W0 + rowW) & 0xffff;
      px += pxStep; if (px >= P40) px -= P40; pw = (pw + pwStep) & 0xffff;
    }
  }
}

// 0x2c439: dst = T[src << 8 | dst] over 64000 bytes (T = a 256x256 table)
export function srcTableMix(dst, doff, src, soff, T) {
  for (let i = 0; i < 64000; i++) dst[doff + i] = T[(src[soff + i] << 8) | dst[doff + i]];
}

// 0x1d291(r, g, b): the palette entry nearest to (r, g, b) / 32 (components clamped to 0..63), by the sum of squared differences
// (the squares table after the edge table); the first of equal distances, and the search stops at an exact match
export function nearestColour(pal, r, g, b) {
  const q = v => Math.min(v < 0 ? 0 : v >> 5, 63);
  r = q(r); g = q(g); b = q(b);
  let best = 0, bd = 0x7fffffff;
  for (let i = 0; i < 256; i++) {
    const d = (pal[3 * i] - r) ** 2 + (pal[3 * i + 1] - g) ** 2 + (pal[3 * i + 2] - b) ** 2;
    if (d < bd) { best = i; bd = d; if (d === 0) return i; }
  }
  return best;
}

// 0x24331 / 0x24362: set a pixel of back to 0xff / test whether it is 0xff (outside 320x200: nothing / false)
export function markPixel(back, off, x, y) { if (x >= 0 && y >= 0 && x < 320 && y < 200) back[off + y * 320 + x] = 0xff; }
export function isMarked(back, off, x, y) { return x >= 0 && y >= 0 && x < 320 && y < 200 && back[off + y * 320 + x] === 0xff; }

// 0x21557(x, y): trunc(trunc((x + 0.2) * 60) - y * 0.55) clamped to 1..127 (float arguments, x87 at double precision)
export function shadeIndex(x, y) {
  const v = Math.trunc((x + 0.2) * 60), r = Math.trunc(v - y * 0.55);
  return r > 127 ? 127 : r < 1 ? 1 : r;
}
