// @group WaStore : read-only access to the WhatsApp archive bot's data (rows in Supabase, voice notes in R2). Keys stay on the server.
import fs from 'fs';
import crypto from 'crypto';

const ENV_FILE = process.env.WA_BOT_ENV || '/root/apps/whatsapp-bot/.env';
export const enc = encodeURIComponent;
const problem = (message: string, status: number) => Object.assign(new Error(message), { status });

export function waEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    for (const l of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
      const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (!m) continue;
      out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  } catch { /* missing */ }
  return out;
}

export async function sb(pathq: string): Promise<{ rows: any[]; total: number }> {
  const e = waEnv();
  if (!e.SUPABASE_URL || !e.SUPABASE_SERVICE_ROLE_KEY) throw problem('ملف .env حق البوت غير موجود أو ناقص', 500);
  const r = await fetch(`${e.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/${pathq}`, {
    headers: { apikey: e.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${e.SUPABASE_SERVICE_ROLE_KEY}`, Prefer: 'count=exact' },
    signal: AbortSignal.timeout(30000),
  });
  const text = await r.text();
  if (!r.ok) throw problem(`Supabase ${r.status}: ${text.slice(0, 200)}`, 502);
  return { rows: JSON.parse(text || '[]'), total: +(r.headers.get('content-range')?.split('/')[1] || 0) };
}
// Supabase returns at most 1000 rows per request, whatever "limit" says, so longer lists are read page by page.
// The query needs a fixed order, or a row could be skipped between two pages.
export async function* sbPages(pathq: string, max = Infinity): AsyncGenerator<{ rows: any[]; total: number }> {
  for (let got = 0; got < max;) {
    const page = await sb(`${pathq}&limit=1000&offset=${got}`); got += page.rows.length;
    if (page.rows.length) yield page;
    if (!page.rows.length || got >= page.total) return;
  }
}
export async function sbAll(pathq: string, max?: number): Promise<any[]> {
  const all: any[] = []; for await (const p of sbPages(pathq, max)) all.push(...p.rows); return all;
}

// AWS SigV4 wants these five characters encoded as well
const rfc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
export const attachment = (name: string) => `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${rfc(name)}`;
// Short-lived link to one voice note in R2 (SigV4, no SDK). With a name, the browser saves it under that name instead of playing it.
export function mediaUrl(key: string, saveAs?: string): string {
  const e = waEnv();
  if (!e.R2_ACCOUNT_ID || !e.R2_ACCESS_KEY_ID || !e.R2_SECRET_ACCESS_KEY || !e.R2_BUCKET) throw problem('R2 غير مضبوط', 500);
  const base = (e.R2_ENDPOINT || `https://${e.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`).replace(/\/$/, '');
  const host = new URL(base).host, region = 'auto', service = 's3';
  const amz = new Date().toISOString().replace(/[:-]|\.\d{3}/g, ''), date = amz.slice(0, 8), scope = `${date}/${region}/${service}/aws4_request`;
  const uri = '/' + [e.R2_BUCKET, ...key.split('/')].map(rfc).join('/');
  const qs: Record<string, string> = { 'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `${e.R2_ACCESS_KEY_ID}/${scope}`, 'X-Amz-Date': amz, 'X-Amz-Expires': '300', 'X-Amz-SignedHeaders': 'host' };
  if (saveAs) qs['response-content-disposition'] = attachment(saveAs);
  const query = Object.keys(qs).sort().map(k => `${rfc(k)}=${rfc(qs[k])}`).join('&');
  const canon = ['GET', uri, query, `host:${host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', amz, scope, crypto.createHash('sha256').update(canon).digest('hex')].join('\n');
  const h = (k: crypto.BinaryLike, d: string) => crypto.createHmac('sha256', k).update(d).digest();
  const sig = crypto.createHmac('sha256', h(h(h(h('AWS4' + e.R2_SECRET_ACCESS_KEY, date), region), service), 'aws4_request')).update(toSign).digest('hex');
  return `${base}${uri}?${query}&X-Amz-Signature=${sig}`;
}
// the file itself; null = it is not there, or it could not be fetched in three tries
export async function readMedia(key: string): Promise<Buffer | null> {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(mediaUrl(key), { signal: AbortSignal.timeout(30000) });
      if (r.ok) return Buffer.from(await r.arrayBuffer());
      if (r.status === 404) return null;
    } catch { /* try again */ }
    await new Promise(r => setTimeout(r, 500 * (i + 1)));
  }
  return null;
}
