// @group PhoneHealth : Android phone-server health (battery/CPU temperature, voltage, memory, disk) with alerts
import express from 'express';
import fs from 'fs';
import os from 'os';
import { load as realLoad, serverUptime, serverStartedAt } from '../utils/realSystem';
import path from 'path';
import { configPath } from '../utils/config-dir';
import { readWithin } from '../utils/readWithin';

const router: express.Router = express.Router();
const FILE = (n: string) => configPath('phone-health', n);
fs.mkdirSync(path.dirname(FILE('x')), { recursive: true });
const rd = (n: string, d: any) => { try { return JSON.parse(fs.readFileSync(FILE(n), 'utf8')); } catch { return d; } };
const wr = (n: string, v: any) => { const p = FILE(n); fs.writeFileSync(p + '.tmp', JSON.stringify(v)); fs.renameSync(p + '.tmp', p); };

interface Sample { t: number; battTemp: number | null; vbat: number | null; cpuTemp: number | null; load: number; cpus: number; memTotal: number; memAvail: number; disk: { total: number; free: number } | null; uptime: number; battPct?: number | null; charging?: string | null; plugged?: string | null; battHealth?: string | null; currentMa?: number | null; cycles?: number | null; }
interface Alert { t: number; key: string; level: 'info' | 'warn' | 'crit'; msg: string; resolved: number | null; }

const settings = Object.assign({ lowBattery: 20, warnTemp: 40, critTemp: 45, cpuWarn: 70, diskWarnPct: 90, diskDropGB: 4, memWarnPct: 92, lowVoltage: 3600 }, rd('settings.json', {}));
let history: Sample[] = rd('history.json', []).filter((p: Sample) => Date.now() - p.t < 24 * 3600e3);
let alerts: Alert[] = rd('alerts.json', []).filter((a: Alert) => !(a.key === 'boot' && a.msg === 'الجوال أعاد التشغيل') && !/^(listener|mon:health-panel)$/.test(a.key)); // the last two: about the old way in, which is gone
const active: Record<string, number> = {};
// alerts that were still on when the server stopped continue where they were. Without this they stayed "on" in the list
// forever, because nothing remembered that they had to be switched off later.
for (const a of alerts) {
  if (a.resolved) continue;
  if (active[a.key] || a.key.startsWith('mon:')) a.resolved = Date.now(); // an older copy, or a rule that reports again by itself
  else active[a.key] = a.t;
}

