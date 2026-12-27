// Scene 0x2f420: "cubes".  A field of 17x17 cubes bobbing on their own sines over a grid, seen from a camera flying a spline path
// (cubes.fpl).  Each frame the faces are filled flat, Gouraud-shaded by depth into a second plane and outlined; the picture is blurred twice
// into two more planes, which are mixed by depth (near = sharp, far = blurred), shaded per row by wandering stripes, turned into sparkles,
// zoom-blurred around a noise-driven centre and shown.  The palette flips to its inverse on every 16th music row.
import { f32, trunc, noise, FB, SAT127, CALLBACKS } from '../engine.js';
import { blur13, planeMix, stripes, rowShade, sparkle, zoomBlur } from '../gfx.js';
import { buildCubeField, animateCubeField, projectCubeField, drawCubeField } from '../cubefield.js';
import { loadPath, pathCamera } from '../path.js';
import { DIV21 } from '../data.js';

// 0x2c9b1: the timer callback of this scene (type 0: once per elapsed tick, from the scene's poll): one step of the stripes
CALLBACKS.stripes = E => stripes(E, null, 0, 0x1e, 6, -4);

export class Cubes {
  static entry = 0x2f420;
  // sparkle() works on the previous picture, halved, and the zoom blur feeds it back: the last traces of a difference go slowly
  static warm = 256;
  static warmNext = 0;                       // the scenes after it use nothing of its pictures
  cold(E) { E.tex(5).fill(0); }
  constructor(E) {
    E.fadeFromWhite(0);
    Object.assign(E.fade, { cur: 1, target: f32(0.99900001287460327), step: 0 }); E.fade.force++;   // target 0x3f7fbe77
    this.M = buildCubeField(E);
    E.palA.set(E.file('back2.raw').subarray(0, 0x300));
    this.angle = 0;                          // [esp+0x20]: the cubes' sine time
    this.time = 0;                           // 0x12a274: position on the path (initialised data, only this scene writes it)
    this.path = loadPath(E, 'cubes.fpl');
    this.path.keys.copyWithin(0, 12, 24);    // key 1 over key 0
    this.shade = new Uint8Array(200);        // 0x12a47c: per-row shade bytes
    E.addCallback('stripes', 0);
    E.poll();
    this.started = false; this.exit = 0;
  }
  step(E) {
    const back = E.back, back2 = E.back2;
    if (!this.started) {                     // the first frame: black, then the palette fades in from its inverse
      this.started = true;
      back.fill(0, FB, FB + 64000); E.present(back, FB, 200);
      E.fadeFromInverse(60); this.row = E.pos >> 4;
      return true;
    }
    if (this.exit || !(E.pos < 0xb80)) return this.leave(E);
    if (this.row < E.pos >> 4) { E.fade.cur = 1; E.invert = E.invert ? 0 : 1; E.fade.step = f32(0.033333335071802139); this.row = E.pos >> 4; }   // 0x3d088889
    const dt = E.poll();
    this.time = f32(dt * 0.0071 + this.time);
    const pulse = (E.pos & 0x20) && E.pos >= 0x380;   // in the second half of every 64 rows from row 0x380: faster, slowing down
    this.angle = f32(this.angle + (pulse ? (0.0491 - (E.pos & 31) * 0.001) * 4 * dt : dt * 0.0091));
    if (this.time > this.path.n) this.time = this.path.n;
    pathCamera(this.path, this.time, E.cam);
    const M = this.M;
    const out = E.mem, o5 = 5 * 0x10000;
    if (E.quiet) { stripes(E, this.shade, 0, 0x22, 2, -3); for (let i = 0; i < 2 + 24; i++) E.rand(); E.present(out, o5, 200); return true; }   // the draws of rowShade() and sparkle()
    back.fill(0, FB, FB + 64000); back2.fill(0, FB, FB + 64000);
    animateCubeField(E, M, this.angle); projectCubeField(E, M); drawCubeField(E, M);
    // three planes: the frame, blurred once, blurred twice; mixed by the depth plane
    blur13(back, FB + 0xfa00, back, FB, DIV21);
    blur13(back, FB + 0x1f400, back, FB + 0xfa00, DIV21);
    planeMix(back, FB, back2, FB, back, FB, E.planes, E.lut);
    stripes(E, this.shade, 0, 0x22, 2, -3);
    rowShade(back, FB, this.shade, 0, E.rand(), E.tex(7), E.K.tables.rnd4);
    // buffer 5 of the arena (the blur samples past its edges read the neighbouring buffers, as in the original)
    sparkle(E, out, o5, back, FB, E.rand(), E.K.tables.noise, SAT127);
    out.fill(0, o5, o5 + 0x500); out.fill(0, o5 + 0xf500, o5 + 0xfa00);
    const cy = f32(noise(E, 0x48, this.time) * 50 + 100), cx = f32(noise(E, 0x86, this.time) * 50 + 160);
    zoomBlur(out, o5, cx, cy, f32(0.4), f32(-0.025));
    for (let i = o5; i < o5 + 64000; i++) out[i] = SAT127[out[i]];
    E.present(out, o5, 200);
    return true;
  }
  // the end: callback removed, two black frames (the mesh is freed)
  leave(E) {
    if (this.exit === 0) { E.removeCallback('stripes'); E.back.fill(0, FB, FB + 64000); }
    if (this.exit++ < 2) { E.present(E.back, FB, 200); return true; }
    return false;
  }
}
