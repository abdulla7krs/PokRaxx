import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import axios from 'axios';
import { ArrowPathIcon, ChevronLeftIcon, ChevronRightIcon, DocumentTextIcon, FolderIcon, MagnifyingGlassIcon, PlayIcon, PlusIcon, StopIcon } from '@heroicons/react/24/outline';
import { PM2Process, SystemMetricsData } from '../types/pm2';
import { L, RTL, size, duration, statusLabel } from '../L';
import SystemSection from './SystemSection';
import Hero, { useLook } from './Hero';
import { clock } from './Chart';

// @group MainDashboard : the first page, the same on every device. Says at once whether everything runs, then one card per program
// with its buttons under it: below each other on a phone, side by side on a laptop.
const MANY = 8;

// Only what has really crashed goes to the top. A program that is restarting or was stopped on purpose keeps its place,
// so nothing moves away under a finger.
const crashed = (p: PM2Process) => ['errored', 'waiting restart'].includes(p.pm2_env?.status);
const named = (list: PM2Process[]) => [...new Set(list.map(p => p.name))].join(RTL ? '، ' : ', ');
export const pageOf = (p: { name: string; pm_id: number; project?: string }) => (p.project ? `/projects/${p.project}` : `/process/${p.pm_id}`);

const PRESS = 'hover:bg-raise/70 active:bg-raise transition-colors';
const BUTTON = `flex items-center justify-center gap-2 min-h-[3rem] px-1 text-sm font-semibold text-ink ${PRESS}`;
const Next = RTL ? ChevronLeftIcon : ChevronRightIcon;
const Card: React.FC<{ p: PM2Process; copy?: string; onAction: (id: number, action: string) => void }> = ({ p, copy, onAction }) => {
  const { t } = useTranslation();
  const s = p.pm2_env?.status, on = s === 'online', bad = crashed(p), about = (what: string) => `${what} ${p.name}`;
  return (
    <li className={`bg-surface border rounded-lg overflow-hidden ${bad ? 'border-bad' : 'border-line'}`}>
      <Link to={pageOf(p)} className={`flex items-center gap-3 px-4 py-3.5 no-underline ${PRESS}`}>
        <span className={`dot !w-3 !h-3 ${on ? 'dot-ok' : bad ? 'dot-bad' : 'dot-warn'}`} />
        <span className="min-w-0 flex-1">
          <bdi className={`block truncate font-head text-base font-semibold leading-snug text-ink ${RTL ? 'text-right' : 'text-left'}`}>{p.name}</bdi>
          <span className={`block text-xs mt-0.5 ${bad ? 'text-bad' : on ? 'text-subtle' : 'text-warn'}`}>
            {copy && `${copy}، `}{on ? L('Running for {0}', duration((Date.now() - p.pm2_env.pm_uptime) / 1000)) : statusLabel(s)}
          </span>
        </span>
        {on && <span className="shrink-0 text-end">
          <span className="block fig text-sm leading-snug">{size(p.monit?.memory ?? 0, 0)}</span>
          <span className="block text-xs mt-0.5 text-subtle tabular-nums">{L('CPU')} <bdi>{p.monit?.cpu ?? 0}%</bdi></span>
        </span>}
        <Next className="h-4 w-4 shrink-0 text-faint" aria-hidden="true" />
      </Link>
      <div className={`grid border-t border-line ${on ? 'grid-cols-3' : 'grid-cols-2'}`}>
        {on ? <>
          <button type="button" className={BUTTON} aria-label={about(t('common.restart'))} onClick={() => onAction(p.pm_id, 'restart')}><ArrowPathIcon className="h-5 w-5 text-subtle" aria-hidden="true" />{t('common.restart')}</button>
          <button type="button" className={`${BUTTON} border-s border-line`} aria-label={about(t('common.stop'))} onClick={() => onAction(p.pm_id, 'stop')}><StopIcon className="h-5 w-5 text-subtle" aria-hidden="true" />{t('common.stop')}</button>
        </> : <button type="button" className={`${BUTTON} !text-ok`} aria-label={about(t('common.start'))} onClick={() => onAction(p.pm_id, 'start')}><PlayIcon className="h-5 w-5" aria-hidden="true" />{t('common.start')}</button>}
        <Link to={`/logs/${p.pm_id}`} className={`${BUTTON} border-s border-line no-underline`} aria-label={about(t('common.logs'))}><DocumentTextIcon className="h-5 w-5 text-subtle" aria-hidden="true" />{L('Log')}</Link>
      </div>
    </li>
  );
};

