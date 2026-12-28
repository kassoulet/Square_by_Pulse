// Scene 0x305f7: "planet".  A camera flies a B-spline path (planet.fpl) around a sphere textured with a moving plasma (plasma.raw through
// a grid warped by four random sine pairs), shaded by latitude through plnt.fad, its night half filled flat, in front of a sky (plnt.raw
// mapped through a grid of rays that turns with the clock) shaded per row by wandering stripes.  A soft glow (a radial ramp) sits
// on the planet and, when the sun at the origin peeks past its rim, a sun flare (sunflare.raw) burns into a glow plane that is blurred
// and fed back every frame; both glows are added through plnt.gst.  The planet's wireframe fades out over the first seconds.  Later
// the word pulse.raw comes into focus through a shrinking box blur, an .orb line drawing (pulse.orb) grows in over it three times, and
// the next pattern change turns the palette to its inverse and drops the overlay.
import { f32, trunc, sqrt, FB, SAT127 } from '../engine.js';
import { gridMap, rowShade, stripes, scaledSprite, summedArea, satBlur, tableBlend, box5, gstMix, fadMix } from '../gfx.js';
import { pathBSpline, loadPath } from '../path.js';
import { planetMesh, drawPlanet, rotMatrix, rayGrid, waveInit, plasmaGrid } from '../planet.js';
import { loadOrb, drawOrb } from '../orb.js';
import { exp, ln } from '../x87math.js';
import '../scenes/cubes.js';   // registers the 'stripes' timer callback

const SEG = 0x10000;
const fist = v => (v > -2147483649 && v < 2147483648) ? Math.trunc(v) : -0x80000000;
const bits = new Int32Array(1), fbits = new Float32Array(bits.buffer);
const asInt = x => { fbits[0] = x; return bits[0]; };
const CENTRE = Float32Array.of(0, 0, 23);   // 0x12f440: the planet's centre (the sun is at the origin)

