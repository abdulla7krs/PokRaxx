import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { io } from 'socket.io-client';
import axios from 'axios';
import { BrowserRouter as Router, Routes, Route, Link, Navigate } from 'react-router-dom';
import { ShieldExclamationIcon } from '@heroicons/react/24/outline';
import ProcessDetailPage from './components/ProcessDetailPage';
import MainDashboard from './components/MainDashboard';
import DeployApplication from './components/DeployApplication';
import EcosystemGenerator from './components/EcosystemGenerator';
import ClusterManagement from './components/ClusterManagement';
import LogsPage from './components/LogsPage';
import Shell from './components/Shell';
import { AskHost, sure } from './components/Ask';
import PhoneHealthPage from './components/PhoneHealthPage';
import UploadDeployPage from './components/UploadDeployPage';
import WaArchivePage from './components/WaArchivePage';
import HealthNotifier from './components/HealthNotifier';
import ProjectDetailPage from './components/ProjectDetailPage';
import GuestsPage from './components/GuestsPage';
import SelfRepairPage from './components/SelfRepairPage';
import DeleteDialog, { DeleteTarget } from './components/DeleteDialog';
import Settings from './components/Settings';
import RemoteConnections from './components/RemoteConnections';
import CronJobsPage from './components/CronJobsPage';
import MetricsPage from './components/MetricsPage';
import AlertsPage from './components/AlertsPage';
import ServerSwitcher from './components/ServerSwitcher';
import CommandPalette from './components/CommandPalette';
import PasswordGate from './components/PasswordGate';
import WhatsNew from './components/WhatsNew';
import Help from './components/Help';
import RightsPage from './components/RightsPage';
import StatusBar, { Notification } from './components/StatusBar';
import { LogAnalysisProvider } from './components/LogAnalysisContext';
import { LogAnalysisContent } from './components/LogAnalysisSidebar';
import { AUTH_CONFIG_CHANGED_EVENT, AUTH_REQUIRED_EVENT, AUTH_SESSION_CHANGED_EVENT, getToken, noAnswer, idleFor, lock, touched } from './auth';
import {
  ACTIVE_SERVER_STORAGE_KEY,
  LOCAL_SERVER_ID,
  REMOTE_CONNECTIONS_CHANGED_EVENT,
  isRemoteServerAvailable,
  resolveAvailableServerId,
} from './utils/server-selection';
import { getSocketUrl } from './utils/socket-url';
import { ACCENT_STORAGE_KEY, AccentColor, accentHex, applyTextSize, getLook, getThemePreference, LOOK_CHANGED_EVENT, lookIsDark, normalizeAccentColor, setLook, THEME_STORAGE_KEY } from './utils/theme';
import { PM2Process, SystemMetricsData } from './types/pm2';
import { refreshAlerts } from './utils/useAlerts';
import { RemoteConnection } from './types/remote';
import { L, Lserver } from './L';
import { formatVersionLabel } from './utils/app-version';
import { setVersion } from './utils/seen';

// Connect to the page origin in production so a remote host is not baked as localhost
const socket = io(getSocketUrl(), {
  autoConnect: false,
  // Send the session token (if any) on every (re)connection attempt
  auth: (cb: (data: { token?: string }) => void) => cb({ token: getToken() || undefined }),
  // Reconnection settings
  reconnection: true,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
  reconnectionAttempts: Infinity,
  // Connection timeout settings - increased for VPN/remote scenarios
  timeout: 20000,  // Increased from 10s to 20s for high-latency connections
  // Transport configuration
  transports: ['websocket', 'polling'],
  // Upgrade timeout
  upgrade: true,
  // Force new connection
  forceNew: false
});

// @group ServerSwitcher : Read persisted active server selection
const getStoredActiveServerId = (): string =>
  localStorage.getItem(ACTIVE_SERVER_STORAGE_KEY) || LOCAL_SERVER_ID;

const getStoredAccentColor = (): AccentColor =>
  normalizeAccentColor(localStorage.getItem(ACCENT_STORAGE_KEY));

