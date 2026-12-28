import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { ArrowDownTrayIcon, LinkIcon, PencilSquareIcon, PlusIcon, ServerStackIcon, TrashIcon, XMarkIcon } from '@heroicons/react/24/outline';
import PageHeader from './PageHeader';
import { sure } from './Ask';
import { useLook } from './Hero';
import { RemoteConnection, SystemInfo } from '../types/remote';
import { sealer } from '../utils/seal';
import { REMOTE_CONNECTIONS_CHANGED_EVENT, RemoteConnectionsChangedDetail } from '../utils/server-selection';
import { duration, Lserver, size } from '../L';
import { bad, errOf, good, Said } from './project/shared';

// @group RemoteConnections : a second server, followed from here. Its programs then show on the first page, like the phone's own.
const changed = (detail: RemoteConnectionsChangedDetail = {}) => window.dispatchEvent(new CustomEvent(REMOTE_CONNECTIONS_CHANGED_EVENT, { detail }));
const connect = async (id: string) => { await axios.post(`/api/remote/${id}/connect`); changed({ connectionId: id, connected: true }); };
const EMPTY = { name: '', host: '', port: '22', username: 'root', way: 'password' as 'password' | 'key', password: '', privateKey: '', passphrase: '', useSudo: false };

const Form: React.FC<{ of?: RemoteConnection; onClose: (savedId?: string) => void }> = ({ of, onClose }) => {
  const [f, setF] = useState({ ...EMPTY, ...(of ? { name: of.name, host: of.host, port: String(of.port), username: of.username, useSudo: !!of.useSudo } : {}) }), [err, setErr] = useState(''), [busy, setBusy] = useState(false), set = (x: Partial<typeof f>) => setF(o => ({ ...o, ...x }));
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const seal = await sealer(), only = async (v: string) => (v ? seal(v) : undefined), key = f.way === 'key';
      const body = { name: f.name, host: f.host.trim(), port: +f.port, username: f.username.trim(), useSudo: f.useSudo, password: key ? undefined : await only(f.password), privateKey: key ? await only(f.privateKey.trim() && `${f.privateKey.trim()}\n`) : undefined, passphrase: key ? await only(f.passphrase) : undefined };
      const r = of ? await axios.put(`/api/remote/connections/${of.id}`, body) : await axios.post('/api/remote/connections', body);
      changed(); onClose(of?.id ?? r.data.connectionId);
    } catch (x) { setErr(Lserver(errOf(x))); setBusy(false); }
  };
  const way = (k: typeof f.way, l: string) => <button type="button" aria-pressed={f.way === k} className={`btn btn-sm ${f.way === k ? '!bg-accent/15 !border-accent/60 !text-accent' : ''}`} onClick={() => set({ way: k })}>{l}</button>;
  return (
    <form className="card space-y-4 mb-5" onSubmit={save} aria-labelledby="h-srv">
      <div className="flex items-center"><h2 id="h-srv" className="card-title flex-1">{of ? `تعديل ${of.name}` : 'سيرفر جديد'}</h2><button type="button" className="btn-icon -me-2" aria-label="إغلاق" onClick={() => onClose()}><XMarkIcon /></button></div>
      <div className="grid sm:grid-cols-2 gap-4">
        <label className="block"><span className="label">الاسم</span><input required autoFocus className="w-full" value={f.name} onChange={e => set({ name: e.target.value })} placeholder="مثل: سيرفر الشغل" /></label>
        <label className="block"><span className="label">اسم المستخدم</span><input dir="ltr" required className="w-full" autoCapitalize="none" value={f.username} onChange={e => set({ username: e.target.value })} /></label>
        <label className="block"><span className="label">العنوان</span><input dir="ltr" required className="w-full" autoCapitalize="none" value={f.host} onChange={e => set({ host: e.target.value })} placeholder="203.0.113.10" /></label>
        <label className="block"><span className="label">منفذ SSH</span><input dir="ltr" required inputMode="numeric" className="w-full" value={f.port} onChange={e => set({ port: e.target.value.replace(/\D/g, '') })} /></label>
      </div>
      <fieldset className="border-0 p-0 m-0 min-w-0"><legend className="label !mb-2">الدخول بـ</legend><div className="flex gap-2 mb-3">{way('password', 'كلمة سر')}{way('key', 'مفتاح SSH')}</div>
        {f.way === 'password' ? <label className="block max-w-sm"><span className="label">كلمة السر</span><input dir="ltr" type="password" autoComplete="new-password" required={!of} className="w-full" value={f.password} onChange={e => set({ password: e.target.value })} /></label>
          : <div className="space-y-3"><label className="block"><span className="label">المفتاح الخاص</span><textarea dir="ltr" rows={5} required={!of} spellCheck={false} className="w-full font-code text-xs" value={f.privateKey} onChange={e => set({ privateKey: e.target.value })} placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" /></label>
            <label className="block max-w-sm"><span className="label">كلمة سر المفتاح (إذا له وحدة)</span><input dir="ltr" type="password" autoComplete="new-password" className="w-full" value={f.passphrase} onChange={e => set({ passphrase: e.target.value })} /></label></div>}
        {of && <p className="hint m-0 mt-2">خلها فاضية إذا ما تغيّرت.</p>}</fieldset>
      <label className="flex items-center gap-2.5 text-sm"><input type="checkbox" checked={f.useSudo} onChange={e => set({ useSudo: e.target.checked })} />برامجه تحتاج صلاحية المدير (sudo)</label>
      {err && <p role="alert" className="note note-bad m-0">{err}</p>}
      <div className="flex gap-2"><button type="submit" className="btn-primary" disabled={busy}>{busy ? 'لحظة…' : of ? 'احفظ واتصل' : 'أضفه واتصل'}</button><button type="button" className="btn" onClick={() => onClose()}>إلغاء</button></div>
      <p className="hint m-0">كلمة السر والمفتاح يتشفرون قبل ما يطلعون من جهازك، وينحفظون مشفرين في سيرفرك.</p>
    </form>
  );
};

