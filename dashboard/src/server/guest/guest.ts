// @group Guests : invite people to ONE project with chosen permissions, for a limited time, via Google sign-in.
// Admin API (/api/guests) lives in the main dashboard (its owner only). The guest portal is a separate HTTP server on
// 127.0.0.1:3201 meant to be published through a Cloudflare Tunnel. It reuses the hardened projects router, but every
// request passes a guard that re-checks the grant (active, not expired, right project, right permission).
import { sendSource } from '../routes/system';
import { pageFiles } from '../utils/pageFiles';
import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import https from 'https';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { configPath } from '../utils/config-dir';
import projectsRouter, { purgeProject } from '../routes/projects';
import projectUploadRouter, { jobProject, launch, nameFree, pm2Names, projectExists, isZip, jobView, freeDisk, cancelJob } from '../routes/projectUpload';
import { setupTerminal } from '../routes/terminal';
import { isIsolated, setIsolatedFlag, sandboxAvailable } from '../utils/sandbox';
import { registerTrace } from '../utils/projectEvents';
import { isRepairing, REPAIRING } from '../utils/serverBusy';
import { phoneNow } from '../utils/phoneTime';
import { dismissDoorman } from '../services/repair/doorman';
import { removalJob, RemovalJob, startRemoval } from '../services/projectRemoval';
// permissions that let a guest run their own code: only allowed when the project runs sandboxed
export const CODE_PERMS = new Set(['files.write', 'deploy', 'deps', 'command', 'terminal']);

// ---------- permissions ----------
export const PERMS: Record<string, string> = {
  logs: 'مشاهدة السجلات',
  control: 'تشغيل وإيقاف وإعادة تشغيل',
  'files.read': 'تصفح الملفات وتنزيلها',
  'files.write': 'تعديل ورفع وحذف الملفات',
  'env.keys': 'رؤية أسماء المفاتيح (بدون القيم)',
  'env.write': 'رؤية وتعديل قيم المفاتيح',
  deps: 'تثبيت المكتبات',
  deploy: 'رفع نسخة جديدة (zip)',
  versions: 'استرجاع النسخ السابقة',
  command: 'تغيير أمر التشغيل',
  export: 'تنزيل المشروع كامل',
  terminal: 'الطرفية المعزولة',
};
const MAX_NEW_ZIP = 95 * 1024 * 1024; // Cloudflare refuses request bodies over 100 MB
const MIN_FREE = 5 * 1024 * 1024 * 1024;
const NAME_RE = /^[a-z0-9][a-z0-9_-]{1,40}$/;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;

export interface Grant {
  id: string; email: string; project: string; perms: string[]; note?: string;
  startsAt: number | null; expiresAt: number | null; hours?: { from: number; to: number } | null; // daily window, by the phone's clock
  createdAt: number; link: string; suspended?: boolean; lastLogin?: number | null; logins?: number;
  owner?: boolean; // this person uploaded the project: full control of it, including deleting it
}
// people who may add their OWN projects. They see nothing else; each project they add becomes theirs (owner grant).
export interface Creator { email: string; maxProjects: number; note?: string; suspended?: boolean; createdAt: number; lastLogin?: number | null; }
interface Session { id: string; email: string; created: number; expires: number; ip: string; ua: string; lastSeen: number; }

const DIR = configPath('guests'); fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
const F = (n: string) => path.join(DIR, n);
const rd = <T>(n: string, d: T): T => { try { return JSON.parse(fs.readFileSync(F(n), 'utf8')); } catch { return d; } };
const wr = (n: string, v: unknown) => { const p = F(n); fs.writeFileSync(p + '.tmp', JSON.stringify(v, null, 1), { mode: 0o600 }); fs.renameSync(p + '.tmp', p); };

let grants: Grant[] = rd('grants.json', []);
// brand-new uploads that have not started running yet. If the server dies in the middle, they are deleted at the next start.
let unfinished: string[] = rd('unfinished.json', []);
const markUnfinished = (name: string, on: boolean) => { unfinished = unfinished.filter(n => n !== name); if (on) unfinished.push(name); wr('unfinished.json', unfinished); };
let creators: Creator[] = rd('creators.json', []);
let sessions: Session[] = rd('sessions.json', []);
const saveGrants = () => wr('grants.json', grants);
const saveCreators = () => wr('creators.json', creators);
const creatorOf = (email: string) => creators.find(c => c.email === email && !c.suspended);
const hasAccess = (email: string) => grants.some(g => g.email === email) || !!creatorOf(email);
const owned = (email: string) => grants.filter(g => g.email === email && g.owner).length;
const saveSessions = () => wr('sessions.json', sessions);
export const guestConfig = () => rd<{ domain?: string; googleClientId?: string }>('config.json', {});
const googleSecret = () => { try { return fs.readFileSync(F('google_secret'), 'utf8').trim(); } catch { return ''; } };
const hash = (t: string) => crypto.createHash('sha256').update(t).digest('hex');
const rand = (n = 24) => crypto.randomBytes(n).toString('base64url');

export function audit(e: { email?: string; grant?: string; project?: string; ip?: string; action: string; detail?: string; ok?: boolean }) {
  try { fs.appendFileSync(F('audit.jsonl'), JSON.stringify({ t: Date.now(), ...e }) + '\n', { mode: 0o600 }); } catch { /* ignore */ }
}
export function readAudit(filter: (e: any) => boolean = () => true, limit = 300) {
  try {
    const lines = fs.readFileSync(F('audit.jsonl'), 'utf8').trim().split('\n');
    const out: any[] = []; for (let i = lines.length - 1; i >= 0 && out.length < limit; i--) { try { const e = JSON.parse(lines[i]); if (filter(e)) out.push(e); } catch { /* ignore */ } }
    return out;
  } catch { return []; }
}
let notify: (msg: string) => void = () => { /* set by index */ };
export const setGuestNotifier = (fn: (msg: string) => void) => { notify = fn; };

