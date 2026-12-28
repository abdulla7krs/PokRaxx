import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Bars3Icon, BellIcon, EllipsisHorizontalIcon, LockClosedIcon, MoonIcon, SunIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { DAILY as EVERY, isHere, NavItem, REST, TOOLS } from '../nav';
import { shown, useHave } from '../have';
import { useAlerts } from '../utils/useAlerts';
import { isFresh, SEEN_EVENT } from '../utils/seen';
import { L } from '../L';
import { edition, NAME } from '../brand';
import SidebarMenu from './SidebarMenu';
import Sheet from './Sheet';

// @group Shell : the frame around every page.
//  Laptop: the pages stand at the side. Phone: the four one needs most are at the bottom, under the thumb, everything else is behind «المزيد».
export interface ShellProps {
  children: React.ReactNode; connected: boolean; darkMode: boolean; onToggleDark: () => void; onLock?: () => void;
  search: React.ReactNode; servers?: React.ReactNode; server?: string; onServer?: (id: string) => void | Promise<void>; version?: string;
}
const COLLAPSED = 'ezpm2_sidebar_collapsed';
const IN_BAR = ['/', '/phone-health', '/monitoring', '/upload-deploy'];

// the side menu asks for the state of every program: on a phone, where nobody sees it, it is not there at all
const useWide = () => { const q = '(min-width: 640px)', [on, set] = useState(() => typeof window.matchMedia !== 'function' || window.matchMedia(q).matches); useEffect(() => { const m = window.matchMedia?.(q), f = () => set(!!m?.matches); m?.addEventListener?.('change', f); return () => m?.removeEventListener?.('change', f); }, []); return on; };
const Count: React.FC<{ n: number; className?: string }> = ({ n, className = '' }) => (n ? <span className={`absolute flex items-center justify-center rounded-full bg-bad text-page font-head font-bold leading-none ${className}`}>{n > 9 ? '9+' : n}</span> : null);

