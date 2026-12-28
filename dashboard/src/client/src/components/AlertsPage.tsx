import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { useSearchParams } from 'react-router-dom';
import { BellAlertIcon, CheckCircleIcon, ExclamationTriangleIcon, FireIcon, InformationCircleIcon } from '@heroicons/react/24/outline';
import { NAME } from '../brand';
import PageHeader from './PageHeader';
import Tabs from './Tabs';
import Watch from './Watch';
import { clock } from './Chart';
import { Alert, isNote, refreshAlerts, useAlerts } from '../utils/useAlerts';
import { duration, LOCALE } from '../L';

// @group AlertsPage : everything the server had to say, newest first; what it watches; and from which value on it speaks up
const TABS = [['list', 'اللي صار'], ['watch', 'اللي ينراقب'], ['limits', 'حدود الجوال']] as const;
const dayOf = (t: number) => { const d = new Date(t), today = new Date(), days = Math.round((+new Date(today.toDateString()) - +new Date(d.toDateString())) / 864e5); return days === 0 ? 'اليوم' : days === 1 ? 'أمس' : d.toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' }); };

const Row: React.FC<{ a: Alert }> = ({ a }) => {
  const on = !a.resolved && a.level !== 'info', Icon = a.level === 'crit' ? FireIcon : a.level === 'warn' ? ExclamationTriangleIcon : InformationCircleIcon;
  return (
    <li className="flex items-start gap-3 py-3">
      <Icon className={`h-5 w-5 shrink-0 mt-0.5 ${on ? (a.level === 'crit' ? 'text-bad' : 'text-warn') : 'text-faint'}`} aria-hidden="true" />
      <div className="flex-1 min-w-0">
        <p className={`m-0 text-sm break-words ${on ? 'text-ink font-semibold' : 'text-muted'}`}>{a.msg}</p>
        {on ? <p className="m-0 text-xs text-subtle">مستمرة من {duration((Date.now() - a.t) / 1000)}</p>
          : a.level !== 'info' && !isNote(a) && a.resolved ? <p className="m-0 text-xs text-ok flex items-center gap-1"><CheckCircleIcon className="h-4 w-4" aria-hidden="true" />انحلّت بعد {duration((a.resolved - a.t) / 1000)}</p> : null}
      </div>
      <time dateTime={new Date(a.t).toISOString()} className="text-xs text-subtle whitespace-nowrap tabular-nums mt-0.5">{clock(a.t)}</time>
    </li>
  );
};

const ThisDevice: React.FC = () => {
  const can = 'Notification' in window, [state, setState] = useState(can ? Notification.permission : 'denied'), [msg, setMsg] = useState('');
  const allow = async () => { setState(await Notification.requestPermission()); };
  const test = async () => {
    try {
      const reg = await navigator.serviceWorker?.getRegistration(), what = { body: 'كذا بيوصلك التنبيه في هذا الجهاز.', tag: 'test', icon: '/logo192.png' };
      if (reg) await reg.showNotification(NAME, what); else new Notification(NAME, what); setMsg('أرسلته. إذا ما ظهر، فالجهاز نفسه كاتم إشعارات المتصفح.');
    } catch { setMsg('المتصفح ما سمح يطلع الإشعار.'); }
  };
  return (
    <div className="card flex flex-wrap items-center gap-x-4 gap-y-3 mb-4">
      <BellAlertIcon className="h-6 w-6 text-subtle shrink-0" aria-hidden="true" />
      <div className="flex-1 min-w-[14rem]">
        <p className="m-0 text-sm font-semibold">{state === 'granted' ? 'إشعارات هذا الجهاز مفعّلة' : can ? 'إشعارات هذا الجهاز مقفولة' : 'هذا المتصفح ما يدعم الإشعارات'}</p>
        <p className="m-0 text-xs text-subtle">{msg || (state === 'denied' && can ? 'رفضتها من قبل. تفتحها من إعدادات الموقع في المتصفح.' : 'توصلك والداشبورد مفتوح في المتصفح، حتى لو كنت في صفحة ثانية.')}</p>
      </div>
      {state === 'granted' ? <button type="button" className="btn" onClick={test}>جرّب إشعار</button> : state === 'default' ? <button type="button" className="btn-primary" onClick={allow}>فعّل الإشعارات</button> : null}
    </div>
  );
};

const List: React.FC = () => {
  const { alerts, active, loaded } = useAlerts(), [only, setOnly] = useState(false);
  useEffect(() => { void refreshAlerts(); }, []);
  const past = useMemo(() => {
    const days = new Map<string, Alert[]>();
    for (const a of alerts) { if (active.includes(a) || (only && a.level === 'info')) continue; const d = dayOf(a.t); days.set(d, [...(days.get(d) ?? []), a]); }
    return [...days];
  }, [alerts, active, only]);
  if (!loaded) return <p className="note">أجيب التنبيهات…</p>;
  return <>
    <section className={`rounded-lg border p-4 sm:p-5 mb-4 ${active.length ? 'bg-surface border-bad/50' : 'bg-surface border-line'}`} aria-label="المشاكل الحالية">
      {active.length ? <><h2 className="card-title">{active.length === 1 ? 'مشكلة وحدة الحين' : active.length === 2 ? 'مشكلتين الحين' : `${active.length} مشاكل الحين`}</h2><ul className="rows list-none m-0 p-0">{active.map(a => <Row key={`${a.t}${a.key}`} a={a} />)}</ul></>
        : <p className="m-0 flex items-center gap-2.5 text-base font-semibold"><CheckCircleIcon className="h-6 w-6 text-ok" aria-hidden="true" />ما في أي مشكلة الحين</p>}
    </section>
    <ThisDevice />
    <section className="card" aria-labelledby="h-past">
      <div className="card-head !mb-1"><h2 id="h-past" className="card-title flex-1">السجل</h2>
        <div className="flex gap-1.5" role="group" aria-label="وش يظهر">{([[false, 'الكل'], [true, 'المشاكل بس']] as const).map(([v, l]) => <button key={l} type="button" aria-pressed={only === v} onClick={() => setOnly(v)} className={`btn btn-sm ${only === v ? '!bg-accent/15 !border-accent/60 !text-accent' : ''}`}>{l}</button>)}</div></div>
      {past.length ? past.map(([day, list]) => <div key={day}><h3 className="text-xs text-subtle font-semibold mt-4 mb-0">{day}</h3><ul className="rows list-none m-0 p-0">{list.map(a => <Row key={`${a.t}${a.key}`} a={a} />)}</ul></div>)
        : <p className="m-0 py-3 text-sm text-subtle">ما في شي في السجل.</p>}
    </section>
  </>;
};

const LIMITS: [string, string, string, string, number, number][] = [
  ['warnTemp', 'نبّهني إذا وصلت حرارة البطارية', '°', 'أغلب الجوالات ترتاح تحت 40°.', 30, 60], ['critTemp', 'اعتبرها خطر من', '°', 'البطارية تتضرر إذا بقت فوق 45° فترة طويلة.', 35, 70], ['cpuWarn', 'نبّهني إذا وصلت حرارة المعالج', '°', '', 50, 110],
  ['lowBattery', 'اعتبر البطارية منخفضة من', '%', 'ينحسب والشاحن مفصول.', 5, 90], ['memWarnPct', 'نبّهني إذا امتلى الرام', '%', '', 60, 99], ['diskWarnPct', 'نبّهني إذا امتلى التخزين', '%', '', 50, 99], ['diskDropGB', 'نبّهني إذا نقص التخزين في ساعة', 'جيجا', 'يمسك السجل اللي يكبر بدون توقف.', 1, 100],
];
const Limits: React.FC = () => {
  const [form, setForm] = useState<Record<string, string> | null>(null), [saved, setSaved] = useState<Record<string, number>>({}), [msg, setMsg] = useState<[string, boolean] | null>(null), [busy, setBusy] = useState(false);
  const take = (s: any) => { setSaved(s); setForm(Object.fromEntries(LIMITS.map(([k]) => [k, String(s[k] ?? '')]))); };
  useEffect(() => { axios.get('/api/phone-health').then(r => take(r.data.settings)).catch(() => setMsg(['ما قدرت أجيب الحدود. حدّث الصفحة.', false])); }, []);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (!form) return; setMsg(null);
    if (+form.critTemp <= +form.warnTemp) return setMsg(['حد الخطر لازم يكون أعلى من حد التنبيه.', false]);
    setBusy(true);
    try { take((await axios.post('/api/phone-health/settings', Object.fromEntries(LIMITS.map(([k]) => [k, +form[k]])))).data); setMsg(['انحفظت الحدود، وتنحسب من القراءة الجاية.', true]); }
    catch (e: any) { setMsg([e?.response?.data?.error || 'ما انحفظت. جرّب مرة ثانية.', false]); } finally { setBusy(false); }
  };
  if (!form) return msg ? <p className="note note-bad">{msg[0]}</p> : <p className="note">أجيب الحدود…</p>;
  const changed = LIMITS.some(([k]) => +form[k] !== saved[k]);
  return (
    <form onSubmit={save} className="card max-w-[42rem]">
      <div className="rows">{LIMITS.map(([k, label, unit, hint, min, max]) => (
        <label key={k} className="flex items-center gap-4 py-3"><span className="flex-1 min-w-0 text-sm font-medium">{label}{hint && <span className="block text-xs font-normal text-subtle">{hint}</span>}</span>
          <span className="flex items-center gap-2"><input type="number" required min={min} max={max} step="any" value={form[k]} onChange={e => setForm({ ...form, [k]: e.target.value })} className="!w-20 text-center tabular-nums" /><span className="w-9 text-sm text-subtle">{unit}</span></span></label>))}</div>
      <div className="flex flex-wrap items-center gap-3 mt-4"><button type="submit" className="btn-primary" disabled={busy || !changed}>{busy ? 'أحفظ…' : 'حفظ الحدود'}</button>{msg && <span role="status" className={`text-sm ${msg[1] ? 'text-ok' : 'text-bad'}`}>{msg[0]}</span>}</div>
    </form>
  );
};

const AlertsPage: React.FC = () => {
  const [q, setQ] = useSearchParams(), tab = TABS.find(([k]) => k === q.get('tab'))?.[0] ?? 'list';
  return (
    <div dir="rtl">
      <PageHeader title="التنبيهات" subtitle="وش صار في السيرفر ومتى، ووش اللي يراقبه لك ليل ونهار." />
      <Tabs label="أقسام التنبيهات" items={TABS.map(([key, name]) => ({ key, name }))} value={tab} onChange={k => setQ(k === 'list' ? {} : { tab: k }, { replace: true })} />
      {tab === 'list' ? <List /> : tab === 'watch' ? <Watch /> : <Limits />}
    </div>
  );
};
export default AlertsPage;