// is the grant usable right now? returns a reason when not
export function grantState(g: Grant, now = Date.now()): { ok: boolean; reason?: string; state: 'active' | 'pending' | 'expired' | 'suspended' | 'outside-hours' } {
  if (g.suspended) return { ok: false, reason: 'الصلاحية موقوفة مؤقتًا', state: 'suspended' };
  if (g.startsAt && now < g.startsAt) return { ok: false, reason: 'الصلاحية ما بدأت بعد', state: 'pending' };
  if (g.expiresAt && now >= g.expiresAt) return { ok: false, reason: 'انتهت مدة الصلاحية', state: 'expired' };
  if (g.hours) {
    const h = Math.floor(phoneNow(now).minutes / 60); const { from, to } = g.hours; // the phone's clock: Ubuntu's own runs on UTC
    const inside = from <= to ? h >= from && h < to : h >= from || h < to;
    if (!inside) return { ok: false, reason: `الدخول مسموح من ${from}:00 إلى ${to}:00 بس`, state: 'outside-hours' };
  }
  return { ok: true, state: 'active' };
}

// ---------- admin API (mounted on the main dashboard behind requireAuth) ----------
export const adminRouter: express.Router = express.Router();
let kickEmail: (email: string, why: string) => void = () => { /* set when guest server starts */ };
const clean = (b: any, base?: Grant): Partial<Grant> | string => {
  const out: Partial<Grant> = {};
  if (b.email !== undefined) { const e = String(b.email).trim().toLowerCase(); if (!EMAIL_RE.test(e)) return 'إيميل غير صالح'; out.email = e; }
  if (b.project !== undefined) { const p = String(b.project); if (!NAME_RE.test(p) || !fs.existsSync(path.join(process.env.EZPM2GUI_APPS_DIR || '/root/apps', p))) return 'المشروع غير موجود'; out.project = p; }
  if (b.perms !== undefined) { if (!Array.isArray(b.perms)) return 'صلاحيات غير صالحة'; out.perms = [...new Set(b.perms.map(String).filter((p: string) => p in PERMS))] as string[]; }
  for (const k of ['startsAt', 'expiresAt'] as const) if (b[k] !== undefined) { const v = b[k] === null || b[k] === '' ? null : Number(b[k]); if (v !== null && !isFinite(v)) return 'تاريخ غير صالح'; (out as any)[k] = v; }
  const st = out.startsAt !== undefined ? out.startsAt : base?.startsAt, ex = out.expiresAt !== undefined ? out.expiresAt : base?.expiresAt;
  if (st && ex && ex <= st) return 'تاريخ الانتهاء لازم يكون بعد البداية';
  if (b.hours !== undefined) { if (b.hours === null) out.hours = null; else { const f = Number(b.hours.from), t = Number(b.hours.to); if (![f, t].every(x => Number.isInteger(x) && x >= 0 && x <= 24) || f === t) return 'ساعات غير صالحة'; out.hours = { from: f % 24, to: t % 24 }; } }
  if (b.note !== undefined) out.note = String(b.note).slice(0, 200);
  if (b.suspended !== undefined) out.suspended = !!b.suspended;
  return out;
};
const view = (g: Grant) => { const s = grantState(g); const cfg = guestConfig(); return { ...g, isolated: isIsolated(g.project), link: undefined, state: s.state, reason: s.reason, url: cfg.domain ? `https://${cfg.domain}/i/${g.link}` : null, activeSessions: sessions.filter(x => x.email === g.email && x.expires > Date.now()).length }; };
adminRouter.get('/', (_req, res) => {
  const cfg = guestConfig();
  res.json({ grants: grants.map(view), creators: creators.map(c => ({ ...c, owned: grants.filter(g => g.email === c.email && g.owner).map(g => g.project), activeSessions: sessions.filter(x => x.email === c.email && x.expires > Date.now()).length })), perms: PERMS, codePerms: [...CODE_PERMS], config: { domain: cfg.domain || '', googleClientId: cfg.googleClientId || '', googleSecret: !!googleSecret(), portal: portalRunning } });
});
adminRouter.post('/', (req, res) => {
  const c = clean(req.body || {}); if (typeof c === 'string') return res.status(400).json({ error: c });
  if (!c.email || !c.project) return res.status(400).json({ error: 'لازم إيميل ومشروع' });
  const g: Grant = { id: rand(9), email: c.email, project: c.project, perms: c.perms || [], note: c.note || '', startsAt: c.startsAt ?? null, expiresAt: c.expiresAt ?? null, hours: c.hours ?? null, createdAt: Date.now(), link: rand(24), logins: 0, lastLogin: null };
  grants.push(g); saveGrants(); audit({ action: 'admin:create', email: g.email, project: g.project, grant: g.id, detail: g.perms.join(',') });
  res.json(view(g));
});
// ---- who may add projects ----
const dropIfNoAccess = (email: string, why: string) => { if (hasAccess(email)) return; sessions = sessions.filter(s => s.email !== email); saveSessions(); kickEmail(email, why); };
const limitOf = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 50 ? n : null; };
adminRouter.post('/creators', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase(); if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'إيميل غير صالح' });
  if (creators.some(c => c.email === email)) return res.status(409).json({ error: 'هذا الإيميل موجود في القائمة' });
  const max = limitOf(req.body?.maxProjects ?? 3); if (!max) return res.status(400).json({ error: 'عدد المشاريع من 1 إلى 50' });
  creators.push({ email, maxProjects: max, note: String(req.body?.note || '').slice(0, 200), createdAt: Date.now(), lastLogin: null }); saveCreators();
  audit({ action: 'admin:creator-add', email, detail: `max ${max}` }); res.json({ ok: true });
});
adminRouter.patch('/creators/:email', (req, res) => {
  const c = creators.find(x => x.email === String(req.params.email).toLowerCase()); if (!c) return res.status(404).json({ error: 'غير موجود' });
  if (req.body?.maxProjects !== undefined) { const m = limitOf(req.body.maxProjects); if (!m) return res.status(400).json({ error: 'عدد المشاريع من 1 إلى 50' }); c.maxProjects = m; }
  if (req.body?.suspended !== undefined) c.suspended = !!req.body.suspended;
  saveCreators(); audit({ action: 'admin:creator-update', email: c.email, detail: JSON.stringify({ max: c.maxProjects, suspended: !!c.suspended }) });
  dropIfNoAccess(c.email, 'تم إيقاف صلاحيتك'); res.json({ ok: true });
});
// removing the "add projects" right keeps the projects already uploaded (revoke those grants or delete the projects separately)
adminRouter.delete('/creators/:email', (req, res) => {
  const email = String(req.params.email).toLowerCase(); if (!creators.some(c => c.email === email)) return res.status(404).json({ error: 'غير موجود' });
  creators = creators.filter(c => c.email !== email); saveCreators(); audit({ action: 'admin:creator-remove', email });
  dropIfNoAccess(email, 'تم إلغاء صلاحيتك'); res.json({ ok: true });
});
adminRouter.patch('/:id', (req, res) => {
  const g = grants.find(x => x.id === req.params.id); if (!g) return res.status(404).json({ error: 'غير موجود' });
  const c = clean(req.body || {}, g); if (typeof c === 'string') return res.status(400).json({ error: c });
  delete (c as any).email; Object.assign(g, c); saveGrants();
  audit({ action: 'admin:update', email: g.email, project: g.project, grant: g.id, detail: JSON.stringify(c) });
  if (!grantState(g).ok) kickEmail(g.email, grantState(g).reason || 'تغيّرت صلاحيتك');
  res.json(view(g));
});
adminRouter.post('/:id/relink', (req, res) => {
  const g = grants.find(x => x.id === req.params.id); if (!g) return res.status(404).json({ error: 'غير موجود' });
  g.link = rand(24); saveGrants(); audit({ action: 'admin:relink', email: g.email, grant: g.id }); res.json(view(g));
});
// revoke = remove the grant completely, end every session of that person if they have no other grant
adminRouter.delete('/:id', (req, res) => {
  const g = grants.find(x => x.id === req.params.id); if (!g) return res.status(404).json({ error: 'غير موجود' });
  grants = grants.filter(x => x.id !== g.id); saveGrants();
  if (!hasAccess(g.email)) { sessions = sessions.filter(s => s.email !== g.email); saveSessions(); }
  kickEmail(g.email, 'تم إلغاء صلاحيتك');
  audit({ action: 'admin:revoke', email: g.email, project: g.project, grant: g.id });
  res.json({ ok: true });
});
adminRouter.post('/sessions/:email/logout', (req, res) => {
  const e = String(req.params.email).toLowerCase(); sessions = sessions.filter(s => s.email !== e); saveSessions(); kickEmail(e, 'تم تسجيل خروجك'); audit({ action: 'admin:logout', email: e }); res.json({ ok: true });
});
adminRouter.get('/audit', (req, res) => {
  const id = String(req.query.grant || ''), email = String(req.query.email || '').toLowerCase();
  res.json({ items: readAudit(e => (!id || e.grant === id) && (!email || e.email === email), 400) });
});
adminRouter.put('/config', (req, res) => {
  const cfg = guestConfig(); const b = req.body || {};
  if (b.domain !== undefined) { const d = String(b.domain).trim().toLowerCase(); if (d && !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) return res.status(400).json({ error: 'دومين غير صالح' }); cfg.domain = d; }
  if (b.googleClientId !== undefined) { const c = String(b.googleClientId).trim(); if (c && !/^[\w.-]+\.apps\.googleusercontent\.com$/.test(c)) return res.status(400).json({ error: 'Client ID غير صالح' }); cfg.googleClientId = c; }
  wr('config.json', cfg); audit({ action: 'admin:config', detail: JSON.stringify(cfg) }); res.json({ ok: true });
});

