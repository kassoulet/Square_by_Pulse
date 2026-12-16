// The cube field of the 3D-engine scenes (0x2f420 and siblings): a flat 18x18 grid with a 17x17 field of cubes standing on it, each cube
// bobbing on its own sine.  Build 0x2d940, animate 0x2d706, project + depth-bucket 0x2d24c, draw 0x2d510.
// Coordinates: x = row - 8, y = column - 8, z down (cube tops at negative z); vertices and normals are float32 like the original's.
import { f32, trunc, FB, SAT127 } from './engine.js';
import { dot } from './vec.js';
import { triSetup, flatFill, gouraud, clipLine } from './raster.js';
import { planeTables } from './gfx.js';

const N = 17, GRID = 18, NGRID = GRID * GRID;   // cells per side, grid vertices per side
const NEAR = f32(0.4);

// 0x2d940: build the field.  Per cell four random floats (amplitude a, phase b, speed c, and a fourth one never read), the 324 grid
// vertices (z 0), per cell 4 cube-top vertices (z -0.1 until animated) and 10 triangles (top 2, sides 8 joining the top to the grid),
// each face with a unit normal and a colour from it (+ 0..3 random), halved.  Also the camera (0x12f410) and the plane tables (40, 12).
export function buildCubeField(E) {
  const nv = NGRID + N * N * 4, nf = N * N * 10;
  const M = {
    nv, nf, V: new Float32Array(nv * 3), C: new Float32Array(nv * 3), sx: new Int32Array(nv), sy: new Int32Array(nv),
    fv: new Int32Array(nf * 3), fn: new Float32Array(nf * 3), fc: new Int32Array(nf), ord: new Int32Array(nf), next: new Int32Array(nf),
    cell: new Float32Array(N * N * 4), bucket: new Int32Array(0x800),   // bucket heads: face + 1, 0 = empty
  };
  for (let i = 0; i < N * N; i++) {
    const c = M.cell, o = 4 * i;
    c[o] = f32(-E.rand() / 27000 + -0.1);
    c[o + 1] = f32(E.rand() / 1700);
    c[o + 2] = f32((E.rand() - 0x4000) / 17000);
    c[o + 3] = f32(((E.rand() - 0x4000) / 17000 + 1) * c[o + 2]);
  }
  for (let r = 0; r < GRID; r++) for (let c = 0; c < GRID; c++) { const o = 3 * (r * GRID + c); M.V[o] = r - 8; M.V[o + 1] = c - 8; M.V[o + 2] = 0; }
  const lo = f32(-0.1);
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const n = r * N + c, t = NGRID + 4 * n, g = r * GRID + c;
    const corner = [[r, c], [r, c + 1], [r + 1, c + 1], [r + 1, c]];
    for (let k = 0; k < 4; k++) { const o = 3 * (t + k); M.V[o] = corner[k][0] - 8; M.V[o + 1] = corner[k][1] - 8; M.V[o + 2] = lo; }
    const [n0, n1, n2, n3] = [t, t + 1, t + 2, t + 3], g1 = g + 1, g11 = g + GRID + 1, g10 = g + GRID;
    M.fv.set([n1, n0, n2, n3, n2, n0, n0, n1, g, g1, g, n1, n1, n2, g1, g11, g1, n2, n2, n3, g11, g10, g11, n3, n3, n0, g10, g, g10, n0], 30 * n);
  }
  const V = M.V;
  for (let f = 0; f < nf; f++) {
    const [p0, p1, p2] = [3 * M.fv[3 * f], 3 * M.fv[3 * f + 1], 3 * M.fv[3 * f + 2]];
    const ax = f32(V[p0] - V[p1]), ay = f32(V[p0 + 1] - V[p1 + 1]), az = f32(V[p0 + 2] - V[p1 + 2]);
    const bx = f32(V[p2] - V[p1]), by = f32(V[p2 + 1] - V[p1 + 1]), bz = f32(V[p2 + 2] - V[p1 + 2]);
    let nx = f32(ay * bz - az * by), ny = f32(az * bx - ax * bz), nz = f32(ax * by - ay * bx);
    const len = f32(Math.sqrt(ny * ny + nx * nx + nz * nz));
    if (len === 0) { nx = 1; ny = 0; nz = 0; } else { const inv = f32(1 / len); nx = f32(nx * inv); ny = f32(ny * inv); nz = f32(nz * inv); }
    M.fn[3 * f] = nx; M.fn[3 * f + 1] = ny; M.fn[3 * f + 2] = nz;
    const shade = f32(((ny * 2 + nx + nz * 3) * 0.25 + 1) * 30);
    let col = trunc(trunc(E.rand() / 10000) + shade); if (col > 255) col = 255;
    M.fc[f] = col >> 1;
  }
  E.cam = Float32Array.of(4, 4, -8, 1, 0, 0, 0, 1, 0, 0, 0, 1);   // position, then the camera's x, y and z axes
  planeTables(E.planes, 40, 12);
  return M;
}

