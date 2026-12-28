// @group ProjectRun : a project has one start command, as one would type it in its folder. It runs in the project's own box (utils/sandbox)
// or, when the owner has taken the box away, directly on the server.
import fs from 'fs';
import path from 'path';
import { endCopies } from './oneCopy';
import { PM2_HOME, pm2Delete, pm2List, pm2Start, saveList } from './pm2Control';
import { tailFile } from './tailFile';
import { guessStart, isIsolated, readStart, startIsolated, writeStart } from './sandbox';
import { REFUSED, scriptHitsSystem, startFileHitsSystem } from './systemPrograms';

const APPS = process.env.EZPM2GUI_APPS_DIR || '/root/apps';
const SHELL = ['/bin/bash', '/usr/bin/bash'].find(f => fs.existsSync(f)) || 'bash';
type Ran = { code: number; out: string };

// how PM2 runs it now, written the way a person would type it ('' = it cannot be said in one line)
export function commandOf(p: any, dir: string): string {
  const e = p?.pm2_env; if (!e?.pm_exec_path) return '';
  const args: string[] = (Array.isArray(e.args) ? e.args : e.args ? [e.args] : []).map(String), rel = (f: string) => (f.startsWith(dir + path.sep) ? f.slice(dir.length + 1) : f), q = (a: string) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`);
  const script = String(e.pm_exec_path), base = path.basename(script), by = String(e.exec_interpreter || 'none');
  if (/^(ba|da)?sh$/.test(base) && args[0] === '-c') return args.slice(1).join(' ');
  if (/^npm(-cli\.js)?$/.test(base)) return ['npm', ...args.map(q)].join(' ');
  if (/Serve\.js$/.test(script) || /ezrun-client\.sh$/.test(script)) return '';
  return [by === 'none' ? '' : /(^|\/)node$/.test(by) ? 'node' : rel(by), q(rel(script)), ...args.map(q)].filter(Boolean).join(' ');
}
export async function startPlain(name: string, cmd: string): Promise<Ran> {
  const dir = path.join(APPS, name), list = await pm2List();
  const files = cmd.split(/\s+/).filter(w => w && !w.startsWith('-')).map(w => path.resolve(dir, w)).filter(f => f.startsWith(dir + path.sep) && fs.existsSync(f));
  if (scriptHitsSystem(cmd, list) || files.some(startFileHitsSystem)) throw Object.assign(new Error(REFUSED), { status: 403 });
  await endCopies(name); for (const p of list.filter(x => x.name === name)) await pm2Delete(p.pm_id);
  try { await pm2Start({ name, script: SHELL, args: ['-c', cmd], interpreter: 'none', cwd: dir, autorestart: true, restart_delay: 10000, kill_timeout: 8000 }); }
  catch (e: any) { return { code: 1, out: `خطأ: ${e.message}` }; }
  await saveList(); return { code: 0, out: '' };
}
// what it wrote last, from the file that was written to last (inside its box everything lands in the first one, outside errors have their own)
export function lastLines(name: string, n = 14): string[] {
  const at = (kind: string) => path.join(PM2_HOME(), 'logs', `${name}-${kind}.log`), age = (f: string) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
  return tailFile([at('error'), at('out')].sort((x, y) => age(y) - age(x))[0], undefined, 6000).text.split('\n').filter(l => l.trim()).slice(-n);
}
// does it stay up for the first moments? null = yes, otherwise the line that says why not
export async function whyDown(name: string, ms = 4000): Promise<string | null> {
  for (const end = Date.now() + ms; Date.now() < end;) {
    await new Promise(r => setTimeout(r, 500)); const p = (await pm2List()).find(x => x.name === name);
    if (p && ['online', 'launching'].includes(p.pm2_env?.status) && !p.pm2_env.restart_time) continue;
    const l = lastLines(name, 30); return (l.filter(x => /error|cannot|not found|no such/i.test(x)).slice(-1)[0] ?? l.slice(-1)[0] ?? '').trim().slice(0, 220);
  }
  return null;
}
// starts it anew with its command (a new one is written down first), in its box or without
export async function startProject(name: string, o: { cmd?: string; maxMemory?: string | null } = {}): Promise<Ran> {
  const cmd = String(o.cmd || readStart(name) || guessStart(path.join(APPS, name))).trim(); if (!cmd) throw Object.assign(new Error('ما أعرف كيف يشتغل هذا المشروع. اكتب أمر التشغيل في إعداداته أول'), { status: 400 });
  writeStart(name, cmd); return isIsolated(name) ? startIsolated(name, o.maxMemory) : startPlain(name, cmd);
}
