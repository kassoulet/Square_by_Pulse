# SQUARE - how each scene is drawn

square (Pulse, 1998) is fifteen scene calls on one engine. This write-up describes what each scene computes, as the readable port does it (`web/js/scenes/*.js` and the shared modules in `web/js/`). The addresses are those of the original's functions in the unpacked image. Every module was checked against the original: per routine by the unit oracle (127 cases), per scene against captured frames, and the whole chained run against an uninterrupted emulator run of the original (frames 0-7890, 0 differing pixels and palettes). How that was done is in [the porting page](web/porting.html) and `re/NOTES.md`.

![the canyon scene, frame 4500](web/assets/g4500.webp)

## The engine (`engine.js`)

**Time.** A 60 Hz MIDAS timer callback (0x1c0a3) ticks a counter and runs the type-1 callbacks of an 8-slot registry (0x1c9c5 add, 0x1ca49 remove). A scene's poll (0x1ca79(0) / 0x1cab2) runs the type-0 callbacks once per tick elapsed since the last poll and returns that count (dt), so animations advance by elapsed time, not by frame. The song position is `order * 64 + row` of the XM module, and every scene loops until it passes the scene's end row. In the port each flip is followed by one tick (60 frames per second), so frame k is shown at k/60 s. The emulator runs it was checked against have two ticks per flip, and the port can be run that way offline.

