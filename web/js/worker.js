// worker.js: runs the readable port (demo.js) in real time. The player says which picture is due ({k}); the worker computes the demo up to
// that frame and AHEAD frames further and sends every one as it is ready (320 x rows palette indices + the 6-bit DAC as shown). The page
// holds them until their time comes: a frame that takes long (a scene's preparations, a new room) is made while the ones before it are shown.
// Seek (jumps, counted by the page, has changed): forward = keep running the live demo; backward (or to a later scene already passed once) = restore the JS-state
// snapshot taken when that scene started (Demo.snapshot: the engine's whole state between two scenes), then run from there to the frame.
// A seek to a scene the demo has not reached yet runs everything up to it, unless the scout has been there: once this worker is ready the
// page starts this file a second time (?scout), which runs the same demo ahead without drawing (demo.js drawFrom) and hands over the engine
// snapshot at the start of every scene ({i, snap}). No emulation, no captured frames.
import { Demo, FILES } from './demo.js';
const [xm, ...bufs] = await Promise.all([fetch('../assets/xm_times.json').then(r => r.json()), ...FILES.map(n => fetch('../assets/' + n).then(r => r.arrayBuffer()))]);
const files = {}; FILES.forEach((n, i) => { files[n] = new Uint8Array(bufs[i]); });
const scout = new URL(self.location).searchParams.has('scout');
const demo = new Demo(xm, files), snaps = [], S = demo.start;   // S: first frame of every scene
demo.onScene = i => { if (scout) postMessage({ i, snap: demo.snapshot() }); else if (!snaps[i]) snaps[i] = demo.snapshot(); };
const AHEAD = 24;   // 0.4 s: longer than the slowest single frame (a scene's constructor)
let it = demo.frames(), cur = -1, last = null, end = Infinity, target = 0, jump = false, jumps = 0, running = false, ms = 0, made = 0;
const step = () => {
  const t = performance.now(), r = it.next();
  if (r.done) { end = cur; postMessage({ done: true, last: cur }); return false; }
  cur = r.value.k; last = r.value; if (!last.quiet) { ms += performance.now() - t; made++; } return true;
};
// lets a newer request in: a message to itself, because browsers stretch repeated setTimeout(0) to 4 ms, a quarter of a picture's time
const bell = new MessageChannel(), waiting = []; bell.port1.onmessage = () => waiting.shift()();
const breath = () => new Promise(r => { waiting.push(r); bell.port2.postMessage(0); });
// the latest scene up to s whose start is known and lies ahead of the live demo (or, going back, the scene itself); -1: none
const ahead = (s, back) => { for (; s >= 0 && (back || S[s] > cur + 1); s--) if (snaps[s]) return s; return -1; };
const send = () => {
  const fr = last.frame.slice(0, 320 * last.rows), pal = last.dac.slice(); postMessage({ k: cur, jumps, rows: last.rows, fr, pal, ms: ms / (made || 1) }, [fr.buffer, pal.buffer]);
};
async function run() {
  running = true;
  for (;;) {
    const k = Math.min(target, end);
    if (cur >= k && !jump) {   // the picture due is made: work ahead
      if (cur >= Math.min(k + AHEAD, end)) break;
      demo.drawFrom = cur + 1; if (step()) send();
      await breath(); continue;
    }
    const s = demo.sceneOf(k), t = target;
    // back to a snapshot: the frame is behind, or was passed without being drawn, or needs drawings that were left out
    const j = ahead(s, k < cur || (k === cur ? last.quiet : cur >= 0 && !demo.canReach(k)));
    demo.drawFrom = k;   // the frames on the way are computed, but drawn only where a later one needs it (demo.js script())
    if (j >= 0) { demo.restore(snaps[j]); it = demo.frames(demo.script(j), S[j]); cur = S[j] - 1; }
    let t0 = performance.now(), moved = false; jump = false;
    while (cur < k && step()) {
      if (performance.now() - t0 > 50) { postMessage({ busy: cur, goal: k }); await breath(); t0 = performance.now(); if (jump || target !== t || ahead(s, false) >= 0) { moved = true; break; } }
    }
    // the target moved on a little (playing, not a jump) and this picture is not reached yet: the machine is too slow for every picture just now.
    // Show the newest one there is, rather than none until it has caught up
    if (moved) { if (!jump && target > t && target - t <= 30 && !last.quiet) send(); continue; }
    if (!last.quiet) send();
    await breath();
  }
  running = false;
}
if (scout) { demo.drawFrom = Infinity; for (const x of demo.frames()) if (x.k >= S[S.length - 1]) break; close(); }
else {
  onmessage = e => { if (e.data.snap) { snaps[e.data.i] ||= e.data.snap; return; } target = e.data.k; if (e.data.jumps !== jumps) { jumps = e.data.jumps; jump = true; } if (!running) run(); };
  postMessage({ ready: true });
}
