// Scene 0x2edbd (1:18.7 - 1:40.6): "blue wireframe".  The cube field of scenes/cubes.js (same engine, same path cubes.fpl, its own path
// clock) without the sparkle/zoom stage: the depth-mixed, stripe-shaded picture is shown directly.  From row 0x3bf a soft box blur of
// the gray16 picture (through its summed-area table) breathes over it, its radius and strength following an exp-shaped pulse; from
// row 0x44f the inverted rayes picture fades in through the multiply table instead, flickering at random.
import { f32, trunc, rnd, FB } from '../engine.js';
import { blur13, planeMix, stripes, rowShade, tableBlend, summedArea, satBlur } from '../gfx.js';
import { buildCubeField, animateCubeField, projectCubeField, drawCubeField } from '../cubefield.js';
import { loadPath, pathCamera } from '../path.js';
import { exp, pow } from '../x87math.js';
import { DIV21 } from '../data.js';
import '../scenes/cubes.js';   // registers the 'stripes' timer callback


export class Wire {
  static entry = 0x2edbd;
  // from row 0x3bf the plane under the frame holds a picture whose last two columns the blur of the next frame reads (blur13 leaves them)
  static warm = 2;
  static warmNext = 0;                       // the scenes after it use nothing of its pictures
  constructor(E) {
    E.fadeFromWhite(0);
    Object.assign(E.fade, { cur: 1, target: f32(0.99900001287460327), step: 0 }); E.fade.force++;
    this.M = buildCubeField(E);
    // gray16.raw: 16 grey levels scaled by 5, kept only as its summed-area table
    const pic = E.tex(5), g = E.file('gray16.raw');
    for (let i = 0; i < 0xfa00; i++) pic[i] = ((g[i] & 15) * 5) & 255;
    this.sat = new Int32Array(0x4b000 / 4); summedArea(this.sat, pic, 0, 200);
    E.palA.set(E.file('back2.raw').subarray(0, 0x300));
    const r = E.file('rayes.raw');   // rayes.raw, upside down, into buffer 5
    for (let y = 0; y < 200; y++) pic.set(r.subarray((199 - y) * 320, (200 - y) * 320), y * 320);
    E.loadFad('cube.fad');
    this.angle = 0;
    this.time = 0;                    // 0x12a270: this scene's path clock (initialised data 0)
    this.path = loadPath(E, 'cubes.fpl');
    this.path.keys.copyWithin(0, 12, 24);
    this.shade = new Uint8Array(200);
    E.addCallback('stripes', 0);
    E.poll();
    this.phase = 0; this.a = 0; this.b = 1; this.c = 32;
    this.started = false;
  }
  step(E) {
    const back = E.back, back2 = E.back2;
    if (!this.started) {
      this.started = true;
      back.fill(0, FB, FB + 64000); E.present(back, FB, 200);
      E.fadeFromInverse(60);
      return true;
    }
    if (!(E.pos < 0x49d)) { E.removeCallback('stripes'); return false; }
    const draw = !E.quiet;
    if (draw) { back.fill(0, FB, FB + 64000); back2.fill(0, FB, FB + 64000); }
    const dt = E.poll();
    this.time = f32(dt * 0.0071 + this.time);
    const pulse = (E.pos & 0x20) && E.pos >= 0x380;
    this.angle = f32(this.angle + (pulse ? (0.0491 - (E.pos & 31) * 0.001) * 4 * dt : dt * 0.0091));
    if (this.time > this.path.n) this.time = this.path.n;
    pathCamera(this.path, this.time, E.cam);
    const M = this.M;
    if (draw) {
      animateCubeField(E, M, this.angle); projectCubeField(E, M); drawCubeField(E, M);
      blur13(back, FB + 0xfa00, back, FB, DIV21);
      blur13(back, FB + 0x1f400, back, FB + 0xfa00, DIV21);
      planeMix(back, FB, back2, FB, back, FB, E.planes, E.lut);
    }
    stripes(E, this.shade, 0, 0x22, 2, -3);
    const noiseRow = E.rand();
    if (draw) {
      rowShade(back, FB, this.shade, 0, noiseRow, E.tex(7), E.K.tables.rnd4);
      back.fill(0, FB, FB + 0x500); back.fill(0, FB + 0xf500, FB + 0xfa00);
    }
    const P1 = FB + 0xfa00, fad = E.tex(7);
    if (E.pos >= 0x3bf && this.phase < 2) {
      if (this.phase === 0) this.phase = 1;
      this.a = f32(dt * 0.064 + this.a);
      if (E.pos > 0x41d) this.b = f32(this.b - dt * 0.0051);
      if (0 > this.b) this.b = 0;
      // pulse s = 100 exp(-v^2 / 10) - 1 with v = 4 b (1 - cos 1.5a): the box grows with s, its gain falls
      const v = (1 - Math.cos(this.a * 1.5)) * 4 * this.b, vf = f32(v);
      let s = f32(exp(-v * vf * 0.1) * 100 + -1); if (0 > s) s = 0;
      const gain = trunc(256 - s * 2);
      const j = () => trunc(((E.rand() & 3) * (E.rand() & 3)) / 3);   // jitter 0..3
      const s15 = f32(s + 1.5);
      const down = trunc(j() + s15), right = trunc(j() + s15), up = trunc(j() + s), left = trunc(j() + s);
      if (draw) satBlur(back, P1, this.sat, left, up, right, down, gain, 200, 0);
      if (draw) tableBlend(back, FB, back, P1, fad, 0x1f, 48);
    }
    if (E.pos >= 0x44f) {
      if (this.phase < 2) { this.phase = 2; E.fadeFromInverse(100); }
      this.c = f32(this.c * pow(0.97, dt * 0.3));
      if ((E.rand() & 255) < 7) this.c = f32(this.c + Math.abs(rnd(E, 0.3)));
      let k = trunc(((E.rand() & 3) + this.c) * 3); if (k > 0x7f) k = 0x7f;
      const lut = E.lut, pic = E.tex(5);
      if (draw) for (let i = 0; i < 64000; i++) back[P1 + i] = lut[(k << 8) + (255 - pic[i])];
      if (draw) tableBlend(back, FB, back, P1, fad, 0x1f, 48);
    }
    E.present(back, FB, 200);
    return true;
  }
}
