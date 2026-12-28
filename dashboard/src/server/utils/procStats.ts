// @group ProcStats : real CPU% and RAM per PM2 app, measured on its whole process tree.
// PM2 only measures the one process it started. That is wrong here for two reasons:
//  - a sandboxed project's real processes live in Termux behind an ssh connection; PM2 sees only the ssh client (~8 MB)
//  - proot fakes /proc/stat and /proc/uptime, so PM2's CPU% is always 0
// /proc/<pid>/stat is real, so CPU% is computed from its tick counters against the wall clock.
import fs from 'fs';

const TICKS = 100; // CLK_TCK (100 on every Linux/Android we run on)
const MIN_GAP = 4000;
interface Proc { pid: number; ppid: number; ticks: number; rss: number; start: string; cpu: number; box: string | null }
interface Scan { t: number; procs: Map<number, Proc>; kids: Map<number, number[]> }

let last: Scan | null = null;
let running: Promise<Scan | null> | null = null;
let pageSize = 0;
const boxCache = new Map<string, string | null>(); // pid:start:program -> sandbox name

// "pid (comm) state ppid ... utime stime ... starttime vsize rss" — comm may contain spaces and brackets
export function parseStat(text: string): { comm: string; ppid: number; ticks: number; start: string; rssPages: number } | null {
  const end = text.lastIndexOf(')'); if (end < 0) return null;
  const f = text.slice(end + 2).trim().split(' '); if (f.length < 22) return null;
  return { comm: text.slice(text.indexOf('(') + 1, end), ppid: +f[1], ticks: +f[11] + +f[12], start: f[19], rssPages: Math.max(0, +f[21]) };
}
// the proot that is the root of a project's sandbox carries the project's name as its fake hostname
export function sandboxName(cmdline: string): string | null {
  const m = cmdline.match(/--kernel-release=\\Linux\\([a-z0-9][a-z0-9_-]{1,40})\\/);
  return m && m[1] !== 'localhost' ? m[1] : null;
}
async function detectPageSize(): Promise<number> {
  try {
    const st = parseStat(await fs.promises.readFile('/proc/self/stat', 'utf8'));
    const kb = +(((await fs.promises.readFile('/proc/self/status', 'utf8')).match(/VmRSS:\s+(\d+)/) || [])[1] || 0);
    const guess = kb * 1024 / (st?.rssPages || 1);
    return [4096, 16384, 65536].sort((a, b) => Math.abs(a - guess) - Math.abs(b - guess))[0];
  } catch { return 4096; }
}
async function doScan(): Promise<Scan | null> {
  let pids: string[];
  try { pids = (await fs.promises.readdir('/proc')).filter(d => /^\d+$/.test(d)); } catch { return null; }
  if (!pageSize) pageSize = await detectPageSize();
  const t = Date.now(), prev = last, procs = new Map<number, Proc>(), kids = new Map<number, number[]>(), seen = new Set<string>();
  await Promise.all(pids.map(async d => {
    let s: ReturnType<typeof parseStat> = null;
    try { s = parseStat(await fs.promises.readFile(`/proc/${d}/stat`, 'utf8')); } catch { return; } // it just ended
    if (!s || !Number.isFinite(s.ticks)) return;
    // The program name belongs in the key: a sandbox starts as bash and becomes proot under the same pid (exec). Looked at in
    // that first second, it used to be remembered as "no sandbox" and the project showed 8 MB until its next restart.
    const key = `${d}:${s.start}:${s.comm}`; seen.add(key);
    if (!boxCache.has(key)) { let c = ''; try { c = await fs.promises.readFile(`/proc/${d}/cmdline`, 'utf8'); } catch { /* ignore */ } boxCache.set(key, sandboxName(c)); }
    procs.set(+d, { pid: +d, ppid: s.ppid, ticks: s.ticks, rss: s.rssPages * pageSize, start: s.start, cpu: 0, box: boxCache.get(key) ?? null });
  }));
  for (const k of boxCache.keys()) if (!seen.has(k)) boxCache.delete(k);
  if (!procs.size) return null;
  for (const p of procs.values()) {
    const k = kids.get(p.ppid); if (k) k.push(p.pid); else kids.set(p.ppid, [p.pid]);
    const o = prev?.procs.get(p.pid);
    // a process born since the last look counts from zero; without an earlier look there is nothing to compare with
    if (prev && t > prev.t) p.cpu = Math.max(0, p.ticks - (o && o.start === p.start ? o.ticks : 0)) / TICKS / ((t - prev.t) / 1000) * 100;
  }
  return { t, procs, kids };
}
async function scan(): Promise<Scan | null> {
  if (last && Date.now() - last.t < MIN_GAP) return last;
  if (!running) running = doScan().then(s => { if (s) last = s; return s; }).catch(() => null).finally(() => { running = null; });
  return running;
}
function tree(s: Scan, roots: number[]): { cpu: number; memory: number } {
  const seen = new Set<number>(), todo = [...roots]; let cpu = 0, memory = 0;
  while (todo.length) {
    const pid = todo.pop() as number; if (seen.has(pid)) continue; seen.add(pid);
    const p = s.procs.get(pid); if (!p) continue;
    cpu += p.cpu; memory += p.rss; todo.push(...(s.kids.get(pid) || []));
  }
  return { cpu: Math.round(cpu * 10) / 10, memory };
}
// replaces PM2's numbers in a pm2.list() result; leaves them alone where /proc is not readable
export async function withRealStats<T extends any[]>(list: T): Promise<T> {
  if (process.platform !== 'linux' || !Array.isArray(list)) return list;
  const s = await scan(); if (!s) return list;
  const boxes = new Map<string, number[]>();
  for (const p of s.procs.values()) if (p.box) { const b = boxes.get(p.box); if (b) b.push(p.pid); else boxes.set(p.box, [p.pid]); }
  for (const p of list) {
    if (p?.pm2_env?.status !== 'online' || !p.pid || !s.procs.has(p.pid)) continue;
    const isBox = Array.isArray(p.pm2_env.args) && p.pm2_env.args[0] === p.name && /ezrun-client\.sh$/.test(String(p.pm2_env.pm_exec_path || ''));
    p.monit = { ...(p.monit || {}), ...tree(s, [p.pid, ...(isBox ? boxes.get(p.name) || [] : [])]) };
  }
  return list;
}
// CPU of everything this server runs (100 = one core fully busy)
export function totalCpu(): number | null {
  if (!last) return null; let c = 0; for (const p of last.procs.values()) c += p.cpu; return Math.round(c * 10) / 10;
}
