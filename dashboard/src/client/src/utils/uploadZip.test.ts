/* eslint-disable */
// @ts-nocheck
// Small files go as before; a big one goes in pieces that arrive complete and in order, whatever the network does in between.
import axios from 'axios';
import { uploadZip } from './uploadZip';

jest.mock('axios', () => ({ __esModule: true, default: { post: jest.fn(), delete: jest.fn(async () => ({})) } }));
const post = (axios as any).post as jest.Mock, del = (axios as any).delete as jest.Mock, MB = 1048576;
// a file that only knows its size and which part of it was cut out
const file = (size: number) => ({ size, slice: (a: number, b: number) => ({ a, b: Math.min(b, size) }) } as unknown as File), fail = (status?: number, data: any = {}) => Object.assign(new Error('x'), { response: status ? { status, data } : undefined });
beforeEach(() => { post.mockReset(); del.mockReset(); del.mockResolvedValue({}); });

test('a small file goes whole', async () => {
  post.mockImplementation(async (_u: string, _b: any, o: any) => { o.onUploadProgress({ loaded: 5 * MB }); return { data: { id: 'job' } }; }); const seen: number[] = [], f = file(10 * MB);
  expect(await uploadZip('my bot', f, p => seen.push(p))).toBe('job'); expect(post).toHaveBeenCalledTimes(1); expect(post.mock.calls[0].slice(0, 2)).toEqual(['/api/project-upload?name=my%20bot', f]); expect(seen).toEqual([50]);
});
// a stand-in for the server: keeps what arrived, and can lose a request or only its answer
function server(size: number, trouble: (string | number)[]) {
  const got: [number, number][] = []; let have = 0;
  post.mockImplementation(async (url: string, body: any) => {
    if (url.startsWith('/api/project-upload/parts?size=')) return { data: { id: 'p1', piece: 40 * MB } }; if (url.startsWith('/api/project-upload?')) { if (have !== size) throw fail(400); return { data: { id: url } }; }
    const at = Number(url.split('at=')[1]), t = trouble.shift(); if (t === 'lost') throw fail(); if (typeof t === 'number') throw fail(t); if (at !== have) throw fail(409, { got: have });
    got.push([body.a, body.b]); have = body.b; if (t === 'answer lost') throw fail(); return { data: { got: have } };
  }); return got;
}
test('a big file goes in pieces, also when pieces or answers get lost', async () => {
  const size = 100 * MB, got = server(size, ['', 'lost', 'answer lost', '', 502]), seen: number[] = []; expect(await uploadZip('big', file(size), p => seen.push(p), 1)).toBe('/api/project-upload?name=big&parts=p1');
  expect(got).toEqual([[0, 40 * MB], [40 * MB, 80 * MB], [80 * MB, size]]); expect(seen[seen.length - 1]).toBe(100); expect(del).not.toHaveBeenCalled();
});
test('gives up in the end, says why, and leaves nothing behind', async () => {
  server(100 * MB, ['lost', 'lost', 'lost', 'lost', 'lost']); await expect(uploadZip('big', file(100 * MB), () => undefined, 1)).rejects.toThrow('x'); expect(del).toHaveBeenCalledWith('/api/project-upload/parts/p1');
  server(100 * MB, ['', 404]); await expect(uploadZip('big', file(100 * MB), () => undefined, 1)).rejects.toMatchObject({ response: { status: 404 } }); expect(post.mock.calls.length).toBeLessThan(10);
});
