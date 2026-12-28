// @group QuickRestart : restart one project so that hardly anybody notices, and prove that it is back.
// "pm2 restart" is not enough for a sandboxed project (see utils/oneCopy). So: read its files into memory while it still works (see
// warm.ts), stop, see the old copy really gone, start, and watch until the new one works: its address answers again, or its log says
// it is connected.
import fs from 'fs';
import path from 'path';
import { getLocal, tunnelRoutes } from '../tunnelRoutes';
import { stopFully } from '../../utils/oneCopy';
import { pm2Find, pm2Restart } from '../../utils/pm2Control';
import { Proc, allProcs, endProcs, insideOf, isPayload, sandboxes, stillAlive, treeOf, wait } from '../../utils/procTree';
import { isIsolated } from '../../utils/sandbox';
import { canHold, Door, holdDoor, ownPorts } from './frontDoor';
import { warmUp } from './warm';

const num = (k: string, d: number) => { const v = Number(process.env[k]); return Number.isFinite(v) && v > 0 ? v : d; };
const LIMIT = num('EZ_REPAIR_START_MS', 60000); // longest wait for a project to come back, per try
const QUIET = num('EZ_REPAIR_QUIET_MS', 15000); // a program that never says "connected" counts from its start after this
const WORD = num('EZ_REPAIR_WORD_MS', 45000); // one that usually does say it gets this long to say it again
const SETTLE = num('EZ_REPAIR_SETTLE_MS', 5000); // and it has to stay up this long
const ASKS = num('EZ_REPAIR_ASK_MS', 30000); // a website that has not asked for its port by then gets it anyway
const WARM = num('EZ_REPAIR_WARM_MS', 90000); // longest time for reading its files beforehand
const READY = /\b(connected|connection open(ed)?|open(ed)? connection|logged in|ready|listening|online|started|running)\b|متصل|جاهز|شغ[اّ]+ل|اشتغل/i;
const NOT_READY = /\b(error|fail(ed|ure)?|disconnect(ed)?|clos(ed|ing)|retry(ing)?|refused|timed? ?out|not|connected to WA)\b/i; // "connected to WA" comes before WhatsApp has accepted the login

const saysReady = (l: string) => READY.test(l) && !NOT_READY.test(l);

// unsure: it runs, but did not say that it is connected although it usually does. held: visitors of its website were kept waiting
// meanwhile, so nobody saw an error
export interface Outcome { name: string; ok: boolean; downMs: number; tries: number; why?: string; skipped?: string; site?: string; wasDown?: boolean; unsure?: boolean; held?: boolean }

// local addresses this project may be serving: whatever the tunnel or its own settings point at
async function possiblePorts(name: string): Promise<number[]> {
  const out = new Set<number>([...(await tunnelRoutes().catch(() => [])).map(r => r.port), ...ownPorts(name)]);
  for (const own of [process.env.PORT || '3101', process.env.EZ_GUEST_PORT || '3201', '8022', '2019']) out.delete(+own);
  return [...out].filter(x => x > 0 && x < 65536);
}
const answers = async (port: number) => !!(await getLocal(port, '/', 2500));

