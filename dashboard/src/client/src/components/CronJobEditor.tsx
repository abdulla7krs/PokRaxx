import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { ArrowRightIcon, PlusIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { CronJobConfig } from '../types/cron';
import { fromCron, Plan, toCron } from '../utils/schedule';
import { cronText, DAYS } from '../L';
import { errOf } from './project/shared';
import { whenAt } from './CronJobsPage';

// @group CronJobEditor : what it does, when, and how it is called. Anything rarely needed is behind «خيارات أكثر».
const RESTART = /^pm2 restart ([a-z0-9][a-z0-9_-]*)\s*$/i;
const KINDS = [['shell', 'أوامر Shell'], ['node', 'Node.js'], ['python', 'Python']] as const;
const SAMPLE: Record<string, string> = { shell: 'echo "بدأت $(date)"\nls -la /root/apps', node: "console.log('بدأت', new Date().toString());", python: "from datetime import datetime\nprint('بدأت', datetime.now())" };
const PLANS: [Plan['kind'], string][] = [['minutes', 'كل كم دقيقة'], ['hours', 'كل كم ساعة'], ['day', 'كل يوم'], ['week', 'أيام معينة'], ['month', 'كل شهر'], ['own', 'أكتبه بنفسي']];
const pick = (on: boolean) => `btn btn-sm ${on ? '!bg-accent/15 !border-accent/60 !text-accent' : ''}`;
type Does = 'restart' | 'write' | 'file';

const When: React.FC<{ value: string; onChange: (e: string) => void; zone: string }> = ({ value, onChange, zone }) => {
  const [plan, setPlan] = useState<Plan>(() => fromCron(value)), [next, setNext] = useState<{ valid: boolean; error?: string; next?: string[] } | null>(null), time = 'time' in plan ? plan.time : '05:00';
  const set = (p: Plan) => { setPlan(p); onChange(toCron(p)); };
  useEffect(() => { let on = true; const t = setTimeout(() => axios.post('/api/cron-jobs/validate', { expression: value || '-' }).then(r => on && setNext(r.data.data)).catch(() => on && setNext(null)), 250); return () => { on = false; clearTimeout(t); }; }, [value]);
  const start = (kind: Plan['kind']): Plan => (kind === 'minutes' ? { kind, every: 15 } : kind === 'hours' ? { kind, every: 1, minute: 0 } : kind === 'day' ? { kind, time } : kind === 'week' ? { kind, days: [new Date().getDay()], time } : kind === 'month' ? { kind, day: 1, time } : { kind: 'own', text: value });
  const at = (t: string) => <label className="block"><span className="label">الساعة</span><input type="time" required value={t} onChange={e => e.target.value && set({ ...plan, time: e.target.value } as Plan)} /></label>;
  return <fieldset className="border-0 p-0 m-0 min-w-0">
    <legend className="card-title mb-3">متى تشتغل</legend>
    <div className="flex flex-wrap gap-2 mb-4">{PLANS.map(([k, l]) => <button key={k} type="button" aria-pressed={plan.kind === k} className={pick(plan.kind === k)} onClick={() => plan.kind !== k && set(start(k))}>{l}</button>)}</div>
    <div className="flex flex-wrap items-end gap-4">
      {plan.kind === 'minutes' && <label className="block"><span className="label">كل كم دقيقة</span><select value={plan.every} onChange={e => set({ ...plan, every: +e.target.value })}>{[...new Set([1, 5, 10, 15, 20, 30, plan.every])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{n}</option>)}</select></label>}
      {plan.kind === 'hours' && <><label className="block"><span className="label">كل كم ساعة</span><select value={plan.every} onChange={e => set({ ...plan, every: +e.target.value })}>{[...new Set([1, 2, 3, 4, 6, 8, 12, plan.every])].sort((a, b) => a - b).map(n => <option key={n} value={n}>{n}</option>)}</select></label>
        <label className="block"><span className="label">عند الدقيقة</span><input type="number" min={0} max={59} className="!w-24" value={plan.minute} onChange={e => set({ ...plan, minute: Math.min(59, Math.max(0, +e.target.value || 0)) })} /></label></>}
      {plan.kind === 'week' && <div role="group" aria-label="الأيام" className="flex flex-wrap gap-2 w-full">{DAYS.map((d, i) => { const on = plan.days.includes(i); return <button key={d} type="button" aria-pressed={on} className={pick(on)} onClick={() => { const days = on ? plan.days.filter(x => x !== i) : [...plan.days, i]; if (days.length) set({ ...plan, days }); }}>{d}</button>; })}</div>}
      {plan.kind === 'month' && <label className="block"><span className="label">يوم كم من الشهر</span><input type="number" min={1} max={31} className="!w-24" value={plan.day} onChange={e => set({ ...plan, day: Math.min(31, Math.max(1, +e.target.value || 1)) })} /></label>}
      {'time' in plan && at(plan.time)}
      {plan.kind === 'own' && <label className="block w-full max-w-sm"><span className="label">خمس خانات: دقيقة، ساعة، يوم الشهر، الشهر، يوم الأسبوع</span><input dir="ltr" required className="w-full" value={plan.text} onChange={e => set({ kind: 'own', text: e.target.value })} placeholder="0 5 * * *" /></label>}
    </div>
    {plan.kind === 'month' && plan.day > 28 && <p className="hint m-0 mt-2">الشهور اللي ما فيها يوم {plan.day} تنفوت.</p>}
    <div className="note mt-4" aria-live="polite">{next && !next.valid ? <span className="text-bad">الموعد مو مكتوب صح.</span> : <><span className="text-ink font-semibold">{cronText(value)}</span>{!!next?.next?.length && <span className="block text-xs mt-0.5">المواعيد الجاية: {next.next.map(n => whenAt(+new Date(n))).join('، ثم ')}</span>}{zone && zone !== Intl.DateTimeFormat().resolvedOptions().timeZone && <span className="block text-xs">تختار الوقت بساعة الجوال، والمواعيد الجاية مكتوبة بساعة جهازك.</span>}</>}</div>
  </fieldset>;
};

const CronJobEditor: React.FC<{ job?: CronJobConfig; zone: string; onClose: (saved?: boolean) => void }> = ({ job, zone, onClose }) => {
  const again = job?.scriptMode === 'inline' && job.scriptType === 'shell' ? RESTART.exec(job.inlineScript || '')?.[1] : undefined;
  const [f, setF] = useState(() => ({ name: job?.name ?? '', description: job?.description ?? '', does: (job ? (again ? 'restart' : job.scriptMode === 'file' ? 'file' : 'write') : 'restart') as Does, project: again ?? '', type: job?.scriptType ?? 'shell', script: again ? '' : job?.inlineScript ?? '', path: job?.scriptPath ?? '', cron: job?.cronExpression ?? '0 5 * * *', args: (job?.args ?? []).join('\n'), env: Object.entries(job?.env ?? {}), cwd: job?.cwd ?? '' }));
  const [projects, setProjects] = useState<string[]>([]), [more, setMore] = useState(!!(job?.description || job?.args?.length || job?.cwd || Object.keys(job?.env ?? {}).length)), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const set = (x: Partial<typeof f>) => setF(o => ({ ...o, ...x }));
  useEffect(() => { axios.get('/api/projects').then(r => { const n = r.data.apps.filter((a: any) => a.status !== 'not-running').map((a: any) => a.name); setProjects(n); setF(o => ({ ...o, project: o.project || n[0] || '' })); }).catch(() => {}); }, []);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('');
    const restart = f.does === 'restart', body = {
      name: f.name.trim() || (restart ? `إعادة تشغيل ${f.project}` : ''), description: f.description.trim(), cronExpression: f.cron, scriptType: restart ? 'shell' : f.type, scriptMode: f.does === 'file' ? 'file' : 'inline',
      scriptPath: f.does === 'file' ? f.path.trim() : '', inlineScript: restart ? `pm2 restart ${f.project}` : f.does === 'write' ? f.script : '',
      args: restart ? [] : f.args.split('\n').map(x => x.trim()).filter(Boolean), env: restart ? {} : Object.fromEntries(f.env.map(([k, v]) => [k.trim(), v]).filter(([k]) => k)), cwd: restart ? '' : f.cwd.trim(),
    };
    try { if (job) await axios.put(`/api/cron-jobs/${job.id}`, body); else await axios.post('/api/cron-jobs', body); onClose(true); } catch (x) { setErr(errOf(x)); setBusy(false); }
  };
  const area = 'w-full font-code text-sm leading-relaxed !bg-term !text-term-ink';
  return (
    <form dir="rtl" className="max-w-[52rem] space-y-4" onSubmit={save}>
      <header><button type="button" className="keep inline-flex items-center gap-1.5 -ms-1 py-1 px-1 mb-1 text-sm text-subtle hover:text-ink" onClick={() => onClose()}><ArrowRightIcon className="h-4 w-4" aria-hidden="true" />مهام مجدولة</button><h1 className="text-2xl leading-snug m-0">{job ? 'تعديل المهمة' : 'مهمة جديدة'}</h1></header>
      <section className="card">
        <h2 className="card-title mb-3">وش تسوي</h2>
        <div className="flex flex-wrap gap-2 mb-4">{([['restart', 'تعيد تشغيل مشروع'], ['write', 'سكربت أكتبه'], ['file', 'ملف موجود في السيرفر']] as [Does, string][]).map(([k, l]) => <button key={k} type="button" aria-pressed={f.does === k} className={pick(f.does === k)} onClick={() => set({ does: k })}>{l}</button>)}</div>
        {f.does === 'restart' ? (projects.length || f.project ? <label className="block max-w-sm"><span className="label">المشروع</span><select required className="w-full" value={f.project} onChange={e => set({ project: e.target.value })}>{[...new Set([...projects, ...(f.project ? [f.project] : [])])].map(p => <option key={p}>{p}</option>)}</select><span className="hint block mt-1.5">يغيب ثواني ويرجع يشتغل.</span></label> : <p className="hint m-0">ما في مشاريع شغّالة الحين.</p>)
          : <div className="space-y-4">
            <div className="flex flex-wrap gap-2" role="group" aria-label="لغة السكربت">{KINDS.map(([k, l]) => <button key={k} type="button" aria-pressed={f.type === k} className={pick(f.type === k)} onClick={() => set({ type: k })}>{l}</button>)}</div>
            {f.does === 'write' ? <label className="block"><span className="label">السكربت</span><textarea dir="ltr" required rows={9} spellCheck={false} autoCapitalize="off" className={area} value={f.script} onChange={e => set({ script: e.target.value })} placeholder={SAMPLE[f.type] ?? ''} /></label>
              : <label className="block"><span className="label">مكان الملف</span><input dir="ltr" required className="w-full" value={f.path} onChange={e => { const x = e.target.value, by = /\.(c|m)?js$/.test(x) ? 'node' : /\.py$/.test(x) ? 'python' : /\.sh$/.test(x) ? 'shell' : f.type; set({ path: x, type: by }); }} placeholder="/root/scripts/backup.sh" /></label>}
          </div>}
      </section>
      <section className="card"><When value={f.cron} onChange={cron => set({ cron })} zone={zone} /></section>
      <section className="card">
        <label className="block max-w-md"><span className="label">اسم المهمة</span><input className="w-full" required={f.does !== 'restart'} value={f.name} onChange={e => set({ name: e.target.value })} placeholder={f.does === 'restart' && f.project ? `إعادة تشغيل ${f.project}` : 'مثل: تنظيف كل ليلة'} /></label>
        <button type="button" aria-expanded={more} className="keep mt-4 text-sm text-accent underline underline-offset-4" onClick={() => setMore(!more)}>{more ? 'خيارات أقل' : 'خيارات أكثر'}</button>
        {more && <div className="mt-4 space-y-4">
          <label className="block"><span className="label">ملاحظة لك</span><input className="w-full" value={f.description} onChange={e => set({ description: e.target.value })} /></label>
          {f.does !== 'restart' && <>
            <label className="block"><span className="label">يشتغل من داخل مجلد (فاضي يعني المجلد الرئيسي)</span><input dir="ltr" className="w-full" value={f.cwd} onChange={e => set({ cwd: e.target.value })} placeholder="/root/apps/my-bot" /></label>
            <label className="block"><span className="label">كلمات تنعطى للسكربت، كل وحدة في سطر</span><textarea dir="ltr" rows={2} className={area} value={f.args} onChange={e => set({ args: e.target.value })} /></label>
            <div><span className="label">متغيرات خاصة فيه</span>{f.env.map(([k, v], i) => <div key={i} className="flex gap-2 mb-2"><input dir="ltr" aria-label="اسم المتغير" className="w-2/5" value={k} onChange={e => set({ env: f.env.map((x, n) => (n === i ? [e.target.value, x[1]] : x)) as any })} placeholder="NAME" /><input dir="ltr" aria-label={`قيمة ${k}`} className="flex-1" value={v} onChange={e => set({ env: f.env.map((x, n) => (n === i ? [x[0], e.target.value] : x)) as any })} /><button type="button" className="btn-icon" aria-label={`حذف ${k}`} onClick={() => set({ env: f.env.filter((_, n) => n !== i) })}><XMarkIcon /></button></div>)}
              <button type="button" className="btn btn-sm" onClick={() => set({ env: [...f.env, ['', '']] })}><PlusIcon />متغير</button></div>
          </>}
        </div>}
      </section>
      {err && <p role="alert" className="note note-bad">{err}</p>}
      <div className="flex gap-2"><button type="submit" className="btn-primary" disabled={busy || (f.does === 'restart' && !f.project)}>{busy ? 'لحظة…' : 'حفظ'}</button><button type="button" className="btn" onClick={() => onClose()}>إلغاء</button></div>
      {!job && <p className="hint m-0">ما تشتغل الحين، تنتظر موعدها. تقدر تجرّبها من القائمة بعد الحفظ.</p>}
    </form>
  );
};
export default CronJobEditor;
