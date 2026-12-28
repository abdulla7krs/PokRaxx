#!/usr/bin/env python3
"""Puts a newer dashboard into the ready-made system: fresh.py OLD.tar.zst DASHBOARD.tgz NEW.tar.zst [zstd-level]
   What the dashboard brings itself (dist, src, bin and its papers) is exchanged, everything else goes through untouched, in the same order."""
import sys, tarfile, subprocess, io
old, tgz, new = sys.argv[1:4]; level = sys.argv[4] if len(sys.argv) > 4 else '22'; D = 'usr/local/lib/node_modules/ezpm2gui/'; own = ('dist', 'src', 'bin', 'scripts'); papers = ('package.json', 'LICENSE', 'NOTICE', 'README.md')
with tarfile.open(tgz) as t: mine = {m.name.split('/', 1)[1]: (m, t.extractfile(m).read()) for m in t if m.isfile()}
r = subprocess.Popen(['zstd', '-dcq', old], stdout=subprocess.PIPE); w = subprocess.Popen(['zstd', '-q', '-f', '--ultra', f'-{level}', '--long=27', '-T2', '-o', new], stdin=subprocess.PIPE)
gone = kept = added = 0; like = {}
with tarfile.open(fileobj=r.stdout, mode='r|') as a, tarfile.open(fileobj=w.stdin, mode='w|', format=tarfile.PAX_FORMAT) as b:
    for m in a:
        p = m.name.lstrip('./'); q = p[len(D):] if p.startswith(D) else None
        if q is not None and q and (q.split('/')[0] in own or q in papers):
            like[q] = m; gone += 1; continue
        kept += 1; b.addfile(m, a.extractfile(m) if m.isfile() else None)
    dirs = sorted({'/'.join(q.split('/')[:i]) for q in mine for i in range(1, q.count('/') + 1)})
    lead = next(iter(like.values())).name; pre = lead[:lead.index(D)]; some = like['package.json']
    for d in dirs:
        i = tarfile.TarInfo(pre + D + d); i.type = tarfile.DIRTYPE; i.mode = 0o755; i.mtime = some.mtime; b.addfile(i); added += 1
    for q, (m, data) in sorted(mine.items()):
        i = tarfile.TarInfo(pre + D + q); i.size = len(data); i.mode = like[q].mode if q in like else (0o755 if data[:2] == b'#!' else 0o644); i.mtime = some.mtime; b.addfile(i, io.BytesIO(data)); added += 1
w.stdin.close(); assert r.wait() == 0 and w.wait() == 0; print('kept', kept, 'exchanged', gone, 'against', added)
