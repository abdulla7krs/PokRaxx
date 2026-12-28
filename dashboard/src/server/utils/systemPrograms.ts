// @group SystemPrograms : the programs the server itself is made of: this dashboard, the tunnel and PM2's helpers.
// They are not the owner's projects, so they are listed apart and read-only, and nobody can stop, restart, delete or change them
// from the dashboard, the owner included: one wrong tap would take everything down. Only self-repair and the update installer
// restart them. (The installer and the watchdog on the phone talk to PM2 directly and never pass through here.)
import fs from 'fs';
import os from 'os';
import path from 'path';
import { NextFunction, Request, Response, Router } from 'express';
import pm2 from 'pm2';
import { executePM2Command } from './pm2-connection';

export interface SystemLabel { label: string; what: string }
const LABELS: Record<string, SystemLabel> = {
  dashboard: { label: 'لوحة التحكم', what: 'هذي الصفحات كلها، ومعها بوابة المشاريع' },
  cloudflared: { label: 'نفق المواقع', what: 'يوصّل مواقعك وهذي اللوحة بالإنترنت' },
  'pm2-logrotate': { label: 'منظّف السجلات', what: 'يقسم سجلات البرامج قبل ما تكبر' },
  'pm2-server-monit': { label: 'قياس الجهاز', what: 'يقيس المعالج والذاكرة والتخزين' },
  'pm2-auto-pull': { label: 'متابع التحديثات', what: 'يتابع المشاريع المربوطة بمستودع كود' },
  '@thechandanbhagat/pm2-notifier': { label: 'مراقب البرامج', what: 'يلاحظ إذا وقف برنامج أو رجع' },
};
const CORE = new Set(['dashboard', 'cloudflared']);
export const isSystemName = (name: unknown): boolean => Object.prototype.hasOwnProperty.call(LABELS, String(name));
export const systemLabel = (name: string): SystemLabel => (isSystemName(name) ? LABELS[name] : { label: name, what: 'برنامج مساعد للسيرفر' });
export const isModule = (p: any): boolean => p?.pm2_env?.pmx_module === true;
export function isSystemProgram(p: any): boolean {
  if (isModule(p) || isSystemName(p?.name ?? p?.pm2_env?.name)) return true;
  return process.env.pm_id !== undefined && String(p?.pm_id) === process.env.pm_id; // this dashboard, whatever it is called
}

const pm2List = () => executePM2Command<any[]>(cb => pm2.list(cb));
// Only an exact number or an exact name means a program. PM2 itself would also take "all", a namespace, a /pattern/ or the path of
// a start file here, and each of those can reach a system program.
export async function programsFor(ref: string, list: () => Promise<any[]> = pm2List): Promise<any[]> {
  const all = await list();
  return /^\d+$/.test(ref) ? all.filter(p => Number(p.pm_id) === Number(ref)) : all.filter(p => p.name === ref);
}

export const REFUSED = 'هذا من برامج النظام اللي يشتغل عليها السيرفر، فهو مقفول. لو وقف، يوقف معه كل شي.';
const refuse = (res: Response) => { res.status(403).json({ error: REFUSED, system: true }); };

// the folders those programs live in: nothing else may be started from there or written into them
function systemDirs(list: any[]): string[] {
  const dirs = new Set<string>([path.resolve(__dirname, '../../..')]);
  for (const p of list) {
    if (!isSystemProgram(p)) continue; const e = p.pm2_env || {};
    for (const d of [e.pm_cwd, e.pm_exec_path && path.dirname(e.pm_exec_path)]) if (d && path.resolve(d) !== '/' && path.resolve(d) !== process.env.HOME) dirs.add(path.resolve(d));
  }
  return [...dirs];
}
// a short path is meant from the home folder, as in every route that opens it
const inside = (file: string, dirs: string[]) => { const f = path.resolve(os.homedir(), file); return dirs.some(d => f === d || f.startsWith(d + path.sep)); };

