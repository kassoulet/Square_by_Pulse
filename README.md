# SQUARE (Pulse (pLsE), 1998) - reverse engineering + JavaScript port

"square" by Pulse, final version of the SERVO98 compo entry (code Statix = Alex Evans, Dune; gfx Haplo, Zeb; music Mario, Shad). DOS, PMODE/W 1.22 + Watcom C + MIDAS 0.7.b1, mode 13h / unchained VGA, FPU heavy.
Originals (`SQUARE.EXE`, `SQUARE.PAK`, `*.LZW`, `SQUADEMO.XM`, NFO) are untouched next to the port and git-ignored.

## Status
The web player runs a readable JavaScript port of the whole demo (`web/js/demo.js` + `web/js/scenes/*.js`, one module per scene, and the shared modules `engine.js`, `gfx.js`, `raster.js`, ...), rendered in real time in a worker (`web/js/worker.js`) from the original `SQUARE.PAK` / `PEOPLE.LZW` / `ZEBOU.LZW`: no frame is stored. `demo.js` is the script of the original's `main`: the 15 scene calls one after another on one engine, each running until its song position ends; frame k is shown at k/30 s (two 60 Hz ticks per flip, the time model below). Seek = restore the engine snapshot taken at the start of the scene the time falls in, then replay to the frame (a scene not reached yet is run up to). The static recompile of the original's code that was the player until 2026-12-18 is kept offline only (`re/rc/`: `sqr.gen.mjs`, its runtime and the per-scene entry snapshots `re/rc/assets/rc*.bin.gz`), as the oracle the port is diffed against; `grep -rE 'gen.mjs|x86rt' web/` is empty.

**Whole demo, chained** (`node tools/seektest.mjs`, the player's own path in node): one run of the 15 scenes from frame 0 to 7891, where the last scene returns (the module has looped, see below), about 3 ms per frame on average (node, loaded machine). Against the goldens that are full-run captures (each scene started from the original's real state): 0x31f0a 245/245, 0x28f64 722/722, 0x243a9 1138/1138, 0x34674 301/301, 0x33b7e 329/329, 0x32a9a first call 242/242 and 0x390ab 1404/1404 frames equal (people: its frames up to the module's end; the harness golden goes on past it with the song position stuck on the last row, which is not the original's behaviour, so its later frames are not compared). **Differing**: the opening 0x29a81 295 of 632 frames (its snapshot holds a rand() seed 481 draws past the start-up one, while the four full-run entries 0x31f0a..0x34674 agree with the chained seed; not explained); 0x2f420 (cubes) 8 of 240 frames, 1-11 pixels each (frames 150-152 and 186-190): its second 13-tap blur reads rows 197-201 of the first blur's plane (back+0xfa00), which the first blur never writes, so they hold what was there before; the chained run has what the brain scene's glow plane (same address) holds at its end, and the recompile run of brain from its own entry leaves exactly the same bytes. The cubes entry snapshot does hold the original's bytes there (its saved page range 0x40c3000-0x40f2000 covers the plane; nothing is zero-filled), but that plane is a different picture altogether (199 of 202 rows differ from brain's final glow, no shift or flip relation), so the snapshots of brain and cubes do not look like one continuous run in that buffer; which one is right is not settled. 0x32a9a second call: 1 of 133 (its first frame, 11 pixels): brain's first glow step reads the glow plane left by the scene before, dune, a JUMP-capture scene whose chained state has no reference; pasting the original's plane (rc32b) at the scene start makes it exact. The five JUMP-capture scenes (0x366f2, 0x305f7, 0x1faa1, 0x2edbd, 0x338a5, frames 632-3016 and 6234-6353) have no full-run golden, so the chained run is not compared there. Seeks: 14 of 14 targets (scene starts, ends, mid-scene, backward and forward) give the same frame + DAC as the straight run. The end is modelled from the original's `main` (0x1c4ee..): the last scene, people (0x390ab), returns once the song position drops to <= 8, which happens when MIDAS loops the module to its restart position (order 0, XM header); `main` then removes the palette callback, stops the music and returns to text mode. The port's song clock loops the same way at 263.0 s (`engine.js songPos`), so people draws one more frame with the looped position (frame 7891, 263.03 s) and returns. The music in the browser stops at the module's end (libopenmpt, `repeatCount: 0`).

