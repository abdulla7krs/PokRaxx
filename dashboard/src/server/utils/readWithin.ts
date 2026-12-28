// @group ReadWithin : run a small helper command and read what it prints, leaving nothing behind when it hangs
import { spawn } from 'child_process';

// Helpers such as termux-battery-status are scripts that start the real program. Killing only the script on a timeout (what
// execFile does) leaves that program waiting forever: one more every minute for as long as the Termux:API app does not answer.
// So the helper gets its own process group and the whole group is killed. done() is called exactly once; '' = no answer.
export function readWithin(cmd: string, ms: number, done: (out: string) => void, args: string[] = []) {
  let out = '', over = false;
  const p = spawn(cmd, args, { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const end = (text: string) => { if (over) return; over = true; clearTimeout(timer); done(text); };
  const timer = setTimeout(() => { try { process.kill(-(p.pid as number), 'SIGKILL'); } catch { /* already gone */ } end(''); }, ms);
  p.stdout.on('data', d => { if (out.length < 65536) out += d; });
  p.on('error', () => end(''));
  p.on('close', () => end(out));
}
