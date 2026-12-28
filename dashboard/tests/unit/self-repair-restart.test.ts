// The quick restart: the old copy is really gone before the new one begins, "back" means that it works again, and at most two tries.
// PM2 is a stand-in; the programs are real ones, started and ended by this test alone.
import assert from 'assert/strict';
import { ChildProcess, spawn } from 'child_process';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fakePhone, fakePm2, program } from './helpers/fake-pm2';

async function main() {
  const phone = fakePhone(); Object.assign(process.env, { EZ_REPAIR_START_MS: '5000', EZ_REPAIR_QUIET_MS: '1800', EZ_REPAIR_SETTLE_MS: '400', EZ_REPAIR_WORD_MS: '4000' });
  const running: ChildProcess[] = [], log = (n: string) => path.join(phone.pm2, 'logs', `${n}-out.log`), alive = (c: ChildProcess) => c.exitCode === null && c.signalCode === null;
  // what "npm start" would run, per start: the program text, or null for one that ends at once
  const start = (name: string, code: string): ChildProcess => { const out = fs.openSync(log(name), 'a'), c = spawn(process.execPath, ['-e', code], { stdio: ['ignore', out, out], cwd: phone.write(`apps/${name}/x`).replace(/\/x$/, '') }); fs.closeSync(out); running.push(c); return c; };
  const make = (id: number, name: string, code: string, env: object = {}) => { const p: any = program(id, name, { pm_out_log_path: log(name), pm_err_log_path: log(name), ...env }); p.child = start(name, code); p.pid = p.child.pid; return p; };
  const STAY = 'setInterval(()=>{},1e6);', port = 20000 + process.pid % 20000;
  const pm2 = fakePm2(); let next: (p: any) => string = () => STAY, overlap = 0, starts = 0;
  // like the real one: stop only asks, and does not wait for a program that takes its time; and it starts a fallen one again
  pm2.onStop = p => { try { p.child.kill('SIGTERM'); } catch { /* gone */ } };
  pm2.onRestart = p => { starts++; if (alive(p.child)) overlap++; p.child = start(p.name, next(p)); p.pid = p.child.pid; p.child.once('exit', () => { if (p.pm2_env.status === 'online') { p.pm2_env.status = 'waiting restart'; p.pm2_env.restart_time++; p.pid = 0; } }); };
  const { quickRestart } = await import('../../src/server/services/repair/quickRestart'); const run = async (p: any, code: (p: any) => string, o = {}) => { pm2.list.push(p); next = code; starts = 0; overlap = 0; await new Promise(r => setTimeout(r, 150)); return quickRestart(p, o); };
  const guard = setTimeout(() => { console.error('took too long'); process.exit(1); }, 90000);
  process.on('exit', () => running.filter(alive).forEach(c => c.kill('SIGKILL')));

  // says when it is connected, and takes its time to end
  let seen = 0; let r = await run(make(1, 'slow-end', `process.on('SIGTERM',()=>setTimeout(()=>process.exit(0),600));${STAY}`), () => `setTimeout(()=>console.log('logged in as x'),500);${STAY}`, { onDown: (t: number) => { seen = t; } });
  assert.deepEqual([r.ok, r.tries, starts, overlap], [true, 1, 1, 0]); assert.ok(r.downMs > 900 && r.downMs < 3000, `away ${r.downMs} ms`); assert.ok(Math.abs(Date.now() - seen) < 5000, 'written down when it went away');
  // never says anything: counts from its start
  r = await run(make(2, 'silent', STAY), () => STAY); assert.deepEqual([r.ok, r.tries, overlap], [true, 1, 0]); assert.ok(r.downMs < 900, `away ${r.downMs} ms`);
  // "connected to WA" is said before WhatsApp has accepted the login, an error is not a connection
  r = await run(make(3, 'talks', STAY), () => `console.log('connected to WA');console.log('error: not connected');setTimeout(()=>console.log('opened connection to WA'),1000);${STAY}`); assert.ok(r.ok && r.downMs > 900, `away ${r.downMs} ms`);
  // one that usually says it is connected counts from that word, however long its login takes (also when the last start is in an older part of the log)
  const before = '> demo@1.0.0 start\n> node index.js\n\nlogged in as demo\nsomething else\n';
  phone.write('.pm2/logs/slow-login-out.log', before); r = await run(make(9, 'slow-login', STAY), () => `setTimeout(()=>console.log('logged in as demo'),2600);${STAY}`); assert.deepEqual([r.ok, r.tries, r.unsure], [true, 1, undefined]); assert.ok(r.downMs > 2500, `away ${r.downMs} ms`);
  phone.write('.pm2/logs/cut-log-out__2026-12-22_00-00-00.log', before); phone.write('.pm2/logs/cut-log-out.log', 'a day later\n'); r = await run(make(10, 'cut-log', STAY), () => `setTimeout(()=>console.log('logged in as demo'),2600);${STAY}`); assert.ok(r.ok && r.downMs > 2500, `away ${r.downMs} ms`);
  // it runs but never says it: up, and the report says that this is not certain. Not a reason to restart it again
  phone.write('.pm2/logs/no-word-out.log', before); r = await run(make(11, 'no-word', STAY), () => STAY); assert.deepEqual([r.ok, r.tries, starts, r.unsure], [true, 1, 1, true]);
  // its files are read while the old copy still works: being away starts afterwards
  const { warmUp } = await import('../../src/server/services/repair/warm'), at = Date.now(); phone.write('apps/warm-one/node_modules/lib/a.js', 'x'.repeat(1e6)); phone.write('secret.js'); fs.symlinkSync(path.join(phone.root, 'secret.js'), path.join(phone.apps, 'warm-one', 'link.js'));
  assert.equal(await warmUp('warm-one'), true); await warmUp('not-there'); assert.equal(await warmUp('warm-one', 1), false, 'gives up in time'); assert.ok(Date.now() - at < 5000);
  // falls over once, works the second time
  let n = 0; r = await run(make(4, 'moody', STAY), () => (n++ ? STAY : 'process.exit(1)')); assert.deepEqual([r.ok, r.tries, starts], [true, 2, 2]);
  // never works again: two tries, then it says so
  r = await run(make(5, 'broken', STAY), () => 'setTimeout(()=>process.exit(1),200)'); assert.deepEqual([r.ok, r.tries, starts], [false, 2, 2]); assert.match(r.why || '', /طاح/);
  // it was down before: nothing to stop politely, but it is started
  const fallen = make(6, 'fallen', 'process.exit(1)', { status: 'errored' }); fallen.pid = 0; r = await run(fallen, () => STAY); assert.deepEqual([r.ok, r.wasDown], [true, true]);
  // a program with an address: back when the address answers again, however early it says "ready"
  const web = (wait: number) => `console.log('ready');setTimeout(()=>require('http').createServer((q,s)=>s.end('x')).listen(${port},'127.0.0.1'),${wait});${STAY}`; const site = make(7, 'site', web(0)); phone.write('apps/site/.env', `PORT=${port}\n`); await new Promise(x => setTimeout(x, 400));
  r = await run(site, () => web(1200)); assert.deepEqual([r.ok, r.tries], [true, 1]); assert.ok(r.downMs > 1100, `away ${r.downMs} ms`);
  // its program runs but the address stays silent: that is not back. (Another program's address does not count as its own.)
  const other = http.createServer((_q, s) => s.end('other')); await new Promise<void>(x => other.listen(port + 1, '127.0.0.1', x));
  r = await run(pm2.list.find(p => p.name === 'site'), () => `console.log('ready');${STAY}`); assert.deepEqual([r.ok, r.tries], [false, 2]); assert.match(r.why || '', /موقعه ما يرد/); other.close();
  // taken out of the list meanwhile
  const p8 = make(8, 'vanished', STAY); pm2.list.push(p8); pm2.list.splice(pm2.list.indexOf(p8), 1); r = await quickRestart(p8); assert.equal(r.ok, false); assert.match(r.why || '', /اختفى/);
  clearTimeout(guard); console.log('self-repair restart: ok');
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
