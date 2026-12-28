// @group ProjectRemoval : deleting a project removes every trace of it from the phone, then looks again and tells what it found.
// Before (up to 1.16.1-abdullah.17) some delete buttons only took the entry out of PM2's list and the files stayed.
// Order matters: stop and check that nothing runs any more; take it out of PM2; move its folders aside in one go (so a restart in the
// middle never leaves half a project); then everything other parts of the dashboard keep about it; then empty what was moved aside.
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { cachedSize, forgetSize, removeTree } from '../utils/diskUse';
import { lexists, readOwn } from '../utils/nofollow';
import { PM2_HOME, dumpFile, pm2Delete, pm2List, pm2Stop, saveList, savedList } from '../utils/pm2Control';
import { Proc, allProcs, endProcs, insideOf, sandboxes, treeOf, untilGone } from '../utils/procTree';
import { projectTraces } from '../utils/projectEvents';
import { sitePort } from '../utils/sandbox';
import { isRepairing, reportBusy, REPAIRING } from '../utils/serverBusy';
import { isSystemName, isSystemProgram, REFUSED } from '../utils/systemPrograms';
import { checkConfig, checkDatabase } from './repair/files';
import { tunnelRoutes } from './tunnelRoutes';

const APPS = process.env.EZPM2GUI_APPS_DIR || '/root/apps';
const HOMES = path.join(path.dirname(APPS), '.project-homes');
const BACKUPS = path.join(APPS, '.backups'), TRASH = path.join(APPS, '.trash');
const NAME_RE = /^[a-z0-9][a-z0-9_-]{1,40}$/;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ls = (d: string) => { try { return fs.readdirSync(d); } catch { return [] as string[]; } };
const err = (status: number, message: string) => Object.assign(new Error(message), { status });

export interface Item { key: string; label: string; count: number; size: number | null }
export interface Plan { name: string; items: Item[]; total: number; measured: boolean; kept: string[]; warnings: string[]; programs: string[]; blocked: string | null }
export interface Result { ok: boolean; removed: string[]; left: string[]; freed: number }

// the PM2 programs of a project: the one with its name, and any other started from its folder (one start file can start several)
export function programsOf(name: string, list: any[]): any[] {
  const dir = path.join(APPS, name), under = (f: unknown) => typeof f === 'string' && (f === dir || f.startsWith(dir + path.sep));
  return list.filter(p => !isSystemProgram(p) && (p.name === name || under(p.pm2_env?.pm_cwd) || under(p.pm2_env?.pm_exec_path)));
}
// the project a PM2 program belongs to, if any
export function projectOf(p: any): string | null {
  const known = (n: string) => NAME_RE.test(n) && !isSystemName(n) && lexists(path.join(APPS, n));
  if (known(String(p?.name))) return p.name;
  for (const f of [p?.pm2_env?.pm_cwd, p?.pm2_env?.pm_exec_path]) if (typeof f === 'string' && f.startsWith(APPS + path.sep)) { const n = f.slice(APPS.length + 1).split(path.sep)[0]; if (known(n)) return n; }
  return null;
}
// log files are found by their exact stem: "bot" must not take the logs of "bot-2" or "bot-server" with it
function logFiles(name: string, programs: any[], others: any[]): string[] {
  const dir = path.join(PM2_HOME(), 'logs'), stems = new Set<string>(), base = name.replace(/[^a-zA-Z0-9.-]/g, '-');
  for (const s of ['out', 'error']) stems.add(path.join(dir, `${base}-${s}`));
  for (const p of programs) for (const f of [p.pm2_env?.pm_out_log_path, p.pm2_env?.pm_err_log_path]) if (typeof f === 'string' && f.endsWith('.log')) stems.add(f.slice(0, -4));
  const used = new Set(others.flatMap(p => [p.pm2_env?.pm_out_log_path, p.pm2_env?.pm_err_log_path]).filter(f => typeof f === 'string').map((f: string) => f.replace(/\.log$/, '')));
  const out = new Set<string>();
  for (const stem of stems) {
    if (used.has(stem)) continue; // "a_b" and "a-b" write to the same file: it still belongs to the other one
    const d = path.dirname(stem), re = new RegExp(`^${esc(path.basename(stem))}(-\\d+)?(__[\\w-]+)?\\.log(\\.gz)?$`);
    for (const f of ls(d)) if (re.test(f) && !used.has(path.join(d, f.replace(/(__[\w-]+)?\.log(\.gz)?$/, '')))) out.add(path.join(d, f));
  }
  const bases = new Set([base, ...programs.map(p => String(p.name).replace(/[^a-zA-Z0-9.-]/g, '-'))]), pids = path.join(PM2_HOME(), 'pids'), busy = new Set(others.map(p => String(p.pm2_env?.pm_pid_path || '')));
  for (const b of bases) for (const f of ls(pids)) if (new RegExp(`^${esc(b)}-\\d+\\.pid$`).test(f) && !busy.has(path.join(pids, f))) out.add(path.join(pids, f));
  return [...out];
}
interface Found { folder: string[]; versions: string[]; home: string[]; logs: string[]; temp: string[]; programs: any[]; saved: number }
function find(name: string, list: any[]): Found {
  const have = (p: string) => (lexists(p) ? [p] : []), programs = programsOf(name, list), names = new Set([name, ...programs.map(p => p.name)]);
  const own = new RegExp(`^(${esc(name)}@.*|\\.pending-${esc(name)}\\.json(\\.tmp)?)$`), stage = new RegExp(`^\\.stage-${esc(name)}-[0-9a-f]{12}(-raw)?$`), tmp = new RegExp(`^export-${esc(name)}-\\d+\\.zip$`);
  const saved = [dumpFile(), dumpFile() + '.bak'].map(f => savedList(f) || []).flat().filter(e => names.has(e?.name) || programsOf(name, [{ name: e?.name, pm2_env: e }]).length).length;
  return {
    folder: have(path.join(APPS, name)),
    versions: [...ls(BACKUPS).filter(f => own.test(f)).map(f => path.join(BACKUPS, f)), ...ls(APPS).filter(f => stage.test(f)).map(f => path.join(APPS, f))],
    home: have(path.join(HOMES, name)),
    logs: logFiles(name, programs, list.filter(p => !programs.includes(p))),
    temp: ls(os.tmpdir()).filter(f => tmp.test(f)).map(f => path.join(os.tmpdir(), f)),
    programs, saved,
  };
}

