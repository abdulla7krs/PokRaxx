import React, { useContext, useRef, useState } from 'react';
import axios from 'axios';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowDownTrayIcon, ArrowUpTrayIcon, TrashIcon } from '@heroicons/react/24/outline';
import DeleteDialog from '../DeleteDialog';
import { sure } from '../Ask';
import { CanCtx, errOf, IS_GUEST, LIMITS, memLimit, PAPI, Said, bad, good, saveAs } from './shared';

// guest-only: upload a new zip version of this one project
const GuestDeploy: React.FC<{ name: string; reload: () => void }> = ({ name, reload }) => {
  const [log, setLog] = useState<string[]>([]), [st, setSt] = useState(''), pick = useRef<HTMLInputElement>(null);
  const go = async (f?: File | null) => {
    if (!f || !(await sure({ title: 'ترفع نسخة جديدة؟', text: `${f.name} بيصير النسخة الجديدة من ${name}. النسخة الحالية تنحفظ وتقدر ترجع لها.`, yes: 'ارفعها' }))) return;
    setLog([]); setSt('running');
    try {
      const r = await axios.post(`/api/guest/deploy/${name}`, f, { headers: { 'Content-Type': 'application/zip' }, maxBodyLength: Infinity });
      for (let from = 0; ;) { await new Promise(res => setTimeout(res, 2000)); const j = await axios.get(`/api/guest/deploy/${name}/jobs/${r.data.id}?from=${from}`); from = j.data.total; if (j.data.log.length) setLog(l => [...l, ...j.data.log]); if (j.data.status !== 'running') { setSt(j.data.status); reload(); break; } }
    } catch (e) { setSt('failed'); setLog(l => [...l, errOf(e)]); }
  };
  return <section className="card"><h2 className="card-title mb-3">نسخة جديدة</h2>
    <button type="button" className="btn-primary" disabled={st === 'running'} onClick={() => pick.current?.click()}><ArrowUpTrayIcon />{st === 'running' ? 'يرفع وينشر…' : 'اختر ملف zip'}</button>
    <input ref={pick} type="file" accept=".zip" className="hidden" onChange={e => { void go(e.target.files?.[0]); e.target.value = ''; }} />
    {log.length > 0 && <div className="term mt-3 max-h-64">{log.join('\n')}</div>}
    {st === 'done' && <p className="note note-ok m-0 mt-3">النسخة الجديدة شغّالة.</p>}{st === 'failed' && <p className="note note-bad m-0 mt-3">ما ضبط النشر. السبب في آخر السجل.</p>}
  </section>;
};

const MemoryLimit: React.FC<{ value: string; onChange: (v: string) => void }> = ({ value, onChange }) => (
  <label className="block"><span className="label">حد الرام</span><select className="w-full" value={value} onChange={e => onChange(e.target.value)}><option value="">بدون حد</option>{LIMITS.map(x => <option key={x} value={x}>{memLimit(x)}</option>)}</select><span className="hint block mt-1">إذا تعداه يعيد تشغيله لحاله.</span></label>
);

