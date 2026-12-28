import React, { useState } from 'react';
import axios from 'axios';
import { ChevronDownIcon } from '@heroicons/react/24/outline';
import { duration, size } from '../L';
import { useLook } from './Hero';

// @group SystemSection : the programs the server itself runs on. Only to look at: there is no button here on purpose.
interface Row { name: string; label: string; what: string; state: 'ok' | 'warn' | 'bad'; health: string; memory: number; upMs: number | null }
const TONE = { ok: 'text-ok', warn: 'text-warn', bad: 'text-bad' };

const SystemSection: React.FC = () => {
  const [rows, setRows] = useState<Row[] | null>(null); const [open, setOpen] = useState<boolean | null>(null);
  useLook(async () => { const r = await axios.get('/api/system'); if (Array.isArray(r.data?.programs)) setRows(r.data.programs); }, 15000);
  if (!rows?.length) return null;
  const wrong = rows.filter(r => r.state !== 'ok'), worst = wrong.some(r => r.state === 'bad') ? 'bad' : wrong.length ? 'warn' : 'ok', shown = open ?? wrong.length > 0; // opens by itself when something is wrong
  return (
    <section dir="rtl" aria-label="النظام" className="bg-surface border border-line rounded-lg">
      <button type="button" aria-expanded={shown} onClick={() => setOpen(!shown)} className="w-full flex items-center gap-3 px-4 min-h-[3.25rem] py-2 text-start">
        <span className={`dot dot-${worst}`} />
        <span className="flex-1 min-w-0 flex flex-wrap items-baseline gap-x-2"><b className="font-head text-sm">النظام</b><span className={`text-sm ${wrong.length ? TONE[worst] : 'text-subtle'}`}>{wrong.length ? wrong.map(r => `${r.label}: ${r.health}`).join('، ') : 'كله تمام'}</span></span>
        <span className="text-xs text-subtle">{shown ? 'إخفاء' : 'عرض'}</span><ChevronDownIcon className={`h-4 w-4 text-subtle transition-transform ${shown ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {shown && <div className="border-t border-line px-4 pt-3 pb-1">
        <p className="hint m-0 mb-1">البرامج اللي يشتغل عليها السيرفر نفسه. للعرض بس، وما تنوقف من هنا.</p>
        <ul className="grid md:grid-cols-2 md:gap-x-10 list-none m-0 p-0">
          {rows.map(r => <li key={r.name} className="flex items-start gap-3 py-3 border-t border-line first:border-0 md:[&:nth-child(2)]:border-0">
            <span className={`dot mt-1.5 dot-${r.state}`} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2"><span className="text-sm font-semibold">{r.label}</span><bdi className="text-xs text-faint break-all">{r.name}</bdi></div>
              <div className="text-xs text-subtle">{r.what}</div>
              <div className={`text-xs ${TONE[r.state]}`}>{r.health}</div>
            </div>
            <div className="text-xs text-subtle text-end shrink-0 tabular-nums">{r.memory > 0 && <div>{size(r.memory, 0)}</div>}{r.upMs != null && <div>{duration(r.upMs / 1000)}</div>}</div>
          </li>)}
        </ul>
      </div>}
    </section>
  );
};
export default SystemSection;
