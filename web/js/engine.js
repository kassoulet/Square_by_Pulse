// The demo "engine" of SQUARE (the code around 0x1c000 of the original): clock, song position, the 8-slot tick-callback registry,
// the palette crossfade the 60 Hz timer interrupt runs, the frame flip, rand(), the start-up tables and the shared buffers.
// Every scene module (js/scenes/*.js) works on one Engine object.
//
// Time model: every flip is followed by one 60 Hz timer tick, i.e. 60 frames per second, the finest step of the original's clock (tpf = 1).
// The original has no such limit: it flips as soon as a frame is drawn. The emulator's reference runs have two ticks per flip (tpf = 2, 30
// frames per second); the node tools can still run the port that way to compare with them.
// The song position is order*64+row of the XM at time tick/60 (assets/xm_times.json).
//
// Floating point: the original sets the x87 to 53-bit precision, round to nearest (control word 0x127f), so its arithmetic is plain
// JavaScript double arithmetic; stores to 32-bit floats round (f32 below) and every float->int conversion of the C code truncates (trunc).

export const f32 = Math.fround, trunc = Math.trunc;
// x87 fist/fistp with the default rounding mode: round to nearest, ties to even
export function rint(x) { const r = Math.round(x); return (r - x === 0.5 && (r & 1)) ? r - 1 : r; }

// Watcom libm wrappers: arguments out of the domain go through the math error handler, whose result is 0 for sqrt and exp(NaN), -inf for log(<=0)
export const sqrt = x => (x >= 0 ? Math.sqrt(x) : 0);
export const log = x => (x > 0 ? Math.log(x) : (x === 0 || x < 0) ? -Infinity : NaN);
export const exp = x => (x !== x ? 0 : Math.exp(x));
// pow() of the Watcom runtime: an integer exponent is done by square-and-multiply (each product rounded to a double, like the x87 at 53 bits);
// other exponents go through exp(y * log2|x| * ln2) (the x87 sequence differs from Math.pow by rounding only)
export function pow(x, y) {
  if (x === 0) return 0;
  if (Number.isInteger(y) && Math.abs(y) >= 1 && Math.abs(y) < 2 ** 240) {
    let k = Math.abs(y), a = x; while (!(k & 1) && k > 1) { a = a * a; k = Math.floor(k / 2); }
    k = Math.floor(k / 2); let c = a, r = a; while (k) { c = c * c; if (k & 1) r = r * c; k = Math.floor(k / 2); }
    return y < 0 ? 1 / r : r;
  }
  return Math.exp(Math.log2(Math.abs(x)) * (y * Math.LN2));
}
// the byte table at 0x1062b8 (initialised data of the EXE): min(i, 127), followed by zeros
export const SAT127 = new Uint8Array(512); for (let i = 0; i < 256; i++) SAT127[i] = Math.min(i, 127);
// the 512-byte table just before it (0x1060b8): min(i, 255)
export const SAT255 = new Uint8Array(512); for (let i = 0; i < 512; i++) SAT255[i] = Math.min(i, 255);

export const W = 320;               // every frame buffer is 320 bytes wide
export const FB = 0xa00;            // frame buffers start with 8 guard rows
const SEG = 0x10000;
const NOT_SAVED = ['K', 'scene', 'leadIn', 'skipped'];
const BACK2 = 0x4c408;               // offset of back2 from back in the frame memory

// tick callbacks (the registry of 0x1c9c5): name -> function(E); scene modules add their own (e.g. scenes/cubes.js 'stripes').  Type 1 = run by the timer interrupt, type 0 = run by the scene's poll, once per elapsed tick
// 0x1e255: a random number in [-x, x) (rand() centred, scaled by x/16384)
export const rnd = (E, x) => (E.rand() - 0x4000) * f32(x) * f32(6.103515625e-05);

