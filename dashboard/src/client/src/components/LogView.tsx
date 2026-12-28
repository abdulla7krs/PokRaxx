import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { ArrowDownIcon, ArrowDownTrayIcon, ChevronDownIcon, ClipboardDocumentIcon, MagnifyingGlassIcon, PauseIcon, PlayIcon, SparklesIcon, TrashIcon } from '@heroicons/react/24/outline';
import { ask, sure } from './Ask';
import { useLogAnalysis } from './LogAnalysisContext';
import { Kind, LogSource, OldFile } from '../utils/logSources';
import { stripAnsi } from '../utils/ansi';
import { LOCALE, size } from '../L';
import { errOf } from './project/shared';

// @group LogView : what a program writes, as it writes it. Whoever scrolls up to read is left alone; new lines are counted and wait below.
const KEEP = 400000, SHOW = 2000; // so many characters are kept, so many lines are drawn
const tone = (s: string, kind: Kind) => (kind === 'err' || /\b(error|exception|fatal|unhandled|failed)\b/i.test(s) ? 'text-[#ffb3a7]' : /\bwarn(ing)?\b/i.test(s) ? 'text-[#f5c26b]' : '');
const Line = React.memo<{ text: string; kind: Kind; find: string }>(({ text, kind, find }) => {
  if (!find) return <div className={tone(text, kind)}>{text || '\u00a0'}</div>;
  const parts = text.split(new RegExp(`(${find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'));
  return <div className={tone(text, kind)}>{parts.map((x, i) => (i % 2 ? <mark key={i} className="bg-[#f5c26b] text-black rounded-sm px-px">{x}</mark> : x))}</div>;
});
export const copy = async (text: string): Promise<boolean> => { try { await navigator.clipboard.writeText(text); return true; } catch { await ask({ title: 'انسخ النص', value: text, ltr: true, yes: 'تمام' }); return false; } };

// is there an AI tool on this server that could read a log? Asked once; without one there is no button for it
let analyst: Promise<boolean> | null = null;
const useAnalyst = () => { const [on, setOn] = useState(false); useEffect(() => { analyst ??= axios.get('/api/log-analysis/providers').then(r => (r.data?.providers || []).some((p: any) => p.available)).catch(() => false); let here = true; void analyst.then(v => here && setOn(v)); return () => { here = false; }; }, []); return on; };
const Analyse: React.FC<{ source: LogSource }> = ({ source }) => { const { openAnalysis } = useLogAnalysis(), on = useAnalyst(); return on && source.target ? <button type="button" className="btn btn-sm" onClick={() => openAnalysis({ ...source.target!, processName: source.name })}><SparklesIcon />اسأل الذكاء الاصطناعي</button> : null; };

const LogView: React.FC<{ source: LogSource; first?: Kind; guest?: boolean; height?: string }> = ({ source, first = 'out', guest, height = 'h-[62vh]' }) => {
  const [kind, setKind] = useState<Kind>(first), [text, setText] = useState<string | null>(null), [live, setLive] = useState(true), [find, setFind] = useState(''), [err, setErr] = useState(''), [said, setSaid] = useState(''), [behind, setBehind] = useState(false);
  const box = useRef<HTMLDivElement>(null), at = useRef<number | undefined>(undefined), follow = useRef(true), round = useRef(0), now = useRef(source); now.current = source;
  const start = useCallback(() => { at.current = undefined; round.current++; }, []);
  const look = useCallback(async () => {
    const mine = round.current;
    try {
      const r = await now.current.tail(kind, at.current); if (mine !== round.current) return; at.current = r.to; setErr('');
      setText(t => { if (r.fresh) return r.text; if (!r.text) return t; let next = (t ?? '') + r.text; if (next.length > KEEP) { next = next.slice(-KEEP); next = next.slice(next.indexOf('\n') + 1); } return next; });
    } catch (e) { if (mine === round.current) setErr(errOf(e)); }
  }, [kind]);
  useEffect(() => { start(); setText(null); setBehind(false); follow.current = true; }, [source.key, kind, start]);
  useEffect(() => { // asks again as soon as the last answer is in, but only while somebody looks
    let off = false, timer: any; const go = async () => { clearTimeout(timer); if (!document.hidden) await look(); if (!off && live) timer = setTimeout(go, now.current.every); }, back = () => { if (!document.hidden && live) void go(); };
    void go(); document.addEventListener('visibilitychange', back); return () => { off = true; clearTimeout(timer); document.removeEventListener('visibilitychange', back); };
  }, [look, live, source.key]);
  const lines = useMemo(() => { const all = (text ?? '').replace(/\n$/, '').split('\n'), hit = find ? all.filter(l => l.toLowerCase().includes(find.toLowerCase())) : all; return { from: Math.max(0, hit.length - SHOW), list: text ? hit.slice(-SHOW) : [] }; }, [text, find]);
  useEffect(() => { const b = box.current; if (!b) return; if (follow.current) b.scrollTop = b.scrollHeight; else setBehind(true); }, [lines]);
  const down = () => { follow.current = true; setBehind(false); if (box.current) box.current.scrollTop = box.current.scrollHeight; };
  const run = async (f: () => Promise<unknown>, done = '') => { setSaid(''); try { await f(); setSaid(done); } catch (e) { setErr(errOf(e)); } };
  const clear = async () => { if (await sure({ title: `تمسح سجل ${source.name}؟`, text: 'ينمسح اللي انكتب لين الحين، ويكمل يكتب من جديد.', yes: 'امسح', danger: true })) await run(async () => { await source.clear!(); start(); setText(''); await look(); }); };
  return (
    <section className="card" aria-label={`سجل ${source.name}`} dir="rtl">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="flex gap-1.5" role="group" aria-label="أي سجل">{([['out', 'اللي يكتبه'], ['err', 'الأخطاء']] as const).map(([k, t]) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={`btn btn-sm ${kind === k ? '!bg-accent/15 !border-accent/60 !text-accent' : ''}`}>{t}</button>)}</div>
        <label className="relative flex-1 min-w-[10rem]"><MagnifyingGlassIcon className="absolute start-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-subtle pointer-events-none" aria-hidden="true" /><input type="search" placeholder="ابحث في السجل" aria-label="ابحث في السجل" value={find} onChange={e => setFind(e.target.value)} className="w-full !ps-8" /></label>
        <button type="button" className="btn btn-sm" onClick={() => setLive(!live)}>{live ? <><PauseIcon />توقيف</> : <><PlayIcon />مباشر</>}</button>
        <button type="button" className="btn btn-sm" disabled={!lines.list.length} onClick={async () => { if (await copy(lines.list.join('\n'))) setSaid('انتسخ السجل.'); }}><ClipboardDocumentIcon />نسخ</button>
        {source.download && <button type="button" className="btn btn-sm" onClick={() => run(() => source.download!(kind))}><ArrowDownTrayIcon />تنزيل</button>}
        {source.clear && <button type="button" className="btn btn-sm" onClick={clear}><TrashIcon />مسح</button>}
        {!guest && <Analyse source={source} />}
      </div>
      {err && <p role="alert" className="note note-bad m-0 mb-3">{err}</p>}
      <div className="relative">
        <div ref={box} tabIndex={0} onScroll={e => { const b = e.currentTarget; follow.current = b.scrollHeight - b.scrollTop - b.clientHeight < 40; if (follow.current) setBehind(false); }} className={`term ${height}`}>
          {text === null ? '…' : lines.list.length ? lines.list.map((l, i) => <Line key={lines.from + i} text={l} kind={kind} find={find} />) : <span className="font-sans" dir="rtl">{find ? 'ما في سطر فيه هذي الكلمة.' : kind === 'err' ? 'ما في أخطاء مكتوبة.' : 'ما كتب شي للحين.'}</span>}
        </div>
        {behind && <button type="button" className="btn btn-sm absolute bottom-3 left-1/2 -translate-x-1/2 !bg-surface shadow-lg" onClick={down}><ArrowDownIcon />سطور جديدة</button>}
      </div>
      <p className="hint m-0 mt-2 flex items-center gap-2" role="status">{said || (live ? <><span className="dot dot-ok !w-2 !h-2 animate-pulse" />مباشر، كل سطر جديد يظهر لحاله.</> : 'التحديث موقّف.')}{lines.from > 0 && ` يظهر آخر ${SHOW} سطر.`}</p>
    </section>
  );
};

// ---------- the files that were put aside ----------
export const LogFiles: React.FC<{ source: LogSource }> = ({ source }) => {
  const [list, setList] = useState<OldFile[] | null>(null), [open, setOpen] = useState(''), [body, setBody] = useState<{ text: string; shown: number; total: number } | null>(null), [err, setErr] = useState(''), now = useRef(source); now.current = source;
  useEffect(() => { let here = true; setList(null); setOpen(''); now.current.files?.list().then(l => here && setList(l.filter(f => !f.current))).catch(e => here && setErr(errOf(e))); return () => { here = false; }; }, [source.key]);
  const show = async (f: OldFile) => { if (open === f.name) { setOpen(''); return; } setOpen(f.name); setBody(null); setErr(''); try { setBody(await source.files!.read(f)); } catch (e) { setErr(errOf(e)); } };
  if (!source.files || (list && !list.length && !err)) return null;
  return (
    <section className="card mt-4" aria-labelledby="h-old" dir="rtl">
      <h2 id="h-old" className="card-title">سجلات أقدم</h2>
      {err && <p role="alert" className="note note-bad m-0 mt-2">{err}</p>}
      {!list ? !err && <p className="hint m-0 mt-1">أبحث عنها…</p> : <ul className="rows list-none m-0 mt-1 p-0">{list.map(f => (
        <li key={f.name}>
          <div className="flex items-center gap-2">
            <button type="button" className="keep flex flex-1 items-center gap-3 py-3 text-start text-sm min-w-0" aria-expanded={open === f.name} onClick={() => show(f)}><ChevronDownIcon className={`h-4 w-4 text-subtle transition-transform ${open === f.name ? 'rotate-180' : ''}`} aria-hidden="true" />
              <span className="flex-1 min-w-0"><span className="block font-medium">{new Date(f.modified).toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' })}</span><span className={`block text-xs ${f.type === 'err' ? 'text-bad' : 'text-subtle'}`}>{f.type === 'err' ? 'أخطاء' : 'اللي كتبه'}، {size(f.size)}</span></span></button>
            <button type="button" className="btn-icon" aria-label={`تنزيل ${f.name}`} title="تنزيل" onClick={() => source.files!.save(f).catch(e => setErr(errOf(e)))}><ArrowDownTrayIcon /></button>
          </div>
          {open === f.name && <div className="pb-3">{body ? <><div className="term max-h-[50vh]">{stripAnsi(body.text) || 'الملف فاضي.'}</div>{body.shown < body.total && <p className="hint m-0 mt-1.5">آخر {body.shown.toLocaleString('en-US')} سطر من {body.total.toLocaleString('en-US')}. نزّله عشان تشوفه كامل.</p>}</> : !err && <p className="hint m-0">أفتحه…</p>}</div>}
        </li>))}</ul>}
    </section>
  );
};
export default LogView;
