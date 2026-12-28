// @group RepairFiles : the files the server itself depends on. Each one that is fine is copied to last-good/; one that is broken is put
// back from there. Nothing here touches a project's files. Runs at every start of the dashboard too, before anything reads them:
// a password file cut off by a power loss used to mean "no password", and a broken alert file kept the dashboard from starting.
import fs from 'fs';
import path from 'path';
import { getConfigDir } from '../../utils/config-dir';
import { PM2_HOME } from '../../utils/pm2Control';

export interface Findings { found: string[]; fixed: string[]; left: string[]; ok: number }
export const nothing = (): Findings => ({ found: [], fixed: [], left: [], ok: 0 });
export const merge = (a: Findings, b: Findings): Findings => ({ found: [...a.found, ...b.found], fixed: [...a.fixed, ...b.fixed], left: [...a.left, ...b.left], ok: a.ok + b.ok });

const NAMES: Record<string, string> = {
  'auth.json': 'كلمة سر اللوحة', 'auth-tokens.json': 'جلسات الدخول', 'cron-jobs.json': 'المهام المجدولة', 'isolated.json': 'قائمة المشاريع المعزولة', 'monitoring.json': 'التنبيهات',
  'monitoring-auto.json': 'التنبيهات التلقائية', 'remote-connections.json': 'السيرفرات البعيدة', 'self-repair.json': 'سجل الإصلاح الذاتي', 'guests/grants.json': 'صلاحيات الناس', 'guests/creators.json': 'اللي يقدرون يضيفون مشاريع',
  'guests/sessions.json': 'جلسات البوابة', 'guests/config.json': 'إعدادات البوابة', 'guests/google_secret': 'مفتاح دخول جوجل', 'phone-health/alerts.json': 'سجل تنبيهات الجوال', 'phone-health/settings.json': 'حدود تنبيهات الجوال',
  'owner-door.json': 'إعدادات باب الداشبورد من الإنترنت', token: 'مفتاح نفق المواقع', secret: 'مفتاح اللوحة', 'ezrun-client.sh': 'مشغّل المشاريع المعزولة', ezrun_key: 'مفتاح المشاريع المعزولة', ezterm_key: 'مفتاح الطرفية', 'module_conf.json': 'إعدادات البرامج المساعدة',
};
const named = (rel: string) => { const n = NAMES[rel] || NAMES[path.basename(rel)]; return n ? `${n}` : `الملف ${path.basename(rel)}`; };
const good = () => path.join(getConfigDir(), 'last-good');
const read = (f: string): Buffer | null => { try { return fs.readFileSync(f); } catch { return null; } };
function put(file: string, data: Buffer, mode = 0o600): void { fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 }); const t = `${file}.${process.pid}.tmp`; fs.writeFileSync(t, data, { mode }); fs.renameSync(t, file); }

