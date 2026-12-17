// Triangle and line rasterisers of the engine (integer, 16.16 fixed point), on the 320-wide frame buffer.
//   triSetup 0x2b487 (edge scan 0x2ad39, flat fill 0x2b595), gouraud 0x2b2ab, line 0x2c9ce (clip) + 0x2b9cd (antialiased draw).
import { trunc, W, startupTables } from './engine.js';

// 0x10dbd0: reciprocal table filled at start-up (0x1c823): RECIP[d] = trunc(65536 / d) for d = -1024..1024, 0 for d = 0
// An edge longer than 1024 rows reads past the table's end, into the next start-up tables in memory: the 2-bit random bytes (0x10fbd4)
// and then the noise bytes (0x110be4), four at a time as a little-endian dword.
let TAIL = null;
export function recip(d) {
  if (d >= -1024 && d <= 1024) return d === 0 ? 0 : trunc(65536 / d);
  if (d > 1024) {
    if (!TAIL) { const T = startupTables(); TAIL = new Uint8Array(0x2020); TAIL.set(T.rnd4, 0); TAIL.set(T.noise, 0x1010); }
    const o = (d - 1025) * 4;
    if (o + 4 <= TAIL.length) return TAIL[o] | (TAIL[o + 1] << 8) | (TAIL[o + 2] << 16) | (TAIL[o + 3] << 24);
  }
  throw new Error('reciprocal table read out of range: ' + d);
}

// 0x10d190: edge table, per row the left and right x (16.16).  The scan clips the rows it writes to 0..199 but keeps the unclipped last row as
// ymax, so a fill can read rows past 199: there the original reads the next tables in memory, the squares i*i (0x10d7d0, 256 entries) and then
// the reciprocal table (0x10dbd0, d = -1024..1024).  Rows 200..327 read x = 0..0 there (nothing drawn); rows past the reciprocal table throw.
const EDGE = new Int32Array(400);
export const edgeTable = EDGE;   // (read by tools that compare it with the original's 0x10d190)
function edgeAt(r, side) {
  if (r < 200) return EDGE[2 * r + side];
  const k = 2 * (r - 200) + side;
  if (k < 256) return k * k;
  if (k < 256 + 2049) return recip(k - 256 - 1024);
  throw new Error('edge table read past the squares table, row ' + r);
}
// triangle state shared by triSetup and the fill (0x1064b8.. globals)
const T = { ymin: 0, ymax: 0, dxa: 0, dya: 0, dxb: 0, dyb: 0, area: 0 };

// 0x2ad39: one edge from (xa,ya) to (xb,yb) into the table: downward edges are right edges, upward edges (walked from their lower end) left edges;
// x clamped to [0, 320<<16] per row
function edge(xa, ya, xb, yb) {
  let dx = (xb - xa) | 0, dy = (yb - ya) | 0, side = 1;
  if (dy === 0) return;
  if (dy < 0) { xa += dx; ya += dy; dx = -dx; dy = -dy; side = 0; }
  if (ya >= 200) return;
  const yend = (ya + dy) | 0; if (yend <= 0) return;
  let x = (xa << 16) | 0, n = dy;
  const slope = Math.imul(dx, recip(dy));
  if (ya < 0) { n += ya; if (n <= 0) return; x = (x - Math.imul(ya, slope)) | 0; ya = 0; }
  if (yend - 200 > 0) { n -= yend - 200; if (n <= 0) return; }
  if (yend > T.ymax) T.ymax = yend;
  if (ya < T.ymin) T.ymin = ya;
  // the clamp is a little state machine, not a per-row test: a rising edge (slope > 0) writes 0 until x becomes positive, then x until
  // it reaches 320<<16, then 320<<16 to the end; a falling edge the mirror image.  Only an edge whose slope wraps around 32 bits (the
  // reciprocal of a > 1024-row edge read past its table) tells the two apart.
  const XMAX = 0x1400000; let r = ya, state;
  const put = v => { EDGE[2 * r + side] = v; r++; };
  if (slope > 0) {
    state = x > 0 ? 'in' : 'low';
    while (n > 0) {
      if (state === 'low') { put(0); const t = x + slope; x = t | 0; if (t > 0) state = 'in'; n--; }   // jg on the add: its true sum
      else if (state === 'in') { if (x >= XMAX) { state = 'high'; continue; } put(x); x = (x + slope) | 0; n--; }
      else { put(XMAX); n--; }
    }
  } else {
    state = x >= XMAX ? 'high' : 'in';
    while (n > 0) {
      if (state === 'high') { put(XMAX); x = (x + slope) | 0; if (x < XMAX) state = 'in'; n--; }
      else if (state === 'in') { if (x <= 0) { state = 'low'; continue; } put(x); x = (x + slope) | 0; n--; }
      else { put(0); n--; }
    }
  }
}

