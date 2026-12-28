import React, { useEffect, useState } from 'react';
import axios from 'axios';
import Sheet from './Sheet';
import type { Change } from './Watch';
import { AlertRule, HealthCheck, MonitoringTarget, RuleSource } from '../types/monitoring';
import { secs, times } from '../L';

// @group WatchForms : the two small windows of the watch list: an address to ask again and again, and a program with the moment to speak up
const newId = () => globalThis.crypto?.randomUUID?.() ?? `m-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
export const pathOf = (c: HealthCheck) => (c.kind === 'http' ? c.url || '' : `${c.host}:${c.port}`);
const pick = (on: boolean) => `btn btn-sm ${on ? '!bg-accent/15 !border-accent/60 !text-accent' : ''}`;
const choices = (list: number[], own: number) => [...new Set([...list, own])].sort((a, b) => a - b);
const Pick: React.FC<{ label: string; value: number; list: number[]; onChange: (n: number) => void; say?: (n: number) => string }> = ({ label, value, list, onChange, say = secs }) => (
  <label className="block flex-1 min-w-[9rem]"><span className="label">{label}</span><select className="w-full" value={value} onChange={e => onChange(+e.target.value)}>{choices(list, value).map(n => <option key={n} value={n}>{say(n)}</option>)}</select></label>
);
const Foot: React.FC<{ busy: boolean; err: string; onClose: () => void; yes?: string; off?: boolean }> = ({ busy, err, onClose, yes = 'حفظ', off }) => <>
  {err && <p role="alert" className="note note-bad m-0">{err}</p>}
  <div className="flex gap-2 pt-1"><button type="submit" className="btn-primary flex-1" disabled={busy || off}>{busy ? 'لحظة…' : yes}</button><button type="button" className="btn flex-1" disabled={busy} onClick={onClose}>إلغاء</button></div>
</>;
const More: React.FC<{ on: boolean; onTurn: () => void; children: React.ReactNode }> = ({ on, onTurn, children }) => <><button type="button" aria-expanded={on} className="keep text-sm text-accent underline underline-offset-4" onClick={onTurn}>{on ? 'خيارات أقل' : 'خيارات أكثر'}</button>{on && <div className="space-y-4">{children}</div>}</>;
const Hook: React.FC<{ url: string; every: number; onChange: (x: Partial<AlertRule>) => void }> = ({ url, every, onChange }) => <>
  <label className="block"><span className="label">أرسل التنبيه كمان لعنوان خارجي (Webhook)</span><input dir="ltr" type="url" className="w-full" value={url} onChange={e => onChange({ webhookUrl: e.target.value })} placeholder="https://" /></label>
  {url && <Pick label="لا يرسل له مرة ثانية إلا بعد" value={every} list={[0, 300, 900, 3600, 21600]} say={n => (n ? secs(n) : 'كل مرة')} onChange={cooldownSeconds => onChange({ cooldownSeconds })} />}
</>;

export const CheckForm: React.FC<{ check?: HealthCheck; rule?: AlertRule; change: Change; onClose: () => void }> = ({ check, rule, change, onClose }) => {
  const [c, setC] = useState<HealthCheck>(() => check ?? { id: newId(), name: '', enabled: true, kind: 'http', url: '', host: '', port: 443, expectedStatus: 200, intervalSeconds: 60, timeoutSeconds: 10, unhealthyAfter: 3 });
  const [tell, setTell] = useState(check ? !!rule?.enabled : true), [hook, setHook] = useState({ webhookUrl: rule?.webhookUrl ?? '', cooldownSeconds: rule?.cooldownSeconds ?? 900 }), [sites, setSites] = useState<string[]>([]), [more, setMore] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const set = (x: Partial<HealthCheck>) => setC(o => ({ ...o, ...x })), host = (u: string) => { try { return new URL(u).hostname; } catch { return ''; } };
  useEffect(() => { if (!check) axios.get('/api/system/doors').then(r => setSites(r.data.sites ?? [])).catch(() => {}); }, [check]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    const url = c.kind === 'http' && c.url && !/^https?:\/\//i.test(c.url.trim()) ? `https://${c.url.trim()}` : c.url?.trim(), full: HealthCheck = { ...c, name: c.name.trim() || (c.kind === 'http' ? host(url || '') : c.host?.trim()) || '', timeoutSeconds: Math.min(c.timeoutSeconds, c.intervalSeconds - 1) };
    if (c.kind === 'http') { if (!host(url || '')) return setErr('العنوان مو مكتوب صح. مثل: https://example.com'); full.url = url; delete full.host; delete full.port; } else { full.host = c.host?.trim(); delete full.url; }
    setBusy(true);
    const wrong = await change(x => {
      const rest = x.rules.filter(r => !(r.source === 'health' && r.healthCheckId === c.id)), old = x.rules.find(r => r.source === 'health' && r.healthCheckId === c.id);
      const mine: AlertRule = { id: old?.id ?? `health-${c.id}`.slice(0, 80), source: 'health', connectionId: '', processName: '', healthCheckId: c.id, threshold: 0, durationSeconds: 0, windowSeconds: 600, ...old, ...hook, name: `${full.name} ما يرد`.slice(0, 120), enabled: tell };
      return { ...x, healthChecks: x.healthChecks.some(y => y.id === c.id) ? x.healthChecks.map(y => (y.id === c.id ? full : y)) : [...x.healthChecks, full], rules: tell || old ? [...rest, mine] : rest };
    }, check ? 'انحفظ التعديل.' : 'انضاف العنوان. أول فحص خلال لحظات.');
    setBusy(false); if (wrong) setErr(wrong); else onClose();
  };
  const free = sites.filter(s => !c.url?.includes(s));
  return (
    <Sheet label={check ? 'تعديل العنوان' : 'عنوان جديد'} onClose={onClose} busy={busy}>
      <form className="space-y-4" onSubmit={save}>
        <div className="flex flex-wrap gap-2" role="group" aria-label="وش يفحص">{([['http', 'موقع'], ['tcp', 'منفذ في سيرفر']] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={c.kind === k} className={pick(c.kind === k)} onClick={() => set({ kind: k })}>{l}</button>)}</div>
        {c.kind === 'http' ? <div><label className="block"><span className="label">رابط الموقع</span><input data-first dir="ltr" required inputMode="url" autoCapitalize="off" className="w-full" value={c.url ?? ''} onChange={e => set({ url: e.target.value })} placeholder="https://example.com" /></label>
          {!check && free.length > 0 && <div className="flex flex-wrap items-center gap-1.5 mt-2"><span className="text-xs text-subtle">مواقعك:</span>{free.map(s => <button key={s} type="button" className="btn btn-sm" onClick={() => set({ url: `https://${s}` })}><bdi>{s}</bdi></button>)}</div>}</div>
          : <div className="flex gap-3"><label className="block flex-1"><span className="label">عنوان السيرفر</span><input dir="ltr" required autoCapitalize="off" className="w-full" value={c.host ?? ''} onChange={e => set({ host: e.target.value })} placeholder="127.0.0.1" /></label><label className="block w-28"><span className="label">المنفذ</span><input dir="ltr" type="number" required min={1} max={65535} className="w-full" value={c.port ?? ''} onChange={e => set({ port: +e.target.value })} /></label></div>}
        <label className="block"><span className="label">اسمه عندك</span><input className="w-full" maxLength={110} value={c.name} onChange={e => set({ name: e.target.value })} placeholder={(c.kind === 'http' ? host(c.url || '') : c.host) || 'مثل: موقع التقديم'} /></label>
        <div className="flex flex-wrap gap-3"><Pick label="يفحصه كل" value={c.intervalSeconds} list={[30, 60, 300, 900, 3600]} onChange={intervalSeconds => set({ intervalSeconds })} /><Pick label="يعتبره واقف إذا ما رد" value={c.unhealthyAfter} list={[1, 2, 3, 5, 10]} say={n => (n === 1 ? 'من أول مرة' : `${times(n)} ورا بعض`)} onChange={unhealthyAfter => set({ unhealthyAfter })} /></div>
        <label className="flex items-center gap-2.5 text-sm"><input type="checkbox" checked={tell} onChange={e => setTell(e.target.checked)} />نبّهني إذا ما رد، وإذا رجع</label>
        <More on={more} onTurn={() => setMore(!more)}>
          <div className="flex flex-wrap gap-3"><Pick label="ينتظر الرد" value={c.timeoutSeconds} list={[5, 10, 20, 30]} onChange={timeoutSeconds => set({ timeoutSeconds })} />{c.kind === 'http' && <label className="block flex-1 min-w-[9rem]"><span className="label">الرد الصحيح (رقم)</span><input dir="ltr" type="number" required min={100} max={599} className="w-full" value={c.expectedStatus} onChange={e => set({ expectedStatus: +e.target.value })} /></label>}</div>
          {tell && <Hook url={hook.webhookUrl} every={hook.cooldownSeconds} onChange={x => setHook(o => ({ ...o, ...x }))} />}
        </More>
        <Foot busy={busy} err={err} onClose={onClose} yes={check ? 'حفظ' : 'راقبه'} />
      </form>
    </Sheet>
  );
};

