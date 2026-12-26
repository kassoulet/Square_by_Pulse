// Scene 0x31f0a (from about 99 s): "dna".  The picture fond2.raw with a DNA model (dna.mol) as a wireframe of antialiased lines, twice
// (in place, and mirrored and stretched), seen by a camera that wanders on noise curves and looks at a second, slower noise point.
// Over it, one frame per new song row of the "secret zebou" animation (ZEBOU.LZW, 68 frames of 320x200, any non-zero pixel stamped in
// colour 0x55 with a random jitter of 0..4 pixels); each row then shaded by the wandering stripes (as in the cubes scene); the palette
// flashes inverted every 32 rows (and on the first frame).
import { f32, noise, FB, SAT127, CALLBACKS } from '../engine.js';
import { loadMol, transformMol, wireMol } from '../molecule.js';
import { stripes, rowShade } from '../gfx.js';
import { lzwDecode } from '../lzw.js';

// 0x2c9b1: the stripes' tick callback (the same one as the cubes scene)
CALLBACKS.stripes = CALLBACKS.stripes || (E => stripes(E, null, 0, 0x1e, 6, -4));
const fromBits = b => new Float32Array(new Uint32Array([b]).buffer)[0];
function unit(V) {
  const l = f32(Math.sqrt(V[1] * V[1] + V[0] * V[0] + V[2] * V[2]));
  if (l === 0) { V[0] = 1; V[1] = 0; V[2] = 0; return; }
  const r = f32(1 / l); V[0] = f32(V[0] * r); V[1] = f32(V[1] * r); V[2] = f32(V[2] * r);
}
let ZEBOU = null;   // the decoded stream: per frame 0x320 bytes (read and overwritten) and the 0xfa00-byte picture

export class Zebou {
  static entry = 0x31f0a;
  constructor(E) {
    E.fadeFromWhite(0);
    Object.assign(E.fade, { cur: 1, target: fromBits(0x3f7fbe77), step: fromBits(0x3ba3d70a) });
    E.loadRaw('fond2.raw', E.tex(0), 320, 200, 256);
    E.loadFad('dna.fad');
    this.mol = loadMol(E.file('dna.mol'));
    this.cam = Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1);   // position, then the rows right, up, forward
    this.t = 0;                                // [ebp+0x7e]
    this.pat = E.pos;                          // [ebp+0x5a]: the raw position, so the first frame already counts as a change (pos / 32 differs)
    E.addCallback('stripes', 0);
    E.fade.target = 0;
    this.lastPos = 0; this.n = 0; this.jx = 0; this.jy = 0;
    this.shade = new Uint8Array(200);          // 0x12a47c
    if (!ZEBOU) ZEBOU = lzwDecode(E.file('zebou.lzw'), 0x44 * 0x10320);
    this.zp = 0;                               // read position in the stream
    this.buf = new Uint8Array(0xfa00);
  }
  step(E) {
    if (E.pos >= 0x520) { E.removeCallback('stripes'); return false; }
    const dt = E.poll();
    this.t = f32(dt * 0.04 + this.t);
    const pat = E.pos >> 5;
    if (pat !== this.pat) { this.pat = pat; E.fadeFromInverse(16); }
    // the camera: position on three noise curves, looking at three slower ones 11 units of t behind; up carried over from the last frame
    const t = this.t, C = this.cam;
    const pz = f32(noise(E, 0x1f, t) * 20), py = f32(noise(E, 0x15, t) * 40), px = f32(noise(E, 0xb, t) * 40);
    C[0] = px; C[1] = py; C[2] = pz;
    const t2 = f32(t + -11);
    const qz = f32(noise(E, 0x1f, t2) * 10), qy = f32(noise(E, 0x15, t2) * 10), qx = f32(noise(E, 0xb, t2) * 10);
    const F = Float32Array.of(qx - px, qy - py, qz - pz); unit(F); C.set(F, 9);
    const U = C.subarray(6, 9), R = Float32Array.of(U[1] * F[2] - U[2] * F[1], U[2] * F[0] - U[0] * F[2], U[0] * F[1] - U[1] * F[0]);
    unit(R); C.set(R, 3);
    const U2 = Float32Array.of(F[1] * R[2] - F[2] * R[1], F[2] * R[0] - F[0] * R[2], F[0] * R[1] - F[1] * R[0]); unit(U2); C.set(U2, 6);
    const a = f32(t * 0.3), c = f32(Math.cos(a)), s = f32(Math.sin(a));
    this.mol.M.set([c, s, 0, -s, c, 0, 0, 0, 1]);
    const back = E.back, draw = !E.quiet; if (draw) back.set(E.tex(0).subarray(0, 0xfa00), FB);
    // a new animation frame on every new song row (68 at most; after that the last one stays), with a new jitter
    if (E.pos !== this.lastPos) {
      if (this.n < 0x44) { this.zp += 0x320; this.buf.set(ZEBOU.subarray(this.zp, this.zp + 0xfa00)); this.zp += 0xfa00; this.n++; }
      this.lastPos = E.pos; this.jx = E.rand() % 5; this.jy = E.rand() % 5;
    }
    const o = FB + this.jx + 320 * this.jy, b = this.buf;
    if (draw) for (let i = 0; i < 0xfa00; i++) if (b[i]) back[o + i] = 0x55;
    if (draw) { transformMol(this.mol, C.subarray(0, 3), C.subarray(3, 12));
      wireMol(back, FB, this.mol, E.lut, SAT127); }
    stripes(E, this.shade, 0, 0x22, 5, -6);
    const noiseRow = E.rand(); if (draw) rowShade(back, FB, this.shade, 0, noiseRow, E.tex(7), E.K.tables.rnd4);
    E.present(back, FB, 200);
    return true;
  }
}
