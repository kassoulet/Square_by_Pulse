// Scene 0x29a81 (0:00 - 0:21): the opening.  Part 1 (until row 0x3c), shown at 320x480: the compo2.raw portrait, over which a sun flare
// (sunflare.raw) pops up at a random place every 8 rows, grows and fades; the flares feed a 320x240 glow plane that a 4-tap blur smears
// every frame; the plane, doubled to 480 rows with a random dither, lights the portrait through the multiply table, and the result is
// crossfaded with the plain portrait by the flicker level.  Part 2 (from row 0x3c): the portrait comes into focus through a shrinking box
// blur (its summed-area table), then (row 0x70) a plasma (plasma.raw through a sliding remap, mapped through a noise-warped grid) takes
// its place; under both, the lower 128 rows show the sqre.raw "SQUARE" logo through a widening row blur and a smearing 7-tap glow,
// turned into colours by the title.gst table.  At row 0x80 the scene ends on a white frame.
import { f32, trunc, sqrt, FB, SAT127, SAT255, CALLBACKS } from '../engine.js';
import { scaledSprite, summedArea, satBlur, rowBlur, gridMap, } from '../gfx.js';
import { waveGrid, COLS } from '../grid.js';
import { exp } from '../x87math.js';

const SEG = 0x10000, PIC = 1 * SEG;   // the portrait: 320x480 bytes from buffer 1 on (it spans buffers 1-3)
const BELOW = 0x25800;                 // bytes of the picture, and of the rows below it that part 1 carries along

