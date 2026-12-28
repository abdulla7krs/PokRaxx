// "Start from a folder": the file is found by looking, libraries are really installed (on Linux this never worked for Node), a program
// that is there already is not replaced, and what was started comes back after a reboot. And the start file for another server.
import assert from 'assert/strict';
import fs from 'fs';
import http from 'http';
import path from 'path';
import express from 'express';
import { fakePhone, fakePm2, program } from './helpers/fake-pm2';

async function main() {
  const phone = fakePhone(); process.env.pm_id = '1';
  const system = phone.write('cloudflared/start.sh', '#!/bin/sh\n'), pm2 = fakePm2([
    program(1, 'dashboard', { pm_cwd: '/x' }), program(2, 'cloudflared', { pm_cwd: path.dirname(system), pm_exec_path: system }), program(3, 'taken', { pm_exec_path: '/srv/taken.js', pm_cwd: '/srv', exec_interpreter: 'node', env: { MINE: 'yes', PATH: process.env.PATH, EZPM2GUI_SECRET: 'never' } }),
    program(4, 'boxed', { pm_exec_path: '/root/.ezpm2gui/ezrun-client.sh', args: ['boxed', 'run'], exec_interpreter: 'bash', max_memory_restart: 268435456 }), program(5, 'off', { status: 'stopped', pm_exec_path: '/srv/off.py', pm_cwd: '/srv', exec_interpreter: 'python3' }), program(6, 'cron-1', { pm_exec_path: '/x.sh' }),
  ]);
  phone.write('apps/boxed/.ezpanel-start', 'node index.js\n'); phone.write('config/isolated.json', '{"boxed":true}');
  const { systemGuard } = await import('../../src/server/utils/systemPrograms'), router = (await import('../../src/server/routes/deployApplication')).default;
  const app = express(); app.use(express.json()); app.use('/api', systemGuard()); app.use('/api/deploy', router); const server = http.createServer(app); await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const ask = async (method: string, url: string, body?: object) => { const r = await fetch(`http://127.0.0.1:${(server.address() as any).port}/api/deploy${url}`, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: await r.json() as any }; };
  const run = async (body: object) => { const r = await ask('POST', '', body); assert.equal(r.status, 200, JSON.stringify(r.body)); let log: string[] = []; for (let i = 0; i < 400; i++) { const j = (await ask('GET', `/jobs/${r.body.id}?from=${log.length}`)).body; log.push(...j.log); if (j.status !== 'running') return { ...j, log }; await new Promise(x => setTimeout(x, 200)); } throw new Error('never ended'); };
  let started: any; pm2.onStart = (_p, o) => { started = o; };

  // looking for the file
  const script = phone.write('tools/web/server.js', '//'); phone.write('tools/web/notes.txt'); phone.write('tools/web/.env', 'SECRET=1'); phone.write('tools/web/node_modules/x/a.js');
  let r = await ask('GET', '/browse?path=tools/web'); assert.deepEqual([r.body.dirs, r.body.files, r.body.parent], [[], ['server.js'], path.join(phone.root, 'tools')]); assert.ok((await ask('GET', '/browse')).body.dirs.includes('tools')); assert.equal((await ask('GET', '/browse?path=/nowhere')).status, 404); assert.equal((await ask('GET', `/browse?path=${script}`)).status, 404);

  // what is refused, before anything happens
  for (const [body, status, why] of [
    [{ name: 'a b', script }, 400, /الاسم/], [{ name: '', script }, 400, /الاسم/], [{ name: 'x', script: '/nowhere.js' }, 400, /ما لقيت الملف/], [{ name: 'x' }, 400, /ما لقيت الملف/], [{ name: 'taken', script }, 409, /بنفس الاسم/], [{ name: 'x', script, port: '70000' }, 400, /المنفذ/], [{ name: 'x', script, maxMemory: 'lots' }, 400, /الرام/],
    [{ name: 'x', script: 'cloudflared/start.sh' }, 403, /مقفول/], [{ name: 'cloudflared', script }, 403, /مقفول/], [{ name: 'x', script: phone.write('apps/mine/index.js') }, 409, /صفحة المشروع/],
  ] as [object, number, RegExp][]) { r = await ask('POST', '', body); assert.equal(r.status, status, JSON.stringify(body)); assert.match(r.body.error, why); }
  assert.equal(pm2.calls.filter(c => c.startsWith('start')).length, 0);

  // a Node program with a library: installed for real, without the network
  phone.write('tools/lib/package.json', '{"name":"lib","version":"1.0.0","main":"i.js"}'); phone.write('tools/lib/i.js', ''); phone.write('tools/web/package.json', '{"name":"web","dependencies":{"lib":"file:../lib"}}');
  assert.equal((await ask('GET', '/browse?path=tools/web')).body.missing, 1); let j = await run({ name: 'web', script, port: 8088, env: { A: 1, 'bad key': 2 }, args: '--fast now', maxMemory: '256M' });
  assert.equal(j.status, 'done', j.log.join('\n')); assert.ok(fs.existsSync(path.join(phone.root, 'tools/web/node_modules/lib/package.json'))); assert.deepEqual([started.env.A, started.env.PORT, started.env['bad key'], started.env.pm_id], ['1', '8088', undefined, undefined]); assert.deepEqual(started.args, ['--fast', 'now']); assert.equal(started.interpreter, 'node'); assert.equal(started.cwd, path.dirname(script)); assert.equal(started.max_memory_restart, '256M');
  assert.ok(fs.readFileSync(path.join(phone.pm2, 'dump.pm2'), 'utf8').includes('"web"'), 'it is in the list PM2 starts after a reboot');
  // Python uses the folder's own libraries when it has them; without the tick nothing is installed
  const py = phone.write('tools/py/app.py', ''); await run({ name: 'py', script: py, install: false }); assert.equal(started.interpreter, 'python3'); const venv = phone.write('tools/py/venv/bin/python', ''); await run({ name: 'py2', script: py, install: false }); assert.equal(started.interpreter, venv);
  // it falls over at once: said, with its own last words
  pm2.onStart = p => { p.pm2_env.status = 'errored'; p.pm2_env.pm_err_log_path = phone.write('.pm2/logs/bad-error.log', 'Error: no token\n'); }; j = await run({ name: 'bad', script: py, install: false }); assert.equal(j.status, 'failed'); assert.ok(j.log.includes('Error: no token')); assert.match(j.log[j.log.length - 1], /وطاح/);
  // the libraries do not install: it is not started
  pm2.calls.length = 0; phone.write('tools/broken/package.json', '{"dependencies":{"nothing":"file:../nothing-here"}}'); j = await run({ name: 'broken', script: phone.write('tools/broken/a.js', '') }); assert.equal(j.status, 'failed'); assert.ok(!pm2.calls.some(c => c.startsWith('start')));
  assert.equal((await ask('GET', '/jobs/unknown')).status, 404);

  // the start file for another server
  const load = (text: string) => { const m: any = { exports: {} }; new Function('module', text)(m); return Object.fromEntries(m.exports.apps.map((a: any) => [a.name, a])); };
  const text = (await ask('GET', '/generate-ecosystem-preview')).body.content, apps: any = load(text); assert.ok(!('dashboard' in apps) && !('cloudflared' in apps) && !('cron-1' in apps)); assert.ok(!text.includes('never') && !text.includes('ezrun'));
  assert.deepEqual(apps.taken.env, { MINE: 'yes' }); assert.deepEqual([apps.boxed.script, apps.boxed.args, apps.boxed.cwd, apps.boxed.max_memory_restart], ['bash', ['-c', 'exec node index.js'], path.join(phone.apps, 'boxed'), 268435456]); assert.equal(apps.off.interpreter, 'python3'); assert.ok(!('off' in load((await ask('GET', '/generate-ecosystem-preview?all=0')).body.content)));
  r = await ask('POST', '/generate-ecosystem', {}); assert.equal(r.body.path, path.join(phone.root, 'ecosystem.config.js')); assert.equal(fs.statSync(r.body.path).mode & 0o777, 0o600); assert.equal((await ask('POST', '/generate-ecosystem', { path: '/nowhere/ecosystem.config.js' })).status, 400); phone.write('other.js', 'mine'); assert.equal((await ask('POST', '/generate-ecosystem', { path: 'other.js' })).status, 409);
  server.close(); console.log('start from a folder and start file: ok');
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
