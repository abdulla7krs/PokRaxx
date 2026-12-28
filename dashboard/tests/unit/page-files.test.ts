// After an update nobody may be left with the page from before: it asks for scripts that are gone and shows nothing but white (2026-12-27, on the owner's phone).
import assert from 'assert/strict';
import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { pageFiles, sendPage } from '../../src/server/utils/pageFiles';

async function main() {
  const build = fs.mkdtempSync(path.join(os.tmpdir(), 'page-files-')), put = (f: string, t: string) => { const p = path.join(build, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); fs.utimesSync(p, 499162500, 499162500); }; // the date every file of a package has
  put('index.html', '<script src="/static/js/main.bbb222.js"></script>'); put('static/js/main.bbb222.js', 'new'); put('static/js/5.abc.chunk.js', 'piece'); put('sw.js', '1'); put('look.js', '2'); put('secret.txt', 'x');
  const app = express(); pageFiles(app, build); app.get('*', (_q, r) => sendPage(r, build)); const few = express(); pageFiles(few, build, ['/look.js']); few.get('*', (_q, r) => { r.send('portal'); });
  const start = (a: express.Express) => new Promise<{ s: http.Server; port: number }>(r => { const s = a.listen(0, '127.0.0.1', () => r({ s, port: (s.address() as any).port })); }), one = await start(app), two = await start(few);
  // plain requests: fetch() would add "no-cache" to a question with a date, and then everything is always sent
  const ask = (url: string, headers: Record<string, string> = {}, port = one.port) => new Promise<{ code: number; text: string; keep?: string; type: string; tag: string | null; date: string | null }>((ok, no) => {
    http.get({ host: '127.0.0.1', port, path: url, headers, agent: false }, r => { let t = ''; r.on('data', d => t += d); r.on('end', () => ok({ code: r.statusCode || 0, text: t, keep: r.headers['cache-control'], type: r.headers['content-type'] || '', tag: r.headers.etag ?? null, date: r.headers['last-modified'] ?? null })); }).on('error', no);
  });
  // what the browser of the phone asked: the ETag was taken away on the way, only the date was left
  const old = { 'If-Modified-Since': 'Sat, 26 Oct 1985 08:15:00 GMT' };
  for (const url of ['/', '/index.html', '/projects/x', '/monitoring?tab=watch']) { const r = await ask(url, old); assert.deepEqual([r.code, r.keep, r.tag, r.date], [200, 'no-store', null, null], url); assert.match(r.text, /main\.bbb222\.js/); }
  // files with a fingerprint in the name are kept; the page of an older version that asks for a script that is gone opens itself again
  let r = await ask('/static/js/main.bbb222.js'); assert.equal(r.text, 'new'); assert.match(r.keep || '', /max-age=31536000, immutable/);
  r = await ask('/static/js/main.aaa111.js', old); assert.deepEqual([r.code, r.keep], [200, 'no-store']); assert.match(r.type, /javascript/); assert.match(r.text, /location\.reload\(\)/); assert.doesNotThrow(() => new Function(r.text));
  let opened = 0; const kept: Record<string, string> = {}, run = () => new Function('sessionStorage', 'location', r.text)({ getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: unknown) => { kept[k] = String(v); } }, { reload: () => opened++ }); run(); run(); assert.equal(opened, 1, 'once, not for ever');
  for (const url of ['/static/js/9.old.chunk.js', '/static/css/main.aaa111.css', '/static/../secret']) { r = await ask(url); assert.ok(url.includes('..') || r.code === 404, url); assert.ok(!/<script/.test(r.text) || url.includes('..')); }
  // the small files: asked for every time, sent again only when they changed
  r = await ask('/sw.js'); assert.deepEqual([r.text, r.keep, r.date], ['1', 'no-cache', null]); assert.equal((await ask('/sw.js', { 'If-None-Match': r.tag! })).code, 304); assert.equal((await ask('/sw.js', old)).code, 200);
  // the guests' portal hands out only what is named
  assert.equal((await ask('/look.js', {}, two.port)).text, '2'); for (const url of ['/', '/sw.js', '/secret.txt', '/index.html']) assert.equal((await ask(url, {}, two.port)).text, 'portal', url); assert.equal((await ask('/static/js/main.bbb222.js', {}, two.port)).text, 'new');
  one.s.close(); two.s.close(); fs.rmSync(build, { recursive: true, force: true }); console.log('page files: ok');
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
