// Logs bit by bit, older log files, and the measurements of a day and a week.
import assert from 'assert/strict';
import fs from 'fs';
import http from 'http';
import path from 'path';
import zlib from 'zlib';
import express from 'express';
import { fakePhone, fakePm2, program } from './helpers/fake-pm2';

async function main() {
  const phone = fakePhone(), at = (n: string) => path.join(phone.pm2, 'logs', n), logs = (n: string) => ({ pm_out_log_path: at(`${n}-out.log`), pm_err_log_path: at(`${n}-error.log`) });
  fakePm2([program(1, 'bot', logs('bot')), program(2, 'bot-2', logs('bot-2'))]);
  const { tailFile } = await import('../../src/server/utils/tailFile');

  // 1. bit by bit
  const f = at('bot-out.log'); assert.deepEqual(tailFile(f), { text: '', to: 0, size: 0, fresh: true }); assert.equal(tailFile(undefined).fresh, true);
  fs.writeFileSync(f, 'one\ntwo\n'); let t = tailFile(f); assert.equal(t.text, 'one\ntwo\n'); assert.equal(t.to, 8);
  assert.deepEqual(tailFile(f, t.to), { text: '', to: 8, size: 8, fresh: false }, 'nothing new'); fs.appendFileSync(f, 'thr'); t = tailFile(f, 8); assert.deepEqual([t.text, t.fresh], ['thr', false]); fs.appendFileSync(f, 'ee\n'); t = tailFile(f, t.to); assert.equal(t.text, 'ee\n', 'a line that came in two parts');
  const word = Buffer.from('مرحبا😀'); for (let cut = 1; cut < word.length; cut++) { fs.writeFileSync(f, word.subarray(0, cut)); const a = tailFile(f); fs.writeFileSync(f, word); const b = tailFile(f, a.to); assert.equal(a.text + b.text, 'مرحبا😀', `cut after ${cut} bytes`); assert.ok(!/\ufffd/.test(a.text)); }
  fs.writeFileSync(f, 'new\n'); t = tailFile(f, 500); assert.deepEqual([t.text, t.fresh], ['new\n', true], 'the file was cut: start over');
  for (const odd of [-1, NaN, 1.5]) assert.equal(tailFile(f, odd).fresh, true);
  fs.writeFileSync(f, Array.from({ length: 9999 }, (_, i) => `line ${i}`).join('\n') + '\n'); t = tailFile(f, undefined, 1000); assert.match(t.text, /^line \d+\n/); assert.ok(t.text.endsWith('line 9998\n')); assert.equal(tailFile(f, 0, 1000, 5000).fresh, true, 'too far behind: jump to the end');

  // 2. the addresses
  const app = express(); app.use('/api', (await import('../../src/server/routes/programLogs')).default); const server = http.createServer(app); await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const get = async (url: string) => { const r = await fetch(`http://127.0.0.1:${(server.address() as any).port}/api${url}`), b = await r.text(); let j: any; try { j = JSON.parse(b); } catch { j = b; } return { status: r.status, body: j, headers: r.headers }; };
  fs.writeFileSync(f, 'a\nb\n'); let r = await get('/logs/1/out/tail'); assert.equal(r.body.text, 'a\nb\n'); assert.equal(r.body.path, f); r = await get(`/logs/1/out/tail?from=${r.body.to}`); assert.equal(r.body.text, ''); assert.equal((await get('/logs/9/out/tail')).status, 404); assert.equal((await get('/logs/all/out/tail')).status, 404);
  assert.equal((await get('/logs/1/out/download')).body, 'a\nb\n'); assert.equal((await get('/logs/1/err/download')).status, 404);
  // only this program's files, also the packed ones; nothing outside the list can be opened
  fs.writeFileSync(at('bot-2-out.log'), 'other\n'); fs.writeFileSync(at('bot-out__2026-12-20_00-00-00.log'), 'old 1\nold 2\n'); fs.writeFileSync(at('bot-out__2026-12-19_00-00-00.log.gz'), zlib.gzipSync('older\n')); fs.writeFileSync(at('bot-out-notes.log'), 'x'); fs.writeFileSync(path.join(phone.root, 'secret.log'), 'secret');
  r = await get('/log-files/1'); assert.deepEqual(r.body.files.map((x: any) => x.name).sort(), ['bot-out.log', 'bot-out__2026-12-19_00-00-00.log.gz', 'bot-out__2026-12-20_00-00-00.log']); assert.equal(r.body.files.find((x: any) => x.name === 'bot-out.log').current, true);
  assert.deepEqual((await get('/log-files/1/bot-out__2026-12-20_00-00-00.log?lines=1')).body, { text: 'old 2', shown: 1, total: 2 }); assert.equal((await get('/log-files/1/bot-out__2026-12-19_00-00-00.log.gz')).body.text, 'older'); r = await get('/log-files/1/bot-out__2026-12-19_00-00-00.log.gz/download'); assert.equal(r.body, 'older\n'); assert.match(r.headers.get('content-disposition')!, /filename="bot-out__2026-12-19_00-00-00\.log"/);
  for (const bad of ['bot-2-out.log', 'secret.log', encodeURIComponent('../../secret.log'), encodeURIComponent(path.join(phone.root, 'secret.log'))]) assert.equal((await get(`/log-files/1/${bad}`)).status, 404, bad); server.close();

  // 3. measurements: averages per step, the highest value, gaps, a restart in between, and gone with the project
  const { MetricsHistoryStore } = await import('../../src/server/utils/metrics-history'), file = path.join(phone.config, 'program-history.json'), store = new MetricsHistoryStore(() => file), T = Date.UTC(2027, 0, 5, 5, 0, 0), M = 60e3;
  const reading = (cpu: number, memory: number, status = 'online') => [{ name: 'bot', pm2_env: { status }, monit: { cpu, memory } }, { name: 'cron-1', pm2_env: { status: 'online' }, monit: { cpu: 1, memory: 1 } }];
  store.record(reading(10, 100), T); store.record(reading(30, 300), T + M); store.record(reading(5, 200), T + 6 * M);
  assert.deepEqual(store.get('bot', 'live', T + 6 * M).map(x => x[1]), [10, 30, 5]); assert.deepEqual(store.get('bot', 'day', T + 6 * M), [[T, 20, 200, 30], [T + 5 * M, 5, 200, 5]]); assert.deepEqual(store.get('bot', 'week', T + 6 * M), [[T, 15, 200, 30]]); assert.deepEqual(store.names(), ['bot'], 'scheduled jobs are not measured');
  store.record(reading(0, 0, 'stopped'), T + 12 * M); assert.equal(store.get('bot', 'day', T + 12 * M).length, 2, 'stopped: a gap, not a zero');
  store.save(T + 13 * M); assert.equal(fs.statSync(file).mode & 0o777, 0o600); const later = new MetricsHistoryStore(() => file); later.record(reading(50, 400), T + 20 * M); assert.deepEqual(later.get('bot', 'day', T + 20 * M).map(x => x[0]), [T, T + 5 * M, T + 20 * M], 'goes on after a restart');
  const cut = new MetricsHistoryStore(() => file + '2'); cut.record(reading(10, 100), T); cut.save(T + M); const on = new MetricsHistoryStore(() => file + '2'); on.record(reading(30, 300), T + 2 * M); assert.deepEqual(on.get('bot', 'day', T + 2 * M), [[T, 20, 200, 30]], 'a step cut by a restart is one step');
  assert.equal(later.get('bot', 'day', T + 26 * 60 * M).length, 0, 'older than a day'); assert.equal(later.get('bot', 'week', T + 26 * 60 * M).length > 0, true);
  for (let i = 0; i < 400; i++) later.record(reading(1, 1), T + (30 + 5 * i) * M); assert.ok(later.get('bot', 'day', T + (30 + 5 * 399) * M).length <= 289); later.forget('bot'); assert.deepEqual(later.get('bot', 'week'), []); assert.equal(fs.readFileSync(file, 'utf8'), '{}');
  console.log('program logs and history: ok');
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
