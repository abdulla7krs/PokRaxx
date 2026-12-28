# makes the setup: the program electron-builder has laid out, the server's files, the film and the words become one file
#   build.py UNPACKED OUT.exe        UNPACKED: release/win-unpacked
import sys,os,io,struct,subprocess,tarfile,hashlib,json,tempfile
here=os.path.dirname(os.path.abspath(__file__)); app,out=sys.argv[1],sys.argv[2]; lib=os.environ.get('PX_LIBS',here+'/lib'); film=here+'/made'; ver=json.load(open(here+'/../package.json'))['version']; T=tempfile.mkdtemp(); CC='x86_64-w64-mingw32-'
run=lambda *a: subprocess.run(a,check=True)
def stub(kind,name,desc):
    v=','.join((ver.split('.')+['0','0','0'])[:4]); rc=f'{T}/{kind}.rc'
    open(rc,'w').write(f'''1 ICON "{T}/icon.ico"\n1 24 "{here}/src/setup.manifest"\n1 VERSIONINFO FILEVERSION {v} PRODUCTVERSION {v} FILEOS 0x40004 FILETYPE 1 {{ BLOCK "StringFileInfo" {{ BLOCK "040904b0" {{ VALUE "CompanyName","Abdullah Al-Kharusi" VALUE "FileDescription","{desc}" VALUE "FileVersion","{ver}" VALUE "InternalName","{kind}" VALUE "LegalCopyright","\\xa9 2027 Abdullah Al-Kharusi, AGPL-3.0-or-later" VALUE "OriginalFilename","{name}" VALUE "ProductName","PokRaxx" VALUE "ProductVersion","{ver}" }} }} BLOCK "VarFileInfo" {{ VALUE "Translation",0x409,1200 }} }}\n''')
    run(CC+'windres','-c','1252',rc,'-O','coff','-o',f'{T}/{kind}.res'); run(CC+'gcc','-municode','-mwindows','-static','-s','-Wl,--dynamicbase,--nxcompat,--high-entropy-va','-o',f'{T}/{kind}.exe',f'{T}/setup.o',f'{lib}/zstddec.o',f'{T}/{kind}.res',f'{lib}/dav1d-1.5.1/build/src/libdav1d.a','-lole32','-lshell32','-lgdi32','-luser32','-ladvapi32','-lbcrypt','-lwinmm','-luuid'); return open(f'{T}/{kind}.exe','rb').read()
run('python3','-I','-c',f"from PIL import Image; Image.open('{here}/../build/icon.png').convert('RGBA').save('{T}/icon.ico',sizes=[(x,x) for x in (16,20,24,32,40,48,64,128,256)])")
run(CC+'gcc','-std=gnu17','-O3','-ffast-math','-w','-municode',f'-I{lib}/dav1d-1.5.1/include',f'-I{lib}/dav1d-1.5.1/build/include',f'-I{lib}/zstd-1.5.7/lib','-c',here+'/src/setup.c','-o',f'{T}/setup.o')
# what both files carry
words=open(film+'/words.bin','rb').read(); z=lambda b,*a: subprocess.run(['zstd','-q','-c',*a],input=b,stdout=subprocess.PIPE,check=True).stdout
parts=[('words',z(words,'-19'),len(words))]+[(n,open(f'{film}/{n}.ivf','rb').read(),0) for n in ('enter','hello','plug','work','done','off')]; at=4+24*len(parts); head=struct.pack('<I',len(parts)); body=b''
for n,b,raw in parts: head+=struct.pack('<12sIII',n.encode(),at+len(body),len(b),raw); body+=b
things=head+body
def seal(exe,payload=b'',raw=0,files=0,sha=b'\0'*32,plen=0):
    i=exe.index(b'PokRaxx setup list 0001\0'); a=len(exe); info=struct.pack('<24sQQQQQII32s24s',b'PokRaxx setup list 0001',a,len(things),a+len(things) if plen else 0,plen,raw,files,0,sha,ver.encode()); return exe[:i]+info+exe[i+len(info):]+things
un=seal(stub('uninstall','Uninstall PokRaxx.exe','Uninstall PokRaxx'))
# the files, the program first, then what goes to the phone
all=[]
for d,_,fs in os.walk(app):
    for f in fs: p=os.path.join(d,f); all.append((os.path.relpath(p,app).replace(os.sep,'/'),p))
all.sort(key=lambda x:(x[0].startswith('resources/payload/'),x[0])); names=[n for n,_ in all]+['Uninstall PokRaxx.exe']; lst=('\n'.join(names)+'\n').encode(); assert all and 'PokRaxx.exe' in names
tar=f'{T}/all.tar'; raw=0; cut=0
with tarfile.open(tar,'w',format=tarfile.USTAR_FORMAT) as t:
    def put(n,data=None,path=None):
        global raw; i=tarfile.TarInfo(n); i.size=len(data) if data is not None else os.path.getsize(path); i.mode=0o644; i.mtime=1798416000; raw+=i.size; t.addfile(i,io.BytesIO(data) if data is not None else open(path,'rb'))
    put('files.lst',lst); put('Uninstall PokRaxx.exe',un)
    for n,p in all:
        if not cut and n.startswith('resources/payload/'): cut=t.offset
        put(n,path=p)
# two pieces, one after the other in the file: the program is packed as small as it gets, the server's files are packed already
two=[subprocess.Popen(c,shell=True) for c in (f"head -c {cut} '{tar}' | zstd -q -19 --long=27 -o '{T}/a.zst'",f"tail -c +{cut+1} '{tar}' | zstd -q -3 -o '{T}/b.zst'")]; assert not any(x.wait() for x in two); run('sh','-c',f"cat '{T}/a.zst' '{T}/b.zst' > '{T}/all.zst'"); h=hashlib.sha256(); size=os.path.getsize(f'{T}/all.zst')
with open(f'{T}/all.zst','rb') as f:
    while b:=f.read(1<<20): h.update(b)
exe=seal(stub('setup',os.path.basename(out),'PokRaxx Setup'),raw=raw,files=len(names)+1,sha=h.digest(),plen=size)
with open(out,'wb') as o, open(f'{T}/all.zst','rb') as f:
    o.write(exe)
    while b:=f.read(1<<20): o.write(b)
run('rm','-rf',T); print(f'{os.path.basename(out)}: {os.path.getsize(out)/1e6:.1f} MB, {len(names)+1} files, {raw/1e6:.0f} MB unpacked, film and words {len(things)/1e6:.1f} MB, uninstaller {len(un)/1e6:.1f} MB')
