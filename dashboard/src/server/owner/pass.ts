// @group OwnerDoor : reads the signed pass that Cloudflare Access puts on every request it lets through (header Cf-Access-Jwt-Assertion).
// The pass is only believed when Cloudflare's own key signed it, for our application, our team, the owner's e-mail address, and it has not run out.
import crypto from 'crypto';
import https from 'https';

export interface PassRules { team: string; aud: string; email: string } // team = <name>.cloudflareaccess.com, aud = the application's tag
export interface Pass { email: string; id: string; exp: number }
export interface Verdict { pass?: Pass; why: string } // either the pass, or why not
export type Keys = Map<string, crypto.KeyObject>;

const LEEWAY = 30; // seconds: this phone's clock and Cloudflare's may differ a little
const PART = /^[A-Za-z0-9_-]+$/;
const json = (part: string): any => { const v = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')); if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object'); return v; };

export function readPass(token: unknown, rules: PassRules, keys: Keys, now = Date.now()): Verdict {
  if (typeof token !== 'string' || !token) return { why: 'no pass' };
  const parts = token.split('.'); if (token.length > 8192 || parts.length !== 3 || !parts.every(p => PART.test(p))) return { why: 'not a pass' };
  let head: any, c: any; try { head = json(parts[0]); c = json(parts[1]); } catch { return { why: 'not a pass' }; }
  if (head.alg !== 'RS256' || head.crit !== undefined || typeof head.kid !== 'string') return { why: 'wrong kind of signature' };
  const key = keys.get(head.kid); if (!key) return { why: 'unknown key' };
  if (!crypto.verify('sha256', Buffer.from(`${parts[0]}.${parts[1]}`), { key, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from(parts[2], 'base64url'))) return { why: 'signature does not match' };
  // from here on the words are Cloudflare's; now: are they about us, about the owner, and about today?
  const t = now / 1000, num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (c.iss !== `https://${rules.team}`) return { why: 'another team' };
  if (!(Array.isArray(c.aud) ? c.aud : [c.aud]).includes(rules.aud)) return { why: 'another application' };
  if (c.type !== undefined && c.type !== 'app') return { why: 'not an application pass' };
  if (!num(c.exp) || c.exp <= t) return { why: 'ran out' };
  if (!num(c.iat) || c.iat > t + LEEWAY || (c.nbf !== undefined && (!num(c.nbf) || c.nbf > t + LEEWAY))) return { why: 'not valid yet' };
  if (typeof c.email !== 'string' || c.email.toLowerCase() !== rules.email) return { why: 'another person' };
  return { why: '', pass: { email: rules.email, id: `${c.sub || ''}.${c.iat}`, exp: c.exp * 1000 } };
}

const MAX_AGE = 7 * 864e5, REFRESH = 6 * 36e5, PAUSE = 60e3;
const download = (url: string) => new Promise<string>((resolve, reject) => {
  const r = https.get(url, { timeout: 10000 }, res => {
    if (res.statusCode !== 200) { res.resume(); return reject(new Error(`status ${res.statusCode}`)); }
    let d = ''; res.setEncoding('utf8'); res.on('data', x => { d += x; if (d.length > 65536) r.destroy(new Error('too big')); }); res.on('end', () => resolve(d)); res.on('error', reject);
  });
  r.on('error', reject); r.on('timeout', () => r.destroy(new Error('timeout')));
});
export function parseKeys(text: string): Keys {
  const out: Keys = new Map();
  for (const k of JSON.parse(text).keys || []) {
    if (k?.kty !== 'RSA' || typeof k.kid !== 'string' || (k.alg && k.alg !== 'RS256') || (k.use && k.use !== 'sig')) continue;
    const key = crypto.createPublicKey({ key: { kty: 'RSA', n: k.n, e: k.e }, format: 'jwk' }); if ((key.asymmetricKeyDetails?.modulusLength || 0) >= 2048) out.set(k.kid, key);
  }
  if (!out.size) throw new Error('no keys'); return out;
}
// Cloudflare's public keys change every few weeks. They are read again every few hours, and at once (at most once a minute) for a key we do not know.
export class KeyRing {
  private keys: Keys = new Map(); private at = 0; private tried = 0; private busy: Promise<void> | null = null;
  constructor(private team: string, private get: (url: string) => Promise<string> = download) {}
  private load(): Promise<void> {
    this.tried = Date.now();
    return this.busy ||= this.get(`https://${this.team}/cdn-cgi/access/certs`).then(t => { this.keys = parseKeys(t); this.at = Date.now(); }).finally(() => { this.busy = null; });
  }
  private fresh = () => { if (this.at && Date.now() - this.at > MAX_AGE) this.keys = new Map(); return this.keys; };
  async check(token: unknown, rules: PassRules): Promise<Verdict> {
    if (this.at && Date.now() - this.at > REFRESH && Date.now() - this.tried > PAUSE) void this.load().catch(() => { /* the old ones still count for a while */ });
    let v = readPass(token, rules, this.fresh());
    if (v.why === 'unknown key' && (this.busy || Date.now() - this.tried > PAUSE)) {
      try { await this.load(); } catch (e) { return { why: `cannot read Cloudflare's keys: ${(e as Error).message}` }; }
      v = readPass(token, rules, this.fresh());
    }
    return v;
  }
}
