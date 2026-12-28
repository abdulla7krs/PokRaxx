// @group Doorman : keeps the door of the public portal open while the dashboard restarts itself. The portal (dev.…) lives inside the
// dashboard, so for those seconds visitors got an error page. This small program takes over the portal's local port the moment the old
// dashboard lets go of it, keeps whoever knocks waiting, steps aside when the new dashboard asks, and then passes the waiting visitors
// on to it. They only see a page that takes a few seconds. It ends by itself after two minutes, whatever happens.
import http from 'http';
import net from 'net';
import { spawn } from 'child_process';
import { allProcs } from '../../utils/procTree';

const MARK = 'ez-doorman', MAX = 120e3, WAITING = 300;
const pause = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const open = (port: number, host: string) => new Promise<boolean>(r => { const s = net.connect({ port, host }); s.once('connect', () => { s.destroy(); r(true); }); s.once('error', () => r(false)); });

export function runDoorman(port: number, host: string, onLeave: (fn: () => void) => void, end: () => void): http.Server {
  const queue: [http.IncomingMessage, http.ServerResponse][] = []; let leaving = false, born = Date.now();
  const server = http.createServer((q, r) => { q.pause(); r.setHeader('connection', 'close'); if (queue.length >= WAITING) { r.statusCode = 503; r.end(); return; } queue.push([q, r]); });
  server.on('upgrade', (_q, s) => s.destroy()); // live connections are opened again by the page itself
  const pass = ([q, r]: [http.IncomingMessage, http.ServerResponse]) => new Promise<void>(done => {
    if (r.destroyed || q.socket.destroyed) return done();
    const up = http.request({ host, port, method: q.method, path: q.url, headers: { ...q.headers, connection: 'close' }, agent: false, timeout: 60000 }, x => { r.writeHead(x.statusCode || 502, { ...x.headers, connection: 'close' }); x.pipe(r); r.once('close', done); });
    up.on('timeout', () => up.destroy()); up.on('error', () => { if (!r.headersSent) r.statusCode = 503; r.end(); done(); }); q.pipe(up);
  });
  const leave = async () => {
    if (leaving) return; leaving = true;
    await new Promise<void>(r => { server.close(() => r()); setTimeout(r, 50); }); // the waiting ones stay connected, only the port is free now
    for (const until = Date.now() + 60e3; Date.now() < until && !await open(port, host);) await pause(60);
    await Promise.all(queue.map(pass)); end();
  };
  const take = () => { if (leaving) return; server.listen(port, host); };
  server.on('error', () => { const age = Date.now() - born; if (age > MAX) end(); else setTimeout(take, age < 15e3 ? 3 : 25); }); // the old program still has it
  onLeave(() => { void leave(); }); setTimeout(() => { void leave(); }, MAX).unref(); setTimeout(end, MAX + 90e3).unref(); born = Date.now(); take();
  return server;
}
// started twice removed from the dashboard, because PM2 ends everything below the program it restarts
export function callDoorman(port: number, host: string): void {
  if (!__filename.endsWith('.js')) return; // only the built server can start itself again
  try { spawn('sh', ['-c', `"$0" "$1" ${MARK} ${port} ${host} >/dev/null 2>&1 &`, process.execPath, __filename], { detached: true, stdio: 'ignore', env: { PATH: process.env.PATH, HOME: process.env.HOME } }).unref(); } catch { /* then visitors see the error page, as before */ }
}
// the new dashboard wants its port back
export async function dismissDoorman(port: number): Promise<void> {
  for (const p of (await allProcs()).values()) if (new RegExp(`^\\S+ \\S*doorman\\.js ${MARK} ${port} [\\da-fA-F.:]+$`).test(p.cmd)) try { process.kill(p.pid, 'SIGUSR2'); } catch { /* just left */ }
}
if (process.argv[2] === MARK) {
  const port = Number(process.argv[3]), host = process.argv[4];
  if (port > 0 && net.isIP(host)) runDoorman(port, host, fn => process.on('SIGUSR2', fn), () => process.exit(0)); else process.exit(1);
}
