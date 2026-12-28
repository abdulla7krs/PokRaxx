// @group Deps : check & install a project's libraries (Node / Python) with a live, persisted log
import fs from 'fs';
import path from 'path';
import { spawn, execFileSync } from 'child_process';
import { cleanEnv } from './clean-env';

export interface DepsJob { id: string; name: string; status: 'running' | 'done' | 'failed'; log: string[]; started: number; ended?: number; }
export const push = (j: { log: string[] }, line: string) => { j.log.push(line.replace(/\x1b\[[0-9;]*m/g, '')); if (j.log.length > 3000) j.log.splice(0, j.log.length - 3000); };

export function runCmd(j: { log: string[] }, cmd: string, args: string[], cwd: string, label?: string, timeoutMs = 15 * 60 * 1000): Promise<number> {
  push(j, `$ ${label || cmd + ' ' + args.join(' ')}`);
  return new Promise(resolve => {
    let done = false;
    const p = spawn(cmd, args, { cwd, env: cleanEnv({ CI: '1', npm_config_update_notifier: 'false' }) });
    const t = setTimeout(() => { if (!done) { push(j, `وقّفته: الأمر أخذ أكثر من ${Math.round(timeoutMs / 60000)} دقيقة`); p.kill('SIGKILL'); } }, timeoutMs);
    const onData = (d: Buffer) => d.toString().split(/\r?\n/).filter(Boolean).forEach(l => push(j, l));
    p.stdout.on('data', onData); p.stderr.on('data', onData);
    p.on('error', e => { push(j, `خطأ: ${(e as any).code === 'ENOENT' ? `الأمر "${cmd}" غير موجود على السيرفر` : e.message}`); });
    p.on('close', code => { done = true; clearTimeout(t); resolve(code ?? 1); });
  });
}

export function toolVersion(cmd: string, args = ['--version']): string | null {
  try { return execFileSync(cmd, args, { timeout: 20000, encoding: 'utf8' }).trim().split('\n')[0]; } catch { return null; }
}

export function projectType(dir: string): 'node' | 'python' | 'static' | 'unknown' {
  const has = (f: string) => fs.existsSync(path.join(dir, f));
  if (has('package.json')) return 'node';
  if (has('requirements.txt') || ['main.py', 'app.py', 'bot.py', 'run.py'].some(has)) return 'python';
  if (has('index.html')) return 'static';
  return 'unknown';
}

// which declared libraries are actually installed
export function depsStatus(dir: string) {
  const type = projectType(dir);
  if (type === 'node') {
    let pkg: any = {}; try { pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch { return { type, error: 'package.json غير صالح', declared: [], installed: [], missing: [] }; }
    const declared = Object.keys(pkg.dependencies || {});
    const installed: string[] = [], missing: string[] = [];
    for (const d of declared) (fs.existsSync(path.join(dir, 'node_modules', d, 'package.json')) ? installed : missing).push(d);
    return { type, declared, installed, missing, hasLock: fs.existsSync(path.join(dir, 'package-lock.json')), nodeModules: fs.existsSync(path.join(dir, 'node_modules')) };
  }
  if (type === 'python') {
    const req = path.join(dir, 'requirements.txt');
    const declared = fs.existsSync(req) ? fs.readFileSync(req, 'utf8').split('\n').map(l => l.replace(/#.*/, '').trim()).filter(l => l && !l.startsWith('-')).map(l => l.split(/[<>=!~\[; ]/)[0]) : [];
    const venv = fs.existsSync(path.join(dir, 'venv/bin/python'));
    const installed: string[] = [], missing: string[] = [];
    if (venv && declared.length) {
      // read the installed list from disk: running the project's own venv/bin/pip here would execute its code outside the sandbox
      const have = new Set<string>();
      try {
        for (const v of fs.readdirSync(path.join(dir, 'venv/lib'))) for (const f of fs.readdirSync(path.join(dir, 'venv/lib', v, 'site-packages'))) {
          const m = f.match(/^(.+?)-[^-]+\.(dist-info|egg-info)$/); if (m) have.add(m[1].toLowerCase().replace(/[_.]+/g, '-'));
        }
      } catch { /* no site-packages yet */ }
      for (const d of declared) (have.has(d.toLowerCase().replace(/[_.]+/g, '-')) ? installed : missing).push(d);
    } else missing.push(...declared);
    return { type, declared, installed, missing, venv };
  }
  return { type, declared: [], installed: [], missing: [] };
}

// install libraries in dir; returns true on success. Logs every step in plain Arabic.
export async function installDeps(j: { log: string[] }, dir: string): Promise<boolean> {
  const type = projectType(dir);
  if (type === 'node') {
    const node = toolVersion('node', ['-v']), npm = toolVersion('npm', ['-v']);
    if (!node || !npm) { push(j, `Node أو npm مو موجود في السيرفر (node: ${node || 'لا'}, npm: ${npm || 'لا'})`); return false; }
    push(j, `موجود: Node ${node} و npm ${npm}`);
    const st0 = depsStatus(dir) as any;
    if (!st0.declared.length) { push(j, 'المشروع ما يحتاج مكتبات (dependencies فاضية)'); return true; }
    push(j, `المكتبات المطلوبة (${st0.declared.length}): ${st0.declared.join('، ')}`);
    let code = 1;
    if (st0.hasLock) {
      code = await runCmd(j, 'npm', ['ci', '--omit=dev', '--no-audit', '--no-fund'], dir);
      if (code) push(j, 'npm ci ما ضبط (غالباً package-lock.json مو متطابق). أجرّب npm install…');
    }
    if (code) code = await runCmd(j, 'npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], dir);
    const st = depsStatus(dir) as any;
    if (st.missing.length) { push(j, `ناقص ${st.missing.length} من ${st.declared.length}: ${st.missing.join('، ')}`); return false; }
    push(j, `كل المكتبات مثبتة (${st.installed.length}/${st.declared.length})`);
    return code === 0 || !st.missing.length;
  }
  if (type === 'python') {
    const py = toolVersion('python3');
    if (!py) { push(j, 'python3 مو موجود في السيرفر'); return false; }
    push(j, `موجود: ${py}`);
    if (!fs.existsSync(path.join(dir, 'venv/bin/python')) && await runCmd(j, 'python3', ['-m', 'venv', 'venv'], dir)) { push(j, 'ما قدرت أجهّز بيئة Python (venv)'); return false; }
    if (fs.existsSync(path.join(dir, 'requirements.txt')) && await runCmd(j, path.join(dir, 'venv/bin/pip'), ['install', '-r', 'requirements.txt', '--disable-pip-version-check'], dir, 'pip install -r requirements.txt')) { push(j, 'ما تثبتت مكتبات Python'); return false; }
    const st = depsStatus(dir) as any;
    if (st.missing.length) { push(j, `ناقص: ${st.missing.join('، ')}`); return false; }
    push(j, `كل المكتبات مثبتة (${st.installed.length}/${st.declared.length})`);
    return true;
  }
  push(j, 'ما يحتاج تثبيت مكتبات');
  return true;
}
