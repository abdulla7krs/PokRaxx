import React, { useCallback, useState } from 'react';
import axios from 'axios';
import { ChevronDownIcon, ClockIcon, PencilSquareIcon, PlayIcon, PlusIcon, StopIcon, TrashIcon } from '@heroicons/react/24/outline';
import CronJobEditor from './CronJobEditor';
import PageHeader from './PageHeader';
import Switch from './Switch';
import { sure } from './Ask';
import { useLook } from './Hero';
import { bad, errOf, good, Said } from './project/shared';
import { CronJobRun, CronJobStatus } from '../types/cron';
import { cronText, duration, LOCALE, secs } from '../L';

// @group CronJobsPage : scripts that run by themselves. One line says when, one when next, one how it went the last time.
const day = (t: number) => { const d = Math.round((+new Date(new Date(t).toDateString()) - +new Date(new Date().toDateString())) / 864e5); return d === 0 ? 'اليوم' : d === 1 ? 'بكرة' : d === -1 ? 'أمس' : new Date(t).toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' }); };
export const whenAt = (t: number) => `${day(t)} ${new Date(t).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`;
const took = (ms: number) => secs(Math.max(1, ms / 1000));
const how = (r: CronJobRun): [string, 'ok' | 'bad' | 'warn'] => (r.took === undefined ? ['شغّالة الحين', 'warn'] : r.stopped ? ['انوقفت باليد', 'warn'] : r.error ? [`ما اشتغلت: ${r.error}`, 'bad'] : r.code === 0 ? [`ضبطت، وأخذت ${took(r.took)}`, 'ok'] : r.code == null ? ['انتهت، وما عرفت كيف', 'warn'] : [`ما ضبطت (رمز الخطأ ${r.code})`, 'bad']);
// the server notices the end of a run a moment later: until then it is still going on
const going = (j: CronJobStatus) => j.isRunning || (!!j.runs[0] && j.runs[0].took === undefined);
const TEXT = { ok: 'text-ok', bad: 'text-bad', warn: 'text-warn' };

const Output: React.FC<{ id: string; runs: CronJobRun[]; live: boolean }> = ({ id, runs, live }) => {
  const [text, setText] = useState<string | null>(null), last = runs[0];
  useLook(async () => { setText((await axios.get(`/api/cron-jobs/${id}/log`)).data.data); }, live ? 1500 : 30000);
  if (!last) return <p className="hint m-0 pb-3">ما اشتغلت للحين. جرّبها الحين عشان تتأكد إنها تضبط.</p>;
  return <div className="pb-4">
    <h3 className="text-sm m-0 mb-1.5">وش كتبت في آخر مرة</h3>
    <div className="term max-h-72">{text === null ? '…' : text.trimEnd() || (live ? 'ما كتبت شي للحين.' : 'ما كتبت شي.')}</div>
    {runs.length > 1 && <><h3 className="text-sm m-0 mt-4">المرات اللي قبلها</h3><ul className="rows list-none m-0 p-0">{runs.slice(1).map(r => <li key={r.at} className="py-1.5 text-sm flex flex-wrap justify-between gap-x-4"><span className="text-subtle">{whenAt(r.at)}{r.by === 'hand' && '، باليد'}</span><span className={TEXT[how(r)[1]]}>{how(r)[0]}</span></li>)}</ul></>}
  </div>;
};

const CronJobsPage: React.FC = () => {
  const [jobs, setJobs] = useState<CronJobStatus[] | null>(null), [zone, setZone] = useState(''), [msg, setMsg] = useState<Said | null>(null), [open, setOpen] = useState(''), [edit, setEdit] = useState<CronJobStatus['config'] | 'new' | null>(null);
  const load = useCallback(async () => { const r = await axios.get('/api/cron-jobs/status'); setJobs(r.data.data); setZone(r.data.zone); }, []);
  useLook(async () => { try { await load(); } catch (e) { if (!jobs) { setJobs([]); setMsg(bad(errOf(e))); } throw e; } }, jobs?.some(j => going(j) || (j.nextExecution && +new Date(j.nextExecution) - Date.now() < 12000)) ? 1500 : 10000); // more often while one runs or is about to
  const run = async (f: () => Promise<any>, done?: string) => { setMsg(null); try { await f(); if (done) setMsg(good(done)); } catch (e) { setMsg(bad(errOf(e))); } await load().catch(() => {}); };
  const elsewhere = zone && zone !== Intl.DateTimeFormat().resolvedOptions().timeZone; // the phone is in another time zone than the one who looks
  if (edit) return <CronJobEditor job={edit === 'new' ? undefined : edit} zone={zone} onClose={saved => { setEdit(null); if (saved) { setMsg(good('انحفظت المهمة.')); void load(); } }} />;
  return (
    <div dir="rtl" className="max-w-[60rem]">
      <PageHeader title="مهام مجدولة" subtitle="سكربت يشتغل لحاله في الوقت اللي تحدده، مثل تنظيف كل ليلة أو نسخة كل أسبوع." actions={!!jobs?.length && <button type="button" className="btn-primary" onClick={() => setEdit('new')}><PlusIcon />مهمة جديدة</button>} />
      {msg && <p role="status" className={`note mb-4 note-${msg.tone}`}>{msg.text}</p>}
      {elsewhere && <p className="note mb-4">أوقات المهام تمشي على ساعة الجوال (<bdi>{zone}</bdi>)، والمواعيد المكتوبة هنا على ساعة جهازك.</p>}
      {!jobs ? <p className="note">لحظة…</p> : !jobs.length ? <div className="card text-center !py-10">
        <ClockIcon className="h-9 w-9 mx-auto text-faint" aria-hidden="true" /><p className="m-0 mt-3 font-semibold text-base">ما عندك مهام مجدولة</p><p className="m-0 mt-1 mb-5 text-sm text-subtle">مثل: أعد تشغيل بوت كل يوم الساعة 5 الفجر.</p>
        <button type="button" className="btn-primary" onClick={() => setEdit('new')}><PlusIcon />سوّ أول مهمة</button></div>
        : <ul className="card !py-0 rows list-none m-0">{jobs.map(j => { const { config: c, runs, nextExecution } = j, isRunning = going(j), last = runs.find(r => r.took !== undefined); return (
          <li key={c.id}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4">
              <button type="button" className="keep flex-1 min-w-[15rem] text-start flex items-start gap-3" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? '' : c.id)}>
                <span className={`dot mt-1.5 ${isRunning ? 'dot-warn animate-pulse' : !c.enabled ? '' : last ? `dot-${how(last)[1]}` : 'dot-ok'}`} />
                <span className="flex-1 min-w-0"><span className="block font-head font-semibold text-base">{c.name}</span>
                  {c.description && <span className="block text-sm text-muted">{c.description}</span>}
                  <span className="block text-sm text-muted">{cronText(c.cronExpression)}</span>
                  <span className="block text-xs text-subtle">{!c.enabled ? 'موقّفة، ما تشتغل لحالها' : nextExecution ? `الجاية ${whenAt(+new Date(nextExecution))}، بعد ${duration((+new Date(nextExecution) - Date.now()) / 1000)}` : ''}</span>
                  <span className={`block text-xs ${isRunning ? 'text-warn' : last ? TEXT[how(last)[1]] : 'text-subtle'}`}>{isRunning ? 'شغّالة الحين' : last ? `آخر مرة ${whenAt(last.at)}: ${how(last)[0]}` : 'ما اشتغلت للحين'}</span></span>
                <ChevronDownIcon className={`h-4 w-4 mt-1.5 text-subtle transition-transform ${open === c.id ? 'rotate-180' : ''}`} aria-hidden="true" />
              </button>
              <div className="flex items-center gap-1 ms-auto">
                {isRunning ? <button type="button" className="btn" onClick={() => run(() => axios.post(`/api/cron-jobs/${c.id}/stop`), 'توقفت هذي المرة. موعدها الجاي باقي.')}><StopIcon />وقّفها</button> : <button type="button" className="btn" onClick={() => { setOpen(c.id); void run(() => axios.post(`/api/cron-jobs/${c.id}/start`)); }}><PlayIcon />شغّلها الحين</button>}
                <button type="button" className="btn-icon" aria-label={`تعديل ${c.name}`} title="تعديل" onClick={() => setEdit(c)}><PencilSquareIcon /></button>
                <button type="button" className="btn-icon hover:!text-bad" aria-label={`حذف ${c.name}`} title="حذف" onClick={async () => { if (await sure({ title: `تحذف «${c.name}»؟`, text: 'ما تشتغل مرة ثانية، وينحذف سجلها.', yes: 'احذفها', danger: true })) await run(() => axios.delete(`/api/cron-jobs/${c.id}`), 'انحذفت المهمة.'); }}><TrashIcon /></button>
                <Switch on={c.enabled} label={`تشتغل لحالها: ${c.name}`} onChange={() => run(() => axios.post(`/api/cron-jobs/${c.id}/toggle`))} />
              </div>
            </div>
            {open === c.id && <Output key={runs[0]?.at} id={c.id} runs={runs} live={isRunning} />}
          </li>); })}</ul>}
    </div>
  );
};
export default CronJobsPage;
