// @group RepairClean : make room and remove what nobody uses any more. Never touches a project's own files, its .env, data or login
// folders, nor any kept previous version. What is freed is measured on the disk itself.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getConfigDir } from '../../utils/config-dir';
import { diskUse, removeTree } from '../../utils/diskUse';
import { projectTraces } from '../../utils/projectEvents';
import { PM2_HOME, pm2List } from '../../utils/pm2Control';
import { PROC, Proc, Procs, ageMs, allProcs, endProcs, insideOf, sandboxes, treeOf } from '../../utils/procTree';
import { isSystemName } from '../../utils/systemPrograms';

const APPS = process.env.EZPM2GUI_APPS_DIR || '/root/apps', HOMES = path.join(path.dirname(APPS), '.project-homes');
const NAME_RE = /^[a-z0-9][a-z0-9_-]{1,40}$/, DAY = 86400e3;
const ls = (d: string) => { try { return fs.readdirSync(d); } catch { return [] as string[]; } };
const stat = (f: string) => { try { return fs.lstatSync(f); } catch { return null; } };
export interface Cleaned { label: string; bytes: number }
export const freeBytes = (): number => { try { const s: any = (fs as any).statfsSync(APPS); return s.bavail * s.bsize; } catch { return 0; } };
const drop = (paths: string[]) => removeTree(paths).catch(() => false);