// 0x2b487: set up a triangle p = [x0,y0, x1,y1, x2,y2]; returns twice its signed area (> 0 = front facing, edges scanned)
export function triSetup(p) {
  T.dxa = p[2] - p[0]; T.dyb = p[5] - p[3]; T.dya = p[3] - p[1]; T.dxb = p[4] - p[2];
  const area = (Math.imul(T.dxa, T.dyb) - Math.imul(T.dya, T.dxb)) | 0;
  if (area <= 0) return area;
  T.area = area; T.ymin = 200; T.ymax = 0;
  edge(p[0], p[1], p[2], p[3]); edge(p[2], p[3], p[4], p[5]); edge(p[4], p[5], p[0], p[1]);
  return area;
}

// 0x2b50d: the same for a quadrilateral p = [x0,y0, .. x3,y3] (front-facing test on its first three corners), then the flat fill in colour
// c (0x2b595); nothing drawn when it faces away
export function quadFill(dst, off, p, c) {
  T.dxa = p[2] - p[0]; T.dyb = p[5] - p[3]; T.dya = p[3] - p[1]; T.dxb = p[4] - p[2];
  const area = (Math.imul(T.dxa, T.dyb) - Math.imul(T.dya, T.dxb)) | 0;
  if (area <= 0) return;
  T.area = area; T.ymin = 200; T.ymax = 0;
  edge(p[0], p[1], p[2], p[3]); edge(p[2], p[3], p[4], p[5]); edge(p[4], p[5], p[6], p[7]); edge(p[6], p[7], p[0], p[1]);
  flatFill(dst, off, c);
}
// rows a caller filled in the edge table itself (the ball of molecule.js), for flatFill
export function setRows(ymin, ymax) { T.ymin = ymin; T.ymax = ymax; }

// 0x2b595 (the tail of 0x2b487 when it is given a buffer): flat fill of the triangle just set up, rows ymin..ymax-1, each from the left x to
// the right x of the edge table (integer parts, unsigned), in colour c; false when the triangle covers no row (the original returns -1)
export function flatFill(dst, off, c) {
  if (T.ymax - T.ymin <= 0) return false;
  for (let r = T.ymin; r < T.ymax; r++) {
    const x0 = edgeAt(r, 0) >>> 16, n = ((edgeAt(r, 1) >>> 16) - x0) | 0;
    if (n > 0) {
      if (off + r * 320 + x0 + n > dst.length) throw new Error('flatFill: row ' + r + ' past the end of the frame memory');
      dst.fill(c & 255, off + r * 320 + x0, off + r * 320 + x0 + n);
    }
  }
  return true;
}

// signed 64/32 division truncating toward zero (x86 idiv), exact for |a| < 2^53
function idiv(a, b) {
  let q = trunc(a / b); const r = a - q * b;
  if (r !== 0 && Math.sign(r) !== Math.sign(a)) q += Math.sign(a) === Math.sign(b) ? -1 : 1;
  else if (Math.abs(r) >= Math.abs(b)) q += Math.sign(a) === Math.sign(b) ? 1 : -1;
  return q | 0;
}
// colour gradient (16.16) from the cross product numerator v: v<<16 / area, or with 4 bits less precision when |v| does not fit in 15 bits
const grad = v => (v < 0x7fff && v > -0x8000) ? idiv(v * 65536, T.area) : (idiv(v * 4096, T.area) << 4);

