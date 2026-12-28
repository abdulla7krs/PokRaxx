// @group KeyDoor : the dashboard over the internet for whoever owns this server, opened with his fingerprint.
//   browser -> tunnel (Cloudflare, or ngrok) -> 127.0.0.1:3203, this door -> the dashboard, which asks for its password as well
// A fingerprint can only be added with a code that is made on this phone itself (over the USB cable, or from inside the open dashboard), works once and
// for ten minutes. Until there is one, the door stays shut. What is kept here is the public half of the key: it is of no use to anybody else.
// An address that changes with every start cannot keep a fingerprint (the browser ties it to the address): there the code itself lets in, once.
// Settings: key-door.json in the config folder, { host, kind, keys }. Nothing secret in it.
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import type { Socket } from 'net';
import type { Duplex } from 'stream';
import { configPath } from '../utils/config-dir';
import { isPasswordConfigured } from '../utils/auth-state';
import { HEADERS, NEVER, opened } from './ownerDoor';

export type DoorKind = 'cloudflare' | 'ngrok' | 'quick';
export interface DoorKey { id: string; key: string; count: number; transports: string[]; name: string; made: number; used: number }
export interface KeyDoor { host: string; kind: DoorKind; keys: DoorKey[] }
export interface KeyDoorOptions { port?: number; onEntry?: (e: { how: string; ip: string; country: string }) => void; now?: () => number; webauthn?: any }

const FILE = () => configPath('key-door.json'), DAY = 24 * 3600e3, CODE_MS = 10 * 60e3, HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const lower = (v: unknown) => String(v ?? '').trim().toLowerCase(), sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex'), random = (n = 32) => crypto.randomBytes(n).toString('base64url');
let cached: KeyDoor | null = null, stamp = '', looked = 0;
export function keyDoor(): KeyDoor | null { // a change of the file counts within a second, without a restart
  if (Date.now() - looked < 1000) return cached; looked = Date.now();
  try {
    const st = fs.statSync(FILE()), now = `${st.mtimeMs}/${st.size}`; if (now === stamp) return cached; stamp = now; const j = JSON.parse(fs.readFileSync(FILE(), 'utf8')), host = lower(j.host);
    cached = HOST.test(host) && ['cloudflare', 'ngrok', 'quick'].includes(j.kind) && j.enabled !== false ? { host, kind: j.kind, keys: (Array.isArray(j.keys) ? j.keys : []).filter((k: any) => typeof k?.id === 'string' && typeof k?.key === 'string') } : null;
  } catch { stamp = ''; cached = null; }
  return cached;
}
function save(d: KeyDoor): void { fs.writeFileSync(FILE() + '.tmp', JSON.stringify(d, null, 1), { mode: 0o600 }); fs.renameSync(FILE() + '.tmp', FILE()); looked = 0; stamp = ''; }

// ---- the code that lets a new phone in: one at a time, only its hash is kept ----
let code: { hash: string; until: number; tries: number } | null = null, clock: () => number = Date.now;
export function newCode(): { url: string; until: number } | null { const d = keyDoor(); if (!d || !isPasswordConfigured()) return null; const c = random(24); code = { hash: sha(c), until: clock() + CODE_MS, tries: 0 }; return { url: `https://${d.host}/_door/${d.kind === 'quick' ? 'in' : 'add'}#${c}`, until: code.until }; }
// the phone itself (its command line, over the cable) can leave one here too: only the hash is in the file
const CODE_FILE = () => configPath('key-door-code.json'), dropCode = () => { code = null; try { fs.rmSync(CODE_FILE(), { force: true }); } catch { /* gone already */ } };
function fromPhone(): void { try { const j = JSON.parse(fs.readFileSync(CODE_FILE(), 'utf8')); if (/^[0-9a-f]{64}$/.test(j.hash) && j.until > clock() && j.until <= clock() + CODE_MS + 60e3 && code?.hash !== j.hash && (!code || j.until > code.until)) code = { hash: j.hash, until: j.until, tries: 0 }; } catch { /* none there */ } }
const goodCode = (c: unknown): boolean => { fromPhone(); if (!code || code.until < clock() || typeof c !== 'string') return false; const ok = crypto.timingSafeEqual(Buffer.from(sha(c)), Buffer.from(code.hash)); if (!ok && ++code.tries >= 5) dropCode(); return ok; };
export function doorState() { const d = keyDoor(); return d ? { host: d.host, kind: d.kind, waiting: !!code && code.until > clock(), keys: d.keys.map(k => ({ id: k.id, name: k.name, made: k.made, used: k.used })) } : null; }
export function dropKey(id: string): boolean { const d = keyDoor(); if (!d || !d.keys.some(k => k.id === id)) return false; save({ ...d, keys: d.keys.filter(k => k.id !== id) }); for (const [t, v] of passes) if (v.key === id) passes.delete(t); return true; }

