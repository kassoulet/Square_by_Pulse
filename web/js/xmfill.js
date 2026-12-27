// xmfill.js - the empty patterns at the end of the song.
//
// SQUADEMO.XM ends with four orders of pattern 54, but the file only holds patterns 0 to 52: FastTracker 2 does not
// save empty ones.  The demo's MIDAS makes such a pattern itself, 64 empty rows (0x40708), and the notes that are
// still sounding go on for 24 seconds under the last scene.  libopenmpt leaves these orders out and stops.  So the
// missing patterns are added here to the copy of the file it gets.
export function addEmptyPatterns(file) {
  const old = new Uint8Array(file), v = new DataView(old.buffer, old.byteOffset, old.byteLength);
  const orders = v.getUint16(64, true), held = v.getUint16(70, true), named = Math.max(...old.subarray(80, 80 + orders)) + 1;
  if (named <= held) return file;
  let end = 60 + v.getUint32(60, true);                                 // behind the last pattern
  for (let i = 0; i < held; i++) end += v.getUint32(end, true) + v.getUint16(end + 7, true);
  const out = new Uint8Array(old.length + 9 * (named - held)), w = new DataView(out.buffer);
  out.set(old.subarray(0, end)); out.set(old.subarray(end), out.length - (old.length - end));
  w.setUint16(70, named, true);
  for (let i = held; i < named; i++, end += 9) { w.setUint32(end, 9, true); w.setUint16(end + 5, 64, true); }   // a header of 9 bytes, 64 rows, no data
  return out.buffer;
}
