import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { duration, size } from '../L';
import { BrowserRouter } from 'react-router-dom';
import { LICENCE, NAME, ORIGIN, OWNER, SITE, YEAR } from '../brand';
import { ArrowRightStartOnRectangleIcon, ArrowUpTrayIcon, CheckCircleIcon, LockClosedIcon, PlusIcon, XCircleIcon } from '@heroicons/react/24/outline';
import ProjectDetailPage from './ProjectDetailPage';
import { AskHost, sure } from './Ask';
import { CanCtx } from './project/shared';

// @group GuestApp : what an invited person sees after Google sign-in — only their granted project(s)
if ((window as any).__EZ_GUEST__) axios.defaults.headers.common['x-ez-guest'] = '1';
const left = (t: number | null) => {
  if (!t) return 'بدون نهاية'; const ms = t - Date.now(); if (ms <= 0) return 'انتهت';
  return duration(ms < 86400e3 ? ms / 1000 : Math.floor(ms / 86400e3) * 86400);
};
const slug = (s: string) => s.toLowerCase().replace(/\.zip$/i, '').replace(/[^a-z0-9_-]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 41);
// upload a brand-new project; when it is ready it belongs to this person
const NewProject: React.FC<{ creator: any; onOpen: (name: string) => void; onChange: () => void; onStart: () => void }> = ({ creator, onOpen, onChange, onStart }) => {
  const [file, setFile] = useState<File | null>(null); const [name, setName] = useState(''); const [pct, setPct] = useState(0);
  const [st, setSt] = useState<'' | 'running' | 'done' | 'failed' | 'cancelled'>(''); const [log, setLog] = useState<string[]>([]); const [err, setErr] = useState(''); const [made, setMade] = useState(''); const [up, setUp] = useState(false);
  const box = useRef<HTMLDivElement>(null); const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { box.current?.scrollTo(0, box.current.scrollHeight); }, [log]);
  const pick = (f?: File | null) => { setErr(''); if (!f) return; if (!/\.zip$/i.test(f.name)) return setErr('اختر ملف zip'); if (f.size > creator.maxZipMb * 1048576) return setErr(`الملف أكبر من ${creator.maxZipMb} ميجا. احذف منه مجلد node_modules أو venv وجرّب`); setFile(f); if (!name) setName(slug(f.name)); };
  const full = creator.used >= creator.max && !st;
  const abort = useRef<AbortController | null>(null); const jobId = useRef(''); const cancelled = useRef(false); const [stopping, setStopping] = useState(false);
  const cancel = async () => {
    if (!(await sure({ title: 'تلغي الرفع؟', text: 'كل اللي ارتفع من ملفات هذا المشروع بينحذف من السيرفر.', yes: 'ألغِ الرفع', danger: true }))) return;
    setStopping(true); cancelled.current = true;
    if (!jobId.current) { abort.current?.abort(); return; }
    try { await axios.post(`/api/guest/projects/jobs/${jobId.current}/cancel`); } catch (e: any) { cancelled.current = false; setStopping(false); setErr(e?.response?.data?.error || 'ما قدرت ألغي، جرّب مرة ثانية'); }
  };
  const ended = () => { setStopping(false); jobId.current = ''; if (cancelled.current) { setSt('cancelled'); setMade(''); setFile(null); setLog([]); } onChange(); };
  const follow = async (id: string) => {
    jobId.current = id;
    let from = 0, miss = 0, seen = false;
    while (alive.current) {
      try {
        const j = (await axios.get(`/api/guest/projects/jobs/${id}?from=${from}`)).data; miss = 0; from = j.total; if (j.log.length) setLog(l => [...l, ...j.log]);
        if (j.up) setUp(true); if (j.created) { setMade(j.name); if (!seen) { seen = true; onChange(); } }
        if (j.status !== 'running' && !j.busy) { setSt(j.status); ended(); return; }
      } catch (e: any) {
        if (e?.response?.status === 404 && cancelled.current) { ended(); return; }
        if (e?.response?.status === 404) { setSt('failed'); setErr('السيرفر أعاد التشغيل أثناء الرفع، فانلغى وانحذفت ملفاته. ارفعه مرة ثانية.'); setMade(''); ended(); return; }
        if (++miss > 30) { setSt('failed'); setErr('انقطع الاتصال بالسيرفر. حدّث الصفحة'); return; }
      }
      await new Promise(res => setTimeout(res, 2000));
    }
  };
  // page was reloaded while an upload was still being installed: pick it up again
  useEffect(() => { if (creator.job && !st) { setName(creator.job.name); setPct(100); setSt('running'); onStart(); follow(creator.job.id); } }, [creator.job?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = async () => {
    if (!file) return; setErr(''); setLog([]); setPct(0); setUp(false); setMade(''); setSt('running'); onStart(); jobId.current = ''; cancelled.current = false; abort.current = new AbortController();
    try {
      const r = await axios.post(`/api/guest/projects?name=${encodeURIComponent(name)}`, file, { headers: { 'Content-Type': 'application/zip' }, signal: abort.current.signal, onUploadProgress: e => setPct(Math.round(100 * (e.loaded / (e.total || file.size)))) });
      setPct(100);
      if (cancelled.current) await axios.post(`/api/guest/projects/jobs/${r.data.id}/cancel`).catch(() => {});
      await follow(r.data.id);
    } catch (e: any) { if (cancelled.current) { ended(); return; } setStopping(false); setSt('failed'); setErr(e?.response?.data?.error || 'انقطع الاتصال قبل ما يكتمل الرفع، فما انحفظ شي في السيرفر. ارفعه مرة ثانية'); }
  };
  const sent = pct >= 100 && (log.length > 0 || !!creator.job), started = up;
  const steps: [string, boolean][] = [['ارتفع الملف كامل', sent], ['انضاف المشروع لحسابك', !!made], ['انثبتت المكتبات واشتغل', started || st === 'done'], ['تأكدنا إنه ثابت (دقيقة)', st === 'done']];
  const cur = steps.findIndex(x => !x[1]);
  const busy = st === 'running';
  return <section className="card" aria-labelledby="h-new">
    <h2 id="h-new" className="text-xl m-0">مشروع جديد</h2>
    <p className="m-0 mt-1 mb-4 text-sm text-subtle">ارفع مشروعك مضغوط، والسيرفر يثبّت مكتباته ويشغّله. التحكم فيه كله لك. استخدمت {creator.used} من {creator.max}.</p>
    {full ? <p className="note note-warn m-0">وصلت للحد المسموح لك. احذف مشروع من مشاريعك، أو اطلب من صاحب السيرفر يزيد الحد.</p> : <>
      <label onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (!busy) pick(e.dataTransfer.files[0]); }} className="drop">
        <input type="file" accept=".zip,application/zip" className="sr-only" disabled={busy} onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        <ArrowUpTrayIcon className="h-7 w-7 text-subtle" aria-hidden="true" />
        {file ? <span className="font-semibold"><bdi dir="ltr">{file.name}</bdi>، {size(file.size)}</span> : <span>اختر ملف zip، أو اسحبه هنا</span>}
      </label>
      <div className="flex flex-wrap items-end gap-3 mt-4">
        <label className="block flex-1 min-w-[12rem] max-w-xs"><span className="label">اسم المشروع</span><input dir="ltr" value={name} disabled={busy} onChange={e => setName(e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ''))} placeholder="my-bot" className="w-full font-code" /></label>
        <button type="button" disabled={!file || name.length < 3 || busy} onClick={go} className="btn-primary">{busy ? (pct < 100 ? `يرفع ${pct}%` : 'يثبّت ويشغّل…') : 'ارفع وشغّل'}</button>
        {busy && <button type="button" disabled={stopping} onClick={cancel} className="btn-danger">{stopping ? 'يلغي ويحذف…' : 'إلغاء الرفع'}</button>}
      </div>
      <p className="hint m-0 mt-3">يفهم مشاريع Node وPython والمواقع الثابتة. المفاتيح (‎.env) تضيفها بعد الرفع من صفحة المشروع.</p>
    </>}
    {st === 'cancelled' && <p className="note note-ok m-0 mt-4" role="status">انلغى الرفع، وانحذفت ملفاته من السيرفر.</p>}
    {st && st !== 'cancelled' && <ol className="list-none m-0 mt-5 p-0 text-sm space-y-2" role="status" aria-live="polite">{steps.map(([l, ok], i) => { const now = i === cur; return <li key={l} className={`flex items-center gap-2.5 ${ok ? 'text-ok' : now ? 'text-ink font-semibold' : 'text-faint'}`}>{ok ? <CheckCircleIcon className="h-5 w-5" aria-hidden="true" /> : now && !busy ? <XCircleIcon className="h-5 w-5 text-bad" aria-hidden="true" /> : <span className={`h-5 w-5 flex items-center justify-center`}><span className={`dot ${now ? 'dot-warn animate-pulse' : ''}`} /></span>}{l}{i === 0 && !ok && busy ? ` (${pct}%)` : ''}</li>; })}</ol>}
    {st === 'done' && <div className="note note-ok mt-4"><p className="m-0 mb-3 text-base">تم! مشروعك <bdi className="font-semibold">{made}</bdi> شغّال الحين وصار باسمك.</p><button type="button" onClick={() => onOpen(made)} className="btn-primary">افتح مشروعي</button></div>}
    {err && <p className="note note-bad m-0 mt-4">{err}</p>}
    {log.length > 0 && <div ref={box} className="term mt-4 max-h-72">{log.join('\n')}</div>}
    {st === 'failed' && made && <p className="note note-warn m-0 mt-4">المشروع ارتفع بس ما اشتغل. <button type="button" className="keep underline underline-offset-4" onClick={() => onOpen(made)}>افتح صفحته</button> وصلّح السبب المكتوب في السجل.</p>}
  </section>;
};
const GuestApp: React.FC = () => {
  const [adding, setAdding] = useState(false);
  const [me, setMe] = useState<any>(null); const [err, setErr] = useState(''); const [sel, setSel] = useState<string>('');
  const first = useRef(true);
  const load = useCallback(() => axios.get('/api/guest/me').then(r => { setMe(r.data); if (first.current && r.data.creator?.job) setAdding(true); first.current = false; setErr(''); setSel(s => s || (r.data.grants.find((g: any) => g.ok) || r.data.grants[0])?.project || ''); })
    .catch(e => { setErr(e?.response?.data?.error || 'انقطع الاتصال'); if (e?.response?.status === 401) setMe(null); }), []);
  useEffect(() => { load(); const i = setInterval(load, 60000); return () => clearInterval(i); }, [load]);
  // the server says no, or that nobody is signed in: something changed a moment ago, so ask again what is allowed
  useEffect(() => { let last = 0; const id = axios.interceptors.response.use(undefined, e => { if ([401, 403].includes(e?.response?.status) && !/\/me$/.test(e.config?.url || '') && Date.now() - last > 3000) { last = Date.now(); void load(); } return Promise.reject(e); }); return () => axios.interceptors.response.eject(id); }, [load]);
  const logout = async () => { await axios.post('/api/guest/logout').catch(() => {}); window.location.href = '/'; };
  if (!me) return <div dir="rtl" className="min-h-screen grid place-items-center p-6"><div className="text-center"><h1 className="text-2xl m-0 mb-2">بوابة المشاريع</h1><p className="m-0 text-sm text-subtle">{err || 'لحظة…'}</p>{err && <a href="/" className="btn-primary mt-5">ادخل من جديد</a>}</div></div>;
  const g = me.grants.find((x: any) => x.project === sel), showNew = !!me.creator && (adding || !g);
  const pill = (on: boolean) => `btn btn-sm shrink-0 ${on ? '!bg-accent/15 !border-accent/60 !text-accent' : ''}`;
  return (
    <BrowserRouter>
      <div dir="rtl" className="min-h-screen">
        <header className="bg-side border-b border-line">
          <div className="max-w-[72rem] mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center gap-x-4 gap-y-3">
            <span className="font-head font-bold text-base">بوابة المشاريع</span>
            <span className="ms-auto text-xs text-subtle" dir="ltr">{me.email}</span>
            <button type="button" onClick={logout} className="btn-ghost btn-sm"><ArrowRightStartOnRectangleIcon />خروج</button>
            {(me.grants.length > 1 || me.creator) && <nav aria-label="مشاريعك" className="w-full flex gap-2 overflow-x-auto">
              {me.grants.map((x: any) => <button key={x.id} type="button" aria-current={!showNew && sel === x.project ? 'page' : undefined} onClick={() => { setAdding(false); setSel(x.project); }} className={`${pill(!showNew && sel === x.project)} ${x.ok ? '' : 'opacity-60'}`}><bdi>{x.project}</bdi></button>)}
              {me.creator && <button type="button" aria-current={showNew ? 'page' : undefined} onClick={() => { void load(); setAdding(true); }} className={pill(showNew)}><PlusIcon />مشروع جديد</button>}
            </nav>}
          </div>
        </header>
        <main className="max-w-[72rem] mx-auto px-4 sm:px-6 py-5 sm:py-7">
          {err && <p role="alert" className="note note-bad mb-4">{err}</p>}
          {showNew && <NewProject creator={me.creator} onStart={() => setAdding(true)} onChange={load} onOpen={async n => { await load(); setSel(n); setAdding(false); }} />}
          {showNew ? null : !g ? <p className="note">ما عندك مشاريع.</p>
            : !g.ok ? <p className="note note-warn text-center !py-8">{g.reason}</p>
            : <>
              <CanCtx.Provider value={(p: string) => (p === 'delete' ? !!g.owner : g.perms.includes(p))}><ProjectDetailPage key={g.project} guestName={g.project} /></CanCtx.Provider>
              <section className="card mt-6 text-sm" aria-label="صلاحياتك">
                <p className="m-0 mb-2">{g.owner ? 'هذا مشروعك، والتحكم فيه كله لك.' : 'اللي تقدر تسويه هنا:'}</p>
                {!g.owner && <div className="flex flex-wrap gap-1.5">{g.perms.length ? g.perms.map((p: string) => <span key={p} className="chip">{me.permNames[p] || p}</span>) : <span className="chip">تشوف حالته بس</span>}</div>}
                {g.blocked?.length > 0 && <p className="m-0 mt-2 text-warn flex items-center gap-1.5"><LockClosedIcon className="h-4 w-4" aria-hidden="true" />{g.blocked.length} صلاحيات مقفولة مؤقتاً من صاحب السيرفر</p>}
                <p className="hint m-0 mt-2">{g.expiresAt ? `صلاحيتك تنتهي بعد ${left(g.expiresAt)}` : 'صلاحيتك ما لها نهاية'}{g.hours ? `، ومسموح لك من الساعة ${g.hours.from}:00 لين ${g.hours.to}:00` : ''}.</p>
              </section>
            </>}
          <p className="m-0 mt-8 text-xs text-subtle text-center"><bdi>{NAME}</bdi> © {YEAR} {OWNER}، <a href={SITE.url} target="_blank" rel="noreferrer" className="keep text-accent underline underline-offset-4"><bdi dir="ltr">{SITE.name}</bdi></a>. مبني على <bdi>{ORIGIN.name}</bdi> من <bdi>{ORIGIN.author}</bdi>، برخصة <bdi>{LICENCE.name}</bdi>. <a href="/source" className="keep text-accent underline underline-offset-4">الكود</a></p>
        </main>
        <AskHost />
      </div>
    </BrowserRouter>
  );
};
export default GuestApp;
