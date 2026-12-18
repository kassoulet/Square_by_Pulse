// The molecule objects of scene 0x1faa1 (ball-and-stick models: data\*.mol, plus a generated ring).  An object (0x58 bytes in the
// original) has a 0x20-byte header (atom count, bond count, then a bounding box: min xyz, max xyz), an orientation (3 rows of 3 floats,
// object+0x28) and a position (object+0x4c); its atoms are 11 dwords each (0x2c bytes) and its bonds two atom indices each.
import { f32, trunc, noise, rnd, sqrt } from './engine.js';
import { quadFill, setRows, flatFill, edgeTable, clipLine } from './raster.js';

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

// x87 fistp after __CHP (0x3b700): truncation, and the "integer indefinite" 0x80000000 when out of range
const fist = v => (v > -2147483649 && v < 2147483648) ? Math.trunc(v) : -0x80000000;
const bits = new Int32Array(1), bitsF = new Float32Array(bits.buffer);
const fbits = x => { bitsF[0] = x; return bits[0]; };   // a float compared as an int, as the original does with its z tests

// 0x1dcb6: a bond as a flat quadrilateral between two atoms a, b (camera coordinates), drawn when both have z >= 1.4.  Each end is projected
// (200/z around the centre cx, cy); the direction is the normalized (screen dx, screen dy, camera dz), and each end is widened across it by
// width * 200/z.
export function bondLine(dst, off, a, b, width, colour, cx, cy) {
  if (fbits(a[2]) < 0x3fb33333 || fbits(b[2]) < 0x3fb33333) return;
  const ia = f32(200 / a[2]), ib = f32(200 / b[2]);
  const ax = f32(a[0] * ia + cx), ay = f32(a[1] * ia + cy), bx = f32(b[0] * ib + cx), by = f32(b[1] * ib + cy);
  const dz = f32(b[2] - a[2]), dy = f32(by - ay), dx = f32(bx - ax);
  const len = f32(sqrt(dy * dy + dx * dx + dz * dz));
  let nx = 1, ny = 0;
  if (len !== 0) { const inv = f32(1 / len); nx = f32(dx * inv); ny = f32(dy * inv); }
  const wa = f32(ia * width), wb = f32(ib * width);
  const oya = f32(ny * wa), oxa = f32(nx * wa), oyb = f32(ny * wb), oxb = f32(nx * wb);
  quadFill(dst, off, [fist(ax - oya), fist(ay + oxa), fist(ax + oya), fist(ay - oxa),
    fist(bx + oyb), fist(by - oxb), fist(bx - oyb), fist(by + oxb)], colour);
}

// 0x1defb: a filled disc of radius trunc(radius + 0.5) at (x, y): the span half-widths trunc(sqrt|radius^2 - k^2|) are written into the
// edge table row by row from the top and bottom rows toward the middle, then flat-filled
export function ball(dst, off, x, y, radius, colour) {
  const r = fist(radius + 0.5), top = (y - r) | 0, bot = (y + r) | 0;
  if (top >= 200 || bot < 0 || ((r + x) | 0) < 0 || ((x - r) | 0) >= 320) return;
  const r2 = f32(radius * radius), EDGE = edgeTable;
  for (let k = -r, rt = top, rb = bot; k <= 0; k++, rt++, rb--) {
    const up = rt >= 0 && rt < 200, low = rb >= 0 && rb < 200 && k !== 0;
    if (!up && !low) continue;
    const w = fist(sqrt(Math.abs(r2 - Math.imul(k, k))));
    let R = (w + x) | 0, L = (x - w) | 0;
    if (R > 320) R = 320; if (R < 0) R = 0; if (L > 320) L = 320; if (L < 0) L = 0;
    if (up) { EDGE[2 * rt] = L << 16; EDGE[2 * rt + 1] = R << 16; }
    if (low) { EDGE[2 * rb] = L << 16; EDGE[2 * rb + 1] = R << 16; }
  }
  setRows(top < 0 ? 0 : top, bot > 199 ? 200 : bot + 1);
  flatFill(dst, off, colour);
}

// 0x1ea8f: draw a transformed object: every bond (bondLine, around the centre (dx+160, dy+100)), then a ball for every atom in front
// (z > 1.4) at its screen position + (dx, dy), radius 200/z * atom size * scale
export function drawMol(dst, off, o, lineColour, ballColour, width, scale, dx, dy) {
  const A = o.af, I = o.ai, cx = dx + 160, cy = dy + 100;
  for (let j = 0; j < o.nb; j++) {
    const a = ATOM * o.bonds[2 * j] + A_CX, b = ATOM * o.bonds[2 * j + 1] + A_CX;
    bondLine(dst, off, A.slice(a, a + 3), A.slice(b, b + 3), width, lineColour, cx, cy);
  }
  for (let i = 0, a = 0; i < o.n; i++, a += ATOM) {
    if (!(I[a + A_CX + 2] > 0x3fb33333)) continue;
    ball(dst, off, (dx + I[a + A_SX]) | 0, (dy + I[a + A_SY]) | 0, f32(A[a + A_INV] * A[a + A_SIZE] * scale), ballColour);
  }
}

