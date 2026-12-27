// node tools/ffperf.mjs [URL] : pictures per second and jump times of the player per scene, in a muted headless Firefox (WebDriver BiDi, as fftest.mjs).
// Env SECS (3): seconds played per scene; FIRST: see below. Per scene: a jump to its middle (forward the first time: everything in between is
// computed), SECS of play there (changes of the picture shown, counted on every browser refresh), and a second
// jump to its last second (from the snapshot at its start). The load average is printed: the figures depend on what else the machine does.
import { spawn } from 'child_process'; import fs from 'fs'; import os from 'os'; import path from 'path'; import http from 'http';
import { Demo } from '../web/js/demo.js';
const WEB = new URL('../web/', import.meta.url).pathname, fps = 60, SECS = +(process.env.SECS || 3);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.webp': 'image/webp' };
let server = null, url = process.argv[2];
if (!url) { server = http.createServer((q, r) => { const f = path.join(WEB, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); url = `http://127.0.0.1:${server.address().port}/index.html`; }
// a debug port nobody uses: a browser left behind by another test would answer on a port picked blindly
const freePort = () => new Promise(r => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const port = await freePort(), prof = fs.mkdtempSync(path.join(os.homedir(), 'snap/firefox/common/ffprof-'));
fs.writeFileSync(path.join(prof, 'user.js'), 'user_pref("media.volume_scale", "0.0");\nuser_pref("media.autoplay.default", 0);\nuser_pref("media.autoplay.blocking_policy", 0);\nuser_pref("browser.shell.checkDefaultBrowser", false);\n');
const ff = spawn('firefox', ['--headless', '--no-remote', '--profile', prof, `--remote-debugging-port=${port}`, '--width=1100', '--height=900'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); let ws, id = 0; const pend = new Map();
for (let i = 0; i < 100 && !ws; i++) { await sleep(300); try { const w = new WebSocket(`ws://127.0.0.1:${port}/session`); await new Promise((ok, ko) => { w.onopen = ok; w.onerror = ko; }); ws = w; } catch {} }
if (!ws) { console.log('could not connect to firefox'); ff.kill(); process.exit(1); }
ws.onmessage = m => { const d = JSON.parse(m.data); if (pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('session.new', { capabilities: {} }); const ctx = (await send('browsingContext.getTree', {})).result.contexts[0].context;
const ev = async e => { const r = await send('script.evaluate', { expression: e, target: { context: ctx }, awaitPromise: true, resultOwnership: 'none' }); if (r.error || r.result.type === 'exception') throw new Error(JSON.stringify(r).slice(0, 300)); return r.result.result.value; };
await send('browsingContext.navigate', { context: ctx, url: url, wait: 'complete' });
for (let i = 0; i < 120 && !(await ev('!!window.demoReady')); i++) await sleep(250);
// jump: resolves with the ms from the seek to the wanted picture on the canvas
const jump = t => ev(`new Promise(r=>{const t0=performance.now(),k=window.wantFrame(${t});window.seekTo(${t});(function f(){window.shown()===k?r(performance.now()-t0):requestAnimationFrame(f)})()})`);
const toggle = () => ev("document.getElementById('pp').click()");
// FIRST=250,120: only the first jump of a freshly loaded page to each of these times (nothing computed yet); WAIT=5000: that
// many ms after the page was ready, the scout having run ahead
for (const t of (process.env.FIRST || '').split(',').filter(Boolean)) {
  await send('browsingContext.navigate', { context: ctx, url: url, wait: 'complete' }); for (let i = 0; i < 120 && !(await ev('!!window.demoReady')); i++) await sleep(50);
  await sleep(+(process.env.WAIT || 0));
  const l = os.loadavg()[0]; console.log(`first jump of a fresh page${process.env.WAIT ? ', ' + process.env.WAIT + ' ms after it was ready' : ''}, to ${t} s: ${(await jump(+t) / 1000).toFixed(2)} s (load ${l.toFixed(1)})`); }
const quit = async () => { await send('session.end'); ws.close(); ff.kill(); await sleep(500); fs.rmSync(prof, { recursive: true, force: true }); server && server.close(); process.exit(0); };
if (process.env.FIRST) await quit();
const st = Demo.SCENES.map(s => s[0]), end = await ev('window.lastFrame()') + 1; let started = false;
console.log(`${url} at ${fps} pictures/s, load ${os.loadavg()[0].toFixed(1)}`);
for (let i = 0; i < st.length; i++) {
  const a = st[i] / fps, b = (st[i + 1] || end) / fps, t = Math.max(a + 0.2, Math.min((a + b) / 2, b - SECS - 0.6)) + 0.5 / fps, j1 = await jump(t);
  await toggle(); if (!started) { started = true; await sleep(1500); }   // the first Play starts the audio
  const o = JSON.parse(await ev(`new Promise(r=>{const t0=performance.now();let n=0,ref=0,late=0,gap=0,tp=t0,last=window.shown(),first=last;(function f(){const s=window.shown(),tn=performance.now();if(ref){gap=Math.max(gap,tn-tp);if(s>last+1)late+=s-last-1;}tp=tn;ref++;if(s!==last){n++;last=s;}const e=performance.now()-t0;e<${SECS * 1000}?requestAnimationFrame(f):r(JSON.stringify({n,ref,late,gap,adv:last-first,e}))})()})`));
  await toggle(); const j2 = await jump(b - 1 + 0.5 / fps);
  console.log(`scene ${i} ${Demo.SCENES[i][1].name}: ${(o.n / o.e * 1000).toFixed(1)} pictures/s shown (the demo advanced ${(o.adv / o.e * 1000).toFixed(1)} frames/s, ${(o.ref / o.e * 1000).toFixed(0)} refreshes/s, ${o.late} pictures skipped, longest gap between refreshes ${o.gap.toFixed(0)} ms); jump to ${t.toFixed(1)} s ${(j1 / 1000).toFixed(2)} s, to its last second ${(j2 / 1000).toFixed(2)} s; ${(await ev("document.getElementById('rc').textContent")).replace(/.*, (.*ms\/frame).*/, '$1')}`);
}
console.log(`load ${os.loadavg()[0].toFixed(1)}`);
await quit();