// a scheduled script that would switch off or restart a system program through the pm2 command (a seat belt, not a jail:
// a script is free text, so this only catches what is written plainly)
export function scriptHitsSystem(text: string, list: any[]): boolean {
  const names = list.filter(isSystemProgram).flatMap(p => [String(p.name), String(p.pm_id)]).concat([...CORE]);
  // also as it stands inside a program: os.system("pm2 stop x"), execFile('pm2', ['stop', 'x'])
  for (const m of String(text).matchAll(/\bpm2(?:\.js)?['"`]?[\s,[(]+([^\n;&|]*)/g)) {
    const words = m[1].split(/[\s'"`,()[\]]+/).filter(Boolean), verb = words.find(w => !w.startsWith('-'));
    if (verb && ['kill', 'update', 'updatePM2', 'resurrect', 'unstartup'].includes(verb)) return true;
    if (!verb || !/^(stop|restart|reload|gracefulReload|delete|del|start|startOrRestart|startOrReload|scale|reset|sendSignal|flush|uninstall|module:.*)$/.test(verb)) continue;
    if (words.some(w => w === 'all' || (w.startsWith('/') && w.endsWith('/')) || names.includes(w))) return true;
  }
  return false;
}
// a start file ("ecosystem") carries programs with names of their own, and PM2 restarts and changes a running one with the same name
export function startFileHitsSystem(file: string): boolean {
  if (!/\.(json|ya?ml|config\.[cm]?js)$/i.test(file)) return false; let text = '';
  try { if (fs.statSync(file).size < 1048576) text = fs.readFileSync(file, 'utf8'); } catch { return false; }
  return [...text.matchAll(/\bname\b['"]?\s*[:=]\s*['"`]?([^'"`\s,}]+)/g)].some(m => isSystemName(m[1]));
}
const WRITES = (req: Request) => !['GET', 'HEAD', 'OPTIONS'].includes(req.method);

// one gate in front of every local route that can touch a program. Mounted before the routes themselves, with the same patterns.
export function systemGuard(list: () => Promise<any[]> = pm2List): Router {
  const r = Router();
  const safely = (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(() => { if (!res.headersSent) res.status(503).json({ error: 'ما قدرت أتأكد من البرنامج، جرّب مرة ثانية' }); });
  };
  const byId = safely(async (req, res, next) => {
    const hit = await programsFor(req.params.id, list);
    if (!hit.length) return res.status(404).json({ error: 'البرنامج غير موجود' });
    return hit.some(isSystemProgram) ? refuse(res) : next();
  });
  const newName = safely(async (req, res, next) => (req.body?.name !== undefined && (isSystemName(req.body.name) || (await programsFor(String(req.body.name), list)).some(isSystemProgram)) ? refuse(res) : next()));
  r.post('/process/:id/:action', byId);
  r.all('/cluster/:id', byId); r.all('/cluster/:id/:action', byId);
  r.all('/config/:id', byId, newName);
  // PM2's helpers: installing one again restarts it, removing or configuring one changes the server
  r.use('/modules', (req, res, next) => (WRITES(req) ? refuse(res) : next()));
  r.post('/deploy', newName, safely(async (req, res, next) => (req.body?.script && inside(String(req.body.script), systemDirs(await list())) ? refuse(res) : next())));
  r.post('/deploy/generate-ecosystem', safely(async (req, res, next) => {
    const file = req.body?.path && path.resolve(os.homedir(), String(req.body.path)); // the route reads it the same way
    if (file && inside(file, systemDirs(await list()))) return res.status(403).json({ error: 'هذا مجلد برامج النظام، وهو مقفول. اختر مكان ثاني.' });
    return file && !/\.(js|cjs|json)$/.test(file) ? res.status(400).json({ error: 'اسم الملف لازم ينتهي بـ .js' }) : next();
  }));
  const script = safely(async (req, res, next) => {
    const b = req.body || {}, all = await list(); let text = String(b.inlineScript || '');
    if (b.scriptPath) { if (inside(String(b.scriptPath), systemDirs(all))) return refuse(res); try { if (fs.statSync(b.scriptPath).size < 1048576) text += '\n' + fs.readFileSync(b.scriptPath, 'utf8'); } catch { /* the route reports a missing file */ } }
    return scriptHitsSystem(text, all) ? refuse(res) : next();
  });
  r.post('/cron-jobs', script); r.put('/cron-jobs/:id', script);
  r.use('/projects/:name', (req, res, next) => (WRITES(req) && isSystemName(req.params.name) ? refuse(res) : next()));
  r.post('/project-upload', (req, res, next) => (isSystemName(String(req.query.name || '').toLowerCase().trim()) ? refuse(res) : next()));
  // the dashboard is restarted by self-repair, at its end, when everything else is known to be fine
  r.post('/update/restart', (_req, res) => refuse(res));
  return r;
}
