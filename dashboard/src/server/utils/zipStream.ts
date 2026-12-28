// @group ZipStream : make a .zip piece by piece, so it can be sent while it is being made (no temporary files, little memory)
import zlib from 'zlib';
import { Readable } from 'stream';

type Chunks = AsyncIterable<string | Buffer> | Iterable<string | Buffer>;
export interface ZipEntry { name: string; data: Chunks }
const crc32 = (zlib as any).crc32 as (data: Buffer, value?: number) => number;
const MAX = 0xffffffff; // more than 4 GB would need the zip64 format

export async function* zipStream(entries: AsyncIterable<ZipEntry> | Iterable<ZipEntry>): AsyncGenerator<Buffer> {
  const directory: Buffer[] = []; let offset = 0;
  const now = new Date(), time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for await (const e of entries) {
    const name = Buffer.from(e.name, 'utf8'); const start = offset;
    let crc = 0, size = 0, packed = 0;
    // flags: sizes follow the data (0x0008), the name is UTF-8 (0x0800); method 8 = deflate
    const fields = (b: Buffer, at: number) => { b.writeUInt16LE(20, at); b.writeUInt16LE(0x0808, at + 2); b.writeUInt16LE(8, at + 4); b.writeUInt16LE(time, at + 6); b.writeUInt16LE(date, at + 8); };
    const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); fields(head, 4); head.writeUInt16LE(name.length, 26);
    yield Buffer.concat([head, name]); offset += head.length + name.length;

    const counted = async function* () { for await (const c of e.data) { const b = typeof c === 'string' ? Buffer.from(c, 'utf8') : c; if (!b.length) continue; crc = crc32(b, crc); size += b.length; yield b; } };
    const deflate = zlib.createDeflateRaw(), source = Readable.from(counted());
    source.on('error', err => deflate.destroy(err)); source.pipe(deflate);
    try { for await (const c of deflate) { packed += c.length; yield c as Buffer; } } finally { source.destroy(); }
    offset += packed;
    if (size > MAX || offset > MAX) throw new Error('zip: larger than 4 GB');

    const sums = Buffer.alloc(16); sums.writeUInt32LE(0x08074b50, 0); sums.writeUInt32LE(crc, 4); sums.writeUInt32LE(packed, 8); sums.writeUInt32LE(size, 12);
    yield sums; offset += sums.length;
    const rec = Buffer.alloc(46); rec.writeUInt32LE(0x02014b50, 0); rec.writeUInt16LE(20, 4); fields(rec, 6);
    rec.writeUInt32LE(crc, 16); rec.writeUInt32LE(packed, 20); rec.writeUInt32LE(size, 24); rec.writeUInt16LE(name.length, 28); rec.writeUInt32LE(start, 42);
    directory.push(rec, name);
  }
  const all = Buffer.concat(directory), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(directory.length / 2, 8); end.writeUInt16LE(directory.length / 2, 10); end.writeUInt32LE(all.length, 12); end.writeUInt32LE(offset, 16);
  yield Buffer.concat([all, end]);
}
