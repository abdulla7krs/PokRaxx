// @group DeployApplication : start a program whose files are already on the server (a zip from outside goes through projectUpload), and
// one start file with all of the owner's programs for another server.
import { Router } from 'express';
import crypto from 'crypto';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { ownEnv } from '../utils/clean-env';
import { depsStatus, installDeps, projectType, push } from '../utils/deps';
import { pm2List, pm2Start, saveList } from '../utils/pm2Control';
import { reportBusy } from '../utils/serverBusy';
import { guessStart, isIsolated, readStart } from '../utils/sandbox';
import { isSystemName, isSystemProgram, REFUSED, startFileHitsSystem } from '../utils/systemPrograms';

const router: Router = Router();
const APPS = () => process.env.EZPM2GUI_APPS_DIR || '/root/apps';
const RUNNABLE = /\.(js|mjs|cjs|py|sh)$/i, no = (status: number, text: string, more: object = {}) => Object.assign(new Error(text), { status, more });
interface Job { id: string; name: string; status: 'running' | 'done' | 'failed'; log: string[]; pmId?: number }
const jobs = new Map<string, Job>();
reportBusy(() => { const j = [...jobs.values()].find(x => x.status === 'running'); return j ? `جالس يشغّل ${j.name}` : null; });

// ---------- look for the file ----------
router.get('/browse', (req, res) => {
  try {
    const dir = path.resolve(os.homedir(), String(req.query.path || '.')); if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw no(404, 'المجلد مو موجود');
    const dirs: string[] = [], files: string[] = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === '__pycache__') continue; if (e.isDirectory()) dirs.push(e.name); else if (e.isFile() && RUNNABLE.test(e.name)) files.push(e.name); }
    const st: any = depsStatus(dir), order = (a: string, b: string) => a.localeCompare(b);
    res.json({ path: dir, parent: dir === '/' ? null : path.dirname(dir), dirs: dirs.sort(order).slice(0, 300), files: files.sort(order).slice(0, 300), missing: st.missing?.length || 0, type: projectType(dir) });
  } catch (e: any) { res.status(e.status || 500).json({ error: e.code === 'EACCES' ? 'ما عندي صلاحية أفتح هذا المجلد' : e.message }); }
});

// ---------- start it ----------
const last = (file: string, n = 12) => { try { return fs.readFileSync(file, 'utf8').slice(-8000).split('\n').filter(Boolean).slice(-n); } catch { return []; } };
async function start(j: Job, o: { script: string; dir: string; interpreter: string; args: string[]; env: Record<string, string>; maxMemory?: string; install: boolean }): Promise<void> {
  if (o.install) { push(j, 'أثبّت المكتبات…'); if (!await installDeps(j, o.dir)) throw new Error('ما تثبتت المكتبات، فما شغّلته. السبب في السطور اللي فوق.'); }
  const venv = path.join(o.dir, 'venv/bin/python'), interpreter = o.interpreter === 'python3' && fs.existsSync(venv) ? venv : o.interpreter; // its own libraries, when it has some
  push(j, `أشغّل ${path.basename(o.script)}…`);
  await pm2Start({ name: j.name, script: o.script, args: o.args, cwd: o.dir, interpreter, env: o.env, autorestart: true, restart_delay: 10000, ...(o.maxMemory ? { max_memory_restart: o.maxMemory } : {}) });
  await new Promise(r => setTimeout(r, 4000));
  const p = (await pm2List()).find(x => x.name === j.name); if (!p) throw new Error('ما ظهر في قائمة البرامج بعد التشغيل'); j.pmId = p.pm_id;
  await saveList(); // it starts again after the phone restarts
  if (p.pm2_env?.status !== 'online' || p.pm2_env?.restart_time > 0) { for (const l of last(p.pm2_env?.pm_err_log_path)) push(j, l); throw new Error('اشتغل وطاح على طول. السبب في السطور اللي فوق.'); }
  push(j, 'شغّال.');
}
router.post('/', async (req, res) => {
  try {
    const b = req.body || {}, name = String(b.name || '').trim(), script = path.resolve(os.homedir(), String(b.script || ''));
    if (!/^[a-zA-Z0-9][\w.-]{0,40}$/.test(name)) throw no(400, 'الاسم لازم يكون حروف إنجليزية وأرقام بدون مسافات');
    if (!b.script || !fs.existsSync(script) || !fs.statSync(script).isFile()) throw no(400, 'ما لقيت الملف');
    if (isSystemName(name) || startFileHitsSystem(script)) throw no(403, REFUSED);
    const inApps = path.relative(APPS(), script).split(path.sep); if (inApps[0] !== '..' && !path.isAbsolute(inApps[0]) && inApps.length > 1) throw no(409, 'هذا الملف داخل مشروع من مشاريعك. شغّله من صفحة المشروع.', { project: inApps[0] });
    if ((await pm2List()).some(p => p.name === name)) throw no(409, 'في برنامج شغّال بنفس الاسم. اختر اسم ثاني.'); // PM2 would have replaced it without a word
    const dir = b.cwd ? path.resolve(os.homedir(), String(b.cwd)) : path.dirname(script); if (!fs.existsSync(dir)) throw no(400, 'ما لقيت المجلد');
    const env = Object.fromEntries(Object.entries(b.env && typeof b.env === 'object' ? b.env : {}).filter(([k]) => /^[A-Za-z_]\w*$/.test(k)).map(([k, v]) => [k, String(v)])), port = String(b.port ?? '').trim(); if (port) { if (!/^\d+$/.test(port) || +port < 1 || +port > 65535) throw no(400, 'رقم المنفذ من 1 إلى 65535'); env.PORT = port; }
    if (b.maxMemory && !/^\d+[MG]$/i.test(b.maxMemory)) throw no(400, 'حد الرام مثل 256M أو 1G');
    const interpreter = /\.(m|c)?js$/i.test(script) ? 'node' : /\.py$/i.test(script) ? 'python3' : /\.sh$/i.test(script) ? 'bash' : 'none', j: Job = { id: crypto.randomBytes(8).toString('hex'), name, status: 'running', log: [] };
    jobs.set(j.id, j); for (const k of [...jobs.keys()].slice(0, -20)) jobs.delete(k); res.json({ id: j.id });
    start(j, { script, dir, interpreter, env, install: b.install !== false, maxMemory: b.maxMemory || undefined, args: (Array.isArray(b.args) ? b.args : String(b.args || '').split(/\s+/)).map(String).filter(Boolean) })
      .then(() => { j.status = 'done'; }, e => { push(j, e.message); j.status = 'failed'; });
  } catch (e: any) { res.status(e.status || 500).json({ error: e.message, ...e.more }); }
});
router.get('/jobs/:id', (req, res) => { const j = jobs.get(req.params.id); if (!j) { res.status(404).json({ error: 'السيرفر أعاد التشغيل في النص' }); return; } const from = Math.max(0, +(req.query.from || 0)); res.json({ status: j.status, name: j.name, pmId: j.pmId, total: j.log.length, log: j.log.slice(from) }); });

