// songtime.js - the demo's time and the module player's time of the same music row.
//
// The demo's row table has every row at its exact tempo (a tick lasts 2.5 / BPM seconds).  libopenmpt makes a tick
// a whole number of samples, rounded down, so it plays a little fast and the picture would fall behind its music
// row by row.  SongClock is a PlayClock that is asked and told the demo's time while the module runs at its own speed.
import { PlayClock } from './playclock.js';

export const RATE = 48000;         // the AudioContext is made with this rate: at another one the rounding is another one

// tempos: [[demo's time, BPM from there on], ...]
export class SongTime {
  constructor(tempos) {
    let song = 0;
    this.parts = tempos.map(([demo, bpm], i) => {
      const tick = RATE * 2.5 / bpm, part = { demo, song, speed: Math.floor(tick) / tick };
      if (i + 1 < tempos.length) song += (tempos[i + 1][0] - demo) * part.speed;
      return part;
    });
  }
  toSong(t) { const p = this.parts.findLast(p => p.demo <= t) ?? this.parts[0]; return p.song + (t - p.demo) * p.speed; }
  toDemo(s) { const p = this.parts.findLast(p => p.song <= s) ?? this.parts[0]; return p.demo + (s - p.song) / p.speed; }
}

// from rows [order, row, time, speed, BPM before the row's own commands]: a new tempo counts from its own row on
export function temposOf(rows) {
  const out = [];
  rows.forEach((r, i) => { const bpm = (rows[i + 1] ?? r)[4]; if (!out.length || out.at(-1)[1] !== bpm) out.push([r[2], bpm]); });
  return out;
}

export class SongClock {
  constructor(times) { this.times = times; this.clock = new PlayClock(); }
  get playing() { return this.clock.playing; }
  attach(ac, cp) { this.clock.attach(ac, cp); }
  wake() { return this.clock.wake(); }
  start() { this.clock.start(); }
  stop() { this.clock.stop(); }
  send() { this.clock.send(); }
  seek(t) { this.clock.seek(this.times.toSong(t)); }
  read() { return this.times.toDemo(this.clock.read()); }
  atRefresh(ms) { return this.times.toDemo(this.clock.atRefresh(ms)); }
  song() { return this.clock.read(); }                                  // the module's time, for the tests
}
