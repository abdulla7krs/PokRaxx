// The dashboard over the internet, for one person: every request needs a pass that Cloudflare signed, for this application, for the owner, and that has not
// run out. Here a stand-in for Cloudflare signs passes with its own keys; everything that is not exactly right must end outside, before the dashboard sees it.
import assert from 'assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'owner-door-')); process.env.EZPM2GUI_CONFIG_DIR = dir;
  const { KeyRing, readPass, parseKeys } = await import('../../src/server/owner/pass'), { startOwnerDoor, startLocalDoor, parseSettings, ownerDoorState } = await import('../../src/server/owner/ownerDoor');
  const { saveAuthConfig, removeAuthConfig, hashPassword } = await import('../../src/server/utils/auth-state'); const { Server: IO } = await import('socket.io'); const WebSocket = require('ws');
  const guard = setTimeout(() => { console.error('took too long'); process.exit(1); }, 60000), wait = (ms: number) => new Promise(r => setTimeout(r, ms));
  const pair = () => crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), cf = pair(), thief = pair(), next = pair(), b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const HOST = 'server.example.com', TEAM = 'owner.cloudflareaccess.com', AUD = 'ab'.repeat(32), ME = 'owner@example.com', set = { host: HOST, team: TEAM, aud: AUD, email: ME }, now = () => Math.floor(Date.now() / 1000);
  const good = () => ({ aud: [AUD], email: ME, exp: now() + 3600, iat: now() - 5, nbf: now() - 5, iss: `https://${TEAM}`, type: 'app', identity_nonce: 'x', sub: 'me', country: 'OM' });
  const sign = (c: any, key = cf.privateKey, head: any = {}) => { const s = `${b64({ alg: 'RS256', kid: 'k1', typ: 'JWT', ...head })}.${b64(c)}`; return `${s}.${crypto.sign('sha256', Buffer.from(s), key).toString('base64url')}`; };
  const jwks = (...k: [string, crypto.KeyObject][]) => JSON.stringify({ keys: k.map(([kid, key]) => ({ ...key.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' })) });

  // ---- the pass itself
  const keys = parseKeys(jwks(['k1', cf.publicKey])), why = (t: unknown, at?: number) => { const v = readPass(t, set, keys, at); assert.equal(!!v.pass, !v.why); return v.why; };
  assert.equal(why(sign(good())), ''); assert.equal(why(sign({ ...good(), aud: AUD, email: 'Owner@Example.com' })), '', 'capital letters do not matter');
  const bad: [string, unknown][] = [['nothing', undefined], ['empty', ''], ['a word', 'abc'], ['two parts', 'a.b'], ['a list', [sign(good())]], ['two passes', `${sign(good())}, ${sign(good())}`], ['too long', sign({ ...good(), x: 'y'.repeat(9000) })],
    ['another signer', sign(good(), thief.privateKey)], ['unknown key', sign(good(), cf.privateKey, { kid: 'k9' })], ['no key name', sign(good(), cf.privateKey, { kid: undefined })], ['critical extension', sign(good(), cf.privateKey, { crit: ['x'] })],
    ['alg none', `${b64({ alg: 'none', kid: 'k1' })}.${b64(good())}.`], ['alg none, signed', sign(good(), cf.privateKey, { alg: 'none' })], ['lower case alg', sign(good(), cf.privateKey, { alg: 'rs256' })],
    ['shared secret made of the public key', (() => { const s = `${b64({ alg: 'HS256', kid: 'k1' })}.${b64(good())}`; return `${s}.${crypto.createHmac('sha256', cf.publicKey.export({ type: 'spki', format: 'pem' })).update(s).digest('base64url')}`; })()],
    ['changed after signing', (() => { const [h, , s] = sign({ ...good(), email: 'other@example.com' }).split('.'); return `${h}.${b64(good())}.${s}`; })()], ['another person', sign({ ...good(), email: 'other@example.com' })], ['two people', sign({ ...good(), email: [ME] })], ['no person', sign({ ...good(), email: undefined })],
    ['a machine', sign({ ...good(), email: undefined, common_name: 'token.access' })], ['longer address', sign({ ...good(), email: `x${ME}` })], ['ends like the owner', sign({ ...good(), email: `${ME}.evil.com` })], ['another application', sign({ ...good(), aud: ['cd'.repeat(32)] })], ['no application', sign({ ...good(), aud: undefined })],
    ['another team', sign({ ...good(), iss: 'https://evil.cloudflareaccess.com' })], ['a team that starts the same', sign({ ...good(), iss: `https://${TEAM}.evil.com` })], ['the whole team login', sign({ ...good(), type: 'org' })],
    ['ran out', sign({ ...good(), exp: now() - 1 })], ['no end', sign({ ...good(), exp: undefined })], ['end as text', sign({ ...good(), exp: '9999999999' })], ['from tomorrow', sign({ ...good(), iat: now() + 3600 })], ['valid from tomorrow', sign({ ...good(), nbf: now() + 3600 })], ['not an object', `${b64([1])}.${b64(good())}.AA`]];
  for (const [n, t] of bad) assert.ok(why(t), `let in: ${n}`); assert.ok(why(sign(good()), Date.now() + 2 * 36e5), 'the same pass two hours later');
  assert.throws(() => parseKeys('{"keys":[]}')); assert.throws(() => parseKeys('<html>')); assert.throws(() => parseKeys(jwks(['weak', crypto.generateKeyPairSync('rsa', { modulusLength: 1024 }).publicKey])), 'a weak key does not count');

  // ---- Cloudflare changes its keys now and then; when it cannot be reached nobody gets in, and strangers cannot make us ask all the time
  let asked = 0, answer: () => Promise<string> = async () => jwks(['k1', cf.publicKey]); const ring = () => new KeyRing(TEAM, u => { asked++; assert.equal(u, `https://${TEAM}/cdn-cgi/access/certs`); return answer(); });
  const r1 = ring(); assert.ok((await r1.check(sign(good()), set)).pass); assert.equal(asked, 1); assert.ok((await r1.check(sign(good()), set)).pass); assert.equal(asked, 1, 'remembered');
  for (let i = 0; i < 50; i++) assert.equal((await r1.check(sign(good(), thief.privateKey, { kid: `x${i}` }), set)).why, 'unknown key'); assert.equal(asked, 1, 'fifty strangers, no new question');
  (r1 as any).tried = 0; answer = async () => jwks(['k1', cf.publicKey], ['k2', next.publicKey]); assert.ok((await r1.check(sign(good(), next.privateKey, { kid: 'k2' }), set)).pass, 'the new key is found by itself'); assert.equal(asked, 2);
  const r2 = ring(); answer = async () => { throw new Error('offline'); }; assert.match((await r2.check(sign(good()), set)).why, /offline/); answer = async () => '<html>'; (r2 as any).tried = 0; assert.ok(!(await r2.check(sign(good()), set)).pass);
  (r1 as any).at = Date.now() - 8 * 864e5; (r1 as any).tried = Date.now(); assert.ok(!(await r1.check(sign(good()), set)).pass, 'keys that could not be renewed for a week do not count any more'); answer = async () => jwks(['k1', cf.publicKey]);

  // ---- the settings
  for (const j of [{}, { ...set, enabled: false }, { ...set, host: 'a b' }, { ...set, team: 'evil.com' }, { ...set, team: 'x.cloudflareaccess.com.evil.com' }, { ...set, aud: 'short' }, { ...set, email: 'a@b' }, { ...set, email: 'a@b.com,c@d.com' }, { ...set, email: ['a@b.com'], aud: '' }]) assert.equal(parseSettings(JSON.stringify(j)), null, JSON.stringify(j));
  assert.equal(parseSettings('nonsense'), null); assert.deepEqual(parseSettings(JSON.stringify({ ...set, email: ' Owner@Example.com ' })), set);

  // ---- the door
  let reached = 0; const dash = http.createServer((q, s) => { reached++; let b = ''; q.on('data', d => b += d); q.on('end', () => s.end(`dashboard ${q.method} ${q.url} ${b}`)); }), io = new IO(dash); io.on('connection', s => s.on('hello', (x, back) => back(`hi ${x}`)));
  const port = 22000 + process.pid % 20000, entries: any[] = [], file = path.join(dir, 'owner-door.json'), settings = async (v: unknown) => { fs.writeFileSync(file, typeof v === 'string' ? v : JSON.stringify(v)); await wait(2100); };
  const errors: string[] = [], real = console.error; console.error = (...a: any[]) => { errors.push(a.join(' ')); };
  const door = startOwnerDoor(dash, { port, keys: () => ring(), onEntry: e => entries.push(e), checkEveryMs: 100 }); await new Promise(r => door.listening ? r(0) : door.once('listening', r));
  const ask = (o: { token?: string | null; path?: string; method?: string; body?: string; headers?: any } = {}) => new Promise<{ code: number; text: string; headers: any }>((ok, no) => {
    const h: any = { Host: HOST, 'cf-connecting-ip': '203.0.113.9', 'cf-ipcountry': 'OM', 'user-agent': 'Phone', ...(o.token === null ? {} : { 'cf-access-jwt-assertion': o.token ?? sign(good()) }), ...o.headers }; for (const k in h) if (h[k] === undefined) delete h[k];
    const q = http.request({ host: '127.0.0.1', port, path: o.path || '/', method: o.method || 'GET', agent: false, headers: h }, x => { let d = ''; x.on('data', c => d += c); x.on('end', () => ok({ code: x.statusCode || 0, text: d, headers: x.headers })); }); q.on('error', no); q.end(o.body);
  });
  const shut = async (code: number, o: any, msg: string) => { const before = reached, r = await ask(o); assert.equal(r.code, code, msg); assert.ok(!/dashboard|owner|example/i.test(r.text + JSON.stringify(r.headers)), `says too much: ${msg}`); assert.equal(reached, before, `the dashboard saw it: ${msg}`); };
  await shut(404, {}, 'no settings file'); await settings(set); await shut(503, {}, 'a dashboard without a password stays closed, even for the owner');
  const salt = 'aa'.repeat(32); saveAuthConfig({ hash: hashPassword('secret', salt), salt });
  let r = await ask({ path: '/api/processes?x=1' }); assert.deepEqual([r.code, r.text], [200, 'dashboard GET /api/processes?x=1 ']); assert.equal(r.headers['cache-control'], 'no-store'); for (const h of ['strict-transport-security', 'content-security-policy', 'x-frame-options', 'referrer-policy']) assert.ok(r.headers[h], h);
  r = await ask({ method: 'POST', body: 'x'.repeat(200000), headers: { Origin: `https://${HOST}`, 'Sec-Fetch-Site': 'same-origin' } }); assert.equal(r.text.length, 'dashboard POST / '.length + 200000, 'what is sent arrives whole');
  await shut(403, { token: null }, 'no pass'); for (const [n, t] of bad) if (typeof t === 'string') await shut(403, { token: t }, n);
  await shut(404, { headers: { Host: 'dev.example.com' } }, 'the name of another site'); await shut(404, { headers: { Host: `${HOST}.evil.com` } }, 'a name that starts the same'); assert.equal((await ask({ headers: { Host: `${HOST}:443` } })).code, 200);
  // the pass lies in a cookie, so other pages could send it along: the public sites under the same name most of all
  const page = (site: string, mode: string, dest: string, more = {}) => ({ headers: { 'Sec-Fetch-Site': site, 'Sec-Fetch-Mode': mode, 'Sec-Fetch-Dest': dest, ...more } });
  await shut(403, { ...page('same-site', 'no-cors', 'empty'), path: '/api/processes' }, 'another site of the same domain reads'); await shut(403, { ...page('cross-site', 'cors', 'empty', { Origin: 'https://evil.com' }) }, 'a strange page reads'); await shut(403, { ...page('cross-site', 'no-cors', 'image') }, 'as a picture'); await shut(403, { ...page('same-site', 'navigate', 'iframe') }, 'in a frame');
  await shut(403, { method: 'POST', ...page('same-site', 'navigate', 'document', { Origin: 'https://dev.example.com' }) }, 'a form on another site'); await shut(403, { method: 'POST', headers: { Origin: 'null' } }, 'a form without a sender'); await shut(403, { method: 'POST', ...page('cross-site', 'navigate', 'document') }, 'a form, no origin');
  assert.equal((await ask(page('cross-site', 'navigate', 'document'))).code, 200, 'coming back from the Google page');
  // once the page has been open, its background worker passes every opening on, and the browser then calls the destination "empty"
  assert.equal((await ask(page('cross-site', 'navigate', 'empty'))).code, 200, 'coming back from the Google page, the second time'); assert.equal((await ask(page('same-origin', 'navigate', 'empty'))).code, 200, 'typed, the second time');
  await shut(403, { method: 'POST', ...page('cross-site', 'navigate', 'empty') }, 'a form through the worker'); await shut(403, page('cross-site', 'navigate', 'iframe'), 'inside another page');
  assert.equal((await ask(page('none', 'navigate', 'document'))).code, 200, 'typed'); assert.equal((await ask(page('same-origin', 'cors', 'empty'))).code, 200);
  await shut(403, { method: 'DELETE', path: '/api/auth/remove' }, 'taking the password away'); await shut(403, { method: 'POST', path: '/api/auth/pin/verify?x' }, 'the short PIN');

  // ---- live connections: the same rules, and they end with the pass and with the settings
  const live = (token: string | null, origin?: string, more: any = {}) => new Promise<any>(ok => { const w = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`, { origin, headers: { Host: HOST, ...(token ? { 'cf-access-jwt-assertion': token } : {}), ...more } }); w.on('message', () => ok(w)); w.on('unexpected-response', (_: any, x: any) => { ok(x.statusCode); w.terminate(); }); w.on('error', () => ok('error')); });
  const O = `https://${HOST}`; assert.equal(await live(null, O), 403); assert.equal(await live(sign(good(), thief.privateKey), O), 403); assert.equal(await live(sign(good()), 'https://dev.example.com'), 403, 'opened by another site'); assert.equal(await live(sign(good())), 403, 'no origin'); assert.equal(await live(sign(good()), O, { Host: 'dev.example.com' }), 404);
  const short = await live(sign({ ...good(), exp: now() + 2 }), O), long = await live(sign(good()), O); assert.equal(typeof short, 'object'); assert.equal(typeof long, 'object'); let gone = 0; short.on('close', () => gone++); long.on('close', () => gone += 10);
  await wait(2600); assert.equal(gone, 1, 'the one whose pass ran out is closed, the other stays'); await settings({ ...set, enabled: false }); await wait(200); assert.equal(gone, 11, 'switched off: closed at once'); await shut(404, {}, 'switched off');
  await settings({ ...set, email: 'new@example.com' }); await shut(403, {}, 'another owner now'); await settings(set); assert.equal((await ask()).code, 200); removeAuthConfig(); await shut(503, {}, 'the password is gone'); saveAuthConfig({ hash: hashPassword('secret', salt), salt });

  // ---- who came in is noted once per sign-in, refusals at most once a minute, and nothing in it comes unfiltered from outside
  const before = entries.length, t = sign({ ...good(), iat: now() - 9 }); await ask({ token: t }); await ask({ token: t }); assert.equal(entries.length, before + 1); await ask({ token: sign({ ...good(), iat: now() - 11 }), headers: { 'cf-connecting-ip': '1.2.3.4<script>', 'user-agent': 'a\u00ffb' } });
  assert.deepEqual([entries[0].country, entries[0].ip, entries[0].browser], ['OM', '203.0.113.9', 'Phone']); assert.ok(!/[<>]/.test(entries[entries.length - 1].ip)); assert.ok(errors.filter(e => /refused/.test(e)).length <= 2, `${errors.length} lines`); assert.ok(!errors.join().includes(t.split('.')[2]), 'no pass in the log'); console.error = real;

  // ---- the entrance for the USB cable: only this phone, only under its own name
  const lp = port + 1, local = startLocalDoor(dash, lp); await new Promise(r => local.listening ? r(0) : local.once('listening', r));
  const near = (host: string) => new Promise<string>(ok => { const s = net.connect(lp, '127.0.0.1', () => s.write(`GET /a HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`)); let d = ''; s.on('data', c => d += c); s.on('close', () => ok(d)); });
  assert.match(await near(`localhost:${lp}`), /200 OK[\s\S]*dashboard GET \/a/); for (const h of [`127.0.0.1:${lp}`, 'localhost:18101', '127.0.0.1']) assert.match(await near(h), /200 OK/, h);
  for (const h of ['evil.com', `evil.com:${lp}`, 'localhost.evil.com', '127.0.0.1.evil.com', 'localhost:1@evil.com', '192.168.0.20:3101', '100.64.0.1:3101']) assert.match(await near(h), /^HTTP\/1.1 404/, h);
  assert.equal((local.address() as any).address, '127.0.0.1'); assert.equal((door.address() as any).address, '127.0.0.1');
  // what the page about the server says about the door
  assert.deepEqual(ownerDoorState(), { host: HOST, why: '' }); removeAuthConfig(); assert.match(ownerDoorState()?.why || '', /كلمة سر/); saveAuthConfig({ hash: hashPassword('secret', salt), salt }); await settings({ ...set, enabled: false }); assert.match(ownerDoorState()?.why || '', /مقفّل/); await settings(set); assert.equal(ownerDoorState()?.why, '');
  clearTimeout(guard); fs.rmSync(dir, { recursive: true, force: true }); console.log(`owner door: ok (${bad.length} false passes refused, ${asked} questions to Cloudflare)`);
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
