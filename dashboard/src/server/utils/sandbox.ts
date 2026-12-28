// @group Sandbox : run a project inside an isolated proot (Termux ~/bin/ezrun.sh via a forced-command SSH key).
// Inside, the project sees only its own folder, a private /root and /tmp, and a fake /proc.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { spawn, execFile } from 'child_process';
import { configPath } from './config-dir';
import { readOwn, writeOwn } from './nofollow';
import { cleanEnv } from './clean-env';
import { endCopies } from './oneCopy';
import { registerTrace } from './projectEvents';

const APPS = process.env.EZPM2GUI_APPS_DIR || '/root/apps';
const FILE = configPath('isolated.json');
const KEY = process.env.EZRUN_KEY || '/root/.ezpm2gui/ezrun_key';
const CLIENT = process.env.EZRUN_CLIENT || '/root/.ezpm2gui/ezrun-client.sh';
const USER = process.env.EZTERM_USER || 'u0_a355';
const read = (): Record<string, boolean> => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return {}; } };
const write = (v: Record<string, boolean>) => { fs.writeFileSync(FILE + '.tmp', JSON.stringify(v), { mode: 0o600 }); fs.renameSync(FILE + '.tmp', FILE); };
export const sandboxAvailable = () => fs.existsSync(KEY) && fs.existsSync(CLIENT);
export const isIsolated = (name: string) => !!read()[name];
export function setIsolatedFlag(name: string, on: boolean) { const v = read(); if (on) v[name] = true; else delete v[name]; write(v); }
registerTrace({ key: 'isolated', label: 'علامة التشغيل المعزول', hidden: true, count: name => (isIsolated(name) ? 1 : 0), remove: name => setIsolatedFlag(name, false), names: () => Object.keys(read()) });
export const startFile = (name: string) => path.join(APPS, name, '.ezpanel-start');
export function readStart(name: string): string { try { return readOwn(startFile(name)).trim(); } catch { return ''; } }
export function writeStart(name: string, cmd: string) {
  const c = String(cmd || '').replace(/\r/g, '').trim();
  if (!c || c.length > 500 || c.includes('\n')) throw Object.assign(new Error('أمر التشغيل لازم يكون سطر واحد (أقل من 500 حرف)'), { status: 400 });
  writeOwn(startFile(name), c + '\n');
}
export const sitePort = (name: string) => 4000 + (parseInt(crypto.createHash('md5').update(name).digest('hex').slice(0, 4), 16) % 900);
// a project that only has a PM2 ecosystem file: read its first app as text (its code never runs outside the sandbox)
function fromEcosystem(dir: string): string {
  const eco = ['ecosystem.config.cjs', 'ecosystem.config.js', 'ecosystem.json'].map(f => path.join(dir, f)).find(f => fs.existsSync(f)); if (!eco) return '';
  let t = ''; try { t = readOwn(eco); } catch { return ''; }
  const get = (k: string) => (t.match(new RegExp('["\']?\\b' + k + '["\']?\\s*:\\s*(?:"([^"\\n]*)"|\'([^\'\\n]*)\')')) || []).slice(1).find(x => x !== undefined) || '';
  const script = get('script'); if (!script) return '';
  const interp = get('interpreter'), runner = interp && interp !== 'none' ? interp : /\.(m?js|cjs)$/.test(script) ? 'node' : /\.py$/.test(script) ? 'python3' : /\.sh$/.test(script) ? 'bash' : '';
  return [runner, script, get('args')].filter(Boolean).join(' ');
}
// default start command guessed from the project's files (evaluated only inside the sandbox)
export function guessStart(dir: string): string {
  const has = (f: string) => fs.existsSync(path.join(dir, f));
  if (has('package.json')) {
    let pkg: any = {}; try { pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch { /* ignore */ }
    if (pkg.scripts?.start) return 'npm start';
    const e = (pkg.main && has(pkg.main)) ? pkg.main : ['index.js', 'server.js', 'app.js', 'main.js', 'bot.js', 'src/index.js'].find(has);
    return e ? `node ${e}` : 'npm start';
  }
  const py = ['main.py', 'app.py', 'bot.py', 'run.py', 'server.py'].find(has);
  if (py) return has('venv/bin/python') || has('requirements.txt') ? `venv/bin/python ${py}` : `python3 ${py}`;
  if (has('start.sh')) return 'bash start.sh';
  // own port per project (all projects share the phone's network), local only: nothing is opened on the Wi-Fi
  if (has('index.html')) return `python3 -m http.server ${sitePort(path.basename(dir))} --bind 127.0.0.1`;
  return fromEcosystem(dir);
}
const pm2 = (args: string[]): Promise<{ code: number; out: string }> => new Promise(r => execFile('pm2', args, { env: cleanEnv(), timeout: 60000, maxBuffer: 10 * 1024 * 1024 }, (e: any, so, se) => r({ code: e ? (e.code || 1) : 0, out: String(so) + String(se) })));
// (re)register the PM2 app so it runs through the sandbox
export async function startIsolated(name: string, maxMemory?: string | null) {
  const args = ['start', CLIENT, '--name', name, '--interpreter', 'bash', '--restart-delay', '10000', '--kill-timeout', '8000'];
  // the limit chosen in the project's settings survives updates (enforced by services/memoryLimit)
  if (maxMemory == null) { try { maxMemory = JSON.parse(readOwn(path.join(APPS, name, '.ezpanel.json'))).maxMemory; } catch { /* none set */ } }
  if (maxMemory && /^\d+[MG]$/i.test(maxMemory)) args.push('--max-memory-restart', maxMemory);
  args.push('--', name, 'run');
  await endCopies(name); await pm2(['delete', name]);
  const r = await pm2(args); await pm2(['save']); return r;
}
// install libraries inside the sandbox (postinstall scripts can't see the rest of the server)
export function sandboxDeps(log: (l: string) => void, name: string, timeoutMs = 15 * 60 * 1000, onProc?: (kill: () => void) => void): Promise<number> {
  log('$ (معزول) تثبيت المكتبات داخل الصندوق');
  return new Promise(resolve => {
    const p = spawn('ssh', ['-n', '-i', KEY, '-p', '8022', '-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=/dev/null', '-o', 'LogLevel=ERROR', '-o', 'BatchMode=yes', `${USER}@127.0.0.1`, `${name} deps`]);
    onProc?.(() => p.kill('SIGKILL')); // ezrun.sh notices the closed connection and kills everything in the sandbox
    const t = setTimeout(() => { log('وقّفته: التثبيت أخذ وقت طويل'); p.kill('SIGKILL'); }, timeoutMs);
    const on = (d: Buffer) => d.toString().split(/\r?\n/).filter(Boolean).forEach(l => log(l.replace(/\x1b\[[0-9;]*m/g, '')));
    p.stdout.on('data', on); p.stderr.on('data', on);
    p.on('error', e => log('خطأ: ' + e.message));
    p.on('close', c => { clearTimeout(t); resolve(c ?? 1); });
  });
}
