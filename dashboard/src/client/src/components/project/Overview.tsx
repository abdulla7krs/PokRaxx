import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { ArrowDownTrayIcon, ArrowPathIcon } from '@heroicons/react/24/outline';
import { duration, times } from '../../L';
import Usage, { RangePick, useRange } from '../Usage';
import { bytes, CanCtx, errOf, IS_GUEST, memLimit, PAPI } from './shared';

// ---------- Libraries ----------
const Deps: React.FC<{ name: string }> = ({ name }) => {
  const can = useContext(CanCtx), api = `${PAPI}/${name}/deps`, box = useRef<HTMLDivElement>(null);
  const [d, setD] = useState<any>(null), [lines, setLines] = useState<string[]>([]), [st, setSt] = useState(''), [restart, setRestart] = useState(true), [err, setErr] = useState('');
  const load = useCallback(async () => {
    try {
      const r = (await axios.get(api)).data; setD(r); if (r.job) setSt(r.job.status);
      if (r.job?.status === 'failed') { const j = (await axios.get(`${api}/job?from=0`)).data; setLines(l => (l.length ? l : j.lines)); } // opened again later: why it failed is still there
    } catch (e) { setErr(errOf(e)); }
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (st !== 'running') return;
    let from = lines.length; const i = setInterval(async () => {
      try { const r = await axios.get(`${api}/job?from=${from}`); from = r.data.total; if (r.data.lines.length) setLines(l => [...l, ...r.data.lines]); if (r.data.status !== 'running') { setSt(r.data.status); void load(); } } catch { /* asks again */ }
    }, 1500);
    return () => clearInterval(i);
  }, [st]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { box.current?.scrollTo(0, box.current.scrollHeight); }, [lines]);
  const install = async () => { setLines([]); setErr(''); try { await axios.post(`${api}/install`, { restart }); setSt('running'); } catch (e) { setErr(errOf(e)); } };
  if (!d) return err ? <p className="note note-bad mt-4">{err}</p> : <div className="card mt-4 text-sm text-subtle">أفحص المكتبات…</div>;
  if (d.type !== 'node' && d.type !== 'python') return null;
  const fine = !d.missing.length, busy = st === 'running';
  return (
    <section className="card mt-4" aria-labelledby="h-deps">
      <div className="card-head">
        <h2 id="h-deps" className="card-title">المكتبات</h2>
        <span className={`chip ${!d.declared.length ? '' : fine ? 'chip-ok' : 'chip-bad'}`}>{!d.declared.length ? 'ما يحتاج مكتبات' : fine ? `كلها مثبتة (${d.installed.length})` : `ناقص ${d.missing.length} من ${d.declared.length}`}</span>
      </div>
      {!fine && <p className="path m-0 mb-3 !text-bad">{d.missing.join(', ')}</p>}
      <p className="hint m-0"><bdi dir="ltr">{d.type === 'node' ? `node ${d.tools?.node || '—'}, npm ${d.tools?.npm || '—'}` : d.tools?.python || 'python —'}</bdi>{d.type === 'node' && d.declared.length > 0 && (d.hasLock ? '، ويثبّت نفس النسخ المكتوبة في package-lock.json' : '، وما فيه package-lock.json فيثبّت أحدث نسخ مناسبة')}</p>
      {can('deps') && d.declared.length > 0 && <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-4">
        <button type="button" className={fine ? 'btn' : 'btn-primary'} disabled={busy} onClick={install}>{fine ? <ArrowPathIcon /> : <ArrowDownTrayIcon />}{busy ? 'يثبّت…' : fine ? 'تثبيت من جديد' : 'تثبيت المكتبات'}</button>
        <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={restart} onChange={e => setRestart(e.target.checked)} />يعيد التشغيل بعدها</label>
      </div>}
      {(lines.length > 0 || busy) && <div ref={box} className="term mt-3 max-h-64">{lines.join('\n') || '…'}</div>}
      {err && <p className="note note-bad m-0 mt-3">{err}</p>}
      {st === 'failed' && <p className="note note-bad m-0 mt-3">ما ضبط التثبيت. السبب في آخر السجل فوق.</p>}
      {st === 'done' && lines.length > 0 && <p className="note note-ok m-0 mt-3">تثبتت المكتبات.</p>}
    </section>
  );
};

const Overview: React.FC<{ info: any }> = ({ info }) => {
  const p = info.process, on = p?.status === 'online', { range, pick, onShort } = useRange(), change = useContext(CanCtx)('command');
  const facts: [string, React.ReactNode][] = [
    ['المعالج', on && p.cpu != null ? <bdi>{p.cpu}%</bdi> : '—'], ['الرام', on ? bytes(p.memory) : '—'], ['شغّال من', on ? duration(p.uptime / 1000) : '—'], ['أعيد تشغيله', p ? times(p.restarts ?? 0) : '—'],
    ['حجم المشروع', info.size == null ? 'أحسبه…' : bytes(info.size)], ['حد الرام', info.meta?.maxMemory ? memLimit(String(info.meta.maxMemory)) : p?.maxMemory ? bytes(p.maxMemory) : 'بدون حد'], ['نسخ سابقة محفوظة', info.backups.length], ['رقم العملية', on ? p.pid : '—'],
  ];
  return <>
    <dl className="grid grid-cols-2 lg:grid-cols-4 gap-px m-0 rounded-lg overflow-hidden border border-line bg-line">
      {facts.map(([k, v]) => <div key={k} className="bg-surface px-4 py-3"><dt className="text-xs text-subtle">{k}</dt><dd className="m-0 fig text-base leading-snug mt-0.5">{v}</dd></div>)}
    </dl>
    {p && <section className="card mt-4" aria-labelledby="h-use">
      <div className="card-head"><h2 id="h-use" className="card-title flex-1">كم ياخذ</h2><RangePick value={range} onChange={pick} /></div>
      <Usage of={{ url: `${PAPI}/${info.name}/metrics` }} range={range} onShort={onShort} />
    </section>}
    <Deps name={info.name} />
    <section className="card mt-4" aria-labelledby="h-cmd">
      <h2 id="h-cmd" className="card-title mb-3">أمر التشغيل</h2>
      {info.startCmd ? <><div className="term">$ {info.startCmd}</div><p className="hint m-0 mt-2">{info.isolated ? 'يشتغل داخل صندوقه المعزول.' : 'يشتغل بدون عزل، ويقدر يوصل لكل السيرفر.'}{change && ' تغيّره من تبويب الإعدادات.'}</p></> : <p className="m-0 text-sm text-muted">ما أعرف كيف يشتغل.{change && ' اكتب أمر التشغيل في تبويب الإعدادات.'}</p>}
      {!IS_GUEST && <p className="path m-0 mt-3">{info.dir}</p>}
    </section>
  </>;
};
export default Overview;
