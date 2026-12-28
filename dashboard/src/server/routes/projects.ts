// @group Projects : Per-project hosting panel — status, command, controls, logs, isolated file manager, .env, versions, export, delete
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import pm2 from 'pm2';
import { executePM2Command } from '../utils/pm2-connection';
import { depsStatus, installDeps, toolVersion, DepsJob } from '../utils/deps';
import { isIsolated, setIsolatedFlag, readStart, writeStart, guessStart, sandboxDeps, sandboxAvailable } from '../utils/sandbox';
import { readOwn, writeOwn, lexists } from '../utils/nofollow';
import { registerTrace } from '../utils/projectEvents';
import { cleanEnv } from '../utils/clean-env';
import { endCopies, restartClean, stopClean } from '../utils/oneCopy';
import { pm2Restart } from '../utils/pm2Control';
import { commandOf, startProject, whyDown } from '../utils/projectRun';
import { withRealStats } from '../utils/procStats';
import { cachedSize } from '../utils/diskUse';
import { metricsHistory, RANGES } from '../utils/metrics-history';
import { tailFile } from '../utils/tailFile';
import { envValue, readEnv } from '../utils/envFile';
import { notWhileRepairing, reportBusy } from '../utils/serverBusy';
import { REFUSED, startFileHitsSystem } from '../utils/systemPrograms';
import { finishRemovals, registerBlocker, removalJob, removalPlan, removeProject, startRemoval } from '../services/projectRemoval';

const router: express.Router = express.Router();
const APPS = process.env.EZPM2GUI_APPS_DIR || '/root/apps';
const BACKUPS = path.join(APPS, '.backups');
const NAME_RE = /^[a-z0-9][a-z0-9_-]{1,40}$/;
const MAX_EDIT = 1024 * 1024, MAX_UPLOAD = 50 * 1024 * 1024;

const sh = (cmd: string, args: string[], cwd = APPS): Promise<{ code: number; out: string }> => new Promise(r =>
  execFile(cmd, args, { cwd, env: cleanEnv(), maxBuffer: 20 * 1024 * 1024, timeout: 120000 }, (e: any, so, se) => r({ code: e ? (e.code ?? 1) : 0, out: String(so) + String(se) })));
// fast: reuse the dashboard's open PM2 connection instead of spawning the pm2 CLI (slow under proot)
async function pm2List(): Promise<any[]> {
  try { return await withRealStats(await executePM2Command<any[]>(cb => pm2.list(cb))); }
  catch { const r = await sh('pm2', ['jlist']); try { return JSON.parse(r.out.slice(r.out.indexOf('['))); } catch { return []; } }
}
const fail = (res: express.Response, code: number, error: string) => res.status(code).json({ error });
// it was started: did that work, and does it stay up? "what" = what was done, in case the project itself did not come up
const ran = async (res: express.Response, name: string, o: { code: number; out: string }, what: string, more: object = {}) => {
  if (o.code) return fail(res, 500, `${what} بس ما اشتغل. ${o.out.split('\n').filter(l => /error|خطأ/i.test(l)).slice(-1)[0]?.replace(/^\[PM2\]\[ERROR\]\s*/, '').slice(0, 200) ?? ''}`.trim());
  const why = await whyDown(name); return why === null ? res.json({ ok: true, ...more }) : fail(res, 500, `${what} بس يشتغل ويطيح${why ? `: ${why}` : '. السبب في سجله'}`);
};
// restart after a change, never two copies at once (utils/oneCopy)
async function again(name: string): Promise<{ code: number; out: string }> {
  const p = (await pm2List()).find(x => x.name === name); if (!p) return { code: 1, out: '' };
  if (!isIsolated(name)) return sh('pm2', ['restart', name, '--update-env']);
  try { await restartClean(p); return { code: 0, out: '' }; } catch (e: any) { return { code: 1, out: `خطأ: ${e.message}` }; }
}

