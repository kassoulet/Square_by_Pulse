// lzw.js - port of the PAK / .LZW bit-stream decoder of SQUARE.EXE (0x1d92e init, 0x2c5fc decode loop, 0x2c6e2 bit reader).
// GIF-like LZW, MSB-first bits: width starts at 9; code 0x100 = end, 0x101 = width+1 (explicit, no implicit growth), 0x102 = reset (next=0x103, width=9,
// then a literal first code); first code of the stream is a plain 9-bit literal; entries are {char, prefix}; KwKwK handled as in GIF.
export function lzwDecode(src, outLen = Infinity) {
  const start = new Int32Array(0x10000), len = new Int32Array(0x10000);   // where in the output an entry's text stands: the text of the code before it and one byte more
  let out = new Uint8Array(outLen === Infinity ? 0x40000 : outLen + 0x10000), n = 0;
  let pos = 0, held = 0, bits = 0, next = 0x103, width = 9;                // held: the last `bits` bits read and not used yet
  const code = () => { while (bits < width) { held = (held << 8 | src[pos++]) & 0xffffff; bits += 8; } bits -= width; return held >> bits & (1 << width) - 1; };
  let at = 0, count = 1; out[n++] = code();                                // text of the previous code
  while (n < outLen && pos - (bits >> 3) < src.length) {
    const c = code();
    if (c === 0x100) break;
    if (c === 0x101) { width++; continue; }
    if (c === 0x102) { next = 0x103; width = 9; at = n; count = 1; out[n++] = code(); continue; }
    if (n + 0x10000 > out.length) { const more = new Uint8Array(out.length * 2); more.set(out); out = more; }
    const from = n; start[next] = at; len[next] = count + 1;               // its last byte is the first of the text that follows now, which stands right behind it
    if (c < 256) out[n++] = c;
    else for (let p = start[Math.min(c, next)], e = p + len[Math.min(c, next)]; p < e; p++) out[n++] = out[p];   // c = next: the entry just being made, copied while it grows
    next++; at = from; count = n - from;
  }
  return out.slice(0, Math.min(n, outLen));
}