function jsonOk(rel: string, data: Buffer | null, before: Buffer | null): boolean {
  if (!data || !data.length) return false;
  try {
    const v = JSON.parse(data.toString('utf8')); if (v === null || typeof v !== 'object') return false;
    if (rel === 'auth.json' && !(typeof v.hash === 'string' && v.hash && typeof v.salt === 'string' && v.salt)) return false;
    if (rel === 'monitoring.json' && v.version !== 1) return false;
    if (before) { try { return Array.isArray(JSON.parse(before.toString('utf8'))) === Array.isArray(v); } catch { return true; } }
    return true;
  } catch { return false; }
}
interface Check { file: string; copy: string; rel: string; ok: (data: Buffer | null, before: Buffer | null, at: string) => boolean; needed?: boolean }
function one(c: Check, out: Findings): void {
  const now = read(c.file), before = read(c.copy);
  if (c.ok(now, before, c.file)) { out.ok++; if (now && (!before || !before.equals(now))) try { put(c.copy, now); } catch { /* disk full: the old copy stays */ } return; }
  if (now === null && !(c.needed && before)) return; // it is not there and nobody says it should be
  out.found.push(`${named(c.rel)}: ${now === null ? 'الملف ضايع' : 'الملف خربان'}`);
  try {
    if (now) put(`${c.file}.broken`, now); // kept once, to look at
    if (before && c.ok(before, null, c.copy)) { let mode = 0o600; try { mode = fs.statSync(c.file).mode & 0o777; } catch { if (/\.sh$/.test(c.file)) mode = 0o700; } put(c.file, before, mode); out.fixed.push(`رجّعت ${named(c.rel)} من آخر نسخة سليمة`); }
    else if (now && !c.needed) { fs.rmSync(c.file, { force: true }); out.left.push(`${named(c.rel)}: ما في نسخة سليمة أرجّعها، فبدأ من جديد`); }
    else out.left.push(`${named(c.rel)}: خربان وما في نسخة سليمة أرجّعها`);
  } catch (e: any) { out.left.push(`${named(c.rel)}: ما قدرت أصلحه (${e.message})`); }
}
const SKIP = new Set(['last-good', 'cron-scripts']), BIG = new Set(['phone-health/history.json']); // only a graph, rewritten every 5 minutes
export function checkConfig(): Findings {
  const out = nothing(), root = getConfigDir();
  const walk = (dir: string, depth: number) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, d.name), rel = path.relative(root, f).split(path.sep).join('/');
      if (d.isDirectory()) { if (depth < 1 && !SKIP.has(d.name)) walk(f, depth + 1); }
      else if (d.isFile() && d.name.endsWith('.json') && !BIG.has(rel)) one({ file: f, copy: path.join(good(), 'config', rel), rel, ok: (data, before) => jsonOk(rel, data, before) }, out);
    }
  };
  try { walk(root, 0); } catch (e: any) { out.left.push(`ما قدرت أقرأ مجلد الإعدادات (${e.message})`); }
  const conf = path.join(PM2_HOME(), 'module_conf.json');
  if (fs.existsSync(conf)) one({ file: conf, copy: path.join(good(), 'pm2', 'module_conf.json'), rel: 'module_conf.json', ok: (data, before) => jsonOk('module_conf.json', data, before) }, out);
  return out;
}
// start scripts, keys and settings next to a system program. The dashboard never writes them itself, so a missing one is a lost one.
const OWN = /^(token|secret|\w+_key|[\w-]+\.sh)$/;
export function checkServerFiles(dirs: string[]): Findings {
  const out = nothing();
  for (const dir of dirs) {
    const names = new Set<string>(), copies = path.join(good(), 'server', dir.replace(/[^A-Za-z0-9.-]+/g, '_'));
    for (const d of [dir, copies]) { try { for (const x of fs.readdirSync(d, { withFileTypes: true })) if (x.isFile() && OWN.test(x.name)) names.add(x.name); } catch { /* not there */ } }
    for (const n of names) one({ file: path.join(dir, n), copy: path.join(copies, n), rel: n, needed: true, ok: data => !!data?.length }, out);
  }
  return out;
}
// keys and passwords are only readable for the server itself
export function lockSecrets(files: string[]): Findings {
  const out = nothing(); let n = 0;
  for (const f of files) {
    try { const m = fs.statSync(f).mode & 0o777; if (m & 0o077) { fs.chmodSync(f, m & 0o700); n++; } else out.ok++; fs.accessSync(f, fs.constants.R_OK); }
    catch (e: any) { if (e.code !== 'ENOENT') out.left.push(`${named(path.basename(f))}: ما ينقرأ`); }
  }
  if (n) out.fixed.push(n === 1 ? 'قفّلت ملف حساس كان مفتوح للقراءة' : n === 2 ? 'قفّلت ملفين حساسين كانوا مفتوحين للقراءة' : `قفّلت ${n} ${n <= 10 ? 'ملفات حساسة كانت مفتوحة' : 'ملف حساس كان مفتوح'} للقراءة`);
  return out;
}

// ---------- the small database of the dashboard (saved log chats) ----------
const DB = 'remote-metrics.db';
function dbOk(file: string): boolean {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const Database = require('better-sqlite3') as typeof import('better-sqlite3');
  let db: any; try { db = new Database(file, { readonly: true, fileMustExist: true }); return (db.pragma('quick_check(1)', { simple: true }) as string) === 'ok'; } catch { return false; } finally { try { db?.close(); } catch { /* ignore */ } }
}
// replacing a database file under an open connection destroys it: a broken one is only replaced at the start, before it is opened
export function checkDatabase(atStart: boolean): Findings {
  const out = nothing(), file = path.join(getConfigDir(), DB), copy = path.join(good(), DB); if (!fs.existsSync(file)) return out;
  if (dbOk(file)) {
    out.ok++;
    try {
      const fresh = fs.existsSync(copy) && fs.statSync(copy).mtimeMs >= Math.max(...[file, `${file}-wal`].filter(f => fs.existsSync(f)).map(f => fs.statSync(f).mtimeMs));
      if (!fresh && fs.statSync(file).size < 64 * 1048576) {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const Database = require('better-sqlite3') as typeof import('better-sqlite3'), db = new Database(file, { readonly: true }); const t = `${copy}.tmp`; fs.mkdirSync(good(), { recursive: true, mode: 0o700 });
        try { fs.rmSync(t, { force: true }); db.exec(`VACUUM INTO '${t.replace(/'/g, "''")}'`); } finally { db.close(); }
        fs.chmodSync(t, 0o600); fs.renameSync(t, copy);
      }
    } catch { /* the older copy stays */ }
    return out;
  }
  out.found.push('قاعدة بيانات اللوحة خربانة');
  if (!atStart) { out.left.push('قاعدة بيانات اللوحة تنصلح مع إعادة تشغيل الداشبورد'); return out; }
  try {
    for (const s of ['', '-wal', '-shm']) if (fs.existsSync(file + s)) fs.renameSync(file + s, `${file}${s}.broken`);
    if (fs.existsSync(copy) && dbOk(copy)) { fs.copyFileSync(copy, file); fs.chmodSync(file, 0o600); out.fixed.push('رجّعت قاعدة بيانات اللوحة من آخر نسخة سليمة'); }
    else out.left.push('قاعدة بيانات اللوحة بدأت من جديد، ما كانت لها نسخة سليمة');
  } catch (e: any) { out.left.push(`قاعدة بيانات اللوحة: ما قدرت أصلحها (${e.message})`); }
  return out;
}