export class Plasma {
  static entry = 0x29a81;
  static LOGO = 160;                         // frames before the end that part 2's glow planes are run for when only what the scene leaves behind counts
  constructor(E) {
    const mem = E.mem, c = E.file('compo2.raw');
    E.palA.set(c.subarray(0, 0x180), 0x180); E.palA.set(c.subarray(0x180, 0x300), 0);
    mem.set(c.subarray(0x300, 0x300 + 0x25800), PIC);
    const sq = E.tex(4), s = E.file('sqre.raw');   // sqre.raw (used by part 2), halved
    sq.fill(0); sq.set(s.subarray(0, 0xa000), 0x2000);
    for (let i = 0; i < 0xa000; i++) sq[i] >>= 1;
    const fl = E.tex(0); fl.set(E.file('sunflare.raw').subarray(0, 0x10000));   // the flare, halved, cut to a disc of radius 128
    for (let i = 0; i < 0x10000; i++) { fl[i] >>= 1; const dx = (i & 255) - 128, dy = (i >> 8) - 128; if (dx * dx + dy * dy > 0x4000) fl[i] = 0; }
    E.palA.set(E.file('debut.pal').subarray(0, 0x300));
    Object.assign(E.fade, { target: 0, cur: 0, force: 1 }); CALLBACKS.palfade(E);   // 0x2c78c: the palette shown at once
    E.tex(6).set(E.file('title.gst').subarray(0, 0x10000));
    E.poll();
    // two 320x250 glow planes (frame and next frame), used from their second row
    this.glow = [new Uint8Array(0x13880), new Uint8Array(0x13880)];
    this.cx = 200; this.cy = 50; this.a = 0; this.b = 0; this.lastBeat = 0;
    E.addCallback('plasmaFlicker', 0);
    this.part = 1;
  }
  step(E) {
    if (this.part === 1) {
      if (E.pos < 0x3c) return this.part1(E);
      E.removeCallback('plasmaFlicker'); this.part = 2; this.setup2(E);
    }
    if (this.part === 2) {
      if (this.phase < 2) return this.part2(E);
      // 0x29a18: palette all white, shown at once; mode 13h; a white frame
      E.palA.fill(0xff); Object.assign(E.fade, { target: 0, cur: 0, force: 1 }); CALLBACKS.palfade(E);
      E.back.fill(0xff, FB, FB + 0xfa00); E.present(E.back, FB, 200);
      this.part = 3; return true;
    }
    return false;
  }
  setup2(E) {
    const mem = E.mem, back = E.back;
    this.endBelow(back);
    this.glow = null;
    this.sat = new Int32Array(0x96000 / 4); summedArea(this.sat, mem, PIC, 480);
    for (let i = PIC; i < PIC + 0x25800; i++) mem[i] |= 0x80;
    back.set(mem.subarray(PIC, PIC + 0x25800), FB);
    // two 320x128 glow planes for the logo (used from their second row), the remap table (0x200 bytes; part 2b rewrites its first half),
    // the row blur's ramp
    this.plane = [new Uint8Array(0xa280), new Uint8Array(0xa280)];
    this.tbl = new Uint8Array(0x200); for (let i = 0; i < 0x200; i++) this.tbl[i] = i > 0x100 ? i - 0x100 : 0;
    this.ramp = new Uint8Array(0x4000);
    this.grid = new Int32Array(3 * (COLS + 1) * 31);   // 0x12a544, 31 rows here
    this.a = 0; this.q = 0; this.p = 0; this.phase = 0;
    E.poll();
  }
  part2(E) {
    const mem = E.mem, back = E.back, lut = 8 * SEG, tbl = this.tbl;
    if (this.phase !== 0) {
      // the plasma: plasma.raw (buffer 1) through a sliding, halving remap into buffer 0, mapped through the warped grid
      if (!E.quiet) {
        const off = trunc(this.p * 15.2 + -256);
        for (let i = 0; i < 256; i++) { let v = off + i; if (v < 0) v = 0; if (v > 255) v = 255; tbl[i] = v >> 1; }
        const t0 = E.tex(0); for (let i = 0; i < 0x10000; i++) t0[i] = tbl[mem[PIC + i]];
        waveGrid(E, this.grid, f32(this.a * 0.053), 31);
        gridMap(t0, back, FB, this.grid, 30, COLS, 320, 4);
      }
      if (E.pos >= 0x80) this.phase = 2;
    } else {
      // the portrait coming into focus: blur radius e = 120 exp(-0.11 s^2) - 2, s = 6 - 0.002151 q^1.5
      let s = f32(6 - sqrt(this.q) * this.q * 0.002151); if (0 > s) s = 0;
      const ed = exp(-s * s * 0.11) * 120 + -2; let e = f32(ed); if (ed < 0.5) e = 0;
      if (E.quiet) ;   // the picture is made anew every frame
      else if (0 < e) {
        const e2 = f32(e * 2);
        satBlur(back, FB, this.sat, trunc(e + 1.5), trunc(1 + e2), trunc(e), trunc(e2), trunc(256 - e * 7), 480, 0);
        for (let i = FB; i < FB + 0x25800; i++) back[i] |= 0x80;
      } else back.set(mem.subarray(PIC, PIC + 0x25800), FB);
      if (E.pos > 0x70) {
        this.p = 0; this.phase = 1;
        mem.set(E.file('plasma.raw').subarray(0, 0x10000), PIC);
        E.poll();
      }
    }
    // the logo: sqre.raw (buffer 4 + 0x2000, 320x128) row-blurred with a width that grows from 1 to 64 into buffer 5
    if (E.skip(Plasma.LOGO)) this.empty = true;
    else this.logo(E);
    E.present(back, FB, 480);
    const dt = E.poll();
    this.a = f32(this.a + dt * 0.22);
    if (E.pos > 0x50) this.q = f32(this.q + dt * 0.32);
    this.p = f32(this.p + dt * 0.3);
    return true;
  }
  logo(E) {
    const mem = E.mem, back = E.back, tbl = this.tbl;
    if (this.empty) { this.empty = false; for (const p of this.plane) p.fill(0); }
    let k = trunc(64 - this.a); if (k < 0) k = 0; if (k >= 0x40) k = 0x3f;
    const f = f32(1 - k * 0.015625), n = k + 1;
    const step = trunc(f32((0x10000 - 1000 * n) * f) / n);
    const b5 = E.tex(5), SQ = 4 * SEG + 0x2000;
    rowBlur(b5, 0, mem, SQ, 0x140, 0x140, n, 0x80, 0x50, this.ramp, 0x4000, step);
    // glow: 7 taps (-2, -1, 0, +1, +2, up, down) / 8 plus the blurred logo, saturated
    this.plane.reverse(); const [Q, P] = this.plane, G = 0x140;
    for (let i = 0; i < 0xa000; i++) {
      const j = G + i;
      Q[j] = SAT255[((P[j - 2] + P[j + 2] + P[j - 320] + P[j - 1] + P[j] + P[j + 1] + P[j + 320]) >> 3) + b5[i]];
    }
    // rows 176..303: title.gst colour table [frame pixel][tbl[(glow >> 1) - logo]]
    const T6 = E.tex(6), O = FB + 0xdc00;
    if (!E.quiet) for (let i = 0; i < 0xa000; i++) back[O + i] = T6[(back[O + i] << 8) + tbl[(Q[G + i] >> 1) - mem[SQ + i] + 0x100]];
  }
  part1(E) {
    const back = E.back, mem = E.mem, lut = 8 * SEG, G = 0x140;   // lut: the multiply table (buffer 8), read through E.mem
    const beat = E.pos >> 3;
    if (beat !== this.lastBeat) {   // a new flare
      this.lastBeat = beat; E.flicker = f32(E.flicker + 0.5); this.a = 0;
      this.cx = Math.abs(E.rand()) % 320; this.cy = Math.abs(E.rand()) % 200;
    }
    const dt = E.poll();
    this.a = f32(dt * 0.1 + this.a);
    if (E.pos > 0x2c) this.b = f32(this.b + dt * 0.85);
    const [cur, nxt] = this.glow, glow = !E.skip(0);   // part 2 has no use for it
    if (glow && this.a < 1) {   // the flare: radius 150..400, brightness up to 0.5 then down again
      const r = trunc(this.a * 250 + 150);
      const w = this.a > 0.5 ? f32(1 - this.a) : this.a;
      scaledSprite(cur, G, this.cx - r, this.cy - r, this.cx + r, this.cy + r, E.tex(0), 0, 256, 256, trunc(w * 405), SAT127);
    }
    // 480 rows: glow row y/2 plus a 2-bit dither (rnd4 at a random offset per row) selects a row of the multiply table for the portrait
    const rnd4 = E.K.tables.rnd4;
    for (let y = 0, o = FB, p = PIC; y < 480; y++) {
      const g = G + (y >> 1) * 320, d = E.rand() & 0x1ff; if (E.quiet) continue;
      for (let x = 0; x < 320; x++) back[o++] = mem[lut + (((rnd4[d + x] * 4 + cur[g + x]) << 8) + mem[p++])];
    }
    // the glow plane: 4-neighbour average, times 125/128 (multiply table row 125), into the other plane; then they swap
    if (glow) for (let i = G; i < G + 0x12c00; i++) nxt[i] = mem[lut + 0x7d00 + ((cur[i - 1] + cur[i + 1] + cur[i - 320] + cur[i + 320]) >> 2)];
    this.glow.reverse();
    // 0x31c33: crossfade with the portrait, k/128 of it (k = 100 flicker + b): T[k][pic] + T[128-k][frame], 8-bit, top bit flipped;
    // it runs over 960 rows (the portrait side reads on into buffers 4-5), as the original's loop count says
    // (undrawn frames too do the rows below the picture, each fed by its own last value: wire's blur reads there)
    let k = trunc(E.flicker * 100 + this.b); if (k > 0x80) k = 0x80; if (k < 0) k = 0;
    const kp = k << 8, kb = (0x80 - k) << 8;
    if (E.quiet) this.below(E, kp, kb);
    else { this.endBelow(back); for (let i = 0; i < 0x4b000; i++) back[FB + i] = ((mem[lut + kp + mem[PIC + i]] + mem[lut + kb + back[FB + i]]) & 255) ^ 0x80; }
    E.present(back, FB, 480);
    return true;
  }
  // The rows below the picture in undrawn frames. What becomes of a pixel there depends only on its own value and the portrait's, which stays;
  // so the pixels are sorted into the pairs of the two that occur (some hundreds), and only these are carried on.
  below(E, kp, kb) {
    const back = E.back, mem = E.mem, lut = 8 * SEG;
    if (!this.pairs) {
      const number = new Int32Array(0x10000).fill(-1), pairs = [], which = new Uint16Array(BELOW);
      for (let i = 0; i < BELOW; i++) { const v = mem[PIC + BELOW + i] << 8 | back[FB + BELOW + i]; if (number[v] < 0) { number[v] = pairs.length; pairs.push(v); } which[i] = number[v]; }
      this.pairs = Uint16Array.from(pairs); this.which = which;
    }
    const pairs = this.pairs;
    for (let j = 0; j < pairs.length; j++) { const pic = pairs[j] & 0xff00; pairs[j] = pic | ((mem[lut + kp + (pic >> 8)] + mem[lut + kb + (pairs[j] & 255)]) & 255) ^ 0x80; }
  }
  endBelow(back) {
    if (!this.pairs) return;
    for (let i = 0; i < BELOW; i++) back[FB + BELOW + i] = this.pairs[this.which[i]] & 255;
    this.pairs = this.which = null;
  }
}
