// Self-repair, the part about files: safety copies, putting a broken file back, locking keys, and cleaning without touching anybody's things.
import assert from 'assert/strict';
import fs from 'fs';
import path from 'path';
import { fakePhone, fakePm2, program } from './helpers/fake-pm2';

async function main() {
  const phone = fakePhone(), { write } = phone, conf = (f: string) => path.join(phone.config, f), log = (n: string) => path.join(phone.pm2, 'logs', n), text = (f: string) => fs.readFileSync(f, 'utf8'), there = (f: string) => fs.existsSync(f);
  const pm2 = fakePm2([program(7, 'bot', { pm_out_log_path: log('bot-out.log'), pm_err_log_path: log('bot-error.log'), pm_pid_path: path.join(phone.pm2, 'pids', 'bot-7.pid') })]);
  const Database = require('better-sqlite3') as typeof import('better-sqlite3');

  // ---------- the start of the dashboard: before anything reads its files ----------
  const auth = JSON.stringify({ hash: 'h', salt: 's', extra: 1 }); write(conf('auth.json'), auth); write(conf('isolated.json'), '{"bot":true}'); write(conf('guests/grants.json'), '[{"email":"a@example.com","project":"bot"}]');
  write(conf('cron-jobs.json'), '{oops'); write(conf('cron-scripts/x.json'), 'not mine'); write(conf('phone-health/history.json'), '');
  const db = new Database(conf('remote-metrics.db')); db.exec('CREATE TABLE t(a); INSERT INTO t VALUES (1),(2),(3)'); db.close();
  const { atStart } = await import('../../src/server/services/repair/startCheck'), F = await import('../../src/server/services/repair/files');
  assert.deepEqual(atStart.found, ['المهام المجدولة: الملف خربان']); assert.match(atStart.left[0], /فبدأ من جديد/); assert.ok(!there(conf('cron-jobs.json'))); assert.equal(text(conf('cron-jobs.json.broken')), '{oops', 'kept, to look at');
  assert.equal(text(conf('last-good/config/auth.json')), auth); assert.ok(there(conf('last-good/config/guests/grants.json')) && there(conf('last-good/remote-metrics.db')) && !there(conf('last-good/config/cron-scripts')));
  assert.equal(fs.statSync(conf('last-good/config/auth.json')).mode & 0o777, 0o600);
  // cut off by a power loss: a password file like this used to mean "no password at all"
  for (const [file, broken] of [['auth.json', auth.slice(0, 9)], ['auth.json', '{}'], ['guests/grants.json', ''], ['guests/grants.json', '{"a":1}'], ['isolated.json', 'null']] as const) {
    const good = text(conf(file)); fs.writeFileSync(conf(file), broken); const f = F.checkConfig(); assert.equal(f.found.length, 1, `${file}: ${broken}`); assert.equal(f.fixed.length, 1); assert.deepEqual(f.left, []); assert.equal(text(conf(file)), good);
  }
  fs.writeFileSync(conf('isolated.json'), '{"bot":true,"new":true}'); assert.deepEqual(F.checkConfig().found, []); assert.equal(text(conf('last-good/config/isolated.json')), '{"bot":true,"new":true}', 'the copy follows');

  // ---------- start scripts and keys ----------
  const dir = path.join(phone.root, 'cloudflared'); write('cloudflared/token', 'k'); fs.chmodSync(write('cloudflared/start.sh', '#!/bin/sh\n'), 0o755); write('cloudflared/notes.txt', 'mine'); write('cloudflared/Caddyfile', 'old');
  const check = () => F.checkServerFiles([dir]); assert.deepEqual([check().found.length, check().ok], [0, 2]); assert.ok(!there(conf(`last-good/server/${dir.replace(/[^A-Za-z0-9.-]+/g, '_')}/Caddyfile`)), 'nothing of the old door is kept');
  fs.rmSync(path.join(dir, 'start.sh')); fs.writeFileSync(path.join(dir, 'token'), ''); let f = check(); assert.deepEqual([f.found.length, f.fixed.length, f.left.length], [2, 2, 0]); assert.match(f.found.join(), /ضايع/); assert.ok(f.fixed.includes('رجّعت مفتاح نفق المواقع من آخر نسخة سليمة')); assert.equal(text(path.join(dir, 'start.sh')), '#!/bin/sh\n'); assert.ok(fs.statSync(path.join(dir, 'start.sh')).mode & 0o100, 'can be started again'); assert.equal(text(path.join(dir, 'token')), 'k');
  fs.rmSync(conf('last-good/server'), { recursive: true }); fs.writeFileSync(path.join(dir, 'token'), ''); f = check(); assert.deepEqual(f.fixed, []); assert.match(f.left[0], /ما في نسخة سليمة/); assert.equal(text(path.join(dir, 'token')), '', 'nothing better to put there'); assert.equal(text(path.join(dir, 'notes.txt')), 'mine');
  // the settings of the owner's door: a broken file means "closed", so it is put back like the others
  write(conf('owner-door.json'), '{"host":"server.example.com"}'); assert.deepEqual(F.checkConfig().found, []); fs.writeFileSync(conf('owner-door.json'), '{"ho'); f = F.checkConfig(); assert.deepEqual(f.fixed, ['رجّعت إعدادات باب الداشبورد من الإنترنت من آخر نسخة سليمة']); assert.equal(text(conf('owner-door.json')), '{"host":"server.example.com"}');
  const open = [path.join(dir, 'token'), path.join(dir, 'start.sh')]; open.forEach(x => fs.chmodSync(x, 0o755)); assert.equal(F.lockSecrets([...open, path.join(dir, 'nothing')]).fixed.length, 1); assert.deepEqual(open.map(x => fs.statSync(x).mode & 0o777), [0o700, 0o700]); assert.deepEqual(F.lockSecrets(open).fixed, []);

  // ---------- the small database: only put back at the start, when nobody has it open ----------
  assert.deepEqual(F.checkDatabase(false).found, []); const bytes = fs.readFileSync(conf('remote-metrics.db')); fs.writeFileSync(conf('remote-metrics.db'), Buffer.concat([bytes.subarray(0, 30), Buffer.alloc(bytes.length - 30, 7)]));
  assert.match(F.checkDatabase(false).left[0], /مع إعادة تشغيل/); f = F.checkDatabase(true); assert.deepEqual([f.fixed.length, f.left.length], [1, 0]); const again = new Database(conf('remote-metrics.db')); assert.equal((again.prepare('SELECT count(*) n FROM t').get() as any).n, 3); again.close();

  // ---------- cleaning ----------
  const C = await import('../../src/server/services/repair/clean'), { registerTrace } = await import('../../src/server/utils/projectEvents'), old = (p: string, days: number) => { const t = new Date(Date.now() - days * 86400e3); fs.utimesSync(p, t, t); return p; };
  const long = write(log('bot-out.log'), 'first line\n' + 'x'.repeat(99) + '\n' + ('y'.repeat(99) + '\n').repeat(30000)), inode = fs.statSync(long).ino;
  const part = old(write(log('bot-out__2026-12-10_00-00-00.log')), 13), ancient = old(write(log('bot-out__2026-11-01_00-00-00.log')), 52), nobody = old(write(log('gone-out.log')), 2), fresh = write(log('gone-error.log')), other = old(write(log('readme.txt')), 90);
  const daemon = ['2026-12-20', '2026-12-21', '2026-12-22'].map(d => write(path.join(phone.pm2, `pm2__${d}_00-00-00.log`))), pids = [write(path.join(phone.pm2, 'pids', 'bot-7.pid')), write(path.join(phone.pm2, 'pids', 'gone-3.pid'))];
  assert.ok(await C.cleanLogs(1) > 1.8e6);
  assert.equal(fs.statSync(long).ino, inode, 'its program keeps writing to the same file'); assert.ok(fs.statSync(long).size <= 1048576 && fs.statSync(long).size > 1e6); assert.match(text(long), /^y{99}\n/, 'begins with a whole line');
  assert.deepEqual([part, ancient, nobody, fresh, other, ...daemon, ...pids].map(there), [true, false, false, true, true, false, false, true, true, false]);

  write('.npm/_cacache/x'); write('.npm/_logs/x'); write('.npm/keep.json'); write('.cache/pip/x'); write('.cache/other/x'); write('.project-homes/bot/.npm/_cacache/x'); write('.project-homes/bot/session.json'); write('apps/bot/node_modules/x/_cacache/y');
  assert.ok(await C.cleanCaches() > 0); assert.deepEqual(['.npm/_cacache', '.npm/_logs', '.cache/pip', '.project-homes/bot/.npm/_cacache'].map(p => there(path.join(phone.root, p))), [false, false, false, false]);
  assert.ok(['.npm/keep.json', '.cache/other/x', '.project-homes/bot/session.json', 'apps/bot/node_modules/x/_cacache/y'].every(p => there(path.join(phone.root, p))));

  old(write(conf('guests/old.json.broken')), 40); write(conf('new.json.broken'));
  write('tmp/setup/a'); write('tmp/one.txt'); write('tmp/ssh-abc/agent'); write('tmp/proot-1-x/y'); write('apps/.stage-bot-0123456789ab/half'); await C.cleanTemp(1);
  assert.ok(['tmp/setup/a', 'tmp/one.txt'].every(p => there(path.join(phone.root, p))), 'nothing from today'); assert.deepEqual([there(conf('guests/old.json.broken')), there(conf('new.json.broken'))], [false, true]); assert.ok(!there(path.join(phone.apps, '.stage-bot-0123456789ab')), 'a half-made upload is a leftover at any age');
  await C.cleanTemp(0); assert.deepEqual(['tmp/setup', 'tmp/one.txt', 'tmp/ssh-abc/agent', 'tmp/proot-1-x/y'].map(p => there(path.join(phone.root, p))), [false, false, true, true]);

  // leftovers of projects that are gone. A kept version means the owner may still want it back: only mentioned
  let grants = ['ghost', 'bot', 'kept', 'files-only']; registerTrace({ key: 'people', label: 'x', count: n => grants.filter(g => g === n).length, remove: n => { grants = grants.filter(g => g !== n); }, names: () => grants });
  write('.project-homes/ghost/x'); write('.project-homes/kept/x'); write('.project-homes/files-only/x'); write('apps/files-only/index.js'); write('apps/.backups/kept@2026-12-01T00-00-00/index.js'); write('.project-homes/Not A Project/x');
  const gone = await C.cleanGone(); assert.deepEqual([gone.names, gone.versionsOnly, grants], [['ghost'], ['kept'], ['bot', 'kept', 'files-only']]);
  assert.deepEqual(['ghost', 'kept', 'files-only', 'bot', 'Not A Project'].map(n => there(path.join(phone.homes, n))), [false, true, true, true, true]); assert.ok(there(path.join(phone.apps, '.backups/kept@2026-12-01T00-00-00/index.js')));
  assert.deepEqual(pm2.calls, [], 'cleaning never touches a running program');
  console.log('self-repair files: ok');
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
