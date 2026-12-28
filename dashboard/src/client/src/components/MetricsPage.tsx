import React, { useState } from 'react';
import axios from 'axios';
import { ChevronDownIcon } from '@heroicons/react/24/outline';
import PageHeader from './PageHeader';
import Usage, { RangePick, Row, useRange } from './Usage';
import { useLook } from './Hero';
import { PM2Process } from '../types/pm2';
import { size, statusLabel } from '../L';

// @group MetricsPage : who takes how much. The biggest first, each with its own line; press one to see its graphs.
const Spark: React.FC<{ rows?: Row[] }> = ({ rows }) => {
  if (!rows || rows.length < 3) return <span className="hidden sm:block w-28" />;
  const x0 = rows[0][0], x1 = rows[rows.length - 1][0], top = Math.max(...rows.map(r => r[2]), 1), d = rows.map((r, i) => `${i ? 'L' : 'M'}${(100 * (r[0] - x0) / ((x1 - x0) || 1)).toFixed(1)} ${(26 - 22 * r[2] / top).toFixed(1)}`).join('');
  return <svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true" className="hidden sm:block w-28 h-7 shrink-0" style={{ direction: 'ltr' }}><path d={d} fill="none" vectorEffect="non-scaling-stroke" strokeWidth={1.75} className="stroke-accent" /></svg>;
};
const MetricsPage: React.FC<{ serverId: string; processes: PM2Process[]; total?: number }> = ({ serverId, processes, total }) => {
  const local = serverId === 'local', { range, pick, onShort } = useRange(), [open, setOpen] = useState<string | null>(null), [all, setAll] = useState<Record<string, Row[]>>({});
  useLook(async () => { setAll((await axios.get(`/api/metrics/history?range=${range}`)).data.programs); }, range === 'live' ? 5000 : 60e3, local);
  const list = [...processes].sort((a, b) => (b.monit?.memory ?? 0) - (a.monit?.memory ?? 0)), most = Math.max(...list.map(p => p.monit?.memory ?? 0), 1), sum = list.reduce((s, p) => s + (p.monit?.memory ?? 0), 0), shown = open ?? list[0]?.name;
  return (
    <div dir="rtl">
      <PageHeader title="القياسات" subtitle={list.length ? <>برامجك كلها تاخذ {size(sum, 0)} من الرام{total ? <> من أصل {size(total, 0)}</> : ''} الحين.</> : 'كم ياخذ كل برنامج من المعالج والرام.'} actions={<RangePick value={range} onChange={pick} />} />
      {!list.length ? <p className="note">ما في برامج شغّالة.</p> : <ul className="card !py-1 rows list-none m-0">{list.map(p => { const on = p.pm2_env?.status === 'online', here = shown === p.name; return (
        <li key={p.pm_id}>
          <button type="button" className="keep w-full flex items-center gap-4 py-3.5 text-start" aria-expanded={here} onClick={() => setOpen(here ? '' : p.name)}>
            <span className={`dot ${on ? 'dot-ok' : p.pm2_env?.status === 'errored' ? 'dot-bad' : 'dot-warn'}`} />
            <span className="flex-1 min-w-0"><bdi className="block truncate font-semibold text-sm text-right">{p.name}</bdi>
              <span className="block h-1.5 mt-1.5 rounded-full bg-raise overflow-hidden max-w-md"><span className="block h-full rounded-full bg-accent" style={{ width: `${on ? Math.max(1.5, 100 * (p.monit?.memory ?? 0) / most) : 0}%` }} /></span></span>
            <Spark rows={all[p.name]} />
            <span className="text-end w-[5.5rem] shrink-0">{on ? <><span className="block fig text-sm">{size(p.monit?.memory ?? 0, 0)}</span><span className="block text-xs text-subtle">المعالج <bdi>{p.monit?.cpu ?? 0}%</bdi></span></> : <span className="text-xs text-warn">{statusLabel(p.pm2_env?.status)}</span>}</span>
            <ChevronDownIcon className={`h-4 w-4 text-subtle transition-transform ${here ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
          {here && <div className="pb-5 pt-1"><Usage of={local ? { name: p.name } : { server: serverId, name: p.name }} range={range} onShort={onShort} /></div>}
        </li>); })}</ul>}
      {!local && <p className="hint mt-3">قياسات السيرفرات الثانية تنكتب كل نص دقيقة، بس وقت ما يكون متصل فيها.</p>}
    </div>
  );
};
export default MetricsPage;
