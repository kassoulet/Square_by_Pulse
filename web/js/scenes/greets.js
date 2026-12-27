// Scene 0x28f64 (1:48.7 - 2:12.8): "greets".  A noise-warped copy of baby.raw feeds back on itself (the previous frame, squeezed to 256
// columns, is warped again and mixed through a byte curve) next to its own mirror image, while the 15 greeting words fly toward the
// viewer, each blurred more the further it is from the focus distance.  From row 0x640 the picture nynaeve.raw comes into focus (a box blur
// whose radius shrinks with a Gaussian of the remaining time) on a 320x240 screen; at row 0x6a0 it fades to a dark blue.
import { f32, trunc, exp, FB, W, SAT127, SAT255 } from '../engine.js';
import { gridMap, scaledSprite, integral, boxBlur, rowBlur } from '../gfx.js';
import { newGrid, waveGrid, blendGridSwap, clampGrid } from '../grid.js';
import { textWidth, drawText } from '../font.js';
import { CURVE } from '../data.js';
import { WORD_EDGES } from '../staledata.js';

const WORDS = ['greets', 'fly', 'to', 'acme', 'tpolm', 'orange', 'bomb', 'cncd', 'fudge', 'ribbon', 'eclipse', 'all', 'our', 'friends', ' '];

// blur radius of the picture for the focus value k (1 = fully blurred, 0 = sharp): a Gaussian of (1-k)
const radius = (k, c, a, b) => { const q = (1 - k) * 7; return exp(-q * f32(q) * c) * a + b; };

