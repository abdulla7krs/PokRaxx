// While a website restarts, its visitors wait instead of getting an error: the dashboard holds the port, and the new copy asks for it
// at the moment it wants to open it. Real programs, and a stand-in for PM2, for the sandbox and for the phone's start script.
import assert from 'assert/strict';
import { ChildProcess, spawn } from 'child_process';
import fs from 'fs';
import http from 'http';
import path from 'path';
import ts from 'typescript';
import { fakePhone, fakePm2, program } from './helpers/fake-pm2';

async function main() {
  const phone = fakePhone(); Object.assign(process.env, { EZ_REPAIR_START_MS: '9000', EZ_REPAIR_QUIET_MS: '1500', EZ_REPAIR_SETTLE_MS: '400', EZ_REPAIR_ASK_MS: '3000', EZRUN_SCRIPT: phone.write('termux/ezrun.sh', 'loads the helper when .ez-door is there') });
  const port = 21000 + process.pid % 20000, HOOK = phone.write('handover.js', ts.transpileModule(fs.readFileSync(path.join(__dirname, '../../src/server/services/repair/handover.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2019, esModuleInterop: true } }).outputText);
  const running: ChildProcess[] = [], alive = (c: ChildProcess) => c.exitCode === null && c.signalCode === null, log = (n: string) => path.join(phone.pm2, 'logs', `${n}-out.log`);
  process.on('exit', () => running.filter(alive).forEach(c => { try { process.kill(-(c.pid as number), 'SIGKILL'); } catch { /* gone */ } }));
  // like ezrun.sh: a "proot" with the project's name, the program below it, and the helper only when the dashboard left its note
  const start = (name: string, code: string): ChildProcess => {
    const note = path.join(phone.homes, name, '.tmp', '.ez-door'), out = fs.openSync(log(name), 'a'), env: any = { ...process.env, EZ_DOOR: note, CODE: code }; delete env.NODE_OPTIONS; if (fs.existsSync(note)) env.HELP = `--require=${HOOK}`;
    const box = `const c=require('child_process').spawn(process.execPath,['-e',process.env.CODE],{stdio:'inherit',env:{...process.env,NODE_OPTIONS:process.env.HELP||''}});c.on('exit',n=>process.exit(n||0))`;
    const c = spawn('bash', ['-c', 'exec -a /x/proot "$0" -e "$1" -- "--kernel-release=\\\\Linux\\\\$2\\\\6.0"', process.execPath, box, name], { stdio: ['ignore', out, out], env, detached: true }); fs.closeSync(out); running.push(c); return c;
  };
  const site = (text: string, wait: number, ask = '') => `${ask}const s=require('http').createServer((q,r)=>{let b='';q.on('data',d=>b+=d);q.on('end',()=>r.end('${text} '+q.method+' '+q.url+' '+b))});s.on('error',e=>{console.log('taken',e.code);process.exit(1)});setTimeout(()=>s.listen(${port},'127.0.0.1'),${wait});`;
  const pm2 = fakePm2(); let next = ''; const starts: string[] = [];
  pm2.onStop = p => { try { process.kill(-p.child.pid, 'SIGTERM'); } catch { /* gone */ } };
  pm2.onRestart = p => { starts.push(p.name); p.child = start(p.name, next); p.pid = p.child.pid; p.child.once('exit', () => { if (p.pm2_env.status === 'online') { p.pm2_env.status = 'waiting restart'; p.pm2_env.restart_time++; p.pid = 0; } }); };
  phone.write('config/isolated.json', JSON.stringify({ shop: true, odd: true })); for (const n of ['shop', 'odd']) { phone.write(`apps/${n}/.env`, `PORT=${port}\n`); phone.write(`apps/${n}/.ezpanel-start`, 'npm start\n'); phone.write(`.project-homes/${n}/.tmp/x`); }
  phone.write('apps/shop/package.json', JSON.stringify({ scripts: { start: 'node index.js' } })); phone.write('apps/odd/package.json', JSON.stringify({ scripts: { start: 'NODE_OPTIONS=--trace-warnings node index.js' } }));
  const { quickRestart } = await import('../../src/server/services/repair/quickRestart'), { canHold } = await import('../../src/server/services/repair/frontDoor');
  const ask = (body = '', url = '/') => new Promise<string>(r => { const q = http.request({ host: '127.0.0.1', port, path: url, method: body ? 'POST' : 'GET', agent: false }, x => { let d = ''; x.on('data', c => d += c); x.on('end', () => r(d)); }); q.on('error', e => r(`ERROR ${(e as any).code}`)); q.end(body); });
  const up = async () => { for (let i = 0; i < 100; i++) { if (!/^ERROR/.test(await ask())) return; await new Promise(r => setTimeout(r, 50)); } throw new Error('never up'); };
  const guard = setTimeout(() => { console.error('took too long'); process.exit(1); }, 90000);
  const make = async (id: number, name: string, code: string) => { const p: any = program(id, name, { pm_out_log_path: log(name), pm_err_log_path: log(name) }); p.child = start(name, code); p.pid = p.child.pid; pm2.list.push(p); await up(); return p; };

  // which projects this is for
  assert.equal(canHold('shop'), true); assert.equal(canHold('odd'), false, 'its own NODE_OPTIONS would push the helper out');
  phone.write('apps/py/.ezpanel-start', 'python3 -m http.server 4000'); assert.equal(canHold('py'), false); assert.equal(canHold('not-there'), false);
  fs.writeFileSync(process.env.EZRUN_SCRIPT as string, 'an older one'); assert.equal(canHold('shop'), false, 'the start script on the phone cannot do it yet'); phone.write('termux/ezrun.sh', '.ez-door');

  // visitors the whole time, one every 8 ms: every one gets a page, first from the old copy, then from the new one, also what they send
  const p = await make(1, 'shop', site('old', 0)); next = site('new', 1500); let on = true; const seen: string[] = [], waiting: Promise<any>[] = []; let slowest = 0;
  void (async () => { for (let i = 0; on; i++) { const t = Date.now(), n = i; waiting.push(ask(i % 3 ? '' : `order ${n}`, `/${n}`).then(a => { seen.push(a); slowest = Math.max(slowest, Date.now() - t); assert.ok(/^ERROR/.test(a) || a === `${a.slice(0, 3)} ${n % 3 ? 'GET' : 'POST'} /${n} ${n % 3 ? '' : `order ${n}`}`, a); })); await new Promise(r => setTimeout(r, 8)); } })();
  await new Promise(r => setTimeout(r, 300)); const r = await quickRestart(p); await new Promise(x => setTimeout(x, 300)); on = false; await Promise.all(waiting);
  const bad = seen.filter(a => /^ERROR/.test(a)); assert.deepEqual([r.ok, r.tries, r.held, starts], [true, 1, true, ['shop']]); assert.ok(r.downMs > 1400 && r.downMs < 5000, `away ${r.downMs} ms`);
  assert.ok(bad.length <= 8, // the moment between the old copy's end and the dashboard's start on that port: some hundredths of a second
    `${bad.length} of ${seen.length} visitors saw an error: ${bad[0]}`); assert.ok(seen.some(a => a.startsWith('old')) && seen.some(a => a.startsWith('new'))); assert.ok(slowest > 1000, 'somebody waited');
  assert.deepEqual(fs.readdirSync(path.join(phone.homes, 'shop', '.tmp')), ['x'], 'no notes left behind'); console.log(`   ${seen.length} visitors, ${bad.length} errors (${bad.join()}), longest wait ${slowest} ms, away ${r.downMs} ms`);

  // a new copy that opens its port without asking falls over once; the second try goes without holding, and works
  let n = 0; pm2.onRestart = (real => (q: any) => { next = n++ ? site('third', 100) : `require('net').Server.prototype.listen=Object.getPrototypeOf(require('net').Server.prototype).listen||function(){console.log('taken');process.exit(1)};${site('x', 100)}`; real(q); })(pm2.onRestart);
  const r2 = await quickRestart(p); assert.deepEqual([r2.ok, r2.tries, r2.held], [true, 2, undefined], JSON.stringify(r2)); assert.match(await ask(), /^third/);
  clearTimeout(guard); console.log('self-repair front door: ok');
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