const revokeAll = (name: string) => {
  unfinished = unfinished.filter(n => n !== name);
  const gone = grants.filter(g => g.project === name); if (!gone.length) return;
  grants = grants.filter(g => g.project !== name); saveGrants();
  for (const g of gone) { if (!hasAccess(g.email)) { sessions = sessions.filter(x => x.email !== g.email); kickEmail(g.email, 'انحذف المشروع'); } audit({ action: 'admin:revoke', email: g.email, project: name, grant: g.id, detail: 'project deleted' }); }
  saveSessions();
};
registerTrace({ key: 'people', label: 'صلاحيات الناس عليه', count: name => grants.filter(g => g.project === name).length, remove: revokeAll, names: () => grants.map(g => g.project) });
// ---------- guest portal ----------
let portalRunning = false;
const cookies = (req: http.IncomingMessage) => Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(x => x[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
const ipOf = (req: http.IncomingMessage) => String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '');
const sessionOf = (req: http.IncomingMessage): Session | null => {
  const t = cookies(req).ez_s; if (!t) return null; const id = hash(t);
  const s = sessions.find(x => x.id === id && x.expires > Date.now()); if (!s) return null;
  if (!hasAccess(s.email)) return null;
  return s;
};
const activeGrants = (email: string) => grants.filter(g => g.email === email && grantState(g).ok);
// the pages before the sign-in: the same colours and writing as the gate itself, light or dark like there
const BUILD = path.join(__dirname, '../../../src/client/build');
const styles = () => { try { return (fs.readFileSync(path.join(BUILD, 'index.html'), 'utf8').match(/<link href="\/static\/css\/[^"]+" rel="stylesheet">/) || [''])[0]; } catch { return ''; } };
const page = (title: string, body: string) => `<!doctype html><html lang="ar" dir="rtl" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><script src="/look.js"></script><link rel="icon" href="/logo192.svg" type="image/svg+xml">${styles()}
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:rgb(var(--c-page,11 19 21));color:rgb(var(--c-ink,234 242 241));font-family:'IBM Plex Sans Arabic',system-ui,Tahoma,sans-serif}.c{max-width:26rem;padding:2rem 1.25rem;text-align:center}.c>img{display:block;margin:0 auto;width:4rem;height:4rem}h1{font-family:'Alexandria Variable','IBM Plex Sans Arabic',system-ui,sans-serif;font-size:1.375rem;line-height:1.5;margin:1rem 0 .5rem}p{color:rgb(var(--c-muted,190 205 205));font-size:.9375rem;line-height:1.8;margin:.5rem 0}a{color:rgb(var(--c-accent,69 208 230));text-underline-offset:4px}a.b{display:inline-flex;gap:.7rem;align-items:center;justify-content:center;margin-top:1rem;min-height:2.875rem;padding:0 1.25rem;background:#fff;color:#1f1f1f;border:1px solid #747775;border-radius:.5rem;text-decoration:none;font-weight:600}.s{font-size:.8125rem;margin-top:1.25rem}</style></head><body><main class="c"><img src="/logo192.svg" alt="">${body}</main></body></html>`;
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const GBTN = '<svg width="18" height="18" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';

// per-IP rate limit (very simple)
const hits = new Map<string, { n: number; t: number }>();
const limited = (key: string, max: number, windowMs = 60e3) => { const now = Date.now(); const h = hits.get(key); if (!h || now - h.t > windowMs) { hits.set(key, { n: 1, t: now }); return false; } h.n++; return h.n > max; };
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (now - v.t > 120e3) hits.delete(k); }, 60e3).unref();

const pending = new Map<string, { verifier: string; inv: string; t: number }>();
function postForm(url: string, form: Record<string, string>): Promise<any> {
  return new Promise((resolve, reject) => {
    const body = new URLSearchParams(form).toString(); const u = new URL(url);
    const r = https.request({ method: 'POST', hostname: u.hostname, path: u.pathname, headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) }, timeout: 15000 }, res => {
      let d = ''; res.on('data', c => (d += c)); res.on('end', () => { try { resolve(JSON.parse(d)); } catch { reject(new Error('bad response')); } });
    });
    r.on('error', reject); r.on('timeout', () => r.destroy(new Error('timeout'))); r.end(body);
  });
}

