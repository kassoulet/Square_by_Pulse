// Scene 0x366f2's 3D: the flat-file objects (3bulbe.dat, 3spike.dat, 1bulbe.dat, 1spike.dat: vertices and triangles with smoothed
// normals), their per-frame transform into camera space with a depth-bucketed face list, and the ray grid of the ellipsoid room.
import { f32, trunc, sqrt } from './engine.js';

// x87 fistp after __CHP (0x3b700): truncation, and the "integer indefinite" 0x80000000 when out of range
const fist = v => (v > -2147483649 && v < 2147483648) ? Math.trunc(v) : -0x80000000;
const bits = new Int32Array(1), fbits = new Float32Array(bits.buffer);
const asInt = x => { fbits[0] = x; return bits[0]; };   // a float compared as a signed integer (cmp DWORD, imm)

// 0x35c40: vertex count, face count, then per vertex three floats (x, z, y in that order in the file), scaled by 0.0421 (y by -0.0421), then per face
// four ints (three vertex indices and a fourth value kept as read).  Face normal = normalized (v0 - v1) x (v2 - v1) ((1,0,0) when
// degenerate), added into its three vertices' normals; then the vertex normals are normalized and each vertex gets a light value
// trunc((0.2 nx + 0.7 ny - 0.4 nz) * 64 + 64).
export function loadObject(file) {
  const dv = new DataView(file.buffer, file.byteOffset, file.byteLength); let p = 0;
  const i32 = () => { const v = dv.getInt32(p, true); p += 4; return v; }, fl = () => { const v = dv.getFloat32(p, true); p += 4; return v; };
  const nv = i32(), nf = i32(), V = new Float32Array(nv * 3), N = new Float32Array(nv * 3), col = new Int32Array(nv);
  for (let i = 0; i < nv; i++) { V[3 * i] = f32(fl() * 0.0421); V[3 * i + 2] = f32(fl() * 0.0421); V[3 * i + 1] = f32(fl() * -0.0421); }
  const fv = new Int32Array(nf * 3), f4 = new Int32Array(nf), fn = new Float32Array(nf * 3);
  const unit = (x, y, z) => {
    const len = f32(sqrt(y * y + x * x + z * z));
    if (len === 0) return [1, 0, 0];
    const k = f32(1 / len); return [f32(x * k), f32(y * k), f32(z * k)];
  };
  for (let f = 0; f < nf; f++) {
    const a = i32(), b = i32(), c = i32(); f4[f] = i32(); fv[3 * f] = a; fv[3 * f + 1] = b; fv[3 * f + 2] = c;
    const ax = f32(V[3 * a] - V[3 * b]), ay = f32(V[3 * a + 1] - V[3 * b + 1]), az = f32(V[3 * a + 2] - V[3 * b + 2]);
    const bx = f32(V[3 * c] - V[3 * b]), by = f32(V[3 * c + 1] - V[3 * b + 1]), bz = f32(V[3 * c + 2] - V[3 * b + 2]);
    const n = unit(f32(ay * bz - az * by), f32(az * bx - ax * bz), f32(ax * by - ay * bx));
    fn.set(n, 3 * f);
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) N[3 * v + k] = f32(N[3 * v + k] + n[k]);
  }
  for (let i = 0; i < nv; i++) {
    const n = unit(N[3 * i], N[3 * i + 1], N[3 * i + 2]); N.set(n, 3 * i);
    col[i] = trunc((n[1] * f32(0.7) + n[0] * f32(0.2) + n[2] * f32(-0.4)) * 64 + 64);
  }
  return { nv, nf, V, N, col, fv, f4, fn, pos: new Float32Array(3), M: new Float32Array(9),
    C: new Float32Array(nv * 3), RN: new Float32Array(nv * 3), vis: col.slice(), u: new Int32Array(nv), v: new Int32Array(nv),
    sx: new Int32Array(nv), sy: new Int32Array(nv), zi: new Int32Array(nv) };
}

// The depth buckets (0x131db8): 2048 singly linked face lists, nearest last; a face is pushed on the front of its list.
// Here a list is an array in insertion order (walk it backwards for the original's order); entries are [object, face].
export const newBuckets = () => Array.from({ length: 2048 }, () => []);

