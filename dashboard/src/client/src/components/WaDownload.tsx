import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { ArrowDownTrayIcon } from '@heroicons/react/24/outline';
import Sheet from './Sheet';

// @group WaDownload : download one saved WhatsApp chat as a page, or all of them as a zip
export interface DownloadTarget { phone?: string; name?: string }
type Period = 'all' | '7' | '30' | 'dates';
const PERIODS: [Period, string][] = [['all', 'كل الوقت'], ['7', 'آخر 7 أيام'], ['30', 'آخر 30 يوم'], ['dates', 'تاريخ معيّن']];
const num = (n: number) => n.toLocaleString('en-US');
export const mega = (b: number) => (b < 1048576 ? `${num(Math.max(1, Math.round(b / 1024)))} كيلو` : `${(b / 1048576).toFixed(1)} ميجا`);
// "3 رسايل" but "764 رسالة"
export const counted = (n: number, many: string, one: string) => `${num(n)} ${n >= 3 && n <= 10 ? many : one}`;
// a plain date means that whole day where the person is
export function periodQuery(p: Period, from: string, to: string, now = new Date()): Record<string, string> {
  if (p === '7' || p === '30') return { from: new Date(now.getTime() - +p * 864e5).toISOString() };
  if (p !== 'dates') return {};
  const [a, b] = from && to && from > to ? [to, from] : [from, to];
  return { ...(a ? { from: new Date(`${a}T00:00:00`).toISOString() } : {}), ...(b ? { to: new Date(`${b}T23:59:59.999`).toISOString() } : {}) };
}
export const nameFromHeader = (h: string | undefined, fallback: string) => { const m = /filename\*=UTF-8''([^;]+)/.exec(h || ''); try { return m ? decodeURIComponent(m[1]) : fallback; } catch { return fallback; } };
export function saveBlob(data: Blob, name: string) {
  const u = URL.createObjectURL(data), a = document.createElement('a');
  a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60e3); // some phones read the file a moment later
}

const WaDownload: React.FC<{ target: DownloadTarget; onClose: () => void }> = ({ target, onClose }) => {
  const [period, setPeriod] = useState<Period>('all');
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const [voice, setVoice] = useState(true);
  const [info, setInfo] = useState<{ messages: number; voice: number; withoutFile: number; bytes: number } | null>(null);
  const [got, setGot] = useState<number | null>(null); // bytes so far; null = not downloading
  const [done, setDone] = useState(''); const [err, setErr] = useState('');
  const stop = useRef<AbortController | null>(null);
  const query = new URLSearchParams({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone, voice: voice ? '1' : '0', ...(target.phone ? { phone: target.phone } : {}), ...periodQuery(period, from, to) }).toString();
  const infoKey = `${target.phone}|${period}|${from}|${to}|${voice}`;

  useEffect(() => {
    let live = true; setInfo(null); setErr(''); setDone('');
    const t = setTimeout(() => axios.get(`/api/wa-archive/export/info?${query}`).then(r => live && setInfo(r.data)).catch(e => live && setErr(e?.response?.data?.error || 'ما قدرت أوصل لقاعدة البيانات')), 250);
    return () => { live = false; clearTimeout(t); };
    // the query holds "now" for the last-7-days choice, so the choices themselves decide when to ask again
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [infoKey]);
  const close = () => { stop.current?.abort(); onClose(); };
  useEffect(() => () => stop.current?.abort(), []);

  const start = async () => {
    const c = new AbortController(); stop.current = c; setGot(0); setErr(''); setDone('');
    try {
      const r = await axios.get(`/api/wa-archive/export?${query}`, { responseType: 'blob', signal: c.signal, onDownloadProgress: e => setGot(e.loaded) });
      const name = nameFromHeader(r.headers['content-disposition'], target.phone ? 'whatsapp.html' : 'whatsapp.zip');
      saveBlob(r.data, name); setDone(name);
    } catch (e: any) {
      if (!c.signal.aborted) { let m = ''; try { m = JSON.parse(await e.response.data.text()).error; } catch { /* no answer to read */ } setErr(m || 'ما كمل التنزيل. جرّب مرة ثانية.'); }
    }
    stop.current = null; setGot(null);
  };
  const busy = got !== null, empty = info?.messages === 0;
  const pick = (on: boolean) => `btn btn-sm ${on ? '!bg-accent/15 !border-accent/60 !text-accent' : ''}`;
  return (
    <Sheet label="تنزيل من أرشيف واتساب" title={target.phone ? <>تنزيل محادثة <bdi>{target.name || target.phone}</bdi></> : 'تنزيل كل المحادثات'} busy={busy} onClose={close}>
        <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label="أي وقت">{PERIODS.map(([k, l]) => <button key={k} type="button" disabled={busy} aria-pressed={period === k} className={pick(period === k)} onClick={() => setPeriod(k)}>{l}</button>)}</div>
        {period === 'dates' && <div className="grid grid-cols-2 gap-3 mb-4">
          <label className="block"><span className="label">من</span><input type="date" disabled={busy} value={from} onChange={e => setFrom(e.target.value)} className="w-full" /></label>
          <label className="block"><span className="label">إلى</span><input type="date" disabled={busy} value={to} onChange={e => setTo(e.target.value)} className="w-full" /></label>
        </div>}
        <label className="flex items-center gap-2.5 text-sm mb-4"><input type="checkbox" disabled={busy} checked={voice} onChange={e => setVoice(e.target.checked)} />نزّل الصوتيات معها</label>
        <div className="note mb-3" aria-live="polite">
          {info ? (empty ? 'ما فيه رسايل في هالفترة.' : <span className="text-ink font-semibold">{counted(info.messages, 'رسايل', 'رسالة')}، {counted(info.voice, 'صوتيات', 'صوتية')}، تقريباً {mega(info.bytes)}</span>) : err ? '—' : 'أحسب الحجم…'}
          {!!info?.withoutFile && <div className="text-xs mt-1">الصور والفيديوهات والملفات ({num(info.withoutFile)}) ما يحفظها البوت، فيظهر مكانها نوعها بس.</div>}
        </div>
        <p className="hint m-0 mb-4">{target.phone ? 'ينزل ملف واحد تفتحه في أي جهاز حتى بدون نت، والصوتيات تشتغل داخله.' : 'ينزل ملف مضغوط فيه ملف لكل محادثة، ومعاه نسخة احتياطية من البيانات.'}</p>
        {err && <p role="alert" className="note note-bad mb-3">{err}</p>}
        {done && <p role="status" className="note note-ok mb-3 break-words">نزل الملف: {/^(.*?)([\d.-]*\.\w+)$/.exec(done)?.slice(1).map((x, i) => <bdi key={i} dir={i ? 'ltr' : undefined} className="whitespace-pre-wrap">{x}</bdi>) ?? <bdi>{done}</bdi>}</p>}
        {busy ? <div className="flex items-center gap-3">
          <span className="flex-1 text-sm" role="status">{got ? `ينزّل… وصل ${mega(got)}` : 'أجهّز الملف…'}</span>
          <button type="button" className="btn" onClick={() => stop.current?.abort()}>إلغاء</button>
        </div> : <button type="button" disabled={!info || empty} onClick={start} className="btn-primary w-full"><ArrowDownTrayIcon />{done ? 'نزّل مرة ثانية' : 'نزّل'}</button>}
    </Sheet>
  );
};
export default WaDownload;