const Server: React.FC<{ c: RemoteConnection; here: boolean; run: (f: () => Promise<unknown>, done?: string) => Promise<boolean>; onOpen: () => void; onLeave: () => void; onEdit: () => void }> = ({ c, here, run, onOpen, onLeave, onEdit }) => {
  const [info, setInfo] = useState<SystemInfo | null>(null), [n, setN] = useState<number | null>(null), [no, setNo] = useState(''), [busy, setBusy] = useState(false), url = `/api/remote/${c.id}`;
  useEffect(() => { if (!c.connected) { setInfo(null); setN(null); setNo(''); } }, [c.connected]);
  useLook(async () => { axios.get(`${url}/system-info`).then(r => setInfo(r.data)).catch(() => {}); try { setN((await axios.get(`${url}/processes`)).data.length); setNo(''); } catch (e) { setNo(errOf(e)); } }, 15000, c.connected);
  const go = async (f: () => Promise<unknown>, done?: string) => { setBusy(true); await run(f, done); setBusy(false); }, noPm2 = /PM2 is not installed/i.test(no);
  return (
    <li className="card">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <ServerStackIcon className="h-6 w-6 text-subtle" aria-hidden="true" />
        <div className="flex-1 min-w-[11rem]"><h2 className="card-title">{c.name}</h2><p className="path m-0">{c.username}@{c.host}{c.port !== 22 ? `:${c.port}` : ''}</p></div>
        <span className={`chip ${c.connected ? 'chip-ok' : ''}`}><span className={`dot !w-2 !h-2 ${c.connected ? 'dot-ok' : ''}`} />{c.connected ? 'متصل' : 'مو متصل'}</span>
      </div>
      {c.connected && <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-2 m-0 mt-4">{([['البرامج', n ?? (no ? '—' : '…')], ['الرام', info ? `${Math.round(100 * info.memory.used / info.memory.total)}% من ${size(info.memory.total, 0)}` : '…'], ['المعالج', info?.cpu != null ? <bdi>{info.cpu}%</bdi> : '…'], ['شغّال من', info ? duration(info.uptime) : '…']] as [string, React.ReactNode][]).map(([k, v]) => <div key={k}><dt className="text-xs text-subtle">{k}</dt><dd className="m-0 fig text-sm">{v}</dd></div>)}</dl>}
      {no && <div className="note note-warn mt-3">{noPm2 ? 'هذا السيرفر ما فيه PM2، فما تظهر برامجه.' : Lserver(no)}{noPm2 && <span className="block mt-2"><button type="button" className="btn btn-sm" disabled={busy} onClick={() => go(() => axios.post(`${url}/install-pm2`), 'تثبت PM2.')}><ArrowDownTrayIcon />{busy ? 'يثبّته…' : 'ثبّته'}</button></span>}</div>}
      <div className="flex flex-wrap items-center gap-2 mt-4">
        {c.connected ? <><button type="button" className={here ? 'btn' : 'btn-primary'} onClick={onOpen}>{here ? 'مفتوح الحين' : 'افتح برامجه'}</button><button type="button" className="btn" disabled={busy} onClick={() => go(async () => { await axios.post(`${url}/disconnect`); changed({ connectionId: c.id, connected: false }); if (here) onLeave(); })}>قطع الاتصال</button></>
          : <button type="button" className="btn-primary" disabled={busy} onClick={() => go(() => connect(c.id))}><LinkIcon />{busy ? 'أتصل…' : 'اتصال'}</button>}
        <span className="flex-1" />
        <button type="button" className="btn-icon" title="تعديل" aria-label={`تعديل ${c.name}`} onClick={onEdit}><PencilSquareIcon /></button>
        <button type="button" className="btn-icon hover:!text-bad" title="حذف" aria-label={`حذف ${c.name}`} onClick={async () => { if (await sure({ title: `تشيل ${c.name} من القائمة؟`, text: 'السيرفر نفسه وبرامجه ما يتغير فيها شي. ينحذف عنوانه وكلمة سره من هنا.', yes: 'شيله', danger: true })) await go(async () => { await axios.delete(`/api/remote/connections/${c.id}`); changed({ deletedConnectionId: c.id }); }, 'انشال من القائمة.'); }}><TrashIcon /></button>
      </div>
    </li>
  );
};

const RemoteConnections: React.FC<{ activeServerId?: string; onSwitch?: (id: string) => void | Promise<void> }> = ({ activeServerId, onSwitch }) => {
  const [list, setList] = useState<RemoteConnection[] | null>(null), [form, setForm] = useState<RemoteConnection | 'new' | null>(null), [msg, setMsg] = useState<Said | null>(null), navigate = useNavigate();
  const load = useCallback(async () => { setList((await axios.get('/api/remote/connections')).data); }, []);
  useLook(async () => { try { await load(); } catch (e) { setMsg(bad(errOf(e))); } }, 8000);
  const run = async (f: () => Promise<unknown>, done?: string) => { setMsg(null); let ok = true; try { await f(); if (done) setMsg(good(done)); } catch (e) { ok = false; setMsg(bad(Lserver(errOf(e)))); } await load().catch(() => {}); return ok; };
  return (
    <div dir="rtl" className="max-w-[52rem]">
      <PageHeader title="سيرفرات ثانية" subtitle="تابع سيرفر ثاني من هنا، بدون ما تركّب عليه داشبورد. لازم تقدر تدخله بـ SSH ويكون فيه PM2." actions={!form && !!list?.length && <button type="button" className="btn-primary" onClick={() => setForm('new')}><PlusIcon />سيرفر جديد</button>} />
      {msg && <p role="status" className={`note mb-4 note-${msg.tone}`}>{msg.text}</p>}
      {form && <Form key={form === 'new' ? 'new' : form.id} of={form === 'new' ? undefined : form} onClose={id => { setForm(null); if (id) void load().then(() => { setMsg(good('انحفظ. أتصل فيه الحين…')); return connect(id); }).then(() => setMsg(good('انحفظ، ودخلته.')), e => setMsg(bad(`انحفظ، بس ما قدرت أدخله: ${Lserver(errOf(e))}`))).finally(() => { void load().catch(() => {}); }); }} />}
      {!list ? !msg && <p className="note">لحظة…</p> : !list.length ? !form && <div className="card text-center !py-10"><ServerStackIcon className="h-9 w-9 mx-auto text-faint" aria-hidden="true" /><p className="m-0 mt-3 font-semibold text-base">ما عندك سيرفرات ثانية</p><p className="m-0 mt-1 mb-5 text-sm text-subtle">إذا صار عندك سيرفر ثاني، تتحكم فيه من نفس المكان.</p><button type="button" className="btn-primary" onClick={() => setForm('new')}><PlusIcon />سيرفر جديد</button></div>
        : <ul className="list-none m-0 p-0 space-y-4">{list.map(c => <Server key={c.id} c={c} here={c.id === activeServerId} run={run} onEdit={() => { setForm(c); window.scrollTo(0, 0); }} onLeave={() => { void onSwitch?.('local'); }} onOpen={async () => { await onSwitch?.(c.id); navigate('/'); }} />)}</ul>}
    </div>
  );
};
export default RemoteConnections;