export const CALLBACKS = {
  // 0x29a3b: the opening scene's flicker level (0x121810), decaying by 0.8 per tick with random kicks; registered by part 1 of scene
  // 0x29a81 and removed when it ends (0x2a03e).  The JUMP-capture goldens of 0x2edbd and 0x338a5 start from a snapshot taken during that
  // part and so still carry it: their tests need it, the real demo does not run it there.
  plasmaFlicker(E) {
    E.flicker = f32(E.flicker * 0.8);
    if ((E.rand() & 255) < 5) E.flicker = f32(E.flicker + Math.abs(rnd(E, 0.5)));
  },
  // 0x260d5: move the crossfade weight toward its target and program the whole DAC with palA*(1-w) + palB*w (optionally inverted)
  palfade(E) {
    const F = E.fade;
    if (!(F.force > 0) && F.cur === F.target) return;
    F.force--;
    if (F.cur < F.target) { const s = F.step + F.cur; F.cur = f32(s); if (s > F.target) F.cur = F.target; }   // the comparison uses the unrounded sum
    else if (F.cur > F.target) { const s = F.cur - F.step; F.cur = f32(s); if (s < F.target) F.cur = F.target; }
    const w = F.cur, w1 = f32(1 - w), A = E.palA, B = E.palB, D = E.dac;
    for (let i = 0; i < 768; i++) {
      let v = trunc(A[i] * w1 + B[i] * w); if (v < 0) v = 0; if (v > 63) v = 63;
      D[i] = E.invert ? 63 - v : v;
    }
  },
};

export class Engine {
  // xm: assets/xm_times.json; pak: js/pak.js pakOpen(SQUARE.PAK); files: other original files by lower-case name (people.lzw, zebou.lzw)
  constructor(xm, pak, files = {}, tpf = 1) {
    this.holdFlight = true;            // scenes/canyon.js, tpf = 1 only: keep the flight at its 30-picture speed (tools/ratecheck.mjs turns it off)
    this.tpf = tpf;                    // 60 Hz timer ticks per flip: 1 in the player (60 pictures a second); 2 = the emulator reference runs (node tools only)
    this.K = { xm, times: xm.rows.map(r => r[2]), pak, files, tables: startupTables() };   // constant: not part of a checkpoint
    this.tick = 0; this.lastTick = 0; this.pos = 0;
    this.seed = this.K.tables.seed;
    this.palA = new Uint8Array(768);   // 0x10ce88: the scene's palette
    this.palB = new Uint8Array(768);   // 0x121390: the palette faded from
    this.fade = { cur: 0, target: 0, step: 0, force: 0 };
    this.invert = 0;                   // 0x121698: the DAC is written as 63-v
    this.meshRuns = -1;                // 0x1084dc: incremented by each brain scene call (initialised data: -1)
    this.beatFlash = 0;                // 0x131d40: brain scene edge-flash countdown (ticks)
    this.blurX = 160; this.blurY = 100;
    this.flicker = 0;                  // 0x121810: the plasma flicker level (CALLBACKS.plasmaFlicker)
    // 0x111c5c/0x111d5c/0x111e5c: the three weight tables of gfx.js planeMix (planeTables fills them; zero in the data segment)
    this.planes = [0, 1, 2].map(() => new Uint8Array(256));
    // 0x108358 + 0x12a044..: the 32 wandering stripes of gfx.js stripes() (init flag from the data segment, set up on first use)
    this.stripes = { init: 1, pos: new Int32Array(32), target: new Int32Array(32), val: new Int32Array(32), speed: new Int32Array(32) };   // 0x108514 / 0x108518: a centre the brain scene moves on every beat
    this.dac = new Uint8Array(768);    // what the VGA DAC holds (6-bit)
    this.cbs = Array.from({ length: 8 }, () => [null, 0, 0]);   // [name, stamp, type]
    this.cbCounter = 0;
    // 0x10ce54..: nine 64 KB aligned buffers (textures; the 9th holds the multiply table), then the two frame buffers
    this.mem = new Uint8Array(9 * SEG);
    this.mem.set(this.K.tables.lut, 8 * SEG);
    // [0x10d188] - 0xa00 (back: up to 480 rows + guard) and [0x10d18c] - 0xa00 (back2) are consecutive heap blocks (back2 starts 0x4c408
    // after back, an 8-byte heap header between them): a fill that runs past back's last row lands in back2, as in the original
    this.frameMem = new Uint8Array(BACK2 + 0x10e00);
    this.screen = new Uint8Array(W * 480); this.rows = 200; this.palShown = new Uint8Array(768);
    // true: the frame being computed will not be shown (demo.js drawFrom). Scenes then skip the drawing nothing later depends on, but keep
    // every state change, every rand() draw and every plane that feeds the next frame
    this.quiet = false;
    // on the way to a later scene (demo.js sets it): how many more frames of this one stay undrawn; and has skip() left anything out
    this.leadIn = 0; this.skipped = false;
    this.scene = null;
  }
  // May the present frame leave out a glow plane that is fed back from frame to frame? Only when the picture wanted lies in a later scene, and not in
  // the last n frames before the drawn end of this one: from there on the plane is run again, from empty, for what the scene leaves behind. That this is the
  // same to the byte is checked (tools/skiptest.mjs). Pictures of this scene need the whole history of the plane: a jump to one starts again (demo.js canReach).
  skip(n) { if (this.leadIn <= n) return false; return this.skipped = true; }
  get back() { return this.frameMem; }                      // back, and (past its 0x4c400 bytes) the heap header and back2
  get back2() { return this.frameMem.subarray(BACK2); }
  tex(k) { return this.mem.subarray(k * SEG, (k + 1) * SEG); }
  get lut() { return this.mem.subarray(8 * SEG); }
  file(name) { name = name.toLowerCase(); return this.K.files[name] || this.K.pak.get(name); }
  // 0x1d4b2: load a .fad colour table (64 rows of 256) into buffer 7 at row 16, then repeat its first row in rows 0..15 and its last row in rows 80..143
  loadFad(name) {
    const t = this.tex(7); t.set(this.file(name).subarray(0, 0x4000), 0x1000);
    for (let r = 0; r < 16; r++) t.copyWithin(r * 256, 0x1000, 0x1100);
    for (let r = 0; r < 64; r++) t.copyWithin(0x5000 + r * 256, 0x4f00, 0x5000);
  }
  // 0x31cd4: load a raw picture: ncol palette entries into palA from entry first, then w*h pixels into dst, each shifted right by shift and plus first
  loadRaw(name, dst, w, h, ncol, first = 0, shift = 0) {
    const f = this.file(name); this.palA.set(f.subarray(0, 3 * ncol), 3 * first); dst.set(f.subarray(3 * ncol, 3 * ncol + w * h));
    if (shift) for (let i = 0; i < w * h; i++) dst[i] >>= shift;
    if (first) for (let i = 0; i < w * h; i++) dst[i] = (dst[i] + first) & 255;
  }

