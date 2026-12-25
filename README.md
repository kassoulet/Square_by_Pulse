# SQUARE (Pulse (pLsE), 1998) - reverse engineering + JavaScript port

"square" by Pulse, final version of the SERVO98 compo entry (code Statix = Alex Evans, Dune; gfx Haplo, Zeb; music Mario, Shad). DOS, PMODE/W 1.22 + Watcom C + MIDAS 0.7.b1, mode 13h / unchained VGA, FPU heavy.
Originals (`SQUARE.EXE`, `SQUARE.PAK`, `*.LZW`, `SQUADEMO.XM`, NFO) are untouched next to the port and git-ignored.

## Status
The web player runs a readable JavaScript port of the whole demo (`web/js/demo.js` + `web/js/scenes/*.js`, one module per scene, and the shared modules `engine.js`, `gfx.js`, `raster.js`, ...), rendered in real time in a worker (`web/js/worker.js`) from the original `SQUARE.PAK` / `PEOPLE.LZW` / `ZEBOU.LZW`: no frame is stored. `demo.js` is the script of the original's `main`: the 15 scene calls one after another on one engine, each running until its song position ends; frame k is shown at k/30 s (two 60 Hz ticks per flip, the time model below). Seek = restore the engine snapshot taken at the start of the scene the time falls in, then replay to the frame (a scene not reached yet is run up to, unless the scout worker, started by the first Play or seek, has already run that far and handed over its scene-start snapshots). The static recompile of the original's code that was the player until 2026-12-18 is kept offline only (`re/rc/`: `sqr.gen.mjs`, its runtime and the per-scene entry snapshots `re/rc/assets/rc*.bin.gz`), as the oracle the port is diffed against; `grep -rE 'gen.mjs|x86rt' web/` is empty.

**Whole demo, chained, against the original's own uninterrupted run** (session 33): one Unicorn run of the original EXE from boot to the end with the harness clock (2 ticks per flip, `cd re && SQ_MEM=mem.bin SNAPDIR=DIR/snap NF=7950 PYTHONPATH=. python3 rc_gold.py DIR/gold 0x29a81 339c1`, no snapshot loading, no JUMP), every frame and DAC write captured. `node tools/seektest.mjs` (the player's own path in node, `FULL=DIR/gold`) compares every frame of the port's chained run with it: **frames 0-7890 (every frame up to the module's end), pixels and DAC (from frame 2): 0 differing**, in every scene, including the five whose per-scene goldens are JUMP captures (bulbs, planet, molecules, wire, dune: exact without the `POS=gold` position traces). The last frame, 7891, is drawn after the song position loops; the harness keeps the last row instead, so that frame is not compared (`DIR` = `~/tmp/claude/pls_sqrf-agent/full`, not in git: regenerate with the command above, about 45 minutes). Seeks: 15 of 15 targets give the same frame + DAC as the straight run. Two things the full run settled: (1) the opening's per-scene snapshot (rc29) was taken at the original's first flip, after the 481 rand() draws of the opening's first frame, then the scene was re-entered by JUMP: its seed is that artefact, and the port's start-up state (no extra draws) is the original's (the full run's seed at the bulbs entry is start-up + 143179, the port's count); (2) the rc assets were all captured through the harness's JUMP stub, which calls the scene with the stack 4 bytes lower than `main` does (esp 0x14b0e8 instead of 0x14b0ec), so stale stack bytes differ: brain's uninitialised camera up vector (`staledata.js BRAIN_UP`) is now taken from the full run, which turns brain's first call (and, through its glow buffer, the cubes scene) exact against the original; against the rc32a per-scene golden it now differs on 240 of 242 frames, which is that golden's artefact. The end is modelled from `main`: the last scene (people, 0x390ab) returns once the song position drops to <= 8, which happens when MIDAS loops the module to its restart position (order 0, XM header); the port's song clock loops the same way at 263.0 s (`engine.js songPos`), so people draws one more frame with the looped position (frame 7891) and returns. The music in the browser stops at the module's end (libopenmpt, `repeatCount: 0`).

