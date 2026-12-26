// node tools/thumbs.mjs OUTDIR K1 K2 ... : frames K (60 a second) of the port's chained run as PPM (6-bit DAC -> 8 bit), for the site's scene gallery
// (then: python3 -I -c "from PIL import Image; ..." to resize to 4:3 webp, see README "Site").
import fs from 'fs';
import { Demo, FILES } from '../web/js/demo.js';
const R = p => new URL('../' + p, import.meta.url);
const [out, ...ks] = process.argv.slice(2), want = new Set(ks.map(Number)), max = Math.max(...want);
const xm = JSON.parse(fs.readFileSync(R('web/assets/xm_times.json'))), files = {}; for (const n of FILES) files[n] = new Uint8Array(fs.readFileSync(R('web/assets/' + n)));
fs.mkdirSync(out, { recursive: true });
for (const { k, frame, rows, dac } of new Demo(xm, files).frames()) {
  if (want.has(k)) { const px = Buffer.alloc(320 * rows * 3); for (let i = 0; i < 320 * rows; i++) for (let c = 0; c < 3; c++) { const v = dac[frame[i] * 3 + c]; px[i * 3 + c] = v << 2 | v >> 4; }
    fs.writeFileSync(`${out}/g${String(k).padStart(4, '0')}.ppm`, Buffer.concat([Buffer.from(`P6 320 ${rows} 255\n`), px])); }
  if (k >= max) break;
}
