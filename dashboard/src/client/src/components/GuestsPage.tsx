import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { ArrowPathIcon, ArrowRightStartOnRectangleIcon, ClipboardDocumentIcon, ClockIcon, EllipsisVerticalIcon, PauseIcon, PencilSquareIcon, PlayIcon, PlusIcon, TrashIcon, XMarkIcon } from '@heroicons/react/24/outline';
import PageHeader from './PageHeader';
import { ask, sure } from './Ask';
import { duration, LOCALE } from '../L';
import { deed } from '../utils/activity';
import { bad, errOf, good, Said } from './project/shared';

// @group GuestsPage : who may do what, one card per person. A person signs in with Google at the gate and sees only what stands here.
const DANGER = new Set(['terminal', 'env.write', 'files.write', 'command', 'deploy', 'export']);
const LEVELS: { key: string; name: string; what: string; perms: string[] }[] = [
  { key: 'look', name: 'يشوف', what: 'الحالة والسجل بس', perms: ['logs'] },
  { key: 'run', name: 'يشغّل', what: 'يشوف ويشغّل ويوقف', perms: ['logs', 'control'] },
  { key: 'dev', name: 'يطوّر', what: 'الملفات والمكتبات والنشر، بدون قيم المفاتيح والطرفية', perms: ['logs', 'control', 'files.read', 'files.write', 'env.keys', 'deps', 'deploy', 'versions'] },
  { key: 'all', name: 'كل شي', what: 'كل شي ما عدا حذف المشروع', perms: ['logs', 'control', 'files.read', 'files.write', 'env.keys', 'env.write', 'deps', 'deploy', 'versions', 'command', 'export', 'terminal'] },
];
const levelOf = (perms: string[]) => LEVELS.find(l => l.perms.length === perms.length && l.perms.every(p => perms.includes(p)));
const DAY = 86400e3, TIMES: [string, number | null][] = [['ساعة', 3600e3], ['يوم', DAY], ['أسبوع', 7 * DAY], ['شهر', 30 * DAY], ['بدون نهاية', null]];
const STATE: Record<string, [string, string]> = { active: ['فعّالة', 'chip-ok'], pending: ['ما بدأت', 'chip-info'], expired: ['منتهية', ''], suspended: ['موقوفة', 'chip-warn'], 'outside-hours': ['خارج وقته', 'chip-warn'] };
const when = (t: number | null) => (t ? new Date(t).toLocaleString(LOCALE, { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }) : '—');
const left = (t: number | null) => (!t ? 'بدون نهاية' : t <= Date.now() ? 'انتهت' : `باقي ${duration((t - Date.now()) / 1000)}`);
const toField = (t: number | null) => (t ? new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''), fromField = (s: string) => (s ? new Date(s).getTime() : null);
const pick = (on: boolean) => `btn btn-sm ${on ? '!bg-accent/15 !border-accent/60 !text-accent' : ''}`;

