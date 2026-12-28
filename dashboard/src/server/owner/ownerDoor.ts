// @group OwnerDoor : the whole dashboard over the internet, for exactly one person.
//   browser -> Cloudflare Access (Google sign-in, only the owner's address) -> tunnel -> 127.0.0.1:3202, this door -> the dashboard, which asks for its password
// Nobody else's request ever reaches the phone. The door does not take that on trust: it checks the signature on every single request, so a mistake in the
// Cloudflare settings ends at a closed door, not at an open dashboard. No settings file, no password, no valid pass: closed.
// Settings: owner-door.json in the config folder, { host, team, aud, email }. It is only written on the phone itself, never through this door.
import fs from 'fs';
import http from 'http';
import type { Socket } from 'net';
import type { Duplex } from 'stream';
import { configPath } from '../utils/config-dir';
import { isPasswordConfigured } from '../utils/auth-state';
import { KeyRing, PassRules } from './pass';

export interface DoorSettings extends PassRules { host: string }
export interface Entry { t: number; ip: string; country: string; browser: string }
export interface DoorOptions { port?: number; keys?: (team: string) => KeyRing; onEntry?: (e: Entry) => void; checkEveryMs?: number }

const FILE = () => configPath('owner-door.json');
const lower = (v: unknown) => String(v ?? '').trim().toLowerCase();
export function parseSettings(text: string): DoorSettings | null {
  try {
    const j = JSON.parse(text); if (j.enabled === false) return null;
    const s = { host: lower(j.host), team: lower(j.team), aud: lower(j.aud), email: lower(j.email) };
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s.host) && /^[a-z0-9-]+\.cloudflareaccess\.com$/.test(s.team) && /^[a-f0-9]{64}$/.test(s.aud) && /^[^\s@,]{1,64}@[^\s@,]{1,190}\.[a-z]{2,}$/.test(s.email) ? s : null;
  } catch { return null; }
}
let cached: DoorSettings | null = null, stamp = '', looked = 0;
export function doorSettings(): DoorSettings | null { // a change of the file counts within two seconds, without a restart
  if (Date.now() - looked < 2000) return cached; looked = Date.now();
  try { const st = fs.statSync(FILE()), now = `${st.mtimeMs}/${st.size}`; if (now !== stamp) { stamp = now; cached = parseSettings(fs.readFileSync(FILE(), 'utf8')); if (!cached) console.error('[owner door] owner-door.json is switched off or not usable: closed'); } }
  catch { stamp = ''; cached = null; }
  return cached;
}
export const viaOwnerDoor = (req: http.IncomingMessage): boolean => !!(req as any).ownerDoor;
// for the page that shows how the server is doing: null = there is no such door here, why = the reason it is shut (empty: open for its owner)
let doorIs: http.Server | null = null;
export function ownerDoorState(): { host: string; why: string } | null {
  if (!doorIs) return null; const s = doorSettings();
  return { host: s?.host || '', why: !doorIs.listening ? 'ما اشتغل' : !s ? 'مقفّل (إعداداته ناقصة أو مطفّية)' : !isPasswordConfigured() ? 'مقفّل، لأن ما في كلمة سر' : '' };
}