**Palette.** Every scene works on two palettes: palA (the scene's) and palB (the one it fades from). The callback 0x260d5 moves a crossfade weight toward its target by a step each tick, then rewrites all 768 DAC values as `palA*(1-w) + palB*w`, optionally inverted (63-v). "Fade from white", "from black", "from grey", "from the inverse" (0x26220..0x26408) only fill palB and set the step. Most of the demo's flashes (every 16 or 32 rows) are a fade from the inverse or from white over a few ticks.

**Colour tables.** Most effects never compute a colour. A 256x256 table (a `.fad` in buffer 7, a `.gst` in buffer 6, or the multiply table `lut[c*256+x] = min(255, c*x/128)` in buffer 8) maps a pair of bytes to a byte:
- `tableBlend` 0x2c4c0 lays a picture over the frame;
- `fadMix` 0x2c558 lights a picture by a glow;
- `gstMix` 0x2bfee adds two glows;
- `rowShade` 0x2c154 shades each row by an offset plus a 2-bit random dither.

**Buffers.** There are nine 64 KB buffers on 64 KB boundaries (textures; the 9th holds the multiply table) and a 320-wide back buffer of up to 480 rows with 8 guard rows above it. Several effects read past the edge of their plane into the neighbouring one, and the port keeps that layout (`E.mem`, `E.frameMem`) so they read the same bytes.

**Shared effects** (`gfx.js`, `raster.js`, `grid.js`):
- **Grid texture mapper** (0x2bb83/0x2bcfc): the screen is cut into 8x8 blocks, and texture coordinates are interpolated between the 41x26 (or 33x33) grid vertices. Warping the vertices with noise gives the plasmas, the dune and the skies.
- **Radial zoom blur** (0x2a8e8 plus code it generates at 0x58000): each pixel takes a bilinear sample further from a centre.
- **Glow plane** (0x31c86): `glow = SAT[(glow>>2 & 31) + frame]`, four bytes per 32-bit add, carries included.
- **Blurs**: summed-area (box) blurs 0x26673/0x26493, the 13-tap diamond blur 0x2b6a6, and the five-tap smoothing 0x2c1bb.
- **Wandering stripes** 0x2c861: 32 vertical bands that drift toward random targets.
- **Sparkles** 0x2c02e.
- **Rasterizers**: 16.16 fixed-point triangles (flat 0x2b595, Gouraud 0x2b2ab, textured and shaded 0x2ae2f) and antialiased lines 0x2b9cd with clipping 0x2c9ce.
- **Pseudo-random curves** `noise` 0x1e27a: three sines whose frequencies, phases and amplitudes come from a noise table. Every "wandering" camera, light and centre in the demo is one of these.

**Start-up** (`engine.js startupTables`, `canyon.js`, `planet.js`). Before the first scene, `main` does three things:
- it computes the planet's sphere and the canyon's cave (a 64x64x32 density field turned into a mesh by marching cubes, 35440 vertices and 70918 faces);
- it draws 176337 random numbers while doing so;
- it fills a 2-bit dither table and a 7-bit noise table from rand().

## The scenes, in order

### Opening, 0x29a81 (0:00, `plasma.js`)
**Part 1** is shown at 320x480: the compo2.raw portrait. A sun flare (sunflare.raw, halved and cut to a disc) pops up at a random place every 8 rows, grows and fades. The flares feed a 320x240 glow plane that a 4-tap blur smears every frame. That plane, doubled to 480 rows with a random dither, lights the portrait through the multiply table. A flicker callback (0x29a3b, decaying with random kicks) crossfades the result with the plain portrait.

**Part 2** (row 0x3c) brings the portrait into focus with a shrinking box blur over its summed-area table. At row 0x70 a plasma replaces it: plasma.raw through a sliding remap, mapped through a noise-warped grid. Under both, the lower 128 rows show the sqre.raw "SQUARE" logo through a widening row blur and a smearing 7-tap glow, coloured by title.gst. The scene ends on a white frame.

### Bulbs, 0x366f2 (0:21, `bulbs.js`, `object3d.js`)
- **Objects**: six pairs of flat-file objects (3bulbe/3spike, then 1bulbe/1spike) stand on a ring. They are environment-mapped from palflow.raw with coordinates taken from their normals.
- **Room**: an ellipsoid room (a ray grid into palflow's third buffer) lit by three wandering lights.
- **Camera**: a Catmull-Rom path (bjork.fpl); the objects rise and sink with it.
- **Edges and glow**: the bulbs get antialiased wireframe edges, and every visible face drops a glow sprite into a plane that is blended on.
- **Overlays**: a planet wireframe hangs over everything, and in patterns 3-7 the pictures cr1..cr5 are stamped in with a jitter.

### Planet, 0x305f7 (0:52, `planet.js` scene + module, `orb.js`)
- **Camera**: a B-spline path (planet.fpl) around a sphere of 31 rings x 32 segments.
- **Sphere**: textured with a moving plasma (plasma.raw through a grid warped by four random sine pairs) and shaded by latitude through plnt.fad. Its night half is filled flat.
- **Projection detail**: x uses the unrounded quotient 230/z and y the stored float, exactly as the asm's `fst` leaves them.
- **Sky**: plnt.raw through a grid of rays that turns with the clock, shaded per row by the stripes.
- **Glows**: a soft radial glow sits on the planet. When the sun peeks past the rim, a flare burns into a glow plane that is blurred and fed back.
- **Lettering**: later, pulse.raw comes into focus and a line drawing (pulse.orb: lines, grids and dashed arcs that grow in) is drawn over it.

### Molecules, 0x1faa1 (1:13, `molecules.js`, `molecule.js`)
Fifteen ball-and-stick models fall slowly through space, each turning on its own. They are c6h12o5, caffeine and ecstasy (from .mol files) and a generated wheel whose spokes wobble with noise. One that falls out at the bottom comes back at the top.

A camera circles them. Each model is drawn twice: first black and thick as an outline, then the bonds and balls in two dark greens. The stonedf.raw picture is laid over everything except its key colour.

### Blue wireframe, 0x2edbd (1:18, `wire.js`, `cubefield.js`)
This is the cube field of the cubes scene (same engine, same path), without the sparkle and zoom stages. From row 0x3bf a box blur of a grey picture breathes over it. From row 0x44f the inverted rayes picture flickers in through the multiply table.

### DNA and the secret zebou, 0x31f0a (1:40, `zebou.js`)
fond2.raw carries a DNA model (dna.mol) as antialiased wireframe, drawn twice: in place, and mirrored and stretched. The camera wanders on noise curves. On every new song row, one frame of the ZEBOU.LZW animation (68 frames) is stamped in colour 0x55 with a 0-4 pixel random jitter. The rows are shaded by the stripes, and the palette flashes inverted every 32 rows.

The wire drawer (0x1e963) tests each bond's depth on the next bond's first atom. For the last bond it reads a word past the array, which in the original run says "behind": that bond is never drawn.

### Greets, 0x28f64 (1:48, `greets.js`, `font.js`)
A noise-warped copy of baby.raw feeds back on itself next to its mirror image: the previous frame is squeezed to 256 columns, warped again and passed through a byte curve. Meanwhile the 15 greeting words fly toward the viewer, each blurred more the further it is from the focus distance. The word bitmaps are heap blocks, and their blur reads the block headers around them (data in `staledata.js`).

From row 0x640, nynaeve.raw comes into focus on a 320x240 screen; at row 0x6a0 it fades to dark blue.

### Canyon, 0x243a9 (2:12, `canyon.js` scene + module, `rle.js`)
A flight through the start-up cave along a Catmull-Rom path (canyon.fpl).
- **Faces**: canyon.fbp is a stream of face toggles read every 0.25 path units, so the cave opens and closes as the flight goes on.
- **Drawing**: faces are depth-sorted into 2048 buckets, textured with ice.raw and shaded by the angle to a wandering sun (with a flare sprite when the sun is visible). Edges are antialiased.
- **Music**: the palette brightness pulses with beat.dat.
- **Late overlays**: molecules are drawn inverted over the cave, and run-length coded pictures (0xfd..0xff = transparent runs) are laid on top.

### Tunnel, 0x34674 (2:50, `tunnel.js`)
A tube of 32 rings x 16 segments, with radii and twists from noise curves, scrolls toward the camera. It is drawn twice per frame from two cameras on noise paths, each segment as two flat-shaded triangles with antialiased edges. The result is mixed with fond.raw through tunnel.gst, with run-length coded pictures jittered on top. From row 0x9ae the krol1..3 pictures zoom in on the beats.

### Embers, 0x33b7e (3:00, `embers.js`)
Up to 625 points of a 25x25 grid are pushed through three noise fields into 3D and drawn as soft 4x4 dots. They feed a slowly decaying glow plane that a 7-tap blur turns into trails, laid over stoned.raw through silent.fad. From row 0xa60 a zooming texture grid joins in. The scene ends on one black frame.

### Brain, 0x32a9a, twice (3:11 and 3:31, `brain.js`)
The braino2.dat mesh is Gouraud-shaded by a light on a noise path, seen by a circling camera, and depth-sorted into 128 buckets. On every beat its edges flash as antialiased lines scaled out from the centre. The frame decays into a glow plane laid over senseof.raw through brain.fad.

The camera's up vector is a local variable the code never initialises: its first value is whatever the stack held. That decides how the brain is turned on the first call (data in `staledata.js`, from the real run). On the second call it is garbage, and the sqrt wrapper's error return turns it into (1,0,0).

### Cubes, 0x2f420 (3:19, `cubes.js`, `cubefield.js`, `path.js`)
A 17x17 field of cubes bob on their own sines over a grid, seen from a spline camera path (cubes.fpl).
- **Planes**: the faces are filled flat, shaded by depth into a second plane and outlined.
- **Depth blur**: the picture is blurred twice (13-tap diamond) into two more planes, and the three are mixed by depth: near is sharp, far is blurred.
- **Finish**: the result is shaded per row by the stripes, turned into sparkles and zoom-blurred around a noise-driven centre.
- **Palette**: it flips to its inverse every 16th row.

### Dune, 0x338a5 (3:27, `dune.js`)
dunetex.raw is mapped through a 41x26 grid that three layers of sine noise keep wobbling, then smeared by the radial zoom blur. Every 16 rows the palette flips to its negative and fades back.

### People, 0x390ab (3:36 to the end, `people.js`, `lzw.js`, `dct.js`)
PEOPLE.LZW holds 117 grey 192x144 frames of a crowd: LZW, then an 8x8 integer DCT codec. They are cross-faded with a sine-modulated brightness. The middle 160x120 is doubled to 320x240 and zoom-blurred, and the PULSE / SQUARE / 1997 box (logo.raw) is stamped on top. Playback speed jumps up every 32 rows and decays.

The scene, and the demo, ends when the song position drops back to <= 8, i.e. when the module loops to its start. `main` then stops the music and returns to text mode.