// ---------- isolation: every path must resolve inside /root/apps/<name> ----------
function root(name: string): string {
  if (!NAME_RE.test(name)) throw Object.assign(new Error('اسم مشروع غير صالح'), { status: 400 });
  const r = path.join(APPS, name);
  if (!fs.existsSync(r)) throw Object.assign(new Error('المشروع غير موجود'), { status: 404 });
  return fs.realpathSync(r);
}
// a request that forgot to say which file must not end up with one called "undefined"
const named = (v: unknown): string => { if (typeof v !== 'string' || !v.trim()) throw Object.assign(new Error('ما قلت أي ملف'), { status: 400 }); return v; };
function safe(name: string, rel: string, mustExist = true): string {
  const r = root(name);
  const clean = String(rel || '').replace(/\\/g, '/');
  if (clean.split('/').some(p => p === '..') || clean.includes('\0')) throw Object.assign(new Error('مسار غير مسموح'), { status: 400 });
  const full = path.resolve(r, '.' + path.posix.normalize('/' + clean));
  // resolve symlinks of the deepest existing ancestor, so a link can't point outside the project
  let probe = full; while (!lexists(probe) && probe !== r) probe = path.dirname(probe);
  let real: string; try { real = fs.realpathSync(probe); } catch { throw Object.assign(new Error('هذا اختصار لمكان غير موجود، فما ينفتح'), { status: 403 }); }
  if (real !== r && !real.startsWith(r + path.sep)) throw Object.assign(new Error('خارج مجلد المشروع'), { status: 403 });
  if (full !== r && !full.startsWith(r + path.sep)) throw Object.assign(new Error('خارج مجلد المشروع'), { status: 403 });
  if (mustExist && !fs.existsSync(full)) throw Object.assign(new Error('الملف غير موجود'), { status: 404 });
  return full;
}
const wrap = (fn: (req: express.Request, res: express.Response) => any) => async (req: express.Request, res: express.Response) => {
  try { await fn(req, res); } catch (e: any) { fail(res, e.status || 500, e.message); }
};
const backupsOf = (name: string) => fs.existsSync(BACKUPS) ? fs.readdirSync(BACKUPS).filter(d => d.startsWith(name + '@')).sort().reverse() : [];
const metaFile = (name: string) => path.join(APPS, name, '.ezpanel.json');
const readMeta = (name: string) => { try { return JSON.parse(readOwn(metaFile(name))); } catch { return {}; } };

// self-repair restarts the projects one by one; nothing else may start, stop or install in the meantime
router.use(['/:name/action', '/:name/command', '/:name/isolation', '/:name/versions/:id/restore', '/:name/deps/install'], notWhileRepairing);
// ---------- list & overview ----------
router.get('/', wrap(async (_req, res) => {
  const list = await pm2List();
  const apps = fs.readdirSync(APPS, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.') && NAME_RE.test(d.name)).map(d => {
    const p = list.find(x => x.name === d.name || x.pm2_env?.pm_cwd === path.join(APPS, d.name));
    return { name: d.name, isolated: isIsolated(d.name), status: p?.pm2_env?.status || 'not-running', cpu: p?.monit?.cpu ?? null, memory: p?.monit?.memory ?? null, restarts: p?.pm2_env?.restart_time ?? 0, uptime: p ? Date.now() - p.pm2_env.pm_uptime : null, pmName: p?.name || null };
  });
  res.json({ apps });
}));
router.get('/:name', wrap(async (req, res) => {
  const r = root(req.params.name); const list = await pm2List();
  const p = list.find(x => x.name === req.params.name || x.pm2_env?.pm_cwd === r);
  const e = p?.pm2_env || {};
  res.json({
    name: req.params.name, dir: r, isolated: isIsolated(req.params.name), sandbox: sandboxAvailable(), startCmd: readStart(req.params.name) || commandOf(p, r) || guessStart(r), size: cachedSize(r), backups: backupsOf(req.params.name), meta: readMeta(req.params.name),
    process: p ? { pmName: p.name, pmId: p.pm_id, status: e.status, pid: p.pid, uptime: Date.now() - e.pm_uptime, restarts: e.restart_time, unstable: e.unstable_restarts,
      cpu: p.monit?.cpu, memory: p.monit?.memory, script: e.pm_exec_path, args: e.args || [], interpreter: e.exec_interpreter, cwd: e.pm_cwd,
      maxMemory: e.max_memory_restart || null, outLog: e.pm_out_log_path, errLog: e.pm_err_log_path, nodeVersion: e.node_version, createdAt: e.created_at } : null,
  });
}));

