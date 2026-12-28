import React, { useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { BellIcon, BoltIcon } from '@heroicons/react/24/outline';
import PageHeader from './PageHeader';
import Tabs from './Tabs';
import Chart from './Chart';
import { useLook } from './Hero';
import { duration, size } from '../L';

// @group PhoneHealthPage : how the phone itself is doing. Every number is measured by the phone at the moment one looks at it
const num = (v: number | null | undefined, digits = 0) => (v == null ? '—' : v.toFixed(digits));
type Tone = 'ok' | 'warn' | 'bad' | '';
const BAR = { ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad', '': 'bg-accent' }, INK = { ok: 'text-ok', warn: 'text-warn', bad: 'text-bad', '': 'text-ink' };
const Meter: React.FC<{ part: number; tone?: Tone; label: string }> = ({ part, tone = '', label }) => (
  <div role="img" aria-label={label} className="h-2.5 rounded-full bg-raise overflow-hidden"><div className={`h-full rounded-full transition-[width] duration-700 ${BAR[tone]}`} style={{ width: `${Math.max(2, Math.min(100, part))}%` }} /></div>
);
const Fact: React.FC<{ name: string; tone?: Tone; children: React.ReactNode }> = ({ name, tone = '', children }) => (
  <div className="flex items-baseline justify-between gap-4 py-2.5"><dt className="text-sm text-subtle">{name}</dt><dd className={`m-0 fig text-sm text-end ${INK[tone]}`}>{children}</dd></div>
);
const above = (v: number | null | undefined, warn: number, bad: number): Tone => (v == null ? '' : v >= bad ? 'bad' : v >= warn ? 'warn' : '');
const HEALTH: Record<string, string> = { GOOD: 'ممتازة', OVERHEAT: 'حارّة', DEAD: 'منتهية', OVER_VOLTAGE: 'جهد زايد', UNSPECIFIED_FAILURE: 'فيها عطل', COLD: 'باردة', UNKNOWN: 'غير معروفة' };
type Line = { key: string; name: string; unit: string; of: (p: any) => number | null; digits?: number; min?: number; max?: number; warn?: number; crit?: number };

const PhoneHealthPage: React.FC = () => {
  const [day, setDay] = useState<any>(null), [now, setNow] = useState<any>(null), [err, setErr] = useState(''), [away, setAway] = useState(false), [pick, setPick] = useState('temp');
  useLook(async () => { try { setDay((await axios.get('/api/phone-health', { timeout: 20000 })).data); setErr(''); } catch (e: any) { setErr(e?.response?.data?.error || 'ما قدرت أجيب قراءات اليوم. أجرب مرة ثانية بعد دقيقة.'); } }, 60000);
  // the next question waits for the answer to the last one, so a slow line never piles them up
  useLook(async () => { try { setNow((await axios.get('/api/phone-health/live', { timeout: 8000 })).data.now); setAway(false); } catch (e) { setAway(true); throw e; } }, 2000);

  const n = now || day?.now, s = day?.settings;
  const head = <PageHeader title="صحة الجوال" subtitle="كل رقم مقاس من الجوال نفسه، ويتحدث كل ثانيتين وأنت فاتح الصفحة."
    actions={n && <span role="status" className={`chip ${away ? 'chip-bad' : 'chip-ok'}`}><span className={`dot !w-2 !h-2 ${away ? 'dot-bad' : 'dot-ok'}`} />{away ? 'توقفت القراءة' : 'آخر قراءة'} <bdi className="tabular-nums">{new Date(n.t).toLocaleTimeString('en-GB')}</bdi></span>} />;
  if (!n || !s) return <div dir="rtl">{head}{err ? <p className="note note-bad">{err}</p> : <p className="note">أقرأ الجوال…</p>}</div>;

  const off = n.plugged === 'UNPLUGGED' || n.charging === 'DISCHARGING', mem = 100 * (1 - n.memAvail / n.memTotal), used = n.disk ? 100 * (1 - n.disk.free / n.disk.total) : 0;
  const battery: Tone = n.battPct == null ? '' : off && n.battPct <= (s.lowBattery ?? 20) ? 'bad' : off ? 'warn' : 'ok';
  const power = n.battPct == null ? 'ما وصلت حالة الشحن' : n.charging === 'CHARGING' ? 'موصول ويشحن' : n.charging === 'FULL' ? 'موصول ومليانة' : off ? 'الشاحن مفصول' : 'موصول وما يشحن الحين';
  const lines: Line[] = [
    { key: 'temp', name: 'حرارة البطارية', unit: '°', digits: 1, of: p => p.battTemp, warn: s.warnTemp, crit: s.critTemp },
    { key: 'cpu', name: 'حرارة المعالج', unit: '°', of: p => p.cpuTemp, warn: s.cpuWarn },
    { key: 'pct', name: 'نسبة البطارية', unit: '%', of: p => p.battPct ?? null, min: 0, max: 100 },
    { key: 'mem', name: 'الرام', unit: '%', of: p => (p.memTotal ? 100 * (1 - p.memAvail / p.memTotal) : null), min: 0, max: 100, warn: s.memWarnPct },
    { key: 'volt', name: 'جهد البطارية', unit: ' V', digits: 2, of: p => (p.vbat ? p.vbat / 1000 : null) },
  ];
  const line = lines.find(l => l.key === pick) ?? lines[0], points = [...(day.history || []), ...(now ? [now] : [])].map((p: any) => ({ x: p.t, y: line.of(p) }));

  return (
    <div dir="rtl">
      {head}
      {err && <p className="note note-warn mb-4">{err}</p>}
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card" aria-labelledby="h-batt">
          <div className="flex items-center justify-between gap-3"><h2 id="h-batt" className="card-title">البطارية</h2><span className={`chip ${battery ? `chip-${battery}` : ''}`}>{n.charging === 'CHARGING' && <BoltIcon className="h-3.5 w-3.5" aria-hidden="true" />}{power}</span></div>
          <p className="m-0 mt-3 mb-2 fig text-3xl"><bdi>{n.battPct == null ? '—' : `${n.battPct}%`}</bdi></p>
          <Meter part={n.battPct ?? 0} tone={battery} label={`البطارية ${n.battPct ?? '—'}%`} />
          <dl className="rows m-0 mt-3">
            <Fact name="حرارتها" tone={above(n.battTemp, s.warnTemp, s.critTemp)}><bdi>{num(n.battTemp, 1)}°</bdi></Fact>
            <Fact name="جهدها" tone={n.vbat && n.vbat < s.lowVoltage ? 'warn' : ''}><bdi dir="ltr">{n.vbat ? `${(n.vbat / 1000).toFixed(2)} V` : '—'}</bdi></Fact>
            <Fact name="صحتها" tone={n.battHealth && !['GOOD', 'UNKNOWN'].includes(n.battHealth) ? 'warn' : ''}>{n.battHealth ? HEALTH[n.battHealth] ?? n.battHealth : '—'}{n.cycles != null && `، ${n.cycles} دورة شحن`}</Fact>
          </dl>
        </section>
        <section className="card" aria-labelledby="h-cpu">
          <h2 id="h-cpu" className="card-title">الرام والمعالج</h2>
          <p className="m-0 mt-3 mb-2 fig text-3xl"><bdi>{num(mem)}%</bdi> <span className="font-sans font-normal text-sm text-subtle">من الرام مستخدم</span></p>
          <Meter part={mem} tone={above(mem, 85, s.memWarnPct)} label={`الرام ${num(mem)}%`} />
          <dl className="rows m-0 mt-3">
            <Fact name="الفاضي من الرام">{size(n.memAvail)} من {size(n.memTotal, 0)}</Fact>
            <Fact name="حرارة المعالج" tone={above(n.cpuTemp, s.cpuWarn, s.cpuWarn + 15)}><bdi>{num(n.cpuTemp)}°</bdi></Fact>
            <Fact name="الأنوية">{n.cpus}</Fact>
          </dl>
        </section>
        <section className="card" aria-labelledby="h-disk">
          <h2 id="h-disk" className="card-title">التخزين</h2>
          <p className="m-0 mt-3 mb-2 fig text-3xl">{n.disk ? size(n.disk.free, 1) : '—'} <span className="font-sans font-normal text-sm text-subtle">فاضية</span></p>
          <Meter part={used} tone={above(used, 80, s.diskWarnPct)} label={`التخزين ${num(used)}%`} />
          <dl className="rows m-0 mt-3">
            <Fact name="المستخدم">{n.disk ? `${size(n.disk.total - n.disk.free, 0)} من ${size(n.disk.total, 0)}` : '—'}</Fact>
            <Fact name="السيرفر شغّال من">{duration(n.uptime)}</Fact>
          </dl>
        </section>
      </div>

      <section className="card mt-4" aria-labelledby="h-day">
        <h2 id="h-day" className="card-title">آخر 24 ساعة</h2>
        <Tabs label="وش يعرض الرسم" items={lines} value={line.key} onChange={setPick} />
        <Chart key={line.key} label={line.name} points={points} unit={line.unit} digits={line.digits} min={line.min} max={line.max} warn={line.warn} crit={line.crit} />
        {(line.warn != null || line.crit != null) && <p className="hint m-0 mt-2">ينبهك إذا وصلت {line.warn}{line.unit}{line.crit != null && `، ويعتبرها خطر من ${line.crit}${line.unit}`}.</p>}
      </section>

      <Link to="/monitoring?tab=limits" className="btn mt-4"><BellIcon aria-hidden="true" />حدود التنبيه</Link>
      {n.battPct == null && <p className="hint mt-3">نسبة البطارية وحالة الشحن تجي من تطبيق Termux:API وما وصلت الحين، فالتنبيه يعتمد على جهد البطارية.</p>}
    </div>
  );
};
export default PhoneHealthPage;