// ---------- files ----------
// download caches of the library installers: everything in them can be downloaded again
export async function cleanCaches(): Promise<number> {
  const homes = [os.homedir(), ...ls(HOMES).filter(n => NAME_RE.test(n)).map(n => path.join(HOMES, n))], paths: string[] = [];
  for (const h of homes) for (const c of ['.npm/_cacache', '.npm/_logs', '.npm/_npx', '.cache/pip', '.cache/yarn']) if (stat(path.join(h, c))) paths.push(path.join(h, c));
  const size = await diskUse(paths); await drop(paths); return size;
}
// newest change of anything directly in or below a folder (a few levels are enough to see that it is still in use)
function touched(f: string, depth = 0): number {
  const st = stat(f); if (!st) return 0; let t = Math.max(st.mtimeMs, st.ctimeMs); if (!st.isDirectory() || depth > 2) return t;
  for (const n of ls(f).slice(0, 200)) t = Math.max(t, touched(path.join(f, n), depth + 1)); return t;
}
const KEEP_TMP = /^(\.X11-unix|\.ICE-unix|tmux-|ssh-|pulse-|proot-|systemd-|snap|com\.termux|node-compile-cache$)/;
export async function cleanTemp(days: number): Promise<number> {
  const old = Date.now() - days * DAY, paths: string[] = [], own = os.tmpdir();
  // half-made uploads and downloads of the dashboard itself: no upload is running now, so they are leftovers at any age
  for (const f of ls(own)) if (/^(upload-[0-9a-f]{12,24}\.(zip|part)|export-[a-z0-9_-]+-\d+\.zip)$/.test(f) && touched(path.join(own, f)) < Date.now() - 600e3) paths.push(path.join(own, f));
  for (const f of ls(APPS)) if (/^\.stage-/.test(f)) paths.push(path.join(APPS, f));
  const scan = (dir: string, limit: number) => { for (const f of ls(dir)) { const p = path.join(dir, f), st = stat(p); if (!st || KEEP_TMP.test(f) || f.startsWith('.ezdeps') || !(st.isFile() || st.isDirectory() || st.isSymbolicLink()) || paths.includes(p)) continue; if (touched(p) < limit) paths.push(p); } };
  scan(own, old);
  for (const n of ls(HOMES)) if (NAME_RE.test(n)) scan(path.join(HOMES, n, '.tmp'), Date.now() - Math.max(days, 7) * DAY); // a project's private /tmp
  // damaged settings files that were put aside to look at (see files.ts)
  for (const d of [getConfigDir(), path.join(getConfigDir(), 'guests')]) for (const f of ls(d)) if (/\.broken$/.test(f) && (stat(path.join(d, f))?.mtimeMs || Infinity) < Date.now() - 30 * DAY) paths.push(path.join(d, f));
  const size = await diskUse(paths); await drop(paths);
  // folders that ended sandboxes leave behind (tiny, but one per start)
  const prefix = process.env.PD_PREFIX || '/data/data/com.termux/files/usr', stale: string[] = [], procs = await allProcs();
  for (const f of ls(path.join(prefix, 'tmp'))) { const m = f.match(/^proot-(\d+)-\w+$/); if (m && !procs.has(+m[1])) stale.push(path.join(prefix, 'tmp', f)); }
  await drop(stale);
  return size;
}
// keep the end of a log that got too big (in place: its program keeps writing to the same file)
function shorten(file: string, max: number, keep = 1048576): number {
  const st = stat(file); if (!st?.isFile() || st.size <= max) return 0;
  try { const fd = fs.openSync(file, 'r+'); try { const b = Buffer.alloc(keep); const n = fs.readSync(fd, b, 0, keep, st.size - keep); fs.ftruncateSync(fd, 0); const from = b.indexOf(10) + 1; fs.writeSync(fd, b, from, n - from, 0); } finally { fs.closeSync(fd); } return st.size - keep; } catch { return 0; }
}
export async function cleanLogs(maxMb = 20): Promise<number> {
  const home = PM2_HOME(), dir = path.join(home, 'logs'), list = await pm2List(); let freed = 0;
  const current = new Set(list.flatMap(p => [p.pm2_env?.pm_out_log_path, p.pm2_env?.pm_err_log_path]).filter(Boolean) as string[]);
  const gone: string[] = [], del = (f: string) => { const st = stat(f); if (st) { freed += st.size; gone.push(f); } };
  for (const f of ls(dir)) {
    const p = path.join(dir, f), st = stat(p); if (!st?.isFile()) continue;
    if (current.has(p)) { freed += shorten(p, maxMb * 1048576); continue; }
    const live = p.replace(/__[\w-]+\.log(\.gz)?$/, '.log'); // "bot-out__2026-12-20_00-00-00.log" is a part of "bot-out.log"
    if (current.has(live) ? Date.now() - st.mtimeMs > 30 * DAY : /\.log(\.gz)?$/.test(f) && Date.now() - st.mtimeMs > DAY) del(p); // the second: its program no longer exists
  }
  const daemon = ls(home).filter(f => /^pm2__[\w-]+\.log(\.gz)?$/.test(f)).sort().reverse(); for (const f of daemon.slice(1)) del(path.join(home, f));
  freed += shorten(path.join(home, 'pm2.log'), maxMb * 1048576);
  const pids = new Set(list.map(p => p.pm2_env?.pm_pid_path)); for (const f of ls(path.join(home, 'pids'))) if (/-\d+\.pid$/.test(f) && !pids.has(path.join(home, 'pids', f))) del(path.join(home, 'pids', f));
  for (const f of gone) await fs.promises.rm(f, { force: true }).catch(() => { /* next time */ });
  return freed;
}
// things about projects that are no longer there. A project counts as gone only when nothing of it is left to come back:
// no folder, no program, no kept version. Kept versions without a project are never deleted here, only mentioned.
export async function cleanGone(): Promise<{ bytes: number; names: string[]; versionsOnly: string[] }> {
  const list = await pm2List(), backups = ls(path.join(APPS, '.backups')), kept = new Set(backups.map(b => (b.match(/^\.pending-(.+)\.json$/) || [])[1] || b.split('@')[0]));
  const here = (n: string) => !!stat(path.join(APPS, n)) || list.some(p => p.name === n);
  const known = new Set([...ls(HOMES), ...projectTraces().flatMap(t => t.names?.() || [])]);
  const gone = [...known].filter(n => NAME_RE.test(n) && !isSystemName(n) && !here(n) && !kept.has(n)), paths = gone.map(n => path.join(HOMES, n));
  const bytes = await diskUse(paths); await drop(paths);
  for (const n of gone) for (const t of projectTraces()) { try { if (await t.count(n)) await t.remove(n); } catch { /* next time */ } }
  return { bytes, names: gone, versionsOnly: [...kept].filter(n => NAME_RE.test(n) && !here(n)) };
}