// ---------- controls ----------
router.post('/:name/action', wrap(async (req, res) => {
  root(req.params.name); const a = String(req.body?.action);
  if (!['start', 'stop', 'restart'].includes(a)) return fail(res, 400, 'أمر غير معروف');
  const list = await pm2List(); const p = list.find(x => x.name === req.params.name);
  if (!p && a !== 'start') return fail(res, 404, 'المشروع غير مسجّل في PM2');
  if (!p) return ran(res, req.params.name, await startProject(req.params.name, { maxMemory: readMeta(req.params.name).maxMemory }), 'شغّلته،'); // uploaded but never started, or taken off the list
  if (isIsolated(p.name)) { if (a === 'stop') await stopClean(p); else if (a === 'restart') await restartClean(p); else if (p.pm2_env?.status !== 'online') await pm2Restart(p.pm_id); await sh('pm2', ['save']); return res.json({ ok: true }); }
  const r = await sh('pm2', [a, req.params.name, '--update-env']); await sh('pm2', ['save']);
  if (r.code) return fail(res, 500, a === 'stop' ? 'ما وقف المشروع.' : 'ما اشتغل المشروع.'); res.json({ ok: true });
}));
router.put('/:name/command', wrap(async (req, res) => {
  const name = req.params.name; root(name); const { startCmd, maxMemory } = req.body || {};
  if (typeof startCmd !== 'string' || !startCmd.trim()) return fail(res, 400, 'اكتب أمر التشغيل');
  if (maxMemory && !/^\d+[MG]$/i.test(String(maxMemory))) return fail(res, 400, 'حد الرام مو مكتوب صح');
  if (maxMemory !== undefined) { const { script: _s, args: _a, interpreter: _i, ...meta } = readMeta(name); writeOwn(metaFile(name), JSON.stringify({ ...meta, maxMemory: maxMemory || null, updated: Date.now() }, null, 2)); }
  await ran(res, name, await startProject(name, { cmd: startCmd, maxMemory: maxMemory || readMeta(name).maxMemory }), 'انحفظ الأمر،');
}));
// read bit by bit, like the logs of any program (routes/programLogs.ts)
router.get('/:name/logs/tail', wrap(async (req, res) => {
  root(req.params.name); const p = (await pm2List()).find(x => x.name === req.params.name), from = req.query.from === undefined ? undefined : +String(req.query.from);
  res.setHeader('Cache-Control', 'no-store'); res.json(tailFile(p?.pm2_env?.[req.query.type === 'err' ? 'pm_err_log_path' : 'pm_out_log_path'], from));
}));
router.get('/:name/metrics', wrap(async (req, res) => { root(req.params.name); const range = req.query.range === 'week' ? 'week' : req.query.range === 'live' ? 'live' : 'day'; res.json({ range, step: RANGES[range].step, rows: metricsHistory.get(req.params.name, range) }); }));
router.post('/:name/logs/clear', wrap(async (req, res) => { root(req.params.name); await sh('pm2', ['flush', req.params.name]); res.json({ ok: true }); }));