// 0x2b2ab: Gouraud fill of the triangle set up by triSetup, colours c = [c0,c1,c2] at its corners, into dst (frame buffer at off).
// The span loop keeps the colour as 8 bits (bl) plus a 16-bit fraction in the top of a register that is stepped by the rotated gradient,
// so the gradient's integer part also accumulates in the low word and its carries leak into the fraction: emulated as 32-bit adds with carry.
export function gouraud(dst, off, c, p) {
  const rows = T.ymax - T.ymin; if (rows <= 0) return;
  const dcdy = grad(-((Math.imul(c[1] - c[0], T.dxb) - Math.imul(c[2] - c[1], T.dxa)) | 0));
  const dcdx = grad(-((Math.imul(c[2] - c[1], T.dya) - Math.imul(c[1] - c[0], T.dyb)) | 0));
  let base = (-((Math.imul(dcdx, p[0]) + Math.imul(p[1], dcdy)) | 0) + (c[0] << 16) + dcdx + 0x8000 + Math.imul(dcdy, T.ymin)) | 0;
  const step = ((dcdx << 16) | (dcdx >>> 16)) >>> 0, bh = (dcdx >>> 16) & 255;
  for (let r = T.ymin; r < T.ymax; r++, base = (base + dcdy) | 0) {
    const xl = edgeAt(r, 0) >>> 16, xr = edgeAt(r, 1) >>> 16; let n = xr - xl;
    if (n <= 0) continue;
    const e = (base + Math.imul(dcdx, xl)) | 0;
    let bl = (e >>> 16) & 255, acc = (e << 16) >>> 0, o = off + r * W + xl;
    for (;;) {
      dst[o++] = bl; if (--n === 0) break;
      const s = acc + step; acc = s >>> 0; bl = (bl + bh + (s > 0xffffffff ? 1 : 0)) & 255;
    }
  }
}

// 0x2b9cd: antialiased line, two pixels wide across the major axis: the pixel and its neighbour get T[I][~frac] and T[I][frac] added
// (8-bit add, then the saturation table SAT); dst is the frame buffer at off; T = the 64 KB multiply table, I = intensity row
export function aaLine(dst, off, x0, y0, x1, y1, T, I, SAT) {
  let dx = x1 - x0, dy = y1 - y0;
  if (dy < 0) { x0 += dx; y0 += dy; dx = -dx; dy = -dy; }
  const put = (p, f) => { dst[p] = SAT[(T[(I << 8) | f] + dst[p]) & 255]; };
  if (dx === 0 && dy === 0) return;
  if (dx >= dy || -dx >= dy) {   // x-major: one column per step, from the left end
    if (dx < 0) { x0 += dx; y0 += dy; dx = -dx; dy = -dy; }
    let y = (y0 << 16) | 0; const slope = Math.imul(recip(dx), dy);
    for (let n = dx, col = off + x0; n > 0; n--, col++, y = (y + slope) | 0) {
      const f = (y >>> 8) & 255, p = col + (y >>> 16) * W;
      put(p, ~f & 255); put(p + W, f);
    }
  } else {                       // y-major: one row per step, downward
    let x = (x0 << 16) | 0; const slope = Math.imul(recip(dy), dx);
    for (let n = dy, row = off + y0 * W; n > 0; n--, row += W, x = (x + slope) | 0) {
      const f = (x >>> 8) & 255, p = row + (x >>> 16);
      put(p, ~f & 255); put(p + 1, f);
    }
  }
}

// 0x2c9ce: clip a line to x 1..319, y 1..199 (outcodes; one interpolation per boundary the two ends disagree on, then a clamp) and draw it
export function clipLine(dst, off, x0, y0, x1, y1, T, I, SAT) {
  // x87 fistp: a value out of the int32 range (here: an infinity or NaN when a clip divides by zero after an earlier clip) stores
  // the "integer indefinite" 0x80000000
  const trunc = v => (v >= -2147483648.5 && v < 2147483648) ? Math.trunc(v) : -0x80000000;
  const code = (x, y) => (x < 1) | ((y < 1) << 1) | ((x > 319) << 2) | ((y > 199) << 3);
  const c0 = code(x0, y0), c1 = code(x1, y1);
  if (c0 & c1) return;
  const d = c0 ^ c1;
  if (d) {
    if (d & 1) { const v = trunc((1 - x0) / (x1 - x0) * (y1 - y0) + y0); if (x0 < 1) { x0 = 1; y0 = v; } else if (x1 < 1) { x1 = 1; y1 = v; } }
    if (d & 2) { const v = trunc((1 - y0) / (y1 - y0) * (x1 - x0) + x0); if (y0 < 1) { y0 = 1; x0 = v; } else if (y1 < 1) { y1 = 1; x1 = v; } }
    if (d & 4) { const v = trunc((319 - x0) / (x1 - x0) * (y1 - y0) + y0); if (x0 > 319) { x0 = 319; y0 = v; } else if (x1 > 319) { x1 = 319; y1 = v; } }
    if (d & 8) { const v = trunc((199 - y0) / (y1 - y0) * (x1 - x0) + x0); if (y0 > 199) { y0 = 199; x0 = v; } else if (y1 > 199) { y1 = 199; x1 = v; } }
    const cx = x => x < 1 ? 1 : x > 319 ? 319 : x, cy = y => y < 1 ? 1 : y > 199 ? 199 : y;
    x0 = cx(x0); y0 = cy(y0); x1 = cx(x1); y1 = cy(y1);
    if (y0 === 199 && y1 === 199) return;
    if (y0 === 0 && y1 === 0) return;
  }
  aaLine(dst, off, x0, y0, x1, y1, T, I, SAT);
}

