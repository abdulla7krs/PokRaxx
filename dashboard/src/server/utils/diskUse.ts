// @group DiskUse : how much space files take. `du` is a small fast program; walking the ~40,000 files of one project with Node is
// several times slower inside proot, and it kept the whole dashboard busy.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile, spawn } from 'child_process';
import { getConfigDir } from './config-dir';

async function walk(p: string, depth = 0): Promise<number> {
  let st: fs.Stats; try { st = await fs.promises.lstat(p); } catch { return 0; }
  if (!st.isDirectory()) return st.isSymbolicLink() ? 0 : st.size; if (depth > 24) return 0;
  let s = 0; for (const n of await fs.promises.readdir(p).catch(() => [] as string[])) s += await walk(path.join(p, n), depth + 1);
  return s;
}
const there = (p: string) => { try { fs.lstatSync(p); return true; } catch { return false; } };
export function diskUse(paths: string[]): Promise<number> {
  const list = paths.filter(there); if (!list.length) return Promise.resolve(0);
  return new Promise(resolve => execFile('du', ['-sk', '--', ...list], { timeout: 5 * 60e3, maxBuffer: 1048576 }, (_e, out) => {
    const kb = String(out).split('\n').map(l => parseInt(l, 10)).filter(Number.isFinite);
    if (kb.length) resolve(kb.reduce((a, b) => a + b, 0) * 1024); else void Promise.all(list.map(p => walk(p))).then(a => resolve(a.reduce((x, y) => x + y, 0)));
  }));
}
// measured in the background and remembered for a while: pages refresh every few seconds
const cache = new Map<string, { v: number; t: number; busy?: boolean }>();
export function cachedSize(p: string, maxAge = 10 * 60e3): number | null {
  const c = cache.get(p);
  if ((!c || Date.now() - c.t > maxAge) && !c?.busy) {
    cache.set(p, { v: c?.v ?? -1, t: c?.t ?? 0, busy: true });
    diskUse([p]).then(v => cache.set(p, { v, t: Date.now() })).catch(() => cache.delete(p));
  }
  return c && c.v >= 0 ? c.v : null;
}
export const forgetSize = (p: string) => { for (const k of [...cache.keys()]) if (k === p || k.startsWith(p + path.sep)) cache.delete(k); };
// a mistake in a path must never cost more than one project: folders that hold everybody's things (or the server) are refused
export function isProtected(p: string): boolean {
  const apps = process.env.EZPM2GUI_APPS_DIR || '/root/apps', keep = [apps, path.join(apps, '.backups'), path.join(path.dirname(apps), '.project-homes'), os.homedir(), os.tmpdir(), getConfigDir(), process.env.PM2_HOME || path.join(os.homedir(), '.pm2'), path.resolve(__dirname, '../../..')];
  const q = path.resolve(p); return keep.some(k => { const r = path.resolve(k); return r === q || r.startsWith(q === '/' ? '/' : q + path.sep); });
}
// deletes in its own process, so a folder with thousands of files does not freeze the dashboard; true = nothing is left
export function removeTree(paths: string[]): Promise<boolean> {
  if (paths.some(p => !path.isAbsolute(p) || isProtected(p))) return Promise.reject(new Error('مسار محمي، ما ينحذف'));
  const list = paths.filter(there);
  const done = () => list.every(p => !there(p));
  if (!list.length) return Promise.resolve(true);
  return new Promise(resolve => {
    const p = spawn('rm', ['-rf', '--', ...list], { stdio: 'ignore' });
    const own = async () => { for (const x of list) await fs.promises.rm(x, { recursive: true, force: true }).catch(() => { /* reported by the caller */ }); resolve(done()); };
    p.on('error', () => { void own(); });
    p.on('close', () => { if (done()) resolve(true); else void own(); });
  });
}
