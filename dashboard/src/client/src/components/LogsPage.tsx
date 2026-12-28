import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Link, useNavigate, useParams } from 'react-router-dom';
import PageHeader from './PageHeader';
import Tabs from './Tabs';
import LogView, { LogFiles } from './LogView';
import { useLook } from './Hero';
import { pageOf } from './MainDashboard';
import { PM2Process } from '../types/pm2';
import { localLogs, remoteLogs } from '../utils/logSources';
import { errOf } from './project/shared';

// @group LogsPage : pick a program, watch what it writes
const LAST = 'ez-last-log', dot = (s?: string) => (s === 'online' ? 'dot-ok' : s === 'errored' ? 'dot-bad' : 'dot-warn');
const LogsPage: React.FC<{ server?: string }> = ({ server: chosen }) => {
  const params = useParams<{ id?: string; serverId?: string; processId?: string }>(), navigate = useNavigate(), server = params.serverId || (chosen && chosen !== 'local' ? chosen : ''), id = params.processId ?? params.id;
  const [list, setList] = useState<(PM2Process & { project?: string })[] | null>(null), [err, setErr] = useState(''), to = (n: number) => (server ? `/logs/remote/${server}/${n}` : `/logs/${n}`);
  useEffect(() => { setList(null); }, [server]);
  useLook(async () => { try { setList((await axios.get(server ? `/api/remote/${server}/processes` : '/api/processes')).data); setErr(''); } catch (e) { setErr(errOf(e)); } }, 5000);
  const p = list?.find(x => String(x.pm_id) === id), log = useMemo(() => (p ? (server ? remoteLogs(server, p.pm_id, p.name) : localLogs(p.pm_id, p.name)) : null), [server, p?.pm_id, p?.name]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // nothing chosen, or its number changed since: what is broken first, then what was looked at last
    if (!list?.length || p) return; let last = ''; try { last = localStorage.getItem(LAST) || ''; } catch { /* no storage */ }
    navigate(to((list.find(x => x.pm2_env?.status === 'errored') ?? list.find(x => x.name === last) ?? list[0]).pm_id), { replace: true });
  }, [list, p]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (p) try { localStorage.setItem(LAST, p.name); } catch { /* no storage */ } }, [p?.name]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div dir="rtl">
      <PageHeader title="السجل المباشر" subtitle="وش يكتب البرنامج هذي اللحظة." actions={p && !server && <Link to={pageOf(p)} className="btn">صفحة {p.project ? 'المشروع' : 'البرنامج'}</Link>} />
      {err && <p role="alert" className="note note-bad mb-4">{err}</p>}
      {!!list?.length && <Tabs label="البرامج" value={p && String(p.pm_id)} items={list.map(x => ({ key: String(x.pm_id), to: to(x.pm_id), name: <><span className={`dot !w-2 !h-2 ${dot(x.pm2_env?.status)}`} /><bdi>{x.name}</bdi></> }))} />}
      {log && p ? <><LogView source={log} first={p.pm2_env?.status === 'errored' ? 'err' : 'out'} /><LogFiles source={log} /></> : !err && <p className="note">{list ? 'ما في برامج شغّالة.' : 'لحظة…'}</p>}
    </div>
  );
};
export default LogsPage;
