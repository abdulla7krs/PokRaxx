// @group SelfRepair : «الإصلاح الذاتي». One button puts everything right: the server's own files are checked, leftovers and caches go,
// every project gets a quick restart (one after the other, never two at once), then the programs the server runs on, and the dashboard
// itself last. A lighter check runs by itself every night, and when memory or storage gets tight: it repairs what is broken and cleans,
// but leaves healthy projects alone.
// Every step is written down before it is done, so a run that is cut off (the last step always is: the dashboard restarts itself)
// goes on where it was.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { configPath, getConfigDir } from '../utils/config-dir';
import { allProcs, sandboxes, wait } from '../utils/procTree';
import { nextAt, phoneNow, phoneZone } from '../utils/phoneTime';
import { registerTrace } from '../utils/projectEvents';
import { pm2Find, pm2List, pm2Restart, saveList, savedList } from '../utils/pm2Control';
import { memory, serverUptime } from '../utils/realSystem';
import { isIsolated, readStart } from '../utils/sandbox';
import { busyWith, isRepairing, setRepairing } from '../utils/serverBusy';
import { isModule, isSystemProgram, systemLabel } from '../utils/systemPrograms';
import { alertActive, recordHealthEvent } from '../routes/phoneHealth';
import { projectOf } from './projectRemoval';
import { findTunnel } from './tunnelRoutes';
import { atStart } from './repair/startCheck';
import { checkConfig, checkDatabase, checkServerFiles, Findings, lockSecrets, merge, nothing } from './repair/files';
import { Cleaned, cleanCaches, cleanGone, cleanLogs, cleanTemp, endStrays, freeBytes } from './repair/clean';
import { Outcome, quickRestart } from './repair/quickRestart';
import { restartHelper, restartTunnel, secondTunnelRuns, ServiceOutcome, watchSites } from './repair/baseServices';
import { callDoorman } from './repair/doorman';

export type Kind = 'full' | 'daily' | 'pressure';
export interface Step { key: string; label: string; state: 'wait' | 'run' | 'ok' | 'warn' | 'bad' | 'skip'; note?: string; at?: number; ms?: number }
export interface Report {
  id: string; kind: Kind; started: number; ended?: number; ok?: boolean; why?: string; steps: Step[]; resumed: number;
  found: string[]; fixed: string[]; left: string[]; notes: string[]; cleaned: Cleaned[]; freed: number; checked: number;
  projects: Outcome[]; services: ServiceOutcome[]; sites: { host: string; downMs: number; checks: number }[]; dashboardMs?: number;
  memBefore?: number; memAfter?: number;
  now?: { id: number; name: string; gone: number }; // the project (or -1: the dashboard) that is switched off at this moment
}
interface Saved { auto: boolean; run?: Report | null; last?: Report; lastAuto?: Report; day?: string; dayAt?: number; pressureAt?: number }

