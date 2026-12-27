// node tools/rowtest.mjs : does the player's row table fit the music?  Every row of web/assets/xm_times.json is compared
// with the moment the page's own libopenmpt (the worklet, run here) plays it, 32 samples at a time.
import fs from 'fs';
import { SongTime, temposOf, RATE } from '../web/js/songtime.js';
import { addEmptyPatterns } from '../web/js/xmfill.js';
const web = new URL('../web/', import.meta.url), BLOCK = 32, LIMIT = 2;      // ms
const xm = JSON.parse(fs.readFileSync(new URL('assets/xm_times.json', web))), file = fs.readFileSync(new URL('assets/music/SQUADEMO.XM', web));
let Processor, where;
globalThis.AudioWorkletProcessor = class { constructor() { this.port = { postMessage: m => { if (m.cmd === 'pos') where = m; if (m.cmd === 'end') where = null; } }; } };
globalThis.registerProcessor = (_, c) => { Processor = c; }; globalThis.sampleRate = RATE; globalThis.currentTime = 0;
await import(new URL('vendor/chiptune3.worklet.js', web)); await new Promise(r => setTimeout(r, 300));
// [order, row, seconds] as played, and the end
function play(bytes) {
  const m = new Processor(), send = (cmd, val) => m.handleMessage_({ data: { cmd, val } }), rows = [], l = new Float32Array(BLOCK), r = new Float32Array(BLOCK);
  send('config', { repeatCount: 0, stereoSeparation: 100, interpolationFilter: 1 }); send('play', bytes);
  let n = 0, loud = 0; const level = [];
  for (; ; n++) {
    m.process([], [[l, r]], {}); if (!where) break;
    const last = rows.at(-1); if (!last || last[0] !== where.order || last[1] !== where.row) rows.push([where.order, where.row, n * BLOCK / RATE]);
    for (const x of l) loud += x * x; if ((n + 1) % (RATE / BLOCK) === 0) { level.push(Math.sqrt(loud / RATE)); loud = 0; }
  }
  return { rows, end: n * BLOCK / RATE, level };
}
let bad = 0; const check = (ok, text) => { console.log((ok ? 'ok   ' : 'FAIL ') + text); if (!ok) bad++; };
const song = new SongTime(temposOf(xm.rows)), { rows, end, level } = play(addEmptyPatterns(file));
if (rows.at(-1)[0] === 0) rows.pop();                                       // the song's end is reported as its start
const same = xm.rows.filter((r, i) => rows[i] && r[0] === rows[i][0] && r[1] === rows[i][1]).length;
check(same === xm.rows.length && rows.length === same, `${same} of ${xm.rows.length} rows in the same order (played: ${rows.length})`);
const off = f => xm.rows.reduce((w, r, i) => rows[i] && Math.abs(f(r[2]) - rows[i][2]) > Math.abs(w) ? f(r[2]) - rows[i][2] : w, 0) * 1000;
check(Math.abs(off(t => song.toSong(t))) < LIMIT, `furthest row: ${off(t => song.toSong(t)).toFixed(2)} ms (without songtime.js: ${off(t => t).toFixed(1)} ms)`);
check(xm.rows.every(r => Math.abs(song.toDemo(song.toSong(r[2])) - r[2]) < 1e-9), 'there and back again');
const quiet = Math.min(...level.slice(239, 262)); check(quiet > 0.005, `sound to the end (${end.toFixed(2)} s): quietest second after 239 s has level ${quiet.toFixed(4)}`);
console.log(bad ? `${bad} check(s) failed` : 'all checks passed'); process.exit(bad ? 1 : 0);
