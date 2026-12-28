// @group WaArchive : Browse/search the WhatsApp archive bot's Supabase data (server-side keys only)
import express from 'express';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { attachment, enc, mediaUrl, sb, sbAll, sbPages } from '../services/waStore';
import { chatPage, chatsIn, everything, ExportOptions, exportInfo, fileName, fileSafe, nameOf, today, validZone } from '../services/waExport';

const router: express.Router = express.Router();
// Arabic-insensitive ILIKE: letters with common spelling variants become single-char wildcards
function arPattern(word: string) {
  const clean = word.replace(/[\u064B-\u0652\u0640]/g, '').replace(/[%*,()]/g, '');
  return '*' + clean.replace(/[اأإآءؤئ]/g, '_').replace(/[ةه]/g, '_').replace(/[ىي]/g, '_') + '*';
}
const MSG_COLS = 'id,wa_message_id,phone,chat_id,direction,msg_type,body,media_path,media_mime,duration_sec,sent_at,sender_name,is_group';

// Chats list with names, counts, last activity
router.get('/chats', async (_req, res) => {
  try {
    const [contacts, recent] = await Promise.all([
      sbAll('contacts?select=phone,display_name,consent_status,recording&order=phone.asc'),
      sbAll('messages?select=phone,sent_at,body,msg_type&order=sent_at.desc,id.desc', 50000),
    ]);
    const map: Record<string, any> = {};
    for (const c of contacts) map[c.phone] = { ...c, count: 0, last: null, lastBody: null };
    for (const m of recent) {
      const c = map[m.phone] || (map[m.phone] = { phone: m.phone, display_name: null, count: 0, last: null });
      c.count++; if (!c.last) { c.last = m.sent_at; c.lastBody = m.msg_type === 'text' ? m.body : `[${m.msg_type}]`; }
    }
    res.json({ chats: Object.values(map).filter((c: any) => c.count).sort((a: any, b: any) => (b.last || '').localeCompare(a.last || '')), totalMessages: recent.length });
  } catch (e: any) { res.status(e.status || 500).json({ error: e.message }); }
});

// Smart search: phone, words, date range, hour-of-day range, type, direction
router.get('/search', async (req, res) => {
  try {
    const q: string[] = [`select=${MSG_COLS}`, 'order=sent_at.desc,id.desc'];
    const phone = String(req.query.phone || '').replace(/\D/g, '');
    if (phone) q.push(`phone=like.${enc('*' + phone + '*')}`);
    const words = String(req.query.text || '').split(/\s+/).filter(w => w.length >= 2).slice(0, 5);
    for (const w of words) q.push(`body=ilike.${enc(arPattern(w))}`);
    if (req.query.from) q.push(`sent_at=gte.${enc(String(req.query.from))}`);
    if (req.query.to) q.push(`sent_at=lte.${enc(String(req.query.to))}`);
    if (req.query.type) q.push(`msg_type=eq.${enc(String(req.query.type))}`);
    if (req.query.dir) q.push(`direction=eq.${enc(String(req.query.dir))}`);
    const limit = Math.min(+(req.query.limit || 200), 500);
    // hour-of-day filter in the viewer's timezone (minutes offset from UTC, like Date#getTimezoneOffset * -1)
    const hFrom = req.query.hourFrom != null ? +req.query.hourFrom : null, hTo = req.query.hourTo != null ? +req.query.hourTo : null;
    let rows: any[] = [], total = 0;
    if (hFrom != null && hTo != null) { // the store cannot be asked for an hour of the day: go back page by page until there is enough
      const off = +(req.query.tz || 0), wanted = (m: any) => { const h = new Date(new Date(m.sent_at).getTime() + off * 60e3).getUTCHours(); return hFrom <= hTo ? h >= hFrom && h < hTo : h >= hFrom || h < hTo; };
      for await (const p of sbPages(`messages?${q.join('&')}`, 20000)) rows.push(...p.rows.filter(wanted)); total = rows.length; rows = rows.slice(0, limit);
    } else ({ rows, total } = await sb(`messages?${q.join('&')}&limit=${limit}`));
    const names = await sb(`contacts?select=phone,display_name&phone=in.(${[...new Set(rows.map((r: any) => r.phone))].map(p => enc(`"${p}"`)).join(',') || '""'})`);
    const nm: Record<string, string> = {}; for (const c of names.rows) nm[c.phone] = c.display_name;
    res.json({ results: rows.map((r: any) => ({ ...r, name: nm[r.phone] || r.sender_name || null })), total });
  } catch (e: any) { res.status(e.status || 500).json({ error: e.message }); }
});

