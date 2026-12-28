#!/usr/bin/env python3
"""Packs what goes over the cable: payload.py arm64|amd64 OUT [zstd-level]
   OUT/ubuntu.tar.zst  the server's Ubuntu     OUT/debs/  Termux's packages     OUT/setup.sh, files/     OUT/apps/  the three official apps     OUT/SUMS"""
import sys, os, io, subprocess, tarfile, hashlib, shutil, glob, json
arch, out, level = sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else '19'
here = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); pack = os.environ.get('PX_PACK', os.path.abspath('build-out')); tarch = {'arm64': 'aarch64', 'amd64': 'x86_64'}[arch]; os.makedirs(out, exist_ok=True)
own = {'etc/resolv.conf': b'nameserver 1.1.1.1\nnameserver 8.8.8.8\n', 'etc/hosts': b'127.0.0.1 localhost\n::1 localhost\n', 'etc/hostname': b'pokraxx\n'}
box = subprocess.check_output(['docker', 'create', '--platform', f'linux/{arch}', f'pokraxx-server:{arch}', 'true'], text=True).strip()
try:
    src = subprocess.Popen(['docker', 'export', box], stdout=subprocess.PIPE); z = subprocess.Popen(['zstd', '-q', '-f', '--ultra', f'-{level}', '--long=27', '-T0', '-o', f'{out}/ubuntu.tar.zst'], stdin=subprocess.PIPE); n = size = 0; secrets = []
    with tarfile.open(fileobj=src.stdout, mode='r|') as a, tarfile.open(fileobj=z.stdin, mode='w|', format=tarfile.PAX_FORMAT) as b:
        for m in a:
            p = m.name.lstrip('./')
            if p in own or p == '.dockerenv' or p.startswith(('dev/', 'proc/', 'sys/', 'run/')): continue
            if m.isfile() and (os.path.basename(p) in ('.env', 'auth.json', 'secret', 'token', 'id_rsa', 'id_ed25519') or p.endswith(('.pem', '_key'))) and not p.startswith(('etc/ssl/', 'usr/')): secrets.append(p)
            n += 1; size += m.size; b.addfile(m, a.extractfile(m) if m.isfile() else None)
        for p, t in own.items(): i = tarfile.TarInfo(p); i.size = len(t); i.mode = 0o644; b.addfile(i, io.BytesIO(t))
    z.stdin.close(); assert src.wait() == 0 and z.wait() == 0
finally: subprocess.run(['docker', 'rm', box], stdout=subprocess.DEVNULL)
if secrets: sys.exit('something private is in the system: ' + ', '.join(secrets))
for d in ('debs', 'files', 'apps'): shutil.rmtree(f'{out}/{d}', ignore_errors=True)
shutil.copytree(f'{pack}/debs-{tarch}', f'{out}/debs'); shutil.copytree(f'{here}/files', f'{out}/files'); shutil.copy(f'{here}/setup.sh', out); os.makedirs(f'{out}/apps')
for name, f in (('com.termux', f"termux-{'arm64-v8a' if arch == 'arm64' else 'x86_64'}.apk"), ('com.termux.boot', 'termux-boot.apk'), ('com.termux.api', 'termux-api.apk')):
    if os.path.exists(f'{pack}/dl/{f}'): shutil.copy(f'{pack}/dl/{f}', f'{out}/apps/{name}.apk')
rows = []
for f in sorted(glob.glob(f'{out}/**/*', recursive=True)):
    if os.path.isfile(f) and os.path.basename(f) not in ('SUMS', 'info.json'): rows.append(f"{hashlib.file_digest(open(f, 'rb'), 'sha256').hexdigest()}  {os.path.relpath(f, out)}\n")
open(f'{out}/SUMS', 'w').writelines(rows); json.dump({'arch': arch, 'entries': n, 'unpacked': size, 'packed': os.path.getsize(f'{out}/ubuntu.tar.zst'), 'total': sum(os.path.getsize(x) for x in glob.glob(f'{out}/**/*', recursive=True) if os.path.isfile(x))}, open(f'{out}/info.json', 'w'))
print(open(f'{out}/info.json').read())
