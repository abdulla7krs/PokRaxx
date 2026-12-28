// Which running programs belong to nobody? Judged on an invented process list, shaped like the one on the phone. Nothing is ended here.
import assert from 'assert/strict';
import fs from 'fs';
import path from 'path';
import { fakePhone, fakePm2, program } from './helpers/fake-pm2';

async function main() {
  const phone = fakePhone(), proc = path.join(phone.root, 'proc'); fs.mkdirSync(proc); Object.assign(process.env, { EZ_PROC_DIR: proc, EZRUN_KEY: '/root/.ezpm2gui/ezrun_key' }); fakePm2();
  const now = Number(fs.readFileSync('/proc/self/stat', 'utf8').replace(/^.*\) /, '').split(' ')[19]); // the kernel's clock at our own start, in 1/100 s
  interface P { ppid?: number; age?: number; cmd: string; comm?: string; tracer?: number; env?: string }
  const put = (pid: number, p: P) => {
    const d = path.join(proc, String(pid)); fs.mkdirSync(d, { recursive: true }); const start = Math.round(now - (p.age ?? 600) * 100);
    fs.writeFileSync(path.join(d, 'stat'), `${pid} (${p.comm || path.basename(p.cmd.split(' ')[0])}) S ${p.ppid ?? 1} 0 0 0 -1 0 0 0 0 0 0 0 0 0 20 0 1 0 ${start} 1000 100 0 0`);
    fs.writeFileSync(path.join(d, 'cmdline'), p.cmd.replace(/ /g, '\0')); fs.writeFileSync(path.join(d, 'status'), `Name:\tx\nTracerPid:\t${p.tracer || 0}\n`); fs.writeFileSync(path.join(d, 'environ'), p.env || '');
  };
  const box = (n: string) => `proot --kernel-release=\\Linux\\${n}\\6.17.0-PRoot-Distro\\#1 --rootfs=/x`, KEY = '-i /root/.ezpm2gui/ezrun_key -p 8022', orig = (c: string) => `HOME=/x\0SSH_ORIGINAL_COMMAND=${c}\0A=b`;
  // one sandboxed copy of a project: PM2's connection (or somebody else's), the script that looks after it, the sandbox, the program
  const copy = (base: number, name: string, o: { client?: number; age?: number; runner?: boolean; mode?: string } = {}) => {
    const age = o.age ?? 600, mode = o.mode || 'run'; if (o.client !== undefined) put(base, { ppid: o.client, age, cmd: `ssh -tt ${KEY} u0@127.0.0.1` });
    if (o.runner !== false) { put(base + 1, { ppid: 90, age, cmd: 'sshd-session: u0', comm: 'sshd-session' }); put(base + 2, { ppid: base + 1, age: age - 0.3, cmd: '/usr/bin/bash /home/bin/ezrun.sh', comm: 'bash', env: orig(`${name} ${mode}`) }); }
    put(base + 3, { ppid: o.runner === false ? 1 : base + 2, age: age - 0.6, cmd: box(name), comm: 'proot', env: orig(`${name} ${mode}`) }); put(base + 4, { ppid: base + 3, age: age - 1, cmd: 'npm start', comm: 'node', tracer: base + 3 }); put(base + 5, { ppid: 1, age: age - 2, cmd: 'node index.js', tracer: base + 3 }); // its own parent has ended, the sandbox still traces it
  };
  put(1, { ppid: 0, cmd: '/init', age: 9999 }); put(90, { cmd: 'sshd', age: 9000 }); put(100, { cmd: 'PM2 v6.0.14: God Daemon (/root/.pm2)', comm: 'node', age: 9000 }); phone.write('.pm2/pm2.pid', '100'); put(process.pid, { ppid: 100, cmd: 'node /x/dist/server/index.js', age: 5000 });
  put(110, { ppid: 100, cmd: '/root/cloudflared/cloudflared tunnel run', age: 5000 });
  copy(1000, 'wa-demo', { client: 100 }); copy(1100, 'dc-demo', { client: 100 });
  const list = [program(4, 'dashboard', {}, process.pid), program(5, 'cloudflared', {}, 110), program(7, 'wa-demo', {}, 1000), program(8, 'dc-demo', {}, 1100), program(9, 'off-demo', { status: 'stopped' }, 0)];
  const { allProcs } = await import('../../src/server/utils/procTree'), { findStrays } = await import('../../src/server/services/repair/clean');
  const look = async () => (await findStrays(list, await allProcs())).list.map(s => [s.what, s.procs.map(p => p.pid).sort((a, b) => a - b)] as [string, number[]]);
  const only = async (why: string, want: [string, number[]][]) => assert.deepEqual((await look()).sort((a, b) => a[1][0] - b[1][0]), want, why);
  const drop = (...pids: number[]) => pids.forEach(p => fs.rmSync(path.join(proc, String(p)), { recursive: true, force: true }));

  // things that are none of our business
  put(2000, { cmd: 'runsvdir /data/service', age: 5000, env: orig('wa-demo run') }); put(2001, { ppid: 2000, cmd: 'runsv sshd', age: 5000, env: orig('wa-demo run') }); // Termux's own services were once started from such a session and still carry its name
  put(2002, { ppid: 300, cmd: 'com.termux', age: 9000 }); put(2003, { cmd: 'node /root/tools/x.js', age: 5000 });
  // a long-running script of the owner that only mentions the same words
  put(2004, { cmd: 'bash -c while true; do termux-battery-status; termux-api BatteryStatus; sleep 60; done', age: 5000 }); put(2005, { cmd: `vi ${box('dc-demo')}`, age: 5000 }); put(2006, { cmd: 'bash -c /root/caddy/caddy run', age: 5000 });
  await only('a healthy phone', []);
  copy(1200, 'wa-demo', { mode: 'term' }); copy(1300, 'dc-demo', { mode: 'deps' }); await only('an open terminal and a library install are no second copies', []); drop(1201, 1202, 1203, 1204, 1205, 1301, 1302, 1303, 1304, 1305);

  copy(1400, 'dc-demo', { runner: false }); await only('nobody would ever end this one', [['نسخة ضايعة من dc-demo', [1403, 1404, 1405]]]); drop(1403, 1404, 1405);
  // two copies of one bot log each other out of WhatsApp. The one PM2 started stays, also when it is the younger one
  copy(1500, 'wa-demo', { client: 1, age: 300 }); await only('a second copy, younger', [['اتصال قديم بمشروع', [1500]], ['نسخة ثانية من wa-demo', [1503, 1504, 1505]]]); drop(1500, 1501, 1502, 1503, 1504, 1505);
  copy(1600, 'wa-demo', { client: 1, age: 4000 }); await only('a second copy, older', [['اتصال قديم بمشروع', [1600]], ['نسخة ثانية من wa-demo', [1603, 1604, 1605]]]); drop(1600, 1601, 1602, 1603, 1604, 1605);
  copy(1700, 'wa-demo', { client: 1, age: 20 }); await only('something that just began is given time', []); drop(1700, 1701, 1702, 1703, 1704, 1705);
  copy(1800, 'off-demo', { client: 1 }); await only('it is switched off, but a copy still runs', [['اتصال قديم بمشروع', [1800]], ['نسخة ثانية من off-demo', [1803, 1804, 1805]]]); drop(1800, 1801, 1802, 1803, 1804, 1805);

  put(3002, { cmd: '/data/data/com.termux/files/usr/bin/bash /data/data/com.termux/files/usr/bin/termux-battery-status', age: 900 }); await only('its script', [['قراءة بطارية معلّقة', [3002]]]); drop(3002);
  put(3000, { cmd: '/data/data/com.termux/files/usr/libexec/termux-api BatteryStatus', comm: 'termux-api', age: 900 }); put(3001, { cmd: '/data/data/com.termux/files/usr/libexec/termux-api BatteryStatus', comm: 'termux-api', age: 65 });
  await only('only the reading that hangs', [['قراءة بطارية معلّقة', [3000]]]); drop(3000, 3001);
  put(3100, { cmd: '/root/cloudflared/cloudflared tunnel run', age: 900 }); put(3101, { ppid: 3100, cmd: 'sh -c x', age: 900 }); await only('a second door from before a crash', [['نسخة ثانية من cloudflared', [3100, 3101]]]); drop(3100, 3101);
  put(3200, { cmd: 'node left.js', age: 900, env: 'A=b\0EZ_PROJECT=dc-demo\0C=d' }); await only('its sandbox has ended without it', [['باقي مشروع انتهى صندوقه', [3200]]]); drop(3200);

  // without PM2 nothing can be judged: everything would look like nobody's
  copy(1900, 'dc-demo', { runner: false }); put(100, { cmd: 'node something-else.js', age: 9000 }); await only('PM2 is not there', []); fs.rmSync(path.join(phone.pm2, 'pm2.pid')); await only('PM2 is unknown', []);
  console.log('self-repair strays: ok');
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
