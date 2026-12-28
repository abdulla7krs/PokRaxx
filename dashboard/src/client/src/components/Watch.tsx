import React, { useState } from 'react';
import axios from 'axios';
import { ChevronDownIcon, PauseIcon, PencilSquareIcon, PlayIcon, PlusIcon, TrashIcon } from '@heroicons/react/24/outline';
import { AlertRule, HealthCheck, HealthResult, MonitoringConfig, MonitoringSnapshot, MonitoringTarget, RuleState } from '../types/monitoring';
import { CheckForm, pathOf, RuleForm } from './WatchForms';
import Switch from './Switch';
import { sure } from './Ask';
import { useLook } from './Hero';
import { clock } from './Chart';
import { bad, errOf, good, Said, Tone } from './project/shared';
import { duration, Lserver, secs, times } from '../L';

// @group Watch : what the server watches day and night: every program, and any address. One line and one switch each; what exactly sets
// it off is one tap away. Whatever it finds is listed under «اللي صار» and sent to the devices that allowed notifications.
const held = (s: number) => (s ? ` وبقى كذا ${secs(s)}` : '');
export const sayRule = (r: AlertRule): string => (r.source === 'offline' ? `إذا وقف${r.durationSeconds >= 60 ? ` أكثر من ${duration(r.durationSeconds)}` : ''}` : r.source === 'restarts' ? `إذا طاح ورجع ${times(r.threshold)} خلال ${duration(r.windowSeconds)}`
  : r.source === 'memory' ? `إذا الرام وصل ${r.threshold} ميجا${held(r.durationSeconds)}` : r.source === 'cpu' ? `إذا المعالج وصل ${r.threshold}%${held(r.durationSeconds)}` : 'إذا ما رد');
const brief = (r: AlertRule) => (r.source === 'offline' ? 'وقف' : r.source === 'restarts' ? 'صار يطيح ويرجع' : r.source === 'memory' ? `وصل رامه ${r.threshold} ميجا` : `وصل معالجه ${r.threshold}%`);
const nowOf = (r: AlertRule, s?: RuleState): [string, Tone] => {
  if (!r.enabled) return ['موقّف', '']; if (!s || s.status === 'unknown' || s.value == null) return ['ما في قياس للحين', ''];
  const v = s.value, what = r.source === 'offline' ? (v ? 'واقف' : 'شغّال') : r.source === 'restarts' ? (v ? `طاح ورجع ${times(v)}` : 'ما طاح') : `ياخذ ${Math.round(v)}${r.source === 'memory' ? ' ميجا' : '%'}${v >= r.threshold ? `، والحد ${r.threshold}` : ''}`;
  return s.status === 'firing' ? [what, 'bad'] : s.status === 'pending' ? [`${what}، وينبهك إذا طوّل`, 'warn'] : [what, 'ok'];
};
const checkNow = (c: HealthCheck, h?: HealthResult): [string, Tone] => {
  if (!c.enabled) return ['موقّف', '']; if (!h?.checkedAt) return ['أول فحص خلال لحظات…', ''];
  const ago = Math.max(0, Date.now() - h.checkedAt), when = ago < 60e3 ? `قبل ${secs(Math.max(1, ago / 1000))}` : clock(h.checkedAt);
  if (h.status === 'unhealthy') return [`ما يرد. ${Lserver(h.message)}، ${when}`, 'bad'];
  if (h.consecutiveFailures) return [`ما رد ${times(h.consecutiveFailures)}. ${Lserver(h.message)}، ${when}`, 'warn'];
  return [`يرد خلال ${Math.round(h.latencyMs ?? 0)} مللي ثانية، ${when}`, 'ok'];
};
const TEXT: Record<Tone, string> = { ok: 'text-ok', warn: 'text-warn', bad: 'text-bad', '': 'text-subtle' }, WORST: Tone[] = ['bad', 'warn', 'ok', ''];
const worst = (t: Tone[]) => WORST.find(w => t.includes(w)) ?? '';
interface Program { key: string; server: string; name: string; system?: string; rules: AlertRule[] }
export type Change = (edit: (c: MonitoringConfig) => MonitoringConfig, done: string) => Promise<string | null>;

