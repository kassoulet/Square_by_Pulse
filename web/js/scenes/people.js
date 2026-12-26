// Scene 0x390ab (from 3:36.2 to the end): "people".  117 grey 192x144 frames of a crowd (PEOPLE.LZW: LZW + an 8x8 DCT codec, js/lzw.js +
// js/dct.js) are cross-faded with a sine-modulated brightness, the 160x120 middle is doubled to 320x240, smeared by the radial zoom blur
// and the PULSE / SQUARE / 1997 box (logo.raw) is stamped on top.  The playback speed jumps back up every 32 rows of the music and decays.
// After the 117th frame the sequence starts again; the scene (and the demo) ends when the song position drops back to <= 8 (the module looping).
import { f32, trunc, pow, noise, SAT127, FB, W } from '../engine.js';
import { zoomBlur } from '../gfx.js';
import { lzwDecode } from '../lzw.js';
import { decodeFrames } from '../dct.js';

const NFRAMES = 117, FW = 192, FH = 144;   // the file holds 119 frames; the loop shows 0..117

// 0x3900b: the 160x120 window at (8,9) of a 192x144 frame, doubled to 320x240 with fixed averaging taps
export function up2x(s, d, off) {
  const at = (y, x) => s[(y + 9) * FW + x + 8];
  for (let y = 0; y < 120; y++) for (let x = 0; x < 160; x++) {
    const c = at(y, x), r = at(y, x + 1), b = at(y + 1, x), o = off + 2 * y * W + 2 * x;
    d[o] = c >> 1; d[o + 1] = (c + r) >> 2; d[o + W] = (b + c) >> 3; d[o + W + 1] = (r + 2 * c + b) >> 4;
  }
}

// the decoded frames: a pure function of PEOPLE.LZW, decoded once (the original decodes one frame whenever the playback needs the next)
let FRAMES = null;
function frames(E) {
  if (!FRAMES) { const f = E.file('people.lzw'); FRAMES = decodeFrames(lzwDecode(f, Infinity), NFRAMES + 1).map(x => x.pix); }
  return FRAMES;
}

export class People {
  static entry = 0x390ab;
  constructor(E) {
    const logo = E.tex(0);
    E.loadRaw('logo.raw', logo, 320, 200, 256);
    for (let i = 0; i < 64000; i++) logo[i] |= 0x80;            // the logo uses colours 128..255 (255 = transparent)
    E.palA.copyWithin(0x180, 0, 0x180);                         // with the first half of its palette
    for (let i = 0; i < 0x180; i++) E.palA[i] = trunc(i / 6);   // colours 0..127: grey ramp
    E.fadeFromBlack(0); E.fadeFromBlack(0);
    Object.assign(E.fade, { cur: 1, target: 0, step: f32(1 / 300) });   // fade in from black over 300 ticks
    this.out = new Uint8Array(FW * FH);
    frames(E); this.restart(E);
  }
  // 0x39175: (re)start the sequence
  restart(E) {
    if (E.pos >= 0xc20) { E.fadeFromBlack(0); Object.assign(E.fade, { cur: 0, target: 1, step: 0, force: 1 }); }
    this.frame = 0;     // frames decoded so far after the first
    this.p = 0;         // playback position (frame number + fraction), float
    E.poll();
    this.speed = 1;     // decays by 0.989 per tick, reset to 1 every 32 rows
    this.beat = 0;
  }
  step(E) {
    if (!(this.frame < NFRAMES && E.pos > 8)) { if (E.pos > 8) this.restart(E); else return false; }
    const dt = E.poll(), S = this.speed;
    this.p = f32((S + 0.2) * dt * 0.4 + this.p);
    this.speed = f32(pow(0.989, dt) * S);
    const beat = trunc(E.pos / 32); if (beat !== this.beat) { this.beat = beat; this.speed = 1; }
    let a = trunc(this.p);
    if (a + 1 > this.frame) { this.frame++; this.p = f32(this.p - a + this.frame + -1); }   // one more frame decoded: the position is re-based
    if (E.quiet) { E.present(E.back, FB + 20 * W, 200); return true; }   // the rest is drawn from p and speed alone
    // cross-fade of frames frame-1 and frame (frame 0 twice at the start), brightness amp, weights from the fraction
    const F = frames(E), A = F[Math.max(0, this.frame - 1)], B = F[this.frame];
    a = trunc(this.p); const fr = f32(this.p - a), fr1 = f32(1 - fr);
    const amp = f32((Math.sin(this.p * 0.2) * 0.3 + 0.69) * 128);
    const L = E.lut, t1 = trunc(amp * fr1) << 8, t2 = trunc(amp * fr) << 8, out = this.out;
    for (let i = 0; i < FW * FH; i++) out[i] = SAT127[L[t1 + A[i]] + L[t2 + B[i]]];
    up2x(out, E.back, FB);
    // zoom blur on rows 20..219, then the logo
    const g = this.speed * 0.42 + 0.5, gain = g > 0.93 ? f32(0.93) : f32(g), s = f32(this.p * 0.5);
    const cy = f32(noise(E, 0x48, s) * 50 + 100), cx = f32(noise(E, 0x86, s) * 50 + 160), o = FB + 20 * W;
    zoomBlur(E.back, o, cx, cy, gain, f32(-0.028));
    const logo = E.tex(0), d = E.back;
    for (let i = 0; i < 64000; i++) { const l = logo[i]; d[o + i] = l === 255 ? SAT127[d[o + i]] : l; }
    E.present(E.back, o, 200); return true;
  }
}
