# SQUARE - effects (inventory, not yet ported)

![PAK textures](figures/pak_textures.png)

The scene list below comes from the file names the code loads (strings 0x101000-0x102500) and the order of the scene calls in `main`; the effects themselves are not analysed yet.

Canyon fly-through (`canyon.fpl/.fbp/.fad`), molecules (`caffeine`, `ecstasy`, `c6h12o5`, `dna` `.mol`), pinblob, cubes (`cubes.fpl`, `rayes`, `back2`), planet (`plnt.*`, `sunflare`), brain / x-ray vertebrae (`senseof`, `braino2`, `dunetex`), tunnel (`tunnel.gst/.fad`, `krol1..3`), bjork scene (`cr1..5`, `palflow`, `*bulbe/*spike.dat`), plasma, title/logo, people (`people.lzw`), the "secret zebou" picture (`zebou.lzw`).
Music: `SQUADEMO.XM`, 263 s, 56 orders. The code reads the music position as order*64+row, so every scene is a function of music position and a 60 Hz tick counter.

## The people scene (ported)
![people scene in the JS player](figures/people_scene_player.png)

Last scene (`0x390ab`, from 3:38): 117 grey DCT frames from `PEOPLE.LZW` (`web/js/lzw.js` + `dct.js`) are cross-faded with a sine-modulated brightness (`people.js`), the 160x120 window is doubled to 320x240, then a **radial zoom blur** (`blur.js`, guest `0x2a8e8` + the generated code at `0x58000`) smears each pixel along a bilinear sample taken toward a centre that two sums of three sines wander around, and the PULSE / SQUARE / 1997 / LOGOUT box from `logo.raw` (read from the original `SQUARE.PAK` in the browser) is stamped on top. Blend, upsample, blur and logo are bit-exact against the original run under Unicorn; the frame position and the palette fade-in are modelled. See `re/NOTES.md` (Session 5).

## Scenes run from the recompiled original code (session 6)

The opening **portrait** scene (0x29a81, 0:00-0:21, shown 320x480 on a 4:3 screen) and the **dune** scene (0x338a5, 3:28-3:32: the texture dunetex.raw scaled by a double, a ramp, noise 0x1e27a and the radial blur 0x2a8e8, palette crossfade by the ISR) were first run as the original code translated to JS; they are now hand-written modules (`web/js/scenes/plasma.js`, `web/js/scenes/dune.js`) like every other scene, and the translation (`re/rc/`) is kept offline only, as the oracle the port is diffed against. In the portrait scene the per-pixel loop 0x29ea8 is `dst[i] = lut[(((a[i]<<2)+b[i])<<8)+c[i]]` with a random row offset, then the line drawer 0x2c25b and the blend 0x31c33 draw the title.
