// Scheduled jobs: the time is the phone's, nothing runs just because it was saved, every run is written down, and nothing is left behind.
import assert from 'assert/strict';
import fs from 'fs';
import http from 'http';
import path from 'path';
import express from 'express';
import { fakePhone, fakePm2, program } from './helpers/fake-pm2';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const until = async (f: () => boolean, what: string) => { for (let i = 0; i < 100; i++) { if (f()) return; await wait(100); } assert.fail(`never: ${what}`); };

async function main() {
  process.env.TZ = 'Asia/Muscat'; // the phone's clock in this test
  const phone = fakePhone(), pm2 = fakePm2([program(1, 'cloudflared', { pm_cwd: '/root/cloudflared' }), program(2, 'wa-demo')]);
  const { CronJobService } = await import('../../src/server/services/CronJobService'), jobs = new CronJobService();
  const finish = (p: any, code: number, text = '') => { fs.appendFileSync(p.pm2_env.output, text); p.pm2_env.status = 'stopped'; p.pm2_env.exit_code = code; };
  const draft = (x: object = {}) => ({ name: 'نسخة الليل', scriptType: 'shell' as const, scriptMode: 'inline' as const, scriptPath: '', inlineScript: 'echo hello', cronExpression: '0 9 * * *', enabled: true, ...x });
  const nine = Date.UTC(2027, 0, 5, 5, 0, 0); // 9:00 in Muscat

  // 1. the time is meant as the phone shows it
  const v = jobs.validate('0 9 * * *'); assert.equal(v.zone, 'Asia/Muscat'); assert.equal(v.nextRun!.getUTCHours(), 5, '9 in the morning in Muscat is 5 in UTC'); assert.equal(v.next!.length, 3);
  for (const bad of ['61 * * * *', '* * * *', '* * * * * *', 'hello', '@daily', '0 0 31 2 *']) assert.equal(jobs.validate(bad).valid, false, bad);

  // 2. saving does not run it, and mistakes are refused
  const job = await jobs.createCronJob(draft()); assert.deepEqual(pm2.calls, [], 'saved, not started');
  for (const [bad, why] of [[{ name: ' ' }, /الاسم/], [{ cronExpression: '99 * * * *' }, /الموعد/], [{ inlineScript: ' ' }, /السكربت/], [{ scriptMode: 'file', scriptPath: '/nowhere/x.sh' }, /ما لقيت ملف/], [{ cwd: '/nowhere' }, /ما لقيت المجلد/]] as [object, RegExp][]) await assert.rejects(jobs.createCronJob(draft(bad)), why);
  assert.equal(jobs.getCronJobs().length, 1);

  // 3. it starts at its minute, once, and not a minute before
  (jobs as any).last = nine - 90e3; const file = path.join(phone.config, 'cron-jobs.json'), set = (x: object) => fs.writeFileSync(file, JSON.stringify(jobs.getCronJobs().map(c => (c.id === job.id ? { ...c, ...x } : c))));
  set({ updatedAt: new Date(nine - 86400e3).toISOString() });
  await jobs.tick(nine - 5e3); assert.deepEqual(pm2.calls, [], 'a few seconds early');
  let opts: any; pm2.onStart = (_p, o) => { opts = o; };
  await jobs.tick(nine + 2e3); assert.deepEqual(pm2.calls, [`start cron-${job.id}`]); await jobs.tick(nine + 7e3); await jobs.tick(nine + 62e3); assert.equal(pm2.calls.length, 1, 'only once');
  assert.equal(opts.interpreter, 'bash'); assert.equal(opts.autorestart, false); assert.equal(opts.cron_restart, undefined, 'PM2 has no schedule of its own'); assert.equal(opts.env.TZ, 'Asia/Muscat'); assert.equal(opts.cwd, phone.root); assert.equal(fs.readFileSync(opts.script, 'utf8'), 'echo hello');
  const mine = () => pm2.list.find(p => p.name === `cron-${job.id}`), st = async () => (await jobs.getCronJobsStatus()).find(s => s.config.id === job.id)!;
  assert.equal((await st()).isRunning, true); await assert.rejects(jobs.startCronJob(job.id), /شغّالة الحين/);

  // 4. how it ended is written down, its entry leaves the list, and what it wrote can be read
  finish(mine(), 0, 'first run\n'); await until(() => !mine(), 'the finished run left the list');
  let s = await st(); assert.equal(s.isRunning, false); assert.equal(s.runs[0].code, 0); assert.equal(s.runs[0].by, 'time'); assert.ok(s.runs[0].took! >= 0); assert.equal(jobs.log(job.id), 'first run\n'); assert.ok(s.nextExecution);
  await jobs.startCronJob(job.id); finish(mine(), 3, 'second run fails\n'); await until(() => !mine(), 'the second run left the list');
  s = await st(); assert.deepEqual(s.runs.map(r => [r.by, r.code]), [['hand', 3], ['time', 0]]); assert.equal(jobs.log(job.id), 'second run fails\n', 'only the lines of the last run');
  fs.writeFileSync(opts.output, 'cut\n'); assert.equal(jobs.log(job.id), 'cut\n', 'the log was cut by logrotate');

  // 5. stopping ends this run only; switched off means it does not start
  await jobs.startCronJob(job.id); await jobs.stopCronJob(job.id); assert.equal(mine(), undefined); s = await st(); assert.equal(s.runs[0].stopped, true); assert.ok(s.nextExecution, 'the next time stands');
  await jobs.toggleCronJob(job.id); set({ updatedAt: new Date(nine - 86400e3).toISOString() }); pm2.calls.length = 0; (jobs as any).last = nine + 86400e3 - 90e3; await jobs.tick(nine + 86400e3 + 1e3); assert.deepEqual(pm2.calls, []); assert.equal((await st()).nextExecution, undefined);

  // 6. the dashboard was away for a moment: made up for, but not when it is long ago or already done
  const fresh = new CronJobService(); await jobs.toggleCronJob(job.id); set({ updatedAt: new Date(nine - 86400e3).toISOString() });
  (fresh as any).last = nine + 2 * 86400e3 - 60e3; await fresh.tick(nine + 2 * 86400e3 + 4 * 60e3); assert.deepEqual(pm2.calls, [`start cron-${job.id}`], 'four minutes late'); finish(mine(), 0); await until(() => !mine(), 'done');
  pm2.calls.length = 0; const again = new CronJobService(); (again as any).last = Date.now() - 10 * 60e3; fs.writeFileSync(path.join(phone.config, 'cron-runs.json'), JSON.stringify({ [job.id]: [{ at: nine + 3 * 86400e3 + 1e3, by: 'time', from: 0, took: 5, code: 0 }] })); (again as any).last = nine + 3 * 86400e3 - 60e3; await again.tick(nine + 3 * 86400e3 + 3 * 60e3); assert.deepEqual(pm2.calls, [], 'it ran already before the dashboard restarted');

  // 7. not during self-repair, but right after it
  const busy = await import('../../src/server/utils/serverBusy'); (again as any).last = nine + 4 * 86400e3 - 60e3; busy.setRepairing(true); await again.tick(nine + 4 * 86400e3 + 1e3); assert.deepEqual(pm2.calls, []); busy.setRepairing(false); await again.tick(nine + 4 * 86400e3 + 5 * 60e3); assert.deepEqual(pm2.calls, [`start cron-${job.id}`]); finish(mine(), 0); await until(() => !mine(), 'done');

  // 8. a file, its arguments, its own environment and folder; the file must not touch the server's own programs
  const script = phone.write('jobs/a.py', 'print(1)'), f = await jobs.createCronJob(draft({ name: 'ملف', scriptType: 'python', scriptMode: 'file', scriptPath: 'jobs/a.py', args: ['x', 'y z'], env: { A: '1', TZ: 'UTC' } })); await jobs.startCronJob(f.id);
  assert.equal(opts.script, script); assert.deepEqual(opts.args, ['x', 'y z']); assert.equal(opts.env.A, '1'); assert.equal(opts.env.TZ, 'UTC', 'what the owner wrote wins'); assert.equal(opts.cwd, path.dirname(script)); assert.match(opts.interpreter, /^python3?$/);
  fs.writeFileSync(script, 'import os; os.system("pm2 stop cloudflared")'); finish(pm2.list.find(p => p.name === `cron-${f.id}`), 0); await until(() => !pm2.list.some(p => p.name === `cron-${f.id}`), 'done'); await assert.rejects(jobs.startCronJob(f.id), /مقفول/, 'the file was changed later');
  // PM2 refuses to start it: said, not hidden
  pm2.fail.push(`start cron-${job.id}`); await assert.rejects(jobs.startCronJob(job.id)); assert.equal((await st()).runs[0].took !== undefined, true); pm2.fail.length = 0;

  // 9. deleting takes everything along
  await jobs.startCronJob(job.id); const inline = path.join(phone.config, 'cron-scripts', `${job.id}.sh`); assert.ok(fs.existsSync(inline)); await jobs.deleteCronJob(job.id);
  assert.ok(!fs.existsSync(inline)); assert.ok(!fs.existsSync(path.join(phone.pm2, 'logs', `cron-${job.id}.log`))); assert.equal(mine(), undefined); assert.ok(!fs.readFileSync(path.join(phone.config, 'cron-runs.json'), 'utf8').includes(job.id)); assert.deepEqual(jobs.getCronJobs().map(c => c.id), [f.id]);

  // 10. the addresses the page uses
  const app = express(); app.use(express.json()); app.use('/api/cron-jobs', (await import('../../src/server/routes/cronJobs')).default); const server = http.createServer(app); await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const ask = async (method: string, url: string, body?: object) => { const r = await fetch(`http://127.0.0.1:${(server.address() as any).port}/api/cron-jobs${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: await r.json() as any }; };
  assert.equal((await ask('GET', '/status')).body.zone, 'Asia/Muscat'); assert.equal((await ask('POST', '/validate', { expression: '*/5 * * * *' })).body.data.next.length, 3); assert.equal((await ask('POST', '/', { name: '' })).status, 400);
  const made = (await ask('POST', '/', { name: 'web', scriptType: 'node', inlineScript: 'console.log(1)', cronExpression: '*/5 * * * *', id: 'mine', createdAt: 'x' })).body.data; assert.notEqual(made.id, 'mine', 'the server gives the number'); assert.equal((await ask('PUT', `/${made.id}`, { id: 'other', name: 'web 2' })).body.data.id, made.id);
  assert.equal((await ask('GET', `/${made.id}/log`)).body.data, ''); assert.equal((await ask('DELETE', `/${made.id}`)).status, 200); assert.equal((await ask('DELETE', `/${made.id}`)).status, 400); server.close();
  console.log('scheduled jobs: ok');
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