**Player in a browser** (`node tools/fftest.mjs`, headless snap Firefox over WebDriver BiDi, 2026-12-18 final run): the five pages load with no broken image or local link; web/ ships no recompile; canvas 817x612 (4:3); play runs the clock and the worker renders in real time (3.3 ms/frame at 0:03); pause freezes clock and frame; seeks to 3, 15.5, 10, 0.5, 120, 250 and 140 s each show the frame the time maps to, and the canvas equals the same port frame rendered in node (0 differing bytes; forward seeks to 2:00 and 4:10 take 15.7 s and 20.8 s, the worker running every scene up to them); no console errors. Not checked: the music in the browser (never listened to), Chrome, per-scene speed in a browser.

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

**Speed** (port, node, loaded machine): 0.4-6.1 ms per frame per scene in `tools/port_test.mjs` (zebou 0.4, people 1.2, tunnel 1.2, embers 1.9, plasma 2.4, greets 2.7, dune 2.8, molecules 3.1, bulbs 3.2, canyon 3.3, planet 3.5, brain 4.2 / 6.1, wire 4.4, cubes 6.0), within the 33 ms of a 30 fps frame; the browser figures are next.

**Speed in Firefox** (`node tools/ffperf.mjs`, headless, muted, 2026-12-25, one run each, 3 s of play in the middle of every scene, load average 1.5-4.2 on a shared machine): plain address 29.5-29.9 pictures a second in all 15 scenes; `?fps=60` 59.4-59.8 in 12 scenes, 58.5 in bulbs, 56.7 in canyon and 48.8 in zebou (zebou costs the least to draw; the dip was not explained); the average cost in the worker stayed under 5.5 ms a picture in both. Jumps (`tools/fftest.mjs`, same run order before and after the scout worker was added): to 2:00 18.5 s -> 1.4 s and to 4:10 21.0 s -> 5.4 s at 30; 35.9 s -> 2.6 s and 40.6 s -> 10.2 s at 60. The scout runs the demo ahead once, on a second core, for the first half minute or so; a far jump made in the first seconds still has to wait for it.

Other verified parts: the PAK/LZW codec (`web/js/lzw.js`, 67 PAK entries + the two .LZW files equal the guest decode), the PEOPLE DCT frame decoder (`web/js/dct.js`, 117 frames). The earlier hand ports of the people scene (`people.js`, `blur.js`) were checked against goldens captured at 24-bit x87 precision (an emulator artefact, see notes); `people.js` has since been redone against the PC53 goldens (table above).

Tools: `re/harness.py` (Unicorn run with a virtual 60 Hz clock; `SNAP`/`LOAD` snapshots with the x87 CW, `SNAPDIR` = snapshot at every scene entry, `JUMP`/`TOFF`), `re/rc_gold.py` (golden capture, `MAL=1` malloc replay), `re/rcpack.sh` (asset from the pages the scene reads + validation), `tools/rc_run.mjs` (diff on full memory), `tools/seektest.mjs` (chained run + seeks), `tools/fftest.mjs` (headless Firefox player test, `FPS=60` for the smooth mode), `tools/ratecheck.mjs` (port against recompile at 30 or 60 pictures a second, whole demo), `tools/ffperf.mjs` (pictures per second and jump times per scene in Firefox); `tools/uitest.mjs` (headless Chrome, written for the recompile player, not run since session 15).

## Run
```
cd web && python3 -m http.server 8000
cd re && python3 unpack_clean.py ~/tmp/claude/mem.bin && SQ_MEM=~/tmp/claude/mem.bin python3 pak_extract.py ~/tmp/claude/pak     # unicorn, no -I
```