// 0x2ae2f: textured, shaded fill of the triangle set up by triSetup.  a = [c0,c1,c2, u0,u1,u2, v0,v1,v2] at the corners (p = its screen
// points); each pixel is F[c << 8 | tex[(v & 255) << 8 | (u & 255)]] (tex = a 256x256 texture, F = a .fad colour table).
// The span loop packs everything into registers: the shade's fraction in the top of one register (its integer byte in another), u's
// fraction in the top of a third, and one register holding v's fraction (top 16 bits), the shade step byte and u's integer byte.  The u
// step is added to that register as a 16-bit integer part, so u's carries and the step's high byte pass into the shade step byte,
// which the next pixel's shade step then uses: the shade drifts with u.  The texel is read before the steps, the shade after its step.
export function texGouraud(dst, off, a, p, tex, F) {
  const rows = T.ymax - T.ymin; if (rows <= 0) return;
  const grads = k => [grad(-((Math.imul(a[k + 1] - a[k], T.dxb) - Math.imul(a[k + 2] - a[k + 1], T.dxa)) | 0)),    // per row
    grad(-((Math.imul(a[k + 2] - a[k + 1], T.dya) - Math.imul(a[k + 1] - a[k], T.dyb)) | 0))];                       // per pixel
  const [dudy, dudx] = grads(3), [dvdy, dvdx] = grads(6), [dcdy, dcdx] = grads(0);
  const base = (q0, ddx, ddy) => (-((Math.imul(ddx, p[0]) + Math.imul(p[1], ddy)) | 0) + (q0 << 16) + 0x8000 + Math.imul(ddy, T.ymin)) | 0;
  let ub = (base(a[3], dudx, dudy) + dudx) | 0, vb = (base(a[6], dvdx, dvdy) + dvdx) | 0, cb = base(a[0], dcdx, dcdy);   // u and v start half a step on
  // the combined u-integer / v-fraction step and the v-integer step byte, with the carry between the two words of the 64-bit view
  const lo = (dudx >> 16) >>> 0, hi = (dvdx << 16) >>> 0, cf1 = lo + hi > 0xffffffff ? 1 : 0;
  const E4 = (lo + hi) >>> 0, E0 = ((dvdx >> 16) + (dudx < 0 ? -1 : 0) + cf1) & 255;
  const cs = dcdx & 0xffff, us = dudx & 0xffff, cstep = (dcdx >>> 16) & 255;
  for (let r = T.ymin; r < T.ymax; r++, ub = (ub + dudy) | 0, vb = (vb + dvdy) | 0, cb = (cb + dcdy) | 0) {
    const xl = edgeAt(r, 0) >>> 16; let n = ((edgeAt(r, 1) >>> 16) - xl) | 0;
    if (n <= 0) continue;
    const V = (Math.imul(dvdx, xl) + vb) | 0, U = (Math.imul(dudx, xl) + ub) | 0, C = (Math.imul(dcdx, xl) + cb) | 0;
    let bh = (V >>> 16) & 255, reg = (((V & 0xffff) << 16) | (cstep << 8) | ((U >>> 16) & 255)) >>> 0, uf = U & 0xffff;
    let cint = (C >>> 16) & 255, cf = C & 0xffff, o = off + r * W + xl;
    for (; n > 0; n--) {
      const texel = tex[(bh << 8) | (reg & 255)];
      const s = cf + cs; cf = s & 0xffff; cint = (cint + ((reg >>> 8) & 255) + (s >> 16)) & 255;
      const s2 = uf + us; uf = s2 & 0xffff;
      const s3 = reg + E4 + (s2 >> 16); reg = s3 >>> 0;
      bh = (bh + E0 + (s3 > 0xffffffff ? 1 : 0)) & 255;
      dst[o++] = F[(cint << 8) | texel];
    }
  }
}