export class Planet {
  static entry = 0x305f7;
  // frames before the end that the sun's glow plane (5/8 of itself from frame to frame) is run for when only what the scene leaves behind counts
  static GLOW = 48;
  constructor(E) {
    const mem = E.mem;
    // pulse.raw, halved, kept with its summed-area table
    this.pulse = E.file('pulse.raw').slice(0, 0xfa00); for (let i = 0; i < 0xfa00; i++) this.pulse[i] >>= 1;
    this.sat = new Int32Array(64000); summedArea(this.sat, this.pulse, 0, 200);
    this.orb = loadOrb(E, 'pulse.orb');
    // (plasma.raw is read into a buffer of its own here, then never used by this scene: not loaded)
    // the glow sprite (0x131d18, 128x128): (512 - 8 sqrt(d^2 + 1)) / 2 inside radius 64, the square root as exp(ln(.) / 2)
    this.glow = new Uint8Array(0x4000);
    for (let i = 0; i < 128; i++) for (let j = 0; j < 128; j++) {
      const d2 = (i - 64) * (i - 64) + (j - 64) * (j - 64);
      let v = trunc(512 - exp(ln(d2 + 1) * 0.5) * 8); if (v < 0) v = 0; if (d2 > 0x1000) v = 0; if (v > 255) v = 255;
      this.glow[j * 128 + i] = v >> 1;
    }
    this.W = waveInit(E);
    // the camera at (-6, 0.2, -8) turned 0.3696 rad about y (overwritten by the path from the first frame)
    const c = f32(Math.cos(0.3695991337299347)), s = f32(Math.sin(0.3695991337299347));
    E.cam = Float32Array.of(-6, 0.2, -8, c, 0, -s, 0, 1, 0, s, 0, c);
    // plnt.raw: palette halves swapped, then two 256x256 textures, bytes made 128..255: buffer 1 (the plasma's source) and buffer 2 (the sky)
    const p = E.file('plnt.raw');
    E.palA.set(p.subarray(0, 0x180), 0x180); E.palA.set(p.subarray(0x180, 0x300), 0);
    for (let k = 1; k <= 2; k++) { const t = E.tex(k); t.set(p.subarray(0x300 + (k - 1) * 0x10000, 0x300 + k * 0x10000)); for (let i = 0; i < 0x10000; i++) t[i] = (t[i] & 0x7f) + 0x80; }
    // sunflare.raw halved, cut to a disc of radius 128, into buffer 3
    const fl = E.tex(3); fl.set(E.file('sunflare.raw').subarray(0, 0x10000));
    for (let i = 0; i < 0x10000; i++) { fl[i] >>= 1; const dx = (i & 255) - 128, dy = (i >> 8) - 128; if (dx * dx + dy * dy > 0x4000) fl[i] = 0; }
    // colours 0..127: a blue ramp (r, g, b) = (2i, i, i/2) capped at 63
    for (let i = 0; i < 128; i++) { E.palA[3 * i] = Math.min(2 * i, 63); E.palA[3 * i + 1] = Math.min(i, 63); E.palA[3 * i + 2] = Math.min(i >> 1, 63); }
    E.loadFad('plnt.fad');
    E.tex(6).set(E.file('plnt.gst').subarray(0, 0x10000));
    // the two glow planes, 320x200 at +0x400 in buffers 4 and 5 (both buffers cleared)
    mem.fill(0, 4 * SEG, 6 * SEG);
    this.glowCur = 4 * SEG + 0x400; this.glowNext = 5 * SEG + 0x400;
    E.addCallback('stripes', 0);
    this.light = f32(256);    // [esp+0x178]: the wireframe's intensity * 12.8
    this.exit = false;
    this.path = loadPath(E, 'planet.fpl');
    this.M = planetMesh();
    this.grid = new Int32Array(3 * 41 * 33);   // 0x12a544: the sky's 41x26 grid, then the plasma's 33x33 grid
    this.rot = new Float32Array(9); this.shade = new Uint8Array(200);
    this.t = 0;               // [esp+0x180]: the scene clock (0.00632 per tick)
    this.u = f32(-12);        // [esp+0x184]: the pulse clock (0.0255 per tick)
    this.orbOn = true;        // [esp+0x124]
    this.sun = 0;             // [esp+0x17c]: how far the sun shows past the planet's rim (0..1); kept from frame to frame
    this.scr = { x: 0, y: 0, inv: 0 };   // the planet's screen position and scale, kept from frame to frame
    this.lastPat = 0;         // 0x12a478 (data segment: 0)
    E.fadeFromColour(20, 10, 20, 60);
    E.poll();
  }
  step(E) {
    if (this.exit) { E.removeCallback('stripes'); return false; }
    const back = E.back, mem = E.mem, cam = E.cam, P2 = FB + 0xfa00;
    let pt = f32(this.t * 2.2); const pn = f32(this.path.n);
    if (pt > pn) pt = pn; if (0 > pt) pt = 0;
    pathBSpline(this.path, pt, cam);
    if (E.pos >= 0x2ff) this.exit = true;   // this frame is still drawn
    // the sky: rays through a turning grid, plnt.raw mapped through them, then the stripes' shades
    const u = f32(this.t * 3);
    rotMatrix(f32(Math.cos(u / f32(7) + f32(532)) * 3 + 11), f32(9 - Math.sin(u / 5.3) * 3), this.rot);
    rayGrid(this.grid, this.rot, f32(20 - Math.sin(u * 1.235 + 453) * 15), f32(this.t * f32(3700)), f32(1.5));
    const noiseRow = E.rand();
    if (!E.quiet) { gridMap(E.tex(2), back, FB, this.grid, 25, 40); rowShade(back, FB, this.shade, 0, noiseRow, E.tex(7), E.K.tables.rnd4); }
    // the planet's centre and the origin (the sun) in camera space
    const toCam = (x, y, z) => { const dx = f32(x - cam[0]), dy = f32(y - cam[1]), dz = f32(z - cam[2]);
      return [f32(dy * cam[4] + dx * cam[3] + dz * cam[5]), f32(dy * cam[7] + dx * cam[6] + dz * cam[8]), f32(dy * cam[10] + dx * cam[9] + dz * cam[11])]; };
    const [pcx, pcy, pcz] = toCam(CENTRE[0], CENTRE[1], CENTRE[2]);
    const ocz = f32(f32(-cam[1]) * cam[10] + f32(-cam[0]) * cam[9] + f32(-cam[2]) * cam[11]);
    const S = this.scr;
    if (asInt(pcz) > 0x3ecccccd) {   // the glow on the planet
      const q = 230 / pcz; S.inv = f32(q);
      S.x = fist(q * pcx + 160); S.y = fist(S.inv * pcy + 100);
      if (!E.quiet) {
        const r = fist(S.inv * f32(15) * 1.7); let k = fist(S.inv * f32(3)); if (k > 255) k = 255;
        back.fill(0, FB + 0xfe00, FB + 0xfe00 + 0xfa00);
        scaledSprite(back, FB + 0xfe00, S.x - r, S.y - r, S.x + r, S.y + r, this.glow, 0, 0x80, 0x80, k, SAT127);
        gstMix(back, FB, back, FB + 0xfe00, E.tex(6));
      }
    }
    // the sun: the squared distance of the origin from the eye-to-centre line, minus the planet's radius squared, capped at 1
    if (!(pcz > ocz)) this.sun = f32(1);
    else if (asInt(pcz) > 0x3ecccccd) {
      const dx = f32(CENTRE[0] - cam[0]), dy = f32(CENTRE[1] - cam[1]), dz = f32(CENTRE[2] - cam[2]);
      const k = f32(f32(-(cam[1] * dy + cam[0] * dx + cam[2] * dz)) / (dy * dy + dx * dx + dz * dz));
      const qx = f32(cam[0] + f32(dx * k)), qy = f32(cam[1] + f32(dy * k)), qz = f32(cam[2] + f32(dz * k));
      this.sun = f32(qy * qy + qx * qx + qz * qz + -15.8404);
    }
    const glow = !E.skip(Planet.GLOW);
    if (!glow) this.glowEmpty = true;
    else if (this.glowEmpty) { this.glowEmpty = false; mem.fill(0, 4 * SEG, 6 * SEG); }
    if (0 < this.sun) {
      if (asInt(this.sun) > 0x3f800000) this.sun = f32(1);
      const r = fist(sqrt(this.sun) * S.inv * 9 * 1.7), br = fist(this.sun * f32(256));
      if (glow) scaledSprite(mem, this.glowCur, S.x - r, S.y - r, S.x + r, S.y + r, E.tex(3), 0, 0x100, 0x100, br, SAT127);
    }
    if (glow) box5(mem, this.glowNext, mem, this.glowCur);
    [this.glowCur, this.glowNext] = [this.glowNext, this.glowCur];
    // the plasma texture of the planet (buffer 1 through the warped grid into buffer 0)
    if (!E.quiet) { plasmaGrid(this.grid, this.W, f32(this.t * f32(15))); gridMap(E.tex(1), E.tex(0), 0, this.grid, 32, 32, 256); }
    let I = fist(this.light * f32(20) * f32(0.00390625)) & 255;   // [0x103861]: the line intensity
    if (!E.quiet && I) back.fill(0, P2, P2 + 0xfa00);
    if (!E.quiet) drawPlanet(back, FB, P2, this.M, cam, E.tex(0), E.tex(7), I, E.lut);
    stripes(E, this.shade, 0, 0x1e, 6, -4);
    if (!E.quiet) gstMix(back, FB, mem, this.glowCur, E.tex(6));
    // the pulse word and its line drawing
    if (this.u > 0.2 && this.orbOn) {
      let e = f32(exp(-this.u * this.u * 0.1) * 100 + -1); if (0 > e) e = 0;
      if (e > 0.5) {
        if (!E.quiet) {
          const n = trunc(e), gain = fist(256 - e * f32(2)), a = fist(1 + e);
          satBlur(back, P2, this.sat, a, fist(e + 1.5), n, n, gain, 200, 1);   // box (x - left, x + right] x (y - up, y + down]
          // n rows at the top; the bottom block (also n rows) starts trunc(1 + e) rows from the bottom, so the last row is left as blurred
          back.fill(0x40, P2, P2 + n * 320); back.fill(0x40, P2 + 0xfa00 - a * 320, P2 + 0xfa00 - a * 320 + n * 320);
          for (let y = n; y < 200 - e; y++) { back.fill(0x40, P2 + y * 320, P2 + y * 320 + n); back.fill(0x40, P2 + y * 320 + 0x13f - n, P2 + y * 320 + 0x13f); }
        }
      } else {
        back.set(this.pulse, P2);   // also in undrawn frames: its first three rows stay in this plane until wire's blur reads them
        if (E.pos >> 6 !== this.lastPat) { E.fadeFromInverse(90); this.orbOn = false; }
      }
      this.lastPat = E.pos >> 6;
      if (this.orbOn) {
        I = 8;
        if (!E.quiet) {
          const o = f32((this.u + -1.2) * 0.7);
          drawOrb(back, P2, this.orb, o, E.lut, 0xc);
          drawOrb(back, P2, this.orb, f32(o + -0.1), E.lut, 0xa);
          drawOrb(back, P2, this.orb, f32(o + -0.2), E.lut, 0x8);
          fadMix(back, FB, back, P2, E.tex(7));
        }
      }
    }
    const dt = E.poll();
    this.t = f32(dt * 0.006316249999999999 + this.t);
    this.u = f32(dt * 0.02546875 + this.u);
    if (I > 0 && E.pos < 0x230) {   // the wireframe over the picture, fading
      if (!E.quiet) tableBlend(back, FB, back, P2, E.tex(7), 0x1f, 48);
      this.light = f32(this.light - dt * 2.8); if (0 > this.light) this.light = 0;
    }
    E.present(back, FB, 200);
    return true;
  }
}