const Rights: React.FC<{ value: string[]; onChange: (v: string[]) => void; names: Record<string, string>; code: string[]; isolated: boolean }> = ({ value, onChange, names, code, isolated }) => {
  const level = levelOf(value), [own, setOwn] = useState(!level && value.length > 0);
  return <fieldset className="border-0 p-0 m-0 min-w-0">
    <legend className="label !mb-2">وش يقدر يسوي</legend>
    <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-2">
      {LEVELS.map(l => { const on = !own && level?.key === l.key; return <button key={l.key} type="button" aria-pressed={on} onClick={() => { setOwn(false); onChange(l.perms); }} className={`text-start rounded border px-3 py-2.5 transition-colors ${on ? 'bg-accent/15 border-accent' : 'bg-inset border-line-strong hover:bg-raise/60'}`}><span className={`block text-sm font-semibold ${on ? 'text-accent' : ''}`}>{l.name}</span><span className="block text-xs text-subtle">{l.what}</span></button>; })}
    </div>
    <button type="button" aria-expanded={own} className="keep mt-3 text-sm text-accent underline underline-offset-4" onClick={() => setOwn(!own)}>{own ? 'إخفاء القائمة' : 'أختار وحدة وحدة'}</button>
    {own && <div className="grid sm:grid-cols-2 gap-x-6 mt-2">{Object.entries(names).map(([k, l]) => <label key={k} className="flex items-center gap-2.5 py-1.5 text-sm"><input type="checkbox" checked={value.includes(k)} onChange={e => onChange(e.target.checked ? [...value, k] : value.filter(x => x !== k))} /><span className="flex-1">{l}</span>{DANGER.has(k) && <span className="chip chip-bad">حساسة</span>}</label>)}</div>}
    {value.includes('terminal') ? <p className="note note-warn m-0 mt-3">الطرفية تقدر تقرأ كل ملفات المشروع، ومنها المفاتيح (‎.env).</p>
      : !value.includes('env.write') && ['files.write', 'deploy', 'command'].some(v => value.includes(v)) && <p className="note note-warn m-0 mt-3">ما يشوف قيم المفاتيح، بس اللي يغيّر الكود يقدر يخلي البرنامج يكتبها في السجل. أعطها للي تثق فيه.</p>}
    {!isolated && value.some(v => code.includes(v)) && <p className="note note-warn m-0 mt-3">المشروع مو معزول، فاللي يشغّل كود (تعديل الملفات، الرفع، المكتبات، الطرفية) يبقى مقفول عليه لين تفعّل «التشغيل المعزول» من إعدادات المشروع.</p>}
  </fieldset>;
};

const Activity: React.FC<{ grant?: string; email?: string; names: Record<string, string> }> = ({ grant, email, names }) => {
  const [items, setItems] = useState<any[] | null>(null);
  useEffect(() => { axios.get('/api/guests/audit', { params: { grant, email } }).then(r => setItems(r.data.items)).catch(() => setItems([])); }, [grant, email]);
  if (!items) return <p className="hint m-0 py-2">أجيب النشاط…</p>;
  if (!items.length) return <p className="hint m-0 py-2">ما في نشاط بعد.</p>;
  return <ul className="rows list-none m-0 p-0 max-h-80 overflow-auto">{items.map((e, i) => { const { text, about } = deed(e, names); return <li key={i} className="py-2.5 text-sm">
    <p className="m-0 flex flex-wrap gap-x-2">{!email && e.email && <bdi className="font-semibold break-all">{e.email}</bdi>}<span className={e.ok === false ? 'text-bad' : 'text-ink'}>{text}{about && ':'}</span>{about && <bdi className="text-muted break-all">{about}</bdi>}</p>
    <p className="m-0 text-xs text-subtle">{e.project && <><bdi>{e.project}</bdi>، </>}{when(e.t)}{e.ip && <>، <bdi>{e.ip}</bdi></>}</p></li>; })}</ul>;
};

type Run = (f: () => Promise<any>, done?: string) => Promise<boolean>;

