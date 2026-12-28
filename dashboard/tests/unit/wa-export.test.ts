// Downloading the WhatsApp archive: against a stand-in for Supabase (1000 rows per request, like the real one) and one for R2
import assert from 'assert';
import { execFileSync } from 'child_process';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-'));
const contacts = [
  { phone: '96890000001', display_name: 'سالم / أبو <b>خالد</b> 😀', consent_status: 'consented', recording: true },
  { phone: '96890000002', display_name: null, consent_status: 'pending', recording: null },
  { phone: 'lid:777', display_name: '', consent_status: 'pending', recording: null },
  { phone: '96890000009', display_name: 'بدون رسايل', consent_status: 'pending', recording: false },
];
const files: Record<string, Buffer> = {}; const messages: any[] = [];
const add = (phone: string, sent_at: string, x: any) => messages.push({ id: messages.length + 1, wa_message_id: `w${messages.length}`, phone, direction: 'in', msg_type: 'text', body: null, media_path: null, media_mime: null, media_bytes: null, duration_sec: null, sender_name: null, sent_at, ...x });
const at = (min: number) => new Date(Date.UTC(2026, 11, 1, 0, 0) + min * 60e3).toISOString();
for (let i = 0; i < 2300; i++) add('96890000001', at(i * 10), { direction: i % 3 ? 'in' : 'out', body: `رسالة ${i}` });
messages[5].body = '<script>alert(1)</script> "x" & \'y\'\nسطر ثاني'; messages[6].body = 'شوف https://example.com/a?x=1&y=2، حلو';
for (let i = 0; i < 9; i++) { const p = `c/2026-12/v (${i}).ogg`; files[p] = Buffer.from(Array.from({ length: 5000 + i }, (_, k) => (k * 7 + i) % 256)); add('96890000001', at(23000 + i), { msg_type: 'audio', media_path: p, media_mime: 'audio/ogg; codecs=opus', media_bytes: 5000 + i, duration_sec: 65 }); }
delete files['c/2026-12/v (4).ogg'];
add('96890000002', at(24000), { body: 'hello' }); add('96890000002', at(24001), { msg_type: 'image', body: 'صورة البيت' }); add('lid:777', at(24002), { body: 'من رقم مخفي' });