interface LogMark { file: string; at: number }
const marks = (p: any): LogMark[] => [p.pm2_env?.pm_out_log_path, p.pm2_env?.pm_err_log_path].filter((f: unknown): f is string => typeof f === 'string').map(file => { try { return { file, at: fs.statSync(file).size }; } catch { return { file, at: 0 }; } });
function since(m: LogMark): string {
  try {
    const size = fs.statSync(m.file).size; if (size < m.at) m.at = 0; if (size <= m.at) return '';
    const fd = fs.openSync(m.file, 'r'); try { const len = Math.min(size - m.at, 65536), b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, size - len); m.at = size; return b.toString('utf8'); } finally { fs.closeSync(fd); }
  } catch { return ''; }
}
// does this program say that it is connected when it starts? Then only that counts as "back": without this a bot whose login took
// longer than usual was reported as back the moment its program ran. npm writes "> name@version start" at every start; what follows
// the last one is looked at, also in the older parts of the log (pm2-logrotate cuts it every night)
const STARTED = /^\s*> \S+@\S+ \S/;
function usuallySpeaks(logs: LogMark[]): boolean {
  const end = (file: string) => { try { const fd = fs.openSync(file, 'r'); try { const size = fs.fstatSync(fd).size, len = Math.min(size, 2097152), b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, size - len); return b.toString('utf8'); } finally { fs.closeSync(fd); } } catch { return ''; } };
  for (const { file } of logs) {
    const dir = path.dirname(file), stem = path.basename(file, '.log'); let older: string[] = [];
    try { older = fs.readdirSync(dir).filter(f => f.startsWith(`${stem}__`) && f.endsWith('.log')).sort().reverse().slice(0, 3).map(f => path.join(dir, f)); } catch { /* no folder */ }
    for (const f of [file, ...older]) {
      const lines = end(f).split('\n'); let at = lines.length - 1; while (at >= 0 && !STARTED.test(lines[at])) at--;
      if (at < 0) continue; if (lines.slice(at + 1, at + 80).some(saysReady)) return true; break;
    }
  }
  return false;
}
// what actually runs, without the shells around it; a project that is only a shell script counts too, after a while
function programs(all: Proc[], waited: number): Proc[] {
  const body = all.filter(isPayload), ids = new Set(body.map(x => x.pid));
  if (body.length) return body.filter(x => !ids.has(x.ppid)); // helpers it starts for a moment do not matter
  return waited > 8000 ? all.filter(x => !x.box && !/^(proot|ssh)$/.test(x.comm)).slice(0, 1) : [];
}
// resolves with the moment it was back; throws when it does not come back or falls over again
async function untilBack(p: any, isolated: boolean, ports: number[], logs: LogMark[], speaks: boolean, door: Door | null): Promise<{ at: number; unsure: boolean }> {
  const started = Date.now(), restarts = (await pm2Find(p.pm_id))?.pm2_env?.restart_time ?? 0; let up = 0, spoke = 0, ready = 0, unsure = false, body: Proc[] = [];
  for (;;) {
    const now = Date.now(), q = await pm2Find(p.pm_id), e = q?.pm2_env;
    if (!q) throw new Error('اختفى من قائمة البرامج');
    if (['errored', 'stopped', 'waiting restart'].includes(e.status) || e.restart_time > restarts) throw new Error('اشتغل وطاح على طول');
    // it ended: either it fell over (PM2 says so in a moment) or its start command goes on to the next program
    if (body.length && (await stillAlive(body)).length < body.length) { body = []; up = 0; ready = 0; unsure = false; }
    if (!body.length && q.pid > 0) {
      const procs = await allProcs();
      const boxes = isolated ? (await sandboxes(procs, p.name)).filter(b => b.mode !== 'term' && b.mode !== 'deps') : [];
      if (boxes.length > 1) { await endProcs(boxes.sort((x, y) => x.root.start - y.root.start).slice(0, -1).flatMap(b => insideOf(procs, b.root))); continue; }
      body = programs(isolated ? boxes.flatMap(b => insideOf(procs, b.root)) : treeOf(procs, [q.pid]), now - started);
      if (body.length) up = now;
    }
    for (const m of logs) { const text = since(m); if (!text.trim()) continue; if (!spoke) spoke = now; if (!ready && !ports.length && text.split('\n').some(saysReady)) ready = now; }
    if (door && up && now - up > ASKS) door.end(); // it never asked for its port
    if (up && !ready && ports.length && (!door || door.free()) && (await Promise.all(ports.map(answers))).every(Boolean)) ready = Date.now();
    if (up && !ready && !ports.length && now - up > (speaks ? WORD : QUIET)) { unsure = speaks; ready = Math.max(up, Math.min(spoke || up, now)); }
    if (up && ready && Date.now() - Math.max(ready, up) >= SETTLE) return { at: Math.max(ready, up), unsure };
    if (now - started > LIMIT && !ready && !(speaks && up && !ports.length && now - up <= WORD)) throw new Error(up ? (ports.length ? 'اشتغل بس موقعه ما يرد' : 'اشتغل بس ما استقر') : 'ما اشتغل خلال دقيقة');
    await wait(ready ? 500 : 250);
  }
}
// two tries at most. at = when it went away, for a restart that was cut off half way; onDown = it is switched off now
export async function quickRestart(p: any, o: { at?: number; onlyStart?: boolean; onDown?: (at: number) => void } = {}): Promise<Outcome> {
  const isolated = isIsolated(p.name), wasDown = !['online', 'launching'].includes(p.pm2_env?.status) || !(p.pid > 0);
  const before = wasDown ? [] : (await Promise.all((await possiblePorts(p.name)).map(async port => ((await answers(port)) ? port : 0)))).filter(Boolean);
  let gone = o.at || 0, why = '', ports: number[] = [], tries = 0, door: Door | null = null; const logs = marks(p), speaks = usuallySpeaks(logs);
  const mine = ownPorts(p.name), hold = isolated && !o.onlyStart ? before.filter(x => mine.includes(x)) : [], port = hold.length === 1 && canHold(p.name) ? hold[0] : 0;
  if (!wasDown && !gone) await warmUp(p.name, WARM); // nobody waits for this: the old copy still works
  while (tries < 2) {
    tries++;
    try {
      const q = await pm2Find(p.pm_id); if (!q) throw new Error('اختفى من قائمة البرامج');
      if (!(o.onlyStart && tries === 1)) {
        if (!gone) { gone = Date.now(); o.onDown?.(gone); }
        if (port && tries === 1) door = holdDoor(p.name, port);
        await stopFully(q, isolated);
        if (tries === 1) ports = [...(door ? [port] : []), ...(await Promise.all(before.filter(x => !door || x !== port).map(async x => ((await answers(x)) ? 0 : x)))).filter(Boolean)]; // what went silent with it is its own
      } else if (!gone) gone = Date.now();
      for (const m of logs) since(m);
      door?.expect();
      await pm2Restart(p.pm_id);
      const back = await untilBack(p, isolated, ports, logs, speaks, door);
      const site = ports.length ? (await tunnelRoutes().catch(() => [])).find(r => ports.includes(r.port))?.host : undefined;
      return { name: p.name, ok: true, downMs: Math.max(0, back.at - gone), tries, ...(site ? { site } : {}), ...(wasDown ? { wasDown } : {}), ...(back.unsure ? { unsure: true } : {}), ...(door ? { held: true } : {}) };
    } catch (e: any) { why = e.message; } finally { door?.end(); door = null; } // a second try goes without it
  }
  return { name: p.name, ok: false, downMs: Date.now() - gone, tries, why, ...(wasDown ? { wasDown } : {}) };
}
