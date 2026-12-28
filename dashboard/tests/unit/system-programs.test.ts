// The programs the server itself runs on: nobody can stop, restart, delete or change them from the dashboard, whatever the address.
// Real requests against the gate, with a route behind it that writes down everything that got through.
import assert from 'assert/strict';
import fs from 'fs';
import http from 'http';
import path from 'path';
import express from 'express';
import { fakePhone, fakePm2, program } from './helpers/fake-pm2';

async function main() {
  const phone = fakePhone(); process.env.pm_id = '4';
  const module_ = { pmx_module: true, pm_cwd: '/root/.pm2/modules/x' };
  fakePm2([
    program(0, '@thechandanbhagat/pm2-notifier', module_), program(1, 'pm2-logrotate', module_), program(2, 'pm2-server-monit', module_), program(3, 'someones-helper', module_),
    program(4, 'dashboard', { pm_cwd: '/root/.ezpm2gui', pm_exec_path: '/usr/local/lib/node_modules/ezpm2gui/dist/server/index.js' }),
    program(5, 'pm2-auto-pull', module_), program(6, 'cloudflared', { pm_cwd: '/root/cloudflared', pm_exec_path: '/root/cloudflared/start.sh' }),
    program(7, 'wa-demo', { pm_cwd: path.join(phone.apps, 'wa-demo') }), program(8, 'cloudflared-notes', { pm_cwd: path.join(phone.apps, 'cloudflared-notes') }),
  ]);
  const { systemGuard, isSystemProgram, isSystemName, programsFor, scriptHitsSystem, startFileHitsSystem } = await import('../../src/server/utils/systemPrograms');
  const { pm2List } = await import('../../src/server/utils/pm2Control');

  const passed: string[] = [], app = express(); app.use(express.json()); app.use('/api', systemGuard());
  app.use('/api', (q, r) => { passed.push(`${q.method} ${decodeURIComponent(q.originalUrl)}`); r.json({ through: true }); });
  const server = http.createServer(app); await new Promise<void>(r => server.listen(0, '127.0.0.1', r)); const port = (server.address() as any).port;
  const ask = async (method: string, url: string, body?: object) => { const r = await fetch(`http://127.0.0.1:${port}/api${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: await r.json() as any }; };
  const refused = async (method: string, url: string, body?: object) => { const r = await ask(method, url, body); assert.equal(r.status, 403, `${method} ${url} ${JSON.stringify(body || '')} got ${r.status}`); assert.match(r.body.error, /مقفول/); };
  const allowed = async (method: string, url: string, body?: object) => { const r = await ask(method, url, body); assert.equal(r.status, 200, `${method} ${url} ${JSON.stringify(body || '')} got ${r.status}`); };
  const e = encodeURIComponent;
  try {
    // by number and by name, every action, also ones that do not exist yet
    for (const ref of [0, 1, 2, 3, 4, 5, 6, 'dashboard', 'cloudflared', 'pm2-logrotate', '@thechandanbhagat/pm2-notifier', 'someones-helper', '05', '4 '.trim()])
      for (const action of ['stop', 'restart', 'delete', 'start', 'reload', 'anything']) await refused('POST', `/process/${e(String(ref))}/${action}`);
    for (const ref of [4, 5, 'cloudflared']) { await refused('POST', `/cluster/${ref}/scale`, { instances: 0 }); await refused('POST', `/cluster/${ref}/reload`); await refused('POST', `/cluster/${ref}/exec-mode`, { mode: 'cluster' }); await refused('PUT', `/config/${ref}`, { max_memory_restart: '1M' }); }
    // words PM2 itself would understand as "several programs" or as a start file
    for (const ref of ['all', 'default', '/dash/', '/.*/', '/root/cloudflared/start.sh', 'json', '-1', '4,5', '1e0', '0x4', '', '  ']) if (ref.trim()) assert.equal((await ask('POST', `/process/${e(ref)}/stop`)).status, 404, ref);
    // PM2's helpers: looking is fine, changing is not
    await allowed('GET', '/modules'); await allowed('GET', '/modules/pm2-logrotate/config');
    await refused('POST', '/modules/install', { moduleName: 'pm2-logrotate' }); await refused('DELETE', '/modules/pm2-logrotate'); await refused('PUT', '/modules/pm2-logrotate/config', { config: {} });
    // new programs under a system name, or out of a system folder
    await refused('POST', '/deploy', { name: 'cloudflared', script: '/srv/x.js' }); await refused('POST', '/deploy', { name: 'mine', script: '/root/cloudflared/start.sh' }); await refused('POST', '/deploy', { name: 'mine', script: '/root/x/../cloudflared/start.sh' });
    await refused('PUT', '/config/7', { name: 'dashboard' }); await allowed('PUT', '/config/7', { name: 'wa-demo-2' }); await allowed('POST', '/deploy', { name: 'mine', script: '/srv/x.js' });
    // the start-file page used to be able to overwrite the dashboard's own start file
    for (const p of ['/root/.ezpm2gui/ecosystem.config.js', '/root/cloudflared/start.sh', '/root/cloudflared/x.js']) await refused('POST', '/deploy/generate-ecosystem', { path: p });
    await allowed('POST', '/deploy/generate-ecosystem', { path: path.join(phone.root, 'ecosystem.config.js') }); await allowed('POST', '/deploy/generate-ecosystem', {});
    // scheduled jobs
    const file = phone.write('jobs/night.sh', '#!/bin/sh\npm2 restart all\n'), fine = phone.write('jobs/fine.sh', '#!/bin/sh\npm2 restart wa-demo\n');
    await refused('POST', '/cron-jobs', { name: 'x', inlineScript: 'pm2 stop cloudflared' }); await refused('PUT', '/cron-jobs/1', { inlineScript: 'cd /; pm2 restart 4' }); await refused('POST', '/cron-jobs', { scriptPath: file }); await refused('POST', '/cron-jobs', { scriptPath: '/root/cloudflared/start.sh' });
    await allowed('POST', '/cron-jobs', { scriptPath: fine }); await allowed('POST', '/cron-jobs', { inlineScript: 'echo hello' });
    // projects and uploads that call themselves like a system program
    await refused('DELETE', '/projects/cloudflared', { confirm: 'cloudflared' }); await refused('POST', '/projects/dashboard/start'); await allowed('GET', '/projects/wa-demo'); await refused('POST', '/project-upload?name=Cloudflared'); await allowed('POST', '/project-upload?name=cloudflared-notes');
    await refused('POST', '/update/restart');
    // and the owner's own programs still work, also one whose name only looks similar
    passed.length = 0; for (const [ref, action] of [[7, 'stop'], ['wa-demo', 'restart'], [8, 'delete'], ['cloudflared-notes', 'stop']]) await allowed('POST', `/process/${ref}/${action}`);
    assert.deepEqual(passed, ['POST /api/process/7/stop', 'POST /api/process/wa-demo/restart', 'POST /api/process/8/delete', 'POST /api/process/cloudflared-notes/stop']);
    // when PM2 cannot be asked, nothing goes through
    const blind = express(); blind.use(express.json()); blind.use('/api', systemGuard(async () => { throw new Error('PM2 is away'); })); blind.use((_q, r) => { r.json({ through: true }); });
    const s2 = http.createServer(blind); await new Promise<void>(r => s2.listen(0, '127.0.0.1', r)); assert.equal((await fetch(`http://127.0.0.1:${(s2.address() as any).port}/api/process/7/stop`, { method: 'POST' })).status, 503); s2.close();
  } finally { server.close(); }

  const list = await pm2List();
  assert.deepEqual(list.filter(p => !isSystemProgram(p)).map(p => p.name), ['wa-demo', 'cloudflared-notes']);
  assert.equal(isSystemProgram(program(4, 'renamed-panel')), true, 'the dashboard itself counts, whatever it is called'); assert.equal(isSystemName('constructor'), false); assert.equal(isSystemName('Cloudflared'), false); assert.equal(isSystemName('caddy'), false, 'the old door is gone, its name is an ordinary one');
  assert.deepEqual((await programsFor('all')).length, 0);
  for (const bad of ['pm2 kill', 'pm2 stop all', 'pm2  restart "cloudflared"', "x=1; pm2 delete 'dashboard' --silent", '/usr/local/bin/pm2 reload 6', 'pm2 update', 'pm2 resurrect', 'pm2 restart /.*/', 'echo a && pm2 -s stop 5', 'pm2 flush all', 'pm2 uninstall pm2-logrotate', 'os.system("pm2 stop cloudflared")', "execFile('pm2', ['restart', 'cloudflared'])", 'exec(`pm2 delete 4`)']) assert.equal(scriptHitsSystem(bad, list), true, bad);
  for (const good of ['pm2 restart wa-demo', 'pm2 list', 'pm2 logs cloudflared --lines 5', 'echo "stop all"', 'node backup.js', 'pm2 restart 7', 'pm2 save', 'os.system("pm2 stop wa-demo")', "spawn('pm2', ['restart', 'wa-demo'])"]) assert.equal(scriptHitsSystem(good, list), false, good);
  // a project's own start file must not carry a program that is called like one of the server's
  const eco = (name: string, text: string) => startFileHitsSystem(phone.write(`apps/eco/${name}`, text));
  assert.equal(eco('ecosystem.config.js', "module.exports={apps:[{name:'web',script:'a.js'},{ name : \"cloudflared\", script: 'b.js'}]}"), true); assert.equal(eco('ecosystem.json', '{"apps":[{"name":"dashboard"}]}'), true); assert.equal(eco('e.yml', 'apps:\n  - name: cloudflared\n'), true);
  assert.equal(eco('ecosystem.config.cjs', "module.exports={apps:[{name:'cloudflared-notes'}], filename:'cloudflared'}"), false); assert.equal(eco('index.js', "const name='cloudflared'"), false); assert.equal(startFileHitsSystem('/nowhere/ecosystem.config.js'), false);
  // a job that was saved before all this is refused when it would start
  phone.write(path.join(phone.config, 'cron-jobs.json'), JSON.stringify([{ id: 'old', name: 'old', enabled: false, scriptMode: 'inline', scriptType: 'shell', cronExpression: '0 4 * * *', inlineScript: 'pm2 restart all' }]));
  const Cron = (await import('../../src/server/services/CronJobService')).default; await assert.rejects(Cron.startCronJob('old'), /مقفول/);
  assert.ok(!fs.existsSync(path.join(phone.root, 'ecosystem.config.js')));
  console.log('system programs: ok');
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
