// @group CronJobService : scripts that run by themselves at a set time.
// The dashboard watches the time itself, on the phone's own clock. PM2's cron_restart went by Ubuntu's clock, which is UTC here ("9 in the
// morning" was 1 in the afternoon in Muscat), it also ran a job the moment it was saved, and it kept no word about how a run ended.
// PM2 only runs the script now: one program called cron-ID, which leaves the list again as soon as it is done.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { CronExpressionParser } from 'cron-parser';
import type { CronJobConfig, CronJobRun, CronJobStatus } from '../../types/cron';
import { PM2_HOME, pm2Delete, pm2List, pm2Start } from '../utils/pm2Control';
import { configPath } from '../utils/config-dir';
import { restartClean } from '../utils/oneCopy';
import { phoneZone } from '../utils/phoneTime';
import { registerTrace } from '../utils/projectEvents';
import { isRepairing } from '../utils/serverBusy';
import { REFUSED, scriptHitsSystem } from '../utils/systemPrograms';

const JOBS = () => configPath('cron-jobs.json'), RUNS = () => configPath('cron-runs.json'), SCRIPTS = () => configPath('cron-scripts');
const LATE = 10 * 60e3, KEEP = 10; // a time that passed while the dashboard was away for a moment is made up for; so many runs are remembered per job
const EXT: Record<string, string> = { node: '.js', python: '.py', shell: '.sh', dotnet: '.cs' };
type Draft = Omit<CronJobConfig, 'id' | 'createdAt' | 'updatedAt'>;

const read = <T>(file: string, empty: T): T => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return empty; } };
const write = (file: string, data: unknown) => { fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2), { mode: 0o600 }); fs.renameSync(`${file}.tmp`, file); };
const onPath = (cmd: string) => (process.env.PATH || '').split(path.delimiter).some(d => { try { fs.accessSync(path.join(d, cmd), fs.constants.X_OK); return true; } catch { return false; } });
const at = (file: string) => path.resolve(os.homedir(), file); // a short path is meant from the home folder
const sizeOf = (file: string) => { try { return fs.statSync(file).size; } catch { return 0; } };
const alive = (p: any) => ['online', 'launching', 'stopping'].includes(p?.pm2_env?.status);

export class CronJobService {
  private last = Date.now() - LATE;
  private looking = new Set<string>();
  private here = new Set<string>(); // runs that the dashboard does itself
  private timer?: NodeJS.Timeout;

  private jobs(): CronJobConfig[] { const l = read<CronJobConfig[]>(JOBS(), []); return Array.isArray(l) ? l : []; }
  private runs(): Record<string, CronJobRun[]> { return read(RUNS(), {}); }
  private note(id: string, change: (runs: CronJobRun[]) => CronJobRun[]) { const all = this.runs(); all[id] = change(all[id] || []).slice(0, KEEP); write(RUNS(), all); }
  private scriptFile(c: CronJobConfig) { return path.join(SCRIPTS(), `${c.id}${EXT[c.scriptType] || '.txt'}`); }
  private logFile(id: string) { return path.join(PM2_HOME(), 'logs', `cron-${id}.log`); }

  // the next times on the phone's clock
  validate(expression: string, how = 3): { valid: boolean; error?: string; nextRun?: Date; next?: Date[]; zone: string } {
    const zone = phoneZone();
    try {
      if (String(expression).trim().split(/\s+/).length !== 5) throw new Error('الموعد لازم يكون خمس خانات');
      const i = CronExpressionParser.parse(expression, { tz: zone }), next = Array.from({ length: how }, () => i.next().toDate());
      return { valid: true, nextRun: next[0], next, zone };
    } catch (e: any) { return { valid: false, error: e.message, zone }; }
  }
  private check(c: Draft) {
    if (!c.name?.trim() || !c.scriptType || !c.cronExpression) throw new Error('الاسم ونوع السكربت والموعد لازم ينكتبون');
    const v = this.validate(c.cronExpression, 1); if (!v.valid) throw new Error(`الموعد مو مكتوب صح: ${v.error}`);
    if (c.scriptMode === 'inline') { if (!c.inlineScript?.trim()) throw new Error('اكتب السكربت أول'); }
    else if (!c.scriptPath?.trim()) throw new Error('اكتب مكان ملف السكربت');
    else if (!fs.existsSync(at(c.scriptPath))) throw new Error(`ما لقيت ملف السكربت: ${c.scriptPath}`);
    if (c.cwd && !fs.existsSync(at(c.cwd))) throw new Error(`ما لقيت المجلد: ${c.cwd}`);
  }

