// worker.js: runs the readable port (demo.js) in real time. The player asks for the frame its clock maps to ({k}); the worker computes
// the demo up to that frame and sends it (320 x rows palette indices + the 6-bit DAC as shown). Nothing is computed ahead or stored.
// Seek: forward = keep running the live demo; backward (or to a later scene already passed once) = restore the JS-state snapshot
// taken when that scene started (Demo.snapshot: the engine's whole state between two scenes), then run from there to the frame.
// A seek to a scene the demo has not reached yet runs everything up to it, unless the scout has been there: on the first Play or seek the
// page starts this file a second time (?scout), which runs the same demo ahead at full speed, keeps no picture, and hands over the engine
// snapshot at the start of every scene ({i, snap}). No emulation, no captured frames.
import { Demo, FILES } from './demo.js';
const [xm, ...bufs] = await Promise.all([fetch('../assets/xm_times.json').then(r => r.json()), ...FILES.map(n => fetch('../assets/' + n).then(r => r.arrayBuffer()))]);
const files = {}; FILES.forEach((n, i) => { files[n] = new Uint8Array(bufs[i]); });
const fps = new URL(self.location).searchParams.get('fps') === '60' ? 60 : 30;   // 30 unless the page asked for the smooth mode
const scout = new URL(self.location).searchParams.has('scout');
const demo = new Demo(xm, files, fps), snaps = [], S = demo.start;   // S: first frame of every scene
demo.onScene = i => { if (scout) postMessage({ i, snap: demo.snapshot() }); else if (!snaps[i]) snaps[i] = demo.snapshot(); };
let it = demo.frames(), cur = -1, last = null, end = Infinity, target = 0, running = false, sent = -2, ms = 0, made = 0;
const step = () => {
  const t = performance.now(), r = it.next();
  if (r.done) { end = cur; postMessage({ done: true, last: cur }); return false; }
  cur = r.value.k; last = r.value; ms += performance.now() - t; made++; return true;
};
const breath = () => new Promise(r => setTimeout(r, 0));   // lets a newer request in
// the latest scene up to s whose start is known and lies ahead of the live demo (or, going back, the scene itself); -1: none
const ahead = (s, back) => { for (; s >= 0 && (back || S[s] > cur + 1); s--) if (snaps[s]) return s; return -1; };
async function run() {
  running = true;
  for (;;) {
    const k = Math.min(target, end), s = demo.sceneOf(k);
    if (k === cur && sent === cur) break;
    const j = ahead(s, k < cur);
    if (j >= 0) { demo.restore(snaps[j]); it = demo.frames(demo.script(j), S[j]); cur = S[j] - 1; }
    let t0 = performance.now(), moved = false;
    while (cur < k && step()) {
      if (performance.now() - t0 > 50) { postMessage({ busy: cur, goal: k }); await breath(); t0 = performance.now(); if (target !== k || ahead(s, false) >= 0) { moved = true; break; } }
    }
    if (moved) continue;
    if (last) { const fr = last.frame.slice(0, 320 * last.rows), pal = last.dac.slice(); postMessage({ k: cur, rows: last.rows, fr, pal, ms: ms / made }, [fr.buffer, pal.buffer]); sent = cur; }
    await breath();
    if (Math.min(target, end) === cur) break;
  }
  running = false;
}
if (scout) { for (const x of demo.frames()) if (x.k >= S[S.length - 1]) break; close(); }
else {
  onmessage = e => { if (e.data.snap) { snaps[e.data.i] ||= e.data.snap; return; } target = e.data.k; if (!running) run(); };
  postMessage({ ready: true });
}
