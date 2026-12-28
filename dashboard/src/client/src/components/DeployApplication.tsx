import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { ArrowUturnRightIcon, CheckCircleIcon, DocumentIcon, ExclamationCircleIcon, FolderIcon, PlusIcon, XMarkIcon } from '@heroicons/react/24/outline';
import PageHeader from './PageHeader';
import { errOf } from './project/shared';

// @group DeployApplication : start a program whose files are already on the server: look for its file, give it a name, start
interface Place { path: string; parent: string | null; dirs: string[]; files: string[]; missing: number; type: string }
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9_.-]+/g, '-').replace(/^[^a-z0-9]+|-+$/g, '').slice(0, 41), join = (a: string, b: string) => `${a === '/' ? '' : a}/${b}`;

const Browser: React.FC<{ picked: string; onPick: (file: string, place: Place) => void }> = ({ picked, onPick }) => {
  const [at, setAt] = useState<Place | null>(null), [err, setErr] = useState(''), go = useCallback((path?: string) => { setErr(''); axios.get('/api/deploy/browse', { params: path ? { path } : {} }).then(r => setAt(r.data)).catch(e => setErr(errOf(e))); }, []);
  useEffect(() => { go(); }, [go]);
  const row = 'keep flex w-full items-center gap-3 px-4 min-h-[2.75rem] text-start text-sm hover:bg-raise/60';
  return <div className="rounded-lg border border-line bg-inset overflow-hidden">
    <p className="path m-0 px-4 py-2.5 border-b border-line text-left" dir="ltr">{at?.path ?? '…'}</p>
    {err && <p role="alert" className="m-0 px-4 py-2 text-sm text-bad">{err}</p>}
    <ul className="rows list-none m-0 p-0 max-h-72 overflow-auto">
      {at?.parent && <li><button type="button" className={`${row} text-subtle`} onClick={() => go(at.parent!)}><ArrowUturnRightIcon className="h-5 w-5" aria-hidden="true" />المجلد اللي فوقه</button></li>}
      {at?.dirs.map(d => <li key={d}><button type="button" className={row} onClick={() => go(join(at.path, d))}><FolderIcon className="h-5 w-5 text-subtle" aria-hidden="true" /><bdi className="truncate">{d}</bdi></button></li>)}
      {at?.files.map(f => { const full = join(at.path, f), on = picked === full; return <li key={f}><button type="button" aria-pressed={on} className={`${row} ${on ? '!bg-accent/15 text-accent font-semibold' : ''}`} onClick={() => onPick(full, at)}><DocumentIcon className={`h-5 w-5 ${on ? '' : 'text-subtle'}`} aria-hidden="true" /><bdi className="truncate">{f}</bdi></button></li>; })}
      {at && !at.dirs.length && !at.files.length && <li className="px-4 py-3 text-sm text-subtle">ما في مجلدات ولا ملفات تشتغل هنا.</li>}
    </ul>
  </div>;
};

