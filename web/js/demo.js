// The demo: the scene script of the original's main() (0x1c37d..): fifteen scene calls one after another on one shared engine
// (js/engine.js), each running its own frame loop until the song position reaches its end. Here every scene is an object whose
// step(E) draws and flips one frame (E.present) and returns false once the scene is over; Demo.frames() runs the script and yields
// each flipped frame. Time: every flip is followed by one 60 Hz timer tick (engine.js), so frame k is shown at tick k, k/60 s.
// fps = 30 (two ticks per flip) is for the node tools only: the rate of the emulator's reference runs.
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
  // own straight run (tools/seektest.mjs checks them).
  static SCENES = [[0, Plasma], [1262, Bulbs], [3144, Planet], [4404, Molecules], [4718, Wire], [6032, Zebou], [6523, Greets],
    [7965, Canyon], [10243, Tunnel], [10844, Embers], [11502, BrainFirst], [11985, Cubes], [12465, Dune], [12705, BrainSecond], [12971, People]];
  // the same scenes' first frames at two ticks per flip (fps 30, node tools)
  static START30 = [0, 632, 1573, 2203, 2360, 3017, 3262, 3984, 5122, 5423, 5752, 5994, 6234, 6354, 6487];
  // xm: assets/xm_times.json; files: FILES by name, as Uint8Array; fps: 60, or 30 to repeat the emulator's reference run
  constructor(xm, files, fps = 60) {
    this.fps = fps; this.start = fps === 30 ? Demo.START30 : Demo.SCENES.map(s => s[0]);
    this.E = new Engine(xm, pakOpen(files['SQUARE.PAK']), { 'people.lzw': files['PEOPLE.LZW'], 'zebou.lzw': files['ZEBOU.LZW'] }, 60 / fps);
    this.scene = null; this.onScene = null;
    this.drawFrom = 0; this.at = 0;   // frames before drawFrom are not wanted as pictures; at = the frame script() computes next
    this.sceneAt = 0; this.warmFrom = -1;   // the scene running; the frame its planes were emptied at, while they are still filling
    // the engine as main() leaves it before the first scene call: the palette crossfade (0x260d5) registered as a timer (type 1)
    // callback in slot 0 and a fade step of 0.01, as every entry snapshot of the original shows. The rand() state is the start-up
    // tables' one: with it the chained run's seed equals the original's at the 0x31f0a, 0x28f64, 0x243a9 and 0x34674 entries (full-run
    // snapshots). The opening scene's own snapshot (rc29) holds a seed 481 draws further, which makes 295 of its 632 frames differ
    // here; that disagreement between the snapshots is not explained (README).
    const E = this.E; E.cbs[0] = ['palfade', 0, 1]; E.fade.step = Math.fround(0.01);
  }
  sceneOf(k) { const S = this.start; let s = S.length - 1; while (s > 0 && S[s] > k) s--; return s; }
  // Jumps: only frame drawFrom is wanted as a picture. quietUntil(k) = the frame of the present scene from which drawing has to start for
  // that. The last DRAWN frames of a scene are always drawn (the next scene can find their pixels in the shared buffers). A scene whose
  // pictures feed the next ones says how many frames that memory lasts (static warm): it starts from empty planes (cold()) at a multiple of
  // GRID frames, at least that many before k. That the pictures are then the same is checked for every such starting point (tools/warmtest.mjs).
  // If k lies in a later scene, only what the scene leaves behind counts, which may need fewer (static warmNext, default warm; tools/seektest.mjs
  // part 3 draws every later picture from there).
  static DRAWN = 4;
  static GRID = 32;
  quietUntil(k) {
    const i = this.sceneAt, a = this.start[i], b = this.start[i + 1] ?? Infinity, t = Math.min(k, b - Demo.DRAWN), C = Demo.SCENES[i][1], w = k >= b ? C.warmNext ?? C.warm : C.warm;
    return w === 0 ? t : w ? a + Math.floor((t - w - a) / Demo.GRID) * Demo.GRID : t;
  }
  // can the run go on from here to frame k, or did it leave out drawings k needs (then: back to the scene's start)
  canReach(k) { if (this.E.skipped && k < this.start[this.sceneAt + 1]) return false; return this.E.quiet ? this.at <= this.quietUntil(k) : this.warmFrom < 0 || k >= this.warmFrom + Demo.SCENES[this.sceneAt][1].warm; }
  // runs the script from scene `from` on; onScene(i) is called as scene i begins (no scene object alive: the snapshot point)
  *script(from = 0) {
    const E = this.E;
    for (let i = from; i < Demo.SCENES.length; i++) {
      if (this.onScene) this.onScene(i);
      const S = this.scene = new Demo.SCENES[i][1](E); E.scene = S;
      this.sceneAt = i; this.warmFrom = -1; E.quiet = false; E.skipped = false;
      for (;;) {
        // a frame nobody will see is computed without its drawing (Engine.quiet); see quietUntil()
        const from = this.quietUntil(this.drawFrom), q = this.at < from; E.leadIn = q && this.drawFrom >= this.start[i + 1] ? from - this.at : 0;
        if (E.quiet && !q && S.constructor.warm) { if (S.cold) S.cold(E); this.warmFrom = this.at; }
        E.quiet = q; if (!S.step(E)) break; yield i;
        if (this.warmFrom >= 0 && this.at >= this.warmFrom + S.constructor.warm) this.warmFrom = -1;
      }
      E.quiet = false;
      this.scene = E.scene = null;
    }
  }
  // is the frame just computed not the demo's picture: not drawn, or drawn without a glow plane's history, or drawn while the planes are still filling
  unfinished() { return this.E.quiet || this.E.skipped || this.warmFrom >= 0 && this.at < this.warmFrom + Demo.SCENES[this.sceneAt][1].warm; }
  // yields {k, s, frame, rows, dac, quiet} (quiet: unfinished()) for the frames k0, k0+1, ... of the given script (default: the whole demo)
  // The script ends when the last scene returns: people (0x390ab) stops once the song position drops back to <= 8, i.e. when the module
  // has looped to its start (engine.js songPos); main then removes the palette callback, stops the music and goes back to text mode.
  *frames(script = this.script(), k0 = 0) {
    let k = this.at = k0; const E = this.E;
    for (const s of script) { yield { k, s, frame: E.screen, rows: E.rows, dac: E.palShown, quiet: this.unfinished() }; this.at = ++k; }
  }
  // Seek snapshot: the engine's whole state (Engine.save: every field but the constant data), taken between two scenes, when no
  // scene object is alive
  snapshot() { return this.E.save(); }
  restore(s) { this.E.restore(s); this.E.quiet = false; this.warmFrom = -1; this.scene = this.E.scene = null; }
}
