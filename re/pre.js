// natives of the engine layer (guest 0x1c000 region) in terms of the recompiled code; appended to the generated module by x86js.py (PRELUDE)
const callf = a => { esp = (esp - 4) | 0; FN[a](); };
const cbs = type => { for (let i = 0; i < 8; i++) { const p = R.rd32(0x111bfc + 4 * i); if (p && R.rd32(0x111c3c + 4 * i) === type) callf(p); } };
// 0x1ca79(0) = 0x1cab2: song position (the driver supplies it), then the type-0 callbacks once per elapsed 60 Hz tick; returns the number of ticks
function POLL() { R.H.pos(); const t = R.rd32(0x10ce4c); let dt = t - R.rd32(0x10ce50); R.wr32(0x10ce50, t); const n = dt; for (; dt > 0; dt--) cbs(0); return n; }
// present: the harness grabs the frame, then its trampoline runs the MIDAS 60 Hz callback 0x1c0a3 (= 0x1ca79(1) type-1 callbacks, tick++) TPF times
function PRESENT(buf, rows) { R.H.present(buf, rows); for (let i = 0; i < R.H.TPF; i++) { cbs(1); R.wr32(0x10ce4c, R.rd32(0x10ce4c) + 1); } PRESENT_END(); }
R.H.ind = a => { if (!FN[a]) throw new Error('indirect call to unrecompiled 0x' + (a >>> 0).toString(16)); return FN[a](); };   // indirect call: the generated code has already pushed the return slot
// after the ISR ticks the driver may unwind to the caller (frame boundary); the resume point is R.S.rpc in f_R.S.rfn (set before the native call)
const PRESENT_END = () => R.H.yield && R.H.yield();
// 0x31c33 blend (pusha/popa function, registers untouched): dst[i] = (T1[src[i]] + T2[dst[i]] & 255) ^ 0x80 over 0x4b000 bytes, T1/T2 = 256-byte rows of the 64 KB LUT [0x10ce80] selected by cl / by the low byte of ebx
function BLEND(d, s, a, c) { const m = R.m8, L = R.rd32(0x10ce80) & 0xffff0000, t1 = L | (c & 255) << 8, t2 = L | (a & 255) << 8; for (let i = 0; i < 0x4b000; i++) m[d + i] = (m[t1 + m[s + i]] + m[t2 + m[d + i]] & 255) ^ 128; }
// 0x3c104 = Watcom C++ array constructor helper: descriptor d: ctor address at +1, element size at +13; calls ctor(eax=element, edx=size) n times (the EH bookkeeping is dropped)
function ARR(p, n, d) { const c = R.rd32(d + 1), z = R.rd32(d + 13), p0 = p; if (!p) return; for (; n > 0; n--) { eax = p; edx = z; callf(c); p += z; } eax = p0; }   // the helper returns the array start (the caller does lea ebx,[eax-0x28])
// 0x2c25b (stdcall ret 0x14, pusha/popa): scaled sprite blit.  args dst,sx,sy,tex,bright (stack); x0=eax, x1=ebx, y0=edx, y1=ecx on entry.  Builds the 256-entry ramp T at 0x106d30, then per destination pixel
// dst = L[(T[tex[..]] + dst) & 255] with L = 256-byte table at 0x1062b8; 16.16 steps along x (column step table at 0x106530) and y.  The scratch globals 0x106508-0x10652c are written as the original does.
function SPR(eax_, ebx_, ecx_, edx_, sp) {
  const m = R.m8, A0 = R.rd32(sp), A1 = R.rd32(sp + 4), A2 = R.rd32(sp + 8), A3 = R.rd32(sp + 12), A4 = R.rd32(sp + 16);
  R.wr32(0x10652c, A0); R.wr32(0x106520, A1); R.wr32(0x106524, A2); R.wr32(0x106528, A3);
  let a = 0; for (let i = 0; i < 256; i++) { m[0x106d30 + i] = (a >>> 8) & 255; a = (a + A4) >>> 0; if (a >= 0x8000) a = 0x7fff; }
  let x0 = eax_, x1 = ebx_, y0 = edx_, y1 = ecx_;   // the asm's xchg ebx,edx leaves ebx=y0, edx=x1
  if (x0 >= 0x140 || x1 <= 0 || y0 >= 0xc8 || y1 <= 0) return;
  let w = (x1 - x0) | 0; if (w <= 0) return; let h = (y1 - y0) | 0; if (h <= 0) return;
  const dx = Math.floor((Math.imul(0x10000, A1) >>> 0) / (w >>> 0)), dy = Math.floor((Math.imul(0x10000, A2) >>> 0) / (h >>> 0));
  R.wr32(0x10650c, dx); R.wr32(0x106508, dy);
  let xs = 0, ys = 0; let X1 = (x0 + w) | 0, Y1 = (y0 + h) | 0;
  if (x0 < 0) { xs = (-Math.imul(x0, dx)) | 0; x0 = 0; }
  if (X1 > 0x140) X1 = 0x140;
  if (y0 < 0) { ys = (-Math.imul(y0, dy)) | 0; y0 = 0; }
  if (Y1 > 0xc8) Y1 = 0xc8;
  R.wr32(0x106510, xs); R.wr32(0x106514, ys);
  w = (X1 - x0) | 0; if (w <= 0) return; h = (Y1 - y0) | 0; if (h <= 0) return;
  R.wr32(0x106518, w); R.wr32(0x10651c, h);
  let s = (x0 + Math.imul(y0, 0x140) + A0) | 0, e = xs;
  const tb = 0x106530; for (let i = 0; i < w; i++) { R.wr32(tb + 4 * i, e >> 16); e = ((e & 0xffff) + dx) | 0; }
  let yy = ys;
  for (let r = 0; r < h; r++) {
    let b = Math.imul(yy >>> 16, A1) + A3 | 0; yy = (yy + dy) | 0; let p = s;
    for (let i = 0; i < w; i++, p++) { b = (b + R.rd32(tb + 4 * i)) | 0; const d = (m[0x106d30 + m[b]] + m[p]) & 255; m[p] = m[0x1062b8 + d]; }
    s += 0x140;
  }
  R.wr32(0x106514, yy); R.wr32(0x10651c, 0);
}
// 0x2c1bb (pusha/popa): 5-point smoothing of a 320-wide byte plane, 64000 bytes: d[i] = (((s[i-1]+s[i+1])&255) + s[i-320] + s[i+320] + s[i]) >> 3
// (the first add of each group has no adc, so its carry is lost as in the original); computed one dword at a time (reads, then the 4-byte store) like the asm
function BOX5(d, s) { const m = R.m8; for (let k = 0; k < 64000; k += 4, s += 4, d += 4) { let v0, v1, v2, v3;
  v0 = (((m[s - 1] + m[s + 1]) & 255) + m[s + 320] + m[s - 320] + m[s]) >> 3; v1 = (((m[s] + m[s + 2]) & 255) + m[s + 321] + m[s - 319] + m[s + 1]) >> 3;
  v2 = (((m[s + 1] + m[s + 3]) & 255) + m[s + 322] + m[s - 318] + m[s + 2]) >> 3; v3 = (((m[s + 2] + m[s + 4]) & 255) + m[s + 323] + m[s - 317] + m[s + 3]) >> 3;
  m[d] = v0; m[d + 1] = v1; m[d + 2] = v2; m[d + 3] = v3; } }