  getCronJobs(): CronJobConfig[] { return this.jobs(); }
  getCronJob(id: string): CronJobConfig | undefined { return this.jobs().find(c => c.id === id); }
  private must(id: string): CronJobConfig { const c = this.getCronJob(id); if (!c) throw new Error('المهمة مو موجودة'); return c; }
  // jobs that work inside one project's folder go together with the project
  jobsIn(dir: string): CronJobConfig[] {
    const under = (f?: string) => !!f && (path.resolve(f) === dir || path.resolve(f).startsWith(dir + path.sep));
    return this.jobs().filter(c => under(c.cwd) || under(c.scriptPath) || (c.inlineScript || '').includes(`${dir}/`));
  }
  async createCronJob(draft: Draft): Promise<CronJobConfig> {
    this.check(draft); const now = new Date().toISOString(), c: CronJobConfig = { ...draft, id: uuidv4(), createdAt: now, updatedAt: now };
    write(JOBS(), [...this.jobs(), c]); return c;
  }
  async updateCronJob(id: string, change: Partial<CronJobConfig>): Promise<CronJobConfig> {
    const c = { ...this.must(id), ...change, id, updatedAt: new Date().toISOString() }; if (Object.keys(change).some(k => k !== 'enabled')) this.check(c);
    write(JOBS(), this.jobs().map(x => (x.id === id ? c : x))); return c;
  }
  async toggleCronJob(id: string): Promise<CronJobConfig> { return this.updateCronJob(id, { enabled: !this.must(id).enabled }); }
  async deleteCronJob(id: string): Promise<void> {
    const c = this.must(id); write(JOBS(), this.jobs().filter(x => x.id !== id));
    for (const p of await this.programs(id)) await pm2Delete(p.pm_id);
    for (const f of [c.scriptMode === 'inline' ? this.scriptFile(c) : '', this.logFile(id)]) if (f) fs.rmSync(f, { force: true });
    const { [id]: _gone, ...rest } = this.runs(); write(RUNS(), rest);
  }

  private async programs(id: string): Promise<any[]> { return (await pm2List()).filter(p => p.name === `cron-${id}`); }