// ---------- what stays: things that never were on this phone ----------
const OUTSIDE: [RegExp, string][] = [
  [/SUPABASE/, 'قاعدة بياناته في Supabase (كل اللي محفوظ هناك، مثل الرسايل)'],
  [/(^|_)R2(_|$)/, 'ملفاته في Cloudflare R2 (مثل الصوتيات)'],
  [/(^|_)(S3|AWS)(_|$)/, 'ملفاته في Amazon S3'],
  [/MONGO/, 'قاعدة بياناته في MongoDB'],
  [/FIREBASE/, 'بياناته في Firebase'],
  [/DISCORD/, 'حساب البوت في ديسكورد (يوقف، بس ما ينحذف)'],
  [/TELEGRAM/, 'حساب البوت في تيليجرام (يوقف، بس ما ينحذف)'],
];
async function keptOutside(name: string): Promise<string[]> {
  const dir = path.join(APPS, name), out: string[] = []; let env = '';
  try { env = readOwn(path.join(dir, '.env')); } catch { /* none */ }
  const vars = env.split(/\r?\n/).map(l => l.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/)).filter(Boolean) as RegExpMatchArray[];
  const keys = vars.filter(m => m[2].trim()).map(m => m[1].toUpperCase());
  for (const [re, text] of OUTSIDE) if (keys.some(k => re.test(k))) out.push(text);
  // a database address that is not on this phone (only the address is looked at, nothing of it is shown)
  if (vars.some(m => /(DATABASE|POSTGRES|MYSQL|REDIS|DB)_?(URL|URI)?$/i.test(m[1]) && /^['"]?(postgres|mysql|mariadb|redis)\S*:\/\//i.test(m[2]) && !/@?(localhost|127\.0\.0\.1)[:/]/.test(m[2]) && !/supabase/i.test(m[2]))) out.push('قاعدة بيانات خارجية يتصل بها');
  if (lexists(path.join(dir, 'auth_info'))) out.push('ربط الواتساب: افتح واتساب، الأجهزة المرتبطة، وافصل جهاز البوت من هناك');
  const port = +((vars.find(m => m[1].toUpperCase() === 'PORT') || [])[2] || '').replace(/['"]/g, '') || sitePort(name);
  const host = (await tunnelRoutes().catch(() => [])).filter(r => r.port === port).map(r => r.host);
  if (host.length) out.push(`عنوانه في Cloudflare (${host.join('، ')}): يبقى موجود، بس ما يفتح شي`);
  if (await projectTraces().find(t => t.key === 'people')?.count(name)) out.push('سجل الدخول: مين دخل على المشروع ومتى (يبقى عندك للأمان)');
  return out;
}
// what stops working elsewhere when this project is gone
function sideEffects(name: string): string[] {
  const wa = process.env.WA_BOT_ENV || path.join(APPS, 'whatsapp-bot', '.env');
  return path.resolve(wa) === path.join(APPS, name, '.env') ? ['صفحة أرشيف واتساب بتوقف، لأنها تقرأ مفاتيحها من هذا المشروع. نزّل محادثاتك قبل لو تحتاجها'] : [];
}

// ---------- the warning ----------
const LABEL = { process: 'البرنامج نفسه وكل اللي يشتغل داخله', folder: 'ملفات المشروع ومكتباته (ومعها المفاتيح والبيانات اللي حفظها)', versions: 'نسخه السابقة', home: 'مجلده الخاص وملفاته المؤقتة', logs: 'سجلات التشغيل', temp: 'ملفات تنزيل مؤقتة' };
const check = (name: string) => { if (!NAME_RE.test(name)) throw err(400, 'اسم مشروع غير صالح'); if (isSystemName(name)) throw err(403, REFUSED); };
const blockers: ((name: string) => string | null)[] = [];
export const registerBlocker = (f: (name: string) => string | null) => { blockers.push(f); };
const blockedBy = (name: string): string | null => { if (isRepairing()) return REPAIRING; if (running.has(name)) return 'المشروع ينحذف الحين'; for (const b of blockers) { const s = b(name); if (s) return s; } return null; };

export async function removalPlan(name: string): Promise<Plan> {
  check(name); if (!lexists(path.join(APPS, name))) throw err(404, 'المشروع غير موجود');
  const list = await pm2List(), f = find(name, list), items: Item[] = []; let measured = true;
  if (f.programs.length || f.saved) items.push({ key: 'process', label: LABEL.process, count: f.programs.length, size: null });
  for (const key of ['folder', 'versions', 'home', 'logs', 'temp'] as const) {
    if (!f[key].length) continue;
    let size: number | null = 0;
    if (key === 'logs' || key === 'temp') for (const p of f[key]) { try { size += fs.lstatSync(p).size; } catch { /* gone */ } }
    else for (const p of f[key]) { const s = cachedSize(p); if (s === null) measured = false; size = s === null || size === null ? null : size + s; }
    items.push({ key, label: LABEL[key], count: f[key].length, size });
  }
  for (const t of projectTraces()) { if (t.hidden) continue; let n = 0; try { n = await t.count(name); } catch { /* checked again afterwards */ } if (n) items.push({ key: t.key, label: t.label, count: n, size: null }); }
  return { name, items, total: items.reduce((s, i) => s + (i.size || 0), 0), measured, kept: await keptOutside(name), warnings: sideEffects(name), programs: f.programs.map(p => p.name), blocked: blockedBy(name) };
}

// ---------- doing it ----------
export const STEPS = ['أوقف المشروع وكل اللي شغّال معه', 'أشيله من قائمة البرامج', 'أمسح ملفاته ونسخه السابقة', 'أمسح سجلاته وصلاحياته وتنبيهاته', 'أتأكد إن ما بقى منه شي'];
async function processesOf(name: string, pids: number[] = []): Promise<Proc[]> {
  const procs = await allProcs(), seen = new Map<number, Proc>();
  for (const b of await sandboxes(procs, name)) for (const p of insideOf(procs, b.root)) seen.set(p.pid, p);
  for (const p of treeOf(procs, pids)) seen.set(p.pid, p);
  seen.delete(process.pid); return [...seen.values()];
}
async function stopAll(name: string, programs: any[]): Promise<void> {
  const family = await processesOf(name, programs.map(p => p.pid).filter(p => p > 0));
  for (const p of programs) await pm2Stop(p.pm_id);
  // the sandbox closes by itself when its connection goes away; whatever does not is ended here
  const left = await endProcs(await untilGone(family, 5000));
  const late = left.length ? left : await endProcs(await processesOf(name)); // an open terminal or an install that began meanwhile
  if (late.length) throw err(500, 'في برنامج من المشروع ما رضى يوقف. ما حذفت شي من ملفاته، جرّب مرة ثانية');
}
async function whatIsLeft(name: string): Promise<string[]> {
  const left: string[] = [], f = find(name, await pm2List());
  if (f.programs.length || (await processesOf(name)).length) left.push(LABEL.process);
  if (f.saved) left.push('اسمه في قائمة التشغيل المحفوظة');
  for (const key of ['folder', 'versions', 'home', 'logs', 'temp'] as const) if (f[key].length) left.push(LABEL[key]);
  for (const t of projectTraces()) { let n = 0; try { n = await t.count(name); } catch { n = 1; } if (n && t.label) left.push(t.label); }
  if (ls(TRASH).some(d => d.startsWith(name + '@'))) left.push('ملفات منه ما قدرت أمسحها كلها');
  return [...new Set(left)];
}
const running = new Set<string>();
reportBusy(() => (running.size ? `المشروع ${[...running][0]} ينحذف الحين` : null));
export async function removeProject(name: string, step: (i: number) => void = () => { /* nobody is watching */ }): Promise<Result> {
  check(name); if (running.has(name)) throw err(409, 'المشروع ينحذف الحين');
  running.add(name);
  try {
    step(0);
    const list = await pm2List(), f = find(name, list), removed: string[] = [], tell = (l: string) => { if (!removed.includes(l)) removed.push(l); };
    const sized = Promise.all([...f.folder, ...f.versions, ...f.home].map(p => cachedSize(p, 6 * 3600e3) ?? null)); // only what is known already: measuring would double the time
    await stopAll(name, f.programs);
    step(1);
    for (const p of f.programs) await pm2Delete(p.pm_id);
    if (f.programs.length || f.saved) { await saveList(true); tell(LABEL.process); }
    step(2);
    const box = path.join(TRASH, `${name}@${new Date().toISOString().replace(/[:.]/g, '-')}`); fs.mkdirSync(box, { recursive: true, mode: 0o700 });
    let n = 0; const direct: string[] = [];
    for (const key of ['folder', 'versions', 'home'] as const) for (const p of f[key]) { try { fs.renameSync(p, path.join(box, String(n++))); } catch { direct.push(p); } tell(LABEL[key]); }
    step(3);
    for (const key of ['logs', 'temp'] as const) for (const p of f[key]) { await fs.promises.rm(p, { force: true }).catch(() => { /* reported below */ }); tell(LABEL[key]); }
    for (const t of projectTraces()) {
      try { const had = await t.count(name); await t.remove(name); if (had && !t.hidden) tell(t.label); } catch (e) { console.error(`Removing "${t.key}" of ${name} failed:`, (e as Error).message); }
    }
    checkConfig(); checkDatabase(false); // the safety copies of those records still named the project
    forgetSize(path.join(APPS, name)); forgetSize(path.join(HOMES, name));
    step(4);
    await removeTree([box, ...direct]).catch(() => false);
    if (!ls(TRASH).length) fs.rmSync(TRASH, { recursive: true, force: true });
    const left = await whatIsLeft(name), known = (await sized).reduce((s: number, v) => s + (v || 0), 0);
    return { ok: !left.length, removed, left, freed: known };
  } finally { running.delete(name); }
}

// ---------- jobs: thousands of files take a minute on the phone, longer than a page (or Cloudflare) waits for one answer ----------
export interface RemovalJob { id: string; name: string; status: 'running' | 'done' | 'failed'; step: number; steps: string[]; started: number; ended?: number; result?: Result; error?: string }
const jobs = new Map<string, RemovalJob>();
export const removalJob = (id: string) => jobs.get(id) || null;
export function startRemoval(name: string, onEnd?: (j: RemovalJob) => void): RemovalJob {
  check(name); const no = blockedBy(name); if (no) throw err(409, no);
  const j: RemovalJob = { id: crypto.randomBytes(6).toString('hex'), name, status: 'running', step: 0, steps: STEPS, started: Date.now() };
  jobs.set(j.id, j); for (const [k, v] of jobs) if (v.ended && Date.now() - v.ended > 3600e3) jobs.delete(k);
  void removeProject(name, i => { j.step = i; }).then(r => { j.result = r; j.status = r.ok ? 'done' : 'failed'; }, (e: any) => { j.error = e.message; j.status = 'failed'; })
    .finally(() => { j.ended = Date.now(); try { onEnd?.(j); } catch { /* ignore */ } });
  return j;
}
// a deletion that was cut off by a restart: its folders are already aside, the rest of its traces still has to go
export async function finishRemovals(): Promise<void> {
  for (const d of ls(TRASH)) {
    const name = d.split('@')[0];
    try { if (NAME_RE.test(name) && !isSystemName(name) && !lexists(path.join(APPS, name))) await removeProject(name); await removeTree([path.join(TRASH, d)]); }
    catch (e) { console.error('Could not finish deleting', d, (e as Error).message); }
  }
  if (lexists(TRASH) && !ls(TRASH).length) fs.rmSync(TRASH, { recursive: true, force: true });
}
