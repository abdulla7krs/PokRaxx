// @group TunnelRoutes : which public addresses the Cloudflare tunnel sends to which local port. The list lives in Cloudflare, not on
// the phone; the running cloudflared tells it through its local status page.
import http from 'http';

export interface Route { host: string; port: number }
export interface TunnelStatus { ready: number; connector: string }
const PORTS = (process.env.EZ_TUNNEL_METRICS || '20241,20242,20243,20244,20245').split(',').map(Number).filter(Boolean);
export const getLocal = (port: number, path: string, ms = 3000): Promise<{ status: number; body: string } | null> => new Promise(resolve => {
  const q = http.get({ host: '127.0.0.1', port, path, timeout: ms, agent: false }, r => { let d = ''; r.setEncoding('utf8'); r.on('data', c => { if (d.length < 262144) d += c; }); r.on('end', () => resolve({ status: r.statusCode || 0, body: d })); r.on('error', () => resolve(null)); });
  q.on('timeout', () => q.destroy()); q.on('error', () => resolve(null));
});
export async function tunnelStatus(port: number): Promise<TunnelStatus | null> {
  const r = await getLocal(port, '/ready'); if (!r) return null;
  try { const j = JSON.parse(r.body); return typeof j.readyConnections === 'number' ? { ready: j.readyConnections, connector: String(j.connectorId || '') } : null; } catch { return null; }
}
// the first status page that answers, except the ones given (a temporary second tunnel has its own)
export async function findTunnel(skip: number[] = []): Promise<(TunnelStatus & { port: number }) | null> {
  for (const port of PORTS) { if (skip.includes(port)) continue; const s = await tunnelStatus(port); if (s) return { ...s, port }; }
  return null;
}
let known: { t: number; routes: Route[] } = { t: 0, routes: [] };
export async function tunnelRoutes(maxAge = 5 * 60e3): Promise<Route[]> {
  if (Date.now() - known.t < maxAge) return known.routes;
  const t = await findTunnel(); if (!t) return known.routes;
  const r = await getLocal(t.port, '/config');
  try {
    const j = JSON.parse(r?.body || ''), list = (j.config || j).ingress || [];
    const routes = list.filter((x: any) => x?.hostname && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(String(x.service)))
      .map((x: any) => { const u = new URL(x.service); return { host: String(x.hostname), port: +(u.port || (u.protocol === 'https:' ? 443 : 80)) }; });
    known = { t: Date.now(), routes };
  } catch { /* keep what was known */ }
  return known.routes;
}
