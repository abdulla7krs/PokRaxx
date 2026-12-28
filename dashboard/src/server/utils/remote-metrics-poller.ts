import { remoteConnectionManager } from './remote-connection';
import { remoteMetrics } from './remote-metrics-db';

// @group RemoteMetricsPoller : asks every server there is a line to, every half minute
let timer: ReturnType<typeof setInterval> | null = null, busy = false;
async function poll(): Promise<void> {
  if (busy) return; busy = true;
  for (const [server, c] of [...remoteConnectionManager.getAllConnections()].filter(([, x]) => x.isConnected())) {
    try { const t = Date.now(); remoteMetrics.add((await c.getPM2Processes()).filter(p => p?.name).map(p => ({ server, name: p.name, pm_id: p.pm_id ?? -1, t, cpu: p.monit?.cpu ?? 0, memory: p.monit?.memory ?? 0 }))); }
    catch { /* no PM2 there, or the line just went: the page for other servers says so */ }
  }
  busy = false;
}
export const remoteMetricsPoller = { start: () => { timer = timer || setInterval(() => { void poll(); }, 30e3); }, stop: () => { if (timer) clearInterval(timer); timer = null; } };