export const HEADERS: [string, string][] = [
  ['Strict-Transport-Security', 'max-age=31536000'], ['X-Frame-Options', 'DENY'], ['X-Content-Type-Options', 'nosniff'], ['Referrer-Policy', 'no-referrer'], ['Cross-Origin-Opener-Policy', 'same-origin'], ['Cross-Origin-Resource-Policy', 'same-origin'],
  ['Permissions-Policy', 'camera=(), microphone=(), geolocation=()'], ['X-Robots-Tag', 'noindex, nofollow'],
  ['Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"],
];
// through this door the password can be used and changed, but never taken away, and the four digits of a PIN are not enough
export const NEVER: [string, RegExp][] = [['DELETE', /^\/api\/auth\/remove\/?$/i], ['POST', /^\/api\/auth\/pin\/verify\/?$/i]];
// the address itself was opened: typed, clicked, or come back to from the sign-in. A page can not make a request look like this ("navigate" is the browser's own word). The destination is
// "document", or "empty" once our own background worker (sw.js) passes the opening on; a frame in another page is neither, and is not shown anyway (X-Frame-Options)
export const opened = (req: http.IncomingMessage): boolean => lower(req.headers['sec-fetch-mode']) === 'navigate' && ['document', 'empty'].includes(lower(req.headers['sec-fetch-dest']));
const PAGES: Record<number, string> = { 403: 'Forbidden', 404: 'Not found', 503: 'Closed' };

export function startOwnerDoor(main: http.Server, o: DoorOptions = {}): http.Server {
  const live = new Map<Duplex, { exp: number; rules: string }>(), seen = new Map<string, number>(); let ring: { team: string; keys: KeyRing } | null = null, said = 0, silent = 0;
  const ruleKey = (s: DoorSettings) => [s.host, s.team, s.aud, s.email].join('|');
  const refuse = (why: string, req: http.IncomingMessage) => { // at most one line a minute, so nobody can fill the log from outside
    if (Date.now() - said < 60e3) { silent++; return; } console.error(`[owner door] refused: ${why} (${String(req.method)} from ${ipOf(req)}${silent ? `, and ${silent} more before` : ''})`); said = Date.now(); silent = 0;
  };
  const ipOf = (req: http.IncomingMessage) => lower(req.headers['cf-connecting-ip']).replace(/[^0-9a-f.:]/g, '').slice(0, 45) || '?';

  // 0 = come in, otherwise the number to answer with
  const check = async (req: http.IncomingMessage, socketWanted: boolean): Promise<number> => {
    const s = doorSettings(); if (!s) return 404;
    if (lower(req.headers.host).replace(/:443$/, '') !== s.host) { refuse('another name', req); return 404; }
    if (ring?.team !== s.team) ring = { team: s.team, keys: (o.keys || (t => new KeyRing(t)))(s.team) };
    const v = await ring.keys.check(req.headers['cf-access-jwt-assertion'], s); if (!v.pass) { refuse(v.why, req); return 403; }
    if (!isPasswordConfigured()) { refuse('the dashboard has no password', req); return 503; }
    // the pass travels in a cookie, so another web page could try to use it: only the dashboard's own pages, or an address typed or clicked, may
    const own = `https://${s.host}`, site = lower(req.headers['sec-fetch-site']), dest = lower(req.headers['sec-fetch-dest']), origin = req.headers.origin;
    const read = req.method === 'GET' || req.method === 'HEAD', typed = read && !socketWanted && opened(req);
    if (socketWanted ? origin !== own : origin !== undefined && origin !== own) { refuse('another page asked', req); return 403; }
    if (site && site !== 'same-origin' && site !== 'none' && !typed) { refuse('another page asked', req); return 403; }
    if (/^(i?frame|embed|object)$/.test(dest)) { refuse('inside another page', req); return 403; }
    const path = String(req.url).split('?')[0]; if (NEVER.some(([m, r]) => m === req.method && r.test(path))) return 403;
    (req as any).ownerDoor = { ip: ipOf(req), exp: v.pass.exp };
    if (!seen.has(v.pass.id)) {
      for (const [k, t] of seen) if (t < Date.now()) seen.delete(k); seen.set(v.pass.id, v.pass.exp);
      const e: Entry = { t: Date.now(), ip: ipOf(req), country: lower(req.headers['cf-ipcountry']).replace(/[^a-z0-9]/g, '').slice(0, 2).toUpperCase(), browser: String(req.headers['user-agent'] || '').replace(/[^\x20-\x7e]/g, '').slice(0, 160) };
      try { o.onEntry?.(e); } catch { /* a note, nothing more */ }
    }
    return 0;
  };
  const closed = (res: http.ServerResponse, code: number) => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Connection: 'close' }); res.end(PAGES[code] || 'Closed'); };

  const door = http.createServer((req, res) => {
    check(req, false).catch(() => 403).then(code => {
      if (code) return closed(res, code);
      for (const [k, v] of HEADERS) res.setHeader(k, v); if (/^\/api(\/|$)/i.test(String(req.url))) res.setHeader('Cache-Control', 'no-store');
      main.emit('request', req, res); // the dashboard answers as if the request had come to its own port
    });
  });
  door.on('upgrade', (req: http.IncomingMessage, socket: Socket, head: Buffer) => {
    socket.on('error', () => { /* gone */ });
    check(req, true).catch(() => 403).then(code => {
      if (code) { socket.end(`HTTP/1.1 ${code} ${PAGES[code] || 'Closed'}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); return; }
      const s = doorSettings(); if (!s || socket.destroyed) { socket.destroy(); return; }
      live.set(socket, { exp: (req as any).ownerDoor.exp, rules: ruleKey(s) }); socket.once('close', () => live.delete(socket)); main.emit('upgrade', req, socket, head);
    });
  });
  // a live connection ends with its pass, and at once when the settings change
  setInterval(() => { const s = doorSettings(), rules = s && isPasswordConfigured() ? ruleKey(s) : ''; for (const [sock, l] of live) if (l.exp <= Date.now() || l.rules !== rules) sock.destroy(); }, o.checkEveryMs ?? 15000).unref();
  door.requestTimeout = main.requestTimeout; door.keepAliveTimeout = 100e3; door.headersTimeout = 105e3; // the tunnel keeps its connections for 90 seconds
  let tries = 0; const port = o.port ?? 3202;
  door.on('error', (e: NodeJS.ErrnoException) => { if (e.code !== 'EADDRINUSE' || ++tries > 300) { console.error('[owner door]', e.message); return; } setTimeout(() => door.listen(port, '127.0.0.1'), 1000); });
  door.on('listening', () => console.info(`Owner door on http://127.0.0.1:${port} (${doorSettings() ? 'open for its owner' : 'closed: no settings'})`));
  doorIs = door; door.listen(port, '127.0.0.1'); return door;
}

// The other way in: this phone itself, or a computer on its USB cable (adb forward tcp:3101 tcp:3101). 127.0.0.1 cannot be reached from any network, and the
// name has to be right too, so a web page that points its own name at this address gets nothing. The watchdog on the phone also knocks here.
export function startLocalDoor(main: http.Server, port: number, onFatal?: (e: Error) => void): http.Server {
  const mine = (req: http.IncomingMessage) => /^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(lower(req.headers.host));
  const local = http.createServer((req, res) => { if (mine(req)) main.emit('request', req, res); else { res.writeHead(404, { Connection: 'close' }); res.end(); } });
  local.on('upgrade', (req: http.IncomingMessage, socket: Socket, head: Buffer) => { if (mine(req)) main.emit('upgrade', req, socket, head); else socket.destroy(); });
  local.requestTimeout = main.requestTimeout; let tries = 0;
  // the copy before this one may still be leaving; a port that stays taken is a real mistake (a second dashboard)
  local.on('error', (e: NodeJS.ErrnoException) => { if (e.code !== 'EADDRINUSE' || ++tries > 30) { console.error('[local door]', e.message); onFatal?.(e); return; } setTimeout(() => local.listen(port, '127.0.0.1'), 1000); });
  local.listen(port, '127.0.0.1'); return local;
}
