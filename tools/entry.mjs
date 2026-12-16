// Load the engine state of the original run at a scene entry (re/entry_state.py: PATH.json + PATH.bin) into a web/js/engine.js Engine.
import fs from 'fs';
export function loadEntry(E, path) {
  const J = JSON.parse(fs.readFileSync(path + '.json')), B = new Uint8Array(fs.readFileSync(path + '.bin'));
  Object.assign(E, { tick: J.tick, lastTick: J.lastTick, pos: J.pos, seed: J.seed, invert: J.invert, cbCounter: J.cbCounter });
  Object.assign(E.fade, J.fade); E.palA.set(J.palA); E.palB.set(J.palB); E.dac.set(J.dac);
  for (const k of ['meshRuns', 'beatFlash', 'blurX', 'blurY', 'flicker']) if (k in J) E[k] = J[k];
  if (J.stripes) E.stripes = { init: J.stripes.init, pos: Int32Array.from(J.stripes.pos), target: Int32Array.from(J.stripes.target), val: Int32Array.from(J.stripes.val), speed: Int32Array.from(J.stripes.speed) };
  E.cbs = J.cbs.map(c => [c[0], c[1], c[2]]);
  E.mem.set(B.subarray(0, 9 * 0x10000)); E.back.set(B.subarray(9 * 0x10000, 9 * 0x10000 + 0x4c400)); E.back2.set(B.subarray(9 * 0x10000 + 0x4c400));
  return J;
}