const DeployApplication: React.FC = () => {
  const [f, setF] = useState({ script: '', name: '', install: true, port: '', args: '', maxMemory: '', env: [] as [string, string][] }), [place, setPlace] = useState<Place | null>(null), [more, setMore] = useState(false), [err, setErr] = useState(''), [inside, setInside] = useState('');
  const [job, setJob] = useState<{ status: string; name?: string; pmId?: number } | null>(null), [log, setLog] = useState<string[]>([]), box = useRef<HTMLDivElement>(null), alive = useRef(true), timer = useRef<any>(null), set = (x: Partial<typeof f>) => setF(o => ({ ...o, ...x }));
  useEffect(() => { alive.current = true; return () => { alive.current = false; clearTimeout(timer.current); }; }, []);
  useEffect(() => { box.current?.scrollTo(0, box.current.scrollHeight); }, [log]);
  const follow = (id: string) => { let from = 0; const look = async () => { try { const r = (await axios.get(`/api/deploy/jobs/${id}?from=${from}`)).data; if (!alive.current) return; from = r.total; if (r.log.length) setLog(l => [...l, ...r.log]); setJob(r); if (r.status !== 'running') return; } catch (e: any) { if (e?.response?.status === 404) { setJob({ status: 'failed' }); setErr(errOf(e)); return; } } if (alive.current) timer.current = setTimeout(look, 1000); }; void look(); };
  const start = async (e: React.FormEvent) => { e.preventDefault(); setErr(''); setInside(''); setLog([]); setJob({ status: 'running' }); try { follow((await axios.post('/api/deploy', { ...f, env: Object.fromEntries(f.env.filter(([k]) => k.trim())) })).data.id); } catch (x: any) { setJob(null); setErr(errOf(x)); setInside(x?.response?.data?.project || ''); } };
  const busy = job?.status === 'running', done = job?.status === 'done', libs = !!place && ['node', 'python'].includes(place.type);
  return (
    <div dir="rtl" className="max-w-[52rem]">
      <PageHeader title="تشغيل من مجلد" subtitle={<>برنامج ملفاته موجودة على السيرفر من قبل. لو الملفات عندك أنت، <Link to="/upload-deploy" className="keep text-accent">ارفعها كمشروع</Link>.</>} />
      <form className="space-y-4" onSubmit={start}>
        <section className="card"><h2 className="card-title mb-3">أي ملف يشغّله</h2><Browser picked={f.script} onPick={(script, p) => { setPlace(p); set({ script, name: f.name || slug(p.path.split('/').pop() || '') }); }} /></section>
        <section className="card">
          <label className="block max-w-sm"><span className="label">اسمه في القائمة</span><input dir="ltr" required className="w-full" value={f.name} onChange={e => set({ name: slug(e.target.value) })} placeholder="my-tool" /></label>
          {libs && <label className="flex items-center gap-2.5 mt-4 text-sm"><input type="checkbox" checked={f.install} onChange={e => set({ install: e.target.checked })} />ثبّت مكتباته أول{place!.missing ? ` (ناقص ${place!.missing})` : ' (كلها موجودة)'}</label>}
          <button type="button" aria-expanded={more} className="keep mt-4 text-sm text-accent underline underline-offset-4" onClick={() => setMore(!more)}>{more ? 'خيارات أقل' : 'خيارات أكثر'}</button>
          {more && <div className="mt-4 space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <label className="block"><span className="label">منفذ (PORT)</span><input dir="ltr" inputMode="numeric" className="w-full" value={f.port} onChange={e => set({ port: e.target.value })} placeholder="8080" /></label>
              <label className="block"><span className="label">حد الرام (يعيد تشغيله لو زاد)</span><select className="w-full" value={f.maxMemory} onChange={e => set({ maxMemory: e.target.value })}><option value="">بدون حد</option>{['128M', '256M', '512M', '1G'].map(m => <option key={m} value={m}>{m.replace('M', ' ميجا').replace('G', ' جيجا')}</option>)}</select></label>
            </div>
            <label className="block"><span className="label">كلمات تنكتب بعد اسم الملف</span><input dir="ltr" className="w-full" value={f.args} onChange={e => set({ args: e.target.value })} placeholder="--fast" /></label>
            <div><span className="label">متغيرات خاصة فيه</span>{f.env.map(([k, v], i) => <div key={i} className="flex gap-2 mb-2"><input dir="ltr" aria-label="اسم المتغير" className="w-2/5" value={k} onChange={e => set({ env: f.env.map((x, n) => (n === i ? [e.target.value, x[1]] : x)) })} placeholder="NAME" /><input dir="ltr" aria-label={`قيمة ${k}`} className="flex-1" value={v} onChange={e => set({ env: f.env.map((x, n) => (n === i ? [x[0], e.target.value] : x)) })} /><button type="button" className="btn-icon" aria-label={`حذف ${k}`} onClick={() => set({ env: f.env.filter((_, n) => n !== i) })}><XMarkIcon /></button></div>)}
              <button type="button" className="btn btn-sm" onClick={() => set({ env: [...f.env, ['', '']] })}><PlusIcon />متغير</button></div>
          </div>}
        </section>
        {err && <p role="alert" className="note note-bad">{err}{inside && <> <Link to={`/projects/${inside}`} className="keep underline text-inherit">افتح {inside}</Link></>}</p>}
        <button type="submit" className="btn-primary" disabled={busy || !f.script || !f.name}>{busy ? 'يشتغل عليه…' : 'شغّله'}</button>
        <p className="hint m-0">يشتغل بصلاحيات السيرفر كاملة، مو معزول مثل المشاريع. شغّل كذا بس اللي تعرف وش يسوي.</p>
      </form>
      {job && <section className="card mt-4" aria-live="polite">
        <h2 className="card-title flex items-center gap-2">{done ? <CheckCircleIcon className="h-6 w-6 text-ok" aria-hidden="true" /> : job.status === 'failed' ? <ExclamationCircleIcon className="h-6 w-6 text-bad" aria-hidden="true" /> : null}{done ? 'شغّال' : job.status === 'failed' ? 'ما ضبط' : 'يشتغل عليه…'}</h2>
        {log.length > 0 && <div ref={box} className="term mt-3 max-h-72">{log.join('\n')}</div>}
        {job.pmId !== undefined && !busy && <Link to={`/process/${job.pmId}${done ? '' : '?tab=logs'}`} className="btn mt-3">{done ? 'افتح صفحته' : 'شوف سجله'}</Link>}
      </section>}
    </div>
  );
};
export default DeployApplication;
