// @group ProcTree : who is running, and to which project it belongs. Used to end a project completely and to find leftovers.
// A sandboxed project does not run under PM2 but in Termux, behind an ssh connection. What ties its processes together there:
//  - the proot at its top carries the project's name as a fake host name (see sandboxName)
//  - every program inside is traced by that proot (TracerPid), also the ones whose own parent has already ended
import fs from 'fs';
import { parseStat, sandboxName } from './procStats';

export interface Proc { pid: number; ppid: number; tracer: number; start: number; comm: string; cmd: string; box: string | null }
export type Procs = Map<number, Proc>;
export interface Sandbox { name: string; mode: 'run' | 'deps' | 'term' | 'unknown'; root: Proc; runner: Proc | null }

export const PROC = process.env.EZ_PROC_DIR || '/proc'; // tests look at an invented one
const read = (f: string) => fs.promises.readFile(f, 'utf8').catch(() => '');
async function one(pid: number): Promise<Proc | null> {
  const s = parseStat(await read(`${PROC}/${pid}/stat`)); if (!s) return null;
  const [cmd, status] = await Promise.all([read(`${PROC}/${pid}/cmdline`), read(`${PROC}/${pid}/status`)]);
  const line = cmd.replace(/\0+$/, '').replace(/\0/g, ' ').trim();
  // only proot itself: a shell or an editor may well have the same words somewhere in its command line
  return { pid, ppid: s.ppid, tracer: +((status.match(/^TracerPid:\s*(\d+)/m) || [])[1] || 0), start: +s.start, comm: s.comm, cmd: line, box: /^(\S*\/)?proot /.test(line) ? sandboxName(cmd) : null };
}
export async function allProcs(): Promise<Procs> {
  const out: Procs = new Map(); let pids: string[] = [];
  try { pids = (await fs.promises.readdir(PROC)).filter(d => /^\d+$/.test(d)); } catch { return out; }
  for (const p of await Promise.all(pids.map(d => one(+d)))) if (p) out.set(p.pid, p);
  return out;
}
// /proc/uptime is a fake file under proot. Our own start time is known both ways, so it gives the clock the kernel counts with.
let boot = 0;
export function ageMs(p: Proc): number {
  if (!boot) { try { boot = Date.now() - process.uptime() * 1000 - +(parseStat(fs.readFileSync('/proc/self/stat', 'utf8'))?.start || 0) * 10; } catch { return 0; } }
  return Date.now() - (boot + p.start * 10);
}
export function treeOf(procs: Procs, roots: number[]): Proc[] {
  const kids = new Map<number, number[]>(); for (const p of procs.values()) { const k = kids.get(p.ppid); if (k) k.push(p.pid); else kids.set(p.ppid, [p.pid]); }
  const seen = new Set<number>(), todo = [...roots], out: Proc[] = [];
  while (todo.length) { const pid = todo.pop() as number; if (seen.has(pid)) continue; seen.add(pid); const p = procs.get(pid); if (!p) continue; out.push(p); todo.push(...(kids.get(pid) || [])); }
  return out;
}
// a sandbox and everything in it
export function insideOf(procs: Procs, root: Proc): Proc[] {
  const seen = new Map(treeOf(procs, [root.pid]).map(p => [p.pid, p]));
  for (const p of procs.values()) if (p.tracer === root.pid) for (const x of treeOf(procs, [p.pid])) seen.set(x.pid, x);
  return [...seen.values()];
}
const RUNNER = /\/(ezrun|ezterm)\.sh(\s|$)/;
// every sandbox that is up, with the script that looks after it (none = nobody will ever end it: an orphan)
export async function sandboxes(procs: Procs, name?: string): Promise<Sandbox[]> {
  const out: Sandbox[] = [];
  for (const root of procs.values()) {
    if (!root.box || (name && root.box !== name) || (procs.get(root.ppid)?.box === root.box)) continue;
    let runner: Proc | null = null;
    // the terminal's script turns into the sandbox itself (exec), so for it the ssh session above is what keeps it alive
    for (let p = procs.get(root.ppid), n = 0; p && n < 6; p = procs.get(p.ppid), n++) if (RUNNER.test(p.cmd) || /sshd-session|^sshd/.test(p.cmd)) { runner = p; break; }
    let mode: Sandbox['mode'] = 'unknown';
    for (const pid of [runner?.pid, root.pid]) {
      if (!pid || mode !== 'unknown') continue;
      const m = (await read(`${PROC}/${pid}/environ`)).match(/(?:^|\0)SSH_ORIGINAL_COMMAND=(\S+)(?: ([^\0]*))?/);
      if (m && m[1] === root.box) mode = m[2] === 'run' || m[2] === 'deps' ? m[2] : m[2] ? 'term' : 'run';
    }
    out.push({ name: root.box, mode, root, runner });
  }
  return out;
}
// the program itself, as opposed to the things around it (proot, shells, npm)
export const isPayload = (p: Proc) => !p.box && !/^(proot|bash|sh|dash|sleep|grep|setsid|env|timeout|ssh|sshd|sshd-session)$/.test(p.comm) && !/^(npm|npx|yarn|pnpm)( |$)/.test(p.cmd) && !/\bproot\b/.test(p.cmd.split(' ')[0]);

export const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
// still the same program? A process number is used again after a while, so it never counts alone
export async function alive(p: Proc): Promise<boolean> {
  const text = await read(`${PROC}/${p.pid}/stat`), s = parseStat(text); if (!s || +s.start !== p.start) return false;
  return text.slice(text.lastIndexOf(')') + 2, text.lastIndexOf(')') + 3) !== 'Z';
}
export async function stillAlive(list: Proc[]): Promise<Proc[]> { const a = await Promise.all(list.map(alive)); return list.filter((_, i) => a[i]); }
export async function untilGone(list: Proc[], ms: number, step = 120): Promise<Proc[]> {
  const end = Date.now() + ms; let left = await stillAlive(list);
  while (left.length && Date.now() < end) { await wait(step); left = await stillAlive(left); }
  return left;
}
const signal = (p: Proc, s: NodeJS.Signals) => { if (PROC === '/proc' && p.pid > 1 && p.pid !== process.pid) try { process.kill(p.pid, s); } catch { /* just ended */ } };
// ask first, then insist; returns what is still there
export async function endProcs(list: Proc[], graceMs = 3000): Promise<Proc[]> {
  let left = await stillAlive(list); if (!left.length) return [];
  for (const p of left) signal(p, 'SIGTERM');
  left = await untilGone(left, graceMs);
  for (const p of left) signal(p, 'SIGKILL');
  return left.length ? untilGone(left, 3000) : [];
}
