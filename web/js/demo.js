// The demo: the scene script of the original's main() (0x1c37d..): fifteen scene calls one after another on one shared engine
// (js/engine.js), each running its own frame loop until the song position reaches its end. Here every scene is an object whose
// step(E) draws and flips one frame (E.present) and returns false once the scene is over; Demo.frames() runs the script and yields
// each flipped frame. Time: every flip is followed by two 60 Hz timer ticks (engine.js), so frame k is shown at tick 2k, k/30 s;
// with fps = 60 (the player's ?fps=60 option) by one tick, so frame k is shown at k/60 s.
import { Engine } from './engine.js';
import { pakOpen } from './pak.js';
import { Plasma } from './scenes/plasma.js';
import { Bulbs } from './scenes/bulbs.js';
import { Planet } from './scenes/planet.js';
import { Molecules } from './scenes/molecules.js';
import { Wire } from './scenes/wire.js';
import { Zebou } from './scenes/zebou.js';
import { Greets } from './scenes/greets.js';
import { Canyon } from './scenes/canyon.js';
import { Tunnel } from './scenes/tunnel.js';
import { Embers } from './scenes/embers.js';
import { BrainFirst, BrainSecond } from './scenes/brain.js';
import { Cubes } from './scenes/cubes.js';
import { Dune } from './scenes/dune.js';
import { People } from './scenes/people.js';

// the original's data files (unmodified) the demo reads
export const FILES = ['SQUARE.PAK', 'PEOPLE.LZW', 'ZEBOU.LZW'];

export class Demo {
  // The script, in the order main() calls the scenes (0x2f7d7, the start-up precalculation, is done by the modules that use its
  // results: planet.js planetMesh, engine.js startupTables). [first frame, scene class]: the first frames are those of the port's
  // own straight run (web/tools/seektest.mjs checks them).
  static SCENES = [[0, Plasma], [632, Bulbs], [1573, Planet], [2203, Molecules], [2360, Wire], [3017, Zebou], [3262, Greets],
    [3984, Canyon], [5122, Tunnel], [5423, Embers], [5752, BrainFirst], [5994, Cubes], [6234, Dune], [6354, BrainSecond], [6487, People]];
  // the same scenes' first frames at one tick per flip (fps 60), from the port's own run at that rate (FPS=60 node tools/seektest.mjs checks them)
  static START60 = [0, 1262, 3144, 4404, 4718, 6032, 6523, 7965, 10243, 10844, 11502, 11985, 12465, 12705, 12971];
  // xm: assets/xm_times.json; files: FILES by name, as Uint8Array; fps: 30 (two 60 Hz ticks per flip) or 60 (one)
  constructor(xm, files, fps = 30) {
    this.fps = fps; this.start = fps === 60 ? Demo.START60 : Demo.SCENES.map(s => s[0]);
    this.E = new Engine(xm, pakOpen(files['SQUARE.PAK']), { 'people.lzw': files['PEOPLE.LZW'], 'zebou.lzw': files['ZEBOU.LZW'] }, 60 / fps);
    this.scene = null; this.onScene = null;
    // the engine as main() leaves it before the first scene call: the palette crossfade (0x260d5) registered as a timer (type 1)
    // callback in slot 0 and a fade step of 0.01, as every entry snapshot of the original shows. The rand() state is the start-up
    // tables' one: with it the chained run's seed equals the original's at the 0x31f0a, 0x28f64, 0x243a9 and 0x34674 entries (full-run
    // snapshots). The opening scene's own snapshot (rc29) holds a seed 481 draws further, which makes 295 of its 632 frames differ
    // here; that disagreement between the snapshots is not explained (README).
    const E = this.E; E.cbs[0] = ['palfade', 0, 1]; E.fade.step = Math.fround(0.01);
  }
  sceneOf(k) { const S = this.start; let s = S.length - 1; while (s > 0 && S[s] > k) s--; return s; }
  // runs the script from scene `from` on; onScene(i) is called as scene i begins (no scene object alive: the snapshot point)
  *script(from = 0) {
    const E = this.E;
    for (let i = from; i < Demo.SCENES.length; i++) {
      if (this.onScene) this.onScene(i);
      const S = this.scene = new Demo.SCENES[i][1](E); E.scene = S;
      while (S.step(E)) yield i;
      this.scene = E.scene = null;
    }
  }
  // yields {k, s, frame, rows, dac} for the frames k0, k0+1, ... of the given script (default: the whole demo)
  // The script ends when the last scene returns: people (0x390ab) stops once the song position drops back to <= 8, i.e. when the module
  // has looped to its start (engine.js songPos); main then removes the palette callback, stops the music and goes back to text mode.
  *frames(script = this.script(), k0 = 0) {
    let k = k0; const E = this.E;
    for (const s of script) { yield { k, s, frame: E.screen, rows: E.rows, dac: E.palShown }; k++; }
  }
  // Seek snapshot: the engine's whole state (Engine.save: every field but the constant data), taken between two scenes, when no
  // scene object is alive
  snapshot() { return this.E.save(); }
  restore(s) { this.E.restore(s); this.scene = this.E.scene = null; }
}
