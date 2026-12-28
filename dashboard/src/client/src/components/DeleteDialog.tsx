import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { CheckCircleIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import Sheet from './Sheet';
import { size } from '../L';

// @group DeleteDialog : the one window behind every delete button. A project: everything that will go, with its size, what stays because
// it was never on the phone, and its name to type. Then the steps while it happens, and what a second look found afterwards.
// A program that is not a project only leaves the list, and the window says where its files stay.
export interface DeleteTarget { project?: string; program?: { id: number; name: string } }
interface Props { target: DeleteTarget; guest?: boolean; onClose: () => void; onGone: () => void }
const errOf = (e: any) => e?.response?.data?.error || (e?.response ? 'ما ضبط، جرّب مرة ثانية' : 'انقطع الاتصال بالسيرفر');
const bigger = (b: number) => (b >= 1048576 ? size(b, b >= 104857600 ? 0 : 1) : b >= 1024 ? size(b, 0) : 'أقل من كيلو');

const DeleteDialog: React.FC<Props> = ({ target, guest, onClose, onGone }) => {
  const base = guest ? '/api/guest/p' : '/api/projects', jobs = guest ? '/api/guest/removals' : '/api/projects/removals';
  const [name, setName] = useState(target.project || ''); const [other, setOther] = useState<any>(null); // other = a program or a scheduled job
  const [plan, setPlan] = useState<any>(null); const [typed, setTyped] = useState(''); const [err, setErr] = useState('');
  const [job, setJob] = useState<any>(null); const [gone, setGone] = useState(false); const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const busy = job?.status === 'running';

  useEffect(() => { // a click in the list of programs: is it a project?
    if (target.project || !target.program) return;
    axios.get(`/api/process/${target.program.id}/removal`).then(r => { if (!alive.current) return; if (r.data.kind === 'project') setName(r.data.project); else setOther(r.data); }).catch(e => alive.current && setErr(errOf(e)));
  }, [target]);
  const load = useCallback(async () => {
    try { const r = await axios.get(`${base}/${name}/removal`); if (alive.current) { setPlan(r.data); setErr(''); } return !!r.data.measured; } catch (e) { if (alive.current) setErr(errOf(e)); return true; }
  }, [base, name]);
  useEffect(() => { // the sizes of big folders arrive a little later
    if (!name) return; let t: any, on = true;
    const again = async () => { if (!on) return; if (!await load() && on) t = setTimeout(again, 1500); }; void again();
    return () => { on = false; clearTimeout(t); };
  }, [name, load]);
  const close = () => { if (busy) return; if (gone) onGone(); onClose(); };

  const follow = async (id: string) => {
    for (let miss = 0; alive.current;) {
      await new Promise(r => setTimeout(r, 700));
      try { const j = (await axios.get(`${jobs}/${id}`)).data; if (!alive.current) return; miss = 0; setJob(j); if (j.status !== 'running') { if (j.status === 'done') setGone(true); return; } }
      catch (e: any) {
        if (!alive.current) return;
        // in the portal the permission goes together with the project, so "not allowed any more" means it is gone
        if (guest && [401, 403].includes(e?.response?.status)) { setJob((j: any) => ({ ...j, status: 'done', result: { ok: true, removed: [], left: [], freed: 0 } })); setGone(true); return; }
        if (e?.response?.status === 404 || ++miss > 40) { setJob(null); setErr('الداشبورد أعاد تشغيل نفسه في النص. الحذف يكمل لحاله، حدّث الصفحة بعد شوي وتأكد'); return; }
      }
    }
  };
  const start = async () => {
    setErr('');
    try { const r = await axios.delete(`${base}/${name}`, { data: { confirm: typed.trim() } }); setJob(r.data); void follow(r.data.id); } catch (e) { setErr(errOf(e)); }
  };
  const removeOther = async () => {
    setErr(''); setJob({ status: 'running', steps: [], step: 0 });
    try { await axios.post(`/api/process/${target.program?.id}/delete`); if (alive.current) { setGone(true); setJob({ status: 'done', steps: [], step: 0, other: true }); } } catch (e) { if (alive.current) { setJob(null); setErr(errOf(e)); } }
  };

  const row = 'flex items-baseline justify-between gap-3 py-2 text-sm';
  const res = job?.result, title = other ? (other.kind === 'job' ? 'حذف المهمة' : 'إزالة') : 'حذف المشروع';
  const list = (items: string[], state: 'ok' | 'warn') => <ul className="list-none m-0 mb-3 p-0 space-y-1.5 text-sm">{items.map(x => <li key={x} className="flex items-start gap-2">{state === 'ok' ? <CheckCircleIcon className="h-5 w-5 shrink-0 text-ok" aria-hidden="true" /> : <ExclamationTriangleIcon className="h-5 w-5 shrink-0 text-warn" aria-hidden="true" />}<span>{x}</span></li>)}</ul>;
  return (
    <Sheet label={title} title={<>{title} <bdi>{other?.name || name || target.program?.name}</bdi></>} busy={busy} onClose={close}>
        {!job && name && <>
          {!plan && !err && <p className="hint py-3 m-0">أجهّز القائمة…</p>}
          {plan && <>
            <p className="m-0 mb-1 text-sm text-bad font-semibold">كل هذا بينحذف من الجوال نهائياً، وما في طريقة ترجّعه:</p>
            <ul className="rows list-none m-0 mb-4 p-0">
              {plan.items.map((i: any) => <li key={i.key} className={row}><span className="min-w-0">{i.label}{i.count > 1 && i.key !== 'logs' && <span className="text-subtle"> ({i.count})</span>}</span>
                <span className="text-xs text-subtle whitespace-nowrap">{['folder', 'versions', 'home', 'logs', 'temp'].includes(i.key) ? (i.size == null ? 'أحسب…' : bigger(i.size)) : ''}</span></li>)}
              <li className={`${row} font-semibold`}><span>المجموع</span><span className="whitespace-nowrap">{plan.measured ? bigger(plan.total) : 'أحسب الحجم…'}</span></li>
            </ul>
            {plan.warnings.map((w: string) => <p key={w} className="note note-warn mb-3">{w}</p>)}
            {plan.kept.length > 0 && <div className="note mb-3"><p className="m-0 mb-1 text-ink font-semibold">هذا ما ينحذف من هنا:</p><ul className="m-0 ps-5 space-y-1">{plan.kept.map((k: string) => <li key={k}>{k}</li>)}</ul></div>}
            {plan.blocked ? <p role="alert" className="note note-warn mb-3">{plan.blocked}</p> : <label className="block mb-4"><span className="label">للتأكيد اكتب اسم المشروع: <bdi className="text-ink font-semibold">{name}</bdi></span>
              <input dir="ltr" autoFocus autoComplete="off" autoCapitalize="none" spellCheck={false} value={typed} onChange={e => setTyped(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && typed.trim() === name) void start(); }} className="w-full" /></label>}
          </>}
          {err && <p role="alert" className="note note-bad mb-3">{err}</p>}
          <div className="flex gap-2"><button type="button" className="btn-danger-solid flex-1" disabled={!plan || !!plan.blocked || typed.trim() !== name} onClick={start}>احذف كل شي</button><button type="button" className="btn flex-1" onClick={close}>إلغاء</button></div>
        </>}

        {!job && !name && <>
          {!other && !err && <p className="hint py-3 m-0">أشوف هذا البرنامج…</p>}
          {other?.kind === 'program' && <div className="text-sm mb-4"><p className="m-0">هذا برنامج مو مشروع، فبيوقف وينشال من القائمة بس.</p><p className="m-0 mt-2 mb-2 text-warn">ملفاته ما تنحذف. تبقى مكانها في:</p><p dir="ltr" className="path m-0 break-all">{other.where}</p></div>}
          {other?.kind === 'job' && <p className="text-sm m-0 mb-4">هذي مهمة مجدولة. بتنحذف هي وموعدها، وما بتشتغل مرة ثانية.</p>}
          {err && <p role="alert" className="note note-bad mb-3">{err}</p>}
          <div className="flex gap-2"><button type="button" className="btn-danger-solid flex-1" disabled={!other} onClick={removeOther}>{other?.kind === 'job' ? 'احذف المهمة' : 'شيله من القائمة'}</button><button type="button" className="btn flex-1" onClick={close}>إلغاء</button></div>
        </>}

        {job && <div aria-live="polite">
          {busy && <ol className="list-none m-0 p-0 py-2 space-y-2.5 text-sm">{(job.steps.length ? job.steps : ['أوقفه وأشيله']).map((s: string, i: number) => <li key={s} className={`flex items-center gap-2.5 ${i < job.step ? 'text-muted' : i === job.step ? 'text-ink font-semibold' : 'text-faint'}`}>{i < job.step ? <CheckCircleIcon className="h-5 w-5 shrink-0 text-ok" aria-label="تم" /> : <span className="h-5 w-5 shrink-0 flex items-center justify-center"><span className={`dot ${i === job.step ? 'dot-warn animate-pulse' : ''}`} /></span>}{s}</li>)}</ol>}
          {busy && <p className="hint m-0 mt-2">ممكن ياخذ دقيقة لو ملفاته كثيرة. خلك في الصفحة لين يخلص.</p>}
          {job.status === 'done' && <><p role="status" className="m-0 mb-3 text-ok font-semibold">{job.other ? 'تم. انشال من القائمة' : 'تم. انحذف كل شي، وتأكدت إن ما بقى منه شي'}</p>
            {res?.removed.length > 0 && list(res.removed, 'ok')}
            {res?.freed > 1048576 && <p className="text-sm m-0 mb-2">رجع لك من التخزين {bigger(res.freed)}.</p>}</>}
          {job.status === 'failed' && <><p role="alert" className="m-0 mb-3 text-bad font-semibold">{res ? 'انحذف أغلبه، بس بقت أشياء:' : 'ما انحذف'}</p>
            {res ? list(res.left, 'warn') : <p className="text-sm m-0 mb-3">{job.error}</p>}</>}
          {!busy && <div className="flex gap-2 mt-4">{job.status === 'failed' && !res && <button type="button" className="btn-primary" onClick={() => { setJob(null); void load(); }}>جرّب مرة ثانية</button>}<button type="button" className="btn" onClick={() => { if (res) onGone(); else if (gone) onGone(); onClose(); }}>إغلاق</button></div>}
        </div>}
    </Sheet>
  );
};
export default DeleteDialog;