const App: React.FC = () => {
  const { t } = useTranslation();
  // State for process data
  const [processes, setProcesses] = useState<PM2Process[]>([]);
  const [filteredProcesses, setFilteredProcesses] = useState<PM2Process[]>([]);
  
  // State for metrics data
  const [metrics, setMetrics] = useState<SystemMetricsData>({
    loadAvg: [0, 0, 0],
    memory: { total: 0, free: 0, used: 0 },
    uptime: 0,
    cpus: 0
  });
  
  // UI state
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const notifCounterRef = useRef(0);
  const [socketConnected, setSocketConnected] = useState<boolean>(socket.connected);
  // a short hiccup is not worth a word: "cut off" is said after four seconds
  const [reachable, setReachable] = useState<boolean>(true), [resting, setResting] = useState(false);
  useEffect(() => {
    if (socketConnected || resting) { setReachable(true); return; }
    const timer = setTimeout(() => setReachable(false), 4000); return () => clearTimeout(timer);
  }, [socketConnected, resting]);
  const enqueueNotification = useCallback((message: string, type: Notification['type'] = 'error') => {
    const id = `notif-${++notifCounterRef.current}`;
    setNotifications(prev => [...prev, { id, message, type }]);
    return id;
  }, []);
  const dismissNotification = useCallback((id: string) => {
    setNotifications(prev => prev.filter(n => n.id !== id));
  }, []);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchTerm, setSearchTerm] = useState<string>('');

  const [appVersion, setAppVersion] = useState<string>('');

  // @group Auth : Password-protection state
  // null = not yet fetched, false = no password set, true = password set
  const [passwordSet,  setPasswordSet]  = useState<boolean | null>(null);
  const [pinSet,       setPinSet]       = useState<boolean | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(getToken);
  // Persist unlock across tabs and page refreshes
  const [appUnlocked,  setAppUnlocked]  = useState<boolean>(
    () => !!getToken() && localStorage.getItem('ezpm2_unlocked') === '1'
  );
  const canAccessApi = passwordSet !== null && (!passwordSet || (appUnlocked && !!sessionToken));

  // @group Theme : what was chosen on this device; the settings page and the button in the top bar change the same thing
  const [darkMode, setDarkMode] = useState<boolean>(() => lookIsDark(getLook()));
  const [accentColor, setAccentColor] = useState<AccentColor>(getStoredAccentColor);
  const accent = accentHex(accentColor, getThemePreference(darkMode));
  useEffect(() => {
    const look = () => { setDarkMode(lookIsDark(getLook())); setAccentColor(getStoredAccentColor()); applyTextSize(); }, device = window.matchMedia?.('(prefers-color-scheme: light)');
    look(); window.addEventListener(LOOK_CHANGED_EVENT, look); window.addEventListener('storage', look); device?.addEventListener?.('change', look);
    return () => { window.removeEventListener(LOOK_CHANGED_EVENT, look); window.removeEventListener('storage', look); device?.removeEventListener?.('change', look); };
  }, []);

  // @group Theme : the look is a mark on the page itself; index.css has the colours for each
  useEffect(() => {
    const theme = getThemePreference(darkMode), page = document.documentElement;
    page.classList.toggle('dark', darkMode);
    page.dataset.theme = theme;
    page.style.colorScheme = theme;
    page.style.setProperty('--c-accent', (accent.match(/[0-9a-f]{2}/gi) ?? []).map(x => parseInt(x, 16)).join(' '));
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', darkMode ? '#0e181a' : '#e7efec');
  }, [accent, darkMode]);

  // @group ServerSwitcher : Active server state and remote connections list
  const [activeServerId, setActiveServerId] = useState<string>(
    getStoredActiveServerId
  );
  const activeServerIdRef = useRef<string>(getStoredActiveServerId());
  const serverSelectionEpochRef = useRef(0);
  const [remoteConnections, setRemoteConnections] = useState<RemoteConnection[]>([]);
  const [remoteConnectionsLoaded, setRemoteConnectionsLoaded] = useState<boolean>(false);
  const remotes = useRef(0); remotes.current = remoteConnections.length;
  const activeRemoteServerAvailable = activeServerId !== LOCAL_SERVER_ID && remoteConnectionsLoaded
    && isRemoteServerAvailable(activeServerId, remoteConnections);

  // @group ServerSwitcher : Persist active server selection consistently
  const persistActiveServerId = useCallback((serverId: string): void => {
    if (activeServerIdRef.current !== serverId) serverSelectionEpochRef.current += 1;
    activeServerIdRef.current = serverId;
    setActiveServerId(serverId);
    localStorage.setItem(ACTIVE_SERVER_STORAGE_KEY, serverId);
  }, []);

  // @group DataFetching : Local server process and metrics loader
  const loadLocalProcessesAndMetrics = useCallback(async (): Promise<void> => {
    const selectionEpoch = serverSelectionEpochRef.current;
    const [processesRes, metricsRes] = await Promise.all([
      axios.get<PM2Process[]>('/api/processes'),
      axios.get<SystemMetricsData>('/api/metrics'),
    ]);
    if (activeServerIdRef.current === LOCAL_SERVER_ID && serverSelectionEpochRef.current === selectionEpoch) {
      setProcesses(processesRes.data);
      setMetrics(metricsRes.data);
    }
  }, []);

  const loadRemoteProcesses = useCallback(async (serverId: string, signal?: AbortSignal): Promise<void> => {
    const selectionEpoch = serverSelectionEpochRef.current;
    const response = await axios.get<PM2Process[]>(`/api/remote/${encodeURIComponent(serverId)}/processes`, { signal });
    if (!signal?.aborted && activeServerIdRef.current === serverId && serverSelectionEpochRef.current === selectionEpoch) {
      setProcesses(response.data);
    }
  }, []);

  // @group ServerSwitcher : Refresh configured remote server list
  const refreshRemoteConnections = useCallback(async (): Promise<void> => {
    try {
      const res = await axios.get<RemoteConnection[]>('/api/remote/connections');
      setRemoteConnections(res.data);
      setRemoteConnectionsLoaded(true);
    } catch {
      // silent — connections list is non-critical
    }
  }, []);

  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  useEffect(() => {
    if (!canAccessApi) return;
    // Track last data update timestamp to detect if data is actually flowing
    let lastDataUpdate = Date.now();
    let connectionErrorTimeout: ReturnType<typeof setTimeout> | null = null;
    let connectionLostNotificationId: string | null = null;
    let socketConnected = socket.connected;
    const notifyConnectionLost = () => {
      if (connectionLostNotificationId !== null) return;
      connectionLostNotificationId = enqueueNotification(t('errors.connectionLost'), 'warn');
    };

    // Initial data fetch (local processes and metrics)
    const fetchInitialData = async (): Promise<void> => {
      try {
        await loadLocalProcessesAndMetrics();
        setLoading(false);
        lastDataUpdate = Date.now();
      } catch (err: any) {
        console.error('Error fetching initial data:', err);

        // Check if it's a PM2 not installed error
        if (err.response?.data?.pmNotInstalled) {
          enqueueNotification(err.response.data.error || t('errors.pm2NotInstalled'));
        } else {
          enqueueNotification(t('errors.failedToConnect'));
        }

        setLoading(false);
      }
    };

    fetchInitialData();

    // Set up socket listeners for real-time updates
    // @group ServerSwitcher : Only apply socket process updates when viewing local server
    socket.on('processes', (data: PM2Process[]) => {
      if (activeServerIdRef.current !== 'local') return;
      setProcesses(data);
      lastDataUpdate = Date.now();
    });

    let alertsAt = 0;
    socket.on('metrics', (data: SystemMetricsData & { alerts?: number }) => {
      setMetrics(data);
      if (data.alerts && data.alerts !== alertsAt) { alertsAt = data.alerts; void refreshAlerts(); } // something happened just now
      lastDataUpdate = Date.now();
    });

    // Handle connection errors with debouncing
    socket.on('connect_error', () => {
      console.warn('Socket connect_error event detected');
      noAnswer(); // it may only be the Google sign-in that ran out

      const timeSinceLastUpdate = Date.now() - lastDataUpdate;

      if (timeSinceLastUpdate > 5000) {
        if (connectionErrorTimeout) {
          clearTimeout(connectionErrorTimeout);
        }

        connectionErrorTimeout = setTimeout(() => {
          if (Date.now() - lastDataUpdate > 5000 && !socketConnected) {
            notifyConnectionLost();
          }
        }, 3000);
      }
    });

    // Handle successful connection
    socket.on('connect', () => {
      console.log('Socket connected successfully');
      socketConnected = true;
      setSocketConnected(true);
      lastDataUpdate = Date.now();
      if (connectionLostNotificationId !== null) {
        dismissNotification(connectionLostNotificationId);
        connectionLostNotificationId = null;
      }

      if (connectionErrorTimeout) {
        clearTimeout(connectionErrorTimeout);
        connectionErrorTimeout = null;
      }
    });

    // Handle disconnection
    socket.on('disconnect', (reason) => {
      console.log('Socket disconnected:', reason);
      socketConnected = false;
      setSocketConnected(false);

      if (reason === 'io server disconnect' || reason === 'transport close') {
        if (connectionErrorTimeout) {
          clearTimeout(connectionErrorTimeout);
        }

        connectionErrorTimeout = setTimeout(() => {
          if (!socketConnected && Date.now() - lastDataUpdate > 5000) {
            notifyConnectionLost();
          }
        }, 5000);
      }
    });

    socket.connect();

    return () => {
      // Cleanup
      if (connectionErrorTimeout) {
        clearTimeout(connectionErrorTimeout);
      }
      if (connectionLostNotificationId !== null) dismissNotification(connectionLostNotificationId);
      
      socket.off('processes');
      socket.off('metrics');
      socket.off('connect_error');
      socket.off('connect');
      socket.off('disconnect');
      socket.disconnect();
      setSocketConnected(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canAccessApi, sessionToken, enqueueNotification, dismissNotification, loadLocalProcessesAndMetrics]);

  // @group Rest : a dashboard nobody looks at lets the live connection rest after a minute (the phone measures less, the S24 saves its
  // battery and data) and is live again with the first look. Alerts are asked for separately and still arrive.
  useEffect(() => {
    if (!canAccessApi) return; let rest: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      clearTimeout(rest);
      if (document.hidden) rest = setTimeout(() => { setResting(true); socket.disconnect(); }, 60e3);
      else { setResting(false); if (!socket.connected) { socket.connect(); if (activeServerIdRef.current === LOCAL_SERVER_ID) void loadLocalProcessesAndMetrics().catch(() => { /* the live connection brings it */ }); } }
    };
    document.addEventListener('visibilitychange', look); return () => { clearTimeout(rest); document.removeEventListener('visibilitychange', look); };
  }, [canAccessApi, loadLocalProcessesAndMetrics]);

  // Filter processes when the search changes
  useEffect(() => {
    let result = [...processes];

    // Apply search filter
    if (searchTerm.trim()) {
      const searchLower = searchTerm.toLowerCase();
      result = result.filter(p =>
        p.name.toLowerCase().includes(searchLower) ||
        String(p.pm_id).includes(searchLower)
      );
    }

    setFilteredProcesses(result);
  }, [processes, searchTerm]);

  // @group ServerSwitcher : Fall back to local when persisted remote selection no longer exists
  useEffect(() => {
    if (!canAccessApi) return;
    if (!remoteConnectionsLoaded || activeServerId === LOCAL_SERVER_ID) return;

    const nextServerId = resolveAvailableServerId(activeServerId, remoteConnections);
    if (nextServerId === activeServerId) return;

    console.warn(`Active remote server "${activeServerId}" no longer exists; switching to local.`);
    setProcesses([]);
    persistActiveServerId(nextServerId);
    loadLocalProcessesAndMetrics().catch((err) => {
      console.error('Error restoring local processes after remote removal:', err);
    });
  }, [
    canAccessApi,
    activeServerId,
    loadLocalProcessesAndMetrics,
    persistActiveServerId,
    remoteConnections,
    remoteConnectionsLoaded,
  ]);

  // @group ServerSwitcher : the programs of another server are asked for every three seconds. When the line is gone the page says so,
  // instead of showing how it was; it is tried once more by itself, after that with the button.
  const [away, setAway] = useState(''), [reaching, setReaching] = useState(false), triedAgain = useRef(false);
  const reach = useCallback(async (serverId: string): Promise<void> => {
    setReaching(true);
    try { await axios.post(`/api/remote/${encodeURIComponent(serverId)}/connect`); await loadRemoteProcesses(serverId); if (activeServerIdRef.current === serverId) setAway(''); }
    catch (e: any) { if (activeServerIdRef.current === serverId) setAway(Lserver(e.response?.data?.error) || L('The server does not answer. Try again in a moment.')); }
    setReaching(false); void refreshRemoteConnections();
  }, [loadRemoteProcesses, refreshRemoteConnections]);
  useEffect(() => {
    setAway(''); triedAgain.current = false; if (!canAccessApi || !activeRemoteServerAvailable) return;
    const controller = new AbortController(), selectionEpoch = serverSelectionEpochRef.current; let fetching = false;
    const current = () => !controller.signal.aborted && activeServerIdRef.current === activeServerId && serverSelectionEpochRef.current === selectionEpoch;
    const ask = async (): Promise<void> => {
      if (fetching || document.hidden) return; fetching = true;
      try { await loadRemoteProcesses(activeServerId, controller.signal); if (current()) { setAway(''); triedAgain.current = false; } }
      catch (err: any) {
        if (!current()) return; const said = err.response?.data?.error || err.message;
        if (err.response?.status === 404 && said === 'Connection not found') { setProcesses([]); persistActiveServerId(LOCAL_SERVER_ID); await loadLocalProcessesAndMetrics().catch(() => { /* the live connection brings it */ }); return; }
        if (!triedAgain.current) { triedAgain.current = true; await reach(activeServerId); } else setAway(was => was || Lserver(said));
      } finally { fetching = false; }
    };
    void ask(); const interval = setInterval(ask, 3000); return () => { controller.abort(); clearInterval(interval); };
  }, [canAccessApi, activeServerId, activeRemoteServerAvailable, loadLocalProcessesAndMetrics, loadRemoteProcesses, persistActiveServerId, reach]);

  // @group ServerSwitcher : Refresh remote connections list periodically so status dots stay current
  useEffect(() => {
    if (!canAccessApi) return;
    let round = 0;
    const refresh = () => {
      void refreshRemoteConnections();
    };
    refresh();

    // whoever has no other servers is asked once a minute only
    const interval = setInterval(() => { if (!document.hidden && (remotes.current || ++round % 12 === 0)) refresh(); }, 5000);
    window.addEventListener(REMOTE_CONNECTIONS_CHANGED_EVENT, refresh);

    return () => {
      clearInterval(interval);
      window.removeEventListener(REMOTE_CONNECTIONS_CHANGED_EVENT, refresh);
    };
  }, [canAccessApi, refreshRemoteConnections]);

  // @group Updates : Load installed app version for footer/about display
  useEffect(() => {
    if (!canAccessApi) return;
    fetch('/api/update/current')
      .then(res => res.json())
      .then(json => {
        const version = json?.data?.currentVersion;
        if (typeof version === 'string') { setVersion(version); setAppVersion(version); }
      })
      .catch(() => {
        // silent — footer falls back to a loading placeholder
      });
  }, [canAccessApi]);

  // @group Auth : Fetch password-protection status on mount; also load autoLockMinutes
  const [autoLockMinutes, setAutoLockMinutes] = useState<number>(0), [unanswered, setUnanswered] = useState(false);
  useEffect(() => {
    let active = true;
    const syncSession = () => {
      const token = getToken();
      setSessionToken(token);
      setAppUnlocked(!!token);
    };
    const lockSession = () => {
      setPasswordSet(true);
      setAppUnlocked(false);
    };
    const syncConfig = (event: Event) => {
      const config = (event as CustomEvent<{ passwordSet: boolean; pinSet: boolean; autoLockMinutes: number }>).detail;
      setPasswordSet(config.passwordSet);
      setPinSet(config.pinSet);
      setAutoLockMinutes(config.autoLockMinutes);
    };
    const other = (e: StorageEvent) => { if (e.key === 'ezpm2_token' && !e.newValue) syncSession(); }; // locked in another tab
    window.addEventListener('storage', other);
    window.addEventListener(AUTH_SESSION_CHANGED_EVENT, syncSession);
    window.addEventListener(AUTH_REQUIRED_EVENT, lockSession);
    window.addEventListener(AUTH_CONFIG_CHANGED_EVENT, syncConfig);
    let again: ReturnType<typeof setTimeout> | undefined;
    const ask = () => fetch('/api/auth/status').then(r => r.json()).then(j => {
      if (!active) return;
      setPasswordSet(j.passwordSet ?? false); setPinSet(j.pinSet ?? false); setAutoLockMinutes(j.autoLockMinutes ?? 0);
    }).catch(() => { if (active) { setUnanswered(true); again = setTimeout(ask, 3000); } }); // away is not the same as "no password"
    void ask();
    return () => {
      active = false; clearTimeout(again);
      window.removeEventListener('storage', other);
      window.removeEventListener(AUTH_SESSION_CHANGED_EVENT, syncSession);
      window.removeEventListener(AUTH_REQUIRED_EVENT, lockSession);
      window.removeEventListener(AUTH_CONFIG_CHANGED_EVENT, syncConfig);
    };
  }, []);

  // @group Auth : Sync localStorage when unlock state changes
  useEffect(() => {
    if (appUnlocked) {
      localStorage.setItem('ezpm2_unlocked', '1');
    } else {
      localStorage.removeItem('ezpm2_unlocked');
    }
  }, [appUnlocked]);

  // @group Auth : locks by itself when nobody has touched the dashboard for so long, also when the page was closed or asleep in between
  useEffect(() => {
    if (!appUnlocked || autoLockMinutes <= 0) return;
    const look = () => { if (idleFor() >= autoLockMinutes * 60e3) lock(); }, act = () => { look(); touched(); }, back = () => { if (!document.hidden) look(); };
    look(); touched();
    const events = ['pointerdown', 'pointermove', 'keydown', 'scroll'], timer = setInterval(look, 10000);
    events.forEach(ev => window.addEventListener(ev, act, { passive: true })); document.addEventListener('visibilitychange', back);
    return () => { clearInterval(timer); events.forEach(ev => window.removeEventListener(ev, act)); document.removeEventListener('visibilitychange', back); };
  }, [appUnlocked, autoLockMinutes]);

  // Process control functions
  const handleProcessAction = async (id: number, action: string): Promise<void> => {
    // deleting on this server has its own window: it shows everything that goes and asks for the project's name
    if (action === 'delete' && activeServerId === LOCAL_SERVER_ID) {
      setDeleteTarget({ program: { id, name: processes.find(p => p.pm_id === id)?.name || String(id) } });
      return;
    }
    const p = processes.find(x => x.pm_id === id), name = p?.name || L('Process {0}', id), serverId = activeServerId;
    const where = serverId === LOCAL_SERVER_ID ? '' : remoteConnections.find(c => c.id === serverId)?.name || serverId, target = where ? L('{0} on {1}', name, where) : name;
    // stopping, restarting or removing is asked first; starting is not
    const ask = action === 'stop' ? { title: L('Stop {0}?', target), text: L('It stays off until you start it.'), yes: t('common.stop') }
      : action === 'restart' ? { title: L('Restart {0}?', target), text: L('It is away for a few seconds and comes back.'), yes: t('common.restart') }
        : action === 'delete' ? { title: L('Remove {0} from PM2?', target), text: L('Its files stay where they are.'), yes: t('common.delete'), danger: true } : null;
    if (ask && !(await sure(ask))) return;
    await executeAction(id, action, serverId, name);
  };
  
  // Execute the actual API call — routes to remote API when a remote server is active
  const executeAction = async (
    id: number,
    action: string,
    serverId = activeServerIdRef.current,
    processName = processes.find(process => process.pm_id === id)?.name || String(id),
  ): Promise<void> => {
    try {
      if (serverId !== LOCAL_SERVER_ID) {
        await axios.post(`/api/remote/pm2/action/${encodeURIComponent(serverId)}/${action}`, { processId: id });
      } else {
        await axios.post(`/api/process/${id}/${action}`);
        await loadLocalProcessesAndMetrics().catch(() => { /* the live connection brings it */ });
      }
      enqueueNotification(L(action === 'stop' ? '{0} is stopped.' : action === 'delete' ? '{0} is removed.' : '{0} is running again.', processName), 'success');
    } catch (err) {
      console.error(`Error performing ${action}:`, err);
      const said = (err as any)?.response?.data?.error; enqueueNotification(t('errors.failedProcessAction', { action: L(action), error: said ? Lserver(said) : err instanceof Error ? err.message : L('Unknown error') }));
    }
  };
  
  const toggleDarkMode = (): void => setLook(THEME_STORAGE_KEY, darkMode ? 'light' : 'dark');
  
  // @group ServerSwitcher : Switch active server — auto-connect remote, reset processes view
  const handleServerSwitch = async (serverId: string): Promise<void> => {
    if (serverId === activeServerId) return;

    setProcesses([]);
    persistActiveServerId(serverId);

    if (serverId !== LOCAL_SERVER_ID) {
      // Auto-connect if not already connected
      const conn = remoteConnections.find(c => c.id === serverId);
      if (!conn) {
        persistActiveServerId(LOCAL_SERVER_ID);
        try {
          await loadLocalProcessesAndMetrics();
        } catch (err) {
          console.error('Error restoring local processes after unavailable remote switch:', err);
        }
        return;
      }

      if (conn && !conn.connected) {
        try {
          await axios.post(`/api/remote/${serverId}/connect`);
          // Refresh connections list to reflect new connected state
          await refreshRemoteConnections();
        } catch (err: any) {
          enqueueNotification(t('errors.failedConnectTo', { name: conn.name || conn.host, error: err.response?.data?.error || err.message }));
        }
      }
    } else {
      // Switching back to local — restore from socket / re-fetch
      try {
        await loadLocalProcessesAndMetrics();
      } catch (err) {
        console.error('Error restoring local processes:', err);
      }
    }
  };
  
  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    setSearchTerm(e.target.value);
  };
  
  const refreshClusterProcesses = async (): Promise<void> => {
    const selectionEpoch = serverSelectionEpochRef.current;
    try {
      if (activeServerId === LOCAL_SERVER_ID) await loadLocalProcessesAndMetrics();
      else await loadRemoteProcesses(activeServerId);
    } catch (err) {
      if (activeServerIdRef.current === activeServerId && serverSelectionEpochRef.current === selectionEpoch) {
        console.error('Error refreshing processes:', err);
        enqueueNotification(t('errors.failedRefreshProcessData'));
      }
    }
  };

  if (passwordSet === null || (canAccessApi && loading)) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-page px-6 text-center" role="status">
        <img src={`${process.env.PUBLIC_URL}/logo192.svg`} alt="" className="h-14 w-14 animate-pulse" />
        <p className="m-0 text-sm text-muted">{unanswered && passwordSet === null ? L('The server does not answer. Trying again…') : L('Opening the dashboard…')}</p>
      </div>
    );
  }

  // Do not mount pages (or their polling effects) behind the lock screen.
  if (!canAccessApi) {
    return (
      <PasswordGate onUnlock={() => setAppUnlocked(!!getToken())} pinSet={pinSet ?? false} passwordSet={passwordSet ?? false} />
    );
  }

  return (
    <LogAnalysisProvider enabled={canAccessApi}>
    <Router>
      <Shell
        connected={reachable} darkMode={darkMode} onToggleDark={toggleDarkMode} version={formatVersionLabel(appVersion)}
        onLock={passwordSet === true && appUnlocked ? lock : undefined}
        search={
          <CommandPalette
            processes={processes}
            serverId={activeServerId}
            serverName={activeServerId === LOCAL_SERVER_ID
              ? t('serverSwitcher.local')
              : remoteConnections.find(connection => connection.id === activeServerId)?.name || activeServerId}
            onProcessAction={handleProcessAction}
          />
        }
        server={activeServerId} onServer={handleServerSwitch}
        servers={remoteConnections.length > 0 || activeServerId !== LOCAL_SERVER_ID
          ? <ServerSwitcher activeServerId={activeServerId} connections={remoteConnections} onSwitch={handleServerSwitch} /> : null}
      >
          <LogAnalysisContent>
            <div className="mx-auto w-full max-w-[78rem] px-4 sm:px-6 lg:px-8 py-4 sm:py-7">
              {passwordSet === false && <Link to="/settings?section=security" className="note note-warn flex items-center gap-2 mb-4 no-underline font-medium"><ShieldExclamationIcon className="h-5 w-5 shrink-0" aria-hidden="true" />{t('header.noPasswordSet')}</Link>}

              <HealthNotifier />
              <Routes>
                <Route path="/" element={
                  <MainDashboard
                    processes={filteredProcesses}
                    metrics={metrics}
                    searchTerm={searchTerm}
                    onSearchChange={handleSearchChange}
                    onProcessAction={handleProcessAction}
                    connected={reachable}
                    server={activeServerId === LOCAL_SERVER_ID ? undefined : activeServerId}
                    away={activeServerId !== LOCAL_SERVER_ID && away ? { name: remoteConnections.find(c => c.id === activeServerId)?.name || activeServerId, why: away, busy: reaching, again: () => { void reach(activeServerId); }, back: () => { void handleServerSwitch(LOCAL_SERVER_ID); } } : undefined}
                  />
                } />

                <Route path="/processes" element={<Navigate to="/" replace />} />
                <Route path="/process/:id" element={
                  <ProcessDetailPage
                    onAction={handleProcessAction}
                    connectionId={activeServerId !== 'local' ? activeServerId : undefined}
                  />
                } />
                <Route path="/remote" element={<RemoteConnections activeServerId={activeServerId} onSwitch={handleServerSwitch} />} />
                <Route path="/deploy" element={<DeployApplication />} />
                {/* PM2's helpers belong to the server itself: they are shown in «النظام» on the first page */}
                <Route path="/modules" element={<Navigate to="/" replace />} />
                <Route path="/self-repair" element={<SelfRepairPage />} />
                <Route path="/ecosystem" element={<EcosystemGenerator />} />
                <Route path="/cluster" element={
                  <ClusterManagement key={activeServerId} serverId={activeServerId} onRefresh={refreshClusterProcesses} />
                } />
                {['/logs', '/logs/:id', '/logs/remote/:serverId/:processId'].map(path => <Route key={path} path={path} element={<LogsPage server={activeServerId} />} />)}
                <Route path="/cron-jobs" element={<CronJobsPage />} />
                <Route path="/metrics" element={
                  <MetricsPage serverId={activeServerId} processes={processes} total={activeServerId === LOCAL_SERVER_ID ? metrics.memory.total : undefined} />
                } />
                <Route path="/monitoring" element={<AlertsPage />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/load-balancing-guide" element={<Navigate to="/cluster" replace />} />
                <Route path="/whats-new" element={<WhatsNew />} />
                <Route path="/help" element={<Help />} />
                <Route path="/rights" element={<RightsPage />} />
                <Route path="/phone-health" element={<PhoneHealthPage />} />
                <Route path="/upload-deploy" element={<UploadDeployPage />} />
                <Route path="/wa-archive" element={<WaArchivePage />} />
                <Route path="/projects" element={<Navigate to="/" replace />} />
                <Route path="/projects/:name" element={<ProjectDetailPage />} />
                <Route path="/guests" element={<GuestsPage />} />
              </Routes>
            </div>
          </LogAnalysisContent>

        {/* @group StatusBar : short messages at the bottom */}
        <StatusBar
          notifications={notifications}
          onDismiss={dismissNotification}
          status={{
            connected: reachable,
            processCount: processes.length,
            onlineCount: processes.filter(p => p.pm2_env.status === 'online').length,
            activeServer: activeServerId,
          }}
        />

        {deleteTarget && <DeleteDialog target={deleteTarget} onClose={() => setDeleteTarget(null)} onGone={() => { void loadLocalProcessesAndMetrics().catch(() => {}); }} />}

        <AskHost />
      </Shell>
    </Router>
    </LogAnalysisProvider>
  );
};

export default App;
