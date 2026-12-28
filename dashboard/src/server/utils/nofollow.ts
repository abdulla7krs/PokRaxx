// @group NoFollow : read/write a file that a sandboxed project controls, without ever following a symlink.
// Inside its sandbox a project can create any link in its own folder; the dashboard runs outside it, so following one
// (e.g. .env -> /root/.ezpm2gui/secret) would let the project read or overwrite the server's own files.
import fs from 'fs';
const C = fs.constants;
const refuse = () => Object.assign(new Error('هذا اختصار (symlink) أو ملف من نوع غير عادي، فما ينفتح'), { status: 403 });
function open(p: string, flags: number, mode?: number): number {
  let fd: number;
  try { fd = fs.openSync(p, flags | C.O_NOFOLLOW | C.O_NONBLOCK, mode); } catch (e: any) { if (e.code === 'ELOOP' || e.code === 'ENXIO') throw refuse(); throw e; }
  if (!fs.fstatSync(fd).isFile()) { fs.closeSync(fd); throw refuse(); }
  return fd;
}
export function readOwn(p: string): string { const fd = open(p, C.O_RDONLY); try { return fs.readFileSync(fd, 'utf8'); } finally { fs.closeSync(fd); } }
export function writeOwn(p: string, data: string, mode?: number) {
  const fd = open(p, C.O_WRONLY | C.O_CREAT, mode ?? 0o644);
  try { fs.ftruncateSync(fd, 0); fs.writeFileSync(fd, data); if (mode !== undefined) fs.fchmodSync(fd, mode); } finally { fs.closeSync(fd); }
}
// exists as anything at all, including a dangling link
export const lexists = (p: string) => { try { fs.lstatSync(p); return true; } catch { return false; } };