// ---------- one access: this person, that project ----------
const Grant: React.FC<{ g: any; d: any; run: Run; copy: (t: string) => void }> = ({ g, d, run, copy }) => {
  const [open, setOpen] = useState<'' | 'menu' | 'edit' | 'log'>(''), [ed, setEd] = useState<any>(null), [word, tone] = STATE[g.state] || ['—', ''], level = levelOf(g.perms);
  const url = `/api/guests/${g.id}`, edit = () => { setEd({ perms: g.perms, startsAt: toField(g.startsAt), expiresAt: toField(g.expiresAt) }); setOpen('edit'); };
  const locked = !g.isolated && g.perms.some((p: string) => d.codePerms.includes(p));
  return (
    <li className="py-3">
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1"><Link to={`/projects/${g.project}`} className="keep font-semibold text-ink hover:underline underline-offset-4"><bdi>{g.project}</bdi></Link><span className={`chip ${tone}`}>{word}</span></p>
          <p className="m-0 mt-0.5 text-xs text-subtle">{g.owner ? 'مشروعه هو، وتحكمه فيه كامل' : level ? `${level.name}: ${level.what}` : g.perms.length ? g.perms.map((p: string) => d.perms[p]).join('، ') : 'يشوف الحالة بس'}</p>
          <p className="m-0 text-xs text-subtle">{left(g.expiresAt)}{g.hours && `، ومن الساعة ${g.hours.from}:00 لين ${g.hours.to}:00 بس`}{g.logins ? `، وآخر دخول ${when(g.lastLogin)}` : '، وما دخل للحين'}</p>
          {locked && <p className="m-0 text-xs text-warn">بعض صلاحياته مقفولة لين تعزل المشروع.</p>}
        </div>
        <button type="button" className="btn-icon" aria-label={`تعديل صلاحيته على ${g.project}`} title="تعديل" onClick={() => (open === 'edit' ? setOpen('') : edit())}><PencilSquareIcon /></button>
        <button type="button" className="btn-icon -me-2" aria-expanded={open === 'menu'} aria-label={`خيارات ${g.project}`} title="خيارات" onClick={() => setOpen(open === 'menu' ? '' : 'menu')}><EllipsisVerticalIcon /></button>
      </div>
      {open === 'menu' && <div className="flex flex-wrap gap-2 mt-3">
        {g.url && <button type="button" className="btn btn-sm" onClick={() => copy(g.url)}><ClipboardDocumentIcon />نسخ رابطه</button>}
        <button type="button" className="btn btn-sm" onClick={async () => { if (!(await sure({ title: 'رابط جديد؟', text: 'الرابط القديم يوقف يشتغل.', yes: 'سوّه' }))) return; let link = ''; await run(async () => { link = (await axios.post(`${url}/relink`)).data.url; }); if (link) copy(link); }}><ArrowPathIcon />رابط جديد</button>
        <button type="button" className="btn btn-sm" onClick={() => run(() => axios.patch(url, { suspended: !g.suspended }), g.suspended ? 'رجعت صلاحيته.' : 'توقفت صلاحيته مؤقتاً.')}>{g.suspended ? <PlayIcon /> : <PauseIcon />}{g.suspended ? 'تفعيل' : 'إيقاف مؤقت'}</button>
        <button type="button" className="btn btn-sm" onClick={() => setOpen('log')}><ClockIcon />النشاط</button>
        <button type="button" className="btn-danger btn-sm" onClick={async () => { if (await sure({ title: 'تلغي الصلاحية؟', text: <><bdi>{g.email}</bdi> ما يقدر يفتح <bdi>{g.project}</bdi> من هذي اللحظة، ولو كان داخل الحين يطلع.</>, yes: 'ألغِها', danger: true })) await run(() => axios.delete(url), 'انلغت الصلاحية.'); }}><TrashIcon />إلغاء الصلاحية</button>
      </div>}
      {open === 'log' && <div className="mt-3 rounded bg-inset px-4 py-1"><Activity grant={g.id} email={g.email} names={d.perms} /></div>}
      {open === 'edit' && ed && <form className="mt-3 rounded-lg bg-inset border border-line p-4 space-y-4" onSubmit={async e => { e.preventDefault(); if (await run(() => axios.patch(url, { perms: ed.perms, startsAt: fromField(ed.startsAt), expiresAt: fromField(ed.expiresAt) }), 'انحفظ التعديل، وصار فعّال.')) setOpen(''); }}>
        <Rights value={ed.perms} onChange={v => setEd({ ...ed, perms: v })} names={d.perms} code={d.codePerms} isolated={g.isolated} />
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="block"><span className="label">تبدأ</span><input type="datetime-local" className="w-full" value={ed.startsAt} onChange={e => setEd({ ...ed, startsAt: e.target.value })} /></label>
          <label className="block"><span className="label">تنتهي (فاضي يعني بدون نهاية)</span><input type="datetime-local" className="w-full" value={ed.expiresAt} onChange={e => setEd({ ...ed, expiresAt: e.target.value })} /></label>
        </div>
        <div className="flex flex-wrap gap-2"><button type="submit" className="btn-primary">حفظ</button><button type="button" className="btn" onClick={() => setOpen('')}>إلغاء</button>
          {([['زيد يوم', DAY], ['زيد أسبوع', 7 * DAY]] as const).map(([l, v]) => <button key={l} type="button" className="btn-ghost" onClick={() => setEd({ ...ed, expiresAt: toField(Math.max(Date.now(), fromField(ed.expiresAt) ?? Date.now()) + v) })}>{l}</button>)}</div>
      </form>}
    </li>
  );
};

