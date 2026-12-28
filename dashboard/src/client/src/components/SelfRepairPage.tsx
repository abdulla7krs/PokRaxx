import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { CheckCircleIcon, ChevronDownIcon, ExclamationCircleIcon, ExclamationTriangleIcon, MinusCircleIcon, WrenchScrewdriverIcon } from '@heroicons/react/24/outline';
import PageHeader from './PageHeader';
import Switch from './Switch';
import { secs as words, size } from '../L';

// @group SelfRepairPage : «الإصلاح الذاتي»: one button, the steps while it works, a short report afterwards, and the nightly check.
// At the end the dashboard restarts itself; this page waits for it and then shows the finished report.
type State = 'wait' | 'run' | 'ok' | 'warn' | 'bad' | 'skip';
interface Step { key: string; label: string; state: State; note?: string }
interface Report {
  id: string; kind: 'full' | 'daily' | 'pressure'; started: number; ended?: number; ok?: boolean; why?: string; steps: Step[];
  found: string[]; fixed: string[]; left: string[]; notes: string[]; cleaned: { label: string; bytes: number }[]; freed: number; checked: number;
  projects: { name: string; ok: boolean; downMs: number; tries: number; why?: string; skipped?: string; site?: string; wasDown?: boolean; unsure?: boolean; held?: boolean }[];
  services: { name: string; label: string; ok: boolean; downMs: number; note?: string }[]; sites: { host: string; downMs: number }[]; dashboardMs?: number; memBefore?: number; memAfter?: number;
}
interface View { auto: boolean; run: Report | null; last: Report | null; lastAuto: Report | null; busy: string | null; next: number | null; zone: string; projects: string[] }

const Mark: React.FC<{ state: State }> = ({ state }) => (state === 'ok' ? <CheckCircleIcon className="h-5 w-5 text-ok" aria-label="تم" /> : state === 'warn' ? <ExclamationTriangleIcon className="h-5 w-5 text-warn" aria-label="انتبه" /> : state === 'bad' ? <ExclamationCircleIcon className="h-5 w-5 text-bad" aria-label="ما ضبط" />
  : state === 'skip' ? <MinusCircleIcon className="h-5 w-5 text-faint" aria-label="ما احتاج" /> : <span className="h-5 w-5 flex items-center justify-center"><span className={`dot ${state === 'run' ? 'dot-warn animate-pulse' : ''}`} /></span>);
const errOf = (e: any) => e?.response?.data?.error || 'انقطع الاتصال بالسيرفر';
export function secs(ms: number): string {
  const s = Math.round(ms / 1000); return s >= 60 && s < 100 ? `${s} ثانية` : words(s < 60 ? s : Math.round(s / 60) * 60);
}
const when = (t: number, zone?: string) => { try { return new Date(t).toLocaleString('ar-OM-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', ...(zone ? { timeZone: zone } : {}) }); } catch { return new Date(t).toLocaleString('ar-OM-u-nu-latn'); } };
const List: React.FC<{ title: string; items: string[]; state: State }> = ({ title, items, state }) => (items.length ? <div className="mt-4"><h3 className="text-sm m-0 mb-1.5">{title}</h3><ul className="list-none m-0 p-0 space-y-1.5 text-sm">{items.map(x => <li key={x} className="flex items-start gap-2"><span className="shrink-0 mt-0.5"><Mark state={state} /></span><span>{x}</span></li>)}</ul></div> : null);

