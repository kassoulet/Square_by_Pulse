"""asset_pc53.py IN.bin.gz OUT.bin.gz: copy a rc*.bin.gz asset (re/mk_rcinit.py layout) with header field pc=53 (x87 at 53-bit precision, CW 0x127f) and nothing else changed.  Run with -I."""
import sys,gzip,json,struct
d=gzip.decompress(open(sys.argv[1],'rb').read()); n=struct.unpack('<I',d[:4])[0]; h=json.loads(d[4:4+n]); h['pc']=53; hb=json.dumps(h).encode()
open(sys.argv[2],'wb').write(gzip.compress(struct.pack('<I',len(hb))+hb+d[4+n:],9)); print(sys.argv[2],len(hb))