const passes = new Map<string, { until: number; key: string; host: string }>(); // who is in: only in memory, so a restart of the dashboard asks again
// what the browser says about its phone. Chrome keeps the model to itself until it is asked for (Accept-CH), and writes only "K" where it used to be
const nameOf = (ua: string, model = '') => (/^[\w .+()-]{3,40}$/.test(model) ? model : /iPhone|iPad/.test(ua) ? 'iPhone' : /Android/.test(ua) ? (/Android[^;)]*;\s*([^;)]+?)(?:\s+Build|\))/.exec(ua)?.[1] || 'Android').replace(/^K$/, 'Android').slice(0, 40) : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : 'Linux');

export function startKeyDoor(main: http.Server, o: KeyDoorOptions = {}): http.Server {
  if (o.now) clock = o.now; const W = o.webauthn || require('./webauthn'), live = new Map<Duplex, string>(), asked = new Map<string, { what: 'add' | 'enter'; until: number }>(), dir = path.join(__dirname, 'door'); let calls: number[] = [], said = 0;
  const ipOf = (req: http.IncomingMessage) => (lower(req.headers['cf-connecting-ip']) || lower(req.headers['x-forwarded-for']).split(',')[0]).replace(/[^0-9a-f.:]/g, '').slice(0, 45) || '?';
  const refuse = (why: string, req: http.IncomingMessage) => { if (Date.now() - said < 60e3) return; said = Date.now(); console.error(`[key door] refused: ${why} (${String(req.method)} from ${ipOf(req)})`); };
  const passOf = (req: http.IncomingMessage) => { const t = /(?:^|;\s*)__Host-pokraxx=([\w-]{20,})/.exec(String(req.headers.cookie || ''))?.[1]; if (!t) return null; const h = sha(t), p = passes.get(h), d = keyDoor(); if (!p || !d || p.host !== d.host || p.until < clock() || (p.key && !d.keys.some(k => k.id === p.key))) { if (p) passes.delete(h); return null; } return { hash: h, ...p }; };
  const send = (res: http.ServerResponse, status: number, body: string | Buffer, type = 'application/json; charset=utf-8', more: Record<string, string | string[]> = {}) => { for (const [k, v] of HEADERS) res.setHeader(k, v); res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...more }); res.end(body); };
  const json = (res: http.ServerResponse, status: number, v: unknown, more = {}) => send(res, status, JSON.stringify(v), undefined, more);
  const body = (req: http.IncomingMessage): Promise<any> => new Promise((ok, no) => { let t = ''; req.setEncoding('utf8'); req.on('data', d => { t += d; if (t.length > 65536) { no(new Error('too big')); req.destroy(); } }); req.on('end', () => { try { ok(JSON.parse(t || '{}')); } catch (e) { no(e); } }); req.on('error', no); });
  const own = (req: http.IncomingMessage, d: KeyDoor) => req.headers.origin === `https://${d.host}`;
  const letIn = (req: http.IncomingMessage, d: KeyDoor, key: string, how: string) => { const t = random(32); passes.set(sha(t), { until: clock() + DAY, key, host: d.host }); for (const [k, v] of passes) if (v.until < clock()) passes.delete(k); try { o.onEntry?.({ how, ip: ipOf(req), country: lower(req.headers['cf-ipcountry']).replace(/[^a-z]/g, '').slice(0, 2).toUpperCase() }); } catch { /* a note, nothing more */ } return { 'Set-Cookie': `__Host-pokraxx=${t}; Path=/; Max-Age=${DAY / 1000}; Secure; HttpOnly; SameSite=Strict` }; };
  const ask = (what: 'add' | 'enter') => { const c = random(32); for (const [k, v] of asked) if (v.until < clock()) asked.delete(k); if (asked.size > 200) asked.clear(); asked.set(c, { what, until: clock() + 5 * 60e3 }); return c; };
  const taken = (response: any, what: 'add' | 'enter'): string | null => { try { const c = JSON.parse(Buffer.from(String(response?.response?.clientDataJSON), 'base64url').toString('utf8')).challenge, a = asked.get(c); asked.delete(c); return a && a.what === what && a.until >= clock() ? c : null; } catch { return null; } };

  // the door's own pages and questions: /_door/…
  const FILES: Record<string, [string, string]> = { '/_door/door.js': ['door.js', 'text/javascript; charset=utf-8'], '/_door/door.css': ['door.css', 'text/css; charset=utf-8'], '/_door/ar.woff2': ['ar.woff2', 'font/woff2'], '/_door/la.woff2': ['la.woff2', 'font/woff2'] };
  const desk = async (req: http.IncomingMessage, res: http.ServerResponse, d: KeyDoor, url: string): Promise<void> => {
    if (req.method === 'GET') {
      if (url === '/_door/state') return json(res, 200, { in: !!passOf(req), ready: d.kind !== 'quick' && d.keys.length > 0, kind: d.kind }); if (FILES[url]) { const [f, type] = FILES[url]; try { return send(res, 200, fs.readFileSync(path.join(dir, f)), type, f.endsWith('woff2') ? { 'Cache-Control': 'public, max-age=604800' } : {}); } catch { return json(res, 404, {}); } }
      if (['/_door', '/_door/', '/_door/add', '/_door/in'].includes(url)) return send(res, 200, fs.readFileSync(path.join(dir, 'index.html')), 'text/html; charset=utf-8', { 'Accept-CH': 'Sec-CH-UA-Model' }); return json(res, 404, {});
    }
    if (req.method !== 'POST' || !own(req, d)) return json(res, 403, { error: 'origin' }); const now = clock(); calls = calls.filter(t => now - t < 60e3); if (calls.push(now) > 30) return json(res, 429, { error: 'slow' }); let q: any; try { q = await body(req); } catch { return json(res, 400, { error: 'bad' }); }
    const rp = d.host, origin = `https://${d.host}`;
    if (url === '/_door/out') { const p = passOf(req); if (p) passes.delete(p.hash); return json(res, 200, {}, { 'Set-Cookie': '__Host-pokraxx=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Strict' }); }
    if (url === '/_door/in') { if (d.kind !== 'quick' || !goodCode(q.code)) { refuse('a wrong or old code', req); return json(res, 403, { error: 'code' }); } dropCode(); return json(res, 200, {}, letIn(req, d, '', 'code')); }
    if (d.kind === 'quick') return json(res, 403, { error: 'code' });
    if (url === '/_door/add/ask') { if (!goodCode(q.code)) { refuse('a wrong or old code', req); return json(res, 403, { error: 'code' }); } return json(res, 200, { challenge: ask('add'), rp: { id: rp, name: 'PokRaxx' }, user: { id: Buffer.from(sha(rp).slice(0, 32)).toString('base64url'), name: rp, displayName: 'PokRaxx' }, pubKeyCredParams: [-7, -257, -8].map(alg => ({ type: 'public-key', alg })), timeout: 180000, attestation: 'none', excludeCredentials: d.keys.map(k => ({ type: 'public-key', id: k.id, transports: k.transports })), authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' } }); }
    if (url === '/_door/add') {
      if (!goodCode(q.code)) { refuse('a wrong or old code', req); return json(res, 403, { error: 'code' }); } const c = taken(q.answer, 'add'); if (!c) return json(res, 403, { error: 'old' });
      try { const v = await W.verifyRegistrationResponse({ response: q.answer, expectedChallenge: c, expectedOrigin: origin, expectedRPID: rp, requireUserVerification: true }); if (!v.verified || !v.registrationInfo) throw new Error('not verified'); const k = v.registrationInfo.credential, d2 = keyDoor(); if (!d2 || d2.host !== d.host) throw new Error('changed'); dropCode();
        save({ ...d2, keys: [...d2.keys.filter(x => x.id !== k.id), { id: k.id, key: Buffer.from(k.publicKey).toString('base64url'), count: k.counter, transports: (k.transports || []).filter((t: unknown) => typeof t === 'string').slice(0, 6), name: nameOf(String(req.headers['user-agent'] || ''), String(req.headers['sec-ch-ua-model'] || '').replace(/"/g, '').trim()), made: clock(), used: clock() }] }); return json(res, 200, {}, letIn(req, d, k.id, 'new fingerprint'));
      } catch (e) { refuse(`a fingerprint that does not fit: ${(e as Error).message}`, req); return json(res, 403, { error: 'finger' }); }
    }
    if (url === '/_door/enter/ask') return json(res, 200, { challenge: ask('enter'), rpId: rp, timeout: 120000, userVerification: 'required', allowCredentials: d.keys.map(k => ({ type: 'public-key', id: k.id, transports: k.transports })) });
    if (url === '/_door/enter') {
      const c = taken(q.answer, 'enter'), k = d.keys.find(x => x.id === q.answer?.id); if (!c || !k) { refuse('an unknown fingerprint', req); return json(res, 403, { error: 'finger' }); }
      try { const v = await W.verifyAuthenticationResponse({ response: q.answer, expectedChallenge: c, expectedOrigin: origin, expectedRPID: rp, requireUserVerification: true, credential: { id: k.id, publicKey: new Uint8Array(Buffer.from(k.key, 'base64url')), counter: k.count, transports: k.transports } }); if (!v.verified) throw new Error('not verified'); const d2 = keyDoor(); if (!d2?.keys.some(x => x.id === k.id)) throw new Error('removed'); save({ ...d2, keys: d2.keys.map(x => (x.id === k.id ? { ...x, count: v.authenticationInfo.newCounter, used: clock() } : x)) }); return json(res, 200, {}, letIn(req, d, k.id, 'fingerprint'));
      } catch (e) { refuse(`a fingerprint that does not fit: ${(e as Error).message}`, req); return json(res, 403, { error: 'finger' }); }
    }
    return json(res, 404, {});
  };

  const right = (req: http.IncomingMessage, d: KeyDoor | null): d is KeyDoor => !!d && lower(req.headers.host).replace(/:443$/, '') === d.host;
  const door = http.createServer((req, res) => {
    const d = keyDoor(), url = String(req.url).split('?')[0]; if (!right(req, d)) { if (d) refuse('another name', req); res.writeHead(404, { Connection: 'close' }); res.end(); return; } if (!isPasswordConfigured()) return send(res, 503, 'Closed', 'text/plain');
    if (url === '/_door' || url.startsWith('/_door/')) { desk(req, res, d, url).catch(() => { if (!res.headersSent) json(res, 500, {}); else res.end(); }); return; }
    const read = req.method === 'GET' || req.method === 'HEAD', site = lower(req.headers['sec-fetch-site']), dest = lower(req.headers['sec-fetch-dest']), origin = req.headers.origin, typed = read && opened(req);
    if (/^(i?frame|embed|object)$/.test(dest) || (origin !== undefined && origin !== `https://${d.host}`) || (site && site !== 'same-origin' && site !== 'none' && !typed)) { refuse('another page asked', req); return send(res, 403, 'Forbidden', 'text/plain'); }
    const page = read && !/^\/api(\/|$)/i.test(url) && (lower(req.headers['sec-fetch-mode']) === 'navigate' || /text\/html/.test(String(req.headers.accept)));
    const p = passOf(req); if (!p) return !page ? json(res, 401, { error: 'door' }, { 'X-Door': 'closed' }) : send(res, 302, '', 'text/plain', { Location: '/_door/' });
    if (NEVER.some(([m, r]) => m === req.method && r.test(url))) return send(res, 403, 'Forbidden', 'text/plain'); (req as any).ownerDoor = { ip: ipOf(req), exp: p.until }; for (const [k, v] of HEADERS) res.setHeader(k, v); if (/^\/api(\/|$)/i.test(url)) res.setHeader('Cache-Control', 'no-store'); main.emit('request', req, res);
  });
  door.on('upgrade', (req: http.IncomingMessage, socket: Socket, head: Buffer) => { socket.on('error', () => { /* gone */ }); const d = keyDoor(), p = right(req, d) && isPasswordConfigured() && req.headers.origin === `https://${d.host}` ? passOf(req) : null; if (!p) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); return; } (req as any).ownerDoor = { ip: ipOf(req), exp: p.until }; live.set(socket, p.hash); socket.once('close', () => live.delete(socket)); main.emit('upgrade', req, socket, head); });
  // a live connection ends with its pass, and at once when the fingerprint is removed or the address changes
  setInterval(() => { const d = keyDoor(); for (const [s, h] of live) { const p = passes.get(h); if (!p || !d || p.host !== d.host || p.until < clock() || (p.key && !d.keys.some(k => k.id === p.key))) s.destroy(); } }, 10000).unref();
  door.requestTimeout = main.requestTimeout; door.keepAliveTimeout = 100e3; door.headersTimeout = 105e3; let tries = 0; const port = o.port ?? 3203;
  door.on('error', (e: NodeJS.ErrnoException) => { if (e.code !== 'EADDRINUSE' || ++tries > 300) { console.error('[key door]', e.message); return; } setTimeout(() => door.listen(port, '127.0.0.1'), 1000); }); door.on('listening', () => console.info(`Key door on http://127.0.0.1:${port} (${keyDoor() ? 'for ' + keyDoor()!.host : 'closed: no address yet'})`)); door.listen(port, '127.0.0.1'); return door;
}
