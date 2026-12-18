# SQUARE - notes on the original's code

`SQUARE.EXE` is Watcom C/C++ (1995 runtime) under the PMODE/W 1.22 extender, with the inner loops written in assembler. The engine is Statix' 1997 code: the binary still says "demo by alex `statix' evans (c) 1997". Addresses below are those of the unpacked flat image.

How these routines were studied: from the objdump listing, by a static recompile of each scene function to JavaScript (`re/x86js.py`, kept offline in `re/rc/`), and by the readable port in `web/js/`. The port's routines were each compared byte for byte with the original routine called on a real scene state (`tools/unit_oracle.mjs`, 127 cases).

## Four bytes per add: the glow plane (0x31c86)

Every glow and trail in the demo (brain, embers, planet, bulbs) goes through this loop: `glow = SAT[(glow >> 2 & 31) + frame]`, the old glow decayed to a quarter and the new frame added. It does four pixels per iteration with one 32-bit shift, mask and add:

```
31c8b: mov  ecx,0x3e80            ; 16000 dwords = 64000 pixels
31c94: mov  eax,[edi]             ; four glow bytes
31c96: shr  eax,2
31c99: and  eax,0x1f1f1f1f        ; each byte >> 2, & 31: the bits shifted in from the next byte are masked off
31c9e: add  eax,[esi]             ; + four frame bytes, in ONE add
31ca0: mov  bl,al / mov dl,ah     ; then four lookups in the saturation table 0x1062b8
31ca4: mov  al,[ebx+0x1062b8]
31caa: mov  ah,[edx+0x1062b8]
31cb0: rol  eax,16                ; swap halves to reach bytes 2 and 3 through al/ah
       ...                        ; (same two lookups)
31cc3: rol  eax,16
31cc6: mov  [edi],eax
```

The `and` with 0x1f1f1f1f makes a 32-bit shift behave as four 8-bit shifts. The add is not split, though: a byte whose sum passes 255 carries 1 into the next byte. The saturation table (`min(i, 127)`, then zeros) only sees the low 8 bits. So a bright pixel wraps to a small value and brightens its right-hand neighbour by one. The port keeps the carry (`gfx.js glowAdd`); without it, the glows differ wherever they saturate.

## A texel address with no multiply (grid mapper 0x2bb83 / 0x2bcfc)

The plasmas, skies, dune and grids are drawn by a mapper that cuts the screen into 8x8 blocks and interpolates texture coordinates between grid vertices (12 bytes per vertex, 41 or 33 per row). Textures are 256x256 and 64 KB aligned, so the texel address is `base + v*256 + u`. The loop keeps u in `bh` and v in `bl`, making `ebx` the address. The fractions ride in the high bits of other registers, and each step's carry ripples into the integer parts with `adc`:

```
2bbfe: adc  cl,0x0                       ; carry of the v fraction into the integer step
2bc10: adc  byte [0x106e4a],0x0          ; carry into a step byte kept in a global
2bc54: mov  bl,[esi+0x5]                 ; v
2bc5b: mov  bh,dh                        ; u from the fraction register's high byte
```

Per block, the steps come from the deltas of the four corner vertices. The port computes the same 8.8 / 16.16 values and wraps exactly where the registers wrap (`gfx.js gridMap`).

## Shade carry in the textured span (0x2ae2f)

The textured and Gouraud-shaded triangle spans (planet, bulbs, canyon) pack u, v and the shade into three registers so that one `add`/`adc` chain steps all of them. The u step's integer part and its carry leak into the shade-step byte (`ch`) of the next pixel. The texel is read before the steps and the shade after its step. The port (`raster.js texGouraud`) reproduces the packing, because the leaked carry changes some pixels' shade.

The two-pixels-per-store variant parks the low bit of the pixel count in bit 0 of the u-fraction register (`shr [esp],1` then `adc esi,0`) and tests it after the loop to draw the odd last pixel.

## Smoothing that forgets a carry (0x2c1bb)

The five-point smoothing of a plane (`(left + right + up + down + centre) >> 3`) adds four pixels per dword. The first add of each group has no `adc`, so `left + right` is taken modulo 256 before the rest is added. The port keeps the quirk (`gfx.js box5`).

## The 13-tap blur's running sum (0x2b6a6)

The diamond blur of the cubes scene (2+3+3+3+2 taps over five rows) keeps a 16-bit running sum. Per pixel it adds the five taps entering on the right and drops the five leaving on the left, then divides by 21 through a 64K-entry table (`DIV21[sum]`). The taps it adds and drops are not centred, and each row writes 318 pixels starting at column 0. It only writes rows 2..196 of its destination: the rows below keep whatever was there, here the glow left by the brain scene. The port reproduces all of this (`gfx.js blur13`).

## Code that writes code: the radial zoom blur (0x2a8e8 -> 0x58000)

The zoom blur used by the cubes, dune and people scenes runs through code that 0x2a8e8 writes at 0x58000 at run time and then calls. Each pixel takes a bilinear sample at `(x, y) + (x - cx, y - cy) * k`, through a table. The port computes the same samples directly (`gfx.js zoomBlur`).

## A tick scheduler (0x1c9c5 / 0x1ca49 / 0x1ca79 / 0x1cab2)

Eight slots of {function, last-tick stamp, argument}. The 60 Hz MIDAS callback runs the slots with argument 1. A scene's poll runs the slots with argument 0 once per tick elapsed since its last poll and returns that count, so every animation advances by elapsed time whatever the frame rate. Adding a callback reuses the slot of the same function, or a free one, or else evicts the one with the oldest stamp. The palette crossfade (0x260d5) is one of these callbacks and rewrites the 768 DAC values every tick.

## Lazy PAK decoding (0x1d76f / 0x1d97a)

`SQUARE.PAK` holds 67 compressed files. Opening one returns a struct with the *compressed* bytes; the decoder (a GIF-like LZW with explicit width changes, 0x1d92e init, bit reader 0x2c6e2) only runs inside the read function. Dumping the buffer after "load" gives noise, which is how it was found. The same codec carries PEOPLE.LZW and ZEBOU.LZW, whose frames are then an 8x8 integer DCT (0x38cf6, IDCT 0x38938; `web/js/lzw.js`, `dct.js`).

## Tables that are read past their end

- **Reciprocals.** The reciprocal table at 0x10dbd0 (`65536 / d` for d = -1024..1024, used by the triangle setup) is read past its end by edges taller than 1024 rows. The values found there are the start-up random dither bytes that follow it in memory. The port keeps the same layout so those edges get the same "reciprocals".
- **Stale heap and stack.** The greets scene's word blur reads the heap block headers around each word bitmap. The brain scene's camera starts from an uninitialised stack vector, which the second call turns into NaN and rescues with the sqrt wrapper's error return of 0. These bytes are data in `web/js/staledata.js`, taken from the original run.

## The x87

The C start-up loads control word 0x127f (`finit; fldcw` at 0x43695): 53-bit precision, round to nearest. x87 arithmetic is then IEEE double arithmetic, and only stores to 32-bit floats round. Float-to-int conversions of the C code go through `__CHP` (0x3b700), which saves the control word, sets truncation, `frndint`s and restores it. Several projections store a quotient with `fst` and keep using the unrounded value on the stack: x from the unrounded 200/z (or 230/z), y from the stored float. The port does the same, otherwise a vertex moves by one pixel now and then.
