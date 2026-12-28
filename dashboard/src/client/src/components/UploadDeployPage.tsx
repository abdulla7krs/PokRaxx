import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpTrayIcon, CheckCircleIcon, ChevronDownIcon, ExclamationCircleIcon } from '@heroicons/react/24/outline';
import PageHeader from './PageHeader';
import { sure } from './Ask';
import { uploadZip } from '../utils/uploadZip';
import { LOCALE, size } from '../L';

// @group UploadDeployPage : Upload a project .zip -> server extracts, installs and runs it in PM2
const slug = (s: string) => s.toLowerCase().replace(/\.zip$/i, '').replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 41);
const when = (t: string | number) => new Date(t).toLocaleString(LOCALE, { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });

const UploadDeployPage: React.FC = () => {
  const [q] = useSearchParams(), [file, setFile] = useState<File | null>(null), [name, setName] = useState(slug(q.get('name') || '')), [sent, setSent] = useState(0), [job, setJob] = useState<any>(null), [log, setLog] = useState<string[]>([]), [err, setErr] = useState(''), [apps, setApps] = useState<any[]>([]), [over, setOver] = useState(false), [details, setDetails] = useState(false), [stopping, setStopping] = useState(false), [was, setExists] = useState(false);
  const box = useRef<HTMLDivElement>(null), card = useRef<HTMLElement>(null), timer = useRef<any>(null), jobId = useRef(''), sending = useRef<AbortController | null>(null), alive = useRef(true);
  const loadApps = useCallback(() => axios.get('/api/project-upload/apps').then(r => { if (alive.current) setApps(r.data.apps); return r.data; }).catch(() => null), []);
  useEffect(() => { alive.current = true; void loadApps().then(d => { if (d?.running && alive.current && !jobId.current) { setName(d.running.name); setSent(100); setExists(d.apps.some((a: any) => a.name === d.running.name && a.backups.length)); setJob({ status: 'running' }); follow(d.running.id); } }); return () => { alive.current = false; clearTimeout(timer.current); }; }, [loadApps]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { box.current?.scrollTo(0, box.current.scrollHeight); }, [log, details]);

  const pick = (f?: File | null) => { setErr(''); if (!f) return; if (!/\.zip$/i.test(f.name)) { setErr('لازم يكون ملف مضغوط بصيغة zip.'); return; } setFile(f); setJob(null); setName(n => n || slug(f.name)); };
  const follow = (id: string) => {
    let from = 0; clearTimeout(timer.current); jobId.current = id;
    const look = async () => {
      try {
        const r = await axios.get(`/api/project-upload/jobs/${id}?from=${from}`); if (!alive.current) return;
        from = r.data.total; if (r.data.log.length) setLog(l => [...l, ...r.data.log]);
        setJob(r.data); if (r.data.status !== 'running') { void loadApps(); if (r.data.status === 'done') { setFile(null); setName(''); } return; }
      } catch (e: any) { if (e?.response?.status === 404) { setJob({ status: 'failed' }); setErr('السيرفر أعاد التشغيل وسط الرفع. ارفعه مرة ثانية.'); return; } /* otherwise it asks again */ }
      if (alive.current) timer.current = setTimeout(look, 1200);
    };
    void look();
  };
  const cancel = async () => {
    if (!(await sure({ title: exists ? 'تلغي التحديث؟' : 'تلغي الرفع؟', text: exists ? 'مشروعك يبقى على نسخته الحالية.' : 'ينحذف اللي ارتفع من هذا المشروع.', yes: 'ألغِه', danger: true }))) return;
    if (!jobId.current) { sending.current?.abort(); return; } setStopping(true);
    try { await axios.post(`/api/project-upload/jobs/${jobId.current}/cancel`); } catch (e: any) { setErr(e?.response?.data?.error || 'ما قدرت ألغيه. جرّب مرة ثانية.'); setStopping(false); }
  };
  const upload = async () => { if (!file || !name) return; setErr(''); setSent(0); setLog([]); setStopping(false); setExists(apps.some(a => a.name === name)); jobId.current = ''; sending.current = new AbortController(); setJob({ status: 'running' }); setTimeout(() => card.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60); try { follow(await uploadZip(name, file, setSent, undefined, sending.current.signal)); } catch (e: any) { if (sending.current?.signal.aborted) { setJob({ status: 'failed', cancelled: true }); return; } setJob(null); setErr(e?.response?.data?.error || 'انقطع الرفع. جرّب مرة ثانية.'); } };
  const busy = job?.status === 'running', off = !!job?.cancelled && !busy, listed = apps.some(a => a.name === name), exists = busy ? was : listed, last = log.filter(Boolean).slice(-1)[0], done = job?.status === 'done';

  return (
    <div dir="rtl" className="max-w-[52rem]">
      <PageHeader title="رفع مشروع" subtitle="ملف مضغوط لموقع أو بوت، والسيرفر يفكّه ويثبّت مكتباته ويشغّله." />
      <section className="card" aria-label="مشروع جديد أو تحديث">
        <label onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); if (!busy) pick(e.dataTransfer.files[0]); }} className={`drop ${over ? 'over' : ''}`}>
          <input type="file" accept=".zip,application/zip" className="sr-only" disabled={busy} onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} />
          <ArrowUpTrayIcon className="h-8 w-8 text-subtle" aria-hidden="true" />
          {file ? <span className="text-ink font-semibold"><bdi>{file.name}</bdi>، {size(file.size)}</span> : <span>اختر ملف zip، أو اسحبه هنا</span>}
        </label>
        <div className="flex flex-wrap items-end gap-3 mt-4">
          <label className="block flex-1 min-w-[12rem] max-w-sm"><span className="label">اسم المشروع</span><input dir="ltr" value={name} disabled={busy} onChange={e => setName(slug(e.target.value))} placeholder="my-bot" className="w-full font-code" /></label>
          <button type="button" disabled={!file || !name || busy} onClick={upload} className="btn-primary">{busy ? 'يشتغل عليه…' : exists ? 'حدّث المشروع' : 'ارفع وشغّل'}</button>
        </div>
        {exists && !busy && !done && <p className="note m-0 mt-3">عندك مشروع بهذا الاسم، فبيتحدث. نسخته الحالية تنحفظ، ومفاتيحه (‎.env) وبياناته تبقى.</p>}
        {err && <p role="alert" className="note note-bad m-0 mt-3">{err}</p>}
        <p className="hint m-0 mt-4">يعرف لحاله مشاريع Node وPython والمواقع الثابتة. كل مشروع جديد يشتغل معزول وما يشوف إلا ملفاته، وإذا ما ضبط تحديث ترجع نسخته السابقة لحالها.</p>
      </section>

      {job && <section ref={card} className={`card mt-4 ${done ? '!border-ok/50' : job.status === 'failed' && !off ? '!border-bad/60' : ''}`} aria-live="polite">
        <h2 className="card-title flex items-center gap-2">{done ? <CheckCircleIcon className="h-6 w-6 text-ok" aria-hidden="true" /> : job.status === 'failed' && !off ? <ExclamationCircleIcon className="h-6 w-6 text-bad" aria-hidden="true" /> : null}
          {done ? 'المشروع شغّال' : off ? 'انلغى' : stopping ? 'ألغيه…' : job.status === 'failed' ? 'ما ضبط' : sent < 100 && !log.length ? `يرفع الملف، ${sent}%` : 'ارتفع الملف، ويثبّته ويشغّله'}</h2>
        {busy && <div className="h-2.5 rounded-full bg-raise overflow-hidden mt-3" role="progressbar" aria-valuenow={sent} aria-valuemin={0} aria-valuemax={100} aria-label="رفع الملف"><div className={`h-full rounded-full bg-accent transition-[width] duration-500 ${sent >= 100 ? 'animate-pulse' : ''}`} style={{ width: `${Math.max(3, sent)}%` }} /></div>}
        {last && <p className={`m-0 mt-2 text-sm ${job.status === 'failed' && !off ? 'text-bad' : 'text-muted'}`}>{last.replace(/^[✅❌⏳⚠️ℹ️\s]+/u, '')}</p>}
        <div className="flex flex-wrap gap-2 mt-4">{done && job.name && <Link to={`/projects/${job.name}`} className="btn-primary">افتح المشروع</Link>}{job.status === 'failed' && !off && job.name && <Link to={`/projects/${job.name}?tab=logs`} className="btn">سجل المشروع</Link>}
          {log.length > 0 && <button type="button" className="btn" aria-expanded={details || busy} onClick={() => setDetails(!details)}>{details ? 'إخفاء الخطوات' : 'كل الخطوات'}</button>}
          {busy && <button type="button" className="btn-danger" disabled={stopping} onClick={cancel}>{exists ? 'إلغاء التحديث' : 'إلغاء الرفع'}</button>}</div>
        {(details || (job.status === 'failed' && !off)) && log.length > 0 && <div ref={box} className="term mt-3 max-h-80">{log.join('\n')}</div>}
      </section>}
      <History refreshKey={job?.status} />
    </div>
  );
};