// 0x360e2(o, cam): object o (position o.pos, rotation o.M, rows) into the camera (cam: position, then the right, up and forward rows):
// R = cam rows x o.M, every vertex v -> R v + cam (o.pos - cam.pos); every normal rotated by R and mapped to the environment
// coordinates (u, v) = 128 n + 128; vertices with z >= 2 (an integer compare of the float) are projected (230 / z, centre 160, 100),
// get a depth zi = 5z and a size max(5, 40 g |nz| + 16) (g = 0x131dbc) in vis, the others vis = 0.  Each face with three visible
// corners and zi sum - 6 > 0 goes into bucket 0x7ff - min(sum - 6, 0x7ff).
export function transformObject(o, cam, g, zb) {
  const { V, N, C, RN, vis, u, v, sx, sy, zi, M } = o;
  const dx = f32(o.pos[0] - cam[0]), dy = f32(o.pos[1] - cam[1]), dz = f32(o.pos[2] - cam[2]);
  const T = [3, 6, 9].map(r => f32(dx * cam[r] + dy * cam[r + 1] + dz * cam[r + 2]));
  const R = new Float32Array(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) R[3 * r + c] = f32(cam[3 + 3 * r] * M[c] + cam[4 + 3 * r] * M[3 + c] + cam[5 + 3 * r] * M[6 + c]);
  const size = f32(g) * 40;
  for (let i = 0; i < o.nv; i++) {
    const x = V[3 * i], y = V[3 * i + 1], z = V[3 * i + 2], nx = N[3 * i], ny = N[3 * i + 1], nz = N[3 * i + 2];
    for (let r = 0; r < 3; r++) {
      C[3 * i + r] = f32(f32(x * R[3 * r] + y * R[3 * r + 1] + z * R[3 * r + 2]) + T[r]);
      RN[3 * i + r] = f32(nx * R[3 * r] + ny * R[3 * r + 1] + nz * R[3 * r + 2]);
    }
    u[i] = fist(RN[3 * i] * 128 + 128); v[i] = fist(RN[3 * i + 1] * 128 + 128);
    const cz = C[3 * i + 2];
    if (asInt(cz) >= 0x40000000) {
      const q = f32(230 / cz);
      vis[i] = Math.max(5, fist(Math.abs(RN[3 * i + 2]) * size + 16));
      zi[i] = fist(cz * 5); sx[i] = fist(q * C[3 * i] + 160); sy[i] = fist(q * C[3 * i + 1] + 100);
    } else vis[i] = 0;
  }
  for (let f = 0; f < o.nf; f++) {
    const a = o.fv[3 * f], b = o.fv[3 * f + 1], c = o.fv[3 * f + 2];
    if (!vis[a] || !vis[b] || !vis[c]) continue;
    const d = fist(((zi[a] + zi[b] + zi[c]) | 0) - 6);
    if (d <= 0) continue;
    zb[0x7ff - Math.min(d, 0x7ff)].push([o, f]);
  }
}

// 0x2696d(cam, L, sx, sy, sz, -, k, w): the 41x26 ray grid of the ellipsoid room sx x^2 + sy y^2 + sz z^2 = 1 seen from the camera
// inside it.  Ray d = k forward - 20 right - 12.5 up, stepped by right per column and up per row; far hit t = (sqrt|b^2 - 4ac| - b) / 2a;
// hit point Q = P + t d gives (u, v) = 900 (Qx, Qz) + 32768; the shade is 0 where the discriminant is below 0.05, else
// clamp(min(22000 / t, 0x2f00) + 9000 sum over the three lights L of max(0, (L.n)^8 - 0.3) - 2048, 0, 0x3c00) * w + 0x1000
// (n = Q normalized).
export function ellipsoidGrid(G, cam, L, s0, s1, s2, k, w) {
  const R1 = [0, 1, 2].map(i => f32(cam[6 + i] * f32(12.5))), R2 = [0, 1, 2].map(i => f32(cam[3 + i] * f32(20)));
  const D = [0, 1, 2].map(i => f32(f32(f32(cam[9 + i] * k) - R2[i]) - R1[i]));
  const rowStep = [0, 1, 2].map(i => f32(cam[6 + i] - f32(cam[3 + i] * f32(41))));
  const P = [cam[0], cam[1], cam[2]];
  const K = f32(P[1] * P[1] * s1 + P[0] * P[0] * s0 + P[2] * P[2] * s2 + -1);
  let sh = 0;
  for (let row = 0, o = 0; row < 26; row++) {
    for (let col = 0; col < 41; col++, o += 3) {
      const a = f32(D[1] * D[1] * s1 + D[0] * D[0] * s0 + D[2] * D[2] * s2);
      const b = f32((D[1] * P[1] * s1 + D[0] * P[0] * s0 + D[2] * P[2] * s2) * 2);
      const disc = b * b - a * 4 * K;
      const t = f32((sqrt(Math.abs(disc)) - b) / (a * 2));
      const Q = [0, 1, 2].map(i => f32(f32(D[i] * t) + P[i]));
      const n = f32(1 / sqrt(Q[1] * Q[1] + Q[0] * Q[0] + Q[2] * Q[2]));
      const Nx = f32(Q[0] * n), Ny = f32(Q[1] * n), Nz = f32(Q[2] * n);
      G[o] = fist(Q[0] * 900 + 32768); G[o + 1] = fist(Q[2] * 900 + 32768);
      if (!(disc >= 0.05)) G[o + 2] = 0;   // jb: also when unordered
      else {
        sh = Math.min(fist(22000 / t), 0x2f00);
        let acc = 0;
        for (let l = 0; l < 3; l++) {
          const dot = L[3 * l + 1] * Ny + L[3 * l] * Nx + L[3 * l + 2] * Nz;
          let x = dot * dot; x = x * f32(x); x = f32(x * f32(x) + -0.3);
          if (0 < x) acc = f32(acc + x);
        }
        sh = fist(f32(acc * 9000) + -2048 + f32(sh));
        G[o + 2] = (fist(Math.min(Math.max(sh, 0), 0x3c00) * w) + 0x1000) | 0;
      }
      for (let i = 0; i < 3; i++) D[i] = f32(D[i] + cam[3 + i]);
    }
    for (let i = 0; i < 3; i++) D[i] = f32(D[i] + rowStep[i]);
  }
}
