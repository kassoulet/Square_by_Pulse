"""entry_state.py PKL OUT : the demo's engine state at a scene entry, read from a harness snapshot (re/harness.py SNAPDIR) of the original run.
Writes OUT.json (engine globals: clock, song position, palettes, fade, callbacks, rand seed, DAC) and OUT.bin (the 64 KB buffer arena and the two
frame buffers, for scenes that read what an earlier scene left there).  Used by tools/port_test.mjs as the oracle's starting point; the web player
does not use it.  Run with ~/venv (pickle of numpy arrays)."""
import pickle, sys, struct, json
st, pages = pickle.load(open(sys.argv[1], 'rb')); out = sys.argv[2]
P = {}
for p, d in pages.items(): P[p] = bytes(d)
def rd(a, n):
    b = bytearray()
    while n:
        pg = a & ~0xfff; k = min(n, pg + 0x1000 - a); d = P.get(pg)
        b += d[a - pg:a - pg + k] if d else bytes(k); a += k; n -= k
    return bytes(b)
u32 = lambda a: struct.unpack('<I', rd(a, 4))[0]; i32 = lambda a: struct.unpack('<i', rd(a, 4))[0]; f32 = lambda a: struct.unpack('<f', rd(a, 4))[0]
CB = {0x260d5: 'palfade', 0x29a3b: 'plasmaFlicker', 0x2c9b1: 'stripes'}
cbs = [[CB.get(u32(0x111bfc + 4 * i), '%x' % u32(0x111bfc + 4 * i)) if u32(0x111bfc + 4 * i) else None, u32(0x111c1c + 4 * i), u32(0x111c3c + 4 * i)] for i in range(8)]
pal = [int(v) >> 2 for row in st['pal'] for v in row]   # harness PAL = 8-bit expansion of the 6-bit DAC
J = dict(tick=u32(0x10ce4c), lastTick=u32(0x10ce50), pos=i32(0x10ce28), seed=u32(0x1087a0), invert=i32(0x121698),
         fade=dict(cur=f32(0x121690), target=f32(0x121694), step=f32(0x10600c), force=i32(0x12169c)),
         palA=list(rd(0x10ce88, 768)), palB=list(rd(0x121390, 768)), dac=pal, cbs=cbs, cbCounter=u32(0x10ce34), meshRuns=i32(0x1084dc), beatFlash=i32(0x131d40), blurX=i32(0x108514), blurY=i32(0x108518), flicker=f32(0x121810),
         stripes=dict(init=i32(0x108358), pos=[i32(0x12a044+4*i) for i in range(32)], target=[i32(0x12a0c4+4*i) for i in range(32)], val=[i32(0x12a144+4*i) for i in range(32)], speed=[i32(0x12a1c4+4*i) for i in range(32)]))
arena = u32(0x10ce54); back = u32(0x10d188) - 0xa00; back2 = u32(0x10d18c) - 0xa00
J['addr'] = dict(arena=arena, back=back, back2=back2)
json.dump(J, open(out + '.json', 'w'))
open(out + '.bin', 'wb').write(rd(arena, 9 * 0x10000) + rd(back, 0x4c400) + rd(back2, 0x10e00))
print(out, 'tick', J['tick'], 'pos', J['pos'], 'cbs', cbs)
