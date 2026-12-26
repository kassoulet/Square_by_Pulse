// Diff a ported scene (web/js/scenes/*.js) against the golden frames of the original run (re/rc_gold.py: fNNNN.bin = palette indices of
// present NNNN/2, dac.json = the guest's DAC port writes tagged 2n before present n, 2n+1 after it).
//   node tools/port_test.mjs SCENE ENTRY GOLDDIR [N]
// SCENE = module name in web/js/scenes (dune) [optionally :ClassName], ENTRY = engine state at the scene entry (re/entry_state.py output, no extension).
// Prints differing frames; env V=1 lists differing pixels of the first bad frame, SEEK=0 skips the checkpoint/seek check.
import fs from 'fs';
import { Engine } from '../web/js/engine.js';
import { pakOpen } from '../web/js/pak.js';
import { loadEntry } from './entry.mjs';
const [sceneArg, entry, gd, N = 1e9] = process.argv.slice(2);
const [modName, cls] = sceneArg.split(':');
const mod = await import('../web/js/scenes/' + modName + '.js'), Scene = cls ? mod[cls] : Object.values(mod).find(v => typeof v === 'function' && v.entry);
const here = p => new URL('../' + p, import.meta.url);
const xm = JSON.parse(fs.readFileSync(here('web/assets/xm_times.json'))), pak = pakOpen(new Uint8Array(fs.readFileSync(here('web/assets/SQUARE.PAK'))));
const files = { 'people.lzw': new Uint8Array(fs.readFileSync(here('web/assets/PEOPLE.LZW'))), 'zebou.lzw': new Uint8Array(fs.readFileSync(here('web/assets/ZEBOU.LZW'))) };
const E = new Engine(xm, pak, files, 2);   // two ticks per flip, as the goldens
loadEntry(E, entry);

const gold = n => { try { return fs.readFileSync(gd + '/f' + String(2 * n).padStart(4, '0') + '.bin'); } catch { return null; } };
const dg = JSON.parse(fs.readFileSync(gd + '/dac.json')); let gp = new Uint8Array(768), gi = 0, gk = [0, 0];
const goldPal = n => { for (; gi < dg.length && dg[gi][0] <= 2 * n; gi++) { const [, p, v] = dg[gi]; if (p === 968) gk = [v, 0]; else if (p === 969) { gp[gk[0] * 3 + gk[1]] = v; if (++gk[1] === 3) { gk[1] = 0; gk[0] = (gk[0] + 1) & 255; } } } return gp; };
const diff = (n, g) => { let d = 0; for (let i = 0; i < g.length; i++) d += E.screen[i] !== g[i]; return d; };

// POS=gold: song positions from the golden's trace (JUMP-capture goldens), the position at a tick being the last one recorded at or before it
if (process.env.POS === 'gold') { const T = JSON.parse(fs.readFileSync(gd + '/postrace.json')), P = Object.getPrototypeOf(E), sp0 = P.songPos;
  P.songPos = function (t) { let p = null; for (const [tk, ps] of T) { if (tk > t) break; p = ps; } return p ?? sp0.call(this, t); }; }   // on the prototype: checkpoints clone the engine's own fields
const S = new Scene(E); E.scene = S;
let n = 0, bad = 0, badPal = 0, ms = 0; const ck = new Map(), frames = [];
for (; n < +N; n++) {
  if (n % 30 === 0) ck.set(n, [E.save(), structuredClone(S)]);
  const t0 = performance.now(); if (!S.step(E)) break; ms += performance.now() - t0;
  const g = gold(n); if (!g) { console.log('no golden frame', n); break; }
  const d = diff(n, g); if (d) { bad++; if (bad <= 5 || process.env.ALL) console.log('frame', n, 'differing pixels', d);
    if (d && process.env.V && bad === 1) { const L = []; for (let i = 0; i < g.length && L.length < 40; i++) if (E.screen[i] !== g[i]) L.push([i % 320, i / 320 | 0, E.screen[i], g[i]].join(':')); console.log(L.join(' ')); } }
  const P = goldPal(n); if (n >= 2) { let dp = 0; for (let i = 0; i < 768; i++) dp += E.palShown[i] !== P[i]; if (dp) { badPal++; if (badPal <= 3) { console.log("frame", n, "palette entries differ", dp); if (process.env.V) { const L = []; for (let i = 0; i < 768 && L.length < 12; i++) if (E.palShown[i] !== P[i]) L.push(i + ":" + E.palShown[i] + "/" + P[i]); console.log(L.join(" ")); } } } }
  if (process.env.SEEK !== '0' && n % 97 === 50) frames.push([n, E.screen.slice()]);
}
// seek check: restore a checkpoint, replay to a recorded frame, compare
let sk = 0; for (const [f, scr] of frames.slice(0, 5)) { const c = Math.floor(f / 30) * 30, [es, ss] = ck.get(c); E.restore(es); const S2 = Object.assign(Object.create(Scene.prototype), structuredClone(ss)); E.scene = S2;
  for (let k = c; k <= f; k++) S2.step(E); let d = 0; for (let i = 0; i < scr.length; i++) d += E.screen[i] !== scr[i]; sk += d > 0; }
console.log(`${modName}: ${n} frames, ${bad} pixel-differing, ${badPal} palette-differing; ${Math.min(5, frames.length)} seeks, ${sk} differing; ${(ms / Math.max(n, 1)).toFixed(1)} ms/frame`);
if (bad || badPal || sk) process.exitCode = 1;
