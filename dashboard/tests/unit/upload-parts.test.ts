// A project file that is too big for one request comes in pieces: it has to arrive byte for byte, whatever gets lost or doubled on the way, and leave nothing behind.
import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import express from 'express';
import { fakePhone, fakePm2 } from './helpers/fake-pm2';

async function main() {
  const phone = fakePhone(); fakePm2([]); const { default: router, takeParts } = await import('../../src/server/routes/projectUpload');
  const app = express(); app.use('/api/project-upload', router); const server = http.createServer(app); await new Promise<void>(r => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${(server.address() as any).port}/api/project-upload`;
  const ask = async (method: string, url: string, body?: Buffer) => { const r = await fetch(base + url, { method, headers: body ? { 'content-type': 'application/zip' } : {}, body: body ? new Uint8Array(body) : undefined }); return { code: r.status, body: await r.json() as any }; };
  const left = () => fs.readdirSync(phone.tmp).filter(f => /^upload-/.test(f)), gone = async () => { for (let i = 0; i < 40 && left().length; i++) await new Promise(r => setTimeout(r, 25)); return left(); };
  try {
    const file = crypto.randomBytes(1_000_003), cut = 400_000, begin = async (size = file.length) => (await ask('POST', `/parts?size=${size}`)).body as { id: string; piece: number };
    // in order, one piece twice, one too early
    let { id, piece } = await begin(); assert.equal(piece, 40 * 1048576); assert.equal(left().length, 1); assert.equal(fs.statSync(`${phone.tmp}/${left()[0]}`).mode & 0o777, 0o600, 'nobody else reads it');
    assert.deepEqual((await ask('POST', `/parts/${id}?at=0`, file.subarray(0, cut))).body, { got: cut }); assert.deepEqual(await ask('POST', `/parts/${id}?at=0`, file.subarray(0, cut)), { code: 409, body: { got: cut } }, 'sent twice: says what it has'); assert.equal((await ask('POST', `/parts/${id}?at=800000`, file.subarray(800000))).code, 409);
    assert.equal(takeParts(id), null, 'not complete yet'); await ask('POST', `/parts/${id}?at=${cut}`, file.subarray(cut, 2 * cut)); assert.deepEqual((await ask('POST', `/parts/${id}?at=${2 * cut}`, file.subarray(2 * cut))).body, { got: file.length });
    assert.ok(takeParts(id)?.equals(file), 'byte for byte'); assert.deepEqual(await gone(), []); assert.equal(takeParts(id), null); assert.equal((await ask('POST', `/parts/${id}?at=0`, file)).code, 404);
    // the end: the same checks as for a file that came whole
    ({ id } = await begin()); assert.equal((await ask('POST', `?name=big-one&parts=${id}`)).code, 400, 'incomplete'); await ask('POST', `/parts/${id}?at=0`, file); const r = await ask('POST', `?name=big-one&parts=${id}`); assert.equal(r.code, 400); assert.match(r.body.error, /zip/); assert.deepEqual(await gone(), []); assert.ok(!fs.existsSync(`${phone.apps}/big-one`));
    // given up, too much, too big, nonsense
    ({ id } = await begin()); assert.equal((await ask('DELETE', `/parts/${id}`)).code, 200); assert.deepEqual(await gone(), []); ({ id } = await begin(30)); assert.equal((await ask('POST', `/parts/${id}?at=0`, file)).code, 400, 'more than was announced'); assert.equal((await ask('POST', `/parts/${id}?at=0`)).code, 400, 'empty'); await ask('DELETE', `/parts/${id}`);
    for (const bad of ['', '?size=', '?size=5', '?size=1.5', '?size=-9', '?size=abc']) assert.equal((await ask('POST', `/parts${bad}`)).code, 400, bad); assert.equal((await ask('POST', `/parts?size=${201 * 1048576}`)).code, 413); assert.equal((await ask('POST', '/parts/..%2f..%2fetc?at=0', file)).code, 404);
    for (let i = 0; i < 3; i++) await begin(); assert.equal((await ask('POST', '/parts?size=100')).code, 429, 'not endlessly many at once');
  } finally { server.close(); }
  console.log('upload in pieces: ok');
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
