// @group ProcessList : the PM2 list the dashboard shows — real CPU/RAM, and no secrets in it
import fs from 'fs';
import path from 'path';
import pm2 from 'pm2';
import { ownEnv } from './clean-env';
import { executePM2Command } from './pm2-connection';
import { withRealStats } from './procStats';
import { isSystemProgram } from './systemPrograms';

const SECRET = /SECRET|TOKEN|PASSW|PRIVATE|CREDENTIAL|API_?KEY|_KEY$/i;
const mask = (env: any) => { if (env && typeof env === 'object') for (const k of Object.keys(env)) if (typeof env[k] === 'string' && env[k] && SECRET.test(k)) env[k] = '••••••'; };
let running: Promise<any[]> | null = null;
// several open pages ask at the same moment: they share one question to PM2
export function listProcesses(): Promise<any[]> {
  if (!running) running = executePM2Command<any[]>(cb => pm2.list(cb)).then(withRealStats).then(list => { for (const p of list) { mask(p?.pm2_env); mask(p?.pm2_env?.env); } return list; }).finally(() => { running = null; });
  return running;
}
// a program whose folder lies in /root/apps is a project: the pages link to its files, keys and versions
const APPS = process.env.EZPM2GUI_APPS_DIR || '/root/apps';
export function projectOf(p: any): string | undefined {
  const inside = path.relative(APPS, p?.pm2_env?.pm_cwd || '/').split(path.sep)[0];
  return [p?.name, inside].find(n => typeof n === 'string' && /^[a-z0-9][a-z0-9_-]{1,40}$/.test(n) && fs.existsSync(path.join(APPS, n)));
}
// of everything PM2 knows about a program only this goes to the pages: every three seconds, often over a phone's data. (The environment
// alone, which PM2 lists twice, was many times as much as all the rest.)
export const brief = (p: any) => {
  const { status, pm_uptime, restart_time, exec_mode, namespace, created_at } = p.pm2_env || {};
  return { pm_id: p.pm_id, name: p.name, pid: p.pid, monit: p.monit, pm2_env: { status, pm_uptime, restart_time, exec_mode, namespace, created_at } };
};
const slim = (p: any) => ({ ...brief(p), project: projectOf(p) });
// and of a single one, on its own page: also where it lies, and the variables that were given to it alone (secret ones hidden)
export const whole = (p: any) => { const s = brief(p), e = p.pm2_env || {}; mask(e.env); return { ...s, pm2_env: { ...s.pm2_env, pm_exec_path: e.pm_exec_path, pm_cwd: e.pm_cwd, exec_interpreter: e.exec_interpreter, args: e.args, env: ownEnv(e.env || {}) } }; };
// what every page shows as "programs": the owner's own. The system's are in their own section (routes/system.ts).
export const userPrograms = (): Promise<any[]> => listProcesses().then(list => list.filter(p => !isSystemProgram(p)).map(slim));
export async function oneProgram(id: number): Promise<any | null> {
  const p = (await listProcesses()).find(x => x.pm_id === id && !isSystemProgram(x)); return p ? { ...whole(p), project: projectOf(p) } : null;
}
