#!/usr/bin/env python3
"""Which official Termux packages have to go along, so that a phone needs no internet for the installation.
   termux_debs.py ARCH APK PACKAGES-INDEX OUTDIR name...
   Everything the wanted packages need, plus the newer version of what the app already brings: mixing old and new libraries breaks openssh."""
import sys, os, re, zipfile, io, hashlib, subprocess, functools
arch, apk, index, out, want = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5:]
REPO = 'https://packages-cf.termux.dev/apt/termux-main/'
def stanzas(text):
    for block in re.split(r'\n\s*\n', text):
        d = {}; key = None
        for line in block.split('\n'):
            if line[:1] in ' \t' and key: d[key] += '\n' + line
            elif ':' in line: key, v = line.split(':', 1); d[key] = v.strip()
        if d.get('Package'): yield d
def ver(v):  # dpkg's own order
    e, _, r = v.partition(':') if ':' in v else ('0', '', v); u, _, d = r.rpartition('-') if '-' in r else (r, '', '')
    return int(e), u, d
def order(a, b):
    rank = lambda c: -1 if c == '~' else 0 if c == '' else ord(c) if c.isalpha() else ord(c) + 256
    while a or b:
        x, y = re.match(r'\D*', a).group(), re.match(r'\D*', b).group(); a, b = a[len(x):], b[len(y):]
        for i in range(max(len(x), len(y)) + 1):
            p, q = rank(x[i:i + 1]), rank(y[i:i + 1])
            if p != q: return -1 if p < q else 1
        x, y = re.match(r'\d*', a).group(), re.match(r'\d*', b).group(); a, b = a[len(x):], b[len(y):]
        if int(x or 0) != int(y or 0): return -1 if int(x or 0) < int(y or 0) else 1
    return 0
def newer(a, b):
    (e, u, d), (f, v, g) = ver(a), ver(b); return (e, order(u, v), order(d, g)) > (f, 0, 0) if e == f else e > f
z = zipfile.ZipFile(apk); so = z.read([n for n in z.namelist() if n.endswith('libtermux-bootstrap.so')][0])
boot = zipfile.ZipFile(io.BytesIO(so[so.index(b'PK\x03\x04'):])); have = {d['Package']: d['Version'] for d in stanzas(boot.read('var/lib/dpkg/status').decode())}
repo = {}
for d in stanzas(open(index, encoding='utf8').read()):
    if d['Package'] not in repo or newer(d['Version'], repo[d['Package']]['Version']): repo[d['Package']] = d
provides = {}
for d in repo.values():
    for p in re.split(r',\s*', d.get('Provides', '')):
        if p: provides.setdefault(p.split(' ')[0], d['Package'])
take, queue = {}, list(want) + [p for p, v in have.items() if p in repo and newer(repo[p]['Version'], v)]
while queue:
    n = queue.pop()
    if n in take: continue
    d = repo.get(n) or repo.get(provides.get(n, ''))
    if not d:
        if n in have: continue
        sys.exit(f'not in the repository: {n}')
    n = d['Package']
    if n in take: continue
    if n in have and not newer(d['Version'], have[n]): continue
    take[n] = d
    for dep in re.split(r',\s*', ', '.join(filter(None, (d.get('Depends'), d.get('Pre-Depends'))))):
        if dep: queue.append(re.split(r'[\s(|:]', dep.strip())[0])
os.makedirs(out, exist_ok=True); total = 0
for n, d in sorted(take.items()):
    f = os.path.join(out, os.path.basename(d['Filename']).replace(':', '_')); total += int(d['Size'])
    if not (os.path.exists(f) and hashlib.sha256(open(f, 'rb').read()).hexdigest() == d['SHA256']):
        subprocess.run(['curl', '-fsSL', '--retry', '4', '-o', f, REPO + d['Filename']], check=True)
        if hashlib.sha256(open(f, 'rb').read()).hexdigest() != d['SHA256']: sys.exit('damaged: ' + f)
keep = {os.path.basename(d['Filename']).replace(':', '_') for d in take.values()} | {'Packages'}
# a small package source of its own, so that apt itself works out the right order
with open(os.path.join(out, 'Packages'), 'w', encoding='utf8') as f:
    for n, d in sorted(take.items()): f.write(''.join(f'{k}: {v}\n' for k, v in {**d, 'Filename': './' + os.path.basename(d['Filename']).replace(':', '_')}.items()) + '\n')
for f in os.listdir(out):
    if f not in keep: os.remove(os.path.join(out, f))
print(f'{arch}: the app brings {len(have)} packages, {len(take)} go along, {total / 1e6:.0f} MB'); print(' '.join(sorted(take)))
