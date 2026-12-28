// @group MetricsHistory : how much processor and memory every program used: the last ten minutes at every reading, the last day in steps of
// five minutes, the last week in steps of half an hour. Kept by name (the number changes when a project is uploaded again) and written to
// a small file now and then, so the lines go on after a restart.
import fs from 'fs';
import { configPath } from './config-dir';
import { registerTrace } from './projectEvents';

export type Row = [t: number, cpu: number, memory: number, cpuMax: number]; // of a step: average, average, highest
type Step = { at: number; n: number; cpu: number; mem: number; max: number };
interface Track { live: Row[]; day: Row[]; week: Row[]; open: { day?: Step; week?: Step } }
export const RANGES = { live: { step: 0, keep: 200 }, day: { step: 5 * 60e3, keep: 288 }, week: { step: 30 * 60e3, keep: 336 } } as const;
export type Range = keyof typeof RANGES;
const FILE = () => configPath('program-history.json'), SAVE = 15 * 60e3, r1 = (n: number) => Math.round(n * 10) / 10;

export class MetricsHistoryStore {
  private tracks = new Map<string, Track>();
  private saved = Date.now();
  constructor(private file: () => string = FILE) {
    try { for (const [name, t] of Object.entries<any>(JSON.parse(fs.readFileSync(file(), 'utf8')))) this.tracks.set(name, { live: [], day: t.day || [], week: t.week || [], open: {} }); } catch { /* first run */ }
  }
  record(list: any[], now = Date.now()): void {
    for (const p of list) {
      if (p?.pm2_env?.status !== 'online' || typeof p.name !== 'string' || /^cron-/.test(p.name)) continue; // a stopped program leaves a gap, not a zero
      const cpu = +p.monit?.cpu || 0, mem = +p.monit?.memory || 0; let t = this.tracks.get(p.name);
      if (!t) this.tracks.set(p.name, t = { live: [], day: [], week: [], open: {} });
      t.live.push([now, r1(cpu), mem, r1(cpu)]); if (t.live.length > RANGES.live.keep) t.live.shift();
      for (const k of ['day', 'week'] as const) {
        const at = Math.floor(now / RANGES[k].step) * RANGES[k].step; let s = t.open[k];
        if (s && s.at !== at) { t[k].push(MetricsHistoryStore.close(s)); if (t[k].length > RANGES[k].keep) t[k].shift(); s = undefined; }
        if (!s) { // after a restart the step that was cut short is taken up again
          const cut = t[k][t[k].length - 1]; if (cut?.[0] === at) t[k].pop();
          s = t.open[k] = cut?.[0] === at ? { at, n: 1, cpu: cut[1], mem: cut[2], max: cut[3] } : { at, n: 0, cpu: 0, mem: 0, max: 0 };
        }
        s.n++; s.cpu += cpu; s.mem += mem; s.max = Math.max(s.max, cpu);
      }
    }
    if (now - this.saved > SAVE) this.save(now);
  }
  private static close = (s: Step): Row => [s.at, r1(s.cpu / s.n), Math.round(s.mem / s.n), r1(s.max)];
  // with the step that is being filled right now at its end
  get(name: string, range: Range, now = Date.now()): Row[] {
    const t = this.tracks.get(name); if (!t) return []; const { step, keep } = RANGES[range], open = range === 'live' ? undefined : t.open[range];
    const all = open ? [...t[range], MetricsHistoryStore.close(open)] : t[range]; return step ? all.filter(r => r[0] >= now - step * keep) : all;
  }
  names(): string[] { return [...this.tracks.keys()]; }
  forget(name: string): void { if (this.tracks.delete(name)) this.save(); }
  save(now = Date.now()): void {
    this.saved = now; const old = now - RANGES.week.step * RANGES.week.keep, out: Record<string, { day: Row[]; week: Row[] }> = {};
    for (const [name, t] of this.tracks) { const week = this.get(name, 'week', now), day = this.get(name, 'day', now); if (!week.length && !t.live.length) { this.tracks.delete(name); continue; } if (week.some(r => r[0] > old)) out[name] = { day, week }; }
    try { fs.writeFileSync(`${this.file()}.tmp`, JSON.stringify(out), { mode: 0o600 }); fs.renameSync(`${this.file()}.tmp`, this.file()); } catch (e: any) { console.error('The history of the programs could not be saved:', e.message); }
  }
}
export const metricsHistory = new MetricsHistoryStore();
registerTrace({ key: 'history', label: 'قياساته القديمة', count: name => (metricsHistory.names().includes(name) ? 1 : 0), hidden: true, remove: name => metricsHistory.forget(name) });