// battery % / charging via Termux:API (termux-battery-status), refreshed in the background
let batt: any = null;
let battBusy = false;
function readBattery() {
  if (battBusy) return; // the Termux:API call can take seconds: never stack them
  battBusy = true;
  const bin = fs.existsSync('/data/data/com.termux/files/usr/bin/termux-battery-status') ? '/data/data/com.termux/files/usr/bin/termux-battery-status' : 'termux-battery-status';
  readWithin(bin, 25000, out => { battBusy = false; try { batt = { ...JSON.parse(out), t: Date.now() }; } catch { /* no answer this time */ } });
}
readBattery(); setInterval(readBattery, 60e3).unref();
const THERMAL = process.env.EZ_THERMAL || '/sys/class/thermal'; // another folder only while trying things out
function zones(): Record<string, number> {
  const out: Record<string, number> = {};
  try {
    for (const z of fs.readdirSync(THERMAL)) {
      if (!z.startsWith('thermal_zone')) continue;
      try { out[fs.readFileSync(`${THERMAL}/${z}/type`, 'utf8').trim()] = +fs.readFileSync(`${THERMAL}/${z}/temp`, 'utf8').trim(); } catch { /* unreadable zone */ }
    }
  } catch { /* no thermal sysfs */ }
  return out;
}
function sample(): Sample {
  const z = zones();
  const cpu = Object.entries(z).filter(([k]) => /^cpu/.test(k)).map(([, v]) => v / 1000);
  let disk = null;
  try { const s: any = (fs as any).statfsSync('/'); disk = { total: s.blocks * s.bsize, free: s.bavail * s.bsize }; } catch { /* ignore */ }
  const mem: Record<string, number> = {};
  try { for (const l of fs.readFileSync('/proc/meminfo', 'utf8').split('\n')) { const m = l.match(/^(\w+):\s+(\d+)/); if (m) mem[m[1]] = +m[2] * 1024; } } catch { /* ignore */ }
  return {
    t: Date.now(), battTemp: z.battery != null ? z.battery / 1000 : null, vbat: z.vbat ?? null,
    cpuTemp: cpu.length ? Math.max(...cpu) : null, load: realLoad()[0], cpus: os.cpus().length,
    ...(batt && Date.now() - batt.t < 5 * 60e3 ? { battPct: batt.percentage, charging: batt.status, plugged: batt.plugged, battHealth: batt.health, currentMa: batt.current != null ? Math.round(batt.current / 1000) : null, cycles: batt.cycle ?? null } : {}),
    memTotal: mem.MemTotal || os.totalmem(), memAvail: mem.MemAvailable || os.freemem(), disk, uptime: serverUptime(),
  };
}
function alert(key: string, level: Alert['level'], msg: string, on: boolean) {
  if (on === !!active[key]) return;
  if (on) { active[key] = Date.now(); alerts.unshift({ t: Date.now(), key, level, msg, resolved: null }); }
  else { delete active[key]; for (const a of alerts) if (a.key === key && !a.resolved) a.resolved = Date.now(); }
  alerts = alerts.slice(0, 300); saveAlerts();
}
// goes to the open pages with the live numbers: they ask for the alerts as soon as something is new, not some time later
let changed = Date.now(); export const alertsChanged = () => changed;
const saveAlerts = () => { changed = Date.now(); try { wr('alerts.json', alerts); } catch { /* disk full: keep them in memory */ } };
export const setAlert = alert;
const gb = (n: number) => (n / 1073741824).toFixed(1);
function check(s: Sample) {
  const bt = s.battTemp;
  alert('batt-crit', 'crit', `حرارة البطارية خطيرة: ${bt}°`, bt != null && bt >= settings.critTemp);
  alert('batt-warn', 'warn', `حرارة البطارية مرتفعة: ${bt}°`, bt != null && bt >= settings.warnTemp && bt < settings.critTemp);
  alert('cpu-hot', 'warn', `حرارة المعالج مرتفعة: ${s.cpuTemp}°`, s.cpuTemp != null && s.cpuTemp >= settings.cpuWarn);
  const mp = 100 * (1 - s.memAvail / s.memTotal);
  alert('mem', 'warn', `الذاكرة شبه ممتلئة: ${mp.toFixed(0)}%`, mp >= settings.memWarnPct);
  if (s.disk) { const dp = 100 * (1 - s.disk.free / s.disk.total); alert('disk', 'warn', `التخزين شبه ممتلئ: ${dp.toFixed(0)}%`, dp >= settings.diskWarnPct);
    // something is eating the storage (a runaway log once took 107 GB in 14 hours without anybody noticing)
    const peak = Math.max(s.disk.free, ...history.filter(p => p.disk && s.t - p.t < 3600e3).map(p => (p.disk as { free: number }).free));
    alert('disk-drop', 'crit', `التخزين ينقص بسرعة: راح ${gb(peak - s.disk.free)} جيجا في أقل من ساعة، والباقي ${gb(s.disk.free)} جيجا`, peak - s.disk.free >= settings.diskDropGB * 1073741824);
  }
  if (s.battPct != null) {
    const unplugged = s.plugged === 'UNPLUGGED' || s.charging === 'DISCHARGING';
    alert('unplugged', 'warn', `الشاحن مفصول، والبطارية ${s.battPct}%`, unplugged);
    alert('batt-low', 'crit', `البطارية منخفضة: ${s.battPct}% والشاحن مفصول`, unplugged && s.battPct <= settings.lowBattery);
    alert('batt-health', 'warn', `صحة البطارية: ${s.battHealth}`, !!s.battHealth && !['GOOD', 'UNKNOWN'].includes(s.battHealth));
  }
  if (s.vbat != null && s.battPct == null) alert('vbat-low', 'warn', `جهد البطارية منخفض (${(s.vbat / 1000).toFixed(2)} V). تأكد إن الشاحن واصل`, s.vbat < settings.lowVoltage);
}
// alerts about one project: its monitoring rules, and the one-time notes that name it. onlyCount = just look.
export function forgetAlerts(name: string, ruleIds: string[] = [], onlyCount = false): number {
  const word = new RegExp(`(^|[^a-z0-9_-])${name}([^a-z0-9_-]|$)`), ids = new Set([...ruleIds, `auto-offline-${name}`, `auto-restarts-${name}`].map(i => `mon:${i}`));
  const about = (a: Alert) => ids.has(a.key) || (/^(mon:|auto-rollback$|mem-limit$|self-repair$)/.test(a.key) && word.test(a.msg));
  const hit = alerts.filter(about); if (onlyCount || !hit.length) return hit.length;
  for (const a of hit) delete active[a.key];
  alerts = alerts.filter(a => !about(a)); saveAlerts(); return hit.length;
}
export const alertActive = (key: string): boolean => !!active[key];
export function recordHealthEvent(key: string, level: Alert['level'], msg: string) {
  alerts.unshift({ t: Date.now(), key, level, msg, resolved: Date.now() }); alerts = alerts.slice(0, 300); saveAlerts();
}
setTimeout(() => { try {
  const st = Math.round(serverStartedAt() / 60000); const f = FILE('last-start.txt');
  const prev = fs.existsSync(f) ? +fs.readFileSync(f, 'utf8') : 0;
  if (Math.abs(st - prev) > 2) { fs.writeFileSync(f, String(st)); if (prev) recordHealthEvent('boot', 'info', 'السيرفر اشتغل من جديد (إعادة تشغيل الجوال أو Termux)'); }
} catch { /* ignore */ } }, 5000);
const persist = () => { try { wr('history.json', history); wr('alerts.json', alerts); } catch { /* ignore */ } };
function tick() { const s = sample(); history.push(s); history = history.filter(p => Date.now() - p.t < 24 * 3600e3); check(s); }
tick();
setInterval(tick, 60e3).unref();
setInterval(persist, 5 * 60e3).unref();
process.once('SIGINT', persist); process.once('SIGTERM', persist);