// the report in the owner's words: first whether something needs him, then what happened
export const RepairReport: React.FC<{ r: Report }> = ({ r }) => {
  const back = r.projects.filter(p => p.ok && !p.skipped && !p.unsure), longest = back.filter(p => !p.wasDown).reduce((a, p) => (p.downMs > a ? p.downMs : a), 0), sitesDown = r.sites.filter(s => s.downMs > 0), broken = r.services.filter(s => !s.ok);
  const said: (string | false)[] = [
    r.kind === 'full' && r.sites.length > 0 && (sitesDown.length ? sitesDown.map(s => `${s.host} انقطع ${secs(s.downMs)}`).join('، ') : `المواقع العامة ما انقطعت وأنا أبدّل النفق (${r.sites.map(s => s.host).join('، ')})`),
    r.kind === 'full' && r.services.length > 0 && `${broken.length ? `برامج النظام: ما رجع ${broken.map(s => s.label).join('، ')}` : 'برامج النظام رجعت كلها'}${r.dashboardMs != null ? `. لوحة التحكم غابت ${secs(r.dashboardMs)}` : ''}`,
    r.freed > 1048576 ? `نظّفت ${size(r.freed, r.freed > 104857600 ? 0 : 1)}${r.cleaned.length ? `: ${r.cleaned.filter(c => c.bytes > 1048576).map(c => `${c.label} ${size(c.bytes, 0)}`).join('، ')}` : ''}` : 'ما كان في شي يستاهل التنظيف',
    r.memBefore != null && r.memAfter != null && r.kind === 'full' && `الذاكرة كانت ${r.memBefore}% وصارت ${r.memAfter}%`, ...r.notes,
  ];
  return <div>
    <p className={`m-0 flex items-center gap-2 font-head font-semibold text-lg ${r.ok ? 'text-ok' : 'text-warn'}`}>{r.ok ? <CheckCircleIcon className="h-6 w-6 shrink-0" aria-hidden="true" /> : <ExclamationTriangleIcon className="h-6 w-6 shrink-0" aria-hidden="true" />}
      {r.ok ? (r.found.length ? 'خلص، لقيت مشاكل وصلّحتها' : r.kind === 'full' ? 'خلص، وكل شي رجع يشتغل' : 'كل شي سليم') : 'خلص، بس في شي يحتاجك'}</p>
    <p className="hint m-0">{when(r.started)}{r.ended ? `، وأخذ ${secs(r.ended - r.started)}` : ''}{r.why ? `. ${r.why}` : ''}</p>
    <List title="يحتاجك" state="bad" items={r.left} />
    <List title="صلّحت" state="ok" items={r.fixed} />
    {r.projects.length > 0 && <div className="mt-4"><h3 className="text-sm m-0">المشاريع{longest > 0 && back.length > 1 ? ` (أطول غياب ${secs(longest)})` : ''}</h3>
      <ul className="rows list-none m-0 p-0">{r.projects.map(p => <li key={p.name} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2.5 text-sm"><Link to={`/projects/${p.name}`} className="keep min-w-0 break-all text-ink font-medium underline-offset-4 hover:underline"><bdi>{p.name}</bdi></Link>
        <span className={p.ok ? 'text-subtle' : 'text-bad'}>{p.skipped || (p.ok ? (p.unsure ? 'اشتغل، بس ما قال إنه اتصل' : p.wasDown ? 'كان واقف ورجع يشتغل' : `غاب ${secs(p.downMs)} ورجع${p.tries > 1 ? ' من ثاني محاولة' : ''}${p.held ? '، وزوار موقعه انتظروا بدون خطأ' : ''}`) : `ما رجع: ${p.why}`)}</span></li>)}</ul></div>}
    <ul className="m-0 mt-3 ps-5 text-sm text-muted space-y-1">{said.filter((x): x is string => !!x).map(x => <li key={x}>{x}</li>)}</ul>
  </div>;
};