const Shell: React.FC<ShellProps> = ({ children, connected, darkMode, onToggleDark, onLock, search, servers, server, onServer, version }) => {
  const { pathname } = useLocation(), wrong = useAlerts().active.length, DAILY = EVERY.filter(shown(useHave()));
  const [small, setSmall] = useState(() => localStorage.getItem(COLLAPSED) === '1'), [more, setMore] = useState(false);
  const [, seen] = useState(0), fresh = !!version && isFresh(); // something changed in this version and was not looked at yet
  useEffect(() => { const f = () => seen(n => n + 1); window.addEventListener(SEEN_EVENT, f); return () => window.removeEventListener(SEEN_EVENT, f); }, []);
  const wide = useWide();
  const toggleSmall = () => setSmall(v => { localStorage.setItem(COLLAPSED, v ? '0' : '1'); return !v; });
  const bar = IN_BAR.map(p => DAILY.find(i => i.path === p) as NavItem), inBar = bar.some(i => isHere(i, pathname));
  const alertsLabel = wrong ? L('Alerts: {0} on now', wrong) : L('Alerts'), themeLabel = darkMode ? L('Light look') : L('Dark look');
  const ThemeIcon = darkMode ? SunIcon : MoonIcon;

  const group = (title: string, items: NavItem[]) => (
    <section className="px-4 pb-4">
      <h2 className="text-xs font-semibold text-subtle mb-2">{title}</h2>
      <div className="grid grid-cols-2 gap-2">
        {items.map(i => { const here = isHere(i, pathname); return (
          <Link key={i.path} to={i.path} onClick={() => setMore(false)} aria-current={here ? 'page' : undefined}
            className={`flex items-center gap-2.5 min-h-[3.25rem] px-3 rounded text-sm font-medium no-underline ${here ? 'bg-accent/15 text-accent' : 'bg-raise/60 text-ink active:bg-raise'}`}>
            <i.icon className={`h-5 w-5 shrink-0 ${here ? '' : 'text-subtle'}`} aria-hidden="true" /><span className="leading-snug flex-1">{i.label}</span>{fresh && i.path === '/whats-new' && <span className="chip chip-info">{L('New')}</span>}
          </Link>); })}
      </div>
    </section>
  );

  return (
    <div className="min-h-screen bg-page">
      <header className="ez-top fixed inset-x-0 top-0 z-50 h-[3.25rem] sm:h-14 flex items-center gap-1.5 sm:gap-2 ps-4 pe-2 sm:px-4 bg-side border-b border-line">
        <button type="button" onClick={toggleSmall} aria-expanded={!small} aria-label={small ? L('Widen the menu') : L('Narrow the menu')} className="btn-icon hidden sm:inline-flex -ms-1"><Bars3Icon /></button>
        <Link to="/" className="flex items-center gap-2.5 no-underline shrink-0">
          <img src={`${process.env.PUBLIC_URL}/logo192.svg`} alt="" className="h-7 w-7" />
          <bdi className={`font-head font-bold text-lg leading-none text-ink ${servers ? 'hidden sm:inline' : ''}`}>{NAME}</bdi>
        </Link>
        <span role="status" className={`chip ${connected ? 'chip-ok' : 'chip-bad'} ms-1`} title={connected ? L('The numbers on this page are live') : L('No connection to the server; trying again')}>
          <span className={`dot !w-2 !h-2 ${connected ? 'dot-ok' : 'dot-bad'}`} />{connected ? L('Live') : L('Cut off')}
        </span>
        <div className="flex-1" />
        {search}
        {servers}
        <Link to="/monitoring" aria-label={alertsLabel} title={alertsLabel} className="btn-icon relative hidden sm:inline-flex"><BellIcon /><Count n={wrong} className="top-0.5 end-0.5 h-4 min-w-[1rem] px-1 text-[0.625rem]" /></Link>
        <button type="button" onClick={onToggleDark} aria-label={themeLabel} title={themeLabel} className="btn-icon hidden sm:inline-flex"><ThemeIcon /></button>
        {onLock && <button type="button" onClick={onLock} aria-label={L('Lock')} title={L('Lock')} className="btn-icon"><LockClosedIcon /></button>}
      </header>

      <aside className={`hidden sm:block fixed start-0 top-14 bottom-0 z-40 bg-side border-e border-line overflow-y-auto overflow-x-hidden transition-[width] duration-200 ${small ? 'w-[4.25rem]' : 'w-60'}`}>
        {wide && <SidebarMenu collapsed={small} version={version} fresh={fresh} server={server} onServer={onServer} />}
      </aside>

      <main className={`min-w-0 min-h-screen pt-[3.25rem] sm:pt-14 ez-room transition-[margin] duration-200 ${small ? 'sm:ms-[4.25rem]' : 'sm:ms-60'}`}>{children}</main>

      <nav aria-label={L('Main pages')} className="ez-bottom sm:hidden fixed inset-x-0 bottom-0 z-50 grid grid-cols-5 bg-side border-t border-line">
        {bar.map(i => { const here = isHere(i, pathname); return (
          <Link key={i.path} to={i.path} aria-current={here ? 'page' : undefined} aria-label={i.path === '/monitoring' ? alertsLabel : undefined}
            className={`flex flex-col items-center justify-center gap-1 h-[3.75rem] no-underline text-xs font-medium ${here ? 'text-accent' : 'text-subtle'}`}>
            <span className="relative"><i.icon className="h-6 w-6" strokeWidth={here ? 2 : 1.5} aria-hidden="true" />{i.path === '/monitoring' && <Count n={wrong} className="-top-1.5 -end-2 h-[1.125rem] min-w-[1.125rem] px-1 text-[0.6875rem]" />}</span>
            <span className="leading-none">{i.short ?? i.label}</span>
          </Link>); })}
        <button type="button" onClick={() => setMore(true)} aria-haspopup="dialog" aria-expanded={more} className={`flex flex-col items-center justify-center gap-1 h-[3.75rem] text-xs font-medium ${!inBar ? 'text-accent' : 'text-subtle'}`}>
          <span className="relative"><EllipsisHorizontalIcon className="h-6 w-6" aria-hidden="true" />{fresh && <span className="absolute top-0 -end-1 h-2 w-2 rounded-full bg-accent" />}</span><span className="leading-none">{L('More')}</span>
        </button>
      </nav>

      {more && <Sheet bare label={L('More')} onClose={() => setMore(false)}>
        <div className="flex items-center gap-2 px-4 pt-3 pb-2 sticky top-0 bg-surface z-10">
          <span className="font-head font-bold text-lg">{L('More')}</span><div className="flex-1" />
          <button type="button" onClick={onToggleDark} className="btn-ghost"><ThemeIcon />{themeLabel}</button>
          <button type="button" onClick={() => setMore(false)} aria-label={L('Close')} className="btn-icon"><XMarkIcon /></button>
        </div>
        {group(L('Your server'), DAILY.filter(i => !IN_BAR.includes(i.path)))}
        {group(L('For special cases'), TOOLS)}
        {group(L('This dashboard'), REST)}
        {version && <p className="px-4 pb-6 text-xs text-faint"><bdi>{NAME} {edition(version)}</bdi></p>}
      </Sheet>}
    </div>
  );
};
export default Shell;