export class Greets {
  static entry = 0x28f64;
  // half of every picture goes into the next one
  static warm = 64;
  static warmNext = 0;                       // the scenes after it use nothing of its pictures
  cold(E) { if (this.phase === 0) E.back.fill(0, FB, FB + 128000); }
  constructor(E) {
    const baby = E.file('baby.raw');
    E.palB.set(baby.subarray(0, 768));
    E.tex(0).fill(0); E.tex(1).fill(0); E.tex(0).set(baby.subarray(768, 768 + 0xc800));
    for (let i = 0; i < 65536; i++) E.tex(0)[i] &= 0x7f;
    this.blurTmp = new Uint8Array(0x8000); this.blurTab = new Uint8Array(0x4000);
    // the words: 512x64 bitmaps, text centred at x=256; position x,y from the noise table, depth -3i-6
    const N = E.K.tables.noise;
    this.words = WORDS.map((s, i) => {
      // the bitmap sits in a heap block: the blur reads 32 bytes past both ends (block headers and stale bytes of the original run)
      const blk = new Uint8Array(32 + 0x8000 + 32), bmp = blk.subarray(32, 32 + 0x8000);
      blk.set(WORD_EDGES.subarray(64 * i, 64 * i + 32)); blk.set(WORD_EDGES.subarray(64 * i + 32, 64 * i + 64), 32 + 0x8000);
      drawText(E, bmp, 0x100 - (textWidth(E, s) >> 1), s, 0x200);
      return { blk, x: N[0x7c + 2 * i] - 0x40, y: trunc((N[0x7d + 2 * i] - 0x40) / 2), z: -3 * i - 6 };
    });
    const ny = E.file('nynaeve.raw');
    this.nyPal = ny.slice(0, 768); this.pic = ny.slice(768, 768 + 0x12c00); this.out = new Uint8Array(0x12c00);
    this.I = new Int32Array(320 * 240); integral(this.I, this.pic, 240);
    Object.assign(E.fade, { cur: 0, target: 1, step: f32(1 / 300) });
    this.t = f32(39.9); E.poll(); this.nyFade = 0; this.k = 1; this.phase = 0;
    this.V = newGrid();
  }
  step(E) {
    const back = E.back, S = FB + 64000;   // the frame is built in the 200 rows below the visible buffer
    if (this.phase === 0) {
      if (E.pos < 0xa48 && this.k > 0) { this.feedbackFrame(E); return true; }
      // the picture is sharp: show it once with the palette of nynaeve.raw
      const r0 = radius(this.k, 0.105, 120, -1.5), r = r0 < 0.5 ? 0 : f32(r0);
      boxBlur(this.out, this.I, trunc(r), trunc(r), trunc(r + 1.5), trunc(r + 1.5), trunc(256 - this.k * 200), 240, 0);
      E.palA.set(this.nyPal); E.palB.set(this.nyPal);
      Object.assign(E.fade, { cur: 0, force: 1, step: 0 }); this.k = 0;
      this.phase = 1; E.present(this.pic, 0, 240); return true;
    }
    if (this.phase === 1) {
      if (E.pos < 0x6c0 && this.k < 1) {
        const dt = E.poll();
        if (E.pos > 0x6a0) {   // blur out again and fade toward dark blue
          this.k = f32(dt * 0.0065 + this.k); if (this.k > 1) this.k = 1;
          E.fade.step = 0; E.fadeFromColour(0, 5, 10, 15);
          E.fade.cur = f32(this.k * 1.2); if (E.fade.cur > 1) E.fade.cur = 1; E.fade.force = 1;
        }
        const r0 = radius(this.k, 0.1, 100, -1), r = r0 < 0 ? 0 : f32(r0);
        if (!E.quiet) boxBlur(this.out, this.I, trunc(r), trunc(r), trunc(r + 1.5), trunc(r + 1.5), trunc(256 - this.k * 200), 240, 0);
        E.present(this.out, 0, 240); E.fade.force = 1; return true;
      }
      this.phase = 2; back.fill(0, FB, FB + 0x12c00);
    }
    if (this.phase < 4) { this.phase++; E.present(back, FB, 240); return true; }
    return false;
  }
  feedbackFrame(E) {
    const back = E.back, S = FB + 64000, V = this.V, t = this.t, draw = !E.quiet;
    if (draw) {
      // the baby picture through a noise grid that swings left and right
      waveGrid(E, V, f32(t * 3), 26);
      let swing = f32(Math.sin(t) * 2.5); if (Math.sin(t) * 2.5 < -2) swing = -2; if (swing > 2) swing = 2;
      blendGridSwap(V, swing, -64, 0, 256, 200, 26); clampGrid(V, 10, 0, 300, 230);
      gridMap(E.tex(0), back, S, V, 25, 40);
      // feedback: the previous frame squeezed to 256 columns becomes a texture, warped again, averaged and mapped through the curve
      const sq = E.tex(1);
      for (let g = 0, s = FB, d = 0; g < 0xc80; g++, s += 20, d += 16) for (let k = 0; k < 4; k++) for (let b = 0; b < 4; b++) sq[d + 4 * k + b] = back[s + 5 * k + b];
      waveGrid(E, V, f32(t * 2 + 10), 26); blendGridSwap(V, f32(0.3), 2, 0, 266, 200, 26);
      const B2 = E.tex(2); gridMap(sq, B2, 0, V, 25, 40);
      for (let i = 0; i < 64000; i++) back[FB + i] = CURVE[(((B2[i] + B2[i + 1]) >> 1) + (back[S + i] >> 1)) >> 1];
      // next frame: the visible picture plus the mirrored baby picture on the left 256 columns
      const baby = E.tex(0);
      for (let y = 0; y < 200; y++) {
        const o = FB + y * W;
        for (let x = 0; x < 256; x++) back[o + 64000 + x] = SAT255[back[o + x] + (baby[y * 256 + 255 - x] >> 1)];
        for (let x = 256; x < 320; x++) back[o + 64000 + x] = back[o + x];
      }
    }
    // the words: each moves toward the viewer; odd words fly the other way (depth mirrored around 8)
    const dt = E.poll();
    this.words.forEach((w, i) => {
      w.z = f32(dt * 0.06 + w.z);
      if (!(w.z > 1 && w.z < 15)) return;
      if (i & 1) w.z = f32(16 - w.z);
      const z = w.z;
      if (draw) {
        let n = Math.abs(trunc((z - 8) * 10)); if (n >= 64) n = 63;
        rowBlur(this.blurTmp, 0, w.blk, 32, 0x200, 0x200, n + 1, 64, 0x80, this.blurTab, 0x4000, ((0x10000 - (n + 1) * 1000) / (n + 1)) | 0);
        const s = f32(10 / z), sx = trunc(w.x * s + 160), sy = trunc(w.y * s + 100), s3 = f32(s * 0.3);
        let bright = trunc(128 - z * 5); if (bright > 100) bright = 200 - bright;
        const h = f32(s3 * 64), wd = f32(s3 * 512);
        scaledSprite(back, S, trunc(f32(sx) - wd), trunc(f32(sy) - h), trunc(sx + wd), trunc(sy + h), this.blurTmp, 0, 0x200, 0x40, bright, SAT127);
      }
      if (i & 1) w.z = f32(16 - w.z);   // back (not exactly: the float rounding of 16-z twice is kept)
    });
    this.t = f32(dt * 0.00555 + t);
    if (!(E.pos > 0x640)) { E.present(back, S, 200); return; }
    // nynaeve.raw comes into focus over the picture: palette = baby's (stretched), fading to nynaeve's
    if (!this.nyFade) {
      for (let c = 0; c < 256; c++) E.palA.set(E.palB.subarray(3 * (c >> 1), 3 * (c >> 1) + 3), 3 * c);
      this.nyFade = 1; E.palB.set(this.nyPal); Object.assign(E.fade, { cur: 0, target: 1, step: f32(0.0001) });
    }
    const r0 = radius(this.k, 0.1, 100, -1), r = r0 < 0 ? 0 : f32(r0);
    if (!E.quiet) boxBlur(this.out, this.I, trunc(r), trunc(r), trunc(r + 1.5), trunc(r + 1.5), trunc(256 - this.k * 200), 240, 0);
    const m = trunc(this.k * 255) << 8; E.fade.cur = f32(1 - this.k);
    this.k = f32(this.k - dt * 0.0055); if (this.k < 0) this.k = 0;
    const L = E.lut, out = this.out;
    if (!E.quiet) for (let i = 0; i < 64000; i++) out[0x1900 + i] = SAT255[L[m + back[S + i]] + out[0x1900 + i]];
    E.present(out, 0, 240); E.fade.force = 1;
  }
}
