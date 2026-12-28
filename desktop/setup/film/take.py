# films all scenes, or the named ones, without loss: take.py OUTDIR [scene ...]
import sys,base64,subprocess,time
from playwright.sync_api import sync_playwright
out=sys.argv[1]; ALL=['enter','hello','plug','work','done','off']; want=sys.argv[2:] or ALL
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--no-proxy-server','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']); g=b.new_context(viewport={'width':960,'height':600},device_scale_factor=1.5).new_page(); g.on('pageerror',lambda e:print('!',str(e)[:300],flush=True)); g.goto('http://127.0.0.1:5180/'); g.wait_for_function('window.ready'); g.evaluate('window.ready')
    for s in ALL:
        n=int(g.evaluate(f"film.begin('{s}')")); t=time.time()
        if s not in want: g.evaluate(f"(()=>{{const f=film.stage.r.render;film.stage.r.render=()=>{{}};for(let i=0;i<{n};i++){{film.next()}};film.stage.r.render=f}})()"); continue
        f=subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','image2pipe','-framerate','60','-c:v','png','-i','-','-c:v','ffv1','-pix_fmt','bgr0',f'{out}/{s}.mkv'],stdin=subprocess.PIPE)
        for i in range(n): f.stdin.write(base64.b64decode(g.evaluate('film.next()').split(',')[1]))
        f.stdin.close(); f.wait(); print(s,n,round(time.time()-t),'s',flush=True)
    b.close()
print('FILMED',flush=True)