  // run it now. The timer uses this too.
  async startCronJob(id: string, by: 'time' | 'hand' = 'hand'): Promise<void> {
    const c = this.must(id), list = await pm2List(), old = list.filter(p => p.name === `cron-${id}`);
    if (old.some(alive)) throw new Error('المهمة شغّالة الحين. انتظرها تخلص');
    this.check(c);
    if (this.here.has(id)) throw new Error('المهمة شغّالة الحين. انتظرها تخلص');
    const inline = c.scriptMode === 'inline', script = inline ? this.scriptFile(c) : at(c.scriptPath);
    // a job saved before the server's own programs were locked is looked at as well
    if (scriptHitsSystem(inline ? c.inlineScript || '' : fs.readFileSync(script, 'utf8'), list)) throw new Error(REFUSED);
    const again = inline && c.scriptType === 'shell' ? /^pm2 restart ([a-z0-9][a-z0-9_-]*)\s*$/i.exec(c.inlineScript || '')?.[1] : undefined;
    if (again) { this.note(id, runs => [{ at: Date.now(), by, from: sizeOf(this.logFile(id)) }, ...runs]); void this.restartProject(id, again); return; }
    if (inline) { fs.mkdirSync(SCRIPTS(), { recursive: true }); fs.writeFileSync(script, c.inlineScript || '', { mode: 0o700 }); }
    for (const p of old) await pm2Delete(p.pm_id);
    const log = this.logFile(id), dotnet = c.scriptType === 'dotnet';
    const options = {
      name: `cron-${id}`, script: dotnet ? 'dotnet' : script, args: dotnet ? ['run', '--project', script, ...(c.args || [])] : c.args || [],
      interpreter: dotnet ? 'none' : { node: 'node', python: onPath('python3') ? 'python3' : 'python', shell: 'bash' }[c.scriptType as 'node' | 'python' | 'shell'],
      cwd: c.cwd ? at(c.cwd) : inline ? os.homedir() : path.dirname(script), env: { TZ: phoneZone(), ...(c.env || {}) },
      output: log, error: log, combine_logs: true, autorestart: false, watch: false,
    };
    this.note(id, runs => [{ at: Date.now(), by, from: sizeOf(log) }, ...runs]);
    try { await pm2Start(options); } catch (e: any) { this.end(id, { took: 0, code: null, error: e.message }); throw e; }
    void this.follow(id);
  }
  // "restart this project" does not need a script of its own, and goes the clean way: never two copies at once
  private async restartProject(id: string, name: string): Promise<void> {
    const say = (t: string) => { try { fs.appendFileSync(this.logFile(id), `${t}\n`); } catch { /* no room */ } }; this.here.add(id);
    try {
      const all = (await pm2List()).filter(p => p.name === name); if (!all.length) throw new Error(`ما في مشروع شغّال اسمه ${name}`);
      for (const p of all) { say(`أعيد تشغيل ${name}…`); await restartClean(p); } say('رجع يشتغل'); this.end(id, { code: 0 });
    } catch (e: any) { say(e.message); this.end(id, { code: 1, error: e.message }); } finally { this.here.delete(id); }
  }
  private end(id: string, how: Partial<CronJobRun>) { this.note(id, ([now, ...before]) => (now && now.took === undefined ? [{ ...now, took: Date.now() - now.at, ...how }, ...before] : now ? [now, ...before] : before)); }
  // looks until it is done, writes down how it ended and takes it off PM2's list
  private async follow(id: string): Promise<void> {
    if (this.looking.has(id)) return; this.looking.add(id);
    try {
      for (let i = 0, miss = 0; ; i++) {
        await new Promise<void>(r => { setTimeout(r, i < 10 ? 500 : i < 40 ? 2000 : 10000).unref(); });
        let all: any[]; try { all = await this.programs(id); } catch { if (++miss > 30) return; continue; }
        if (all.some(alive)) continue;
        const code = all[0]?.pm2_env?.exit_code; this.end(id, { code: typeof code === 'number' ? code : null });
        for (const p of all) await pm2Delete(p.pm_id).catch(() => { /* gone already */ });
        return;
      }
    } finally { this.looking.delete(id); }
  }
  // ends the run that is going on; the time it runs again stays as it is
  async stopCronJob(id: string): Promise<void> {
    this.must(id); const all = await this.programs(id); this.end(id, { code: null, stopped: true });
    for (const p of all) await pm2Delete(p.pm_id);
  }
  // what the last run wrote
  log(id: string): string {
    this.must(id); const f = this.logFile(id), n = sizeOf(f); let from = this.runs()[id]?.[0]?.from ?? 0; if (from > n) from = 0; // the file was cut in between
    from = Math.max(from, n - 65536); if (n <= from) return '';
    const fd = fs.openSync(f, 'r'); try { const b = Buffer.alloc(n - from); fs.readSync(fd, b, 0, b.length, from); return b.toString('utf8'); } finally { fs.closeSync(fd); }
  }
  async getCronJobsStatus(): Promise<CronJobStatus[]> {
    const list = await pm2List(), runs = this.runs();
    return this.jobs().map(config => ({ config, isRunning: this.here.has(config.id) || list.some(p => p.name === `cron-${config.id}` && alive(p)), runs: runs[config.id] || [], nextExecution: config.enabled ? this.validate(config.cronExpression, 1).nextRun?.toISOString() : undefined }));
  }

  // once a minute: whose time has come since the last look?
  async tick(now = Date.now()): Promise<void> {
    if (isRepairing() || Math.floor(now / 60e3) === Math.floor(this.last / 60e3)) return;
    const from = this.last, runs = this.runs(); this.last = now;
    for (const c of this.jobs()) {
      if (!c.enabled) continue;
      try {
        const since = Math.max(from, Date.parse(c.updatedAt) || 0, runs[c.id]?.find(r => r.by === 'time')?.at ?? 0);
        if (CronExpressionParser.parse(c.cronExpression, { tz: phoneZone(), currentDate: new Date(since) }).next().getTime() <= now) await this.startCronJob(c.id, 'time');
      } catch (e: any) { console.error(`Scheduled job "${c.name}" did not start:`, e.message); }
    }
  }
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.tick().catch(e => console.error('schedule check failed:', e.message)); }, 5000); this.timer.unref();
    // a run that was going on when the dashboard restarted, and entries an older version left with PM2's own schedule
    const runs = this.runs(); for (const c of this.jobs()) if (runs[c.id]?.[0] && runs[c.id][0].took === undefined) void this.follow(c.id);
    void pm2List().then(async l => { for (const p of l) if (/^cron-/.test(String(p.name)) && p.pm2_env?.cron_restart && this.getCronJob(String(p.name).slice(5))) await pm2Delete(p.pm_id); }).catch(() => { /* next start */ });
  }
}

const service = new CronJobService();
const projectDir = (name: string) => path.join(process.env.EZPM2GUI_APPS_DIR || '/root/apps', name);
registerTrace({
  key: 'cron', label: 'المهام المجدولة اللي تشتغل داخله', count: name => service.jobsIn(projectDir(name)).length,
  remove: async name => { for (const job of service.jobsIn(projectDir(name))) await service.deleteCronJob(job.id); }
});
export default service;