const APPS = process.env.EZPM2GUI_APPS_DIR || '/root/apps';
const FILE = configPath('self-repair.json'), AT = 4 * 60 + 20; // 4:20 at night on the phone's clock
const load = (): Saved => { try { return { auto: true, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch { return { auto: true }; } };
let state = load();
const save = () => { try { fs.writeFileSync(FILE + '.tmp', JSON.stringify(state), { mode: 0o600 }); fs.renameSync(FILE + '.tmp', FILE); } catch (e) { console.error('self-repair state could not be saved:', (e as Error).message); } };
const ownId = () => (process.env.pm_id !== undefined && /^\d+$/.test(process.env.pm_id) ? Number(process.env.pm_id) : null);
const usedPct = () => { const m = memory(); return Math.round(100 * m.used / m.total); };
const isProject = (p: any) => !isSystemProgram(p) && !/^cron-/.test(String(p.name));
const isUp = (p: any) => ['online', 'launching', 'errored', 'waiting restart', 'stopping'].includes(p.pm2_env?.status); // everything but "stopped": that is the owner's choice

// ---------- what a run consists of ----------
const step = (key: string, label: string): Step => ({ key, label, state: 'wait' });
async function plan(kind: Kind): Promise<Step[]> {
  const first = [step('files', 'أفحص ملفات السيرفر ونسخها الاحتياطية'), step('projects', 'أفحص المشاريع'), step('strays', 'أوقّف البرامج الضايعة والمعلّقة'), step('clean', 'أنظّف المخلفات والملفات المؤقتة')];
  if (kind !== 'full') return [...first, step('services', 'أفحص برامج النظام'), step('verify', 'أتأكد إن كل شي شغّال')];
  const list = await pm2List();
  return [...first, ...list.filter(isProject).sort((a, b) => a.pm_id - b.pm_id).map(p => step(`p:${p.pm_id}:${p.name}`, `أعيد تشغيل ${p.name}`)),
    step('helpers', 'أعيد تشغيل البرامج المساعدة'), step('tunnel', 'أعيد تشغيل نفق المواقع، وبديل مؤقت يشيل المواقع'),
    step('dashboard', 'أعيد تشغيل لوحة التحكم نفسها'), step('verify', 'أتأكد إن كل شي رجع')];
}
function take(r: Report, f: Findings, s?: Step) { r.found.push(...f.found); r.fixed.push(...f.fixed); r.left.push(...f.left); r.checked += f.ok; if (s && f.left.length) s.state = 'warn'; }

async function checkSaved(): Promise<Findings> {
  const out = nothing(); if (serverUptime() < 180) return out; // PM2 may still be loading its list after a restart of the phone
  const list = (await pm2List()).filter(p => !isModule(p)), saved = savedList(), key = (x: any[]) => x.map(p => String(p.name)).sort().join('\n');
  if (saved && key(saved) === key(list) && !saved.some(e => e.status === 'stopped' && list.some(p => p.name === e.name && p.pm2_env?.status === 'online'))) { out.ok++; return out; }
  if (list.some(p => ['stopping', 'launching'].includes(p.pm2_env?.status))) return out;
  out.found.push(saved ? 'قائمة التشغيل التلقائي ما كانت مطابقة للبرامج الشغّالة' : 'قائمة التشغيل التلقائي خربانة');
  await saveList(); if (savedList()) out.fixed.push('كتبت قائمة التشغيل التلقائي من جديد'); else out.left.push('ما قدرت أكتب قائمة التشغيل التلقائي');
  return out;
}
const envFiles = () => { const out: string[] = []; try { for (const d of fs.readdirSync(APPS)) { if (d.startsWith('.')) continue; const f = path.join(APPS, d, '.env'); try { if (fs.lstatSync(f).isFile()) out.push(f); } catch { /* none */ } } } catch { /* no projects */ } return out; };
async function checkFiles(): Promise<Findings> {
  const core = (await pm2List()).filter(p => isSystemProgram(p) && !isModule(p)), dirs = [...new Set(core.map(p => String(p.pm2_env?.pm_cwd || '')).filter(d => d && d !== '/'))].filter(d => fs.existsSync(d));
  const secret = /(^|\/)(secret|token|google_secret|\w+_key|auth(-tokens)?\.json|\w*(sessions|grants)\.json|dump\.pm2(\.bak)?)$/, secrets: string[] = [];
  for (const d of [...dirs, getConfigDir(), configPath('guests')]) { try { for (const f of fs.readdirSync(d)) if (secret.test('/' + f)) secrets.push(path.join(d, f)); } catch { /* not there */ } }
  let f = merge(checkConfig(), checkDatabase(false));
  f = merge(f, checkServerFiles(dirs)); f = merge(f, lockSecrets([...secrets, ...envFiles()]));
  return merge(f, await checkSaved());
}
// a project that says it runs but has nothing running inside, or that fell over and was given up
async function broken(): Promise<{ p: any; why: string }[]> {
  const list = (await pm2List()).filter(isProject), boxes = await sandboxes(await allProcs()), out: { p: any; why: string }[] = [];
  for (const p of list) {
    if (p.pm2_env?.status === 'errored') out.push({ p, why: 'طاح وما رجع' });
    else if (p.pm2_env?.status === 'online' && isIsolated(p.name) && Date.now() - (p.pm2_env.pm_uptime || 0) > 90e3 && !boxes.some(b => b.name === p.name && b.mode !== 'term' && b.mode !== 'deps')) out.push({ p, why: 'مكتوب شغّال وما في شي شغّال داخله' });
  }
  return out;
}

// ---------- the steps ----------
let leaving = false; // the dashboard is about to restart itself: the rest of the run belongs to the next one
async function restartOne(r: Report, p: any, s?: Step): Promise<Outcome> {
  if (s) { s.note = 'أجهّز ملفاته أول، عشان يرجع أسرع'; save(); }
  const o = await quickRestart(p, { onDown: gone => { r.now = { id: p.pm_id, name: p.name, gone }; if (s) s.note = undefined; save(); } });
  if (s) s.note = undefined; r.projects.push(o); r.now = undefined;
  if (o.unsure) { r.left.push(`${p.name} اشتغل، بس ما قال في سجله إنه اتصل. افتح سجله وشوف السبب`); if (s) { s.state = 'warn'; s.note = 'اشتغل، بس ما قال إنه اتصل'; } }
  save(); return o;
}
// the run was cut off while a project was switched off: that one comes first
async function finishCut(r: Report): Promise<void> {
  const n = r.now; if (!n || n.id < 0) return;
  const p = await pm2Find(n.id), on = p?.pm2_env?.status === 'online', s = r.steps.find(x => x.key === `p:${n.id}:${n.name}`);
  if (p && p.name === n.name) {
    const o: Outcome = on && p.pm2_env.pm_uptime > n.gone ? { name: n.name, ok: true, downMs: p.pm2_env.pm_uptime - n.gone, tries: 1 } : await quickRestart(p, { at: n.gone, onlyStart: !on });
    r.projects.push(o); if (s) { s.state = o.ok ? 'ok' : 'bad'; s.note = o.why; } if (!o.ok) r.left.push(`${n.name} ما رجع بعد محاولتين: ${o.why}. افتح سجله وشوف السبب`);
  }
  r.now = undefined; save();
}
const DO: Record<string, (s: Step, r: Report, again: boolean) => Promise<void>> = {
  async files(s, r) { take(r, await checkFiles(), s); s.note = r.found.length ? undefined : 'كلها سليمة'; },
  async projects(s, r) {
    let bad = await broken(); if (bad.length) { await wait(10000); const again = await broken(); bad = again.filter(b => bad.some(x => x.p.pm_id === b.p.pm_id)); }
    for (const b of bad) {
      r.found.push(`${b.p.name}: ${b.why}`); if (r.kind === 'full') continue; // it gets its restart anyway
      const o = await restartOne(r, b.p);
      if (o.ok) r.fixed.push(`رجّعت ${b.p.name} يشتغل`); else { r.left.push(`${b.p.name} ما رضى يشتغل: ${o.why}. افتح سجله وشوف السبب`); s.state = 'warn'; }
    }
    const list = await pm2List(); let names: string[] = []; try { names = fs.readdirSync(APPS, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.')).map(d => d.name); } catch { /* none */ }
    for (const n of names) if (!list.some(p => projectOf(p) === n)) r.notes.push(`المشروع ${n} له ملفات بس ما له برنامج يشتغل${isIsolated(n) && !readStart(n) ? ' (وما له أمر تشغيل)' : ''}. شغّله من صفحته أو احذفه`);
    if (!bad.length) s.note = 'كلها سليمة';
  },
  async strays(s, r) { const ended = await endStrays(); for (const what of ended) { r.found.push(what); r.fixed.push(`وقّفت ${what}`); } s.note = ended.length ? undefined : 'ما في شي ضايع'; },
  async clean(s, r) {
    const before = freeBytes(), full = r.kind === 'full', put = (label: string, bytes: number) => { if (bytes > 0) r.cleaned.push({ label, bytes }); };
    put('مخزن تنزيل المكتبات', await cleanCaches()); put('ملفات مؤقتة قديمة', await cleanTemp(full ? 2 : 3)); put('سجلات قديمة', await cleanLogs());
    const gone = await cleanGone(); put('بقايا مشاريع محذوفة', gone.bytes); if (gone.names.length) r.fixed.push(`مسحت بقايا مشاريع ما عادت موجودة: ${gone.names.join('، ')}`);
    for (const n of gone.versionsOnly) r.notes.push(`في نسخ محفوظة لمشروع ما عاد موجود (${n}). ما لمستها`);
    const sum = r.cleaned.reduce((a, c) => a + c.bytes, 0); r.freed = Math.max(sum, before ? freeBytes() - before : 0);
  },
  async helpers(s, r) { for (const p of (await pm2List()).filter(isModule)) { if (r.services.some(x => x.name === p.name)) continue; const o = await restartHelper(p); r.services.push(o); save(); if (!o.ok) s.state = 'warn'; } },
  async tunnel(s, r) {
    const p = (await pm2List()).find(x => x.name === 'cloudflared'); if (!p) { s.state = 'skip'; return; }
    const watch = await watchSites(); let o: ServiceOutcome;
    try { o = await restartTunnel(p); } finally { r.sites = watch.stop(); }
    r.services.push(o); s.note = o.note; if (!o.ok) { s.state = 'bad'; r.left.push('نفق المواقع (cloudflared) ما رجع يتصل'); }
  },
  async dashboard(s, r, again) {
    if (again) { r.dashboardMs = Math.max(0, listeningAt - (r.now?.gone || listeningAt)); r.now = undefined; return; }
    const id = ownId(); if (id === null) { s.state = 'skip'; s.note = 'اللوحة مو شغّالة تحت PM2'; return; }
    if (secondTunnelRuns()) { s.state = 'skip'; s.note = 'خليتها، لأن النفق المؤقت شغّال منها'; return; }
    r.now = { id: -1, name: 'dashboard', gone: Date.now() }; leaving = true; save();
    if (process.env.EZ_GUEST_PORTAL !== '0') callDoorman(parseInt(process.env.EZ_GUEST_PORT || '3201', 10), process.env.EZ_GUEST_HOST || '127.0.0.1');
    await wait(400); void pm2Restart(id).catch(() => { /* this program ends in the middle of the answer */ });
    await wait(45000); leaving = false; r.now = undefined; throw new Error('ما قدرت أعيد تشغيل اللوحة');
  },
  async services(s, r) {
    for (const p of (await pm2List()).filter(isSystemProgram)) {
      if (p.pm_id === ownId()) continue; const label = systemLabel(p.name).label, e = p.pm2_env || {}; let why = '';
      if (e.status !== 'online') why = 'واقف'; else if (Date.now() - (e.pm_uptime || 0) < 60e3) continue;
      else if (p.name === 'cloudflared') { const off = async () => { const t = await findTunnel(); return !!t && !t.ready; }; if (await off()) { await wait(20000); if (await off()) why = 'مو موصول بالإنترنت'; } }
      if (!why) { r.checked++; continue; }
      r.found.push(`${label}: ${why}`); const o = await (p.name === 'cloudflared' ? restartTunnel(p) : restartHelper(p)); r.services.push(o);
      if (o.ok) r.fixed.push(`رجّعت ${label}`); else { r.left.push(`${label} ما رجع`); s.state = 'warn'; }
    }
  },
  async verify(s, r) {
    const wrong = async () => { const list = await pm2List(), out: string[] = []; for (const p of list) if (isUp(p) && p.pm2_env?.status !== 'online' && !r.projects.some(o => o.name === p.name && !o.ok)) out.push(isSystemProgram(p) ? systemLabel(p.name).label : p.name); const t = await findTunnel(); if (t && !t.ready) out.push(systemLabel('cloudflared').label); return out; };
    let w = await wrong(); for (let i = 0; i < 12 && w.length; i++) { await wait(5000); w = await wrong(); }
    if (w.length) { s.state = 'bad'; r.left.push(`مو شغّال: ${[...new Set(w)].join('، ')}`); }
  },
};
async function project(s: Step, r: Report): Promise<void> {
  const [, id, name] = s.key.split(':'), p = await pm2Find(Number(id));
  if (!p || p.name !== name) { s.state = 'skip'; s.note = 'ما عاد موجود'; return; }
  if (!isUp(p)) { s.state = 'skip'; s.note = 'كان موقّف، خليته'; r.projects.push({ name, ok: true, downMs: 0, tries: 0, skipped: 'كان موقّف من قبل، خليته' }); return; }
  if (r.projects.filter(o => !o.ok).length >= 2) { s.state = 'skip'; s.note = 'ما لمسته'; r.projects.push({ name, ok: true, downMs: 0, tries: 0, skipped: 'ما لمسته، لأن أكثر من مشروع ما رجع' }); return; }
  const o = await restartOne(r, p, s);
  if (!o.ok) { s.state = 'bad'; s.note = o.why; r.left.push(`${name} ما رجع بعد محاولتين: ${o.why}. افتح سجله وشوف السبب`); }
}
let started = Date.now(), listeningAt = Date.now();
async function go(r: Report): Promise<void> {
  setRepairing(true);
  try {
    await finishCut(r);
    for (const s of r.steps) {
      if (s.state !== 'wait' && s.state !== 'run') continue;
      const again = s.state === 'run'; s.state = 'run'; s.at ||= Date.now(); save();
      try { if (s.key.startsWith('p:')) await project(s, r); else if (DO[s.key]) await DO[s.key](s, r, again); else s.state = 'skip'; // a step an older version planned
        if ((s.state as string) === 'run') s.state = 'ok'; }
      catch (e: any) { s.state = 'bad'; s.note = e.message; r.left.push(`${s.label}: ${e.message}`); }
      s.ms = Date.now() - s.at; save();
    }
    r.ended = Date.now(); r.memAfter = usedPct(); r.ok = !r.left.length && r.projects.every(o => o.ok) && r.services.every(o => o.ok);
    if (r.kind === 'full') state.last = r; else state.lastAuto = r;
    state.run = null; save();
    const names = r.left.slice(0, 2).join('. ');
    if (r.left.length) recordHealthEvent('self-repair', 'warn', `الإصلاح الذاتي لقى شي ما قدر يصلحه: ${names}`);
    else if (r.kind !== 'full' && r.fixed.length) recordHealthEvent('self-repair', 'info', `الفحص التلقائي صلّح: ${r.fixed.slice(0, 3).join('، ')}`);
  } finally { if (!leaving) setRepairing(false); }
}

// the last reports name every project; a deleted one is taken out of them
const reports = () => [state.last, state.lastAuto].filter(Boolean) as Report[];
const says = (name: string) => { const re = new RegExp(`(^|[^a-z0-9_-])${name}([^a-z0-9_-]|$)`); return (t: string) => re.test(t); };
registerTrace({
  key: 'repairs', label: 'ذكره في تقارير الإصلاح', hidden: true,
  count: name => { const it = says(name); return reports().filter(r => r.projects.some(o => o.name === name) || r.steps.some(s => s.key.endsWith(`:${name}`)) || [...r.found, ...r.fixed, ...r.left, ...r.notes].some(it)).length; },
  remove: name => {
    const it = says(name);
    for (const r of reports()) { r.projects = r.projects.filter(o => o.name !== name); r.steps = r.steps.filter(s => !s.key.endsWith(`:${name}`)); for (const k of ['found', 'fixed', 'left', 'notes'] as const) r[k] = r[k].filter(t => !it(t)); }
    save();
  },
});

// ---------- starting, by hand or by itself ----------
// the update installer and library installs outside the dashboard also use the caches this empties
async function installing(): Promise<string | null> {
  for (const p of (await allProcs()).values()) if (/^npm (i|install|ci|add|update|rebuild)\b|\bpip3? install\b/.test(p.cmd) || /ezupdate\.sh/.test(p.cmd)) return 'في مكتبات تنثبت على السيرفر الحين';
  return null;
}
export async function repairBusy(): Promise<string | null> { if (state.run || isRepairing()) return 'الإصلاح شغّال الحين'; return busyWith() || installing(); }
export async function startRepair(kind: Kind, why?: string): Promise<Report> {
  const no = await repairBusy(); if (no) throw Object.assign(new Error(no), { status: 409 });
  if (state.run) throw Object.assign(new Error('الإصلاح شغّال الحين'), { status: 409 });
  const r: Report = { id: crypto.randomBytes(5).toString('hex'), kind, why, started: Date.now(), steps: [], resumed: 0, found: [], fixed: [], left: [], notes: [], cleaned: [], freed: 0, checked: 0, projects: [], services: [], sites: [], memBefore: usedPct() };
  state.run = r; setRepairing(true);
  try { r.steps = await plan(kind); } catch (e) { state.run = null; setRepairing(false); throw e; }
  if (kind !== 'full') { state.day = phoneNow().day; state.dayAt = Date.now(); if (kind === 'pressure') state.pressureAt = Date.now(); }
  save(); void go(r); return r;
}
export function setAuto(on: boolean): void { state.auto = on; save(); }
export const repairView = async () => ({
  auto: state.auto, run: state.run || null, last: state.last || null, lastAuto: state.lastAuto || null, busy: state.run ? null : await repairBusy(),
  next: state.auto ? nextAt(AT) : null, zone: phoneZone(), projects: (await pm2List()).filter(p => isProject(p) && isUp(p)).map(p => p.name),
});
async function tick(): Promise<void> {
  if (!state.auto || state.run || serverUptime() < 600 || Date.now() - started < 300e3) return;
  const n = phoneNow(); if (!state.dayAt) { state.dayAt = Date.now(); state.day = n.day; save(); return; } // counts from the first start with this feature
  const due = state.day !== n.day && (n.minutes >= AT && n.minutes < AT + 120 || Date.now() - state.dayAt > 30 * 3600e3);
  const tight = ['mem', 'disk', 'disk-drop'].find(alertActive), press = tight && Date.now() - (state.pressureAt || 0) > 6 * 3600e3;
  if (!due && !press) return; if (await repairBusy()) return; // later, when the upload or install is done
  await startRepair(due ? 'daily' : 'pressure', due ? undefined : tight === 'mem' ? 'الذاكرة كانت شبه ممتلئة' : 'التخزين كان يمتلي');
}
let on = false;
// called when the dashboard can be reached: goes on with a run that was cut off, and watches the clock
export function startSelfRepair(): void {
  if (on) return; on = true; started = listeningAt = Date.now();
  const r = state.run;
  if (r) {
    const planned = r.steps.some(s => s.key === 'dashboard' && s.state === 'run');
    if (!planned && ++r.resumed > 2) { r.ended = Date.now(); r.ok = false; r.left.push('توقف الإصلاح لأن الداشبورد انعاد تشغيله أكثر من مرة'); if (r.kind === 'full') state.last = r; else state.lastAuto = r; state.run = null; save(); void startStopped(r); }
    else { if (!planned) r.notes.push('الداشبورد انعاد تشغيله في النص، وكمّلت من نفس المكان'); setRepairing(true); setTimeout(() => { void go(r); }, planned ? 2000 : 6000); }
    if (r.steps.some(s => s.key === 'files' && s.state !== 'wait')) { r.found.push(...atStart.found); r.fixed.push(...atStart.fixed); r.left = r.left.filter(l => !/تنصلح مع إعادة تشغيل/.test(l)); r.left.push(...atStart.left); }
  } else if (atStart.found.length) recordHealthEvent('self-repair', atStart.left.length ? 'warn' : 'info', `عند التشغيل: ${[...atStart.fixed, ...atStart.left].slice(0, 3).join('، ')}`);
  setInterval(() => { void tick().catch(e => console.error('self-repair check failed:', e.message)); }, 60e3).unref();
}
// a run that is given up must not leave a project switched off
async function startStopped(r: Report): Promise<void> { const n = r.now; if (!n || n.id < 0) return; const p = await pm2Find(n.id).catch(() => null); if (p?.name === n.name && p.pm2_env?.status !== 'online') await pm2Restart(p.pm_id).catch(() => { /* the alert for a stopped project tells it */ }); }