// ---------- isolated file manager ----------
router.get('/:name/files', wrap(async (req, res) => {
  const d = safe(req.params.name, String(req.query.path || ''));
  if (!fs.statSync(d).isDirectory()) return fail(res, 400, 'ليس مجلد');
  const r = root(req.params.name);
  const items = fs.readdirSync(d, { withFileTypes: true }).map(e => {
    const f = path.join(d, e.name); let st: fs.Stats | null = null; try { st = fs.lstatSync(f); } catch { /* ignore */ }
    return { name: e.name, type: e.isSymbolicLink() ? 'link' : e.isDirectory() ? 'dir' : 'file', size: st?.size ?? 0, mtime: st?.mtimeMs ?? 0, secret: /^\.env/.test(e.name) || e.name === 'auth_info' };
  }).sort((a, b) => (a.type === 'dir' ? 0 : 1) - (b.type === 'dir' ? 0 : 1) || a.name.localeCompare(b.name));
  res.json({ path: path.relative(r, d), items });
}));
router.get('/:name/file', wrap(async (req, res) => {
  const f = safe(req.params.name, named(req.query.path)); const st = fs.statSync(f);
  if (!st.isFile()) return fail(res, 400, 'ليس ملف');
  if (st.size > MAX_EDIT) return res.json({ tooLarge: true, size: st.size });
  const b = fs.readFileSync(f); const binary = b.subarray(0, 8000).includes(0);
  res.json(binary ? { binary: true, size: st.size } : { content: b.toString('utf8'), size: st.size, mtime: st.mtimeMs });
}));
router.put('/:name/file', wrap(async (req, res) => {
  const f = safe(req.params.name, named(req.query.path), false); const { content, mtime } = req.body || {};
  if (typeof content !== 'string' || Buffer.byteLength(content) > MAX_EDIT) return fail(res, 400, 'محتوى غير صالح أو كبير');
  if (mtime && fs.existsSync(f) && Math.abs(fs.statSync(f).mtimeMs - mtime) > 1) return fail(res, 409, 'الملف تغيّر من مكان ثاني بعد ما فتحته. افتحه من جديد');
  fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, content);
  if (/\/\.env[^/]*$/.test(f)) fs.chmodSync(f, 0o600);
  res.json({ ok: true, mtime: fs.statSync(f).mtimeMs });
}));
router.post('/:name/upload', express.raw({ type: () => true, limit: MAX_UPLOAD }), wrap(async (req, res) => {
  const dir = safe(req.params.name, String(req.query.path || ''));
  const fname = path.basename(String(req.query.filename || ''));
  if (!fname || fname === '.' || fname === '..') return fail(res, 400, 'اسم ملف غير صالح');
  const f = safe(req.params.name, path.join(path.relative(root(req.params.name), dir), fname), false);
  fs.writeFileSync(f, req.body as Buffer); res.json({ ok: true });
}));
router.post('/:name/mkdir', wrap(async (req, res) => { const d = safe(req.params.name, named(req.body?.path), false); fs.mkdirSync(d, { recursive: true }); res.json({ ok: true }); }));
router.post('/:name/rename', wrap(async (req, res) => {
  const a = safe(req.params.name, named(req.body?.from)), b = safe(req.params.name, named(req.body?.to), false);
  if (fs.existsSync(b)) return fail(res, 409, 'يوجد ملف بنفس الاسم'); fs.renameSync(a, b); res.json({ ok: true });
}));
router.delete('/:name/file', wrap(async (req, res) => {
  const f = safe(req.params.name, named(req.query.path));
  if (f === root(req.params.name)) return fail(res, 400, 'استخدم حذف المشروع'); fs.rmSync(f, { recursive: true, force: true }); res.json({ ok: true });
}));
router.get('/:name/download', wrap(async (req, res) => {
  const f = safe(req.params.name, named(req.query.path)); if (!fs.statSync(f).isFile()) return fail(res, 400, 'ليس ملف');
  res.download(f, path.basename(f));
}));