router.get('/', (_req, res) => {
  res.json({ now: history[history.length - 1], history: history.filter((_, i) => i % 5 === 0 || i === history.length - 1), settings });
});
// the last 24 hours in at most 96 points (one per quarter of an hour), for the line on the first page
router.get('/day', (_req, res) => {
  const part = 15 * 60e3, sums = new Map<number, { t: number; sum: number; n: number }>(); let top: { t: number; v: number } | null = null;
  for (const p of history) {
    const v = p.battTemp ?? p.cpuTemp; if (v == null) continue;
    const k = Math.floor(p.t / part), e = sums.get(k) || { t: k * part + part / 2, sum: 0, n: 0 }; e.sum += v; e.n++; sums.set(k, e);
    if (!top || v > top.v) top = { t: p.t, v };
  }
  res.json({ points: [...sums.values()].map(e => [Math.min(e.t, Date.now()), Math.round(10 * e.sum / e.n) / 10]), top, of: history.some(p => p.battTemp != null) ? 'battery' : 'cpu' });
});
// live values while someone has the page open: sampled on demand (at most every 1.5 s), nothing extra runs otherwise
let live: Sample | null = null;
router.get('/live', (_req, res) => {
  if (!batt || Date.now() - batt.t > 8000) readBattery();
  if (!live || Date.now() - live.t > 1500) live = sample(); // alerts stay on the 1-minute check, so a value hovering at a limit cannot spam them
  res.json({ now: live, battAt: batt?.t ?? null, serverTime: Date.now(), active: Object.keys(active), lastAlert: alerts[0]?.t ?? 0 });
});
router.get('/alerts', (_req, res) => { res.json({ active: Object.keys(active), alerts: alerts.slice(0, 100) }); });
router.post('/settings', (req, res) => {
  const b = req.body || {};
  for (const k of Object.keys(settings) as (keyof typeof settings)[]) if (typeof b[k] === 'number' && isFinite(b[k])) (settings as any)[k] = b[k];
  wr('settings.json', settings); res.json(settings);
});
export default router;
