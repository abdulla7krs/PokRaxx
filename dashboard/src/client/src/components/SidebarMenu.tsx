import React, { useState, useEffect, useRef } from 'react';
import { edition, NAME } from '../brand';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowPathIcon, ChevronDownIcon, ChevronRightIcon, CloudIcon, DocumentTextIcon, ServerIcon } from '@heroicons/react/24/outline';
import axios from 'axios';
import { useTranslation } from 'react-i18next';
import { RemoteConnection } from '../types/remote';
import { AUTH_CONFIG_CHANGED_EVENT, AUTH_REQUIRED_EVENT, AUTH_SESSION_CHANGED_EVENT, getToken } from '../auth';
import { REMOTE_CONNECTIONS_CHANGED_EVENT, RemoteConnectionsChangedDetail } from '../utils/server-selection';
import { DAILY as EVERY, isHere, NavItem, REST, TOOLS } from '../nav';
import { shown, useHave } from '../have';
import { useAlerts } from '../utils/useAlerts';
import { L } from '../L';

const TREE_REFRESH_MS = 5000;

interface SidebarMenuProps {
  onItemClick?: () => void;
  collapsed?: boolean;
  version?: string;
  fresh?: boolean; // «وش الجديد» was not opened yet in this version
  server?: string; onServer?: (id: string) => void | Promise<void>; // whose programs the pages show; picking a program of another server moves there first
}

// @group Types : Process entry for log sidebar tree
interface SidebarProcess {
  id: number;
  name: string;
  status: string;
  project?: string; // its own page, when it is a project of this server
}

interface SidebarProcessResponse {
  pm_id: number;
  name: string;
  status?: string;
  project?: string;
  pm2_env?: { status?: string };
}

// @group Types : Server group for log sidebar tree
interface SidebarServerGroup {
  serverId: string;
  serverName: string;
  isRemote: boolean;
  connected: boolean;
  processes: SidebarProcess[];
  loading: boolean;
}

interface SidebarConnectionState {
  pending: boolean;
  error?: string;
}

