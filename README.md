# SQUARE (Pulse (pLsE), 1998) - reverse engineering + JavaScript port

<!-- screenshots -->
<p align="center">
<a href="https://kassoulet.github.io/Square_by_Pulse/"><img src="figures/screenshots/1.webp" width="24%" alt="Screenshot 1"></a>
<a href="https://kassoulet.github.io/Square_by_Pulse/"><img src="figures/screenshots/2.webp" width="24%" alt="Screenshot 2"></a>
<a href="https://kassoulet.github.io/Square_by_Pulse/"><img src="figures/screenshots/3.webp" width="24%" alt="Screenshot 3"></a>
<a href="https://kassoulet.github.io/Square_by_Pulse/"><img src="figures/screenshots/4.webp" width="24%" alt="Screenshot 4"></a>
</p>

Pictures of the web port. [Play it in the browser](https://kassoulet.github.io/Square_by_Pulse/).
<!-- /screenshots -->

"square" by Pulse, final version of the SERVO98 compo entry (code Statix = Alex Evans, Dune; gfx Haplo, Zeb; music Mario, Shad). DOS, PMODE/W 1.22 + Watcom C + MIDAS 0.7.b1, mode 13h / unchained VGA, FPU heavy.
Originals (`SQUARE.EXE`, `SQUARE.PAK`, `*.LZW`, `SQUADEMO.XM`, NFO) are untouched next to the port and git-ignored.

## Status
The web player runs a readable JavaScript port of the whole demo (`web/js/demo.js` + `web/js/scenes/*.js`, one module per scene, and the shared modules `engine.js`, `gfx.js`, `raster.js`, ...), rendered in real time in a worker (`web/js/worker.js`) from the original `SQUARE.PAK` / `PEOPLE.LZW` / `ZEBOU.LZW`: no frame is stored. `demo.js` is the script of the original's `main`: the 15 scene calls one after another on one engine, each running until its song position ends; frame k is shown at k/60 s (one 60 Hz tick per flip: 60 pictures a second, the player's only rate since 2026-12-26; see "Motion and frame rate"). Frame numbers in the check sections that compare with the emulator are those of its 30-picture run (two ticks per flip), which the node tools repeat with `FPS=30`. Seek = restore the engine snapshot taken at the start of the scene the time falls in, then replay to the frame, drawing only what the wanted picture needs (a scene not reached yet is run up to, unless the scout worker, started as soon as the player is ready, has already run that far and handed over its scene-start snapshots). While playing, the worker is up to 24 pictures ahead (0.4 s; 1.6 MB, 3.7 MB in the 480-row opening) and the page shows each at its refresh. The static recompile of the original's code that was the player until 2026-12-18 is kept offline only (`re/rc/`: `sqr.gen.mjs`, its runtime and the per-scene entry snapshots `re/rc/assets/rc*.bin.gz`), as the oracle the port is diffed against; `grep -rE 'gen.mjs|x86rt' web/` is empty.

