# SQUARE (Pulse (pLsE), 1998) - reverse engineering + JavaScript port (work in progress)

> **Work in progress:** the web player still runs a *mechanical translation* of the original machine code (static recompile, one JS line per x86 instruction), which is not a real port. A readable JavaScript port, effect by effect, is being written and will replace it; the recompile stays in `re/` only as a reference to diff the port against.

"square" by Pulse, final version of the SERVO98 compo entry (code Statix = Alex Evans, Dune; gfx Haplo, Zeb; music Mario, Shad). DOS, PMODE/W 1.22 + Watcom C + MIDAS 0.7.b1, mode 13h / unchained VGA, FPU heavy.
Originals (`SQUARE.EXE`, `SQUARE.PAK`, `*.LZW`, `SQUADEMO.XM`, NFO) are untouched next to the port and git-ignored.

## Status
The whole demo runs in the browser from the original's own code: every scene function that `main` calls (15 calls, 14 functions; the start-up precalculation 0x2f7d7 is not shown) is statically recompiled from the unpacked EXE to JavaScript (`re/x86js.py` -> `web/js/sqr.gen.mjs`) and stepped frame by frame from a snapshot of the program's memory at that scene's entry (`web/assets/rc*.bin.gz`) plus the original `SQUARE.PAK` / `PEOPLE.LZW` / `ZEBOU.LZW`. This is a recompilation, not an understood-and-rewritten port: see the write-ups for what the effects do.

**Bit-exactness, measured** (session 15 of `re/NOTES.md`): each scene's frames (320x200 or 320x480 palette indices) and the VGA DAC palette shown with each frame are compared with a "golden" run of the original EXE under Unicorn, through the browser driver (`node tools/rc_scene_test.mjs ASSET GOLDDIR N`: all N frames stepped, then 5 seeks backwards/forwards over checkpoints). The goldens run with the x87 control word the demo really uses (0x127f, 53-bit precision; earlier sessions modelled 24 bits, an emulator artefact, see the notes) and the harness's time model: 2 ticks of the 60 Hz MIDAS timer per flip (30 fps), the music position from the XM timing table.

| start (s) | function | flips | result vs golden (pixels / DAC / seeks) |
|---|---|---|---|
| 0 | 0x29a81 | 632 | exact: 0 / 0 / 0 of 5 |
| 21.07 | 0x366f2 | 941 | exact: 0 / 0 / 0 of 5 |
| 52.43 | 0x305f7 | 630 | exact: 0 / 0 / 0 of 5 |
| 73.43 | 0x1faa1 | 157 | exact: 0 / 0 / 0 of 5 |
| 78.67 | 0x2edbd | 656 | exact: 0 / 0 / 0 of 5 |
| 100.57 | 0x31f0a | 245 | exact: 0 / 0 / 0 of 5 |
| 108.73 | 0x28f64 | 722 | exact: 0 / 0 / 0 of 5 |
| 132.80 | 0x243a9 | 1138 | exact: 0 / 0 / 0 of 5 |
| 170.73 | 0x34674 | 301 | exact: 0 / 0 / 0 of 5 |
| 180.77 | 0x33b7e | 329 | exact: 0 / 0 / 0 of 5 |
| 191.73 | 0x32a9a (1st call) | 242 | exact: 0 / 0 / 0 of 5 |
| 199.80 | 0x2f420 | 240 | exact: 0 / 0 / 0 of 5 |
| 207.8 | 0x338a5 | 120 | exact: 0 / 0 / 0 of 5 |
| 211.80 | 0x32a9a (2nd call) | 133 | exact: 0 / 0 / 0 of 5 |
| 216.23 | 0x390ab (people) | 1500 (the player shows 1403, to the end of the music) | exact: 0 / 0 / 0 of 5 |

