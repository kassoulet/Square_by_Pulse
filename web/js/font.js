// The proportional font (font.raw: 2400x64 pixels, glyphs separated by empty columns) set up by the engine at start-up (0x2ce4e)
// and the two text routines 0x2cf8a (width) / 0x2cef7 (draw).
export const FONT_W = 2400, FONT_H = 64;
const CHARS = "?!{}()-:;@+'abcdefghijklmnopqrstuvwxyz0123456789";   // glyph order in font.raw (0x1037f0)
const SPACE_W = 5;   // width of characters that have no glyph (the value past the end of the width table)

let F = null;
export function font(E) {
  if (F) return F;
  const pix = E.file('font.raw').subarray(0, FONT_W * FONT_H), glyph = new Uint8Array(256).fill(255), start = [], width = [];
  const empty = x => { if (x < 0 || x >= FONT_W) return true; for (let y = 0; y < FONT_H; y++) if (pix[y * FONT_W + x]) return false; return true; };
  let x = 0;
  for (let g = 0; g < CHARS.length; g++) {
    while (empty(x)) x++;
    const x0 = x; while (!empty(x)) x++;
    glyph[CHARS.charCodeAt(g)] = g; start.push(x0); width.push(x - x0);
  }
  return (F = { pix, glyph, start, width });
}
const w = (f, ch) => { const g = f.glyph[ch]; return g === 255 ? SPACE_W : f.width[g]; };

// 0x2cf8a: pixel width of a string, one column of spacing per character
export function textWidth(E, s) { const f = font(E); let n = 0; for (const c of s) n += w(f, c.charCodeAt(0)) + 1; return n; }

// 0x2cef7: draw a string at dst[off], 64 rows of the given stride; each glyph is copied with one column of the font after it, unknown characters clear their cell
export function drawText(E, dst, off, s, stride) {
  const f = font(E);
  for (const c of s) {
    const g = f.glyph[c.charCodeAt(0)], n = w(f, c.charCodeAt(0)) + 1;
    for (let y = 0; y < FONT_H; y++) {
      if (g === 255) dst.fill(0, off + y * stride, off + y * stride + n);
      else dst.set(f.pix.subarray(f.start[g] + y * FONT_W, f.start[g] + y * FONT_W + n), off + y * stride);
    }
    off += n;
  }
}