**Whole demo, chained, against the original's own uninterrupted run** (session 33): one Unicorn run of the original EXE from boot to the end with the harness clock (2 ticks per flip, `cd re && SQ_MEM=mem.bin SNAPDIR=DIR/snap NF=7950 PYTHONPATH=. python3 rc_gold.py DIR/gold 0x29a81 339c1`, no snapshot loading, no JUMP), every frame and DAC write captured. `FPS=30 node tools/seektest.mjs` (the player's own path in node at the emulator's rate, `FULL=DIR/gold`) compares every frame of the port's chained run with it: **frames 0-7890 (every frame up to the module's end), pixels and DAC (from frame 2): 0 differing**, in every scene, including the five whose per-scene goldens are JUMP captures (bulbs, planet, molecules, wire, dune: exact without the `POS=gold` position traces). The last frame, 7891, is drawn after the song position loops; the harness keeps the last row instead, so that frame is not compared (`DIR` = `~/tmp/claude/pls_sqrf-agent/full`, not in git: regenerate with the command above, about 45 minutes). Seeks: 15 of 15 targets give the same frame + DAC as the straight run. Two things the full run settled: (1) the opening's per-scene snapshot (rc29) was taken at the original's first flip, after the 481 rand() draws of the opening's first frame, then the scene was re-entered by JUMP: its seed is that artefact, and the port's start-up state (no extra draws) is the original's (the full run's seed at the bulbs entry is start-up + 143179, the port's count); (2) the rc assets were all captured through the harness's JUMP stub, which calls the scene with the stack 4 bytes lower than `main` does (esp 0x14b0e8 instead of 0x14b0ec), so stale stack bytes differ: brain's uninitialised camera up vector (`staledata.js BRAIN_UP`) is now taken from the full run, which turns brain's first call (and, through its glow buffer, the cubes scene) exact against the original; against the rc32a per-scene golden it now differs on 240 of 242 frames, which is that golden's artefact. The end is modelled from `main`: the last scene (people, 0x390ab) returns once the song position drops to <= 8, which happens when MIDAS loops the module to its restart position (order 0, XM header); the port's song clock loops the same way at 263.0 s (`engine.js songPos`), so people draws one more frame with the looped position (frame 7891) and returns. The music in the browser stops at the module's end (libopenmpt, `repeatCount: 0`).

**Player in a browser** (`node tools/fftest.mjs`, headless snap Firefox over WebDriver BiDi, 2026-12-18 final run): the five pages load with no broken image or local link; web/ ships no recompile; canvas 817x612 (4:3); play runs the clock and the worker renders in real time (3.3 ms/frame at 0:03); pause freezes clock and frame; seeks to 3, 15.5, 10, 0.5, 120, 250 and 140 s each show the frame the time maps to, and the canvas equals the same port frame rendered in node (0 differing bytes; forward seeks to 2:00 and 4:10 took 15.7 s and 20.8 s in that run; they are much shorter now, see the table of first jumps); no console errors. Not checked: the music in the browser (never listened to), Chrome, per-scene speed in a browser.

**Per scene** (below): each scene started from the original's state at its entry, against its golden. Since session 33 brain's first call (rc32a) is not compared there: its capture entered the scene with the stack 4 bytes lower, see above. The recompile table that follows is the oracle's own check against Unicorn.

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
| 0x32a9a (0xb00) | `brain.js` | 242 / 240 / 0 / 0 of 2 since session 33: the up vector is now the full run's (exact there); rc32a, a JUMP capture with the stack 4 bytes lower, read other stale bytes |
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

**Speed** (port, node, loaded machine): 0.4-6.1 ms per frame per scene in `tools/port_test.mjs` (zebou 0.4, people 1.2, tunnel 1.2, embers 1.9, plasma 2.4, greets 2.7, dune 2.8, molecules 3.1, bulbs 3.2, canyon 3.3, planet 3.5, brain 4.2 / 6.1, wire 4.4, cubes 6.0), within the 16.7 ms of a picture at 60 a second; the browser figures are next.

**Speed in Firefox** (`node tools/ffperf.mjs`, headless, muted, 2026-12-26, one run of 3 s of play in the middle of every scene, load average 4.3-4.6 from other jobs on a 12-thread machine): 59.0-59.9 pictures a second in 11 of the 15 scenes (zebou 59.7), canyon 58.8, wire 58.4, bulbs 57.8, cubes 57.7; the average cost in the worker stayed at 6 ms a picture or less. A busier machine shows fewer: at load 12 an earlier version of the same day gave 49 in wire, 51 in canyon and 25 in cubes. The day before, zebou showed 48.8 and canyon 56.7 (load 2.3-4.2). Canyon unpacked its list of visible faces again at each of its 104 changes (11 ms each, about three dropped pictures a second); it is now unpacked once. Zebou's dip was most likely the page's clock reading, not the drawing (NOTES session 36).
Since 2026-12-27 the worker makes pictures ahead of their time. Per refresh, 3 s in every scene, muted headless Firefox, one run each, load 2.1-3.0: before, 5 due pictures of about 2700 were not shown (planet 3, wire 1, canyon 1); now none was repeated in their place (2 skipped in cubes, 1 in the opening, all while catching up after the jump). The opening shows 47 new pictures a second and the second brain call 57 because the demo repeats pictures there. On a busy machine the old player lost far more (load 8-9: wire 16 new pictures a second, canyon 41); the new one was seen at load 15-18 only with an earlier state of this change (wire 39, bulbs 49, planet 54, canyon 60).
Jumps (`tools/fftest.mjs`, same order of jumps as the day before): to 2:00 2.6 s -> 0.6 s, to 4:10 10.2 s -> 0.6 s, to 2:20 2.4 s -> 0.9 s. There the scout worker has had time to run ahead. The very first jump on a freshly loaded page has to compute the state of everything before it. Since 2026-12-27 the scout starts with the page, and the opening and cubes no longer draw what nobody sees (NOTES session 37). `FIRST=60,120,200,250 node tools/ffperf.mjs`, one run each, jump asked as soon as the page is ready:

| first jump of a fresh page to | 1:00 | 2:00 | 3:20 | 4:10 | load average |
|---|---|---|---|---|---|
| before | 9.58 s | 13.65 s | 15.31 s | 22.28 s | 16-18 |
| before | 5.95 s | 8.12 s | 11.04 s | 18.10 s | 8-9 |
| now | 2.21 s | 3.87 s | 5.30 s | 6.05 s | 10 |
| now | 1.47 s | 2.64 s | 3.27 s | 3.76 s | 4.5 |
| 2026-12-28, before | 1.19 s | 2.14 s | 2.69 s | 3.12 s | 1.4-1.6 |
| 2026-12-28, now | 0.40 s | 0.66 s | 1.20 s | 1.30 s | 1.9-2.0 |

The last step (2026-12-28): on the way to a later scene the glow planes of the opening and of planet are not computed, except in the last frames of the scene, and the rows below the opening's picture are carried on as the few hundred different values they hold; the file decoder is five times faster. In node the undrawn run to the last scene went from 3.5 s to 1.7 s. `node tools/skiptest.mjs`: the engine's state at all 15 scene starts is the same byte for byte with and without this. A jump to a later moment of the same scene still computes these planes, because they never quite forget.

The loads differ, so the rows are not a clean comparison; the day before, at load 4.5-4.8, it was 4.8 s to 2:00 and 9.9 s to 4:10. All four runs were made on a busy machine. In node the whole undrawn run went from 8.8 s to 3.1 s. On a stretch where the worker cannot keep up, the newest picture it has is shown.

Other verified parts: the PAK/LZW codec (`web/js/lzw.js`, 67 PAK entries + the two .LZW files equal the guest decode), the PEOPLE DCT frame decoder (`web/js/dct.js`, 117 frames). The earlier hand ports of the people scene (`people.js`, `blur.js`) were checked against goldens captured at 24-bit x87 precision (an emulator artefact, see notes); `people.js` has since been redone against the PC53 goldens (table above).

Tools: `re/harness.py` (Unicorn run with a virtual 60 Hz clock; `SNAP`/`LOAD` snapshots with the x87 CW, `SNAPDIR` = snapshot at every scene entry, `JUMP`/`TOFF`), `re/rc_gold.py` (golden capture, `MAL=1` malloc replay), `re/rcpack.sh` (asset from the pages the scene reads + validation), `tools/rc_run.mjs` (diff on full memory), `tools/seektest.mjs` (chained run, seeks, undrawn run; env `FPS=30` = the emulator's rate, with the comparison against its frames), `tools/warmtest.mjs` (jumps into the scenes with feedback, from every starting point), `tools/fftest.mjs` (headless Firefox player test), `tools/ratecheck.mjs` (port against recompile, whole demo, 60 pictures a second or env `FPS=30`), `tools/ffperf.mjs` (pictures per second and jump times per scene in Firefox); `tools/uitest.mjs` (headless Chrome, written for the recompile player, not run since session 15).

## Run
```
cd web && python3 -m http.server 8000
cd re && python3 unpack_clean.py ~/tmp/claude/mem.bin && SQ_MEM=~/tmp/claude/mem.bin python3 pak_extract.py ~/tmp/claude/pak     # unicorn, no -I
```

## Site and tests
`web/`: `index.html` (player + scene gallery, thumbnails `web/assets/g*.webp` rendered by the port with `node tools/thumbs.mjs DIR K...` then resized to 480x360 webp; the numbers in the file names count 30 pictures a second, as the player did when they were made), `about.html` (the original: credits from the NFO without e-mail addresses, files, scenes), `porting.html` (how it was ported, numbers, what is not checked), `writeups/` (from `WRITEUP-asm.md` and `WRITEUP-effects.md` with `../tools/mkwriteups.sh pls_sqrf web`), `site.css` (from the 303 port). Tests: `FPS=30 node tools/seektest.mjs` (chained run vs the boot-to-end reference + per-scene goldens + 15 seeks; exit 0), `node tools/seektest.mjs` and `node tools/warmtest.mjs` (jumps at the player's rate), `bash tools/reg.sh` (every scene from its entry state, 14 runs, + `tools/unit_oracle.mjs`, 127 cases), `node tools/fftest.mjs` (browser). The goldens and the full-run reference live in `~/tmp/claude/pls_sqrf-agent` (not in git): `tools/oracle_gold.mjs` remakes the per-scene ones from `re/rc/assets`, `re/rc_gold.py` from boot (command above) the full run.

## Motion and frame rate (audit of the original's code, 2026-12-25)
**What limits the original.** Nothing but the PC's speed. The three flips (0x1d0cf, 0x1d1b5, 0x1d231) copy the picture and set the start address without waiting for the retrace; port 0x3da is only touched by the mode-set code and MIDAS; the tick counter 0x10ce4c is read in two places (0x1c6ef, 0x1cab7: "ticks since the last poll"), never waited on. A scene that is quick to draw is drawn as often as the CPU allows. The clock itself has steps of 1/60 s (`MIDASsetTimerCallbacks(60000 mHz)`), so nothing that follows it can move more than 60 times a second.
**What the player shows.** 60 pictures a second, one per step of the original's clock, and no other rate (the user's decision, 2026-12-26; an address with `?fps=` is no longer read). 60 is the finest rate that makes sense: faster drawing only repeats positions. The emulator's reference runs have two ticks per flip, 30 pictures a second, a value **chosen** in the harness (`TPF=2`), not measured on a PC and not found in the code; the port still runs that way in the node tools (`FPS=30`).

Nearly everything advances by elapsed ticks (`dt`, returned by the poll 0x1cab2) or by the song position, and has the same speed at any frame rate. What goes per **drawn picture**:

| from (s) | scene | per drawn picture | reference run (30/s) | original at 60/s | at 70/s |
|---|---|---|---|---|---|
| 0 | plasma | the flares' glow keeps 125/128 and spreads one pixel; then the logo's glow keeps 7/8; the dither is redrawn | glow halves in 0.97 s; logo 0.17 s | 0.49 s; 0.09 s | 0.42 s; 0.07 s |
| 21.07 | bulbs | nothing | | | |
| 52.43 | planet | the sun's glow keeps 5/8; line noise redrawn | halves in 0.05 s | 0.025 s | 0.02 s |
| 73.43 | molecules | nothing | | | |
| 78.67 | wire | from row 0x44f: a brighter flicker with 7 chances in 256; jitter and line noise redrawn | 0.8 flickers/s | 1.6/s | 1.9/s |
| 100.57 | zebou | line noise redrawn; the animation moves once per song row (at most once per picture) | same speed | same | same |
| 108.73 | greets | the feedback picture (previous frame, squeezed and warped, at half strength); 3 black frames at the end | half per 0.033 s; 0.1 s black | 0.017 s; 0.05 s | 0.014 s; 0.04 s |
| 132.80 | **canyon** | **the flight: path position += position/1000 per picture (0x25736-0x2573f)**, on top of 0.00611 per tick | position 25.8 of 29 at the scene's end, by the music | path finished after 29.2 s, the scene ends 8.8 s early | after 26.8 s, 11.1 s early |
| 170.73 | tunnel | a random palette flicker redrawn | same speed | same | same |
| 180.77 | embers | the trail keeps 7/8 | halves in 0.17 s | 0.09 s | 0.07 s |
| 191.73, 211.80 | brain | the glow keeps 1/4; random palette flicker while inverted; 2 black frames at the end | trail of 1-2 pictures | same count, half the time | same |
| 199.80 | cubes | sparkle and line noise redrawn; 2 black frames at the end | same speed | same | same |
| 207.8 | dune | 2 black frames at the end | | | |
| 216.23 | people | at most one film picture decoded per drawn picture; the film runs at up to 28.8 pictures/s, so a PC below about 29/s slows it | full speed | full speed | full speed |

The halving times are computed from the factors in the code; the flight figures come from iterating the original's formula over the scene's 2275 ticks, and running the port's scene gives the same (1138 pictures to 25.81 at 30/s; 1752 pictures, 29.2 s, to the path's end at 60/s); no PC was measured. **The canyon flight is the only object motion that depends on the frame rate.** The code gives a bound for it: up to about 35 pictures a second the music ends the scene, as its rows 0x780-0x91f (molecules, overlays) suppose; from 36 on the path ends first and the tunnel starts early. The film of the last scene wants at least 29. Between 29 and 35 every scene runs as its script says; this is why the player keeps the flight speed of the 30-picture run.

**The one change, a choice of this port: the canyon flight.** The player's pictures are those the original's code draws when every flip takes one tick, except that in the canyon the per-picture part of the flight is halved (position/2000 instead of position/1000 per picture). That keeps the flight of the 30-picture run (largest difference 0.11 of 29 path units at the same moment). What the original does at 60 pictures a second: it flies faster, reaches the end of the path after 29.2 s and goes to the tunnel 8.8 s early, ahead of the music. The glows, trails and random noise do run per picture as in the original, so their trails last half as long as at 30.

Checked with `node tools/ratecheck.mjs`: the port's whole chained run against the offline recompile run at one tick per flip (chained too: every scene call gets the engine state the recompile's previous call left; the flight constant halved in its memory in the same way), pixels and palette: 15782 pictures, 0 differing, in all 15 scene calls (2026-12-26). The same tool at two ticks per flip (`FPS=30`): 7892 pictures, 0 differing. There is no emulator run of the original EXE at 60. Late pictures are computed as far as later ones need them but skipped, so the picture stays with the music; if the machine cannot keep up at all, the newest picture there is gets shown, late.