  // song position (order*64+row) at a tick: MIDASgetPlayStatus as the reference harness answers it. Past the module's end (xm.length s)
  // the player loops to the XM restart position, order 0 (header word at 0x42 of SQUADEMO.XM): the position starts again from 0, which
  // is what ends the last scene (people.js). The reference harness kept the last row there instead.
  songPos(tick) {
    const T = this.K.times, L = this.K.xm.length; let t = tick / 60; if (t >= L) t -= L; let lo = 0, hi = T.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (T[m] <= t) lo = m + 1; else hi = m; }
    const r = this.K.xm.rows[Math.max(0, lo - 1)]; return r[0] * 64 + r[1];
  }
  rand() { this.seed = (Math.imul(this.seed, 0x41c64e6d) + 0x3039) >>> 0; return (this.seed >>> 16) & 0x7fff; }

  // 0x1ca79(0) -> 0x1cab2: read the song position, run the type-0 callbacks once per tick elapsed since the last poll, return that count
  poll() {
    this.pos = this.songPos(this.tick);
    const dt = (this.tick - this.lastTick) | 0; this.lastTick = this.tick;
    for (let n = dt; n > 0; n--) this.runCallbacks(0);
    return dt;
  }
  runCallbacks(type) { for (const c of this.cbs) if (c[0] && c[2] === type) CALLBACKS[c[0]](this); }
  // 0x1c9c5: put a callback in the first free (or same) slot, else replace the oldest; then call it once
  addCallback(name, type) {
    let i = this.cbs.findIndex(c => !c[0] || c[0] === name);
    if (i < 0) { let best = 0x7fffffff; this.cbCounter++; for (let k = 0; k < 8; k++) if (best > this.cbs[k][1]) { best = this.cbs[k][1]; this.cbCounter = k; } i = this.cbCounter; }
    this.cbs[i] = [name, this.lastTick, type]; CALLBACKS[name](this);
  }
  removeCallback(name) { for (let k = 0; k < 8; k++) if (this.cbs[k][0] === name) this.cbs[k] = [null, 0, this.cbs[k][2]]; }

  // palette helpers of the engine.  All three end with fadeTo(n): fade over |n| ticks, from palB (n > 0) or toward palB (n < 0)
  fadeTo(n) {
    const F = this.fade;
    if (n) { F.step = f32(1 / n); if (n > 0) { F.cur = 1; F.target = 0; } else { F.cur = 0; F.target = 1; } }
    F.force = 1;
  }
  fadeFromColour(n, r, g, b) { const B = this.palB; for (let i = 0; i < 768; i += 3) { B[i] = r; B[i + 1] = g; B[i + 2] = b; } this.fadeTo(n); }   // 0x26220
  fadeFromWhite(n) { this.fadeFromColour(n, 63, 63, 63); }          // 0x26298
  fadeFromBlack(n) { this.fadeFromColour(n, 0, 0, 0); }             // 0x262af
  fadeFromGray(n) { const A = this.palA, B = this.palB; for (let i = 0; i < 768; i += 3) B[i] = B[i + 1] = B[i + 2] = trunc((30 * A[i] + 60 * A[i + 1] + 10 * A[i + 2]) / 100); this.fadeTo(n); }   // 0x26353
  fadeFromInverse(n) { for (let i = 0; i < 768; i++) this.palB[i] = this.palA[i] ^ 63; this.fadeTo(n); }   // 0x26408

  // the flip (0x1d0cf / 0x1d1b5 / 0x1d231): the picture and the DAC as shown, then the timer ticks (tpf) until the next frame
  present(buf, off, rows) {
    this.rows = rows; if (!this.quiet) this.screen.set(buf.subarray(off, off + W * rows)); this.palShown.set(this.dac);
    for (let k = 0; k < this.tpf; k++) { this.runCallbacks(1); this.tick++; }
    this.frames = (this.frames || 0) + 1;
  }

  // checkpoint for seeking: every field except the constants (K)
  save() { const o = {}; for (const k of Object.keys(this)) if (!NOT_SAVED.includes(k)) o[k] = structuredClone(this[k]); return o; }
  restore(o) { for (const k of Object.keys(o)) this[k] = structuredClone(o[k]); }
}

