// Run-length coding of a 320x200 frame (used by scene 0x243a9).  Bytes 0xfd..0xff are "run" values: a run of one of them is stored
// as (value, count); every other byte starts a literal block: (first byte, n, n more bytes) with n up to 255 bytes below 0xfd.

// 0x2eb61: encode the 64000 bytes of src (from soff) into dst (from doff); returns the end of the output
export function rleEncode(dst, doff, src, soff) {
  const end = soff + 0xfa00; let p = soff, o = doff;
  do {
    let n = 0; const v = src[p];
    if (v >= 0xfd) {
      while (n < 0xff && p < end && src[p] === v) { n++; p++; }
      dst[o++] = v; dst[o++] = n;
    } else {
      dst[o++] = v; p++; const at = o++;
      while (n < 0xff && p < end && src[p] < 0xfd) { dst[o++] = src[p++]; n++; }
      dst[at] = n;
    }
  } while (p < end);
  return o;
}

// 0x2ebdd: decode into the 64000 bytes of dst (from doff): a run value skips its count of bytes (they keep what dst held: the runs
// are transparent), a literal block is copied
export function rleDecode(dst, doff, src, soff) {
  const end = doff + 0xfa00; let o = doff, p = soff;
  do {
    const v = src[p];
    if (v >= 0xfd) { o += src[p + 1]; p += 2; }
    else { dst[o++] = v; const n = src[p + 1]; dst.set(src.subarray(p + 2, p + 2 + n), o); o += n; p += 2 + n; }
  } while (o < end);
}
