import React, { useCallback, useContext, useEffect, useState } from 'react';
import axios from 'axios';
import { useParams, useSearchParams } from 'react-router-dom';
import { AdjustmentsHorizontalIcon, ArrowPathIcon, ClockIcon, CommandLineIcon, DocumentTextIcon, FolderIcon, KeyIcon, LockClosedIcon, PlayIcon, Squares2X2Icon, StopIcon } from '@heroicons/react/24/outline';
import PageHeader from './PageHeader';
import Tabs from './Tabs';
import { later } from '../utils/later';
import { sure } from './Ask';
import Overview from './project/Overview';
import Files from './project/Files';
import Env from './project/Env';
import Logs from './project/Logs';
import Versions from './project/Versions';
import ProjectSettings from './project/ProjectSettings';
import { CanCtx, errOf, IS_GUEST, PAPI, STATE } from './project/shared';

const ProjectTerminal = later<{ name: string }>(() => import('./ProjectTerminal'));

// @group ProjectDetailPage : one project = its own small control room (the guests' gate shows the same page with fewer rights)
type Can = (right: string) => boolean;
const TABS: { key: string; name: string; icon: React.ElementType; may: (c: Can) => boolean }[] = [
  { key: 'overview', name: 'نظرة عامة', icon: Squares2X2Icon, may: () => true },
  { key: 'logs', name: 'السجل', icon: DocumentTextIcon, may: c => c('logs') },
  { key: 'files', name: 'الملفات', icon: FolderIcon, may: c => c('files.read') },
  { key: 'env', name: 'المفاتيح', icon: KeyIcon, may: c => c('env.keys') || c('env.write') },
  { key: 'term', name: 'الطرفية', icon: CommandLineIcon, may: c => c('terminal') },
  { key: 'versions', name: 'النسخ', icon: ClockIcon, may: c => c('versions') },
  { key: 'settings', name: 'الإعدادات', icon: AdjustmentsHorizontalIcon, may: c => !IS_GUEST || c('command') || c('export') || c('deploy') || c('delete') },
];
const ProjectDetailPage: React.FC<{ guestName?: string }> = ({ guestName }) => {
  const can = useContext(CanCtx), params = useParams(), name = guestName || params.name || '', [q, setQ] = useSearchParams();
  const [info, setInfo] = useState<any>(null), [err, setErr] = useState(''), [busy, setBusy] = useState('');
  const load = useCallback(() => axios.get(`${PAPI}/${name}`).then(r => { setInfo(r.data); setErr(''); }).catch(e => setErr(errOf(e))), [name]);
  useEffect(() => { setInfo(null); void load(); const i = setInterval(() => { if (!document.hidden) void load(); }, 5000); return () => clearInterval(i); }, [load]);
  const tabs = TABS.filter(t => t.may(can)), tab = tabs.find(t => t.key === q.get('tab'))?.key ?? 'overview', open = (key: string) => setQ(key === 'overview' ? {} : { tab: key }, { replace: true });
  const act = async (action: 'start' | 'stop' | 'restart') => {
    if (action === 'stop' && !(await sure({ title: `توقف ${name}؟`, text: 'يبقى موقوف لين تشغّله أنت.', yes: 'أوقفه' }))) return;
    setBusy(action); setErr(''); try { await axios.post(`${PAPI}/${name}/action`, { action }); await load(); } catch (e) { setErr(errOf(e)); } finally { setBusy(''); }
  };
  const state = info?.process?.status || 'not-running', [word, tone] = STATE[state] || [state, ''], on = state === 'online';
  return (
    <div dir="rtl">
      <PageHeader back={IS_GUEST ? undefined : { to: '/', label: 'الرئيسية' }} title={<bdi>{name}</bdi>}
        subtitle={info && <span className="flex flex-wrap gap-2 mt-1"><span role="status" className={`chip ${tone ? `chip-${tone}` : ''}`}><span className={`dot !w-2 !h-2 ${tone ? `dot-${tone}` : ''}`} />{word}</span>{info.isolated && <span className="chip"><LockClosedIcon className="h-3.5 w-3.5" aria-hidden="true" />معزول</span>}</span>}
        actions={info && can('control') && <>
          {on ? <><button type="button" className="btn-primary" disabled={!!busy} onClick={() => act('restart')}><ArrowPathIcon className={busy === 'restart' ? 'animate-spin' : ''} />إعادة تشغيل</button><button type="button" className="btn" disabled={!!busy} onClick={() => act('stop')}><StopIcon />إيقاف</button></>
            : <button type="button" className="btn-primary" disabled={!!busy} onClick={() => act('start')}><PlayIcon />{busy ? 'يشتغل…' : 'تشغيل'}</button>}</>} />
      {err && <p role="alert" className="note note-bad mb-4">{err}</p>}
      {tabs.length > 1 && <Tabs label="أقسام المشروع" items={tabs} value={tab} onChange={open} />}
      {!info ? !err && <p className="note">أفتح المشروع…</p> : tab === 'files' ? <Files name={name} /> : tab === 'env' ? <Env name={name} /> : tab === 'logs' ? <Logs name={name} id={info.process?.pmId} /> : tab === 'term' ? <ProjectTerminal name={name} />
        : tab === 'versions' ? <Versions name={name} reload={load} /> : tab === 'settings' ? <ProjectSettings info={info} reload={load} /> : <Overview info={info} />}
    </div>
  );
};
export default ProjectDetailPage;