const WHAT: [Exclude<RuleSource, 'health'>, string, Partial<AlertRule>][] = [['offline', 'وقف', { threshold: 0, durationSeconds: 180 }], ['restarts', 'يطيح ويرجع', { threshold: 5, durationSeconds: 0, windowSeconds: 600 }], ['memory', 'الرام عالي', { threshold: 512, durationSeconds: 180 }], ['cpu', 'المعالج عالي', { threshold: 85, durationSeconds: 180 }]];
const NAME: Record<string, string> = { offline: 'متوقف', restarts: 'يطيح ويرجع بشكل متكرر', memory: 'ياخذ رام كثير', cpu: 'يضغط على المعالج' };
export const RuleForm: React.FC<{ rule?: AlertRule; of?: { server: string; name: string; system?: string }; targets: MonitoringTarget[]; change: Change; onClose: () => void }> = ({ rule, of, targets, change, onClose }) => {
  const [r, setR] = useState<AlertRule>(() => rule ?? { id: newId(), name: '', enabled: true, source: 'memory', connectionId: of?.server ?? 'local', processName: of?.name ?? '', healthCheckId: '', threshold: 512, durationSeconds: 180, windowSeconds: 600, cooldownSeconds: 900, webhookUrl: '' });
  const [more, setMore] = useState(!!rule?.webhookUrl), [busy, setBusy] = useState(false), [err, setErr] = useState(''), set = (x: Partial<AlertRule>) => setR(o => ({ ...o, ...x }));
  const target = targets.find(t => t.connectionId === r.connectionId), names = [...new Set(target?.processes.filter(p => !p.system || p.name === 'cloudflared').map(p => p.name) ?? [])].sort(), now = target?.processes.filter(p => p.name === r.processName) ?? [];
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    const full: AlertRule = { ...r, name: `${of?.system ?? (r.connectionId === 'local' ? `المشروع ${r.processName}` : r.processName)} ${NAME[r.source]}`.slice(0, 120), webhookUrl: r.webhookUrl.trim() };
    const wrong = await change(c => ({ ...c, rules: c.rules.some(x => x.id === r.id) ? c.rules.map(x => (x.id === r.id ? full : x)) : [...c.rules, full] }), rule ? 'انحفظ التعديل.' : 'انضاف التنبيه.');
    setBusy(false); if (wrong) setErr(wrong); else onClose();
  };
  const number = (label: string, min: number, max: number, unit?: string) => <label className="block flex-1 min-w-[9rem]"><span className="label">{label}</span><span className="flex items-center gap-2"><input type="number" required min={min} max={max} className="w-full" value={r.threshold || ''} onChange={e => set({ threshold: +e.target.value })} />{unit && <span className="text-sm text-subtle">{unit}</span>}</span></label>;
  const stays = <Pick label="ويبقى كذا" value={r.durationSeconds} list={[0, 60, 180, 600, 1800]} say={n => (n ? secs(n) : 'من أول لحظة')} onChange={durationSeconds => set({ durationSeconds })} />;
  return (
    <Sheet label={rule ? 'تعديل التنبيه' : 'تنبيه جديد'} onClose={onClose} busy={busy}>
      <form className="space-y-4" onSubmit={save}>
        {of ? <p className="m-0 text-sm text-muted">على <bdi className="text-ink font-semibold">{of.system ?? of.name}</bdi></p> : <div className="flex flex-wrap gap-3">
          {targets.length > 1 && <label className="block flex-1 min-w-[9rem]"><span className="label">السيرفر</span><select className="w-full" value={r.connectionId} onChange={e => set({ connectionId: e.target.value, processName: '' })}>{targets.map(t => <option key={t.connectionId} value={t.connectionId} disabled={!t.connected && t.connectionId !== r.connectionId}>{t.connectionId === 'local' ? 'هذا الجوال' : t.name}{t.connected ? '' : ' (مو موصول)'}</option>)}</select></label>}
          <label className="block flex-1 min-w-[9rem]"><span className="label">البرنامج</span><select required className="w-full" value={r.processName} onChange={e => set({ processName: e.target.value })}><option value="">اختر…</option>{names.map(n => <option key={n}>{n}</option>)}</select></label></div>}
        <div><span className="label">نبّهني إذا</span><div className="flex flex-wrap gap-2" role="group" aria-label="نبّهني إذا">{WHAT.map(([k, l, start]) => <button key={k} type="button" aria-pressed={r.source === k} className={pick(r.source === k)} onClick={() => r.source !== k && set({ source: k, ...start })}>{l}</button>)}</div></div>
        <div className="flex flex-wrap items-end gap-3">
          {r.source === 'offline' && <Pick label="وطوّل" value={r.durationSeconds} list={[0, 60, 180, 600]} say={n => (n ? `أكثر من ${secs(n)}` : 'من أول لحظة')} onChange={durationSeconds => set({ durationSeconds })} />}
          {r.source === 'restarts' && <>{number('كم مرة', 1, 1000)}<Pick label="خلال" value={r.windowSeconds} list={[300, 600, 1800, 3600]} onChange={windowSeconds => set({ windowSeconds })} /></>}
          {r.source === 'memory' && <>{number('وصل', 1, 1e6, 'ميجا')}{stays}</>}
          {r.source === 'cpu' && <>{number('وصل', 1, 1600, '%')}{stays}</>}
        </div>
        {now.length > 0 && (r.source === 'memory' || r.source === 'cpu') && <p className="hint m-0">ياخذ الحين {r.source === 'memory' ? `${Math.round(Math.max(...now.map(p => p.memoryMb)))} ميجا` : `${Math.round(Math.max(...now.map(p => p.cpu)))}%`}.{r.source === 'cpu' && ' نواة وحدة كاملة تنحسب 100%.'}</p>}
        <More on={more} onTurn={() => setMore(!more)}><Hook url={r.webhookUrl} every={r.cooldownSeconds} onChange={set} /></More>
        <Foot busy={busy} err={err} onClose={onClose} />
      </form>
    </Sheet>
  );
};
