# the whole journey in the real app, with the stand-in phone on its cable: drive.py [password]
import subprocess, os, time, json, sys, shutil, glob
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); D='/tmp/pxrun'; shutil.rmtree(D,ignore_errors=True); os.makedirs(D); cable=lambda s: open('/tmp/pxadb.ctl','w').write(s); LANG=os.environ.get('PX_LANG','ar'); os.makedirs(D+'/data'); json.dump({'lang':LANG},open(D+'/data/settings.json','w'))
adb=subprocess.Popen(['node',R+'/test/fakeadb.mjs'],env={**os.environ,'PX_ADB_PORT':'5099'}); time.sleep(.6)
env={**os.environ,'PX_ADB_PORT':'5099','PX_ADB':'/bin/true','PX_PAYLOAD':os.environ.get('PX_PAYLOAD',R+'/../build-out/out-amd64'),'PX_DATA':D+'/data','PX_TRY':'1','DISPLAY':':97','ELECTRON_DISABLE_SECURITY_WARNINGS':'1'}
xv=subprocess.Popen(['Xvfb',':97','-screen','0','1280x860x24'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
el=subprocess.Popen([R+'/node_modules/electron/dist/electron',R,'--no-sandbox','--remote-debugging-port=9333','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'],env=env,stdout=open(D+'/out.log','w'),stderr=subprocess.STDOUT)
n=0
def shot(g,name):
    global n; n+=1; g.screenshot(path=f'{D}/{n:02d}-{name}.png',timeout=60000)
def until(g,sel,t,what=''):
    a=time.time(); g.wait_for_selector(sel,timeout=t*1000); print(f'{time.time()-T0:6.1f}s  {what or sel}  (+{time.time()-a:.1f}s)',flush=True)
T0=time.time()
try:
    with sync_playwright() as p:
        for _ in range(60):
            try: b=p.chromium.connect_over_cdp('http://127.0.0.1:9333',timeout=5000); break
            except Exception: time.sleep(.5)
        g=[x for x in b.contexts[0].pages if 'pokraxx' in x.url][0]; g.set_default_timeout(60000); bad=[]; g.on('pageerror',lambda e:bad.append(str(e)[:300])); g.on('console',lambda m:bad.append(m.text[:300]) if m.type=='error' else None)
        until(g,'.go',60,'the first screen'); g.wait_for_timeout(3500); shot(g,'hello'); g.click('.go'); until(g,'.tick',30,'the warning'); g.wait_for_timeout(1200); assert g.locator('.go').is_disabled(); g.click('.tick'); g.click('.go'); until(g,'.wait',30,'waiting for the phone'); g.wait_for_timeout(1500); shot(g,'plug')
        cable('asks'); until(g,'text=/سماح|Allow/',60,'the phone asks'); g.wait_for_timeout(2500); shot(g,'asks'); cable('ready'); until(g,'.facts',90,'checked'); g.wait_for_timeout(1500); shot(g,'look'); print('  '+' | '.join(g.locator('.facts li').all_inner_texts()).replace('\n',' ')); g.click('.go'); until(g,'#pw',30,'password'); g.fill('#pw','12345678901'); assert g.locator('.go').is_disabled(),'weak accepted'; g.fill('#pw',sys.argv[1] if len(sys.argv)>1 else 'صحراء رملة 27'); g.wait_for_timeout(500); g.click('.go'); until(g,'.dial.on',30,'installing')
        seen=''; t=time.time()
        while time.time()-t<600:
            h=g.locator('.words h1').first.inner_text(timeout=5000) if g.locator('.words h1').count() else ''
            if h and h!=seen: seen=h; print(f'{time.time()-T0:6.1f}s    {h!r}  {g.locator(".dial").inner_text()!r}'.replace('\\n',' '),flush=True); shot(g,'work')
            if g.locator('.path-to').count(): break
            if g.locator('text=/توقف التثبيت|installation stopped/').count(): print('STOPPED:',g.locator('.words').inner_text()); break
            g.wait_for_timeout(400)
        g.wait_for_timeout(1500); shot(g,'link')
        if os.environ.get('PX_TILL')!='link' and g.locator('.path-to').count():
            g.click('.acts .quiet'); until(g,'text=/اجتاز|passed every|تحتاج انتباهك|needs your/',90,'the checks'); g.wait_for_timeout(1200); shot(g,'checks'); print('  '+' | '.join(g.locator('.facts li').all_inner_texts()).replace('\n',' ')); print('  marks:',[c for c in g.evaluate("[...document.querySelectorAll('.facts li')].map(x=>x.className)")]); g.click('.go'); until(g,'.done-note',30,'the end'); g.wait_for_timeout(5000); shot(g,'done')
        print('errors on the page:',bad[:6]); b.close()
finally:
    el.terminate(); time.sleep(1.5); el.kill(); xv.kill(); adb.kill()
print(''.join(open(D+'/data/logs/pokraxx.log').readlines()[-int(os.environ.get('PX_TAIL','14')):]) if os.path.exists(D+'/data/logs/pokraxx.log') else open(D+'/out.log').read()[-1500:])