const Watch: React.FC = () => {
  const [snap, setSnap] = useState<MonitoringSnapshot | null>(null), [targets, setTargets] = useState<MonitoringTarget[]>([]), [msg, setMsg] = useState<Said | null>(null), [open, setOpen] = useState('');
  const [form, setForm] = useState<{ check?: HealthCheck | 'new'; rule?: AlertRule | 'new'; of?: Program } | null>(null);
  const load = async () => { const [s, t] = await Promise.all([axios.get('/api/monitoring'), axios.get('/api/monitoring/targets').catch(() => null)]); setSnap(s.data); if (t) setTargets(t.data); };
  useLook(async () => { try { await load(); } catch (e) { if (!snap) setMsg(bad(Lserver(errOf(e)))); throw e; } }, 5000);
  // every change is made on the newest state of the server, so two open pages (or a project that was just added) never undo each other
  const change: Change = async (edit, done) => {
    setMsg(null);
    for (let go = 0; ; go++) {
      try { const { config } = (await axios.get<MonitoringSnapshot>('/api/monitoring')).data; setSnap((await axios.put('/api/monitoring/config', edit(config))).data); setMsg(good(done)); setTimeout(() => { load().catch(() => {}); }, 1500); return null; }
      catch (e: any) { if (e?.response?.status === 409 && go < 3) continue; const text = Lserver(errOf(e)); if (!form) setMsg(bad(text)); return text; }
    }
  };
  if (!snap) return <p className={`note ${msg ? 'note-bad' : ''}`}>{msg?.text ?? 'أجيب اللي ينراقب…'}</p>;
  const { config } = snap, stateOf = (r: AlertRule) => snap.ruleStates.find(s => s.ruleId === r.id), paused = config.maintenanceUntil && config.maintenanceUntil > Date.now() ? config.maintenanceUntil : 0;

  const programs = new Map<string, Program>(), add = (server: string, name: string, system?: string) => { const key = `${server} ${name}`; if (!programs.has(key)) programs.set(key, { key, server, name, system, rules: [] }); return programs.get(key)!; };
  for (const t of targets) for (const p of t.processes) if (t.connectionId === 'local' && !p.system) add('local', p.name);
  for (const r of config.rules) if (r.source !== 'health') add(r.connectionId, r.processName, targets.find(t => t.connectionId === r.connectionId)?.processes.find(p => p.name === r.processName)?.system).rules.push(r);
  const toneOf = (p: Program) => worst(p.rules.map(r => nowOf(r, stateOf(r))[1])), rank = (p: Program) => WORST.indexOf(toneOf(p)) * (toneOf(p) === 'ok' || toneOf(p) === '' ? 0 : 1) - (toneOf(p) === 'bad' ? 9 : toneOf(p) === 'warn' ? 5 : 0) + (p.system ? 20 : 0);
  const list = [...programs.values()].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)), serverName = (id: string) => targets.find(t => t.connectionId === id)?.name || id;

  const turn = (p: Program, on: boolean) => change(c => {
    const mine = (r: AlertRule) => r.source !== 'health' && r.connectionId === p.server && r.processName === p.name;
    if (c.rules.some(mine)) return { ...c, rules: c.rules.map(r => (mine(r) ? { ...r, enabled: on } : r)) };
    const base = { enabled: true, connectionId: p.server, processName: p.name, healthCheckId: '', windowSeconds: 600, cooldownSeconds: 900, webhookUrl: '' }, id = p.name.replace(/[^\w-]/g, '-').slice(0, 60);
    return { ...c, rules: [...c.rules, { ...base, id: `auto-offline-${id}`, name: `المشروع ${p.name} متوقف`, source: 'offline', threshold: 0, durationSeconds: 180 }, { ...base, id: `auto-restarts-${id}`, name: `المشروع ${p.name} يطيح ويرجع بشكل متكرر`, source: 'restarts', threshold: 5, durationSeconds: 0 }] };
  }, on ? `صار ينبهك على ${p.name}.` : `ما عاد ينبهك على ${p.name}.`);
  const edit = 'btn-icon', gone = 'btn-icon hover:!text-bad';
  return (
    <div className="space-y-4">
      {msg && !form && <p role="status" className={`note note-${msg.tone}`}>{msg.text}</p>}
      <section className="card flex flex-wrap items-center gap-x-4 gap-y-3" aria-label="إيقاف مؤقت">
        <div className="flex-1 min-w-[14rem]"><p className={`m-0 text-sm font-semibold ${paused ? 'text-warn' : ''}`}>{paused ? `تنبيهات البرامج موقوفة لين ${clock(paused)}` : 'تنبيهات البرامج شغّالة'}</p>
          <p className="m-0 text-xs text-subtle">{paused ? 'ترجع لحالها في وقتها، ولو بقى شي طايح وقتها ينبهك عليه. حرارة الجوال وبطاريته ما تتوقف تنبيهاتها.' : 'لو بتشتغل على مشاريعك وما تبغى إزعاج، وقّفها ساعة.'}</p></div>
        <button type="button" className="btn" onClick={() => change(c => ({ ...c, maintenanceUntil: paused ? null : Date.now() + 3600e3 }), paused ? 'رجعت التنبيهات.' : 'وقفت التنبيهات ساعة.')}>{paused ? <><PlayIcon />رجّعها الحين</> : <><PauseIcon />وقّفها ساعة</>}</button>
      </section>

      <section className="card" aria-labelledby="w-programs">
        <div className="card-head !mb-1"><div className="flex-1 min-w-[14rem]"><h2 id="w-programs" className="card-title">البرامج</h2><p className="hint m-0">كل مشروع جديد يدخل هنا لحاله.</p></div><button type="button" className="btn btn-sm" onClick={() => setForm({ rule: 'new' })}><PlusIcon />تنبيه جديد</button></div>
        {!list.length ? <p className="m-0 py-3 text-sm text-subtle">ما في برامج للحين.</p> : <ul className="rows list-none m-0 p-0">{list.map(p => {
          const on = p.rules.some(r => r.enabled), tone = toneOf(p), wrong = p.rules.map(r => nowOf(r, stateOf(r))).filter(n => n[1] === 'bad' || n[1] === 'warn'), live = p.rules.filter(r => r.enabled), title = p.system ?? p.name;
          return <li key={p.key}>
            <div className="flex items-center gap-3 py-3">
              <button type="button" className="keep flex-1 min-w-0 text-start flex items-start gap-3" aria-expanded={open === p.key} onClick={() => setOpen(open === p.key ? '' : p.key)}>
                <span className={`dot mt-1.5 ${on && tone ? `dot-${tone}` : ''}`} />
                <span className="flex-1 min-w-0"><span className="block font-semibold text-sm break-words"><bdi>{title}</bdi></span>{p.server !== 'local' && <span className="block text-xs text-muted">في <bdi>{serverName(p.server)}</bdi></span>}
                  <span className={`block text-xs ${on && wrong.length ? TEXT[tone] : 'text-subtle'}`}>{!on ? 'ما ينبهك عليه' : wrong.length ? wrong.map(n => n[0]).join('، ') : `ينبهك إذا ${live.map(brief).join('، أو ')}`}</span></span>
                <ChevronDownIcon className={`h-4 w-4 mt-1 text-subtle shrink-0 transition-transform ${open === p.key ? 'rotate-180' : ''}`} aria-hidden="true" />
              </button>
              <Switch on={on} label={`ينبهني على ${title}`} onChange={() => turn(p, !on)} />
            </div>
            {open === p.key && <div className="pb-4 ps-5">
              <ul className="rows list-none m-0 p-0">{p.rules.map(r => { const [t, k] = nowOf(r, stateOf(r)), failed = snap.events.find(e => e.ruleId === r.id && e.delivery !== 'none')?.delivery === 'failed'; return (
                <li key={r.id} className="flex items-center gap-2 py-2"><span className="flex-1 min-w-0 text-sm"><span className="block">{sayRule(r)}</span><span className={`block text-xs ${TEXT[k]}`}>{t}</span>{failed && <span className="block text-xs text-warn">آخر إرسال للعنوان الخارجي ما وصل</span>}</span>
                  <button type="button" className={edit} title="تعديل" aria-label={`تعديل: ${sayRule(r)}`} onClick={() => setForm({ rule: r, of: p })}><PencilSquareIcon /></button>
                  <button type="button" className={gone} title="حذف" aria-label={`حذف: ${sayRule(r)}`} onClick={async () => { if (await sure({ title: 'تحذف هذا التنبيه؟', text: <>ما عاد ينبهك {sayRule(r)}: <bdi>{title}</bdi></>, yes: 'احذفه', danger: true })) await change(c => ({ ...c, rules: c.rules.filter(x => x.id !== r.id) }), 'انحذف التنبيه.'); }}><TrashIcon /></button></li>); })}</ul>
              <button type="button" className="btn btn-sm mt-2" onClick={() => setForm({ rule: 'new', of: p })}><PlusIcon />تنبيه ثاني على {p.system ? title : <bdi>{p.name}</bdi>}</button>
            </div>}
          </li>; })}</ul>}
      </section>

      <section className="card" aria-labelledby="w-sites">
        <div className="card-head !mb-1"><div className="flex-1 min-w-[14rem]"><h2 id="w-sites" className="card-title">المواقع والعناوين</h2><p className="hint m-0">السيرفر يفتح العنوان كل شوي، وينبهك إذا ما رد.</p></div><button type="button" className="btn btn-sm" onClick={() => setForm({ check: 'new' })}><PlusIcon />عنوان جديد</button></div>
        {!config.healthChecks.length ? <p className="m-0 py-3 text-sm text-subtle">ما في عناوين تنراقب. زيد موقعك عشان تعرف أول ما يوقف.</p> : <ul className="rows list-none m-0 p-0">{config.healthChecks.map(c => {
          const h = snap.healthResults.find(x => x.checkId === c.id), [t, tone] = checkNow(c, h), tells = config.rules.some(r => r.source === 'health' && r.healthCheckId === c.id && r.enabled);
          return <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
            <span className={`dot self-start mt-1.5 ${tone ? `dot-${tone}` : ''}`} />
            <span className="flex-1 min-w-[12rem]"><span className="block font-semibold text-sm break-words">{c.name}</span><span className="block"><bdi dir="ltr" className="path">{pathOf(c)}</bdi></span><span className={`block text-xs ${tone === 'ok' ? 'text-subtle' : TEXT[tone]}`}>{t}</span>{c.enabled && !tells && <span className="block text-xs text-warn">يفحصه بس ما ينبهك</span>}</span>
            <span className="flex items-center gap-1 ms-auto"><button type="button" className={edit} title="تعديل" aria-label={`تعديل ${c.name}`} onClick={() => setForm({ check: c })}><PencilSquareIcon /></button>
              <button type="button" className={gone} title="حذف" aria-label={`حذف ${c.name}`} onClick={async () => { if (await sure({ title: `تحذف «${c.name}»؟`, text: 'ما عاد ينفحص، وينحذف تنبيهه معه.', yes: 'احذفه', danger: true })) await change(x => ({ ...x, healthChecks: x.healthChecks.filter(y => y.id !== c.id), rules: x.rules.filter(r => r.source !== 'health' || r.healthCheckId !== c.id) }), 'انحذف العنوان.'); }}><TrashIcon /></button>
              <Switch on={c.enabled} label={`يفحص ${c.name}`} onChange={() => change(x => ({ ...x, healthChecks: x.healthChecks.map(y => (y.id === c.id ? { ...y, enabled: !c.enabled } : y)) }), c.enabled ? `ما عاد يفحص ${c.name}.` : `رجع يفحص ${c.name}.`)} /></span>
          </li>; })}</ul>}
      </section>
      {form?.check && <CheckForm check={form.check === 'new' ? undefined : form.check} rule={form.check === 'new' ? undefined : config.rules.find(r => r.source === 'health' && r.healthCheckId === (form.check as HealthCheck).id)} change={change} onClose={() => setForm(null)} />}
      {form?.rule && <RuleForm rule={form.rule === 'new' ? undefined : form.rule} of={form.of} targets={targets} change={change} onClose={() => setForm(null)} />}
    </div>
  );
};
export default Watch;