**Player in a browser** (`node tools/fftest.mjs`, headless snap Firefox over WebDriver BiDi): web/ ships no recompile; canvas 885x664 (4:3); play runs the clock and the worker renders in real time (2.3 ms/frame at 0:03); pause freezes clock and frame; seeks to 3, 15.5, 10, 0.5, 120, 250 and 140 s each show the frame the time maps to, and the canvas equals the same port frame rendered in node (0 differing bytes; a forward seek to 4:10 takes 12.7 s, the worker running every scene up to it); no console errors. Not checked: the music in the browser (never listened to in this test), Chrome.

**Per scene** (below): each scene started from the original's state at its entry, against its golden. The recompile table that follows is the oracle's own check against Unicorn.

**The recompile (offline oracle), measured** (session 15 of `re/NOTES.md`): every scene function that `main` calls (15 calls, 14 functions) is statically recompiled from the unpacked EXE (`re/x86js.py` -> `re/rc/sqr.gen.mjs`) and stepped from a snapshot of the program's memory at that scene's entry (`re/rc/assets/rc*.bin.gz`). Each scene's frames (320x200 or 320x480 palette indices) and the VGA DAC palette shown with each frame are compared with a "golden" run of the original EXE under Unicorn (`node tools/rc_scene_test.mjs ASSET GOLDDIR N`: all N frames, then 5 seeks over checkpoints). The goldens run with the x87 control word the demo really uses (0x127f, 53-bit precision; earlier sessions modelled 24 bits, an emulator artefact, see the notes) and the harness's time model: 2 ticks of the 60 Hz MIDAS timer per flip (30 fps), the music position from the XM timing table.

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