// ---------- .env editor (values never sent back unless asked per key) ----------
const envPath = (name: string) => path.join(root(name), '.env');
// which env keys the project's code reads (process.env.X / os.getenv('X') ...), and whether the code has a fallback value
function envUsedByCode(dir: string) {
  const found = new Map<string, boolean>(); let files = 0;
  const walk = (d: string, depth: number) => {
    if (depth > 8 || files > 3000) return;
    let ents: fs.Dirent[] = []; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (e.isSymbolicLink()) continue;
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (!['node_modules', 'venv', '.venv', '.git', '__pycache__', 'logs', 'dist', 'build', '.next'].includes(e.name)) walk(f, depth + 1); continue; }
      if (!/\.(m?js|cjs|ts|py)$/.test(e.name)) continue;
      files++; let t = ''; try { if (fs.statSync(f).size > 1024 * 1024) continue; t = fs.readFileSync(f, 'utf8'); } catch { continue; }
      const res = [/process\.env\.([A-Z_][A-Z0-9_]*)(\s*(?:\|\||\?\?))?/g, /process\.env\[['"]([A-Z_][A-Z0-9_]*)['"]\](\s*(?:\|\||\?\?))?/g,
        /os\.(?:getenv|environ\.get)\(\s*['"]([A-Z_][A-Z0-9_]*)['"]\s*(,)?/g, /os\.environ\[['"]([A-Z_][A-Z0-9_]*)['"]\]()/g];
      for (const re of res) for (const m of t.matchAll(re)) { const def = !!m[2]; found.set(m[1], (found.get(m[1]) ?? true) && def); }
    }
  };
  walk(dir, 0);
  const ignore = new Set(['NODE_ENV', 'PORT', 'HOME', 'PATH', 'TZ', 'DEBUG', 'CI']);
  return [...found.entries()].filter(([k]) => !ignore.has(k)).map(([key, hasDefault]) => ({ key, hasDefault })).sort((a, b) => Number(a.hasDefault) - Number(b.hasDefault) || a.key.localeCompare(b.key));
}
router.get('/:name/env', wrap(async (req, res) => {
  const p = envPath(req.params.name); const used = envUsedByCode(root(req.params.name));
  if (!fs.existsSync(p)) return res.json({ exists: false, vars: [], used });
  const vars = readEnv(readOwn(p)).filter(x => x.key).map(x => ({ key: x.key, length: (x.value as string).length, empty: !x.value }));
  res.json({ exists: true, vars, used });
}));
router.get('/:name/env/:key', wrap(async (req, res) => {
  const v = readEnv(readOwn(envPath(req.params.name))).find(x => x.key === req.params.key);
  if (!v) return fail(res, 404, 'غير موجود'); res.json({ value: v.value });
}));
router.put('/:name/env', wrap(async (req, res) => {
  const p = envPath(req.params.name); const { set = {}, remove = [], restart } = req.body || {}, line: Record<string, string> = {};
  for (const [k, v] of Object.entries<any>(set)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) || String(v).length > 64000) return fail(res, 400, `مفتاح أو قيمة ما تصلح: ${k}`);
    const text = envValue(String(v)); if (text === null) return fail(res, 400, `قيمة ${k} فيها كل أنواع علامات التنصيص، وما تنكتب في ملف مفاتيح`);
    line[k] = `${k}=${text}`;
  }
  const out: string[] = [], done = new Set<string>();
  for (const l of fs.existsSync(p) ? readEnv(readOwn(p)) : []) {
    if (l.key && remove.includes(l.key)) continue;
    if (l.key && l.key in line) { if (!done.has(l.key)) out.push(line[l.key]); done.add(l.key); } else out.push(l.raw);
  }
  while (out.length && !out[out.length - 1].trim()) out.pop();
  for (const k of Object.keys(line)) if (!done.has(k)) out.push(line[k]);
  writeOwn(p, out.join('\n').replace(/\n+$/, '') + '\n', 0o600);
  let restarted = false; if (restart && (await pm2List()).some(x => x.name === req.params.name)) { await again(req.params.name); restarted = true; }
  res.json({ ok: true, restarted });
}));

// ---------- versions ----------
router.get('/:name/versions', wrap(async (req, res) => {
  root(req.params.name);
  res.json({ versions: backupsOf(req.params.name).map(b => ({ id: b, at: b.split('@')[1], size: cachedSize(path.join(BACKUPS, b)) })) });
}));
router.post('/:name/versions/:id/restore', wrap(async (req, res) => {
  const name = req.params.name, id = req.params.id; const r = root(name);
  if (!backupsOf(name).includes(id)) return fail(res, 404, 'النسخة غير موجودة');
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  if (isIsolated(name)) await endCopies(name); else await sh('pm2', ['stop', name]);
  fs.renameSync(r, path.join(BACKUPS, `${name}@${ts}-before-restore`));
  fs.renameSync(path.join(BACKUPS, id), path.join(APPS, name));
  const out = (await pm2List()).some(x => x.name === name) ? await again(name) : await startProject(name, { maxMemory: readMeta(name).maxMemory }); await sh('pm2', ['save']);
  await ran(res, name, out, 'رجعت ملفات النسخة،');
}));

// ---------- export & delete ----------
router.get('/:name/export', wrap(async (req, res) => {
  const r = root(req.params.name); const tmp = path.join(os.tmpdir(), `export-${req.params.name}-${Date.now()}.zip`);
  const py = `import zipfile,os,sys\nr,o=sys.argv[1],sys.argv[2]\nskip={'node_modules','venv','.venv','__pycache__','logs'}\nwith zipfile.ZipFile(o,'w',zipfile.ZIP_DEFLATED) as z:\n  for d,ds,fs in os.walk(r):\n    ds[:]=[x for x in ds if x not in skip]\n    for f in fs:\n      p=os.path.join(d,f)\n      if os.path.islink(p): continue\n      z.write(p,os.path.relpath(p,os.path.dirname(r)))\n`;
  const out = await sh('python3', ['-c', py, r, tmp]);
  if (out.code) return fail(res, 500, 'فشل التصدير');
  res.download(tmp, `${req.params.name}.zip`, () => fs.rmSync(tmp, { force: true }));
}));
// ---------- delete: a warning with the exact list, then a job that removes everything and checks (services/projectRemoval) ----------
router.get('/removals/:id([0-9a-f]{12})', wrap(async (req, res) => { const j = removalJob(req.params.id); if (!j) return fail(res, 404, 'العملية غير موجودة'); res.json(j); }));
router.get('/:name/removal', wrap(async (req, res) => { res.json(await removalPlan(req.params.name)); }));
router.delete('/:name', wrap(async (req, res) => {
  const name = req.params.name; root(name);
  if (req.body?.confirm !== name) return fail(res, 400, 'اكتب اسم المشروع للتأكيد');
  res.status(202).json({ ok: true, ...startRemoval(name) });
}));
// used for uploads that were cancelled or cut off: nobody confirms those, nothing of them may stay
export const purgeProject = async (name: string): Promise<string[]> => (NAME_RE.test(name) ? (await removeProject(name)).removed : []);
setTimeout(() => { void finishRemovals(); }, 5000).unref();
// ---------- sandbox on/off ----------
router.post('/:name/isolation', wrap(async (req, res) => {
  const name = req.params.name; const r = root(name); const on = !!req.body?.on;
  if (on && !sandboxAvailable()) return fail(res, 500, 'الصندوق المعزول غير مجهز على السيرفر');
  // it goes on with the same command, only in its box or without
  const now = (await pm2List()).find(x => x.name === name), cmd = String(req.body?.startCmd || readStart(name) || commandOf(now, r) || guessStart(r)).trim(); if (!cmd) return fail(res, 400, 'اكتب أمر التشغيل');
  setIsolatedFlag(name, on); let out: { code: number; out: string };
  try { out = await startProject(name, { cmd, maxMemory: readMeta(name).maxMemory }); } catch (e) { setIsolatedFlag(name, !on); throw e; }
  await ran(res, name, out, on ? 'صار معزول،' : 'انلغى العزل،', { isolated: on, startCmd: cmd });
}));
// ---------- libraries (dependencies) ----------
const depJobs = new Map<string, DepsJob>();
const installing = (name: string) => depJobs.get(name)?.status === 'running';
reportBusy(() => { const n = [...depJobs.keys()].find(installing); return n ? `مكتبات ${n} تنثبت الحين` : null; });
// an install inside the sandbox ends together with the sandbox; one outside it has to finish first
registerBlocker(name => (installing(name) && !isIsolated(name) ? 'مكتبات المشروع تنثبت الحين، انتظرها تخلص' : null));
registerTrace({ key: 'deps', label: 'عملية تثبيت المكتبات', hidden: true, count: name => (depJobs.has(name) ? 1 : 0), remove: name => depJobs.delete(name) });
let tools: { t: number; node: string | null; npm: string | null; python: string | null } | null = null;
router.get('/:name/deps', wrap(async (req, res) => {
  const r = root(req.params.name);
  if (!tools || Date.now() - tools.t > 10 * 60e3) tools = { t: Date.now(), node: toolVersion('node', ['-v']), npm: toolVersion('npm', ['-v']), python: toolVersion('python3') };
  const j = depJobs.get(req.params.name);
  res.json({ ...depsStatus(r), tools, job: j ? { id: j.id, status: j.status, started: j.started, ended: j.ended } : null });
}));
router.post('/:name/deps/install', wrap(async (req, res) => {
  const r = root(req.params.name); const cur = depJobs.get(req.params.name);
  if (cur?.status === 'running') return res.json({ id: cur.id, already: true });
  const j: DepsJob = { id: Date.now().toString(36), name: req.params.name, status: 'running', log: [], started: Date.now() };
  depJobs.set(req.params.name, j);
  (async () => {
    const ok = isIsolated(req.params.name) ? (await sandboxDeps(l => j.log.push(l), req.params.name)) === 0 : await installDeps(j, r);
    if (ok && req.body?.restart) { const o = await again(req.params.name); j.log.push(o.code ? 'المشروع مو شغّال من قبل، فما أعدت تشغيله' : 'أعدت تشغيل المشروع'); }
    j.status = ok ? 'done' : 'failed'; j.ended = Date.now();
    if (depJobs.get(j.name) !== j) return; // the project was deleted meanwhile: leave no new file behind
    try { const d = path.join(APPS, '.deploy-logs'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, `${new Date(j.started).toISOString().replace(/[:.]/g, '-')}_${j.name}_deps.json`), JSON.stringify(j)); } catch { /* ignore */ }
  })();
  res.json({ id: j.id });
}));
router.get('/:name/deps/job', wrap(async (req, res) => {
  root(req.params.name); const j = depJobs.get(req.params.name);
  if (!j) return fail(res, 404, 'ما في عملية تثبيت');
  const from = Math.max(0, parseInt(String(req.query.from || '0'), 10) || 0);
  res.json({ id: j.id, status: j.status, total: j.log.length, lines: j.log.slice(from) });
}));

export default router;
