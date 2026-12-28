// @group WaExport : turn saved WhatsApp chats into files that open anywhere, without internet and without the dashboard.
// One chat = one .html page with its voice notes inside it. Everything = a .zip with one page per chat plus the raw rows.
import { enc, readMedia, sb, sbAll, sbPages } from './waStore';
import { zipStream, ZipEntry } from '../utils/zipStream';

export interface ExportOptions { phone?: string; from?: string; to?: string; voice: boolean; tz: string }
export interface Contact { phone: string; display_name?: string | null }

const COLS = 'id,phone,direction,msg_type,body,media_path,media_mime,duration_sec,sent_at,sender_name';
const KIND: Record<string, string> = { image: 'صورة', video: 'فيديو', document: 'ملف', sticker: 'ملصق', audio: 'صوتية', other: 'رسالة من نوع ثاني' };
const html = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
// message text comes from other people: everything is escaped first, then plain web addresses become links
const linked = (s: string) => html(s).replace(/https?:\/\/[^\s<>]+/g, u => { const end = u.match(/(?:&#\d+;|[.,!?؟،)\]])+$/)?.[0] ?? ''; const a = end ? u.slice(0, -end.length) : u; return `<a href="${a}" target="_blank" rel="noopener noreferrer">${a}</a>${end}`; });
export const fileSafe = (s: string) => s.replace(/[^\p{L}\p{M}\p{N} ._-]/gu, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '').slice(0, 60).trim();
export const clock = (sec?: number | null) => (sec ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : '');
export const validZone = (tz: string) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return tz; } catch { return 'Asia/Muscat'; } };
export const nameOf = (c: Contact) => (c.display_name || '').trim() || (c.phone.startsWith('lid:') ? 'رقم مخفي' : `+${c.phone}`);
export const fileName = (c: Contact) => { const n = fileSafe(c.display_name || ''), p = fileSafe(c.phone); return n ? `${n} - ${p}` : p; };
export const today = (tz: string) => new Date().toLocaleDateString('en-CA', { timeZone: tz }); // 2026-12-23

const range = (o: ExportOptions) => (o.from ? `&sent_at=gte.${enc(o.from)}` : '') + (o.to ? `&sent_at=lte.${enc(o.to)}` : '');
const where = (o: ExportOptions) => (o.phone ? `&phone=eq.${enc(o.phone)}` : '') + range(o);

// how much is about to be downloaded, shown before the person starts
export async function exportInfo(o: ExportOptions) {
  const w = where(o);
  const [all, voice, nofile] = await Promise.all([
    sb(`messages?select=id&limit=1${w}`),
    sbAll(`messages?select=media_bytes&msg_type=eq.audio&media_path=not.is.null&order=id.asc${w}`),
    sb(`messages?select=id&limit=1&msg_type=in.(image,video,document,sticker)${w}`),
  ]);
  const voiceBytes = voice.reduce((n, r) => n + (r.media_bytes || 0), 0);
  // a voice note grows by a third inside the page; around 250 bytes per message
  return { messages: all.total, voice: voice.length, withoutFile: nofile.total, bytes: Math.round(all.total * 250 + (o.voice ? voiceBytes * 4 / 3 : 0)) };
}

const STYLE = `:root{color-scheme:light dark;--bg:#f3f1ec;--in:#fff;--out:#d8f0dd;--ink:#1b1d1c;--dim:#676d6a;--line:#dcd8cf}
@media(prefers-color-scheme:dark){:root{--bg:#101312;--in:#1d2221;--out:#153f33;--ink:#ecefed;--dim:#9aa4a0;--line:#2a302e}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 system-ui,"Segoe UI",Tahoma,sans-serif}
header,main,footer{max-width:760px;margin:0 auto;padding:12px 14px}header{border-bottom:1px solid var(--line)}footer{border-top:1px solid var(--line);margin-top:20px}
h1{font-size:21px;line-height:1.3;margin:6px 0 2px}header p,footer p{margin:2px 0;color:var(--dim);font-size:13px}
h2{font-size:12px;font-weight:600;color:var(--dim);text-align:center;margin:20px 0 8px}
.m{width:fit-content;max-width:84%;padding:7px 11px;margin:4px 0;border-radius:12px;background:var(--in);overflow-wrap:anywhere;break-inside:avoid}
.o{background:var(--out);margin-inline-start:auto}.m p{margin:0;white-space:pre-wrap}.m i{font-style:normal;color:var(--dim)}.m time{display:block;font-size:11px;color:var(--dim)}
.m a{color:inherit;direction:ltr;unicode-bidi:isolate}audio{display:block;width:min(270px,66vw);height:40px}`;

// The page is made piece by piece. "missing" counts voice notes whose file could not be fetched.
export async function* chatPage(c: Contact, o: ExportOptions, note = { missing: 0 }): AsyncGenerator<string> {
  const day = new Intl.DateTimeFormat('ar-OM-u-nu-latn', { timeZone: o.tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const hour = new Intl.DateTimeFormat('ar-OM-u-nu-latn', { timeZone: o.tz, hour: 'numeric', minute: '2-digit' });
  let last = '', first = true, missing = 0;
  for await (const page of sbPages(`messages?select=${COLS}&order=sent_at.asc,id.asc${where({ ...o, phone: c.phone })}`)) {
    if (first) {
      first = false;
      yield `<!doctype html>\n<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
        + `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; media-src data:"><title>${html(nameOf(c))}</title><style>${STYLE}</style></head><body>`
        + `<header><h1><bdi>${html(nameOf(c))}</bdi></h1><p>${c.display_name && !c.phone.startsWith('lid:') ? `<bdi dir="ltr">+${html(c.phone)}</bdi> · ` : ''}${page.total} رسالة</p></header><main>`;
    }
    // fetch the next few voice notes while the current one is being written
    const voices = o.voice ? page.rows.filter(m => m.msg_type === 'audio' && m.media_path) : [];
    const loading = new Map<any, Promise<Buffer | null>>(); let started = 0;
    const load = (upTo: number) => { for (; started < Math.min(upTo, voices.length); started++) loading.set(voices[started], readMedia(voices[started].media_path)); };
    load(6);
    let v = 0;
    for (const m of page.rows) {
      const t = new Date(m.sent_at), d = day.format(t); let out = '';
      if (d !== last) { last = d; out += `<h2>${d}</h2>`; }
      out += `<div class="m${m.direction === 'out' ? ' o' : ''}">`;
      if (m.msg_type === 'audio' && m.media_path && o.voice) {
        load(++v + 6); const file = await loading.get(m)!; loading.delete(m);
        const type = /^audio\/[\w.+-]+/.exec(m.media_mime || '')?.[0] || 'audio/ogg';
        if (file) out += `<audio controls preload="none" src="data:${type};base64,${file.toString('base64')}"></audio>`;
        else { missing++; note.missing++; out += '<i>صوتية (ما قدرت أجيب ملفها)</i>'; }
      } else if (m.msg_type !== 'text') out += `<i>${KIND[m.msg_type] || KIND.other}</i>`;
      if (m.body) out += `<p dir="auto">${linked(String(m.body))}</p>`;
      yield `${out}<time>${hour.format(t)}${m.msg_type === 'audio' && m.duration_sec ? ` · ${clock(m.duration_sec)}` : ''}</time></div>\n`;
    }
  }
  if (first) return;
  yield `</main><footer><p>من أرشيف الواتساب · نزل يوم ${day.format(new Date())}</p>`
    + `<p>الصور والفيديوهات والملفات ما يحفظها الأرشيف، فيظهر مكانها نوعها بس.</p>`
    + (missing ? `<p>${missing} صوتية ما قدرت أجيب ملفها وقت التنزيل.</p>` : '') + `</footer></body></html>\n`;
}

async function* rawRows(pathq: string): AsyncGenerator<string> {
  let sep = '[\n'; for await (const p of sbPages(pathq)) for (const r of p.rows) { yield sep + JSON.stringify(r); sep = ',\n'; }
  yield sep === '[\n' ? '[]\n' : '\n]\n';
}
// every chat that has messages in the chosen period
export async function* everything(contacts: Contact[], o: ExportOptions): AsyncGenerator<Buffer> {
  const entries = async function* (): AsyncGenerator<ZipEntry> {
    const note = { missing: 0 };
    for (const c of contacts) yield { name: `${fileName(c)}.html`, data: chatPage(c, o, note) };
    // the rows as they are in the database: this is the part a program can read back
    yield { name: 'نسخة احتياطية/messages.json', data: rawRows(`messages?select=*&order=id.asc${range(o)}`) };
    yield { name: 'نسخة احتياطية/contacts.json', data: rawRows('contacts?select=*&order=phone.asc') };
    if (note.missing) yield { name: 'ملاحظة.txt', data: [`\ufeff${note.missing} صوتية ما قدرت أجيب ملفها وقت التنزيل. مكانها مكتوب داخل المحادثة.\r\n`] };
  };
  yield* zipStream(entries());
}
export async function chatsIn(o: ExportOptions): Promise<Contact[]> {
  const [rows, contacts] = await Promise.all([sbAll(`messages?select=phone&order=id.asc${where(o)}`), sbAll('contacts?select=phone,display_name&order=phone.asc')]);
  const names = new Map(contacts.map(c => [c.phone, c.display_name]));
  return [...new Set<string>(rows.map(r => r.phone))].map(phone => ({ phone, display_name: names.get(phone) || null }));
}