// One conversation: the newest messages, those around a moment, or the next ones before or after what is shown already. Messages of the
// same second lie on both sides of an edge, so the page asks with "up to and including" and leaves out what it has.
const PAGE = 80;
router.get('/chat/:phone', async (req, res) => {
  try {
    const phone = req.params.phone.replace(/[^\w:@.-]/g, ''), of = `messages?select=${MSG_COLS}&phone=eq.${enc(phone)}`, at = (k: string) => (req.query[k] ? enc(String(req.query[k])) : '');
    const older = async (edge: string, n: number) => { const r = await sb(`${of}${edge && `&sent_at=lte.${edge}`}&order=sent_at.desc,id.desc&limit=${n}`); return { rows: r.rows.reverse(), more: r.total > r.rows.length }; };
    const newer = async (edge: string, n: number, op = 'gte') => { const r = await sb(`${of}&sent_at=${op}.${edge}&order=sent_at.asc,id.asc&limit=${n}`); return { rows: r.rows, more: r.total > r.rows.length }; };
    if (at('before')) { const o = await older(at('before'), PAGE); return res.json({ messages: o.rows, older: o.more }); }
    if (at('after')) { const n = await newer(at('after'), PAGE); return res.json({ messages: n.rows, newer: n.more }); }
    const [o, n, c] = await Promise.all([older(at('around'), at('around') ? PAGE / 2 : PAGE), at('around') ? newer(at('around'), PAGE / 2, 'gt') : { rows: [], more: false }, sb(`contacts?select=phone,display_name,consent_status&phone=eq.${enc(phone)}`)]);
    res.json({ contact: c.rows[0] || { phone }, messages: [...o.rows, ...n.rows], older: o.more, newer: n.more });
  } catch (e: any) { res.status(e.status || 500).json({ error: e.message }); }
});

// Daily counts for the timeline heat strip
router.get('/timeline', async (req, res) => {
  try {
    const phone = String(req.query.phone || '').replace(/\D/g, '');
    const since = new Date(Date.now() - 90 * 864e5).toISOString();
    const rows = await sbAll(`messages?select=sent_at${phone ? `&phone=like.${enc('*' + phone + '*')}` : ''}&sent_at=gte.${enc(since)}&order=sent_at.asc,id.asc`, 50000);
    const off = +(req.query.tz || 0); const days: Record<string, number> = {};
    for (const r of rows) { const d = new Date(new Date(r.sent_at).getTime() + off * 60e3).toISOString().slice(0, 10); days[d] = (days[d] || 0) + 1; }
    res.json({ days });
  } catch (e: any) { res.status(e.status || 500).json({ error: e.message }); }
});

// Short-lived link to one voice note: to play it, or (with ?save=<name>) to download it under that name
router.get('/media', (req, res) => {
  try {
    const key = String(req.query.path || ''); if (!key || key.includes('..')) return res.status(400).json({ error: 'bad path' });
    const save = fileSafe(String(req.query.save || ''));
    res.json({ url: mediaUrl(key, save ? `${save}.ogg` : undefined) });
  } catch (e: any) { res.status(e.status || 500).json({ error: e.message }); }
});

// ---------- download: one chat as a page, or everything as a zip ----------
function options(q: any): ExportOptions {
  const when = (v: any) => { const t = v ? new Date(String(v)) : null; return t && !isNaN(+t) ? t.toISOString() : undefined; };
  return { phone: q.phone ? String(q.phone).replace(/[^\w:@.-]/g, '') : undefined, from: when(q.from), to: when(q.to), voice: q.voice !== '0', tz: validZone(String(q.tz || '')) };
}
router.get('/export/info', async (req, res) => {
  try { res.json(await exportInfo(options(req.query))); } catch (e: any) { res.status(e.status || 500).json({ error: e.message }); }
});
router.get('/export', async (req, res) => {
  try {
    const o = options(req.query); const chats = await chatsIn(o); // problems with the database show up here, before anything is sent
    if (!chats.length) return res.status(404).json({ error: 'ما فيه رسايل في هالفترة' });
    const one = o.phone ? chats[0] : null;
    res.setHeader('Content-Type', one ? 'text/html; charset=utf-8' : 'application/zip');
    res.setHeader('Content-Disposition', attachment(one ? `واتساب - ${one.display_name ? fileName(one) : nameOf(one).replace('+', '')} - ${today(o.tz)}.html` : `أرشيف واتساب - ${today(o.tz)}.zip`));
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
    // if something breaks halfway the connection is cut, so the browser reports a failed download and not half a file
    await pipeline(Readable.from(one ? chatPage(one, o) : everything(chats, o)), res);
  } catch (e: any) { if (!res.headersSent) res.status(e.status || 500).json({ error: e.message }); else res.destroy(); }
});
export default router;
