import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { envValue, readEnv } from '../../src/server/utils/envFile';

// what is typed in the dashboard is exactly what a program reads, whatever is in it
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'env-')), file = path.join(dir, '.env');
const typed: Record<string, string> = { PLAIN: 'abc', EMPTY: '', SPACES: 'two words here', HASH: 'ab#12', HASH2: 'ab #12', QUOTE: `it's #1`, BOTH: `a'b"c#d`, EDGE: ' x ', EQUALS: 'k=v&x=1==', ARABIC: 'قيمة ثانية = مع "علامات" #شي', SLASH: 'C:\\new\\table', DOLLAR: 'pa$$w0rd!*(', CERT: '-----BEGIN KEY-----\nabcDEF0123=\nQUJD==\n-----END KEY-----', URL: 'postgres://u:p%23@host:5432/db?sslmode=require' };
fs.writeFileSync(file, Object.entries(typed).map(([k, v]) => `${k}=${envValue(v)}`).join('\n') + '\n');
for (const [k, v] of Object.entries(typed)) assert.equal(readEnv(fs.readFileSync(file, 'utf8')).find(l => l.key === k)?.value, v, `the dashboard reads ${k} back`);
const seen = JSON.parse(execFileSync('node', ['-e', `process.loadEnvFile(${JSON.stringify(file)});const o={};for(const k of ${JSON.stringify(Object.keys(typed))})o[k]=process.env[k];console.log(JSON.stringify(o))`], { env: { PATH: process.env.PATH } }).toString());
assert.deepEqual(seen, typed, 'Node reads what was typed');
let dotenv: any; try { dotenv = require('dotenv'); } catch { /* not installed here */ }
if (dotenv) assert.deepEqual(dotenv.parse(fs.readFileSync(file)), typed, 'dotenv reads what was typed');

assert.equal(envValue('"abc"'), '"abc"', 'typed with its quotes'); assert.equal(envValue(`'"\`#`), null, 'nothing fits');
// a file somebody uploaded: comments, export, a quoted value over several lines, one that never ends
const own = readEnv('# note\nexport A = "x y" # why\nB=plain # why\nC="one\ntwo=2\nthree"\nD="open\nE=5\n\nF=`t`');
assert.deepEqual(own.filter(l => l.key).map(l => [l.key, l.value]), [['A', 'x y'], ['B', 'plain'], ['C', 'one\ntwo=2\nthree'], ['D', '"open'], ['E', '5'], ['F', 't']]);
assert.equal(own.map(l => l.raw).join('\n'), '# note\nexport A = "x y" # why\nB=plain # why\nC="one\ntwo=2\nthree"\nD="open\nE=5\n\nF=`t`', 'nothing gets lost');
fs.rmSync(dir, { recursive: true, force: true }); console.log('env file: ok', dotenv ? '(also with dotenv)' : '(dotenv is not installed here)');

// a program that is started from inside this dashboard gets nothing of the dashboard's own: PM2's marks made it start a second dashboard
import { fakePm2 } from './helpers/fake-pm2';
const pm = fakePm2([]);
(async () => {
  Object.assign(process.env, { pm_id: '2', name: 'dashboard', pm_exec_path: '/dash/index.js', status: 'online', cwd: '/dash', PORT: '3101', EZPM2GUI_SECRET: 's', dashboard: '{}' });
  const { pm2Start } = await import('../../src/server/utils/pm2Control'); let got: any; pm.onStart = (_p, o) => { got = o; };
  await pm2Start({ name: 'try', script: '/bin/true', env: { PORT: '4000', OWN: 'x' } });
  assert.deepEqual(got.filter_env, [''], 'PM2 adds nothing by itself'); assert.equal(got.env.PORT, '4000'); assert.equal(got.env.OWN, 'x'); assert.ok(got.env.PATH, 'it still finds its programs');
  for (const k of ['pm_id', 'name', 'pm_exec_path', 'status', 'cwd', 'EZPM2GUI_SECRET', 'dashboard']) assert.equal(got.env[k], undefined, `${k} stays here`);
  console.log('programs started from the dashboard: ok');
})().catch(e => { console.error(e); process.exit(1); });
