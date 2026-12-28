import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowPathIcon, ChartBarIcon, DocumentTextIcon, PlayIcon, Squares2X2Icon, StopIcon, TrashIcon } from '@heroicons/react/24/outline';
import PageHeader from './PageHeader';
import Tabs from './Tabs';
import LogView, { LogFiles } from './LogView';
import Usage, { RangePick, useRange } from './Usage';
import { PM2Process } from '../types/pm2';
import { localLogs, remoteLogs } from '../utils/logSources';
import { duration, modeLabel, size, times } from '../L';
import { errOf, STATE } from './project/shared';

// @group ProcessDetailPage : one program that is not a project of this phone: started from somewhere else, or running on another server
const TABS = [['look', 'نظرة عامة', Squares2X2Icon], ['logs', 'السجل', DocumentTextIcon], ['use', 'القياسات', ChartBarIcon]] as const;
interface Props { onAction: (id: number, action: string) => void | Promise<void>; connectionId?: string }

const ProcessDetailPage: React.FC<Props> = ({ onAction, connectionId }) => {
  const id = Number(useParams<{ id: string }>().id), navigate = useNavigate(), [q, setQ] = useSearchParams(), tab = TABS.find(t => t[0] === q.get('tab'))?.[0] ?? 'look';
  const [p, setP] = useState<(PM2Process & { project?: string }) | null>(null), [err, setErr] = useState(''), { range, pick, onShort } = useRange(), seen = useRef(false);
  const load = useCallback(async () => {
    try {
      const hit = (await axios.get(connectionId ? `/api/remote/${connectionId}/processes/${id}` : `/api/process/${id}`)).data;
      if (hit) { seen.current = true; setP(hit); setErr(''); } else if (seen.current) navigate('/'); else setErr('هذا البرنامج مو موجود. يمكن انحذف أو تغيّر رقمه.');
    } catch (e: any) { if (e?.response?.status === 404 && seen.current) navigate('/'); else setErr(errOf(e)); }
  }, [id, connectionId, navigate]);
  useEffect(() => { seen.current = false; setP(null); void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 3000); return () => clearInterval(t); }, [load]);
  const name = p?.name ?? '', logs = useMemo(() => (connectionId ? remoteLogs(connectionId, id, name) : localLogs(id, name)), [connectionId, id, name]);
  if (p?.project && !connectionId) return <Navigate to={`/projects/${p.project}`} replace />;
  const e: any = p?.pm2_env ?? {}, [word, tone] = STATE[e.status] ?? [e.status, ''], on = e.status === 'online', act = async (a: string) => { await onAction(id, a); await load(); };
  const facts: [string, React.ReactNode][] = p ? [['المعالج', on ? <bdi>{p.monit?.cpu ?? 0}%</bdi> : '—'], ['الرام', on ? size(p.monit?.memory ?? 0, 0) : '—'], ['شغّال من', on ? duration((Date.now() - e.pm_uptime) / 1000) : '—'], ['أعيد تشغيله', times(e.restart_time ?? 0)], ['النسخ', modeLabel(e.exec_mode)], ['رقم العملية', on ? p.pid : '—']] : [];
  const env = Object.entries(e.env ?? {}).filter(([, v]) => typeof v !== 'object');
  return (
    <div dir="rtl">
      <PageHeader back={{ to: '/', label: 'الرئيسية' }} title={<bdi>{name || 'برنامج'}</bdi>}
        subtitle={p && <span className="flex flex-wrap gap-2 mt-1"><span role="status" className={`chip ${tone ? `chip-${tone}` : ''}`}><span className={`dot !w-2 !h-2 ${tone ? `dot-${tone}` : ''}`} />{word}</span></span>}
        actions={p && <>{on ? <><button type="button" className="btn-primary" onClick={() => act('restart')}><ArrowPathIcon />إعادة تشغيل</button><button type="button" className="btn" onClick={() => act('stop')}><StopIcon />إيقاف</button></> : <button type="button" className="btn-primary" onClick={() => act('start')}><PlayIcon />تشغيل</button>}
          <button type="button" className="btn-icon hover:!text-bad" title="إزالة" aria-label={`إزالة ${name}`} onClick={() => act('delete')}><TrashIcon /></button></>} />
      {err && <p role="alert" className="note note-bad mb-4">{err}</p>}
      {p && <Tabs label="أقسام البرنامج" items={TABS.map(([key, name, icon]) => ({ key, name, icon }))} value={tab} onChange={k => setQ(k === 'look' ? {} : { tab: k }, { replace: true })} />}
      {!p ? !err && <p className="note">لحظة…</p> : tab === 'logs' ? <><LogView source={logs} /><LogFiles source={logs} /></>
        : tab === 'use' ? <section className="card"><div className="card-head"><h2 className="card-title flex-1">كم ياخذ</h2><RangePick value={range} onChange={pick} /></div><Usage of={connectionId ? { server: connectionId, name } : { name }} range={range} onShort={onShort} />{connectionId && <p className="hint m-0 mt-3">قياسات السيرفرات الثانية تنكتب كل نص دقيقة، بس وقت ما يكون متصل فيها.</p>}</section>
        : <>
          <dl className="grid grid-cols-2 lg:grid-cols-3 gap-px m-0 rounded-lg overflow-hidden border border-line bg-line">{facts.map(([k, v]) => <div key={k} className="bg-surface px-4 py-3"><dt className="text-xs text-subtle">{k}</dt><dd className="m-0 fig text-base leading-snug mt-0.5">{v}</dd></div>)}</dl>
          <section className="card mt-4"><h2 className="card-title mb-3">وين ملفاته</h2><div className="term">{[e.pm_exec_path, e.pm_cwd && `# ${e.pm_cwd}`].filter(Boolean).join('\n') || '—'}</div></section>
          {env.length > 0 && <details className="card mt-4"><summary className="cursor-pointer text-sm font-semibold">المتغيرات اللي يشتغل فيها ({env.length})</summary><p className="hint m-0 mt-2">القيم السرية ما تنعرض.</p><div className="term mt-2 max-h-80">{env.map(([k, v]) => `${k}=${v}`).join('\n')}</div></details>}
        </>}
    </div>
  );
};
export default ProcessDetailPage;