// ---------- somebody new ----------
const NewAccess: React.FC<{ d: any; projects: { name: string; isolated: boolean }[]; run: Run; onClose: (address?: string) => void }> = ({ d, projects, run, onClose }) => {
  const [f, setF] = useState<any>({ what: 'project', email: '', project: projects[0]?.name ?? '', perms: LEVELS[0].perms, time: DAY, startsAt: '', expiresAt: '', hours: false, from: 9, to: 22, note: '', max: 3 }), [more, setMore] = useState(false), [busy, setBusy] = useState(false);
  const set = (x: any) => setF((o: any) => ({ ...o, ...x })), own = f.time === 'own';
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); let address = d.config.domain ? `https://${d.config.domain}` : '';
    const ok = f.what === 'add' ? await run(() => axios.post('/api/guests/creators', { email: f.email, maxProjects: +f.max, note: f.note }), 'تمام. يقدر يدخل الحين ويرفع مشاريعه.')
      : await run(async () => { address = (await axios.post('/api/guests', { email: f.email, project: f.project, perms: f.perms, note: f.note, hours: f.hours ? { from: +f.from, to: +f.to } : null, startsAt: own ? fromField(f.startsAt) : null, expiresAt: own ? fromField(f.expiresAt) : f.time ? Date.now() + f.time : null })).data.url || ''; }, 'تمام. يقدر يدخل الحين بحسابه في جوجل.');
    setBusy(false); if (ok) onClose(address);
  };
  return (
    <form className="card space-y-5 mb-5" onSubmit={send} aria-labelledby="h-give">
      <div className="flex items-center"><h2 id="h-give" className="card-title flex-1">صلاحية جديدة</h2><button type="button" className="btn-icon -me-2" aria-label="إغلاق" onClick={() => onClose()}><XMarkIcon /></button></div>
      <div className="grid sm:grid-cols-2 gap-4">
        <label className="block"><span className="label">إيميله في جوجل</span><input dir="ltr" type="email" required autoFocus className="w-full" value={f.email} onChange={e => set({ email: e.target.value })} placeholder="name@gmail.com" /></label>
        <fieldset className="border-0 p-0 m-0"><legend className="label !mb-1.5">وش تبيه يسوي</legend><div className="flex flex-wrap gap-2"><button type="button" aria-pressed={f.what === 'project'} className={`${pick(f.what === 'project')} !min-h-[2.375rem]`} onClick={() => set({ what: 'project' })}>يدخل مشروع عندي</button><button type="button" aria-pressed={f.what === 'add'} className={`${pick(f.what === 'add')} !min-h-[2.375rem]`} onClick={() => set({ what: 'add' })}>يرفع مشاريعه هو</button></div></fieldset>
      </div>
      {f.what === 'add' ? <>
        <p className="note m-0">يرفع مشاريعه بنفسه ويتحكم فيها، وما يشوف أي مشروع ثاني. كل مشاريعه تشتغل معزولة. أعطها لناس تثق فيهم، لأن كودهم يشتغل على جوالك.</p>
        <label className="block max-w-[12rem]"><span className="label">أقصى عدد مشاريع</span><input type="number" min={1} max={50} required className="w-full" value={f.max} onChange={e => set({ max: e.target.value })} /></label>
      </> : <>
        <label className="block max-w-sm"><span className="label">المشروع</span><select required className="w-full" value={f.project} onChange={e => set({ project: e.target.value })}>{projects.map(p => <option key={p.name}>{p.name}</option>)}</select></label>
        <Rights value={f.perms} onChange={v => set({ perms: v })} names={d.perms} code={d.codePerms} isolated={!!projects.find(p => p.name === f.project)?.isolated} />
        <fieldset className="border-0 p-0 m-0 min-w-0"><legend className="label !mb-2">لين متى</legend>
          <div className="flex flex-wrap gap-2">{TIMES.map(([l, v]) => <button key={l} type="button" aria-pressed={f.time === v} className={pick(f.time === v)} onClick={() => set({ time: v })}>{l}</button>)}<button type="button" aria-pressed={own} className={pick(own)} onClick={() => set({ time: 'own' })}>من تاريخ إلى تاريخ</button></div>
          {own && <div className="grid sm:grid-cols-2 gap-4 mt-3"><label className="block"><span className="label">تبدأ</span><input type="datetime-local" className="w-full" value={f.startsAt} onChange={e => set({ startsAt: e.target.value })} /></label><label className="block"><span className="label">تنتهي</span><input type="datetime-local" className="w-full" value={f.expiresAt} onChange={e => set({ expiresAt: e.target.value })} /></label></div>}
        </fieldset>
      </>}
      <div>
        <button type="button" aria-expanded={more} className="keep text-sm text-accent underline underline-offset-4" onClick={() => setMore(!more)}>{more ? 'خيارات أقل' : 'خيارات أكثر'}</button>
        {more && <div className="space-y-4 mt-3">
          <label className="block max-w-sm"><span className="label">ملاحظة لك</span><input className="w-full" value={f.note} onChange={e => set({ note: e.target.value })} placeholder="مثل: يساعدني في البوت" /></label>
          {f.what === 'project' && <div><label className="flex items-center gap-2.5 text-sm"><input type="checkbox" checked={f.hours} onChange={e => set({ hours: e.target.checked })} />يدخل في ساعات معينة بس</label>
            {f.hours && <p className="m-0 mt-2 flex items-center gap-2 text-sm">من <input type="number" min={0} max={23} aria-label="من الساعة" className="!w-20 text-center" value={f.from} onChange={e => set({ from: e.target.value })} /> لين <input type="number" min={0} max={24} aria-label="لين الساعة" className="!w-20 text-center" value={f.to} onChange={e => set({ to: e.target.value })} /> بساعة السيرفر</p>}</div>}
        </div>}
      </div>
      <div className="flex gap-2"><button type="submit" className="btn-primary" disabled={busy || !f.email || (f.what === 'project' && !f.project)}>{busy ? 'لحظة…' : 'أعطه الصلاحية'}</button><button type="button" className="btn" onClick={() => onClose()}>إلغاء</button></div>
    </form>
  );
};

