import { useEffect, useState } from 'react';
import axios from 'axios';

// @group Alerts : one question to the server for everybody who shows alerts (the strip, the bell, the alerts page), not one each
export interface Alert { t: number; key: string; level: 'info' | 'warn' | 'crit'; msg: string; resolved: number | null }
export interface AlertsState { alerts: Alert[]; active: Alert[]; loaded: boolean }
let state: AlertsState = { alerts: [], active: [], loaded: false }, timer: any, asking = false;
const watchers = new Set<(s: AlertsState) => void>();
const EVERY = 60000; // new ones are announced over the live connection (App.tsx); this is for when that is resting

export async function refreshAlerts(): Promise<void> {
  if (asking) return; asking = true; clearTimeout(timer);
  try {
    const alerts: Alert[] = (await axios.get('/api/phone-health/alerts', { timeout: 15000 })).data?.alerts ?? [];
    state = { alerts, active: alerts.filter(a => !a.resolved && a.level !== 'info'), loaded: true };
    watchers.forEach(w => w(state));
  } catch { /* away or signed out: what is shown stays, and the frame of the page says that the connection is gone */ }
  finally { asking = false; if (watchers.size) timer = setTimeout(() => { void refreshAlerts(); }, document.hidden ? EVERY * 3 : EVERY); }
}
const back = () => { if (!document.hidden) void refreshAlerts(); };

export function useAlerts(): AlertsState {
  const [s, set] = useState(state);
  useEffect(() => {
    watchers.add(set); set(state);
    if (watchers.size === 1) { document.addEventListener('visibilitychange', back); void refreshAlerts(); }
    return () => { watchers.delete(set); if (!watchers.size) { document.removeEventListener('visibilitychange', back); clearTimeout(timer); } };
  }, []);
  return s;
}

// one-time notes (somebody signed in, a restart, an update that was undone) are born "over"
export const isNote = (a: Alert) => !!a.resolved && a.resolved - a.t < 1000;
