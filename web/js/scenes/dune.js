// Scene 0x338a5 (3:27.8 - 3:31.8): "dune".  A 256x256 texture (dunetex.raw) is mapped through a 41x26 vertex grid that three layers of
// sine noise keep wobbling, the result is smeared by the radial zoom blur toward a wandering centre, and every 16 rows of the music the
// palette flips to its negative and fades back (the DAC is written inverted on alternate flips).
import { f32, trunc, noise, FB } from '../engine.js';
import { gridMap, zoomBlur } from '../gfx.js';

const COLS = 40, ROWS = 26;   // vertices: 41 x 26, blocks: 40 x 25

// 0x28b7f: vertex (u, v) of every grid point from five noise curves of time t and the grid position
export function waveGrid(E, V, t, rows) {
  const noise_ = (e, x) => noise(E, e, f32(x));   // the curves take a float argument
  for (let j = 0, k = 0; j < rows; j++) for (let i = 0; i <= COLS; i++, k += 3) {
    const s1 = f32(noise_(0x17, j * 0.4 + t) + noise_(0xb, i * 0.5 + t));
    const s2 = f32(noise_(0x48, (i + j) * 0.3 + t) + noise_(0x40, i * j * 0.008 + t * -2.35));
    V[k] = trunc(noise_(0x64, t - (s1 + s2) * 8) * 38400 + 32768);
    V[k + 1] = trunc(noise_(0xc8, (s1 - s2) * 8 + t * 1.24) * 38400 + 32768);
  }
}

// 0x28cfa: pull the grid toward the regular grid spanning (x0,y0)-(x1,y1) (texture pixels): p = p*w + regular*(1-w)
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

export class Dune {
  static entry = 0x338a5;
  constructor(E) {
    this.V = new Int32Array(3 * (COLS + 1) * ROWS); this.t = 0; this.phase = 0;
    // dunetex.raw = 768-byte palette + 256x256 texture; the palette is then replaced by an orange ramp and the texture darkened to 60%
    const f = E.file('dunetex.raw'), tex = E.tex(0);
    E.palA.set(f.subarray(0, 768)); tex.set(f.subarray(768, 768 + 65536));
    for (let i = 0; i < 256; i++) { E.palA[3 * i] = Math.min(i, 63); E.palA[3 * i + 1] = Math.min(i >> 1, 63); E.palA[3 * i + 2] = Math.min(i >> 2, 63); }
    for (let i = 0; i < 65536; i++) tex[i] = trunc(tex[i] * 0.6) & 255;
    E.fadeFromWhite(60);
    this.lastBeat = E.pos;
  }
  // one frame; false when the scene has ended
  step(E) {
    if (this.phase === 0) {
      if (E.pos < 0xbc0) {
        const dt = E.poll();
        this.t = f32(dt * 0.03 + this.t);
        waveGrid(E, this.V, this.t, ROWS);
        blendGrid(this.V, f32(0.5), 0, 0, 256, 256, ROWS);
        gridMap(E.tex(0), E.back, FB, this.V, ROWS - 1, COLS);
        const beat = trunc(E.pos / 16);
        if (beat !== this.lastBeat) { this.lastBeat = beat; E.fadeFromInverse(30); E.invert = 1 - E.invert; }
        const s = f32(this.t * 3);
        zoomBlur(E.back, FB, f32(noise(E, 0x86, s) * 50 + 160), f32(noise(E, 0x48, s) * 50 + 100), f32(0.85), f32(-0.025));
        E.present(E.back, FB, 200); return true;
      }
      this.phase = 1; E.invert = 0; E.back.fill(0, FB, FB + 64000);
    }
    if (this.phase < 3) { this.phase++; E.present(E.back, FB, 200); return true; }
    return false;
  }
}