// @group Ecosystem : the owner's programs as a start file. The server's own programs are left out (started from a second file they
// would run twice), and so is everything a program only inherited from the dashboard, its secret included. An isolated project is written
// down with the command it runs inside its box, because the box itself only exists on this phone.
const startFile = (list: any[]): string => {
  const apps = list.filter(p => !isSystemProgram(p) && !/^cron-/.test(p.name)).map(p => {
    const e = p.pm2_env, box = isIsolated(p.name), dir = path.join(APPS(), p.name), command = box ? readStart(p.name) || guessStart(dir) : '';
    return {
      name: p.name,
      ...(box ? { script: 'bash', args: ['-c', `exec ${command}`], interpreter: 'none', cwd: dir } : {
        script: e.pm_exec_path, ...(Array.isArray(e.args) && e.args.length ? { args: e.args } : {}), cwd: e.pm_cwd,
        ...(e.exec_interpreter && e.exec_interpreter !== 'node' ? { interpreter: e.exec_interpreter } : {}), instances: e.instances || 1, exec_mode: e.exec_mode === 'cluster_mode' ? 'cluster' : 'fork', env: ownEnv(e.env || {}),
      }),
      autorestart: e.autorestart !== false, restart_delay: e.restart_delay || 10000, ...(e.max_memory_restart ? { max_memory_restart: e.max_memory_restart } : {}),
    };
  });
  return `// pm2 start ecosystem.config.js\nmodule.exports = {\n  apps: ${JSON.stringify(apps, null, 2).replace(/\n/g, '\n  ')}\n};\n`;
};
const programs = async (all: boolean) => (await pm2List()).filter(p => all || p.pm2_env?.status === 'online');
router.get('/generate-ecosystem-preview', async (req, res) => { try { res.json({ success: true, content: startFile(await programs(req.query.all !== '0')) }); } catch (e: any) { res.status(500).json({ error: e.message }); } });
// It used to be written into the dashboard's own folder, over the file the dashboard itself is started with (found 2026-12-23).
router.post('/generate-ecosystem', async (req, res) => {
  try {
    const file = path.resolve(os.homedir(), String(req.body?.path || 'ecosystem.config.js'));
    if (!fs.existsSync(path.dirname(file))) { res.status(400).json({ error: 'المجلد مو موجود' }); return; }
    if (fs.existsSync(file) && !/ecosystem|pm2/i.test(path.basename(file))) { res.status(409).json({ error: 'في ملف ثاني بنفس الاسم، اختر اسم غيره' }); return; }
    fs.writeFileSync(file, startFile(await programs(req.body?.includeAllProcesses !== false)), { mode: 0o600 }); res.json({ success: true, path: file });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});
export default router;