const SelfRepairPage: React.FC = () => {
  const [v, setV] = useState<View | null>(null); const [away, setAway] = useState(false); const [err, setErr] = useState(''); const [ask, setAsk] = useState(false); const [open, setOpen] = useState(false);
  const last = useRef<View | null>(null); const [fresh, setFresh] = useState(''); // fresh = the run somebody watched here
  const load = useCallback(async () => {
    try { const r = await axios.get('/api/self-repair', { timeout: 8000 }); if (r.data?.projects) { const before = last.current?.run; if (before && !r.data.run) setFresh(before.id); last.current = r.data; setV(r.data); setAway(false); } } catch (e: any) { if (e?.response?.status !== 401) setAway(true); }
  }, []);
  const running = !!v?.run;
  useEffect(() => { let on = true, t: any; const go = async () => { await load(); if (on) t = setTimeout(go, last.current?.run ? 1000 : 15000); }; void go(); return () => { on = false; clearTimeout(t); }; }, [load, running]);
  const start = async () => { setAsk(false); setErr(''); try { await axios.post('/api/self-repair/run'); await load(); } catch (e) { setErr(errOf(e)); void load(); } };
  const toggle = async () => { if (!v) return; const on = !v.auto; setV({ ...v, auto: on }); try { await axios.put('/api/self-repair/auto', { on }); } catch (e) { setErr(errOf(e)); } void load(); };
  const run = v?.run, done = run ? run.steps.filter(s => !['wait', 'run'].includes(s.state)).length : 0, atSelf = run?.steps.find(s => s.key === 'dashboard')?.state === 'run';
  const part = run ? Math.round(100 * done / Math.max(1, run.steps.length)) : 0;
  return (
    <div dir="rtl" className="max-w-[52rem]">
      <PageHeader title="الإصلاح الذاتي" subtitle="إذا علّق شي أو ثقل السيرفر أو امتلى، يرجّع كل شي مثل ما كان." />
      {!v && <p className="note">{away ? 'ما قدرت أوصل للسيرفر، أحاول من جديد…' : 'لحظة…'}</p>}
      {v && !run && <section className="card" aria-label="إصلاح الحين">
        <p className="m-0 text-sm text-muted max-w-[42rem]">يفحص ملفات السيرفر، وينظّف المخلفات، ويعيد تشغيل مشاريعك وحدة ورا وحدة. كل مشروع يغيب ثواني ويرجع، وما يلمس اللي بعده لين يتأكد إنه رجع.</p>
        {v.busy ? <p role="status" className="note note-warn m-0 mt-4">{v.busy}. الزر يفتح أول ما يخلص.</p> : !ask ? <button type="button" onClick={() => setAsk(true)} className="btn-primary mt-4"><WrenchScrewdriverIcon />صلّح الحين</button>
          : <div className="note m-0 mt-4 !p-4">
            <p className="m-0 mb-3 text-ink">{v.projects.length ? <>بعيد تشغيل: {v.projects.map((p, i) => <React.Fragment key={p}>{i > 0 && '، '}<bdi>{p}</bdi></React.Fragment>)}، وبرامج النظام، وفي الآخر هذي اللوحة نفسها.</> : 'بعيد تشغيل برامج النظام، وفي الآخر هذي اللوحة نفسها.'} ياخذ كم دقيقة، وتقدر تطلع من الصفحة وترجع لها.</p>
            <div className="flex gap-2"><button type="button" onClick={start} className="btn-primary">ابدأ</button><button type="button" onClick={() => setAsk(false)} className="btn">إلغاء</button></div></div>}
        {err && <p role="alert" className="note note-bad m-0 mt-3">{err}</p>}
      </section>}

      {run && <section className="card" aria-live="polite">
        <div className="flex items-baseline justify-between gap-3"><h2 className="card-title">{run.kind === 'full' ? 'جالس أصلّح' : 'فحص تلقائي شغّال الحين'}</h2><span className="text-sm text-subtle tabular-nums">{done} من {run.steps.length}</span></div>
        <div className="h-2.5 rounded-full bg-raise overflow-hidden my-3"><div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${Math.max(3, part)}%` }} /></div>
        {(away || atSelf) && <p role="status" className="note note-warn m-0 mb-3">{atSelf ? 'لوحة التحكم تعيد تشغيل نفسها. خلك هنا، الصفحة ترجع لحالها وتعطيك النتيجة.' : 'انقطع الاتصال باللوحة، أحاول من جديد…'}</p>}
        <ol className="list-none m-0 p-0 space-y-2 text-sm">{run.steps.map(s => <li key={s.key} className={`flex items-start gap-2.5 ${s.state === 'wait' ? 'text-faint' : s.state === 'run' ? 'text-ink font-semibold' : s.state === 'bad' ? 'text-bad' : 'text-muted'}`}><Mark state={s.state} /><span>{s.label}{s.note && <span className="block text-xs text-subtle font-normal">{s.note}</span>}</span></li>)}</ol>
        <p className="hint m-0 mt-4">لين يخلص، ما تقدر ترفع مشروع أو توقف شي أو تحذفه.</p>
      </section>}

      {v && !run && v.last && <section className={`card mt-4 ${fresh === v.last.id ? '!border-accent' : ''}`}><h2 className="text-sm text-subtle font-semibold m-0 mb-2">{fresh === v.last.id ? 'النتيجة' : 'آخر إصلاح'}</h2><RepairReport r={v.last} /></section>}

      {v && <section className="card mt-4" aria-labelledby="auto-label">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0"><h2 className="card-title" id="auto-label">الفحص التلقائي</h2><p className="hint m-0 mt-1">كل ليلة الساعة 4:20، وكل ما قربت الذاكرة أو التخزين يمتلي: يفحص، ويصلّح الخربان، وينظّف. المشاريع السليمة ما يلمسها.</p></div>
          <Switch on={v.auto} onChange={toggle} labelledBy="auto-label" />
        </div>
        <p className="m-0 mt-3 text-sm text-muted">{v.auto && v.next ? `الفحص الجاي: ${when(v.next, v.zone)}` : 'الفحص التلقائي موقّف'}</p>
        {v.lastAuto && <div className="mt-3 pt-3 border-t border-line">
          <button type="button" className="keep flex items-center gap-2 w-full text-sm text-start" aria-expanded={open} onClick={() => setOpen(!open)}><Mark state={v.lastAuto.ok ? 'ok' : 'warn'} /><span className="flex-1">آخر فحص تلقائي: {when(v.lastAuto.started, v.zone)}</span><ChevronDownIcon className={`h-4 w-4 text-subtle transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" /></button>
          {(open || !v.lastAuto.ok) && <div className="mt-4"><RepairReport r={v.lastAuto} /></div>}
        </div>}
      </section>}
    </div>
  );
};
export default SelfRepairPage;
