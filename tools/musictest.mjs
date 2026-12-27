// node tools/musictest.mjs [URL] [--short] [--pictures] : music against picture (musiclib.mjs says how).
//   URL: a live page instead of web/; WEB=DIR: serve another copy of web/ (an older version must be given window.playTime = its cur)
//   --short: start, jumps and pause only; --pictures: only print a fingerprint of the paused picture at each jump time
import { fileURLToPath } from 'url';
import { chiptuneRender, musicTest } from './musiclib.mjs';
import { addEmptyPatterns } from '../web/js/xmfill.js';
const web = fileURLToPath(new URL('../web', import.meta.url));
await musicTest({
  web, root: process.env.WEB, canvas: '#c', ready: "window.demoReady && document.querySelector('#pp').textContent === 'Play'",
  render: await chiptuneRender(web, 'vendor/chiptune3.worklet.js', { interpolationFilter: 0 }, addEmptyPatterns),
  modules: [{ file: 'assets/music/SQUADEMO.XM', from: 0, secs: 264 }],
  play: "playing() || document.querySelector('#pp').click()", pause: "playing() && document.querySelector('#pp').click()", playing: 'playing()',
  jump: t => `seekTo(${t})`, time: 'songTime()',   // the module's time; that the rows fit the picture's time is tools/rowtest.mjs
  settled: 'shown() === wantFrame(playTime())',
  jumps: [5.33, 23.1, 47.7, 80.05, 110.3, 121.3, 150.6, 200.2, 233.3, 250.4], long: 150,
  end: { near: 260, is: 'shown() >= lastFrame() - 2', hold: true },
});
