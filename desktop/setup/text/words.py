# draws every word of the setup with the app's own typefaces, as shades of grey (how much ink), in three sizes: words.py OUT.bin
import sys,json,struct,io,base64
from playwright.sync_api import sync_playwright
from PIL import Image
here=__file__.rsplit('/',1)[0]; W=json.load(open(here+'/words.json',encoding='utf8')); fonts='file://'+here+'/../../ui/fonts/'
KIND={'h':('600 40px/1.32 A','width:max-content;max-width:404px'),'p':('400 17.5px/1.78 P','width:max-content;max-width:392px'),'b':('600 17px/1.5 P','width:max-content'),'q':('500 16px/1.5 P','width:max-content'),'o':('500 16.5px/1.5 P','width:max-content'),'n':('400 15px/1.7 P','width:max-content;max-width:392px'),'s':('500 17.5px/1.6 P','width:max-content')}
def kind(k):
    if k in ('other','by'): return 'q' if k=='other' else 'n'
    a,b=k.split('_'); return a if a in 'bqos' else ('h' if b=='h' else 'o' if b=='o' else 'n' if b=='n' else 's' if a=='y' else 'p')
css=''.join(f"@font-face{{font-family:A;font-weight:100 900;src:url('{fonts}alexandria-{s}-wght-normal.woff2');unicode-range:{r}}}" for s,r in (('arabic','U+600-6FF,U+FB50-FDFF,U+FE70-FEFC'),('latin','U+20-7E,U+A0-FF,U+2013-2026')))
css+=''.join(f"@font-face{{font-family:P;font-weight:{w};src:url('{fonts}ibm-plex-sans-arabic-{s}-{w}-normal.woff2');unicode-range:{r}}}" for w in (400,500,600) for s,r in (('arabic','U+600-6FF,U+FB50-FDFF,U+FE70-FEFC'),('latin','U+20-7E,U+A0-FF,U+2013-2026')))
items=[]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--allow-file-access-from-files','--font-render-hinting=none','--disable-lcd-text'])
    for sc in (1,1.5,2):
        g=b.new_context(viewport={'width':900,'height':700},device_scale_factor=sc).new_page(); open('/tmp/words.html','w',encoding='utf8').write('<!doctype html><meta charset=utf-8><style>'+css+'body{margin:0;background:transparent;-webkit-font-smoothing:antialiased}div{position:absolute;left:8px;top:8px;color:#fff;padding:2px 6px 4px;text-wrap:pretty}</style><body>'); g.goto('file:///tmp/words.html')
        jobs=[(l,k,t,*KIND[kind(k)],'rtl' if (l=='ar')!=(k=='other') else 'ltr') for l in W for k,t in W[l].items()]+[('xx','brand','PokRaxx','700 19px/1.5 A','width:max-content','ltr')]+[('xx',f'd{c}' if c!='%' else 'dp',c,'600 76px/1.2 A','width:max-content;font-variant-numeric:tabular-nums;letter-spacing:-.02em;padding:0 1px','ltr') for c in '0123456789%']
        for l,k,t,font,st,d in jobs:
            g.evaluate("([t,f,s,d])=>{document.body.innerHTML='';const e=document.createElement('div');e.dir=d;e.style.cssText=s+';font:'+f;e.textContent=t;document.body.append(e)}",[t,font,st,d]); g.evaluate('document.fonts.ready.then(()=>1)')
            im=Image.open(io.BytesIO(g.locator('div').screenshot(omit_background=True))).convert('RGBA').getchannel('A'); items.append((l,k,sc,im.width,im.height,im.tobytes()))
    b.close()
blob=b''; head=b''
for l,k,sc,w,h,d in items: head+=struct.pack('<2s10sHHHxxI',l.encode(),k.encode(),int(sc*100),w,h,len(blob)); blob+=d
open(sys.argv[1],'wb').write(struct.pack('<I',len(items))+head+blob); print(len(items),'words',len(blob)>>10,'KB')