// 0x2d706(t): cube heights h = (sin(c t + b) + 1.05) a, and the faces' drawing order: cells are numbered 0x7ff downwards walking the
// columns from both ends toward the camera's column (and in each the rows toward the camera's row), so nearer cells draw later
export function animateCubeField(E, M, t) {
  const camRow = trunc(Math.floor(E.cam[0]) + 8), camCol = trunc(Math.floor(E.cam[1]) + 8);
  let order = 0x7ff;
  for (let i = 0, c = 0, dc = 1; i < N; i++, c += dc) {
    if (c >= camCol && dc > 0) { c = 16; dc = -dc; }
    for (let j = 0, r = 0, dr = 1; j < N; j++, r += dr) {
      if (r >= camRow && dr > 0) { r = 16; dr = -dr; }
      const n = r * N + c, P = M.cell, o = 4 * n;
      const h = f32((Math.sin(P[o + 2] * t + P[o + 1]) + 1.05) * P[o]);
      const corner = [[r, c], [r, c + 1], [r + 1, c + 1], [r + 1, c]];
      for (let k = 0; k < 4; k++) { const v = 3 * (NGRID + 4 * n + k); M.V[v] = corner[k][0] - 8; M.V[v + 1] = corner[k][1] - 8; M.V[v + 2] = h; }
      M.ord.fill(order, 10 * n, 10 * n + 10);
      order--;
    }
  }
}

// 0x2d24c: vertices to camera space, perspective 230/z around (160,100) for z > 0.4 (others keep their old screen position); faces with all
// three corners in front and not wholly off one side go into bucket ord (0..0x7ff), each bucket a stack
export function projectCubeField(E, M) {
  const cam = E.cam, P = [cam[0], cam[1], cam[2]], X = cam.subarray(3, 6), Y = cam.subarray(6, 9), Z = cam.subarray(9, 12), { V, C, sx, sy } = M;
  for (let i = 0; i < M.nv; i++) {
    const d = [f32(V[3 * i] - P[0]), f32(V[3 * i + 1] - P[1]), f32(V[3 * i + 2] - P[2])];
    const z = f32(dot(d, Z)), y = f32(dot(d, Y)), x = f32(dot(d, X));
    C[3 * i] = x; C[3 * i + 1] = y; C[3 * i + 2] = z;
    if (z > NEAR) { const s = 230 / z, sf = f32(s); sx[i] = trunc(s * x + 160); sy[i] = trunc(sf * y + 100); }
  }
  const side = (a, b, c, lo, hi) => (a >= hi) + (b >= hi) + (c >= hi) - (a < lo) - (b < lo) - (c < lo);
  for (let f = 0; f < M.nf; f++) {
    const a = M.fv[3 * f], b = M.fv[3 * f + 1], c = M.fv[3 * f + 2];
    if (C[3 * a + 2] < NEAR || C[3 * b + 2] < NEAR || C[3 * c + 2] < NEAR) continue;
    const h = side(sx[a], sx[b], sx[c], 0, 320); if (h === 3 || h === -3) continue;
    const v = side(sy[a], sy[b], sy[c], 0, 200); if (v === 3 || v === -3) continue;
    let k = M.ord[f]; if (k < 0) k = 0; else if (k >= 0x800) k = 0x7ff;
    M.next[f] = M.bucket[k]; M.bucket[k] = f + 1;
  }
}

// 0x2d510: buckets far to near (emptying them).  Each face: fog f = 9/z of its first corner (1 at most); front-facing triangles are filled
// flat into back with the face colour times f, Gouraud-filled into back2 with intensity 120/z per corner (at most 0xfc), and outlined
// in back with three antialiased lines of intensity 8f (at most 28, none below 2).
export function drawCubeField(E, M) {
  const { C, sx, sy } = M, back = E.back, back2 = E.back2, depthI = z => Math.min(trunc(120 / z), 0xfc);
  for (let k = 0x7ff; k >= 0; k--) {
    for (let f = M.bucket[k] - 1; f >= 0; f = M.next[f] - 1) {
      const a = M.fv[3 * f], b = M.fv[3 * f + 1], c = M.fv[3 * f + 2];
      const tri = [sx[a], sy[a], sx[b], sy[b], sx[c], sy[c]];
      const fog = f32(9 / C[3 * a + 2]);
      const col = fog >= 1 ? M.fc[f] : trunc(M.fc[f] * fog);
      if (triSetup(tri) <= 0 || !flatFill(back, FB, col)) continue;
      gouraud(back2, FB, [depthI(C[3 * a + 2]), depthI(C[3 * b + 2]), depthI(C[3 * c + 2])], tri);
      let I = trunc(fog * 8) & 255; if (I > 0x1c) I = 0x1c;
      if (I <= 1) continue;
      clipLine(back, FB, tri[0], tri[1], tri[2], tri[3], E.lut, I, SAT127);
      clipLine(back, FB, tri[4], tri[5], tri[2], tri[3], E.lut, I, SAT127);
      clipLine(back, FB, tri[0], tri[1], tri[4], tri[5], E.lut, I, SAT127);
    }
    M.bucket[k] = 0;
  }
}
