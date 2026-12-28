// @group Warm : read a project's program files once, while its old copy still works, so that the new copy starts fast.
// Hours after a start the phone no longer has the libraries in memory, and a start then reads thousands of small files from storage.
// Measured on the phone 2026-12-23: discord.js loads in 3 s from memory and in 8 to 14 s from storage, and that was most of the time
// a project was away during a restart. (Node's own compile cache made no difference.)
import { spawn } from 'child_process';
import path from 'path';
import { cleanEnv } from '../../utils/clean-env';

const APPS = process.env.EZPM2GUI_APPS_DIR || '/root/apps';
const KINDS = ['js', 'cjs', 'mjs', 'json', 'node', 'wasm', 'py', 'pyc', 'so'].map(k => `-name '*.${k}'`).join(' -o ');
// only plain files (find never follows a link, so nothing outside the project is read), none of the very big ones
const READ = `find "$1" -xdev -type f \\( ${KINDS} \\) -size -8192k -print0 | xargs -0 -r cat > /dev/null`;

// resolves when everything was read, or after ms: then the rest is simply read during the start, as before. Never fails.
export function warmUp(name: string, ms = 60000): Promise<boolean> {
  return new Promise(resolve => {
    let over = false; const end = (all: boolean) => { if (over) return; over = true; clearTimeout(timer); resolve(all); };
    // a process group of its own: at the end of the time everything it started goes with it
    const p = spawn('nice', ['-n', '5', 'sh', '-c', READ, 'sh', path.join(APPS, name)], { detached: true, stdio: 'ignore', env: cleanEnv() });
    const timer = setTimeout(() => { try { process.kill(-(p.pid as number), 'SIGKILL'); } catch { /* just finished */ } end(false); }, ms);
    p.on('error', () => end(false)); p.on('close', code => end(code === 0));
  });
}