## Music and picture

libopenmpt goes to the next row when it is sent to a time, so after a jump the music was ahead of the picture by up to a row, and nothing corrected it. Now the picture's time comes from the audio clock without its steps (`web/js/playclock.js`), and the module starts at the picture's time to the sample (`setPosAt`, added to `web/vendor/chiptune3.worklet.js`).

| music minus picture, ms (Firefox, 48 kHz, 2026-12-27) | before | now |
|---|---|---|
| played from the start | -163.9 | +3.1 |
| after 9 jumps | -2.7 to +79.0 | +1.4 to +2.9 |
| after a pause | +32.1 | +3.0 |
| after 20 s of playing | +13.8 | +2.7 |

Measured with `node tools/musictest.mjs` (headless, muted): the samples the player really puts out are recorded in the page, found again in an uninterrupted rendering of the module, and compared with the picture's time at every refresh; one run each. It fails on the old player (`WEB=DIR` serves another copy). The pictures at the 9 jump times are the same as before (`--pictures`). Not checked: the delay of the sound card and the screen, 44.1 kHz, Chrome, the sound by ear.

**Two faults corrected on 2026-12-27.**

* **The music stopped 24 s before the demo's end.** The song's last four orders name pattern 54, but `SQUADEMO.XM` only holds patterns 0 to 52, because FastTracker 2 does not save empty ones. The demo's MIDAS makes 64 empty rows for a missing pattern (loader, 0x4055b and 0x40708), and the notes still sounding go on under the last scene until 263 s. libopenmpt leaves such orders out, so the player was silent from 238.95 s on. The page now adds the empty patterns to its copy of the file (`web/js/xmfill.js`); the file itself is unchanged.
* **The picture fell behind the music, up to 49 ms from 190 s on.** The row table has exact tempos, libopenmpt rounds a tick down to whole samples. The picture's time is now converted row by row (`web/js/songtime.js`), and the AudioContext is made with 48 kHz, because the rounding depends on the rate.

