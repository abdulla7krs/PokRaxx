import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { ArrowUturnLeftIcon } from '@heroicons/react/24/outline';
import { sure } from '../Ask';
import { LOCALE } from '../../L';
import { bytes, errOf, PAPI, Said, bad, good } from './shared';

// ---------- Versions ----------
const when = (at: string) => { const m = at.match(/^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})/); return m ? new Date(`${m[1]}T${m[2]}:${m[3]}:00Z`).toLocaleString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }) : at; };
const Versions: React.FC<{ name: string; reload: () => void }> = ({ name, reload }) => {
  const [v, setV] = useState<any[] | null>(null), [msg, setMsg] = useState<Said | null>(null), [busy, setBusy] = useState('');
  const load = useCallback(() => axios.get(`${PAPI}/${name}/versions`).then(r => setV(r.data.versions)).catch(e => setMsg(bad(errOf(e)))), [name]);
  useEffect(() => { void load(); }, [load]);
  const restore = async (x: any) => {
    if (!(await sure({ title: 'ترجع لهذي النسخة؟', text: `${when(x.at)}. ${x.at.includes('failed') ? 'هذي النسخة طاحت لما جرّبها السيرفر، فغالباً بتطيح مرة ثانية. ' : ''}النسخة اللي تشتغل الحين تنحفظ، وتقدر ترجع لها.`, yes: 'ارجع لها', danger: x.at.includes('failed') }))) return;
    setBusy(x.id); setMsg(null); try { await axios.post(`${PAPI}/${name}/versions/${encodeURIComponent(x.id)}/restore`); setMsg(good('رجعت النسخة وتشتغل الحين.')); await load(); reload(); } catch (e) { setMsg(bad(errOf(e))); } finally { setBusy(''); }
  };
  return (
    <section className="card" aria-labelledby="h-ver">
      <h2 id="h-ver" className="card-title">النسخ السابقة</h2>
      <p className="hint m-0 mt-1 mb-2">كل مرة ترفع نسخة جديدة تنحفظ اللي قبلها هنا، آخر 3. وإذا طاحت الجديدة في أول دقيقة ترجع القديمة لحالها.</p>
      {msg && <p role="status" className={`note note-${msg.tone}`}>{msg.text}</p>}
      {v === null ? <p className="m-0 text-sm text-subtle">أجيب النسخ…</p> : !v.length ? <p className="m-0 text-sm text-subtle">ما في نسخ سابقة بعد.</p> : <ul className="rows list-none m-0 p-0">{v.map(x => (
        <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
          <div className="flex-1 min-w-[12rem]"><p className="m-0 text-sm font-medium">{when(x.at)}</p><p className="m-0 text-xs text-subtle">{[x.size != null && bytes(x.size), x.at.includes('failed') ? 'ما ضبطت وقتها' : /before-restore|rolledback/.test(x.at) && 'انحفظت قبل ما ترجع لنسخة ثانية'].filter(Boolean).join('، ')}</p></div>
          <button type="button" className="btn" disabled={!!busy} onClick={() => restore(x)}><ArrowUturnLeftIcon />{busy === x.id ? 'أرجّعها…' : 'ارجع لها'}</button>
        </li>))}</ul>}
    </section>
  );
};
export default Versions;
