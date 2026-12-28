// The download page: the app's own phone, told by scrolling. Without WebGL there is a still picture, and every word stays readable without any script
import { Stage } from '../desktop/ui/stage/Stage';
import * as paint from '../desktop/ui/stage/screens';
type C = CanvasRenderingContext2D; type T = Record<string, any>;
const root = document.documentElement, lang = root.lang as paint.Lang, say = JSON.parse(document.getElementById('say')!.textContent!) as T, $ = <E extends HTMLElement>(q: string) => document.querySelector(q) as E | null;
const onPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent));
let stage: any = null;

const tell = (x: string) => document.querySelectorAll('.told').forEach(e => { e.textContent = x; });
document.querySelectorAll<HTMLAnchorElement>('a.get').forEach(a => {
  if (onPhone) { // the app runs on Windows: a phone sends the link on
    a.textContent = say.send; a.removeAttribute('download'); const s = a.parentElement!.querySelector('.size'); if (s) s.textContent = say.sendSmall;
    a.addEventListener('click', async e => { e.preventDefault(); const url = location.href.split('#')[0]; try { if (navigator.share) await navigator.share({ title: 'PokRaxx', url }); else { await navigator.clipboard.writeText(url); tell(say.copied); } } catch { /* closed again */ } });
  } else a.addEventListener('click', () => { tell(say.got); stage?.spin(); stage?.stepDone(); });
});
document.querySelectorAll<HTMLButtonElement>('button.copy').forEach(b => b.addEventListener('click', async () => { try { await navigator.clipboard.writeText(b.dataset.text!); const old = b.textContent; b.textContent = say.copiedSha; setTimeout(() => { b.textContent = old; }, 2200); } catch { /* it can still be selected by hand */ } }));
$('a.lang')?.addEventListener('click', () => { try { localStorage.setItem('lang', lang === 'ar' ? 'en' : 'ar'); } catch { /* private window */ } });

const LINES = ['installing com.termux', 'installing com.termux.boot', 'installing com.termux.api', 'opening Termux, it unpacks itself', 'sending the server over the cable', 'checking its digital fingerprint', "preparing Termux's tools", 'setting up Linux inside the phone', 'node v24', 'pm2 is ready', 'starting the dashboard', 'dashboard: online', 'closing every door', 'done'];
const screens = {
  hello: (c: C, t: number) => { paint.logo(c, Math.min(1, t / 1.3)); return t < 1.3; },
  plug: (c: C, t: number) => { paint.found(c, Math.min(1, t / 0.9), say.phone, say.linked, lang); return t < 0.9; },
  work: (c: C) => { paint.words(c, LINES.slice(0, Math.max(1, Math.round(part * LINES.length))), say.sending); return true; },
  done: (c: C, t: number) => { paint.rack(c, ['ok', 'ok', 'ok', 'ok'], Math.min(1, t / 1.6), say.running, lang); return t < 1.6; },
};
let part = 0, step = '';

function start() {
  const el = $<HTMLCanvasElement>('canvas')!, holder = $('.stage')!, steps = [...document.querySelectorAll<HTMLElement>('.step')];
  try { stage = new Stage(el); } catch { root.classList.add('flat'); return; }
  const st = stage, narrow = () => matchMedia('(max-width: 820px)').matches;
  st.size = () => { // on a narrow screen the phone stands in the middle, above the words
    const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; const slim = narrow(); st.dpr = Math.min(slim ? 1.75 : 2, devicePixelRatio || 1); st.r.setPixelRatio(st.dpr); st.r.setSize(w, h, false); st.cam.aspect = w / h;
    const tall = slim ? Math.max(24, 21.5 / st.cam.aspect) : Math.max(25.6, 40 / st.cam.aspect); st.cam.position.set(0, 0, tall / 2 / Math.tan((13 * Math.PI) / 180)); st.cam.updateProjectionMatrix(); st.side.to = slim ? 0 : lang === 'ar' ? -1 : 1; st.side.jump(st.side.to); st.wake();
  };
  st.size();
  const look = () => {
    const mid = innerHeight * (narrow() ? 0.8 : 0.55); let now = steps[0]; for (const s of steps) if (s.getBoundingClientRect().top < mid) now = s;
    const r = now.getBoundingClientRect(), k = Math.min(1, Math.max(0, (mid - r.top) / r.height)), name = now.dataset.step as keyof typeof screens;
    if (name === 'work') { const p = Math.min(1, Math.max(0, (k - 0.12) / 0.7)); if (Math.abs(p - part) > 0.004) { part = p; st.progress(p * 0.995); } }
    st.plug(name === 'hello' ? 0 : name === 'plug' ? (k > 0.3 ? 1 : 0.5) : 1);
    if (name === 'plug' && step === 'plug') st.show(k > 0.3 ? screens.plug : screens.hello);
    if (name !== step) { const before = steps.findIndex(s => s.dataset.step === step), at = steps.indexOf(now); step = name; st.go(name); st.ring(name === 'work'); if (name === 'work') st.progress(part); if (name !== 'plug') st.show(screens[name]); if (name === 'done' && before >= 0 && at > before) { st.stepDone(); st.spin(); } }
  };
  look(); addEventListener('scroll', look, { passive: true }); addEventListener('resize', look);
  new IntersectionObserver(([e]) => { st.gone = !e.isIntersecting; st.wake(); }).observe(holder); // nobody sees it: it rests
  Object.assign(window, { stage: st }); root.classList.add('live');
}
if ($('canvas')) { const go = () => setTimeout(start, 30); if (document.readyState === 'complete') go(); else addEventListener('load', go); }
