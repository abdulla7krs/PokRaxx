// Real CPU/RAM of sandboxed projects, and helpers that must not leave processes behind
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn, execSync } from 'child_process';
import { withRealStats, parseStat, sandboxName } from '../../src/server/utils/procStats';
import { readWithin } from '../../src/server/utils/readWithin';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const count = (pattern: string) => { try { return +execSync(`pgrep -fc -- '${pattern}'`).toString(); } catch { return 0; } };

async function main() {
  if (process.platform !== 'linux') { console.log('skipped: needs /proc'); return; }

  // "pid (comm) ..." where comm contains spaces and brackets
  assert.strictEqual(parseStat('7 (a (b) c) S 1 7 7 0 -1 0 0 0 0 0 5 6 0 0 20 0 1 0 999 1000 25 0')?.comm, 'a (b) c');
  assert.strictEqual(sandboxName('proot\0--kernel-release=\\Linux\\my-bot\\6.17\\#1'), 'my-bot');
  assert.strictEqual(sandboxName('proot\0--kernel-release=\\Linux\\localhost\\6.17\\#1'), null);

  // a sandbox begins as bash and turns into proot under the same pid; seen too early it must not be forgotten
  const client = spawn('sleep', ['60']);
  // the command is in a file: the early bash must not carry the sandbox's name in its own command line
  const start = path.join(os.tmpdir(), `box-${process.pid}.sh`);
  fs.writeFileSync(start, `sleep 3; exec -a 'proot --kernel-release=\\Linux\\test-box\\6' python3 -c "x=bytearray(60*1024*1024);import time;time.sleep(60)"\n`);
  const box = spawn('bash', [start]);
  try {
    const app = () => [{ name: 'test-box', pid: client.pid, monit: { memory: 1, cpu: 0 }, pm2_env: { status: 'online', args: ['test-box', 'run'], pm_exec_path: '/x/ezrun-client.sh' } }];
    await wait(300); const early = (await withRealStats(app()))[0].monit.memory;
    await wait(5500); const later = (await withRealStats(app()))[0].monit.memory;
    assert.ok(early < 20e6, `before the sandbox runs: ${early}`);
    assert.ok(later > 60e6, `the sandbox must be counted once it runs, got ${later}`);
  } finally { client.kill('SIGKILL'); box.kill('SIGKILL'); fs.rmSync(start, { force: true }); }

  // a helper that never answers: one empty answer, and nothing of it left
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rw-')); const mark = `4${Date.now() % 100000}`;
  const script = (name: string, body: string) => { const f = path.join(dir, name); fs.writeFileSync(f, `#!/bin/bash\n${body}\n`, { mode: 0o755 }); return f; };
  const hang = script('hang', `sleep ${mark}\necho late`), good = script('good', 'echo \'{"percentage":82}\'');
  let calls = 0; const run = (cmd: string, ms: number) => new Promise<string>(r => readWithin(cmd, ms, out => { calls++; r(out); }));
  const p = run(hang, 700); await wait(300); assert.strictEqual(count(`sleep ${mark}`) > 0, true, 'the helper runs');
  assert.strictEqual(await p, ''); await wait(400);
  assert.strictEqual(count(`^sleep ${mark}`), 0, 'nothing may stay behind');
  assert.strictEqual(JSON.parse(await run(good, 5000)).percentage, 82);
  assert.strictEqual(await run(path.join(dir, 'missing'), 5000), '');
  await wait(200); assert.strictEqual(calls, 3, 'one answer per call');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('proc-stats: all tests passed');
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
