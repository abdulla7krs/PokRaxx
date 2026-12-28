// Deleting a project: every trace of it goes, nothing of its neighbours with similar names, and what could not be removed is told.
// Everything happens in a throw-away folder with invented projects and a PM2 that only exists in memory.
import assert from 'assert/strict';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fakePhone, fakePm2, program } from './helpers/fake-pm2';

const all = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(x => (x.isDirectory() ? [path.join(d, x.name), ...all(path.join(d, x.name))] : [path.join(d, x.name)]));
const pause = (ms: number) => new Promise(r => setTimeout(r, ms));

async function main() {
  const phone = fakePhone(), { write } = phone, log = (n: string) => path.join(phone.pm2, 'logs', n);
  const child = spawn('sleep', ['300'], { stdio: 'ignore' }); let ended = false; child.once('exit', () => { ended = true; }); // stands for the running project
  const env = (name: string, extra: object = {}) => {
    const file = name.replace(/_/g, '-');
    return { pm_cwd: phone.config, pm_exec_path: '/srv/run.sh', pm_out_log_path: log(`${file}-out.log`), pm_err_log_path: log(`${file}-error.log`), pm_pid_path: path.join(phone.pm2, 'pids', `${file}-1.pid`), ...extra };
  };
  const pm2 = fakePm2([
    program(5, 'cloudflared', { pm_cwd: '/srv/cloudflared' }), program(7, 'bot', env('bot'), child.pid), program(8, 'bot-2', env('bot-2')), program(9, 'bot-server', env('bot-server')),
    program(10, 'worker-of-bot', env('worker-of-bot', { pm_cwd: path.join(phone.apps, 'bot', 'worker') })), // a second program started out of its folder
  ]);

  // the project
  write('apps/bot/index.js'); write('apps/bot/worker/w.js'); write('apps/bot/auth_info/creds.json');
  write('apps/bot/.env', 'SUPABASE_URL=https://x.supabase.co\nR2_BUCKET=b\nDISCORD_TOKEN=\nPORT=5999\n');
  for (let i = 0; i < 60; i++) write(`apps/bot/node_modules/m${i % 7}/f${i}.js`);
  write('apps/.backups/bot@2026-12-01T00-00-00/index.js'); write('apps/.backups/bot@2026-12-02T00-00-00/index.js'); write('apps/.backups/.pending-bot.json', '{}'); write('apps/.stage-bot-0123456789ab/x');
  write('.project-homes/bot/.npm/x'); write('.project-homes/bot/.tmp/y'); write('tmp/export-bot-123.zip');
  for (const f of ['bot-out.log', 'bot-error.log', 'bot-out__2026-12-20_00-00-00.log', 'bot-out__2026-12-19_00-00-00.log.gz', 'worker-of-bot-out.log']) write(log(f));
  write(path.join(phone.pm2, 'pids', 'bot-1.pid'), '1');
  // neighbours whose names begin the same way
  const keep = [
    write('apps/bot-2/index.js'), write('apps/bot-server/index.js'), write('apps/.backups/bot-2@2026-12-01T00-00-00/index.js'), write('apps/.backups/.pending-bot-2.json', '{}'), write('apps/.stage-bot-2-0123456789ab/x'),
    write('.project-homes/bot-2/.npm/x'), write('tmp/export-bot-2-123.zip'), write(log('bot-2-out.log')), write(log('bot-server-out.log')), write(log('bot-2-out__2026-12-20_00-00-00.log')),
    write(path.join(phone.pm2, 'pids', 'bot-2-1.pid'), '1'), write('apps/shared.txt'),
  ];
  const saved = JSON.stringify(pm2.list.map(p => ({ ...p.pm2_env, name: p.name }))); write('.pm2/dump.pm2', saved); write('.pm2/dump.pm2.bak', saved);

  const { registerTrace } = await import('../../src/server/utils/projectEvents');
  const store: Record<string, string[]> = { people: ['bot', 'bot-2', 'bot'], rules: ['bot-server', 'bot'] };
  for (const [key, label] of [['people', 'صلاحيات الناس عليه'], ['rules', 'تنبيهاته']]) registerTrace({ key, label, count: n => store[key].filter(x => x === n).length, remove: n => { store[key] = store[key].filter(x => x !== n); } });
  const R = await import('../../src/server/services/projectRemoval');

  // ---------- the warning ----------
  let plan = await R.removalPlan('bot');
  for (let i = 0; i < 40 && !plan.measured; i++) { await pause(100); plan = await R.removalPlan('bot'); }
  assert.deepEqual(plan.items.map(i => [i.key, i.count]), [['process', 2], ['folder', 1], ['versions', 4], ['home', 1], ['logs', 6], ['temp', 1], ['people', 2], ['rules', 1]]);
  assert.ok(plan.measured && plan.total > 0); assert.deepEqual(plan.programs, ['bot', 'worker-of-bot']); assert.equal(plan.blocked, null);
  const told = plan.kept.join('\n');
  assert.match(told, /Supabase/); assert.match(told, /R2/); assert.match(told, /الواتساب/); assert.doesNotMatch(told, /ديسكورد/, 'an empty key means nothing');
  assert.doesNotMatch(JSON.stringify(plan), /x\.supabase\.co/, 'no value from .env is shown');
  await assert.rejects(R.removalPlan('nobody'), { status: 404 }); await assert.rejects(R.removalPlan('../bot'), { status: 400 }); await assert.rejects(R.removalPlan('cloudflared'), { status: 403 });
  // refused while something is going on with it, and never for a system program
  let busy: string | null = 'الرفع شغّال'; R.registerBlocker(n => (n === 'bot' ? busy : null));
  assert.equal((await R.removalPlan('bot')).blocked, busy); assert.throws(() => R.startRemoval('bot'), { status: 409 }); assert.throws(() => R.startRemoval('dashboard'), { status: 403 }); busy = null;
  assert.equal(pm2.calls.length, 0, 'looking and refusing change nothing');

  // ---------- doing it ----------
  const job = await new Promise<any>(done => { R.startRemoval('bot', done); });
  assert.equal(job.status, 'done', JSON.stringify(job)); assert.equal(R.removalJob(job.id)?.status, 'done'); assert.equal(job.step, R.STEPS.length - 1);
  assert.deepEqual(job.result.left, []); assert.ok(job.result.removed.includes('صلاحيات الناس عليه') && job.result.freed > 0);
  await pause(100); assert.ok(ended, 'what it had started was ended as well');
  assert.deepEqual(pm2.list.map(p => p.name), ['cloudflared', 'bot-2', 'bot-server']); assert.deepEqual(pm2.calls.slice(0, 2), ['stop 7', 'stop 10']);
  for (const f of ['dump.pm2', 'dump.pm2.bak']) assert.doesNotMatch(fs.readFileSync(path.join(phone.pm2, f), 'utf8'), /"bot"|worker-of-bot/, `${f} would start it again after a reboot`);
  const rest = all(phone.root).map(f => path.relative(phone.root, f)); assert.deepEqual(rest.filter(f => /(^|[^a-z])bot(?!-2|-server)/.test(f)), []);
  for (const f of keep) assert.ok(fs.existsSync(f), `${f} belongs to a neighbour`);
  assert.deepEqual(store, { people: ['bot-2'], rules: ['bot-server'] }); assert.ok(!fs.existsSync(path.join(phone.apps, '.trash')));

  // ---------- something that does not go: it says so instead of saying that it worked ----------
  registerTrace({ key: 'stuck', label: 'سجل ما ينمسح', count: n => (n === 'bot-2' ? 1 : 0), remove: () => { throw new Error('read-only'); } });
  const half = await R.removeProject('bot-2'); assert.equal(half.ok, false); assert.deepEqual(half.left, ['سجل ما ينمسح']); assert.ok(!fs.existsSync(path.join(phone.apps, 'bot-2')));

  // ---------- it cannot even be stopped: no file is touched, and the entry stays ----------
  pm2.fail = ['stop 9']; const stuck = await new Promise<any>(done => { R.startRemoval('bot-server', done); }); pm2.fail = [];
  assert.equal(stuck.status, 'failed'); assert.ok(stuck.error); assert.equal(stuck.result, undefined); assert.ok(fs.existsSync(path.join(phone.apps, 'bot-server', 'index.js'))); assert.ok(pm2.list.some(p => p.name === 'bot-server'));

  // ---------- cut off by a restart in the middle: the next start finishes it ----------
  write('apps/.trash/left-over@2026-12-23T00-00-00/0/index.js'); store.people.push('left-over'); await R.finishRemovals();
  assert.ok(!fs.existsSync(path.join(phone.apps, '.trash'))); assert.ok(!store.people.includes('left-over'));
  // but a new project that got the same name since then is left alone
  write('apps/again/index.js'); store.people.push('again'); write('apps/.trash/again@2026-12-23T00-00-00/0/old.js'); await R.finishRemovals();
  assert.ok(fs.existsSync(path.join(phone.apps, 'again', 'index.js'))); assert.ok(store.people.includes('again')); assert.ok(!fs.existsSync(path.join(phone.apps, '.trash')));

  // ---------- which project does a program belong to? ----------
  assert.equal(R.projectOf(program(1, 'again')), 'again'); assert.equal(R.projectOf(program(1, 'x', { pm_cwd: path.join(phone.apps, 'again', 'sub') })), 'again');
  assert.equal(R.projectOf(program(1, 'x', { pm_cwd: '/srv/tool', pm_exec_path: '/srv/tool/a.js' })), null); assert.equal(R.projectOf(program(1, 'x', { pm_cwd: phone.apps })), null);

  // ---------- folders that hold everybody's things are never a target (only the question is asked here, nothing is deleted) ----------
  const { isProtected } = await import('../../src/server/utils/diskUse');
  for (const p of [phone.root, phone.apps, path.join(phone.apps, '.backups'), phone.homes, phone.config, phone.pm2, phone.tmp, path.dirname(phone.root), path.join(phone.apps, 'again', '..')]) assert.equal(isProtected(p), true, p);
  for (const p of [path.join(phone.apps, 'again'), path.join(phone.apps, '.trash', 'x@1'), path.join(phone.homes, 'again')]) assert.equal(isProtected(p), false, p);
  console.log('project removal: ok');
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
