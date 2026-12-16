// Scene 0x29a81 (0:00 - 0:21): the opening.  Part 1 (until row 0x3c), shown at 320x480: the compo2.raw portrait, over which a sun flare
// (sunflare.raw) pops up at a random place every 8 rows, grows and fades; the flares feed a 320x240 glow plane that a 4-tap blur smears
// every frame; the plane, doubled to 480 rows with a random dither, lights the portrait through the multiply table, and the result is
// crossfaded with the plain portrait by the flicker level.  Part 2 (from row 0x3c): not ported yet.
import { f32, trunc, FB, SAT127, CALLBACKS } from '../engine.js';
import { scaledSprite } from '../gfx.js';

const SEG = 0x10000, PIC = 1 * SEG;   // the portrait: 320x480 bytes from buffer 1 on (it spans buffers 1-3)

export class Plasma {
  static entry = 0x29a81;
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
      E.removeCallback('plasmaFlicker'); this.part = 2;
    }
    return false;   // part 2: not ported yet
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
    const [cur, nxt] = this.glow;
    if (this.a < 1) {   // the flare: radius 150..400, brightness up to 0.5 then down again
      const r = trunc(this.a * 250 + 150);
      const w = this.a > 0.5 ? f32(1 - this.a) : this.a;
      scaledSprite(cur, G, this.cx - r, this.cy - r, this.cx + r, this.cy + r, E.tex(0), 0, 256, 256, trunc(w * 405), SAT127);
    }
    // 480 rows: glow row y/2 plus a 2-bit dither (rnd4 at a random offset per row) selects a row of the multiply table for the portrait
    const rnd4 = E.K.tables.rnd4;
    for (let y = 0, o = FB, p = PIC; y < 480; y++) {
      const g = G + (y >> 1) * 320, d = E.rand() & 0x1ff;
      for (let x = 0; x < 320; x++) back[o++] = mem[lut + (((rnd4[d + x] * 4 + cur[g + x]) << 8) + mem[p++])];
    }
    // the glow plane: 4-neighbour average, times 125/128 (multiply table row 125), into the other plane; then they swap
    for (let i = G; i < G + 0x12c00; i++) nxt[i] = mem[lut + 0x7d00 + ((cur[i - 1] + cur[i + 1] + cur[i - 320] + cur[i + 320]) >> 2)];
    this.glow.reverse();
    // 0x31c33: crossfade with the portrait, k/128 of it (k = 100 flicker + b): T[k][pic] + T[128-k][frame], 8-bit, top bit flipped;
    // it runs over 960 rows (the portrait side reads on into buffers 4-5), as the original's loop count says
    let k = trunc(E.flicker * 100 + this.b); if (k > 0x80) k = 0x80; if (k < 0) k = 0;
    const kp = k << 8, kb = (0x80 - k) << 8;
    for (let i = 0; i < 0x4b000; i++) back[FB + i] = ((mem[lut + kp + mem[PIC + i]] + mem[lut + kb + back[FB + i]]) & 255) ^ 0x80;
    E.present(back, FB, 480);
    return true;
  }
}
