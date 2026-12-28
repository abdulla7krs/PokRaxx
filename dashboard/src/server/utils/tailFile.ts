// @group TailFile : a log read bit by bit. The page says up to which byte it has read and gets what was written since, so a line is
// neither lost nor shown twice, also after the connection was gone for a while or the file was cut (logrotate, "clear").
import fs from 'fs';

export interface Tail { text: string; to: number; size: number; fresh: boolean } // fresh = start over with this text
// a letter that is only half written at the end waits for its other half
const half = (b: Buffer): number => { for (let i = 1; i <= Math.min(3, b.length); i++) { const c = b[b.length - i]; if (c < 0x80) return 0; if (c >= 0xc0) return i < (c >= 0xf0 ? 4 : c >= 0xe0 ? 3 : 2) ? i : 0; } return 0; };
export function tailFile(file: string | undefined, from?: number, first = 128 * 1024, most = 512 * 1024): Tail {
  let size = 0; try { size = file ? fs.statSync(file).size : 0; } catch { /* nothing written yet */ }
  if (!file || !size) return { text: '', to: 0, size: 0, fresh: true };
  const fresh = from === undefined || !Number.isInteger(from) || from < 0 || from > size || size - from > most, start = fresh ? Math.max(0, size - first) : from as number;
  let b = Buffer.alloc(size - start); const fd = fs.openSync(file, 'r'); try { b = b.subarray(0, fs.readSync(fd, b, 0, b.length, start)); } finally { fs.closeSync(fd); }
  b = b.subarray(0, b.length - half(b)); let text = b.toString('utf8');
  if (fresh && start > 0) text = text.slice(text.indexOf('\n') + 1); // the first line shown is a whole one
  return { text, to: start + b.length, size, fresh };
}
