# pictures of the window at chosen moments: shots.py OUT.png W H lang name:ms|js ...   (js runs in the page before the picture)
import sys, json
from playwright.sync_api import sync_playwright
from PIL import Image
out,W,H,lang=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),sys.argv[4]
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--no-proxy-server']+(['--disable-gpu','--disable-3d-apis'] if __import__('os').environ.get('FLAT') else ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']))
    c=b.new_context(viewport={'width':W,'height':H},device_scale_factor=float(__import__('os').environ.get('DPR','1')),reduced_motion='reduce' if __import__('os').environ.get('FLAT') else 'no-preference'); g=c.new_page(); err=[]; g.on('pageerror',lambda e:err.append(str(e)[:300])); g.on('console',lambda m:err.append(m.text[:300]) if m.type=='error' else None)
    g.clock.install(time=0); g.add_init_script("const T=window.setTimeout;window.requestAnimationFrame=f=>setTimeout(()=>f(performance.now()),50);window.cancelAnimationFrame=i=>clearTimeout(i)"); g.goto(f'http://127.0.0.1:5179/?lang={lang}&hold=1',wait_until='load'); g.wait_for_timeout(600)
    pics=[]
    def run(ms):
        # the clock is stepped, a picture is only drawn now and then: a software renderer is slow
        while ms>0: d=min(ms,200); g.clock.run_for(d); ms-=d
    for a in sys.argv[5:]:
        ms,_,js=a.partition('|')
        if js: g.evaluate(js)
        run(int(ms)); g.wait_for_timeout(420 if __import__('os').environ.get('FLAT') else 120); f=f'/tmp/shot_{len(pics)}.png'; g.screenshot(path=f); pics.append(f)
    b.close()
    if err: print('ERRORS',json.dumps(err[:6],ensure_ascii=False))
n=len(pics); cols=2 if n>1 else 1; ims=[Image.open(f).convert('RGB') for f in pics]; w,h=ims[0].size; o=Image.new('RGB',(cols*w+(cols-1)*12,((n+cols-1)//cols)*(h+12)-12),(120,120,120))
for i,im in enumerate(ims): o.paste(im,((i%cols)*(w+12),(i//cols)*(h+12)))
o.save(out); print(o.size)