// ---------- programs nobody looks after ----------
const environ = (p: Proc) => { try { return fs.readFileSync(`${PROC}/${p.pid}/environ`, 'utf8'); } catch { return ''; } };
// the reading itself or its small script, not a longer command of somebody's that only mentions it
const BATTERY = /^(\S*\/)?((ba|da)?sh )?(\S*\/)?(termux-battery-status|termux-api BatteryStatus)( [\w.-]+)*$/;
export interface Strays { list: { what: string; procs: Proc[] }[] }
export async function findStrays(list: any[], procs: Procs, minAge = 60e3): Promise<Strays> {
  const out: Strays = { list: [] }, taken = new Set<number>(), add = (what: string, all: Proc[]) => { const p = all.filter(x => !taken.has(x.pid) && x.pid !== process.pid); if (!p.length) return; p.forEach(x => taken.add(x.pid)); out.list.push({ what, procs: p }); };
  let daemon = 0; try { daemon = +fs.readFileSync(path.join(PM2_HOME(), 'pm2.pid'), 'utf8'); } catch { /* unknown */ }
  if (!/PM2 v\d/.test(procs.get(daemon)?.cmd || '')) return out; // without PM2 nothing can be judged
  const looked = new Set(treeOf(procs, [daemon, process.pid]).map(p => p.pid)), online = new Set(list.filter(p => ['online', 'launching', 'stopping'].includes(p.pm2_env?.status)).map(p => p.name));
  const boxes = await sandboxes(procs), runs = new Map<string, typeof boxes>();
  for (const b of boxes) {
    if (!b.runner && ageMs(b.root) > minAge) add(`نسخة ضايعة من ${b.name}`, insideOf(procs, b.root));
    else if (b.mode === 'run') runs.set(b.name, [...(runs.get(b.name) || []), b]);
  }
  for (const [name, all] of runs) {
    // PM2's own copy is the one whose script began right after PM2's connection to it
    const client = online.has(name) ? procs.get(list.find(p => p.name === name)?.pid) : undefined, late = (b: (typeof all)[0]) => { const d = (b.runner as Proc).start - (client as Proc).start; return d < -5 ? Infinity : d; };
    const mine = client ? [...all].sort((a, b) => late(a) - late(b))[0] : undefined;
    for (const b of all) if (b !== mine && ageMs(b.root) > minAge && (!online.has(name) || (mine && ageMs(mine.root) > 10e3))) add(`نسخة ثانية من ${name}`, insideOf(procs, b.root));
  }
  const key = process.env.EZRUN_KEY || '/root/.ezpm2gui/ezrun_key', traced = new Set(boxes.map(b => b.root.pid));
  const base = new Map(list.filter(p => p.name === 'cloudflared' && p.pid > 0 && p.pm2_env?.status === 'online').map(p => [p.name, treeOf(procs, [p.pid]).map(x => x.cmd.split(' ')[0])]));
  for (const p of procs.values()) {
    if (looked.has(p.pid) || taken.has(p.pid) || ageMs(p) < minAge) continue;
    if (BATTERY.test(p.cmd) && ageMs(p) > 180e3) add('قراءة بطارية معلّقة', [p]);
    else if (p.comm === 'ssh' && p.cmd.includes(key)) add('اتصال قديم بمشروع', [p]);
    else if (p.ppid === 1 && !traced.has(p.tracer) && !p.box) {
      const bin = p.cmd.split(' ')[0], twin = [...base].find(([, bins]) => bin.startsWith('/') && bins.includes(bin)); // a second tunnel from before a PM2 crash
      if (twin) add(`نسخة ثانية من ${twin[0]}`, treeOf(procs, [p.pid]));
      else if (/(^|\0)EZ_PROJECT=[a-z0-9_-]+(\0|$)/.test(environ(p))) add('باقي مشروع انتهى صندوقه', treeOf(procs, [p.pid]));
    }
  }
  return out;
}
// what looks stray is looked at twice, some seconds apart, before it is ended
export async function endStrays(gapMs = 4000): Promise<string[]> {
  const first = await findStrays(await pm2List(), await allProcs()); if (!first.list.length) return [];
  await new Promise(r => setTimeout(r, gapMs));
  const again = await findStrays(await pm2List(), await allProcs()), known = new Set(first.list.flatMap(s => s.procs.map(p => `${p.pid}:${p.start}`))), done: string[] = [];
  for (const s of again.list) { const p = s.procs.filter(x => known.has(`${x.pid}:${x.start}`)); if (p.length && !(await endProcs(p)).length) done.push(s.what); }
  return done;
}
