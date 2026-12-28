// @group ProjectUpload : Upload a .zip from any device -> extract safely -> install deps -> run in PM2 (with backup + rollback)
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { spawn, execFile } from 'child_process';
import { installDeps } from '../utils/deps';
import { isIsolated, setIsolatedFlag, sandboxAvailable, sandboxDeps, startIsolated, readStart, guessStart, writeStart } from '../utils/sandbox';
import { cleanEnv } from '../utils/clean-env';
import { lastLines, startProject } from '../utils/projectRun';
import { recordHealthEvent } from './phoneHealth';
import { lexists, readOwn } from '../utils/nofollow';
import { registerTrace } from '../utils/projectEvents';
import { isRepairing, notWhileRepairing, reportBusy, REPAIRING } from '../utils/serverBusy';
import { isSystemName, startFileHitsSystem } from '../utils/systemPrograms';
import { registerBlocker, removeProject } from '../services/projectRemoval';

const router: express.Router = express.Router();
const APPS = process.env.EZPM2GUI_APPS_DIR || '/root/apps';
const BACKUPS = path.join(APPS, '.backups');
const MAX_ZIP = 200 * 1024 * 1024;
const NAME_RE = /^[a-z0-9][a-z0-9_-]{1,40}$/;
const RESERVED = new Set(['.backups', 'node_modules']);
const KEEP = ['.ezpanel-start', '.ezpanel.json', '.env', '.env.local', '.env.production', 'auth_info', 'data', 'storage', 'uploads', 'logs', 'db.sqlite', 'database.sqlite'];
fs.mkdirSync(BACKUPS, { recursive: true });
const LOGS = path.join(APPS, '.deploy-logs');
fs.mkdirSync(LOGS, { recursive: true });
// uploads live only in this process: anything half-extracted or half-received at startup is garbage from an interrupted one
try { for (const d of fs.readdirSync(APPS)) if (/^\.stage-/.test(d)) fs.rmSync(path.join(APPS, d), { recursive: true, force: true }); } catch { /* ignore */ }
try { for (const f of fs.readdirSync(os.tmpdir())) if (/^upload-[0-9a-f]{12}\.zip$/.test(f)) fs.rmSync(path.join(os.tmpdir(), f), { force: true }); } catch { /* ignore */ }
function saveLog(j: { id: string; name: string; status: string; log: string[]; started: number; ended?: number; type?: string }) {
  try {
    const f = `${new Date(j.started).toISOString().replace(/[:.]/g, '-')}_${j.name}.json`;
    fs.writeFileSync(path.join(LOGS, f), JSON.stringify(j));
    const all = fs.readdirSync(LOGS).filter(x => x.endsWith('.json')).sort().reverse();
    for (const old of all.slice(40)) fs.rmSync(path.join(LOGS, old), { force: true });
  } catch { /* ignore */ }
}
// zip made from a parent folder: find the real project root (package.json / requirements.txt / main.py) up to 3 levels deep
function findRoot(dir: string, depth = 0): string | null {
  const marks = ['package.json', 'requirements.txt', 'main.py', 'app.py', 'bot.py', 'index.html', 'ecosystem.config.cjs', 'ecosystem.config.js'];
  if (marks.some(m => fs.existsSync(path.join(dir, m)))) return dir;
  if (depth >= 3) return null;
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!d.isDirectory() || ['node_modules', '__MACOSX', '.git', 'venv'].includes(d.name)) continue;
    const r = findRoot(path.join(dir, d.name), depth + 1); if (r) return r;
  }
  return null;
}

