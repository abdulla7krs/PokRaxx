// @group RealSystem : proot-distro on Android fakes /proc/uptime, /proc/loadavg and /proc/stat
// (static files), so os.uptime()/os.loadavg() are fake there. These helpers return real values.
import fs from 'fs';
import os from 'os';
import path from 'path';

const PM2_PID = path.join(process.env.PM2_HOME || path.join(os.homedir(), '.pm2'), 'pm2.pid');
let appsCpu = 0; // sum of PM2 process CPU% (real: read per-process)

// total = everything the server runs, including the sandboxes' overhead; falls back to the sum of the PM2 apps
export function setAppsCpu(list: any[], total: number | null = null) {
  appsCpu = total ?? (list || []).reduce((s, p) => s + (p?.monit?.cpu || 0), 0);
}
// seconds since the PM2 daemon (= the server stack) started
export function serverUptime(): number {
  try { return Math.max(0, (Date.now() - fs.statSync(PM2_PID).mtimeMs) / 1000); } catch { return process.uptime(); }
}
export function serverStartedAt(): number { return Date.now() - serverUptime() * 1000; }
export function memory() {
  const m: Record<string, number> = {};
  try { for (const l of fs.readFileSync('/proc/meminfo', 'utf8').split('\n')) { const x = l.match(/^(\w+):\s+(\d+)/); if (x) m[x[1]] = +x[2] * 1024; } } catch { /* ignore */ }
  const total = m.MemTotal || os.totalmem(); const avail = m.MemAvailable ?? os.freemem();
  return { total, free: avail, used: total - avail };
}
// "load" = how many cores our apps keep busy (real), instead of the fake loadavg
export function load(): number[] { const l = +(appsCpu / 100).toFixed(2); return [l, l, l]; }
export function systemMetrics() {
  return { loadAvg: load(), memory: memory(), uptime: serverUptime(), cpus: os.cpus().length, appsCpu: +appsCpu.toFixed(1), real: true };
}