// ---------- Settings: how it starts, isolation, download, delete ----------
const ProjectSettings: React.FC<{ info: any; reload: () => void }> = ({ info, reload }) => {
  const can = useContext(CanCtx), nav = useNavigate(), m = info.meta || {}, url = `${PAPI}/${info.name}`;
  const [maxMem, setMaxMem] = useState(m.maxMemory || ''), [start, setStart] = useState(info.startCmd || '');
  const [msg, setMsg] = useState<Said | null>(null), [busy, setBusy] = useState(''), [deleting, setDeleting] = useState(false);
  const run = async (what: string, f: () => Promise<any>, done: string) => {
    setBusy(what); setMsg(null);
    try { await f(); setMsg(good(done)); reload(); }
    catch (e) { setMsg(bad(errOf(e))); } finally { setBusy(''); }
  };
  const isolate = async (on: boolean) => {
    if (!(await sure(on ? { title: 'تشغّله داخل صندوق معزول؟', text: 'يشوف مجلده بس. ما يشوف المشاريع الثانية ولا أسرار السيرفر. يعيد تشغيله الحين بنفس الأمر.', yes: 'شغّله معزول' }
      : { title: 'تلغي العزل؟', text: 'المشروع بيقدر يوصل لكل السيرفر، حتى ملفات المشاريع الثانية ومفاتيحها. يعيد تشغيله الحين بنفس الأمر، وتنقفل صلاحيات الناس اللي تشغّل كود عليه.', yes: 'ألغِ العزل', danger: true }))) return;
    await run('iso', () => axios.post(`${url}/isolation`, { on, startCmd: start }), on ? 'صار يشتغل معزول.' : 'انلغى العزل، والمشروع يشتغل بنفس الأمر.');
  };
  const Said = msg && <p role="status" className={`note m-0 mt-3 note-${msg.tone}`}>{msg.text}</p>;

  return <div className="space-y-4">
    {(!IS_GUEST || (info.isolated && can('command'))) && <section className="card" aria-labelledby="h-run">
      <div className="card-head"><h2 id="h-run" className="card-title">التشغيل</h2><span className={`chip ${info.isolated ? 'chip-ok' : 'chip-warn'}`}>{info.isolated ? 'معزول' : 'بدون عزل'}</span>
        {!IS_GUEST && (info.isolated || info.sandbox) && <button type="button" className="btn btn-sm ms-auto" disabled={!!busy} onClick={() => isolate(!info.isolated)}>{busy === 'iso' ? 'لحظة…' : info.isolated ? 'إلغاء العزل' : 'شغّله معزول'}</button>}</div>
      <p className="m-0 text-sm text-muted">{info.isolated ? 'يشتغل داخل صندوق ويشوف مجلده بس. ما يشوف المشاريع الثانية ولا أسرار السيرفر.' : 'المشروع يقدر يوصل لكل السيرفر. فعّل العزل قبل ما تعطي أحد صلاحية يعدّل أو يرفع أو يفتح الطرفية.'}</p>
      <div className="grid sm:grid-cols-2 gap-4 mt-4">
        <label className="block"><span className="label">أمر التشغيل</span><input dir="ltr" autoCapitalize="off" autoCorrect="off" spellCheck={false} className="w-full font-code" value={start} onChange={e => setStart(e.target.value)} placeholder="npm start" /><span className="hint block mt-1">مثل <bdi className="font-code">node index.js</bdi> أو <bdi className="font-code">venv/bin/python main.py</bdi></span></label>
        <MemoryLimit value={maxMem} onChange={setMaxMem} />
      </div>
      <button type="button" className="btn-primary mt-4" disabled={!!busy || !start.trim()} onClick={() => run('start', () => axios.put(`${url}/command`, { startCmd: start, maxMemory: maxMem }), 'انحفظ وأعيد تشغيله.')}>{busy === 'start' ? 'لحظة…' : 'حفظ وإعادة تشغيل'}</button>
      {Said}
    </section>}

    {IS_GUEST && can('deploy') && <GuestDeploy name={info.name} reload={reload} />}

    {(!IS_GUEST || can('export')) && <section className="card flex flex-wrap items-center gap-3"><div className="flex-1 min-w-[14rem]"><h2 className="card-title">نسخة عندك</h2><p className="hint m-0">ملف مضغوط فيه ملفات المشروع كلها.</p></div>
      {!IS_GUEST && <Link className="btn" to={`/upload-deploy?name=${info.name}`}><ArrowUpTrayIcon />رفع نسخة جديدة</Link>}
      <button type="button" className="btn" disabled={busy === 'zip'} onClick={async () => { setBusy('zip'); setMsg(null); try { const r = await axios.get(`${url}/export`, { responseType: 'blob' }); saveAs(r.data, `${info.name}.zip`); } catch (e) { setMsg(bad(errOf(e))); } finally { setBusy(''); } }}><ArrowDownTrayIcon />{busy === 'zip' ? 'أجهّز الملف…' : 'تنزيل المشروع'}</button></section>}

    {(!IS_GUEST || can('delete')) && <section className="card flex flex-wrap items-center gap-3 !border-bad/40"><div className="flex-1 min-w-[14rem]"><h2 className="card-title">حذف المشروع</h2><p className="hint m-0">يوقف ويروح كل شي منه: ملفاته ومكتباته ونسخه وسجلاته وصلاحيات الناس عليه. قبل الحذف تطلع لك القائمة كاملة.</p></div>
      <button type="button" className="btn-danger" onClick={() => setDeleting(true)}><TrashIcon />حذف المشروع</button>
      {deleting && <DeleteDialog target={{ project: info.name }} guest={IS_GUEST} onClose={() => setDeleting(false)} onGone={() => { if (IS_GUEST) window.location.href = '/'; else nav('/'); }} />}
    </section>}
  </div>;
};
export default ProjectSettings;