What the "exact" claim does not cover: (1) the time model is the harness's (2 ticks per flip), a real PC would flip at its own speed; (2) the goldens are Unicorn, whose `fsin`/`fcos`/`fyl2x`/`f2xm1` are the host's libm double functions (the JS uses V8's `Math.*`, which differs from glibc on rare arguments; no frame hit one); (3) the start of each scene is the emulator's memory at that point, the scenes before it are not replayed (seeking is exact because of that); (4) hardware and libc are replaced by hand-written natives (present, poll, PAK file reads, malloc with the guest's addresses replayed, sqrt/log/exp/pow wrappers including their error returns) and some hot loops by hand-written JS (listed in `WRITEUP-asm.md`), all checked by the same diffs.

**Readable port (in progress, not yet in the player)**: `web/js/scenes/*.js` + the shared modules (`engine.js`, `gfx.js`, `raster.js`, `cubefield.js`, `path.js`, `vec.js`, `x87math.js`, ...), one module per scene, compared with the recompiled scenes (offline oracle) by `node tools/port_test.mjs SCENE G/entry G N` after `node tools/oracle_gold.mjs web/assets/rcXXX.bin.gz G N`; engine routines one by one against the original's code with `node tools/unit_oracle.mjs` (127 cases). Measured 2026-12-16/18 (frames / pixel-differing / palette-differing / seeks differing):

| scene | port module | result |
|---|---|---|
| 0x29a81 | `plasma.js` | 632 / 0 / 0 / 0 of 5 |
| 0x2edbd | `wire.js` | 656 / 0 / 0 / 0 of 5 (with `POS=gold`, see below) |
| 0x28f64 | `greets.js` | 722 / 0 / 0 / 0 of 5 |
| 0x33b7e | `embers.js` | 328 / 0 / 0 / 0 of 3 |
| 0x32a9a (0xb00) | `brain.js` | 242 / 0 / 0 / 0 of 2 |
| 0x2f420 | `cubes.js` | 240 / 0 / 0 / 0 of 2 |
| 0x338a5 | `dune.js` | 120 / 0 / 0 / 0 of 1 (with `POS=gold`) |
| 0x32a9a (0xc0c) | `brain.js` | 133 / 0 / 0 / 0 of 1 |
| 0x390ab | `people.js` | first 1500 frames / 0 / 0 / 0 of 5 |
| 0x1faa1 | `molecules.js` | 157 / 0 / 0 / 0 of 2 (with `POS=gold`) |
| 0x305f7 | `planet.js` | 630 / 0 / 0 / 0 of 5 (with `POS=gold`) |
| 0x366f2 | `bulbs.js` | 941 / 0 / 0 / 0 of 5 (with `POS=gold`) |
| 0x243a9 | `canyon.js` | 1138 / 0 / 0 / 0 of 5 (the same with or without `POS=gold`) |
| 0x31f0a | `zebou.js` | 245 / 0 / 0 / 0 of 3 (the same with or without `POS=gold`) |
| 0x34674 | `tunnel.js` | 301 / 0 / 0 / 0 of 3 (the same with or without `POS=gold`) |

The assets of 0x2edbd, 0x338a5, 0x1faa1 and 0x305f7 are JUMP captures: the scene was started at tick 0 while the music player ran at its real place, and the song position it saw does not follow `web/assets/xm_times.json` exactly (it lags one row now and then). For these four the test feeds the port the original's own position at each flip (`POS=gold`, from `G/postrace.json`); without it dune shows 2 pixel-differing and 102 palette-differing frames and wire diverges once the position decides something; molecules (whose clock starts at position 0 without the trace, so it never reaches its end rows) gives 0 pixel-differing frames but 36 palette-differing ones (its fade to grey at row 0x32f never starts) and runs past the golden's 157 frames; planet without the trace gives 389 pixel-differing and 44 palette-differing frames (its pulse overlay ends on a pattern change, which then comes at another frame). A full-run check of those four scenes needs a new Unicorn capture (not done). 0x366f2 (`bulbs.js`) is a JUMP capture too: without the trace it gives 782 pixel-differing and 0 palette-differing frames (its clock and the room light follow the song position). 0x243a9 (`canyon.js`) gives 0 differing frames both with and without the trace. Its cave mesh (35440 vertices, 70918 faces) is made at start-up by the ported field + marching-cubes code (`web/js/canyon.js`, 0x216c8 + 0x2242d), which equals the original's mesh in every position, normal, texture coordinate and face (unit_oracle); the marching-cubes case table is EXE data (`MCUBE` in `data.js`). 0x31f0a (`zebou.js`) gives 0 differing frames with and without the trace too; its wireframe molecule (0x1e963) tests each bond's z on the bond's first atom and the next bond's first atom, so for the last bond it reads a word past the bond array (an atom index 0x1515 whose z word is negative in the original run): the port never draws the last bond, a value measured in the oracle's heap, not derived. 0x34674 (`tunnel.js`) gives 0 differing frames with and without the trace as well. With it, every one of the 15 scene calls has a readable port with 0 differing frames over its golden (people: the first 1500 of its frames); the port is not yet wired into the player, which still runs the recompile. Note: those four goldens also carry the opening scene's flicker timer callback (0x29a3b, which draws rand() numbers, so it matters for molecules' random placements) because their snapshot was taken during its part 1; the port runs it there for the test only, as the original removes it when part 1 ends.

**Speed**: some scenes still need more than the 33 ms a flip allows, and the picture then lags the music until the next scene starts. The session-15 speed work (per-flag liveness in the recompiler, natives for the texture mapper, span fills, smoothing and IDCT) roughly halved the time per flip: 0x305f7 went from 309 to 160 ms/flip, measured back to back with load average 20-45. The node driver test with load average 11-15 gives wall-clock ms per frame of: 0x29a81 24, 0x366f2 96, 0x305f7 37, 0x1faa1 41, 0x2edbd 63, 0x31f0a 20, 0x28f64 37, 0x243a9 45, 0x34674 26, 0x33b7e 29, 0x32a9a 44 / 51, 0x2f420 50, 0x338a5 21, 0x390ab 19. These figures include gunzip, the frame compare and the 5 seeks, so they are upper bounds, and none was measured on an idle machine or in a browser.

Other verified parts (not used by the player any more): the PAK/LZW codec (`web/js/lzw.js`, 67 PAK entries + the two .LZW files equal the guest decode), the PEOPLE DCT frame decoder (`web/js/dct.js`, 117 frames). The earlier hand ports of the people scene (`people.js`, `blur.js`) were checked against goldens captured at 24-bit x87 precision (an emulator artefact, see notes); the player now uses the recompiled scene instead.

Tools: `re/harness.py` (Unicorn run with a virtual 60 Hz clock; `SNAP`/`LOAD` snapshots with the x87 CW, `SNAPDIR` = snapshot at every scene entry, `JUMP`/`TOFF`), `re/rc_gold.py` (golden capture, `MAL=1` malloc replay), `re/rcpack.sh` (asset from the pages the scene reads + validation), `tools/rc_run.mjs` (diff on full memory), `tools/uitest.mjs` (headless Chrome: play/pause/seek and every scene draws).

## Run
```
cd web && python3 -m http.server 8000
cd re && python3 unpack_clean.py /tmp/mem.bin && SQ_MEM=/tmp/mem.bin python3 pak_extract.py /tmp/pak     # unicorn, no -I
```

Next steps are in `re/NOTES.md` ("Next"). Write-ups: `WRITEUP-asm.md`, `WRITEUP-effects.md` (HTML in `web/writeups/` generated with `../tools/mkwriteups.sh pls_sqrf web`; the `origin` remote is a PLACEHOLDER). Player smoke test: `node tools/uitest.mjs` (headless Chrome, play/pause/seek, every scene draws). It passed in earlier sessions; it was not run after session 15 (no Chrome on the machine).
