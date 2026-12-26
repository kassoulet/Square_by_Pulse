// node tools/fftest.mjs [URL] (adapted from acme_303/web/tools/fftest.mjs) : headless Firefox over WebDriver BiDi (for machines without google-chrome; full.mjs/shot.mjs need Chrome's CDP).
// Without URL it serves web/ itself. Checks: the linked pages load, web/ ships no recompiled code, the player is 4:3, the worker
// (the readable port, js/demo.js) renders in real time while playing, play runs the clock, pause freezes clock and frame, and every seek shows
// exactly the frame the time maps to, with the canvas compared byte for byte with the same port frame rendered here in node.
import { spawn } from 'child_process'; import fs from 'fs'; import os from 'os'; import path from 'path'; import http from 'http';
import { Demo, FILES } from '../web/js/demo.js';
const WEB = new URL('../web/', import.meta.url).pathname;
let server = null, url = process.argv[2];
const Q = process.env.QUERY || '';   // e.g. QUERY=?fps=30: an address parameter the player no longer knows must change nothing
if (!url) {
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.wasm': 'application/wasm' };
  server = http.createServer((q, r) => { let f = path.join(WEB, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html';
    if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); url = `http://127.0.0.1:${server.address().port}/index.html`;
}
// a debug port nobody uses: a browser left behind by another test would answer on a port picked blindly
const freePort = () => new Promise(r => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const port = await freePort();
const snapDir = path.join(os.homedir(), 'snap/firefox/common');   // snap Firefox cannot see the host /tmp: keep the profile where it can
const prof = fs.mkdtempSync(path.join(fs.existsSync(snapDir) ? snapDir : os.tmpdir(), 'ffprof-'));
fs.writeFileSync(path.join(prof, 'user.js'), 'user_pref("media.autoplay.default", 0);\nuser_pref("media.volume_scale", "0.0");\nuser_pref("media.autoplay.blocking_policy", 0);\nuser_pref("browser.shell.checkDefaultBrowser", false);\n');
const ff = spawn('firefox', ['--headless', '--no-remote', '--profile', prof, `--remote-debugging-port=${port}`, '--width=1100', '--height=900'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws; for (let i = 0; i < 100 && !ws; i++) { await sleep(300); try { const w = new WebSocket(`ws://127.0.0.1:${port}/session`); await new Promise((ok, ko) => { w.onopen = ok; w.onerror = ko; }); ws = w; } catch {} }
if (!ws) { console.log('could not connect to firefox'); ff.kill(); process.exit(1); }
let id = 0; const pend = new Map(), logs = [];
ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } else if (d.method === 'log.entryAdded') logs.push(d.params.level + ': ' + d.params.text); };
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('session.new', { capabilities: {} }); await send('session.subscribe', { events: ['log.entryAdded'] });
const ctx = (await send('browsingContext.getTree', {})).result.contexts[0].context;
const ev = async e => { const r = await send('script.evaluate', { expression: e, target: { context: ctx }, awaitPromise: true, resultOwnership: 'none' }); if (r.error || r.result?.type === 'exception') return { err: r.message || r.result?.exceptionDetails?.text }; const v = r.result.result; return v.type === 'undefined' || v.type === 'null' ? null : v.value; };
const nav = async u => send('browsingContext.navigate', { context: ctx, url: u, wait: 'complete' });
let fails = 0; const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };

// 1. the other pages
const base = url.replace(/[^/]*$/, '');
for (const p of ['index.html', 'about.html', 'porting.html', 'writeups/WRITEUP-effects.html', 'writeups/WRITEUP-asm.html']) {
  await nav(base + p);
  await ev("Promise.all([...document.images].map(i => { i.loading = 'eager'; return i.decode().catch(() => 0); }))");   // lazy images below the fold
  if (p === 'index.html') for (let i = 0; i < 120 && !(await ev('window.demoReady')); i++) await sleep(500);   // let the worker load before leaving the page
  const r = await ev("JSON.stringify({t:document.title,imgs:[...document.images].length,broken:[...document.images].filter(i=>!i.complete||!i.naturalWidth).map(i=>i.src),links:[...document.querySelectorAll('a[href]')].map(a=>a.getAttribute('href')).filter(h=>!/^(https?:|#|\\?)/.test(h))})");
  const o = JSON.parse(r); const bad = []; for (const h of o.links) { const u = new URL(h, base + p).href; const s = await fetch(u).then(x => x.status).catch(() => 0); if (s !== 200) bad.push(h + ':' + s); }
  check(o.broken.length === 0 && bad.length === 0, `${p}: "${o.t}", ${o.imgs} images, ${o.links.length} local links` + (o.broken.length ? ' broken images ' + o.broken.join(' ') : '') + (bad.length ? ' broken links ' + bad.join(' ') : ''));
}
// 2. the shipped files: no recompiled x86 code, no emulator
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const rc = walk(WEB).filter(f => !f.includes('/tools/') && (/\.m?js$/.test(f) ? /gen\.mjs|x86rt|recompile\//.test(fs.readFileSync(f, 'utf8'))
  : /\.html$/.test(f) && /(src|href)="[^"]*(gen\.mjs|x86rt|recompile\/)/.test(fs.readFileSync(f, 'utf8'))) || /gen\.mjs$|x86rt/.test(f));
check(rc.length === 0 && !fs.existsSync(WEB + 'recompile'), `web/ ships no recompile (files mentioning gen.mjs/x86rt/recompile/: ${rc.length ? rc.join(' ') : 'none'})`);
// 3. the player
await nav(url + Q);
for (let i = 0; i < 120; i++) { await sleep(500); if (await ev('window.demoReady')) break; }
check(await ev('window.demoReady') === true, 'player ready');
check(await ev('window.wantFrame(100)') === 6000 && await ev('window.lastFrame()') === 15781, `one picture per 60 Hz tick: picture ${await ev('window.wantFrame(100)')} at 100 s, last ${await ev('window.lastFrame()')} (${Q || 'plain address'})`);
const r = JSON.parse(await ev("JSON.stringify(document.getElementById('c').getBoundingClientRect())"));
check(Math.abs(r.width / r.height - 4 / 3) < 0.01, `canvas ${r.width.toFixed(0)}x${r.height.toFixed(0)} aspect ${(r.width / r.height).toFixed(3)} (4:3)`);
await ev("document.getElementById('pp').click()");
let a1; for (let i = 0; i < 40; i++) { await sleep(500); a1 = await ev("document.getElementById('tm').textContent"); if (!a1.startsWith('0:00') && !a1.startsWith('0:01')) break; }
const fa = await ev('window.shown()'); await sleep(1500); const fb = await ev('window.shown()');
check(!a1.startsWith('0:00') && fb > fa, `play: clock runs (${a1}), the worker renders in real time (frame ${fa} -> ${fb} in 1.5 s, ${await ev("document.getElementById('rc').textContent")})`); await ev("document.getElementById('pp').click()");
await sleep(700);
const p1 = await ev("document.getElementById('tm').textContent"), f1 = await ev('window.shown()'); await sleep(2000);
const p2 = await ev("document.getElementById('tm').textContent"), f2 = await ev('window.shown()');
check(p1 === p2 && f1 === f2, `pause: paused ${p1} -> ${p2}, frame ${f1} -> ${f2}`);
// seeks: the frame each time maps to, against the port run here in node
const targets = [3, 15.5, 10, 0.5, 120, 250, 140];   // the opening scene (320x480 then 320x200 frames), then a forward run to 2:00 and 4:10, then back
const wantK = []; for (const t of targets) wantK.push(await ev(`window.wantFrame(${t})`));
const files = {}; for (const n of FILES) files[n] = new Uint8Array(fs.readFileSync(WEB + 'assets/' + n));
const ref = new Map(), maxK = Math.max(...wantK);
for (const { k, frame, rows, dac } of new Demo(JSON.parse(fs.readFileSync(WEB + 'assets/xm_times.json')), files).frames()) {
  if (wantK.includes(k)) ref.set(k, { fr: frame.slice(0, 320 * rows), rows, pal: dac.slice() });
  if (k >= maxK) break;
}
for (let i = 0; i < targets.length; i++) {
  const t = targets[i], want = wantK[i];
  const ts = Date.now(); await ev(`window.seekTo(${t})`); let shown;
  for (let j = 0; j < 480; j++) { await sleep(250); shown = await ev('window.shown()'); if (shown === want) break; }   // the worker replays from the scene's snapshot
  await sleep(100); const secs = ((Date.now() - ts) / 1000).toFixed(1);
  const got = Buffer.from(await ev("(()=>{const d=document.getElementById('c').getContext('2d').getImageData(0,0,320,document.getElementById('c').height).data;let s='';for(let i=0;i<d.length;i+=8192)s+=String.fromCharCode(...d.subarray(i,i+8192));return btoa(s);})()"), 'base64');
  const { fr, pal, rows } = ref.get(want), exp = new Uint8ClampedArray(320 * rows * 4);
  for (let j = 0; j < 320 * rows; j++) { const c = fr[j] * 3; exp[j * 4] = pal[c] * 255 / 63; exp[j * 4 + 1] = pal[c + 1] * 255 / 63; exp[j * 4 + 2] = pal[c + 2] * 255 / 63; exp[j * 4 + 3] = 255; }
  let diff = Math.abs(got.length - exp.length); for (let j = 0; j < Math.min(got.length, exp.length); j++) if (got[j] !== exp[j]) diff++;
  check(shown === want && diff === 0, `seek ${t} s: frame ${want} wanted, ${shown} shown, canvas vs the node port frame: ${diff} differing bytes, ${secs} s (tm ${await ev("document.getElementById('tm').textContent")})`);
}
// 4. the player has one rate: an old address with ?fps=30 is the same player
await nav(url + '?fps=30'); for (let i = 0; i < 120; i++) { await sleep(500); if (await ev('window.demoReady')) break; }
await ev('window.seekTo(3.02)'); let s30; for (let j = 0; j < 120; j++) { await sleep(250); s30 = await ev('window.shown()'); if (s30 === 181) break; }
check(s30 === 181 && await ev('window.lastFrame()') === 15781, `?fps=30 changes nothing: picture ${s30} at 3.02 s (181 = 60 a second), last ${await ev('window.lastFrame()')}`);
const errs = logs.filter(l => /^error/.test(l)); check(errs.length === 0, `console errors: ${errs.length}` + (errs.length ? '\n  ' + errs.slice(0, 10).join('\n  ') : ''));
console.log(fails ? `${fails} check(s) failed` : 'all checks passed');
await send('session.end'); ws.close(); ff.kill(); fs.rmSync(prof, { recursive: true, force: true }); server && server.close(); process.exit(fails ? 1 : 0);