// ---------- the gate itself ----------
const Gate: React.FC<{ d: any; run: Run }> = ({ d, run }) => {
  const [c, setC] = useState({ domain: d.config.domain || '', googleClientId: d.config.googleClientId || '' });
  return <form className="mt-3 space-y-4" onSubmit={e => { e.preventDefault(); void run(() => axios.put('/api/guests/config', c), 'انحفظ إعداد البوابة.'); }}>
    <div className="grid sm:grid-cols-2 gap-4">
      <label className="block"><span className="label">عنوان البوابة</span><input dir="ltr" className="w-full" value={c.domain} onChange={e => setC({ ...c, domain: e.target.value })} placeholder="portal.example.com" /></label>
      <label className="block"><span className="label">Google OAuth Client ID</span><input dir="ltr" className="w-full" value={c.googleClientId} onChange={e => setC({ ...c, googleClientId: e.target.value })} placeholder="xxxx.apps.googleusercontent.com" /></label>
    </div>
    <ul className="m-0 ps-5 text-sm text-muted space-y-1"><li>{d.config.googleSecret ? 'المفتاح السري لجوجل محفوظ في السيرفر.' : 'المفتاح السري لجوجل ناقص. ينحط بالسكربت على السيرفر، وما يمر من هذي الصفحة.'}</li><li>{d.config.portal ? 'البوابة شغّالة داخل السيرفر.' : 'البوابة مو شغّالة داخل السيرفر.'}</li>{c.domain && <li>عنوان الرجوع اللي ينكتب في جوجل: <bdi className="font-code text-xs break-all">https://{c.domain}/auth/google/callback</bdi></li>}</ul>
    <button type="submit" className="btn" disabled={c.domain === (d.config.domain || '') && c.googleClientId === (d.config.googleClientId || '')}>حفظ</button>
  </form>;
};

const GuestsPage: React.FC = () => {
  const [d, setD] = useState<any>(null), [projects, setProjects] = useState<{ name: string; isolated: boolean }[]>([]), [msg, setMsg] = useState<Said | null>(null), [adding, setAdding] = useState(false), [send, setSend] = useState(''), [showLog, setShowLog] = useState(false);
  const load = useCallback(() => axios.get('/api/guests').then(r => setD(r.data)).catch(e => setMsg(bad(errOf(e)))), []);
  useEffect(() => { void load(); axios.get('/api/projects').then(r => setProjects(r.data.apps.map((a: any) => ({ name: a.name, isolated: !!a.isolated })))).catch(() => {}); const i = setInterval(() => { if (!document.hidden) void load(); }, 20000); return () => clearInterval(i); }, [load]);
  const run: Run = async (f, done) => { setMsg(null); try { await f(); if (done) setMsg(good(done)); await load(); return true; } catch (e) { setMsg(bad(errOf(e))); return false; } };
  const copy = (t: string) => { if (navigator.clipboard) navigator.clipboard.writeText(t).then(() => setMsg(good('انتسخ الرابط. ألصقه له وين ما تبي.'))).catch(() => { void ask({ title: 'انسخ الرابط', value: t, ltr: true, yes: 'تمام' }); }); else void ask({ title: 'انسخ الرابط', value: t, ltr: true, yes: 'تمام' }); };
  const people = useMemo(() => {
    const m = new Map<string, { email: string; grants: any[]; creator?: any }>(), of = (email: string) => { const k = email.toLowerCase(); if (!m.has(k)) m.set(k, { email, grants: [] }); return m.get(k)!; };
    for (const c of d?.creators ?? []) of(c.email).creator = c; for (const g of d?.grants ?? []) of(g.email).grants.push(g);
    return [...m.values()];
  }, [d]);
  const head = <PageHeader title="الصلاحيات" subtitle="أعطِ شخص وصول لمشروع، أو خله يرفع مشاريعه. يدخل بحسابه في جوجل وما يشوف إلا اللي تعطيه." actions={d && !adding && <button type="button" className="btn-primary" onClick={() => { setSend(''); setAdding(true); }}><PlusIcon />صلاحية جديدة</button>} />;
  if (!d) return <div dir="rtl">{head}{msg ? <p className="note note-bad">{msg.text}</p> : <p className="note">لحظة…</p>}</div>;
  const ready = d.config.domain && d.config.googleClientId && d.config.googleSecret, gate = `https://${d.config.domain}`;
  return (
    <div dir="rtl">
      {head}
      {msg && <p role="status" className={`note mb-4 note-${msg.tone}`}>{msg.text}</p>}
      {send && ready && <div className="card mb-4 flex flex-wrap items-center gap-3"><p className="m-0 flex-1 min-w-[12rem] text-sm">باقي ترسل له الرابط:<bdi className="path block text-right break-all">{send}</bdi></p><button type="button" className="btn-primary" onClick={() => { copy(send); setSend(''); }}><ClipboardDocumentIcon />انسخ الرابط</button></div>}
      {!ready && <p className="note note-warn mb-4">البوابة ناقصها إعداد، فما أحد يقدر يدخل للحين. كمّله من «إعداد البوابة» تحت.</p>}
      {adding && <NewAccess d={d} projects={projects} run={run} onClose={address => { setAdding(false); setSend(address || ''); }} />}

      {!people.length && !adding ? <div className="card text-center !py-10"><p className="m-0 text-base font-semibold">ما أعطيت أحد صلاحية بعد</p><p className="m-0 mt-1 text-sm text-subtle">اللي تضيفه يدخل من {ready ? <bdi>{gate}</bdi> : 'البوابة'} بحسابه في جوجل.</p></div>
        : <div className="grid gap-4 lg:grid-cols-2 items-start">{people.map(p => { const c = p.creator, url = `/api/guests/creators/${encodeURIComponent(p.email)}`, on = (c?.activeSessions || 0) > 0 || p.grants.some(g => g.activeSessions > 0), notes = [...new Set([c?.note, ...p.grants.map(g => g.note)].filter(Boolean))]; return (
          <section key={p.email} className="card" aria-label={p.email}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h2 className="card-title break-all basis-full sm:basis-0 sm:flex-1"><bdi>{p.email}</bdi></h2>{on && <><span className="chip chip-ok"><span className="dot dot-ok !w-2 !h-2" />داخل الحين</span><button type="button" className="btn-ghost btn-sm" onClick={() => run(() => axios.post(`/api/guests/sessions/${encodeURIComponent(p.email)}/logout`), 'طلع من كل أجهزته.')}><ArrowRightStartOnRectangleIcon />طلّعه</button></>}</div>
            {notes.length > 0 && <p className="hint m-0">{notes.join('، ')}</p>}
            <ul className="rows list-none m-0 mt-1 p-0">
              {c && <li className="py-3 flex flex-wrap items-center gap-2">
                <div className="flex-1 min-w-[8.5rem]"><p className="m-0 text-sm font-semibold flex items-center gap-2">يرفع مشاريعه بنفسه{c.suspended && <span className="chip chip-warn">موقوف</span>}</p><p className="m-0 text-xs text-subtle">رفع {c.owned.length} من {c.maxProjects}</p></div>
                <button type="button" className="btn btn-sm" onClick={async () => { const v = await ask({ title: 'أقصى عدد مشاريع', label: 'من 1 إلى 50', value: String(c.maxProjects), yes: 'حفظ' }); if (v) await run(() => axios.patch(url, { maxProjects: +v }), 'انحفظ الحد.'); }}>الحد</button>
                <button type="button" className="btn btn-sm" onClick={() => run(() => axios.patch(url, { suspended: !c.suspended }), 'انحفظ.')}>{c.suspended ? 'تفعيل' : 'إيقاف'}</button>
                <button type="button" className="btn-icon hover:!text-bad" aria-label={`منع ${p.email} من رفع مشاريع`} title="منعه" onClick={async () => { if (await sure({ title: 'تمنعه يرفع مشاريع؟', text: 'مشاريعه الحالية تبقى شغّالة وتحت تحكمه. لو تبي توقفها، ألغِ صلاحيته عليها أو احذفها.', yes: 'امنعه', danger: true })) await run(() => axios.delete(url), 'ما عاد يقدر يرفع مشاريع جديدة.'); }}><TrashIcon /></button>
              </li>}
              {p.grants.map(g => <Grant key={g.id} g={g} d={d} run={run} copy={copy} />)}
            </ul>
          </section>); })}</div>}

      {ready && people.length > 0 && <p className="hint mt-4">يدخلون من <bdi>{gate}</bdi> بحساباتهم في جوجل.</p>}
      <details className="card mt-6" onToggle={e => setShowLog((e.target as HTMLDetailsElement).open)}><summary className="cursor-pointer text-sm font-semibold">كل النشاط</summary>{showLog && <div className="mt-2"><Activity names={d.perms} /></div>}</details>
      <details className="card mt-4" open={!ready}><summary className="cursor-pointer text-sm font-semibold">إعداد البوابة <span className={`font-normal ${ready ? 'text-ok' : 'text-warn'}`}>{ready ? 'جاهزة' : 'ناقص'}</span></summary><Gate d={d} run={run} /></details>
    </div>
  );
};
export default GuestsPage;
