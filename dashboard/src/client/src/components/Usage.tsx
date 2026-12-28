import React, { useState } from 'react';
import axios from 'axios';
import Chart, { Point } from './Chart';
import { useLook } from './Hero';

// @group Usage : processor and memory of one program over time, as the server measured it
export type Range = 'live' | 'day' | 'week';
export type Row = [t: number, cpu: number, memory: number, cpuMax: number];
export const RANGE_NAMES: [Range, string][] = [['live', 'آخر 10 دقائق'], ['day', 'آخر يوم'], ['week', 'آخر أسبوع']];
const EVERY: Record<Range, number> = { live: 3000, day: 60e3, week: 300e3 }, HOLE: Record<Range, number> = { live: 20e3, day: 13 * 60e3, week: 75 * 60e3 }, LONG: Record<Range, number> = { live: 600e3, day: 864e5, week: 7 * 864e5 };

// the last day, unless nothing has been collected yet: then what is measured right now, until somebody chooses
export const useRange = () => { const [r, set] = useState<{ at: Range; own: boolean }>({ at: 'day', own: false }); return { range: r.at, pick: (at: Range) => set({ at, own: true }), onShort: () => set(o => (o.own ? o : { at: 'live', own: false })) }; };

export const RangePick: React.FC<{ value: Range; onChange: (r: Range) => void }> = ({ value, onChange }) => (
  <div className="flex flex-wrap gap-1.5" role="group" aria-label="المدة">{RANGE_NAMES.map(([k, l]) => <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)} className={`btn btn-sm ${value === k ? '!bg-accent/15 !border-accent/60 !text-accent' : ''}`}>{l}</button>)}</div>
);
// a project (also for guests), a program of this phone, or one of another server
export type Of = { url: string } | { name: string } | { server: string; name: string };
const read = async (of: Of, range: Range): Promise<Row[]> => {
  if ('url' in of) return (await axios.get(`${of.url}?range=${range}`)).data.rows;
  if ('server' in of) { const to = Date.now(); return ((await axios.get(`/api/remote-metrics/${encodeURIComponent(of.server)}/${encodeURIComponent(of.name)}`, { params: { from: to - LONG[range], to } })).data.rows || []) as Row[]; }
  return (await axios.get('/api/metrics/history', { params: { range, name: of.name } })).data.programs[of.name] ?? [];
};
const Usage: React.FC<{ of: Of; range: Range; onShort?: () => void }> = ({ of, range, onShort }) => {
  const key = `${JSON.stringify(of)} ${range}`, [got, setGot] = useState<{ key: string; rows: Row[] } | null>(null);
  return <Look key={key} of={of} range={range} rows={got?.key === key ? got.rows : null} onRows={rows => { if (rows.length < 2 && range === 'day' && got?.key !== key) onShort?.(); setGot({ key, rows }); }} />;
};
const Look: React.FC<{ of: Of; range: Range; rows: Row[] | null; onRows: (r: Row[]) => void }> = ({ of, range, rows, onRows }) => {
  useLook(async () => { onRows(await read(of, range)); }, EVERY[range]);
  if (!rows) return <p className="hint m-0 py-4">أجيب القياسات…</p>;
  const empty = range === 'live' ? 'ما في قراءات الحين. إذا كان البرنامج شغّال، تجي كل 3 ثواني.' : 'ما في قياسات كفاية للحين. تتجمع مع الوقت والبرنامج شغّال.';
  if (rows.length < 2 || rows[rows.length - 1][0] <= rows[0][0]) return <p className="m-0 py-10 text-center text-sm text-subtle">{empty}</p>;
  const points = (i: 1 | 2, by = 1): Point[] => rows.map(r => ({ x: r[0], y: r[i] / by }));
  return <div className="grid lg:grid-cols-2 gap-x-8 gap-y-5 [&>*]:min-w-0">
    <Chart title="المعالج" label="المعالج" points={points(1)} unit="%" digits={1} min={0} height={180} gap={HOLE[range]} empty={empty} />
    <Chart title="الرام" label="الرام" points={points(2, 1048576)} unit=" ميجا" min={0} height={180} gap={HOLE[range]} empty={empty} />
  </div>;
};
export default Usage;
