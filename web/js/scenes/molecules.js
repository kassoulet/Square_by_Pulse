// Scene 0x1faa1 (73 - 78 s): "molecules".  Fifteen ball-and-stick models (glucose-like c6h12o5, caffeine, ecstasy, and a generated wheel
// whose spokes wobble with noise; objects 4..14 are copies of the first four) fall slowly through space, each turning on its own; one that
// falls out at the bottom comes back at the top in a new place.  A camera circles them (yaw 0.018 t, a noise-driven pitch) from 25 units
// away.  Every frame: the frame is cleared to the key colour of stonedf.raw, each model is drawn twice (black, thick: an outline; then
// bonds in colour 0xff and balls in 0xfe, two dark greens), and the stonedf.raw picture is laid over it except where it has the key colour.  The palette fades in
// from black; near the end it fades to grey, then from grey to black.
import { f32, noise, FB, CALLBACKS } from '../engine.js';
import { loadMol, copyMol, newRing, ringShape, transformMol, drawMol, initMotion, motionTick, NOBJ } from '../molecule.js';

// 0x1eb7f: the tick callback (type 0, run by the scene's poll once per elapsed tick): the objects fall and turn (molecule.js motionTick)
CALLBACKS.molecules = E => motionTick(E, E.mols);

export class Molecules {
  static entry = 0x1faa1;
  constructor(E) {
    const pic = E.tex(0);
    E.loadRaw('stonedf.raw', pic, 320, 200, 256);
    this.key = pic[0x122];                     // the picture's transparent colour: its pixel (290, 0)
    E.palA.set([4, 17, 8, 2, 14, 6], 254 * 3);   // colours 254 (balls) and 255 (bonds): dark greens (byte writes at 0x10d182..0x10d187)
    // the models: three files (the string table 0x10390c), the wheel, then copies of object i % 4
    const O = ['c6h12o5.mol', 'caffeine.mol', 'ecstasy.mol'].map(n => loadMol(E.file(n)));
    O.push(newRing(E));
    for (let i = 4; i < NOBJ; i++) O.push(copyMol(O[i % 4]));
    this.objs = O;
    this.camPos = Float32Array.of(0, 0, -40);
    this.camRows = Float32Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1);
    this.t = 0;                                // [ebp+0x7a]: the scene clock (0.3 per tick)
    E.mols = initMotion(E);                    // positions, orientations, turns and speeds (globals 0x11ab4c..0x11b038)
    E.addCallback('molecules', 0);
    E.fadeFromBlack(0);
    Object.assign(E.fade, { cur: 1, target: 0, step: f32(0.01) });   // from black over 100 ticks
    this.phase = 0;
  }
  step(E) {
    if (E.pos >= 0x33f) { E.removeCallback('molecules'); return false; }
    if (E.pos > 0x32f && this.phase === 0) {   // to grey over 40 ticks
      E.fadeFromGray(0); Object.assign(E.fade, { cur: 0, step: f32(0.025), target: 1 }); this.phase = 1;
    }
    if (E.pos > 0x337 && this.phase === 1) {   // then the grey palette becomes the scene's and fades to black
      E.palA.set(E.palB); E.fadeFromBlack(0); Object.assign(E.fade, { cur: 0, target: 1 }); this.phase = 2;
    }
    const back = E.back;
    const dt = E.poll();
    const td = dt * 0.3 + this.t; this.t = f32(td);
    if (E.quiet) { E.present(back, FB, 200); return true; }   // nothing below is kept for the next frame
    back.fill(this.key, FB, FB + 64000);
    // the camera: rows = X(pitch) Y(yaw), the pitch a noise curve of the unrounded clock, the yaw 0.018 t; placed 25 units back along row 2
    const a1 = noise(E, 0xb, f32(td * 0.2)) * 0.2, c1 = f32(Math.cos(a1)), s1 = f32(Math.sin(a1));
    const a2 = td * 0.018, c2 = f32(Math.cos(a2)), s2 = f32(Math.sin(a2));
    this.camRows.set(cameraRows(c1, s1, c2, s2));
    const C = this.camRows; this.camPos.set([f32(C[6] * -25), f32(C[7] * -25), f32(C[8] * -25)]);
    // each object: its fall position plus a noise wander of +-2, its orientation; the wheels (3, 7, 11) re-shaped first
    const S = E.mols, O = this.objs;
    for (let i = 0; i < NOBJ; i++) {
      if ((i & 3) === 3) ringShape(E, O[i], f32(i * 4 + this.t * 0.5));
      const s = f32(this.t * 0.3);
      const oz = f32(noise(E, 8 * i + 0x2d, s) * 2), oy = f32(noise(E, 8 * i + 0xb, s) * 2), ox = f32(noise(E, 8 * i, s) * 2);
      O[i].pos.set([f32(S.pos[3 * i] + ox), f32(S.pos[3 * i + 1] + oy), f32(S.pos[3 * i + 2] + oz)]);
      O[i].M.set(S.M.subarray(9 * i, 9 * i + 9));
      transformMol(O[i], this.camPos, this.camRows);
      drawMol(back, FB, O[i], 0, 0, f32(0.25), f32(0.7), 0, 0);       // the black outline pass
    }
    for (let i = 0; i < NOBJ; i++) drawMol(back, FB, O[i], 0xff, 0xfe, f32(0.1), f32(0.4), 0, 0);
    // stonedf.raw over it, except its key colour
    const pic = E.tex(0), key = this.key;
    for (let i = 0; i < 64000; i++) if (pic[i] !== key) back[FB + i] = pic[i];
    E.present(back, FB, 200);
    return true;
  }
}

// the camera rows X(pitch) * Y(yaw) as the compiler emitted them, the known zeros folded in (the zero products are kept: their signs can
// only matter for a zero result)
function cameraRows(c1, s1, c2, s2) {
  const z1 = f32(0 * -s2), z2 = f32(0 * -s1), z3 = f32(0 * c1), z4 = f32(0 * c2);
  return [
    f32(0 * s2 + c2), 0, f32(-s2 + z4),
    f32(z4 + z3 + s1 * s2), f32(0 * s1 + c1), f32(z1 + z3 + s1 * c2),
    f32(z4 + z2 + c1 * s2), f32(-s1 + z3), f32(z1 + z2 + c1 * c2)];
}
