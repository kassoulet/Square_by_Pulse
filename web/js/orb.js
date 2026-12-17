// .orb line drawings (pulse.orb in scene 0x305f7): records of a box (x0,y0)-(x1,y1), a type and two counts, drawn as antialiased lines
// that grow in over the first unit of their own clock: 0 = a line, 1 = a grid of n1+1 vertical and n2+1 horizontal lines, 2 = an
// ellipse arc inscribed in the box from angle 2 n1 to 2 n2 (in steps of pi/32), 4 = the same arc dashed and turning with the clock.
import { f32, SAT127 } from './engine.js';
import { clipLine } from './raster.js';

const PI = 3.14159265493;
const fist = v => (v > -2147483649 && v < 2147483648) ? Math.trunc(v) : -0x80000000;

// 0x28ac0: count, then 32-byte records (x0, y0, x1, y1, type, (unused), n1, n2); the coordinates halved, each record's clock starting
// 0.15 later than the one before (phase -0.15 i)
export function loadOrb(E, name) {
  const f = E.file(name), dv = new DataView(f.buffer, f.byteOffset, f.byteLength), n = dv.getInt32(0, true), R = [];
  for (let i = 0; i < n; i++) {
    const o = 4 + 32 * i, g = k => dv.getInt32(o + 4 * k, true);
    R.push({ x0: g(0) >> 1, y0: g(1) >> 1, x1: g(2) >> 1, y1: g(3) >> 1, type: g(4), n1: g(6), n2: g(7), phase: f32((-i | 0) * 0.15) });
  }
  return R;
}

// 0x28a91(t): every record at its own clock t + phase, lines of intensity I into the 320x200 plane at off
export function drawOrb(dst, off, R, t, lut, I) {
  const line = (x0, y0, x1, y1) => clipLine(dst, off, x0, y0, x1, y1, lut, I, SAT127);
  for (const r of R) orbShape(r, f32(t + r.phase), line);
}

// 0x28012 / 0x28065: the point at angle index a on the ellipse inscribed in box q
const ex = (q, a) => fist(((q.x1 - q.x0) / 2 | 0) * (Math.cos(a * PI * 0.03125) + 1) + q.x0);
const ey = (q, a) => fist(((q.y1 - q.y0) / 2 | 0) * (Math.sin(a * PI * 0.03125) + 1) + q.y0);
const seg = (q, a, b, line) => line(ex(q, a), ey(q, a), ex(q, b), ey(q, b));
// the grid of type 1 (the step per line rounded to a float, as the original's locals)
function grid(q, n1, n2, line) {
  if (n1) { const d = f32(f32(q.x1 - q.x0) / n1); for (let i = 0; i <= n1; i++) { const x = fist(q.x0 + f32(i * d)); line(x, q.y0, x, q.y1); } }
  if (n2) { const d = f32(f32(q.y1 - q.y0) / n2); for (let i = 0; i <= n2; i++) { const y = fist(q.y0 + f32(i * d)); line(q.x0, y, q.x1, y); } }
}

// 0x280d0(record, t)
function orbShape(r, t, line) {
  if (!(t > 0)) return;
  const frac = f32(t - fist(t));
  if (t >= 1) {
    switch (r.type) {
      case 0: line(r.x0, r.y0, r.x1, r.y1); return;
      case 1: grid(r, r.n1, r.n2, line); return;
      case 2: for (let k = 2 * r.n1; k < 2 * r.n2 + 1; k++) seg(r, f32(k), f32(k + 1), line); return;
      case 4: { const f2 = f32(frac * 2); for (let k = 2 * r.n1; k < 2 * r.n2 + 1; k += 2) seg(r, f32(k + f2), f32(k + 1 + f2), line); return; }
      default: throw new Error('orb type ' + r.type + ' not ported');
    }
  }
  // growing in (0 < t < 1)
  const f = f32(1.02 / (t + 0.02)), cx = f32((r.x0 + r.x1) * 0.5), cy = f32((r.y0 + r.y1) * 0.5);
  const scaled = k => ({ x0: fist((r.x0 - cx) * k + cx), y0: fist((r.y0 - cy) * k + cy), x1: fist((r.x1 - cx) * k + cx), y1: fist((r.y1 - cy) * k + cy) });
  if (r.type === 0) {   // a line shooting in from far out along its own direction, then settling
    const dx = r.x1 - r.x0, dy = r.y1 - r.y0;
    if (t < 0.5) {
      const s = f32(t * f32(4) * f32(10) + f32(-10));
      line((r.x0 - 10 * dx) | 0, (r.y0 - 10 * dy) | 0, fist(dx * s + r.x0), fist(dy * s + r.y0));
    } else {
      const u = t + -0.5, w = u * 2 * 10 + -10, w2 = 10 - u * 9;
      line(fist(dx * w + r.x0), fist(dy * w + r.y0), fist(dx * w2 + r.x0), fist(dy * w2 + r.y0));
    }
  } else if (r.type === 1) grid(scaled(f), r.n1, r.n2, line);   // shrinking onto the box
  else if (r.type === 2 || r.type === 4) {
    if (r.n2 - r.n1 === 32) {   // a full turn: shrinking onto the box
      const q = scaled(f), f2 = f32(frac * 2);
      if (r.type === 2) for (let k = 2 * r.n1; k < 2 * r.n2 + 1; k++) seg(q, f32(k), f32(k + 1), line);
      else for (let k = 2 * r.n1; k < 2 * r.n2 + 1; k += 2) seg(q, f32(k + f2), f32(k + 1 + f2), line);
    } else {                     // a part arc: growing from the centre, its angles growing with it
      const a = fist(r.n1 * t), b = fist(r.n2 * t), q = scaled(t);
      if (r.type === 2) for (let k = 2 * a; k < 2 * b + 1; k++) seg(q, f32(k), f32(k + 1), line);
      else for (let k = 2 * a; k < 2 * b + 1; k += 2) seg(q, f32(k + frac), f32(k + 1 + frac), line);
    }
  } else throw new Error('orb type ' + r.type + ' not ported');
}
