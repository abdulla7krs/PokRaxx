import sys,base64,time
from playwright.sync_api import sync_playwright
# try.py OUT.png js|js|js : each js gives a picture as a data url
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--no-proxy-server','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']); g=b.new_context(viewport={'width':960,'height':600},device_scale_factor=1.5).new_page(); g.on('pageerror',lambda e:print('!',str(e)[:300])); g.goto('http://127.0.0.1:5180/'); g.wait_for_function('window.ready'); g.evaluate('window.ready')
    for i,j in enumerate(sys.argv[2:]):
        t=time.time(); d=g.evaluate(j); open(f'{sys.argv[1]}{i}.png','wb').write(base64.b64decode(d.split(',')[1])); print(i,round(time.time()-t,2),'s')
    b.close()