// method+path inside a project -> permission needed ('' = always allowed for a valid grant, null = never)
function permFor(method: string, rest: string): string | '' | null {
  const r = rest.replace(/\/+$/, '');
  if (r === '' ) return method === 'GET' ? '' : null; // overview ok, DELETE project never
  if (r === '/deps' && method === 'GET') return '';
  if (r === '/logs/tail' && method === 'GET') return 'logs';
  if (r === '/metrics' && method === 'GET') return '';
  if (r === '/logs/clear') return 'control';
  if (r === '/action') return 'control';
  if (r === '/command') return 'command';
  if (r === '/files' || r === '/download' || (r === '/file' && method === 'GET')) return 'files.read';
  if (r === '/file' || r === '/upload' || r === '/mkdir' || r === '/rename') return 'files.write';
  if (r === '/env' && method === 'GET') return 'env.keys';
  if (r === '/env' || r.startsWith('/env/')) return 'env.write';
  if (r.startsWith('/deps/')) return 'deps';
  if (r === '/versions' && method === 'GET') return 'versions';
  if (r.startsWith('/versions/')) return 'versions';
  if (r === '/export') return 'export';
  return null;
}

export function startGuestPortal(port = 3201, host = '127.0.0.1') {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.use((req, res, next) => {
    res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (limited('ip:' + ipOf(req), 600)) return res.status(429).send('Too many requests');
    next();
  });

  // the licence (AGPL) gives whoever uses this page the right to its source
  app.get('/source', (_req, res) => sendSource(res));
  // public pages Google's consent screen links to
  app.get('/privacy', (_req, res) => res.send(page('Privacy', `<h1>سياسة الخصوصية (Privacy)</h1><p style="text-align:right">هذي البوابة تستخدم تسجيل جوجل بس عشان تتأكد من إيميلك. نحفظ الإيميل ووقت الدخول وعنوان IP وسجل العمليات اللي تسويها على المشروع اللي عندك صلاحية عليه، عشان الأمان. ما نشارك بياناتك مع أحد، وتنحذف صلاحيتك وجلساتك لما يلغيها صاحب السيرفر.</p><p dir="ltr" style="text-align:left">This portal uses Google Sign-In only to verify your email address. We store your email, sign-in times, IP address and an audit log of actions on projects you were granted access to, for security. Data is not shared with anyone. Contact: the owner of this server</p>`)));
  app.get('/terms', (_req, res) => res.send(page('Terms', `<h1>الشروط (Terms)</h1><p style="text-align:right">الوصول بدعوة فقط ولمدة وصلاحيات يحددها صاحب السيرفر، ويقدر يلغيها في أي وقت. لا تحاول الوصول لأي شي خارج صلاحياتك. كل العمليات مسجّلة.</p><p dir="ltr" style="text-align:left">Access is by invitation only, limited to the permissions and time window set by the owner, and can be revoked at any time. Do not attempt to access anything outside your permissions. All actions are logged.</p>`)));
  // invite link -> remember invite, go to Google
  app.get('/i/:link', (req, res) => {
    const g = grants.find(x => x.link === req.params.link);
    if (!g) { audit({ action: 'link:invalid', ip: ipOf(req), ok: false }); return res.status(404).send(page('رابط غير صالح', '<h1>الرابط غير صالح</h1><p>الرابط انتهى أو انلغى. اطلب رابط جديد من صاحب السيرفر.</p>')); }
    const st = grantState(g); if (!st.ok && st.state !== 'outside-hours' && st.state !== 'pending') return res.status(403).send(page('غير متاح', `<h1>${esc(st.reason || 'غير متاح')}</h1>`));
    res.setHeader('Set-Cookie', `ez_inv=${g.link}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=1800`);
    res.send(page('تسجيل الدخول', `<h1>دعوة لمشروع ${esc(g.project)}</h1><p>سجّل دخول بحساب جوجل <b dir="ltr">${esc(g.email.replace(/^(.{2}).*(@.*)$/, '$1•••$2'))}</b> عشان تدخل.</p><a class="b" href="/auth/google">${GBTN} الدخول بجوجل</a>`));
  });
  app.get('/auth/google', (req, res) => {
    const cfg = guestConfig(); if (!cfg.domain || !cfg.googleClientId || !googleSecret()) return res.status(503).send(page('غير جاهز', '<h1>تسجيل الدخول غير مفعّل بعد</h1>'));
    if (limited('login:' + ipOf(req), 20)) return res.status(429).send(page('محاولات كثيرة', '<h1>محاولات كثيرة، جرّب بعد دقيقة</h1>'));
    const inv = cookies(req).ez_inv || ''; const g = grants.find(x => x.link === inv);
    const state = rand(18), verifier = rand(48);
    pending.set(state, { verifier, inv, t: Date.now() }); for (const [k, v] of pending) if (Date.now() - v.t > 10 * 60e3) pending.delete(k);
    const q = new URLSearchParams({ client_id: cfg.googleClientId, redirect_uri: `https://${cfg.domain}/auth/google/callback`, response_type: 'code', scope: 'openid email', state,
      code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account', ...(g ? { login_hint: g.email } : {}) });
    res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${q}`);
  });
  app.get('/auth/google/callback', async (req, res) => {
    const ip = ipOf(req); const cfg = guestConfig();
    const p = pending.get(String(req.query.state || '')); pending.delete(String(req.query.state || ''));
    if (!p || Date.now() - p.t > 10 * 60e3 || !req.query.code) return res.status(400).send(page('خطأ', `<h1>انتهت محاولة الدخول</h1><p>أخذت أكثر من 10 دقائق، أو انفتحت الصفحة من قديم.</p><a class="b" href="/auth/google">${GBTN} ادخل من جديد</a>`));
    try {
      const tok = await postForm('https://oauth2.googleapis.com/token', { code: String(req.query.code), client_id: cfg.googleClientId!, client_secret: googleSecret(), redirect_uri: `https://${cfg.domain}/auth/google/callback`, grant_type: 'authorization_code', code_verifier: p.verifier });
      if (!tok.id_token) throw new Error('no id_token');
      // id_token came straight from Google's token endpoint over TLS (OIDC: direct-channel), still check claims
      const claims = JSON.parse(Buffer.from(String(tok.id_token).split('.')[1], 'base64url').toString('utf8'));
      if (claims.aud !== cfg.googleClientId || !['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss) || claims.exp * 1000 < Date.now() || claims.email_verified !== true) throw new Error('bad claims');
      const email = String(claims.email).toLowerCase();
      const inv = grants.find(x => x.link === p.inv);
      if (inv && inv.email !== email) {
        audit({ action: 'login:wrong-account', email, grant: inv.id, project: inv.project, ip, ok: false, detail: `expected ${inv.email}` });
        return res.status(403).send(page('حساب مختلف', `<h1>هذا مو الحساب المدعو</h1><p>سجّلت بـ <b dir="ltr">${esc(email)}</b>، والدعوة لحساب ثاني.</p><a class="b" href="/auth/google">${GBTN} اختر الحساب الصحيح</a>`));
      }
      const mine = grants.filter(g => g.email === email);
      const creator = creatorOf(email);
      if (!mine.length && !creator) { audit({ action: 'login:no-grant', email, ip, ok: false }); return res.status(403).send(page('ما عندك صلاحية', `<h1>ما عندك صلاحية وصول</h1><p>الحساب <b dir="ltr">${esc(email)}</b> ما عليه أي مشروع. لو المفروض عندك صلاحية، اطلب من صاحب السيرفر يضيف هذا الإيميل بالضبط.</p><a class="b" href="/auth/google">${GBTN} جرّب حساب ثاني</a>`)); }
      const active = mine.filter(g => grantState(g).ok);
      if (!active.length && !creator) { const r = grantState(mine[0]).reason; audit({ action: 'login:inactive', email, ip, ok: false, detail: r }); return res.status(403).send(page('غير متاح', `<h1>${esc(r || 'غير متاح')}</h1>`)); }
      const t = rand(32); const ttl = 12 * 3600e3;
      sessions = sessions.filter(s => s.expires > Date.now()); sessions.push({ id: hash(t), email, created: Date.now(), expires: Date.now() + ttl, ip, ua: String(req.headers['user-agent'] || '').slice(0, 160), lastSeen: Date.now() }); saveSessions();
      for (const g of active) { g.lastLogin = Date.now(); g.logins = (g.logins || 0) + 1; } saveGrants();
      if (creator) { creator.lastLogin = Date.now(); saveCreators(); }
      audit({ action: 'login', email, ip, ok: true, detail: active.map(g => g.project).join(',') });
      notify(`${email} دخل بوابة المشاريع${active.length ? ` (${active.map(g => g.project).join('، ')})` : ''}`);
      res.setHeader('Set-Cookie', [`ez_s=${t}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${ttl / 1000}`, 'ez_inv=; Path=/; Max-Age=0']);
      res.redirect('/');
    } catch (e: any) {
      audit({ action: 'login:error', ip, ok: false, detail: e.message }); res.status(400).send(page('خطأ', `<h1>ما قدرت أتحقق من حساب جوجل</h1><p>يصير لما ينقطع النت لحظة.</p><a class="b" href="/auth/google">${GBTN} جرّب مرة ثانية</a>`));
    }
  });

  // ---- guest API ----
  const api = express.Router();
  const runningJobs = new Map<string, { id: string; name: string }>(); // email -> upload in progress (lets a reloaded page pick it up again)
  api.use((req, res, next) => {
    const s = sessionOf(req); if (!s) return res.status(401).json({ error: 'سجّل دخول من الرابط اللي وصلك' });
    if (req.method !== 'GET' && req.headers['x-ez-guest'] !== '1') return res.status(403).json({ error: 'طلب مرفوض' }); // CSRF guard
    s.lastSeen = Date.now(); (req as any).guest = s; next();
  });
  api.get('/me', (req, res) => {
    const s = (req as any).guest as Session;
    const c = creatorOf(s.email);
    res.json({ email: s.email, expires: s.expires, creator: c ? { max: c.maxProjects, used: owned(s.email), maxZipMb: MAX_NEW_ZIP / 1048576, job: runningJobs.get(s.email) || null } : null, grants: grants.filter(g => g.email === s.email).map(g => ({ id: g.id, project: g.project, owner: !!g.owner, perms: isIsolated(g.project) ? g.perms : g.perms.filter(p => !CODE_PERMS.has(p)), blocked: isIsolated(g.project) ? [] : g.perms.filter(p => CODE_PERMS.has(p)), expiresAt: g.expiresAt, startsAt: g.startsAt, hours: g.hours, ...grantState(g) })), permNames: PERMS });
  });
  api.post('/logout', (req, res) => { const s = (req as any).guest as Session; sessions = sessions.filter(x => x.id !== s.id); saveSessions(); audit({ action: 'logout', email: s.email, ip: ipOf(req) }); res.setHeader('Set-Cookie', 'ez_s=; Path=/; Max-Age=0'); res.json({ ok: true }); });
  // project API: check grant + permission on every request
  const guard = (perm: (req: express.Request, name: string, g: Grant) => string | '' | null) => (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const s = (req as any).guest as Session; const name = req.params.name;
    const g = grants.find(x => x.email === s.email && x.project === name);
    if (!g) return res.status(403).json({ error: 'ما عندك صلاحية على هذا المشروع' });
    const st = grantState(g); if (!st.ok) return res.status(403).json({ error: st.reason });
    let need = perm(req, name, g);
    const touched = [req.query.path, req.query.filename, req.body?.path, req.body?.from, req.body?.to].filter(Boolean).map(x => String(x).replace(/\\/g, '/').split('/').pop() || '');
    if ((touched.some(b => /^\.env/i.test(b)) || /\/export$/.test(req.path)) && need !== null && !g.perms.includes('env.write')) need = 'env.write';
    if (need && CODE_PERMS.has(need) && !isIsolated(name)) { audit({ action: 'denied', email: s.email, grant: g.id, project: name, ip: ipOf(req), ok: false, detail: `${need} needs sandbox` }); return res.status(403).json({ error: 'هذي العملية تحتاج إن المشروع يشتغل معزول. اطلب من صاحب السيرفر يفعّل العزل' }); }
    if (need === null || (need && !g.perms.includes(need))) { audit({ action: 'denied', email: s.email, grant: g.id, project: name, ip: ipOf(req), ok: false, detail: `${req.method} ${req.path}` }); return res.status(403).json({ error: 'هذي العملية مو ضمن صلاحياتك' }); }
    if (req.method !== 'GET' || /\/(download|export)$/.test(req.path) || (req.path.endsWith('/env') === false && /\/env\//.test(req.path))) audit({ action: `${req.method} ${req.path.replace(`/p/${name}`, '') || '/'}`, email: s.email, grant: g.id, project: name, ip: ipOf(req), ok: true, detail: req.method === 'GET' ? String(req.query.path || '') : String((req.body && (req.body.action || req.body.path || req.body.from)) || req.query.path || '') });
    (req as any).grant = g; next();
  };
  // the owner deletes a project: the permission goes with it, so the last steps are followed by the job's number instead
  const removals = new Map<string, string>(); // job id -> email
  api.delete('/p/:name', express.json({ limit: '10kb' }), guard((_req, _name, g) => (g.owner ? '' : null)), (req, res) => {
    const s = (req as any).guest as Session, name = req.params.name;
    if (req.body?.confirm !== name) return res.status(400).json({ error: 'اكتب اسم المشروع للتأكيد' });
    try {
      const j = startRemoval(name, (d: RemovalJob) => audit({ action: 'project:deleted', email: s.email, project: name, ok: d.status === 'done', detail: d.result?.left.join(', ') || d.error }));
      removals.set(j.id, s.email); if (removals.size > 200) removals.delete(removals.keys().next().value as string);
      res.status(202).json({ ok: true, ...j });
    } catch (e: any) { res.status(e.status || 500).json({ error: e.message }); }
  });
  api.get('/removals/:id', (req, res) => {
    const j = removals.get(req.params.id) === ((req as any).guest as Session).email ? removalJob(req.params.id) : null;
    if (!j) return res.status(404).json({ error: 'not found' }); res.json(j);
  });
  const forOwner = (req: express.Request) => req.method === 'GET' && /^\/removal\/?$/.test(req.path); // the list shown before deleting
  api.use('/p/:name', express.json({ limit: '2mb' }), guard((req, _name, g) => (g.owner && forOwner(req) ? '' : permFor(req.method, req.path))), (req, res, next) => { req.url = `/${req.params.name}${req.url === '/' ? '' : req.url}`; projectsRouter(req, res, next); });
  // add a brand-new project: always sandboxed from the first second, and it belongs to whoever uploaded it
  setTimeout(async () => { for (const n of [...unfinished]) { await purgeProject(n).catch(() => {}); markUnfinished(n, false); audit({ action: 'project:cancelled', project: n, detail: 'server restarted during upload' }); } }, 4000);
  const createJobs = new Map<string, string>(); // job id -> email
  const creating = new Set<string>();
  api.post('/projects', (req, res, next) => {
    const s = (req as any).guest as Session; const c = creatorOf(s.email);
    if (isRepairing()) return res.status(409).json({ error: REPAIRING });
    if (!c) { audit({ action: 'denied', email: s.email, ip: ipOf(req), ok: false, detail: 'create project' }); return res.status(403).json({ error: 'ما عندك صلاحية إضافة مشاريع' }); }
    if (owned(s.email) >= c.maxProjects) return res.status(403).json({ error: `وصلت للحد المسموح لك (${c.maxProjects} مشاريع)` });
    if (creating.has(s.email)) return res.status(409).json({ error: 'عندك مشروع ينرفع الحين. انتظر لين يخلص' });
    if (Number(req.headers['content-length'] || 0) > MAX_NEW_ZIP) return res.status(413).json({ error: `الملف أكبر من ${MAX_NEW_ZIP / 1048576} ميجا. احذف منه node_modules و venv، السيرفر ينزّلها بنفسه` });
    if (limited('create:' + s.email, 10, 3600e3)) return res.status(429).json({ error: 'محاولات كثيرة، جرّب بعد ساعة' });
    creating.add(s.email); (req as any).release = () => creating.delete(s.email); res.on('close', () => { if (!(req as any).launched) creating.delete(s.email); });
    next();
  }, express.raw({ type: () => true, limit: MAX_NEW_ZIP }), async (req, res) => {
    const s = (req as any).guest as Session; const bad = (code: number, error: string) => { (req as any).release(); return res.status(code).json({ error }); };
    try {
      const name = String(req.query.name || '').toLowerCase().trim();
      // must start with a letter: PM2 reads a number as a process id and "all" as every process
      if (!/^[a-z][a-z0-9_-]{2,40}$/.test(name) || name === 'all') return bad(400, 'اسم المشروع: يبدأ بحرف إنجليزي، وبعده حروف صغيرة وأرقام و - (3 إلى 41)');
      if (!isZip(req.body)) return bad(400, 'الملف لازم يكون .zip صالح');
      if (!sandboxAvailable()) return bad(503, 'السيرفر مو جاهز لمشاريع معزولة. كلّم صاحب السيرفر');
      if (freeDisk() < MIN_FREE) return bad(507, 'المساحة في السيرفر قليلة. كلّم صاحب السيرفر');
      const names = await pm2Names(); if (!names) return bad(503, 'السيرفر مشغول، جرّب بعد شوي');
      if (names.includes(name) || !nameFree(name)) return bad(409, 'الاسم مستخدم. اختر اسم ثاني');
      if (!creatorOf(s.email)) return bad(403, 'ما عندك صلاحية إضافة مشاريع');
      if (res.destroyed || req.socket.destroyed) return bad(499, 'انلغى الرفع'); // the person closed the page or cancelled meanwhile
      setIsolatedFlag(name, true); (req as any).launched = true;
      // ownership is saved the moment the files are in place, not at the end: a slow install, a closed page or a
      // server restart must never leave the uploader without access to their own project
      const own = () => {
        if (grants.some(g => g.email === s.email && g.project === name)) return;
        const now = Date.now();
        const g: Grant = { id: rand(9), email: s.email, project: name, perms: Object.keys(PERMS), note: 'صاحب المشروع', startsAt: null, expiresAt: null, hours: null, createdAt: now, link: rand(24), logins: 0, lastLogin: now, owner: true };
        grants.push(g); saveGrants(); audit({ action: 'project:create', email: s.email, project: name, grant: g.id, ok: true });
        notify(`${s.email} أضاف مشروع جديد: ${name}`);
      };
      markUnfinished(name, true);
      const id = launch(name, req.body, async (ok, cancelled) => {
        if (cancelled) { // give the sandbox a moment to die first, or npm could recreate the folder behind us
          await new Promise(r => setTimeout(r, 7000)); await purgeProject(name);
          audit({ action: 'project:cancelled', email: s.email, project: name, ok: true });
        }
        (req as any).release(); runningJobs.delete(s.email); markUnfinished(name, false);
        if (cancelled) return;
        if (!projectExists(name)) { setIsolatedFlag(name, false); audit({ action: 'project:create-failed', email: s.email, project: name, ok: false }); }
        else if (!ok) audit({ action: 'project:not-running', email: s.email, project: name, ok: false });
      }, own, () => markUnfinished(name, false));
      runningJobs.set(s.email, { id, name });
      createJobs.set(id, s.email); if (createJobs.size > 200) createJobs.delete(createJobs.keys().next().value as string);
      res.json({ id, name });
    } catch (e: any) { (req as any).release(); res.status(500).json({ error: e.message }); }
  });
  api.post('/projects/jobs/:id/cancel', (req, res) => {
    const s = (req as any).guest as Session; if (createJobs.get(req.params.id) !== s.email) return res.status(404).json({ error: 'not found' });
    if (!cancelJob(req.params.id)) return res.status(409).json({ error: 'الرفع خلص من قبل. لو تبغى تشيله، احذف المشروع من إعداداته' });
    res.json({ ok: true });
  });
  api.get('/projects/jobs/:id', (req, res) => {
    const s = (req as any).guest as Session; const j = createJobs.get(req.params.id) === s.email ? jobView(req.params.id, Math.max(0, +(req.query.from || 0) || 0)) : null;
    if (!j) return res.status(404).json({ error: 'not found' }); res.json({ ...j, created: grants.some(g => g.email === s.email && g.project === j.name), busy: runningJobs.get(s.email)?.id === req.params.id });
  });
  // deploy a new version of the granted project only
  api.post('/deploy/:name', guard(() => 'deploy'), (req, res, next) => { req.url = '/?name=' + encodeURIComponent(req.params.name); (req.query as any).name = req.params.name; projectUploadRouter(req, res, next); });
  api.get('/deploy/:name/jobs/:id', guard(() => 'deploy'), (req, res, next) => { if (jobProject(req.params.id) !== req.params.name) return res.status(404).json({ error: 'not found' }); req.url = `/jobs/${req.params.id}`; projectUploadRouter(req, res, next); });
  app.use('/api/guest', api);
  app.use(['/api', '/socket.io-admin'], (_req, res) => { res.status(404).json({ error: 'not found' }); });

  // ---- SPA (same build as the dashboard, started in guest mode) ----
  const build = BUILD;
  const indexHtml = () => { try { return fs.readFileSync(path.join(build, 'index.html'), 'utf8').replace('<head>', '<head><script>window.__EZ_GUEST__=1</script>').replace(/<title>[^<]*<\/title>/, '<title>بوابة المشاريع</title>').replace(/<link rel="manifest"[^>]*>/, ''); } catch { return 'build missing'; } };
  pageFiles(app, build, ['/favicon.ico', '/manifest.json', '/look.js', '/logo192.svg', '/logo192.png', '/logo512.png', '/maskable.png']);
  app.get('*', (req, res) => {
    const s = sessionOf(req);
    if (!s) return res.status(req.path === '/' ? 200 : 401).send(page('بوابة المشاريع', `<h1>بوابة المشاريع</h1><p>سجّل دخول بحساب جوجل اللي أعطاك صاحب السيرفر صلاحية عليه، وبتشوف مشاريعك.</p><a class="b" href="/auth/google">${GBTN} الدخول بجوجل</a><p class="s"><a href="/privacy">الخصوصية</a>، <a href="/terms">الشروط</a></p><p class="s"><bdi>PokRaxx</bdi>، <a href="/source">الكود</a></p>`));
    res.setHeader('Cache-Control', 'no-store'); res.send(indexHtml());
  });

  const server = http.createServer(app);
  const io = new SocketIOServer(server, { path: '/socket.io', transports: ['websocket', 'polling'] });
  io.use((socket, next) => { const s = sessionOf(socket.request); if (!s) return next(new Error('unauthorized')); (socket.data as any).email = s.email; next(); });
  setupTerminal(io, {
    allow: (socket: Socket, name: string) => {
      const email = (socket.data as any).email; if (!sessionOf(socket.request)) return 'انتهت جلستك';
      const g = grants.find(x => x.email === email && x.project === name); if (!g) return 'ما عندك صلاحية على هذا المشروع';
      const st = grantState(g); if (!st.ok) return st.reason || 'غير متاح'; if (!g.perms.includes('terminal')) return 'الطرفية مو ضمن صلاحياتك';
      if (!isIsolated(name)) return 'الطرفية تحتاج إن المشروع يشتغل معزول';
      return null;
    },
    onOpen: (socket: Socket, name: string) => { const email = (socket.data as any).email; audit({ action: 'terminal:open', email, project: name, ip: String(socket.handshake.headers['cf-connecting-ip'] || socket.handshake.address), ok: true }); },
  });
  kickEmail = (email: string, why: string) => { for (const [, s] of io.sockets.sockets) if ((s.data as any).email === email) { s.emit('term:note', why); s.disconnect(true); } };
  // re-check every minute: expired / outside-hours grants lose live terminals too
  setInterval(() => { for (const [, s] of io.sockets.sockets) { const e = (s.data as any).email; if (!sessionOf(s.request) || !activeGrants(e).length) { s.emit('term:note', 'انتهت صلاحيتك'); s.disconnect(true); } } saveSessions(); }, 60e3).unref();
  server.on('listening', () => { portalRunning = true; console.info(`Guest portal on http://${host}:${port}`); });
  // after self-repair the doorman still holds the port, with the visitors who came meanwhile: ask for it and take over
  let tries = 0;
  server.on('error', (e: NodeJS.ErrnoException) => {
    if (e.code !== 'EADDRINUSE' || ++tries > 3000) { console.error('guest portal error', e); return; }
    if (tries % 20 === 1) void dismissDoorman(port).catch(() => { /* asked again in a second */ });
    setTimeout(() => server.listen(port, host), 50);
  });
  server.listen(port, host);
  return server;
}