// @group SidebarMenu : Navigation menu for the application sidebar
const SidebarMenu: React.FC<SidebarMenuProps> = ({ onItemClick, collapsed = false, version, fresh, server = 'local', onServer }) => {
  const location = useLocation();
  const { t } = useTranslation();
  const translation = useRef(t);
  translation.current = t;
  const navigate  = useNavigate();
  const currentPath = location.pathname;

  const handleItemClick = () => onItemClick?.();

  const wrong = useAlerts().active.length, DAILY = EVERY.filter(shown(useHave()));
  const inTools = TOOLS.some(item => isHere(item, currentPath)), [tools, setTools] = useState(() => localStorage.getItem('ezpm2_tools_open') === '1');
  const showTools = tools || inTools;
  const toggleTools = () => setTools(() => { localStorage.setItem('ezpm2_tools_open', showTools ? '0' : '1'); return !showTools; });

  // @group LogTree : Server/process tree state
  const [serverGroups,    setServerGroups]    = useState<SidebarServerGroup[]>([]);
  const [expandedServers, setExpandedServers] = useState<Set<string>>(new Set(['local']));
  const [treeLoading,     setTreeLoading]     = useState(false);
  const [connectionStates, setConnectionStates] = useState<Record<string, SidebarConnectionState>>({});
  const connectionRequests = useRef(new Map<string, AbortController>());
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    const requests = connectionRequests.current;
    let active = true;
    let fetching = false;
    let refreshPending = false;
    let suspended = false;
    let version = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    const reportedErrors = new Set<string>();

    const reportError = (scope: string, error: unknown) => {
      if (reportedErrors.has(scope)) return;
      reportedErrors.add(scope);
      console.error(`Failed to refresh sidebar ${scope}:`, error);
    };

    const mapProcesses = (processes: SidebarProcessResponse[]): SidebarProcess[] => processes.map(process => ({
      id: process.pm_id,
      name: process.name,
      status: process.pm2_env?.status ?? process.status ?? 'unknown',
      project: process.project,
    }));

    const load = async (): Promise<void> => {
      if (!active || suspended || fetching) return;
      if (document.hidden) { if (timer) clearTimeout(timer); timer = setTimeout(() => { void load(); }, TREE_REFRESH_MS); return; } // nobody looks
      fetching = true;
      refreshPending = false;
      if (timer) clearTimeout(timer);
      const requestVersion = version;
      const requestToken = getToken();
      const requestController = new AbortController();
      controller = requestController;
      const current = () => active && !suspended && version === requestVersion && getToken() === requestToken;
      setTreeLoading(true);
      try {
        const [localResult, connectionsResult] = await Promise.allSettled([
          axios.get<SidebarProcessResponse[]>('/api/processes', { signal: requestController.signal }),
          axios.get<RemoteConnection[]>('/api/remote/connections', { signal: requestController.signal }),
        ]);
        if (!current()) return;
        if (localResult.status === 'rejected') reportError('local processes', localResult.reason);
        else reportedErrors.delete('local processes');
        if (connectionsResult.status === 'rejected') {
          reportError('connections', connectionsResult.reason);
          return;
        }
        reportedErrors.delete('connections');
        const connections = connectionsResult.value.data;
        const connectionIds = new Set(connections.map(connection => connection.id));
        requests.forEach((request, connectionId) => {
          if (!connectionIds.has(connectionId)) {
            request.abort();
            requests.delete(connectionId);
          }
        });
        setConnectionStates(previous => Object.fromEntries(Object.entries(previous).filter(([connectionId]) => connectionIds.has(connectionId))));
        const localProcesses = localResult.status === 'fulfilled' ? mapProcesses(localResult.value.data) : undefined;
        setServerGroups(previous => [
          { serverId: 'local', serverName: translation.current('nav.localServer'), isRemote: false, connected: true,
            processes: localProcesses ?? previous.find(group => group.serverId === 'local')?.processes ?? [], loading: false },
          ...connections.map(connection => {
            const previousGroup = previous.find(group => group.serverId === connection.id);
            const processes = connection.connected && previousGroup?.connected ? previousGroup.processes : [];
            return { serverId: connection.id, serverName: connection.name, isRemote: true, connected: connection.connected,
              processes, loading: connection.connected && processes.length === 0 };
          }),
        ]);

        const connected = connections.filter(connection => connection.connected);
        const results = await Promise.allSettled(connected.map(async connection => {
          const response = await axios.get<SidebarProcessResponse[]>(`/api/remote/${connection.id}/processes`, { signal: requestController.signal });
          return { id: connection.id, processes: mapProcesses(response.data) };
        }));
        if (!current()) return;
        results.forEach((result, index) => {
          const scope = `remote ${connected[index].id}`;
          if (result.status === 'rejected') reportError(scope, result.reason);
          else reportedErrors.delete(scope);
        });
        setServerGroups(previous => previous.map(group => {
          const result = results.find(response => response.status === 'fulfilled' && response.value.id === group.serverId);
          return { ...group, processes: result?.status === 'fulfilled' ? result.value.processes : group.processes, loading: false };
        }));
      } catch (error) {
        if (current()) reportError('data', error);
      } finally {
        fetching = false;
        if (current()) setTreeLoading(false);
        if (active && !suspended) {
          if (refreshPending) void load();
          else timer = setTimeout(() => { void load(); }, TREE_REFRESH_MS);
        }
      }
    };

    const refresh = () => {
      version += 1;
      refreshPending = true;
      controller?.abort();
      if (!fetching) void load();
    };
    const connectionsChanged = (event: Event) => {
      const detail = (event as CustomEvent<RemoteConnectionsChangedDetail>).detail;
      if (detail?.deletedConnectionId || detail?.connected === false) {
        const connectionId = detail.deletedConnectionId ?? detail.connectionId;
        if (connectionId) {
          requests.get(connectionId)?.abort();
          requests.delete(connectionId);
          setConnectionStates(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => id !== connectionId)));
        }
        setServerGroups(previous => previous
          .filter(group => group.serverId !== detail.deletedConnectionId)
          .map(group => group.serverId === detail.connectionId ? { ...group, connected: false, processes: [], loading: false } : group));
      }
      refresh();
    };
    const resetSession = (shouldSuspend: boolean) => {
      requests.forEach(request => request.abort());
      requests.clear();
      setConnectionStates({});
      suspended = shouldSuspend;
      if (suspended) {
        setServerGroups([]);
        setTreeLoading(false);
        if (timer) clearTimeout(timer);
      }
      refresh();
    };
    const sessionChanged = () => resetSession(getToken() === null);
    const authRequired = () => resetSession(true);
    const authConfigChanged = (event: Event) => {
      const config = (event as CustomEvent<{ passwordSet: boolean }>).detail;
      if (config?.passwordSet === false) {
        suspended = false;
        refresh();
      } else if (config?.passwordSet === true && getToken() === null) {
        resetSession(true);
      }
    };
    window.addEventListener(REMOTE_CONNECTIONS_CHANGED_EVENT, connectionsChanged);
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, sessionChanged);
    window.addEventListener(AUTH_REQUIRED_EVENT, authRequired);
    window.addEventListener(AUTH_CONFIG_CHANGED_EVENT, authConfigChanged);
    void load();
    return () => {
      mounted.current = false;
      requests.forEach(request => request.abort());
      requests.clear();
      active = false;
      controller?.abort();
      if (timer) clearTimeout(timer);
      window.removeEventListener(REMOTE_CONNECTIONS_CHANGED_EVENT, connectionsChanged);
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, sessionChanged);
      window.removeEventListener(AUTH_REQUIRED_EVENT, authRequired);
      window.removeEventListener(AUTH_CONFIG_CHANGED_EVENT, authConfigChanged);
    };
  }, []);

  const toggleServer = (id: string) => {
    setExpandedServers(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const connectServer = async (serverId: string): Promise<void> => {
    if (connectionRequests.current.has(serverId)) return;
    const requestController = new AbortController();
    const requestToken = getToken();
    connectionRequests.current.set(serverId, requestController);
    setConnectionStates(previous => ({ ...previous, [serverId]: { pending: true } }));
    const current = () => mounted.current && !requestController.signal.aborted &&
      connectionRequests.current.get(serverId) === requestController && getToken() === requestToken;
    try {
      const response = await axios.post<unknown>(`/api/remote/${encodeURIComponent(serverId)}/connect`, undefined, {
        signal: requestController.signal,
      });
      if (!current()) return;
      if (!response.data || typeof response.data !== 'object' || !('success' in response.data) || response.data.success !== true) {
        throw new Error(translation.current('sidebar.connectFailed'));
      }
      setExpandedServers(previous => new Set([...previous, serverId]));
      window.dispatchEvent(new CustomEvent<RemoteConnectionsChangedDetail>(REMOTE_CONNECTIONS_CHANGED_EVENT, {
        detail: { connectionId: serverId, connected: true },
      }));
    } catch (error) {
      if (!current()) return;
      const responseError = axios.isAxiosError(error) ? error.response?.data?.error : undefined;
      const message = typeof responseError === 'string' && responseError.trim()
        ? responseError : error instanceof Error && error.message ? error.message : translation.current('sidebar.connectFailed');
      setConnectionStates(previous => ({ ...previous, [serverId]: { pending: false, error: message } }));
    } finally {
      if (connectionRequests.current.get(serverId) === requestController) {
        connectionRequests.current.delete(serverId);
        if (mounted.current && !requestController.signal.aborted) {
          setConnectionStates(previous => ({ ...previous, [serverId]: { ...previous[serverId], pending: false } }));
        }
      }
    }
  };

  const open = async (serverId: string, page: string) => { if (serverId !== server) await onServer?.(serverId); handleItemClick(); navigate(page); };

  // @group Render : the pages one needs every day, the special ones folded away, then the programs with a dot that says how each one is
  const item = (i: NavItem) => {
    const here = isHere(i, currentPath);
    return (
      <Link key={i.path} to={i.path} onClick={handleItemClick} title={collapsed ? i.label : i.hint} aria-label={i.label} aria-current={here ? 'page' : undefined}
        className={`relative flex items-center gap-3 h-10 rounded text-sm font-medium no-underline transition-colors ${collapsed ? 'justify-center' : 'px-3'} ${here ? 'bg-accent/15 text-accent font-semibold' : 'text-muted hover:text-ink hover:bg-raise/60'}`}>
        <i.icon className="h-5 w-5 shrink-0" aria-hidden="true" />
        {!collapsed && <span className="truncate">{i.label}</span>}
        {fresh && i.path === '/whats-new' && (collapsed ? <span className="absolute top-1.5 end-3 h-2 w-2 rounded-full bg-accent" /> : <span className="chip chip-info ms-auto">{L('New')}</span>)}
        {i.path === '/monitoring' && wrong > 0 && <span className={`flex items-center justify-center rounded-full bg-bad text-page font-head font-bold text-[0.6875rem] leading-none h-[1.125rem] min-w-[1.125rem] px-1 ${collapsed ? 'absolute top-1 end-2.5' : 'ms-auto'}`}>{wrong}</span>}
      </Link>
    );
  };
  const alone = !serverGroups.some(group => group.isRemote); // only this server: no need for a heading that says so

  return (
    <div className="min-h-full flex flex-col px-2.5 py-3">
      <nav aria-label={L('Pages')} className="space-y-0.5">
        {DAILY.map(item)}
        {!collapsed && <button type="button" onClick={toggleTools} aria-expanded={showTools} className="w-full flex items-center gap-3 h-10 px-3 rounded text-sm font-medium text-subtle hover:text-ink hover:bg-raise/60 transition-colors">
          <ChevronDownIcon className={`h-5 w-5 shrink-0 transition-transform ${showTools ? '' : 'rtl:rotate-90 ltr:-rotate-90'}`} aria-hidden="true" />{L('For special cases')}
        </button>}
        {(collapsed ? inTools : showTools) && TOOLS.filter(i => !collapsed || isHere(i, currentPath)).map(item)}
      </nav>

      {!collapsed && (
        <section className="mt-4 pt-3 border-t border-line" aria-label={t('sidebar.processes')}>
          {alone && <h2 className="px-3 mb-1 text-xs font-semibold text-subtle">{t('sidebar.processes')}</h2>}
          {treeLoading && serverGroups.length === 0 ? <p className="px-3 py-1.5 text-xs text-subtle">{t('sidebar.loading')}</p> : serverGroups.map(group => {
            const expanded = alone || expandedServers.has(group.serverId);
            const connectionState = connectionStates[group.serverId];
            return (
              <div key={group.serverId}>
                {!alone && <button type="button" aria-expanded={expanded} onClick={() => toggleServer(group.serverId)} className="w-full flex items-center gap-2 h-9 px-3 rounded text-start text-sm text-muted hover:bg-raise/60 transition-colors">
                  {expanded ? <ChevronDownIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-subtle" /> : <ChevronRightIcon aria-hidden="true" className="rtl:rotate-180 h-4 w-4 shrink-0 text-subtle" />}
                  {group.isRemote ? <CloudIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-subtle" /> : <ServerIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-subtle" />}
                  <span className="flex-1 truncate">{group.serverName}</span>
                  {group.isRemote && <span className={`dot !w-2 !h-2 ${group.connected ? 'dot-ok' : ''}`} />}
                </button>}

                {group.isRemote && !group.connected && (
                  <div className="ps-9 pe-2 pb-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-subtle">{t('sidebar.notConnected')}</span>
                      <button type="button" onClick={() => { void connectServer(group.serverId); }} disabled={connectionState?.pending}
                        aria-label={t(connectionState?.pending ? 'sidebar.connectingTo' : 'sidebar.connectTo', { name: group.serverName })}
                        className="btn btn-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
                        {connectionState?.pending && <ArrowPathIcon aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}
                        {t(connectionState?.pending ? 'sidebar.connecting' : 'sidebar.connect')}
                      </button>
                    </div>
                    {connectionState?.error && <p role="alert" className="mt-1 break-words text-bad">{connectionState.error}</p>}
                  </div>
                )}

                {expanded && group.connected && (group.loading ? <p className="px-3 py-1.5 text-xs text-subtle">{t('sidebar.loading')}</p>
                  : group.processes.length === 0 ? <p className="px-3 py-1.5 text-xs text-subtle">{t('sidebar.noProcesses')}</p>
                  : group.processes.map(proc => {
                    const page = proc.project ? `/projects/${proc.project}` : `/process/${proc.id}`, logs = `/logs/${proc.id}`, active = group.serverId === server && [page, logs].includes(currentPath);
                    const on = proc.status === 'online', moving = proc.status === 'stopping' || proc.status === 'launching';
                    return (
                      <div key={proc.id} className={`group/proc flex items-center h-9 rounded transition-colors ${alone ? '' : 'ms-4'} ${active ? 'bg-raise/80' : 'hover:bg-raise/50'}`}>
                        <button type="button" onClick={() => { void open(group.serverId, page); }} className={`flex-1 min-w-0 flex items-center gap-2.5 h-full ps-3 text-start text-sm ${active ? 'text-ink' : 'text-muted'}`}>
                          <span className={`dot !w-2 !h-2 ${on ? 'dot-ok' : moving ? 'dot-warn' : proc.status === 'errored' ? 'dot-bad' : ''}`} />
                          <bdi className="truncate">{proc.name}</bdi>
                        </button>
                        <span className="shrink-0 flex items-center pe-1 opacity-0 group-hover/proc:opacity-100 group-focus-within/proc:opacity-100 transition-opacity">
                          <button type="button" onClick={() => { void open(group.serverId, logs); }} aria-label={`${t('actions.viewLogs')} ${proc.name}`} title={t('actions.viewLogs')} className="p-1.5 rounded text-subtle hover:text-ink"><DocumentTextIcon className="h-4 w-4" /></button>
                        </span>
                      </div>
                    );
                  }))}
              </div>
            );
          })}
        </section>
      )}

      <nav aria-label={L('This dashboard')} className="mt-auto pt-4 space-y-0.5">
        {REST.map(item)}
        {!collapsed && version && <p className="px-3 pt-2 text-xs text-faint"><bdi>{NAME} {edition(version)}</bdi></p>}
      </nav>
    </div>
  );
};

export default SidebarMenu;