**Readable port, per scene** (each scene from the original's entry state, `tools/port_test.mjs`): `web/js/scenes/*.js` + the shared modules (`engine.js`, `gfx.js`, `raster.js`, `cubefield.js`, `path.js`, `vec.js`, `x87math.js`, ...), one module per scene, compared with the recompiled scenes (offline oracle) by `node tools/port_test.mjs SCENE G/entry G N` after `node tools/oracle_gold.mjs re/rc/assets/rcXXX.bin.gz G N`; engine routines one by one against the original's code with `node tools/unit_oracle.mjs` (127 cases). Measured 2026-12-16/18 (frames / pixel-differing / palette-differing / seeks differing):

| scene | port module | result |
|---|---|---|
| 0x29a81 | `plasma.js` | 632 / 0 / 0 / 0 of 5 |
| 0x2edbd | `wire.js` | 656 / 0 / 0 / 0 of 5 (with `POS=gold`, see below) |
| 0x28f64 | `greets.js` | 722 / 0 / 0 / 0 of 5 |
| 0x33b7e | `embers.js` | 329 / 0 / 0 / 0 of 3 (the black last frame added 2026-12-18) |
| 0x32a9a (0xb00) | `brain.js` | 242 / 0 / 0 / 0 of 2 |
| 0x2f420 | `cubes.js` | 240 / 0 / 0 / 0 of 2 |
| 0x338a5 | `dune.js` | 120 / 0 / 0 / 0 of 1 (with `POS=gold`) |
| 0x32a9a (0xc0c) | `brain.js` | 133 / 0 / 0 / 0 of 1 |
| 0x390ab | `people.js` | 1404 frames (to the module's end; past it the harness golden kept the last row) / 0 / 0 / 0 of 5 |
| 0x1faa1 | `molecules.js` | 157 / 0 / 0 / 0 of 2 (with `POS=gold`) |
| 0x305f7 | `planet.js` | 630 / 0 / 0 / 0 of 5 (with `POS=gold`) |
| 0x366f2 | `bulbs.js` | 941 / 0 / 0 / 0 of 5 (with `POS=gold`) |
| 0x243a9 | `canyon.js` | 1138 / 0 / 0 / 0 of 5 (the same with or without `POS=gold`) |
| 0x31f0a | `zebou.js` | 245 / 0 / 0 / 0 of 3 (the same with or without `POS=gold`) |
| 0x34674 | `tunnel.js` | 301 / 0 / 0 / 0 of 3 (the same with or without `POS=gold`) |

The assets of 0x2edbd, 0x338a5, 0x1faa1 and 0x305f7 are JUMP captures: the scene was started at tick 0 while the music player ran at its real place, and the song position it saw does not follow `web/assets/xm_times.json` exactly (it lags one row now and then). For these four the test feeds the port the original's own position at each flip (`POS=gold`, from `G/postrace.json`); without it dune shows 2 pixel-differing and 102 palette-differing frames and wire diverges once the position decides something; molecules (whose clock starts at position 0 without the trace, so it never reaches its end rows) gives 0 pixel-differing frames but 36 palette-differing ones (its fade to grey at row 0x32f never starts) and runs past the golden's 157 frames; planet without the trace gives 389 pixel-differing and 44 palette-differing frames (its pulse overlay ends on a pattern change, which then comes at another frame). A full-run check of those four scenes needs a new Unicorn capture (not done). 0x366f2 (`bulbs.js`) is a JUMP capture too: without the trace it gives 782 pixel-differing and 0 palette-differing frames (its clock and the room light follow the song position). 0x243a9 (`canyon.js`) gives 0 differing frames both with and without the trace. Its cave mesh (35440 vertices, 70918 faces) is made at start-up by the ported field + marching-cubes code (`web/js/canyon.js`, 0x216c8 + 0x2242d), which equals the original's mesh in every position, normal, texture coordinate and face (unit_oracle); the marching-cubes case table is EXE data (`MCUBE` in `data.js`). 0x31f0a (`zebou.js`) gives 0 differing frames with and without the trace too; its wireframe molecule (0x1e963) tests each bond's z on the bond's first atom and the next bond's first atom, so for the last bond it reads a word past the bond array (an atom index 0x1515 whose z word is negative in the original run): the port never draws the last bond, a value measured in the oracle's heap, not derived. 0x34674 (`tunnel.js`) gives 0 differing frames with and without the trace as well. With it, every one of the 15 scene calls has a readable port with 0 differing frames over its golden (people: the first 1500 of its frames); the player runs the port (see the chained results above). Note: those four goldens also carry the opening scene's flicker timer callback (0x29a3b, which draws rand() numbers, so it matters for molecules' random placements) because their snapshot was taken during its part 1; the port runs it there for the test only, as the original removes it when part 1 ends.

**Speed** (port, node, loaded machine): 0.4-6.1 ms per frame per scene in `tools/port_test.mjs` (zebou 0.4, people 1.2, tunnel 1.2, embers 1.9, plasma 2.4, greets 2.7, dune 2.8, molecules 3.1, bulbs 3.2, canyon 3.3, planet 3.5, brain 4.2 / 6.1, wire 4.4, cubes 6.0), within the 33 ms of a 30 fps frame; not measured in a browser beyond the fftest figure above.

Other verified parts: the PAK/LZW codec (`web/js/lzw.js`, 67 PAK entries + the two .LZW files equal the guest decode), the PEOPLE DCT frame decoder (`web/js/dct.js`, 117 frames). The earlier hand ports of the people scene (`people.js`, `blur.js`) were checked against goldens captured at 24-bit x87 precision (an emulator artefact, see notes); `people.js` has since been redone against the PC53 goldens (table above).

Tools: `re/harness.py` (Unicorn run with a virtual 60 Hz clock; `SNAP`/`LOAD` snapshots with the x87 CW, `SNAPDIR` = snapshot at every scene entry, `JUMP`/`TOFF`), `re/rc_gold.py` (golden capture, `MAL=1` malloc replay), `re/rcpack.sh` (asset from the pages the scene reads + validation), `tools/rc_run.mjs` (diff on full memory), `tools/seektest.mjs` (chained run + seeks), `tools/fftest.mjs` (headless Firefox player test); `tools/uitest.mjs` (headless Chrome, written for the recompile player, not run since session 15).

## Run
```
cd web && python3 -m http.server 8000
cd re && python3 unpack_clean.py /tmp/mem.bin && SQ_MEM=/tmp/mem.bin python3 pak_extract.py /tmp/pak     # unicorn, no -I
```

Next steps are in `re/NOTES.md` ("Next"). Write-ups: `WRITEUP-asm.md`, `WRITEUP-effects.md` (HTML in `web/writeups/` generated with `../tools/mkwriteups.sh pls_sqrf web`; the `origin` remote is a PLACEHOLDER). Player test: `node tools/fftest.mjs` (headless snap Firefox; results above).