## Site and tests
`web/`: `index.html` (player + scene gallery, thumbnails `web/assets/g*.webp` rendered by the port with `node tools/thumbs.mjs DIR K...` then resized to 480x360 webp), `about.html` (the original: credits from the NFO without e-mail addresses, files, scenes), `porting.html` (how it was ported, numbers, what is not checked), `writeups/` (from `WRITEUP-asm.md` and `WRITEUP-effects.md` with `../tools/mkwriteups.sh pls_sqrf web`), `site.css` (from the 303 port). Tests: `node tools/seektest.mjs` (chained run vs the boot-to-end reference + per-scene goldens + 15 seeks; exit 0), `bash tools/reg.sh` (every scene from its entry state, 14 runs, + `tools/unit_oracle.mjs`, 127 cases), `node tools/fftest.mjs` (browser). The goldens and the full-run reference live in `~/tmp/claude/pls_sqrf-agent` (not in git): `tools/oracle_gold.mjs` remakes the per-scene ones from `re/rc/assets`, `re/rc_gold.py` from boot (command above) the full run.

## Motion and frame rate (audit of the original's code, 2026-12-25)
**What limits the original.** Nothing but the PC's speed. The three flips (0x1d0cf, 0x1d1b5, 0x1d231) copy the picture and set the start address without waiting for the retrace; port 0x3da is only touched by the mode-set code and MIDAS; the tick counter 0x10ce4c is read in two places (0x1c6ef, 0x1cab7: "ticks since the last poll"), never waited on. A scene that is quick to draw is drawn as often as the CPU allows. The clock itself has steps of 1/60 s (`MIDASsetTimerCallbacks(60000 mHz)`), so nothing that follows it can move more than 60 times a second.
**What the player shows.** 30 pictures a second: two ticks per flip, a value **chosen** in the emulator harness (`TPF=2`), not measured on a PC and not found in the code.

Nearly everything advances by elapsed ticks (`dt`, returned by the poll 0x1cab2) or by the song position, and has the same speed at any frame rate. What goes per **drawn picture**:

| from (s) | scene | per drawn picture | now (30/s) | a PC at 60/s | at 70/s |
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

The halving times are computed from the factors in the code; the flight figures come from iterating the original's formula over the scene's 2275 ticks, and running the port's scene gives the same (1138 pictures to 25.81 at 30/s; 1752 pictures, 29.2 s, to the path's end at 60/s); no PC was measured. **The canyon flight is the only object motion that depends on the frame rate.** The code gives a bound for it: up to about 35 pictures a second the music ends the scene, as its rows 0x780-0x91f (molecules, overlays) suppose; from 36 on the path ends first and the tunnel starts early. The film of the last scene wants at least 29. So 30 lies in the narrow range (29-35) where every scene runs as its script says; that supports the present speed and no speed was changed.

**Smooth mode, an option** (2026-12-25): `?fps=60` draws one picture per timer tick, twice as many as the plain address, which is unchanged; any other value gives the default. 60 is the finest rate that makes sense: the original's clock has 60 steps a second, faster drawing only repeats positions. The pictures are those the original's code draws when every flip takes one tick, with **one deliberate difference**: in the canyon the per-picture part of the flight is halved (position/2000 instead of position/1000 per picture), which keeps the flight of the 30-picture run (largest difference 0.11 of 29 path units at the same moment). That is this port's choice; left as in the original, the scene would end 8.8 s early. The glows, trails and random noise do run per picture as in the original, so their trails last half as long as at 30 pictures.
Checked with `node tools/ratecheck.mjs 60`: the port's whole chained run against the offline recompile run at one tick per flip (chained too: every scene call gets the engine state the recompile's previous call left; the flight constant halved in its memory in the same way), pixels and palette: 15782 pictures, 0 differing, in all 15 scene calls. The same tool at 30: 0 differing on frames 0-3983 (`S1=6`); frames 3984-7891 had 0 differing in a run made before a gap in the tool's own set-up (parts of the multiply table) was corrected, a gap that showed only as 45 differing pictures in wire and greets. There is no emulator run of the original EXE at this rate. Late pictures are computed (the feedback planes need them) but not shown, so the picture stays with the music.

## Not exact / not checked
- Frame 7891, the last one: drawn after the song position loops (modelled from `main`); the harness keeps the last row, so it has no reference.
- The key-press abort path of `main` (a key jumps to the last scene with the music at position 0x30) is not ported.
- The clock is the harness's (two 60 Hz ticks per flip); a real PC flips at its own speed. Music: the original module through libopenmpt, never listened to in the browser tests. No Chrome run.