`node tools/rowtest.mjs` plays the module with the page's libopenmpt: 3547 of 3547 rows of the table in the same order, 0.59 ms apart at most, sound to 263.05 s; without the two corrections 256 rows are missing and the rest is up to 49.1 ms off. The table itself was right, so the pictures and the reference run are unchanged. `tools/musictest.mjs` on this version: 0.7 to 4.9 ms after 10 jumps, one of them at 250.4 s. Whether the original's own mixer rounds its ticks was not looked at.

The time is the one the page asks its worker a picture for; since the change of session 37 (later the same day) the worker has it ready ahead and it is shown at that refresh. `tools/musictest.mjs` on that version: start +2.1 ms, 9 jumps +1.5 to +4.4, after a pause +1.8, after 20 s +3.3, all checks passed. For the run on the old player, `window.playTime` was added to the copy. New pictures per second in Firefox at 60 refreshes per second: 55.8 before, 55.0 now.

## Not exact / not checked
- Frame 7891, the last one: drawn after the song position loops (modelled from `main`); the harness keeps the last row, so it has no reference.
- The key-press abort path of `main` (a key jumps to the last scene with the music at position 0x30) is not ported.
- The picture rate is fixed at 60 a second (one tick per flip); a real PC flips at its own speed, and there the canyon flight, held here at its 30-picture speed, would go with it. Music: the original module through libopenmpt, never listened to in the browser tests. No Chrome run.