interface Props {
  processes: PM2Process[]; metrics: SystemMetricsData; onProcessAction: (id: number, action: string) => void;
  searchTerm: string; onSearchChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  away?: { name: string; why: string; busy: boolean; again: () => void; back: () => void }; // the line to that other server is gone
  connected?: boolean; // is what stands here still true?
  server?: string; // another server; nothing here means this one, whose battery, projects and own programs can be shown
}
const MainDashboard: React.FC<Props> = ({ processes, metrics, onProcessAction, searchTerm, onSearchChange, server, away, connected = true }) => {
  const showSystem = !server, { t } = useTranslation(), [idle, setIdle] = useState<string[]>([]);
  // folders with a project that no program runs from: they would be invisible otherwise
  useLook(async () => { const apps = (await axios.get('/api/projects', { timeout: 15000 })).data?.apps; if (Array.isArray(apps)) setIdle(apps.filter((a: any) => a.status === 'not-running').map((a: any) => a.name)); }, 60000, showSystem);
  const bad = processes.filter(crashed), stopped = processes.filter(p => p.pm2_env?.status === 'stopped'), mood = bad.length ? 'bad' : stopped.length ? 'warn' : 'ok';
  const title = !processes.length ? (searchTerm ? L('No program with that name') : t('processList.noProcessesTitle'))
    : bad.length ? L('Crashed: {0}', named(bad)) : stopped.length ? L('Stopped: {0}', named(stopped)) : L('All your programs are running');
  // several copies of one program have the same name: say which of them this is
  const copyOf = (p: PM2Process) => { const same = processes.filter(x => x.name === p.name); return same.length > 1 ? L('Copy {0} of {1}', same.indexOf(p) + 1, same.length) : undefined; };
  const n = processes.length, columns = n < 2 ? '' : n === 2 || n === 4 ? 'md:grid-cols-2' : 'md:grid-cols-2 xl:grid-cols-3'; // no card alone in the last row when it can be helped

  // a short hiccup is nothing to talk about; after eight seconds the page says that it is old, and how old
  const [cut, setCut] = useState(0), seen = useRef(Date.now());
  useEffect(() => { if (connected) { setCut(0); return () => { seen.current = Date.now(); }; } const t = setTimeout(() => setCut(seen.current), 8000); return () => clearTimeout(t); }, [connected]);
  if (away) return (
    <section className="rounded-xl px-4 sm:px-7 py-6 sm:py-7" style={{ background: 'rgb(var(--hero-bad))', color: 'rgb(var(--hero-bad-ink))' }}>
      <h1 className="text-[1.75rem] sm:text-[2.25rem] leading-[1.35] text-inherit m-0">{L('No line to {0}', away.name)}</h1>
      <p className="m-0 mt-1" style={{ color: 'rgb(var(--hero-bad-sub))' }}>{away.why}</p>
      <div className="flex flex-wrap gap-2 mt-5"><button type="button" className="btn-primary" disabled={away.busy} onClick={away.again}><ArrowPathIcon />{away.busy ? L('One moment…') : L('Connect again')}</button><button type="button" className="btn" onClick={away.back}>{L('Back to this server')}</button></div>
    </section>
  );
  return (
    <div className="space-y-5 sm:space-y-6">
      {cut ? <Hero mood="bad" title={L('No connection to the server')} metrics={metrics} server={server} cut={L('Trying again. What stands below is how it was at {0}.', clock(cut))} /> : <Hero mood={mood} title={title} metrics={metrics} server={server} />}

      <section aria-labelledby="programs" className={cut ? 'opacity-60' : ''}>
        <div className="flex items-center gap-3 mb-3">
          <h2 id="programs" className="text-lg m-0 flex-1">{L('Your programs')}</h2>
          {showSystem && <Link to="/upload-deploy" className="btn-primary"><PlusIcon aria-hidden="true" />{L('New project')}</Link>}
        </div>
        {(n > MANY || !!searchTerm) && <label className="relative block mb-3">
          <MagnifyingGlassIcon className="absolute start-3 top-1/2 -translate-y-1/2 h-5 w-5 text-subtle pointer-events-none" aria-hidden="true" />
          <input type="search" value={searchTerm} onChange={onSearchChange} placeholder={t('mainDashboard.searchPlaceholder')} aria-label={t('mainDashboard.searchPlaceholder')} className="w-full min-h-[2.75rem] !ps-10" />
        </label>}
        {n ? <ul className={`grid gap-3 sm:gap-4 ${columns} list-none p-0 m-0`}>{[...bad, ...processes.filter(p => !crashed(p))].map(p => <Card key={p.pm_id} p={p} copy={copyOf(p)} onAction={onProcessAction} />)}</ul>
          : !searchTerm && <p className="card m-0 text-muted">{t('processList.noProcessesDesc')}</p>}
        {showSystem && idle.length > 0 && !searchTerm && <div className="card mt-4 !p-0">
          <p className="m-0 px-4 pt-3 pb-1 text-xs text-subtle">{L('Projects that are on the server but do not run:')}</p>
          <ul className="rows list-none m-0 p-0">{idle.map(name => <li key={name}><Link to={`/projects/${name}`} className={`flex items-center gap-3 px-4 min-h-[3rem] no-underline text-ink ${PRESS}`}><FolderIcon className="h-5 w-5 text-subtle shrink-0" aria-hidden="true" /><bdi className={`flex-1 truncate ${RTL ? 'text-right' : 'text-left'}`}>{name}</bdi><Next className="h-4 w-4 text-faint" aria-hidden="true" /></Link></li>)}</ul>
        </div>}
      </section>

      {showSystem && <SystemSection />}
    </div>
  );
};
export default MainDashboard;