// 0x2bb83 / 0x2bcfc (pusha/popa): grid texture mapper.  Vertex grid at 0x12a544 (12-byte vertices {u, v, ..}, RS bytes per grid row), NR x NC blocks of 8x8 pixels,
// dst stride W; texel = tex[(tex & 0xffff0000) | u.hi8 << 8 | v.int8].  u/v are stepped per pixel with a 32-bit add whose carry ripples into the 8-bit v integer
// (the asm's add edx,ebp / adc bl,cl pairs) and per row with the same trick (0x106e39/0x106e3d steps, 0x106e4a/0x106e4d carry bytes, written like the original).
function TMAP(tex, dst, RS, NR, NC, W) {
  const m = R.m8, rd = R.rd32, hi = tex & 0xffff0000, T = 4294967296; let esi = 0x12a544, edi = dst; R.wr32(0x106e31, tex);
  for (let by = 0; by < NR; by++) { for (let bx = 0; bx < NC; bx++) {
    const u0 = rd(esi), v0 = rd(esi + 4);
    let a = (rd(esi + 12) - u0) | 0, d = (((rd(esi + RS + 12) - rd(esi + RS)) | 0) - a) | 0; a >>= 3; d >>= 6;
    let ebp = a >>> 0, cl = (a >> 31) & 255, e39 = d >>> 0, e4a = (d >> 31) & 255;
    let e3d = ((rd(esi + RS) - u0) | 0) >> 3; let e4d = (e3d >> 31) & 255; e3d >>>= 0;
    let b = (rd(esi + 16) - v0) | 0, f = (((rd(esi + RS + 16) - rd(esi + RS + 4)) | 0) - b) | 0; b >>= 3; f >>= 6;
    cl = (cl + ((b >> 8) & 255)) & 255; let s = ebp + ((b << 24) >>> 0); ebp = s % T; cl = (cl + (s >= T)) & 255;
    e4a = (e4a + ((f >> 8) & 255)) & 255; s = e39 + ((f << 24) >>> 0); e39 = s % T; e4a = (e4a + (s >= T)) & 255;
    const g = ((rd(esi + RS + 4) - v0) | 0) >> 3; e4d = (e4d + ((g >> 8) & 255)) & 255; s = e3d + ((g << 24) >>> 0); e3d = s % T; e4d = (e4d + (s >= T)) & 255;
    R.wr32(0x106e39, e39 | 0); m[0x106e4a] = e4a; R.wr32(0x106e3d, e3d | 0); m[0x106e4d] = e4d;
    let edx = (m[esi + 4] * 16777216 + 0x800000 + (u0 & 0xffff)), bl = m[esi + 5];
    for (let r = 0; r < 8; r++) {
      let E = edx, BL = bl, p = edi;
      for (let k = 0; k < 8; k++) { m[p + k] = m[hi | ((E >>> 8) & 255) << 8 | BL]; E += ebp; const c = E >= T ? 1 : 0; if (c) E -= T; BL = (BL + cl + c) & 255; }
      edx += e3d; let c = 0; if (edx >= T) { edx -= T; c = 1; } bl = (bl + e4d + c) & 255;
      ebp += e39; c = 0; if (ebp >= T) { ebp -= T; c = 1; } cl = (cl + e4a + c) & 255; edi += W;
    }
    esi += 12; edi -= 8 * W - 8;
  } esi += 12; edi += 8 * W - NC * 8; }
}
// 0x38938: in-place 8x8 integer IDCT of 64 int32 at p (two fixed-point passes through a stack temp); the same arithmetic as web/js/dct.js idct() (golden-verified port). eax is dead after the call (0x38f3d reloads it).
const IDT = new Int32Array(64), IDB = new Int32Array(64);
function IDCT(p) { const b = IDB, t = IDT, imul = Math.imul; for (let i = 0; i < 64; i++) b[i] = R.rd32(p + 4 * i);
  for (let pass = 0; pass < 2; pass++) { const s = pass ? t : b, d = pass ? b : t;
    for (let it = 0; it < 8; it++) { const o = it * 8, x0 = s[o], x1 = s[o + 1], x2 = s[o + 2], x3 = s[o + 3], x4 = s[o + 4], x5 = s[o + 5], x6 = s[o + 6], x7 = s[o + 7];
      let e = imul(x0 + x4 | 0, 0xb505), f = imul(x0 - x4 | 0, 0xb505);
      const a = imul(x2, 0x61f8) - imul(x6, 0xec83) | 0, c = imul(x6, 0x61f8) + imul(x2, 0xec83) | 0;
      const t128 = e + c | 0, x2n = f + a | 0, t12c = f - a | 0; e = e - c | 0;
      const t130 = imul(x3 + x5 | 0, 0xb505) + 0x2000 >> 14, t134 = imul(x3 - x5 | 0, 0xb505) + 0x2000 >> 14;
      const t108 = x1 << 2, e7 = x7 << 2, t138 = t108 + t130 | 0, t13c = t134 + e7 | 0, t140 = t108 - t130 | 0, e8 = e7 - t134 | 0;
      const t144 = imul(t138, 0x3ec5) + imul(t13c, 0xc7c) | 0, t148 = imul(t138, 0xc7c) - imul(t13c, 0x3ec5) | 0;
      const t14c = imul(t140, 0x238e) + imul(e8, 0x3537) | 0, e9 = imul(t140, 0x3537) - imul(e8, 0x238e) | 0;
      d[it] = t128 + t144 + 0x10000 >> 17; d[8 + it] = x2n + e9 + 0x10000 >> 17; d[16 + it] = t12c + t14c + 0x10000 >> 17; d[24 + it] = t148 + e + 0x10000 >> 17;
      d[32 + it] = e - t148 + 0x10000 >> 17; d[40 + it] = t12c - t14c + 0x10000 >> 17; d[48 + it] = x2n - e9 + 0x10000 >> 17; d[56 + it] = t128 - t144 + 0x10000 >> 17; } }
  for (let i = 0; i < 64; i++) R.wr32(p + 4 * i, b[i]); }