// ---- the motion of the 15 objects (globals 0x11ab4c positions, 0x11ac00 orientations, 0x11ae1c per-tick turns, 0x11b038 fall speeds) ----
// 3x3 product, each element (x0 y0 + x1 y1) + x2 y2 rounded to a float (the original's order)
function mul3(X, Y) {
  const P = new Float32Array(9);
  for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) P[3 * k + j] = f32(X[3 * k] * Y[j] + X[3 * k + 1] * Y[3 + j] + X[3 * k + 2] * Y[6 + j]);
  return P;
}
// a random orientation: X(a) Y(b) X(c), angles rnd(range); the original rounds one of the three angles to a float first (which one differs
// between the two uses)
function randomTurn(E, range, roundA, roundC) {
  const cs = round => { let t = rnd(E, range); if (round) t = f32(t); return [f32(Math.cos(t)), f32(Math.sin(t))]; };
  const [c1, s1] = cs(roundA), A = Float32Array.of(1, 0, 0, 0, c1, s1, 0, -s1, c1);
  const [c2, s2] = cs(false), B = Float32Array.of(c2, 0, -s2, 0, 1, 0, s2, 0, c2);
  const [c3, s3] = cs(roundC), C = Float32Array.of(1, 0, 0, 0, c3, s3, 0, -s3, c3);
  return mul3(mul3(A, B), C);
}
export const NOBJ = 15;
// the scene's set-up (0x1fec0..0x20782): each object at a random place (x, z in [-15, 15), y in [-20, 20)), random orientation, a fall
// speed 0.03 + rnd(0.01) and a small random turn per tick
export function initMotion(E) {
  const S = { pos: new Float32Array(3 * NOBJ), M: new Float32Array(9 * NOBJ), R: new Float32Array(9 * NOBJ), speed: new Float32Array(NOBJ) };
  for (let i = 0; i < NOBJ; i++) {
    const z = rnd(E, 15), y = rnd(E, 20), x = rnd(E, 15);
    S.pos.set([x, y, z], 3 * i);
    S.M.set(randomTurn(E, 5, false, true), 9 * i);
    S.speed[i] = f32(rnd(E, 0.01) + 0.03);
    S.R.set(randomTurn(E, 0.01, true, false), 9 * i);
  }
  return S;
}
// 0x1eb7f: the tick callback: every object falls by its speed; one that has fallen below y = -20 comes back at y = 20 with a new place,
// orientation, turn and speed; then its orientation turns by its per-tick turn
export function motionTick(E, S) {
  for (let i = 0; i < NOBJ; i++) {
    const y = S.pos[3 * i + 1] - S.speed[i]; S.pos[3 * i + 1] = y;
    if (!(y >= -20)) {   // the comparison uses the unrounded difference
      const z = rnd(E, 15), y2 = rnd(E, 10), x = rnd(E, 15);
      S.pos.set([x, y2, z], 3 * i);
      S.M.set(randomTurn(E, 5, false, true), 9 * i);
      S.R.set(randomTurn(E, 0.01, true, false), 9 * i);
      S.speed[i] = f32(rnd(E, 0.01) + 0.03);
      S.pos[3 * i + 1] = 20;
    }
    S.M.set(mul3(S.M.subarray(9 * i, 9 * i + 9), S.R.subarray(9 * i, 9 * i + 9)), 9 * i);
  }
}

// 0x1e963: the object as a wireframe of antialiased lines (scene 0x31f0a), every bond twice: at its screen position in intensity 0x24,
// and mirrored and stretched (x' = 480 - 2x, y' = 3y/2 - 50) in intensity 0x1e.  The z test (both > 4.2, an integer compare of the bits)
// reads the bond's first atom and the NEXT bond's first atom (the original's [esi+8]); for the last bond that word lies past the bond
// array (0x1515 in the original run, an atom far past the end whose "z" there is 0xe3e8d6e3, negative): the last bond is never drawn.
export function wireMol(dst, off, o, T, SAT) {
  const I = o.ai, B = o.bonds, zOK = a => I[ATOM * a + A_CX + 2] > 0x40866666;
  for (let j = 0; j < o.nb - 1; j++) {
    const a = B[2 * j], b = B[2 * j + 1];
    if (!zOK(a) || !zOK(B[2 * j + 2])) continue;
    const ax = I[ATOM * a + A_SX], ay = I[ATOM * a + A_SY], bx = I[ATOM * b + A_SX], by = I[ATOM * b + A_SY];
    clipLine(dst, off, ax, ay, bx, by, T, 0x24, SAT);
    const m = v => (0x1e0 - 2 * v) | 0, h = v => (Math.trunc(Math.imul(3, v) / 2) - 0x32) | 0;
    clipLine(dst, off, m(ax), h(ay), m(bx), h(by), T, 0x1e, SAT);
  }
}