interface Job { id: string; name: string; status: 'running' | 'done' | 'failed'; log: string[]; started: number; ended?: number; type?: string; up?: boolean /* it runs, and is being watched for a minute */; cancelled?: boolean }
// kept outside Job because jobs are sent to the browser as JSON
const control = new Map<string, { cancelled: boolean; kill?: () => void }>();
const jobs = new Map<string, Job>();
const uploading = (name?: string) => [...jobs.values()].find(j => j.status === 'running' && (!name || j.name === name));
reportBusy(() => { const j = uploading(); return j ? `المشروع ${j.name} ينرفع الحين` : null; });
registerBlocker(name => (uploading(name) ? 'المشروع ينرفع الحين. انتظر الرفع يخلص أو الغه، وبعدها احذفه' : null));
// one log file per upload or library install: "<time>_<project>.json" and "<time>_<project>_deps.json"
const uploadLogs = (name: string): string[] => {
  try {
    return fs.readdirSync(LOGS).filter(f => {
      const n = (f.match(/^\d{4}-\d\d-\d\dT[\d-]+Z_(.+)\.json$/) || [])[1]; if (n !== name && n !== `${name}_deps`) return false;
      try { return JSON.parse(fs.readFileSync(path.join(LOGS, f), 'utf8')).name === name; } catch { return n === name; }
    });
  } catch { return []; }
};
registerTrace({
  key: 'uploads', label: 'سجلات الرفع وتثبيت المكتبات', count: name => uploadLogs(name).length,
  remove: name => { for (const f of uploadLogs(name)) fs.rmSync(path.join(LOGS, f), { force: true }); for (const [id, j] of jobs) if (j.name === name && j.status !== 'running') jobs.delete(id); },
});
export const jobProject = (id: string) => jobs.get(id)?.name;
const push = (j: Job, line: string) => { j.log.push(line.replace(/\x1b\[[0-9;]*m/g, '')); if (j.log.length > 2000) j.log.splice(0, j.log.length - 2000); };

// PM2 answers every command with a big table: the steps say in words what happens, and only a failure shows what PM2 wrote
const PM2_SAYS: Record<string, string> = { stop: 'أوقف النسخة اللي تشتغل…', restart: 'أعيد تشغيله…' };
function run(j: Job, cmd: string, args: string[], cwd: string, env: Record<string, string> = {}): Promise<number> {
  const quiet = cmd === 'pm2', kept: string[] = [], says = quiet ? PM2_SAYS[args[0]] : cmd === 'python3' && args[0] === '-c' ? '' : `$ ${cmd} ${args.join(' ')}`;
  if (says) push(j, says);
  return new Promise(resolve => {
    const p = spawn(cmd, args, { cwd, env: cleanEnv(cmd === 'pm2' ? env : { CI: '1', ...env }) }); // PM2 keeps what it is given, so no CI=1 there
    const c = control.get(j.id); if (c) c.kill = () => p.kill('SIGKILL');
    const onData = (d: Buffer) => d.toString().split(/\r?\n/).filter(Boolean).forEach(l => { if (quiet) { kept.push(l); if (kept.length > 12) kept.shift(); } else push(j, l); });
    p.stdout.on('data', onData); p.stderr.on('data', onData);
    p.on('error', e => { push(j, `خطأ: ${e.message}`); resolve(1); });
    p.on('close', code => { if (quiet && code && !['delete', 'stop'].includes(args[0])) kept.forEach(l => push(j, l)); resolve(code ?? 1); });
  });
}
function lastWords(j: Job, name: string) { const l = lastLines(name); if (l.length) { push(j, 'آخر شي كتبه قبل ما يطيح:'); l.forEach(x => push(j, x)); } }

// Safe extraction: rejects absolute paths, "..", symlinks, too many files, zip bombs
const EXTRACT_PY = `
import sys, zipfile, os, stat
src, dst = sys.argv[1], sys.argv[2]
z = zipfile.ZipFile(src)
infos = z.infolist()
if len(infos) > 30000: sys.exit("too many files")
total = 0
names = [i.filename for i in infos if not i.filename.startswith('__MACOSX/')]
tops = set(n.split('/')[0] for n in names if n)
strip = (len(tops) == 1 and all('/' in n or n.endswith('/') for n in names)) and (list(tops)[0] + '/') or ''
root = os.path.realpath(dst)
for i in infos:
    n = i.filename
    if n.startswith('__MACOSX/') or n.endswith('.DS_Store'): continue
    if stat.S_ISLNK(i.external_attr >> 16): sys.exit("symlink entry refused: " + n)
    rel = n[len(strip):] if strip and n.startswith(strip) else n
    if not rel or rel.endswith('/'):
        if rel: os.makedirs(os.path.join(root, rel), exist_ok=True)
        continue
    if rel.startswith('/') or '\\\\' in rel or any(p == '..' for p in rel.split('/')): sys.exit("unsafe path refused: " + n)
    out = os.path.realpath(os.path.join(root, rel))
    if not out.startswith(root + os.sep): sys.exit("unsafe path refused: " + n)
    total += i.file_size
    if total > 1024*1024*1024: sys.exit("archive too large when extracted (>1GB)")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with z.open(i) as f, open(out, 'wb') as o:
        while True:
            b = f.read(1 << 20)
            if not b: break
            o.write(b)
print("انفك الضغط، وفيه", len([n for n in names if not n.endswith('/')]), "ملف")
`;

function pm2Status(name: string): Promise<{ status: string; restarts: number } | null> {
  return new Promise(r => execFile('pm2', ['jlist'], { maxBuffer: 20 * 1024 * 1024 }, (_e, out) => {
    try { const p = JSON.parse(String(out).slice(String(out).indexOf('['))).find((x: any) => x.name === name); r(p ? { status: p.pm2_env.status, restarts: p.pm2_env.restart_time } : null); } catch { r(null); }
  }));
}

function detect(dir: string) {
  const has = (f: string) => fs.existsSync(path.join(dir, f));
  const eco = ['ecosystem.config.cjs', 'ecosystem.config.js', 'ecosystem.json'].find(has);
  if (has('package.json')) {
    let pkg: any = {}; try { pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch { /* ignore */ }
    const entry = pkg.scripts?.start ? null : (pkg.main && has(pkg.main) ? pkg.main : ['index.js', 'server.js', 'app.js', 'main.js', 'bot.js', 'src/index.js'].find(has));
    return { type: 'node', eco, entry, hasStart: !!pkg.scripts?.start, lock: has('package-lock.json') };
  }
  if (has('requirements.txt') || ['main.py', 'app.py', 'bot.py', 'run.py'].some(has)) {
    return { type: 'python', eco, entry: ['main.py', 'app.py', 'bot.py', 'run.py', 'server.py'].find(has), req: has('requirements.txt') };
  }
  if (has('index.html')) return { type: 'static', eco, entry: null };
  return { type: 'unknown', eco, entry: ['start.sh', 'run.sh'].find(has) };
}

function listBackups(name: string) {
  return fs.readdirSync(BACKUPS).filter(d => d.startsWith(name + '@')).sort().reverse();
}
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
const isFailed = (b: string) => b.endsWith('-failed');
// keep the 3 newest versions that worked, plus the last one that failed (to look at)
function pruneBackups(name: string) {
  const all = listBackups(name);
  for (const old of [...all.filter(b => !isFailed(b)).slice(3), ...all.filter(isFailed).slice(1)]) fs.rmSync(path.join(BACKUPS, old), { recursive: true, force: true });
}

// ---------- going back to the version that worked ----------
// From the moment the running version is moved aside until the new one has proven itself, a small file remembers how to
// undo the update. Any failure in between (libraries, start, crash, or the server itself restarting) puts the old one back.
interface OldRun { online: boolean; isolated: boolean; start?: string[] }
interface Swap { prev: string; old: OldRun; venv?: boolean; started?: boolean }
const pendingFile = (name: string) => path.join(BACKUPS, `.pending-${name}.json`);
const savePending = (name: string, s: Swap) => { const p = pendingFile(name); fs.writeFileSync(p + '.tmp', JSON.stringify(s), { mode: 0o600 }); fs.renameSync(p + '.tmp', p); };
const clearPending = (name: string) => fs.rmSync(pendingFile(name), { force: true });
const pm2Find = (name: string): Promise<any | null> => new Promise(r => execFile('pm2', ['jlist'], { maxBuffer: 20 * 1024 * 1024, timeout: 60000 }, (_e, out) => {
  try { r(JSON.parse(String(out).slice(String(out).indexOf('['))).find((x: any) => x.name === name) || null); } catch { r(null); }
}));
async function oldRun(name: string): Promise<OldRun> {
  const p = await pm2Find(name), e = p?.pm2_env || {}, isolated = isIsolated(name);
  const out: OldRun = { online: !p || ['online', 'launching', 'waiting restart'].includes(e.status), isolated };
  if (p && !isolated && e.pm_exec_path && !/Serve\.js$/.test(e.pm_exec_path)) {
    out.start = ['start', e.pm_exec_path, '--name', name, '--cwd', e.pm_cwd || path.join(APPS, name), '--restart-delay', '10000'];
    if (e.exec_interpreter && e.exec_interpreter !== 'node') out.start.push('--interpreter', e.exec_interpreter);
    if (e.max_memory_restart) out.start.push('--max-memory-restart', String(e.max_memory_restart));
    if (Array.isArray(e.args) && e.args.length) out.start.push('--', ...e.args.map(String));
  }
  return out;
}
// start a project outside the sandbox, the way its files ask for
async function startPlain(j: Job, name: string, appDir: string, info: ReturnType<typeof detect>): Promise<number> {
  if (readStart(name)) { const r = await startProject(name).catch(e => ({ code: 1, out: e.message })); if (r.code) push(j, r.out.slice(-500)); return r.code; } // the owner has said how
  await run(j, 'pm2', ['delete', name], APPS);
  if (info.eco && startFileHitsSystem(path.join(appDir, info.eco))) { push(j, `الملف ${info.eco} فيه برنامج باسم من برامج النظام. غيّر الاسم وارفعه من جديد`); return 1; }
  if (info.eco) return run(j, 'pm2', ['start', info.eco, '--update-env'], appDir);
  if (info.type === 'node') return (info as any).hasStart ? run(j, 'pm2', ['start', 'npm', '--name', name, '--', 'start'], appDir) : run(j, 'pm2', ['start', info.entry!, '--name', name, '--restart-delay', '10000'], appDir);
  if (info.type === 'python') return run(j, 'pm2', ['start', info.entry!, '--name', name, '--interpreter', path.join(appDir, 'venv/bin/python'), '--restart-delay', '10000'], appDir);
  if (info.type === 'static') return run(j, 'pm2', ['serve', appDir, String(4000 + (parseInt(crypto.createHash('md5').update(name).digest('hex').slice(0, 4), 16) % 900)), '--name', name, '--spa'], appDir);
  return run(j, 'pm2', ['start', info.entry!, '--name', name, '--interpreter', 'bash'], appDir);
}
async function restorePrevious(j: Job, name: string, s: Swap): Promise<boolean> {
  const appDir = path.join(APPS, name), prevDir = path.join(BACKUPS, s.prev);
  try {
    if (!fs.existsSync(prevDir)) throw new Error('النسخة السابقة مو موجودة');
    push(j, 'أرجّع النسخة السابقة…');
    // an install that was cut off keeps writing for a few seconds; it must be dead before the good files come back
    if (s.old.isolated && !s.started) { execFile('pkill', ['-f', `127\\.0\\.0\\.1 ${name} deps$`], () => { /* nothing left to stop */ }); await new Promise(r => setTimeout(r, 6000)); }
    await run(j, 'pm2', ['stop', name], APPS);
    if (lexists(appDir)) {
      const failed = path.join(BACKUPS, `${name}@${stamp()}-failed`); fs.renameSync(appDir, failed);
      if (s.venv && !lexists(path.join(prevDir, 'venv')) && lexists(path.join(failed, 'venv'))) fs.renameSync(path.join(failed, 'venv'), path.join(prevDir, 'venv'));
      // a WhatsApp login changes all the time: if the new version already used it, its copy is the valid one
      const a = path.join(failed, 'auth_info'), b = path.join(prevDir, 'auth_info');
      try { if (s.started && fs.statSync(path.join(a, 'creds.json')).mtimeMs > fs.statSync(path.join(b, 'creds.json')).mtimeMs) { fs.renameSync(b, b + '.old'); fs.cpSync(a, b, { recursive: true }); fs.rmSync(b + '.old', { recursive: true, force: true }); } } catch { if (!lexists(b) && lexists(b + '.old')) fs.renameSync(b + '.old', b); }
    }
    fs.renameSync(prevDir, appDir);
    let code = 0;
    if (s.old.isolated) { const r = await startIsolated(name, null); code = r.code; if (code) push(j, r.out.slice(-500)); }
    else if (s.old.start) { await run(j, 'pm2', ['delete', name], APPS); code = await run(j, 'pm2', s.old.start, appDir); }
    else code = await startPlain(j, name, appDir, detect(appDir));
    if (!s.old.online) await run(j, 'pm2', ['stop', name], APPS); // it was switched off before the update: leave it like that
    await run(j, 'pm2', ['save'], APPS); clearPending(name); pruneBackups(name);
    if (code) throw new Error('رجعت ملفاتها، بس ما اشتغلت');
    push(j, s.old.online ? 'رجعت النسخة السابقة وهي شغّالة' : 'رجعت النسخة السابقة (كانت موقوفة من قبل التحديث)');
    try { recordHealthEvent('auto-rollback', 'warn', `تحديث ${name} فشل، ورجّعت نسخته السابقة تلقائيًا`); } catch { /* ignore */ }
    return true;
  } catch (e: any) {
    push(j, `ما قدرت أرجّع النسخة السابقة: ${e.message}`);
    try { recordHealthEvent('auto-rollback', 'crit', `تحديث ${name} فشل، وما قدرت أرجّع نسخته السابقة: ${e.message}`); } catch { /* ignore */ }
    return false;
  }
}
// the server restarted in the middle of an update: undo it, unless the new version is already up. The list is read now, once:
// anything written later belongs to an update that is running normally. Registering the job right away blocks a second upload.
const interrupted: { j: Job; s: Swap }[] = [];
try {
  for (const f of fs.readdirSync(BACKUPS)) {
    const name = (f.match(/^\.pending-(.+)\.json$/) || [])[1]; if (!name) continue;
    try {
      const j: Job = { id: crypto.randomBytes(6).toString('hex'), name, status: 'running', log: ['السيرفر أعاد التشغيل في نص التحديث'], started: Date.now() };
      interrupted.push({ j, s: JSON.parse(fs.readFileSync(path.join(BACKUPS, f), 'utf8')) }); jobs.set(j.id, j);
    } catch { clearPending(name); }
  }
} catch { /* no backups folder yet */ }
if (interrupted.length) setTimeout(async () => {
  for (const { j, s } of interrupted) {
    try {
      if (s.started && (await pm2Find(j.name))?.pm2_env?.status === 'online') { push(j, 'النسخة الجديدة شغّالة'); clearPending(j.name); pruneBackups(j.name); j.status = 'done'; continue; }
      if (fs.existsSync(path.join(BACKUPS, s.prev))) await restorePrevious(j, j.name, s);
      else { // stopped, but not moved yet: the old version is still in place and only needs to be started again
        push(j, 'التحديث ما بدأ. أشغّل نسختك من جديد'); clearPending(j.name);
        if (s.old.online) { if (s.old.isolated) await startIsolated(j.name, null); else await run(j, 'pm2', ['restart', j.name], APPS); await run(j, 'pm2', ['save'], APPS); }
      }
      j.status = 'failed';
    } catch (e: any) { push(j, e.message); j.status = 'failed'; }
    finally { j.ended = Date.now(); saveLog(j); }
  }
}, 3000);

async function deploy(j: Job, zipFile: string, onEnd?: (ok: boolean, cancelled: boolean) => void | Promise<void>, onPlaced?: () => void, onStarted?: () => void) {
  const name = j.name, appDir = path.join(APPS, name), stage = path.join(APPS, `.stage-${name}-${j.id}`);
  const stopIfCancelled = () => { if (control.get(j.id)?.cancelled) throw new Error('انلغى الرفع'); };
  let swap: Swap | null = null, existed = false; // swap: set while an update can still be undone
  try {
    fs.mkdirSync(stage, { recursive: true });
    push(j, 'أفك الضغط…');
    if (await run(j, 'python3', ['-c', EXTRACT_PY, zipFile, stage], APPS)) throw new Error('فشل فك الضغط (ملف غير صالح أو غير آمن)');
    stopIfCancelled();
    const real = findRoot(stage);
    if (real && real !== stage) {
      push(j, `المشروع كان داخل مجلد: ${path.relative(stage, real)}. أخذته كمجلد المشروع`);
      const tmp = stage + '-raw'; fs.renameSync(stage, tmp); fs.renameSync(path.join(tmp, path.relative(stage, real)), stage); fs.rmSync(tmp, { recursive: true, force: true });
    }
    const info = detect(stage); j.type = info.type;
    push(j, `نوع المشروع: ${info.type}${info.eco ? ' (فيه ' + info.eco + ')' : ''}${info.entry ? '، وملف التشغيل: ' + info.entry : ''}`);
    if (info.type === 'unknown' && !info.eco && !info.entry) throw new Error('ما عرفت نوع المشروع: لازم يكون فيه package.json أو requirements.txt/main.py أو index.html أو ecosystem.config');

    existed = fs.existsSync(appDir); const sandboxed = isIsolated(name);
    if (existed) for (const k of KEEP) {
      const from = path.join(appDir, k), to = path.join(stage, k);
      if (fs.existsSync(from) && !fs.existsSync(to)) { fs.cpSync(from, to, { recursive: true }); push(j, `بقى ${k} من النسخة السابقة`); }
    }
    if (lexists(path.join(stage, '.env')) && fs.lstatSync(path.join(stage, '.env')).isFile()) fs.chmodSync(path.join(stage, '.env'), 0o600);

    if (info.type === 'node' && fs.existsSync(path.join(stage, 'node_modules'))) {
      fs.rmSync(path.join(stage, 'node_modules'), { recursive: true, force: true });
      push(j, 'تركت node_modules اللي جت في الملف لأنها مبنية لجهاز ثاني، وأنزّلها من جديد هنا');
    }
    if (sandboxed) {
      // find out now, while nothing has been touched yet, whether there is a way to start it
      let own = ''; try { own = readOwn(path.join(stage, '.ezpanel-start')).trim(); } catch { /* none */ }
      if (!own && !guessStart(stage)) throw new Error('ما عرفت كيف أشغّل المشروع: أضف "start" في package.json، أو ملف اسمه ‎.ezpanel-start فيه أمر التشغيل في سطر واحد');
      push(j, 'المشروع يشتغل معزول، فالمكتبات تنثبت داخل صندوقه بعد تبديل النسخة');
    } else {
      if (info.type === 'python' && fs.existsSync(path.join(appDir, 'venv')) && !fs.existsSync(path.join(stage, 'venv'))) fs.cpSync(path.join(appDir, 'venv'), path.join(stage, 'venv'), { recursive: true, verbatimSymlinks: true });
      push(j, 'أثبّت المكتبات…');
      if (!await installDeps(j, stage)) throw new Error('ما تثبتت المكتبات. السبب مكتوب في سجل الرفع');
    }

    stopIfCancelled();
    if (existed) {
      const s: Swap = { prev: `${name}@${stamp()}`, old: await oldRun(name) };
      savePending(name, s); swap = s;
      await run(j, 'pm2', ['stop', name], APPS);
      fs.renameSync(appDir, path.join(BACKUPS, s.prev));
      push(j, `انحفظت النسخة السابقة: ${s.prev}`);
    }
    fs.renameSync(stage, appDir);
    if (swap && sandboxed && info.type === 'python' && lexists(path.join(BACKUPS, swap.prev, 'venv')) && !lexists(path.join(appDir, 'venv'))) { fs.renameSync(path.join(BACKUPS, swap.prev, 'venv'), path.join(appDir, 'venv')); swap.venv = true; savePending(name, swap); }
    try { onPlaced?.(); } catch { /* ignore */ }

    push(j, 'أشغّله…');
    let code: number;
    if (sandboxed) {
      const depsCode = await sandboxDeps(l => push(j, l), name, undefined, k => { const c = control.get(j.id); if (c) c.kill = k; }); stopIfCancelled();
      if (depsCode) throw new Error('ما تثبتت المكتبات. السبب مكتوب في سجل الرفع');
      if (!readStart(name)) writeStart(name, guessStart(appDir));
      push(j, `أمر التشغيل (داخل صندوقه): ${readStart(name)}`);
      if (swap) { swap.started = true; savePending(name, swap); }
      const r = await startIsolated(name, null); push(j, r.code ? r.out.slice(-500) : 'اشتغل داخل صندوقه'); code = r.code;
    } else {
      if (swap) { swap.started = true; savePending(name, swap); }
      code = await startPlain(j, name, appDir, info);
    }
    stopIfCancelled();
    if (code) throw new Error('فشل التشغيل في PM2');
    j.up = true; try { onStarted?.(); } catch { /* ignore */ }
    await run(j, 'pm2', ['save'], APPS);
    push(j, 'أراقبه 60 ثانية قبل ما أقول لك تم…');
    for (let i = 0; i < 12; i++) {
      await new Promise(r => setTimeout(r, 5000)); stopIfCancelled();
      const st = await pm2Status(name);
      if (st && (st.status === 'errored' || st.restarts >= 3)) { lastWords(j, name); throw new Error(swap ? 'الكود الجديد يشتغل ويطيح.' : 'المشروع يشتغل ويطيح. السبب مكتوب في آخر سجله.'); }
    }
    if (swap) { swap = null; clearPending(name); pruneBackups(name); }
    j.status = 'done'; push(j, 'تم. المشروع شغّال، ويرجع لحاله لو انطفى الجوال.');
  } catch (e: any) {
    const cancelled = !!control.get(j.id)?.cancelled; if (!cancelled) push(j, e.message);
    fs.rmSync(stage, { recursive: true, force: true });
    if (swap) { if (await restorePrevious(j, name, swap)) push(j, cancelled ? 'انلغى التحديث، وبقيت على نسختك السابقة.' : `التحديث ما ضبط، وبقيت على نسختك السابقة. ${e.message}`); }
    else if (cancelled) push(j, existed ? 'انلغى التحديث، ونسختك ما تغيّرت.' : 'انلغى الرفع، وانحذفت ملفاته.');
    j.status = 'failed';
  } finally {
    const cancelled = !!control.get(j.id)?.cancelled; control.delete(j.id);
    j.ended = Date.now(); fs.rmSync(zipFile, { force: true }); saveLog(j);
    try { await onEnd?.(j.status === 'done', cancelled); } catch { /* ignore */ }
  }
}

// names already used by PM2 (dashboard, cloudflared, ...); null = could not ask PM2
export function pm2Names(): Promise<string[] | null> {
  return new Promise(r => execFile('pm2', ['jlist'], { maxBuffer: 20 * 1024 * 1024, timeout: 60000 }, (_e, out) => {
    try { r(JSON.parse(String(out).slice(String(out).indexOf('['))).map((x: any) => String(x.name))); } catch { r(null); }
  }));
}
// free for a brand-new project? (no folder, no old versions, nothing being deployed under that name)
export const nameFree = (name: string) => NAME_RE.test(name) && !RESERVED.has(name) && !isSystemName(name) && !lexists(path.join(APPS, name)) && !listBackups(name).length && ![...jobs.values()].some(j => j.name === name && j.status === 'running');
export const projectExists = (name: string) => NAME_RE.test(name) && fs.existsSync(path.join(APPS, name));
export const isZip = (buf: any): buf is Buffer => Buffer.isBuffer(buf) && buf.length >= 22 && buf.readUInt32LE(0) === 0x04034b50;
export const jobView = (id: string, from: number) => { const j = jobs.get(id); return j ? { ...j, log: j.log.slice(from), total: j.log.length } : null; };
export function freeDisk(): number { try { const s: any = (fs as any).statfsSync(APPS); return s.bavail * s.bsize; } catch { return Infinity; } }
export function launch(name: string, buf: Buffer, onEnd?: (ok: boolean, cancelled: boolean) => void | Promise<void>, onPlaced?: () => void, onStarted?: () => void): string {
  const id = crypto.randomBytes(6).toString('hex');
  const tmp = path.join(os.tmpdir(), `upload-${id}.zip`);
  fs.writeFileSync(tmp, buf, { mode: 0o600 });
  const j: Job = { id, name, status: 'running', log: [`وصل الملف كامل (${buf.length > 1048576 ? `${(buf.length / 1048576).toFixed(1)} ميجا` : `${Math.max(1, Math.round(buf.length / 1024))} كيلو`})`], started: Date.now() };
  jobs.set(id, j); control.set(id, { cancelled: false });
  for (const [k, v] of jobs) if (v.ended && Date.now() - v.ended > 6 * 3600e3) jobs.delete(k);
  deploy(j, tmp, onEnd, onPlaced, onStarted);
  return id;
}
// stop a running upload; the caller's onEnd(…, cancelled=true) removes what is already on disk
export function cancelJob(id: string): boolean {
  const c = control.get(id), j = jobs.get(id); if (!c || j?.status !== 'running') return false;
  c.cancelled = true; j.cancelled = true; push(j, 'طلبت الإلغاء. أوقفه…'); try { c.kill?.(); } catch { /* already gone */ }
  return true;
}
// ---------- big files in pieces: nothing over 100 MB comes through Cloudflare in one go, and a piece that got lost on the way is simply sent again ----------
const PIECE = 40 * 1024 * 1024, WAIT = 15 * 60e3; interface Parts { file: string; size: number; got: number; t: number }
const parts = new Map<string, Parts>();
const dropParts = (id: string) => { const p = parts.get(id); if (!p) return; parts.delete(id); fs.rm(p.file, { force: true }, () => { /* gone */ }); };
setInterval(() => { for (const [id, p] of parts) if (Date.now() - p.t > WAIT) dropParts(id); }, 60e3).unref(); // whoever sent it does not come back
// the whole file, once every piece is there; the pieces are gone afterwards
export function takeParts(id: string): Buffer | null { const p = parts.get(id); if (!p || p.got !== p.size) return null; let b: Buffer | null = null; try { b = fs.readFileSync(p.file); } catch { /* cleaned away */ } dropParts(id); return b?.length === p.size ? b : null; }
router.post('/parts', notWhileRepairing, (req, res) => {
  const size = Number(req.query.size); if (!Number.isInteger(size) || size < 22) return res.status(400).json({ error: 'حجم الملف غير واضح' });
  if (size > MAX_ZIP) return res.status(413).json({ error: `الملف أكبر من ${MAX_ZIP / 1048576} ميجا. احذف منه node_modules و venv، السيرفر ينزّلها بنفسه` });
  if (parts.size >= 3) return res.status(429).json({ error: 'في ملفات ثانية ترتفع الحين، جرّب بعد شوي' });
  if (freeDisk() < 2 * 1024 * 1024 * 1024) return res.status(507).json({ error: 'المساحة الفاضية في الجوال أقل من 2 جيجا. فضّ مساحة أول' });
  const id = crypto.randomBytes(12).toString('hex'), file = path.join(os.tmpdir(), `upload-${id}.part`);
  fs.writeFileSync(file, '', { mode: 0o600, flag: 'wx' }); parts.set(id, { file, size, got: 0, t: Date.now() }); res.json({ id, piece: PIECE });
});
router.post('/parts/:id', express.raw({ type: () => true, limit: PIECE }), (req, res) => {
  const p = parts.get(String(req.params.id)); if (!p) return res.status(404).json({ error: 'الرفع انقطع، ابدأ من جديد' });
  const b = req.body as Buffer; p.t = Date.now();
  if (Number(req.query.at) !== p.got) return res.status(409).json({ got: p.got }); // sent twice, or one is missing: the page goes on from here
  if (!Buffer.isBuffer(b) || !b.length || p.got + b.length > p.size) return res.status(400).json({ error: 'قطعة من الملف وصلت ناقصة' });
  fs.appendFileSync(p.file, b); p.got += b.length; res.json({ got: p.got });
});
router.delete('/parts/:id', (req, res) => { dropParts(String(req.params.id)); res.json({ ok: true }); });

router.post('/', notWhileRepairing, express.raw({ type: () => true, limit: MAX_ZIP }), async (req, res) => {
  const name = String(req.query.name || '').toLowerCase().trim();
  if (isRepairing()) return res.status(409).json({ error: REPAIRING }); // it may have started while the file was on its way
  if (!NAME_RE.test(name) || RESERVED.has(name) || isSystemName(name)) return res.status(400).json({ error: 'اسم المشروع: حروف إنجليزية صغيرة وأرقام و - فقط (2-41 حرف)' });
  const buf = req.query.parts ? takeParts(String(req.query.parts)) : req.body as Buffer;
  if (!isZip(buf)) return res.status(400).json({ error: 'الملف لازم يكون .zip صالح' });
  if ([...jobs.values()].some(j => j.name === name && j.status === 'running')) return res.status(409).json({ error: 'في نشر شغّال لنفس المشروع' });
  const isNew = !projectExists(name);
  if (isNew) {
    // PM2 reads a number as a process id and "all" as everything, and an existing program must not be replaced by a project
    if (!/^[a-z]/.test(name) || name === 'all') return res.status(400).json({ error: 'اسم المشروع لازم يبدأ بحرف إنجليزي' });
    const names = await pm2Names(); if (!names) return res.status(503).json({ error: 'السيرفر مشغول، جرّب بعد شوي' });
    if (names.includes(name)) return res.status(409).json({ error: 'الاسم مستخدم لبرنامج ثاني في السيرفر. اختر اسم ثاني' });
    if (sandboxAvailable()) setIsolatedFlag(name, true); // everything new starts isolated; it can be changed in the project's settings
  }
  if (freeDisk() < 2 * 1024 * 1024 * 1024) { if (isNew) setIsolatedFlag(name, false); return res.status(507).json({ error: 'المساحة الفاضية في الجوال أقل من 2 جيجا. فضّ مساحة أول' }); }
  res.json({ id: launch(name, buf, async (_ok, cancelled) => {
    // a new project that was called off leaves nothing behind (its sandbox gets a moment to end first, or npm could make the folder again)
    if (cancelled && isNew) { await new Promise(r => setTimeout(r, 7000)); await removeProject(name); }
    if (isNew && !projectExists(name)) setIsolatedFlag(name, false);
  }) });
});
router.get('/jobs/:id', (req, res) => {
  const j = jobs.get(req.params.id); if (!j) return res.status(404).json({ error: 'not found' });
  const from = +(req.query.from || 0); res.json({ ...j, log: j.log.slice(from), total: j.log.length });
});
router.post('/jobs/:id/cancel', (req, res) => { if (!cancelJob(String(req.params.id))) return res.status(409).json({ error: 'خلص من قبل، ما بقى شي ينلغى' }); res.json({ ok: true }); });
router.get('/apps', (_req, res) => {
  const apps = fs.readdirSync(APPS, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.') && !RESERVED.has(d.name))
    .map(d => ({ name: d.name, backups: listBackups(d.name).filter(x => !isFailed(x)), isolated: isIsolated(d.name), type: detect(path.join(APPS, d.name)).type }));
  const now = uploading(); res.json({ apps, running: now && { id: now.id, name: now.name } }); // a page that was closed meanwhile picks it up again
});
router.get('/history', (_req, res) => {
  try {
    const items = fs.readdirSync(LOGS).filter(x => x.endsWith('.json')).sort().reverse().slice(0, 30).map(f => {
      try { const j = JSON.parse(fs.readFileSync(path.join(LOGS, f), 'utf8')); return { file: f, kind: /_deps\.json$/.test(f) ? 'libraries' : 'upload', name: j.name, status: j.status, started: j.started, ended: j.ended, type: j.type, last: j.log.slice(-1)[0] || '' }; } catch { return null; }
    }).filter(Boolean);
    res.json({ items });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});
router.get('/history/:file', (req, res) => {
  const f = String(req.params.file); if (!/^[\w.-]+\.json$/.test(f)) return res.status(400).json({ error: 'اسم غير صالح' });
  try { res.json(JSON.parse(fs.readFileSync(path.join(LOGS, f), 'utf8'))); } catch { res.status(404).json({ error: 'غير موجود' }); }
});

export default router;