// @group History : every upload is logged on the server, so a failure can be read later
const History: React.FC<{ refreshKey?: string }> = ({ refreshKey }) => {
  const [items, setItems] = useState<any[]>([]), [open, setOpen] = useState(''), [log, setLog] = useState<string[] | null>(null);
  useEffect(() => { axios.get('/api/project-upload/history').then(r => setItems(r.data.items)).catch(() => {}); }, [refreshKey]);
  const show = async (f: string) => { if (open === f) { setOpen(''); return; } setOpen(f); setLog(null); try { setLog((await axios.get(`/api/project-upload/history/${f}`)).data.log || []); } catch { setLog(['ما قدرت أجيب السجل.']); } };
  if (!items.length) return null;
  return (
    <section className="card mt-4" aria-labelledby="h-hist">
      <h2 id="h-hist" className="card-title mb-1">آخر مرات الرفع</h2>
      <ul className="rows list-none m-0 p-0">{items.map(i => { const ok = i.status === 'done', bad = i.status === 'failed'; return (
        <li key={i.file}>
          <button type="button" aria-expanded={open === i.file} onClick={() => show(i.file)} className="flex items-start gap-3 w-full py-3 text-start">
            <span className={`dot mt-1.5 ${ok ? 'dot-ok' : bad ? 'dot-bad' : 'dot-warn'}`} />
            <span className="flex-1 min-w-0"><span className="flex flex-wrap items-baseline gap-x-3"><bdi className="text-sm font-semibold">{i.name}</bdi><span className="text-xs text-subtle">{i.kind === 'libraries' && 'تثبيت مكتبات، '}{when(i.started)}</span></span>
              <span className={`block text-xs break-words ${bad ? 'text-bad' : 'text-subtle'}`}>{String(i.last || '').replace(/^[✅❌⏳⚠️ℹ️\s]+/u, '') || (ok ? 'اشتغل' : bad ? 'ما ضبط' : 'ما اكتمل')}</span></span>
            <ChevronDownIcon className={`h-4 w-4 mt-1 text-subtle transition-transform ${open === i.file ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
          {open === i.file && <div className="term mb-3 max-h-72">{log === null ? '…' : log.join('\n')}</div>}
        </li>); })}</ul>
    </section>
  );
};
export default UploadDeployPage;