// start-up tables (0x1c71e and the C start-up): the rand() state, the noise byte table (0x110be4) and the 64 KB multiply table (0x10ce80)
export function startupTables() {
  // srand(0x678) is called by the start-up precalculation, which then draws 176337 numbers before the engine fills its two random tables
  let seed = 0x678; const r = () => { seed = (Math.imul(seed, 0x41c64e6d) + 0x3039) >>> 0; return (seed >>> 16) & 0x7fff; };
  for (let i = 0; i < 176337; i++) r();
  const rnd4 = new Uint8Array(0x1010), noise = new Uint8Array(0x1010);
  for (let i = 0; i < 0x1010; i++) rnd4[i] = (r() >> 2) & 3;
  for (let i = 0; i < 0x1010; i++) noise[i] = (r() >> 2) & 0x7f;
  const lut = new Uint8Array(SEG);   // lut[c*256+x] = min(255, c*x/128)
  for (let c = 0; c < 256; c++) for (let x = 0; x < 256; x++) lut[c * 256 + x] = Math.min(255, (c * x) >> 7);
  return { seed, rnd4, noise, lut };
}

// 0x1e27a: a smooth pseudo-random curve, three sines whose frequencies, phases and amplitudes come from the noise table at index e
export function noise(E, e, t) {
  const N = E.K.tables.noise; let amp = f32(0.005), freq = f32(0.001), acc = 0;
  for (let k = 0; k < 3; k++, e += 3) {
    const s = Math.sin((N[e] + 64) * freq * t + (N[e + 1] - 64));
    acc = f32(s * ((N[e + 2] + 64) * amp) + acc);
    amp = f32(amp * 0.5); freq = f32(freq * 2);
  }
  return acc;
}
