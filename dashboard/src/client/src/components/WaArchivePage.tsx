import React, { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { ArrowDownTrayIcon, ArrowRightIcon, MagnifyingGlassIcon, MicrophoneIcon, PlayIcon, XMarkIcon } from '@heroicons/react/24/outline';
import PageHeader from './PageHeader';
import WaDownload, { DownloadTarget } from './WaDownload';
import { count, LOCALE, secs } from '../L';

// @group WaArchivePage : WhatsApp archive browser with one smart search box (number + words + time)
const AR_DIGITS: Record<string, string> = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9' };
const norm = (s: string) => s.replace(/[٠-٩]/g, d => AR_DIGITS[d]).replace(/[\u064B-\u0652\u0640]/g, '');
const hour = (t: string) => new Date(t).toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit' }), dayOf = (t: string) => new Date(t).toDateString();
const dayLine = (t: string) => { const d = new Date(t), y = d.getFullYear() !== new Date().getFullYear(); return dayOf(t) === new Date().toDateString() ? 'اليوم' : d.toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', ...(y ? { year: 'numeric' } : {}) }); };
const short = (t: string) => { const d = new Date(t), today = new Date().toDateString() === d.toDateString(); return today ? d.toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'long' }); };
const KIND: Record<string, string> = { image: 'صورة', video: 'فيديو', document: 'ملف', sticker: 'ملصق', audio: 'صوتية', other: 'رسالة من نوع ثاني' };
const kind = (type: string) => KIND[type] || KIND.other;
const preview = (last: string | null) => { const m = /^\[(\w+)\]$/.exec(last || ''); return m ? kind(m[1]) : last; };
const dayStart = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };

interface Parsed { phone?: string; text: string; from?: Date; to?: Date; hourFrom?: number; hourTo?: number; type?: string; dir?: string; chips: string[]; }
export function parseQuery(raw: string): Parsed {
  let s = ' ' + norm(raw).trim() + ' ';
  const p: Parsed = { text: '', chips: [] };
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => void) => { const m = s.match(re); if (m) { fn(m); s = s.replace(m[0], ' '); } };
  const now = new Date();
  // dates dd/mm[/yyyy] (one or a range)
  const dates: Date[] = [];
  let m: RegExpMatchArray | null;
  while ((m = s.match(/(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?/))) {
    const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : now.getFullYear();
    dates.push(new Date(y, +m[2] - 1, +m[1])); s = s.replace(m[0], ' ');
  }
  if (dates.length) { const a = dates[0], b = dates[dates.length - 1]; p.from = dayStart(a < b ? a : b); p.to = new Date(dayStart(a < b ? b : a).getTime() + 864e5 - 1); p.chips.push(dates.map(d => d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' })).join(' إلى ')); }
  take(/\s(قبل امس|قبل أمس)\s/, () => { p.from = dayStart(new Date(now.getTime() - 2 * 864e5)); p.to = new Date(p.from.getTime() + 864e5 - 1); p.chips.push('قبل أمس'); });
  take(/\s(امس|أمس|البارحه|البارحة)\s/, () => { p.from = dayStart(new Date(now.getTime() - 864e5)); p.to = new Date(p.from.getTime() + 864e5 - 1); p.chips.push('أمس'); });
  take(/\s(اليوم)\s/, () => { p.from = dayStart(now); p.chips.push('اليوم'); });
  take(/\s(الاسبوع الماضي|الأسبوع الماضي)\s/, () => { p.from = dayStart(new Date(now.getTime() - 14 * 864e5)); p.to = dayStart(new Date(now.getTime() - 7 * 864e5)); p.chips.push('الأسبوع الماضي'); });
  take(/\s(هالاسبوع|هالأسبوع|الاسبوع|الأسبوع)\s/, () => { p.from = dayStart(new Date(now.getTime() - 7 * 864e5)); p.chips.push('آخر 7 أيام'); });
  take(/\s(الشهر الماضي)\s/, () => { p.from = new Date(now.getFullYear(), now.getMonth() - 1, 1); p.to = new Date(now.getFullYear(), now.getMonth(), 1); p.chips.push('الشهر الماضي'); });
  take(/\s(هالشهر|الشهر)\s/, () => { p.from = new Date(now.getFullYear(), now.getMonth(), 1); p.chips.push('هالشهر'); });
  // time of day
  take(/بين\s*(\d{1,2})\s*(?:و|-)\s*(\d{1,2})/, mm => { p.hourFrom = +mm[1] % 24; p.hourTo = +mm[2] % 24; p.chips.push(`بين ${mm[1]} و${mm[2]}`); });
  take(/الساعه\s*(\d{1,2})|الساعة\s*(\d{1,2})/, mm => { const h = +(mm[1] || mm[2]) % 24; p.hourFrom = h; p.hourTo = (h + 1) % 24; p.chips.push(`الساعة ${h}`); });
  const parts: [RegExp, number, number, string][] = [[/\s(الصبح|صباح|الصباح|الفجر)\s/, 5, 12, 'الصباح'], [/\s(الظهر|ظهر)\s/, 12, 15, 'الظهر'], [/\s(العصر|بعد العصر|عصر)\s/, 15, 18, 'العصر'], [/\s(المغرب|مغرب|المسا|مساء|المساء)\s/, 18, 21, 'المساء'], [/\s(الليل|بالليل|ليل)\s/, 21, 5, 'الليل']];
  for (const [re, a, b, l] of parts) take(re, () => { p.hourFrom = a; p.hourTo = b; p.chips.push(l); });
  // type & direction
  take(/\s(صوت|صوتيه|صوتية|صوتي|فويس|ريكورد)\s/, () => { p.type = 'audio'; p.chips.push('صوتيات'); });
  take(/\s(صور|صوره|صورة)\s/, () => { p.type = 'image'; p.chips.push('صور'); });
  take(/\s(مني|ارسلت|أرسلت|رسايلي)\s/, () => { p.dir = 'out'; p.chips.push('رسايلي'); });
  take(/\s(منهم|وصلني|وصلتني)\s/, () => { p.dir = 'in'; p.chips.push('رسايلهم'); });
  // phone number (6+ digits)
  take(/\+?(\d[\d\s]{5,16}\d)/, mm => { p.phone = mm[1].replace(/\s/g, ''); p.chips.push(`الرقم ${p.phone}`); });
  p.text = s.replace(/\s+/g, ' ').trim();
  if (p.text) p.chips.push(`«${p.text}»`);
  return p;
}

const Highlight: React.FC<{ text: string; words: string[] }> = ({ text, words }) => {
  if (!words.length || !text) return <>{text}</>;
  const esc = words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[اأإآ]/g, '[اأإآء]').replace(/[ةه]/g, '[ةه]').replace(/[ىي]/g, '[ىي]'));
  const parts = text.split(new RegExp(`(${esc.join('|')})`, 'gi'));
  return <>{parts.map((x, i) => i % 2 ? <mark key={i} className="bg-warn/40 text-inherit rounded px-0.5">{x}</mark> : x)}</>;
};

const Audio: React.FC<{ path: string; save: string }> = ({ path, save }) => {
  const [url, setUrl] = useState(''), [err, setErr] = useState('');
  const link = (name = '') => axios.get(`/api/wa-archive/media?path=${encodeURIComponent(path)}${name ? `&save=${encodeURIComponent(name)}` : ''}`).then(r => r.data.url as string);
  // the link itself tells the browser to save the file, so the page stays where it is
  const download = () => { setErr(''); link(save).then(u => { const a = document.createElement('a'); a.href = u; document.body.appendChild(a); a.click(); a.remove(); }).catch(() => setErr('ما نزلت. جرّب مرة ثانية.')); };
  const play = () => { setErr(''); link().then(setUrl).catch(() => setErr('ما اشتغلت. جرّب مرة ثانية.')); };
  return <span className="flex flex-wrap items-center gap-2">
    {url ? <audio src={url} controls autoPlay className="h-9 max-w-[52vw] sm:max-w-xs" /> : <button type="button" className="btn btn-sm" onClick={play}><PlayIcon />تشغيل</button>}
    <button type="button" className="btn-icon" title="تنزيل الصوتية" aria-label="تنزيل الصوتية" onClick={download}><ArrowDownTrayIcon /></button>
    {err && <span className="text-xs text-bad">{err}</span>}
  </span>;
};
const stamp = (t: string) => { const d = new Date(t), z = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}.${z(d.getMinutes())}`; };

const Bubble: React.FC<{ m: any; words: string[]; who: string; focus?: boolean }> = ({ m, words, who, focus }) => (
  <div id={`msg-${m.id}`} className={`max-w-[84%] rounded-lg px-3.5 py-2 my-1 text-sm ${m.direction === 'out' ? 'bg-ok/15 ms-auto' : 'bg-raise me-auto'} ${focus ? 'ring-2 ring-warn' : ''}`}>
    {m.msg_type === 'text' ? <div dir="auto" className="whitespace-pre-wrap break-words"><Highlight text={m.body || ''} words={words} /></div>
      : m.msg_type === 'audio' && m.media_path ? <div className="flex items-center gap-2"><MicrophoneIcon className="h-5 w-5 text-subtle shrink-0" aria-label="صوتية" />{m.duration_sec ? <span className="text-xs text-subtle whitespace-nowrap">{secs(m.duration_sec)}</span> : null}<Audio path={m.media_path} save={`صوتية ${who} ${stamp(m.sent_at)}`} /></div>
      : <div className="text-subtle">{kind(m.msg_type)}{m.body ? <div dir="auto" className="whitespace-pre-wrap break-words text-ink"><Highlight text={m.body} words={words} /></div> : null}</div>}
    <div className="text-xs text-faint mt-0.5">{hour(m.sent_at)}</div>
  </div>
);
const TRY = ['أمس العصر', 'صوت هالأسبوع', 'مني اليوم', 'بين 8 و 10'];

const WaArchivePage: React.FC = () => {
  const [chats, setChats] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<any[] | null>(null), [found, setFound] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [conv, setConv] = useState<any>(null), [opened, setOpened] = useState(0), [more, setMore] = useState<'' | 'before' | 'after'>('');
  const [focusId, setFocusId] = useState<number | null>(null);
  const [timeline, setTimeline] = useState<Record<string, number>>({});
  const [chatFilter, setChatFilter] = useState('');
  const [download, setDownload] = useState<DownloadTarget | null>(null), [day, setDay] = useState('');
  const tz = -new Date().getTimezoneOffset();
  const parsed = useMemo(() => parseQuery(q), [q]);
  const words = parsed.text.split(/\s+/).filter(w => w.length >= 2);
  const convRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    axios.get('/api/wa-archive/chats').then(r => { setChats(r.data.chats); setTotal(r.data.totalMessages); }).catch(e => setErr(e?.response?.data?.error || 'ما قدرت أوصل للرسايل المحفوظة.'));
  }, []);
  useEffect(() => {
    axios.get(`/api/wa-archive/timeline?tz=${tz}${parsed.phone ? `&phone=${parsed.phone}` : ''}`).then(r => setTimeline(r.data.days)).catch(() => {});
  }, [parsed.phone, tz]);
  useEffect(() => { if (focusId) setTimeout(() => document.getElementById(`msg-${focusId}`)?.scrollIntoView({ block: 'center' }), 50); else convRef.current?.scrollTo(0, convRef.current.scrollHeight); }, [opened]); // eslint-disable-line react-hooks/exhaustive-deps

  const search = async (override?: Parsed) => {
    const p = override || parsed; setBusy(true); setErr('');
    const params = new URLSearchParams({ tz: String(tz) });
    if (p.phone) params.set('phone', p.phone); if (p.text) params.set('text', p.text);
    if (p.from) params.set('from', p.from.toISOString()); if (p.to) params.set('to', p.to.toISOString());
    if (p.hourFrom != null) { params.set('hourFrom', String(p.hourFrom)); params.set('hourTo', String(p.hourTo)); }
    if (p.type) params.set('type', p.type); if (p.dir) params.set('dir', p.dir);
    try { const r = await axios.get(`/api/wa-archive/search?${params}`); setResults(r.data.results); setFound(r.data.total ?? r.data.results.length); } catch (e: any) { setErr(e?.response?.data?.error || 'ما كمل البحث. جرّب مرة ثانية.'); }
    setBusy(false);
  };
  const openChat = async (phone: string, around?: string, id?: number) => {
    try { const r = await axios.get(`/api/wa-archive/chat/${encodeURIComponent(phone)}${around ? `?around=${encodeURIComponent(around)}` : ''}`); setConv(r.data); setFocusId(id || null); setOpened(n => n + 1); setErr(''); if (window.matchMedia?.('(max-width: 767px)').matches) window.scrollTo(0, 0); }
    catch (e: any) { setErr(e?.response?.data?.error || 'ما انفتحت المحادثة. جرّب مرة ثانية.'); }
  };
  // the next messages before or after the ones on the page; what one is reading stays where it is
  const next = async (way: 'before' | 'after') => {
    const list = conv.messages as any[], edge = way === 'before' ? list[0] : list[list.length - 1], box = convRef.current; if (!edge || more) return; setMore(way);
    try {
      const r = (await axios.get(`/api/wa-archive/chat/${encodeURIComponent(conv.contact.phone)}?${way}=${encodeURIComponent(edge.sent_at)}`)).data, known = new Set(list.map(m => m.id)), fresh = r.messages.filter((m: any) => !known.has(m.id)), high = box?.scrollHeight ?? 0, top = box?.scrollTop ?? 0;
      setConv((c: any) => (c?.contact.phone !== conv.contact.phone ? c : way === 'before' ? { ...c, messages: [...fresh, ...c.messages], older: !!r.older && fresh.length > 0 } : { ...c, messages: [...c.messages, ...fresh], newer: !!r.newer && fresh.length > 0 }));
      if (way === 'before' && box) requestAnimationFrame(() => { box.scrollTop = top + box.scrollHeight - high; });
    } catch (e: any) { setErr(e?.response?.data?.error || 'ما وصلت الرسايل. جرّب مرة ثانية.'); }
    setMore('');
  };
  const last90 = Array.from({ length: 90 }, (_, i) => { const d = new Date(Date.now() - (89 - i) * 864e5 + tz * 60e3); return d.toISOString().slice(0, 10); }), maxDay = Math.max(1, ...Object.values(timeline)), any = last90.some(d => timeline[d]);
  const dayAt = (e: React.PointerEvent<HTMLElement> | React.MouseEvent<HTMLElement>) => { const b = e.currentTarget.getBoundingClientRect(); return last90[Math.max(0, Math.min(89, Math.floor(90 * (e.clientX - b.left) / b.width)))]; };
  const openDay = (d: string) => { const [y, mo, da] = d.split('-').map(Number), from = new Date(y, mo - 1, da); void search({ ...parsed, from, to: new Date(from.getTime() + 864e5 - 1) }); };
  const dayName = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' });
  const listed = chats.filter(c => !chatFilter || (c.display_name || '').includes(chatFilter) || c.phone.includes(norm(chatFilter)));
  const line = 'block w-full text-start px-4 py-3 transition-colors hover:bg-raise/60';

  return (
    <div dir="rtl">
      <div className={conv ? 'hidden md:block' : ''}><PageHeader title="أرشيف واتساب" subtitle={total ? `${total.toLocaleString('en-US')} رسالة محفوظة في ${count(chats.length, 'محادثة', 'محادثتين', 'محادثات')}.` : 'محادثاتك اللي يحفظها بوت الواتساب.'}
        actions={<button type="button" disabled={!chats.length} onClick={() => setDownload({})} className="btn"><ArrowDownTrayIcon />تنزيل الكل</button>} /></div>
      {download && <WaDownload target={download} onClose={() => setDownload(null)} />}
      {err && <p role="alert" className="note note-bad mb-4">{err}</p>}
      <section className={`card mb-4 ${conv ? 'hidden md:block' : ''}`} aria-label="البحث">
        <form className="flex gap-2" onSubmit={e => { e.preventDefault(); void search(); }}>
          <label className="relative flex-1 min-w-0"><MagnifyingGlassIcon className="absolute start-3 top-1/2 -translate-y-1/2 h-5 w-5 text-subtle pointer-events-none" aria-hidden="true" /><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="رقم أو كلمة أو وقت" aria-label="ابحث في الرسايل" className="w-full !ps-10 min-h-[2.75rem]" /></label>
          <button type="submit" disabled={busy || !q.trim()} className="btn-primary">{busy ? 'أبحث…' : 'بحث'}</button>
        </form>
        <div className="flex flex-wrap items-center gap-2 mt-3">
          {parsed.chips.length ? <><span className="text-xs text-subtle">فهمت:</span>{parsed.chips.map(c => <span key={c} className="chip chip-info">{c}</span>)}</> : <><span className="text-xs text-subtle">تقدر تكتب مثل:</span>{TRY.map(x => <button key={x} type="button" className="btn btn-sm" onClick={() => { setQ(x); void search(parseQuery(x)); }}>{x}</button>)}</>}
        </div>
        {any && <div className="mt-4">
          <p className="m-0 mb-1.5 text-xs text-subtle flex justify-between gap-3"><span>آخر 90 يوم{parsed.phone ? ` مع ${parsed.phone}` : ''}. اضغط على يوم عشان تشوف رسايله.</span><span aria-live="polite">{day && `${dayName(day)}: ${timeline[day] || 0}`}</span></p>
          <div className="flex gap-px sm:gap-[2px] h-12 items-end cursor-pointer" dir="ltr" role="img" aria-label="عدد الرسايل في كل يوم" onPointerMove={e => setDay(dayAt(e))} onPointerLeave={() => setDay('')} onClick={e => openDay(dayAt(e))}>
            {last90.map(d => { const v = timeline[d] || 0; return <span key={d} className={`flex-1 rounded-t-[2px] ${day === d ? 'bg-ink' : v ? 'bg-accent' : 'bg-line-strong'}`} style={{ height: v ? `${14 + 86 * v / maxDay}%` : '3px', opacity: v || day === d ? 1 : 0.6 }} />; })}
          </div>
        </div>}
      </section>

      <div className="grid md:grid-cols-[20rem_minmax(0,1fr)] gap-4">
        <section className={`card !p-0 overflow-hidden flex-col md:max-h-[72vh] ${conv ? 'hidden md:flex' : 'flex'}`} aria-label={results ? 'نتائج البحث' : 'المحادثات'}>
          {results ? <>
            <div className="flex items-center gap-2 px-4 py-2 border-b border-line"><h2 className="card-title flex-1">{!results.length ? 'ما لقيت شي' : found > results.length ? `أحدث ${results.length} من ${found.toLocaleString('en-US')} نتيجة` : results.length === 1 ? 'نتيجة وحدة' : count(results.length, 'نتيجة', 'نتيجتين', 'نتائج')}</h2><button type="button" className="btn-ghost btn-sm" onClick={() => setResults(null)}><XMarkIcon />المحادثات</button></div>
            <ul className="rows list-none m-0 p-0 overflow-auto">{results.map(r => (
              <li key={r.id}><button type="button" onClick={() => openChat(r.phone, r.sent_at, r.id)} className={line}>
                <span className="flex justify-between gap-3"><b className="text-sm truncate"><bdi>{r.name || r.phone}</bdi></b><span className="text-xs text-faint whitespace-nowrap">{short(r.sent_at)}</span></span>
                <span className="text-sm text-subtle line-clamp-2">{r.direction === 'out' && 'أنت: '}{r.msg_type === 'text' ? <bdi><Highlight text={r.body || ''} words={words} /></bdi> : kind(r.msg_type)}</span></button></li>))}</ul>
          </> : <>
            <div className="p-3 border-b border-line"><input type="search" value={chatFilter} onChange={e => setChatFilter(e.target.value)} placeholder="اسم أو رقم" aria-label="ابحث عن محادثة" className="w-full" /></div>
            <ul className="rows list-none m-0 p-0 overflow-auto">{listed.map(c => (
              <li key={c.phone}><button type="button" onClick={() => openChat(c.phone)} aria-current={conv?.contact?.phone === c.phone ? 'true' : undefined} className={`${line} ${conv?.contact?.phone === c.phone ? 'bg-accent/10' : ''}`}>
                <span className="flex justify-between gap-3"><b className="text-sm truncate"><bdi>{c.display_name || c.phone}</bdi></b><span className="text-xs text-faint tabular-nums">{c.count}</span></span>
                <span className="block text-sm text-subtle truncate"><bdi>{preview(c.lastBody)}</bdi></span></button></li>))}
              {!listed.length && <li className="px-4 py-4 text-sm text-subtle">{chats.length ? 'ما في محادثة بهذا الاسم.' : err ? 'ما وصلت المحادثات.' : 'ما في محادثات محفوظة بعد.'}</li>}</ul>
          </>}
        </section>
        <section className={`card !p-0 flex-col h-[calc(100dvh-9.5rem)] md:h-[72vh] ${conv ? 'flex' : 'hidden md:flex'}`} aria-label="المحادثة">
          {!conv ? <p className="m-auto text-sm text-subtle">اختر محادثة أو نتيجة بحث.</p> : <>
            <div className="flex items-center gap-2 px-3 sm:px-4 py-2.5 border-b border-line">
              <button type="button" className="btn-icon md:hidden -ms-1" aria-label="رجوع للمحادثات" onClick={() => setConv(null)}><ArrowRightIcon /></button>
              <div className="flex-1 min-w-0"><h2 className="card-title truncate"><bdi>{conv.contact.display_name || conv.contact.phone}</bdi></h2>{conv.contact.display_name && <p className="m-0 text-xs text-subtle"><bdi>{conv.contact.phone}</bdi></p>}</div>
              <button type="button" className="btn btn-sm" onClick={() => setDownload({ phone: conv.contact.phone, name: conv.contact.display_name || conv.contact.phone })}><ArrowDownTrayIcon />تنزيل</button>
            </div>
            <div ref={convRef} className="flex-1 overflow-auto flex flex-col px-3 sm:px-4 py-2">
              {conv.older && <button type="button" className="btn btn-sm mx-auto my-2 shrink-0" disabled={!!more} onClick={() => next('before')}>{more === 'before' ? 'أجيبها…' : 'رسايل أقدم'}</button>}
              {conv.messages.map((m: any, i: number) => <React.Fragment key={m.id}>
                {(!i || dayOf(conv.messages[i - 1].sent_at) !== dayOf(m.sent_at)) && <p className="mx-auto mt-3 mb-1 text-xs text-subtle">{dayLine(m.sent_at)}</p>}
                <Bubble m={m} words={words} who={conv.contact.display_name || conv.contact.phone} focus={m.id === focusId} /></React.Fragment>)}
              {conv.newer && <button type="button" className="btn btn-sm mx-auto my-2 shrink-0" disabled={!!more} onClick={() => next('after')}>{more === 'after' ? 'أجيبها…' : 'رسايل أحدث'}</button>}
            </div>
          </>}
        </section>
      </div>
    </div>
  );
};
export default WaArchivePage;