let failPage = -1, media = 0, flaky = 2; const seen: string[] = [];
const db = http.createServer((q, r) => {
  const u = new URL(q.url!, 'http://x'), p = u.searchParams, table = u.pathname.split('/').pop(); seen.push(q.url!);
  assert.strictEqual(q.headers.authorization, 'Bearer key');
  let rows: any[] = (table === 'contacts' ? contacts : messages).slice();
  for (const [k, v] of p) {
    if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
    if (v.startsWith('eq.')) rows = rows.filter(m => String(m[k]) === v.slice(3)); else if (v.startsWith('gte.')) rows = rows.filter(m => m[k] >= v.slice(4)); else if (v.startsWith('lte.')) rows = rows.filter(m => m[k] <= v.slice(4));
    else if (v === 'not.is.null') rows = rows.filter(m => m[k] != null); else if (v.startsWith('in.(')) { const s = v.slice(4, -1).split(',').map(x => x.replace(/"/g, '')); rows = rows.filter(m => s.includes(m[k])); } else throw new Error('unknown filter ' + k + v);
  }
  const order = (p.get('order') || '').split(',').filter(Boolean).map(o => o.split('.'));
  rows.sort((a, b) => { for (const [c, d] of order) if (a[c] !== b[c]) return (a[c] < b[c] ? -1 : 1) * (d === 'desc' ? -1 : 1); return 0; });
  const total = rows.length, off = +(p.get('offset') || 0); rows = rows.slice(off, off + Math.min(+(p.get('limit') || 1000), 1000));
  if (failPage === off && table === 'messages' && /body/.test(p.get('select') || '')) { r.statusCode = 500; return r.end('{"message":"down"}'); }
  const cols = p.get('select')!; if (cols !== '*') rows = rows.map(m => Object.fromEntries(cols.split(',').map(c => [c, m[c]])));
  r.setHeader('content-range', `${off}-${off + rows.length - 1}/${total}`); r.end(JSON.stringify(rows));
});
const r2 = http.createServer((q, r) => {
  const u = new URL(q.url!, 'http://x'); media++; assert.ok(u.searchParams.get('X-Amz-Signature'));
  const key = decodeURIComponent(u.pathname).replace('/bucket/', '');
  if (key.includes('(2)') && flaky-- > 0) { r.statusCode = 503; return r.end(); }
  if (!files[key]) { r.statusCode = 404; return r.end(); }
  r.end(files[key]);
});
const listen = (s: http.Server) => new Promise<number>(ok => s.listen(0, '127.0.0.1', () => ok((s.address() as any).port)));

async function main() {
  const [a, b] = [await listen(db), await listen(r2)];
  fs.writeFileSync(path.join(dir, '.env'), `SUPABASE_URL=http://127.0.0.1:${a}\nSUPABASE_SERVICE_ROLE_KEY=key\nR2_ENDPOINT=http://127.0.0.1:${b}\nR2_ACCOUNT_ID=acc\nR2_ACCESS_KEY_ID=id\nR2_SECRET_ACCESS_KEY=sec\nR2_BUCKET=bucket\n`);
  process.env.WA_BOT_ENV = path.join(dir, '.env');
  const express = (await import('express')).default; const routes = (await import('../../src/server/routes/waArchive')).default;
  const app = express(); app.use('/wa', routes); const web = http.createServer(app); const base = `http://127.0.0.1:${await listen(web)}/wa`;
  const get = async (u: string) => { const r = await fetch(base + u); return { r, b: Buffer.from(await r.arrayBuffer()) }; };
  const nameFrom = (r: Response) => decodeURIComponent(/filename\*=UTF-8''(.+)$/.exec(r.headers.get('content-disposition') || '')![1]);
  const count = (s: string, re: RegExp) => (s.match(re) || []).length;

  // the list is complete although it is longer than one request
  const list = JSON.parse((await get('/chats')).b.toString()); assert.strictEqual(list.totalMessages, 2312);
  assert.deepStrictEqual(list.chats.map((c: any) => [c.phone, c.count]), [['lid:777', 1], ['96890000002', 2], ['96890000001', 2309]]);

  // before the download
  const info = JSON.parse((await get('/export/info?phone=96890000001')).b.toString()); assert.deepStrictEqual([info.messages, info.voice, info.withoutFile], [2309, 9, 0]);
  assert.ok(JSON.parse((await get('/export/info?voice=0')).b.toString()).bytes < JSON.parse((await get('/export/info')).b.toString()).bytes);

  // one chat
  let { r, b: body } = await get('/export?phone=96890000001&tz=Asia/Kuala_Lumpur'); let page = body.toString('utf8');
  assert.strictEqual(r.status, 200); assert.match(nameFrom(r), /^واتساب - سالم أبو b خالد b - 96890000001 - \d{4}-\d\d-\d\d\.html$/);
  assert.strictEqual(count(page, /<div class="m/g), 2309, 'every message once'); assert.strictEqual(count(page, /<div class="m o"/g), 767);
  const order = [...page.matchAll(/رسالة (\d+)</g)].map(m => +m[1]); assert.ok(order.every((n, i) => !i || n > order[i - 1]), 'in order'); assert.strictEqual(order.length, 2298);
  assert.ok(!/<script|<b>/.test(page), 'text from other people stays text'); assert.ok(page.includes('&#60;script&#62;alert(1)&#60;/script&#62; &#34;x&#34; &#38; &#39;y&#39;\nسطر ثاني'));
  assert.ok(page.includes('<a href="https://example.com/a?x=1&#38;y=2" target="_blank" rel="noopener noreferrer">https://example.com/a?x=1&#38;y=2</a>، حلو'));
  const sounds = [...page.matchAll(/src="data:audio\/ogg;base64,([^"]+)"/g)].map(m => Buffer.from(m[1], 'base64')); assert.strictEqual(sounds.length, 8, 'all but the lost one, also the one that needed a second try');
  assert.ok(sounds[0].equals(files['c/2026-12/v (0).ogg']) && sounds[2].equals(files['c/2026-12/v (2).ogg']) && sounds[7].equals(files['c/2026-12/v (8).ogg']));
  assert.strictEqual(count(page, /ما قدرت أجيب ملفها\)/g), 1); assert.ok(page.includes('1 صوتية ما قدرت أجيب ملفها وقت التنزيل')); assert.ok(page.trimEnd().endsWith('</html>'));
  assert.ok(/الثلاثاء، 1 ديسمبر 2026/.test(page) && page.indexOf('8:00 ص') > 0, 'days and hours follow the time zone of the person');

  // without voice notes, and only a part of the time
  media = 0; page = (await get('/export?phone=96890000001&voice=0')).b.toString(); assert.strictEqual(media, 0); assert.ok(!page.includes('<audio') && /<i>صوتية<\/i><time>[^<]+ · 1:05</.test(page));
  page = (await get(`/export?phone=96890000001&from=${at(100)}&to=${at(200)}`)).b.toString(); assert.strictEqual(count(page, /<div class="m/g), 11);
  const none = await get(`/export?phone=96890000001&from=2027-01-01`); assert.strictEqual(none.r.status, 404); assert.ok(JSON.parse(none.b.toString()).error);

  // everything
  ({ r, b: body } = await get('/export?tz=Asia/Kuala_Lumpur')); assert.match(nameFrom(r), /^أرشيف واتساب - \d{4}-\d\d-\d\d\.zip$/);
  const zip = path.join(dir, 'all.zip'); fs.writeFileSync(zip, body); execFileSync('unzip', ['-tq', zip]);
  const inside = JSON.parse(execFileSync('python3', ['-I', '-c', 'import zipfile,json,sys\nz=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None\nprint(json.dumps({n:z.read(n).decode("utf-8") for n in z.namelist()}))', zip], { maxBuffer: 1e9 }).toString()) as Record<string, string>;
  assert.deepStrictEqual(Object.keys(inside), ['سالم أبو b خالد b - 96890000001.html', '96890000002.html', 'lid 777.html', 'نسخة احتياطية/messages.json', 'نسخة احتياطية/contacts.json', 'ملاحظة.txt']);
  assert.deepStrictEqual(JSON.parse(inside['نسخة احتياطية/messages.json']), messages); assert.strictEqual(JSON.parse(inside['نسخة احتياطية/contacts.json']).length, 4);
  assert.strictEqual(count(inside['سالم أبو b خالد b - 96890000001.html'], /<div class="m/g), 2309); assert.ok(inside['96890000002.html'].includes('<i>صورة</i>') && inside['96890000002.html'].includes('صورة البيت') && inside['lid 777.html'].includes('رقم مخفي'));

  // the database stops answering halfway: a failed download, never half a file that looks fine
  failPage = 2000; await assert.rejects(get('/export?phone=96890000001&voice=0')); await assert.rejects(get('/export?voice=0'));
  failPage = 0; await assert.rejects(get('/export?phone=96890000001')); failPage = -1;

  // the person cancels: the work stops
  const stop = new AbortController(); const part = await fetch(`${base}/export`, { signal: stop.signal }); await part.body!.getReader().read(); stop.abort(); await new Promise(x => setTimeout(x, 300)); const before = seen.length; await new Promise(x => setTimeout(x, 700)); assert.strictEqual(seen.length, before, 'still working after cancel');

  // one voice note under a readable name
  const link = JSON.parse((await get(`/media?path=${encodeURIComponent('c/2026-12/v (0).ogg')}&save=${encodeURIComponent('صوتية سالم 23/12')}`)).b.toString()).url as string;
  assert.ok(new URL(link).searchParams.get('response-content-disposition')!.includes(encodeURIComponent('صوتية سالم 23 12.ogg')));
  assert.strictEqual((await get('/media?path=../x')).r.status, 400);
  for (const s of [db, r2, web]) { s.closeAllConnections(); s.close(); } fs.rmSync(dir, { recursive: true, force: true }); console.log('wa-export: all tests passed');
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
