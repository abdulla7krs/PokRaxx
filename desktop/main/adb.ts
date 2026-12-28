// Talks to the phone over the cable, through Android's own service (adb). Only the service itself is a separate program; everything else goes
// over its socket: no black windows, exact progress, and one answer per question.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';

export interface Device { serial: string; state: string; model: string }
export class CableError extends Error { constructor(m: string) { super(m); this.name = 'CableError'; } }
const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

export class Adb {
  serial = ''; private tracker: net.Socket | null = null; private ended = false; private mine = false;
  constructor(private bin: string, private port = Number(process.env.PX_ADB_PORT || 5037)) {}

  start(): Promise<void> { this.mine = true; return new Promise(r => { const p = spawn(this.bin, ['-P', String(this.port), 'start-server'], { stdio: 'ignore', windowsHide: true, detached: true }); const t = setTimeout(r, 15000); const end = () => { clearTimeout(t); r(); }; p.on('error', end); p.on('exit', end); }); }
  private connect(): Promise<net.Socket> { return new Promise((ok, no) => { const s = net.connect(this.port, '127.0.0.1'); s.setNoDelay(true); s.once('connect', () => { s.off('error', no); ok(s); }); s.once('error', no); }); }
  // one request to the service; the socket is then the connection to whatever was asked for
  private async ask(s: net.Socket, what: string): Promise<void> {
    const b = Buffer.from(what); s.write(b.length.toString(16).padStart(4, '0')); s.write(b); const a = (await this.read(s, 4)).toString(); if (a === 'OKAY') return;
    const n = parseInt((await this.read(s, 4)).toString(), 16) || 0, why = n ? (await this.read(s, n)).toString() : a; s.destroy(); throw new CableError(why);
  }
  private read(s: net.Socket, n: number): Promise<Buffer> { // eslint-disable-line
    return new Promise((ok, no) => {
      const look = () => { const b = s.read(n) as Buffer | null; if (b && b.length === n) { off(); ok(b); } else if (b) s.unshift(b); }; const end = () => { off(); no(new CableError('the connection ended')); }, off = () => { s.off('readable', look); s.off('end', end); s.off('close', end); s.off('error', end); }; s.on('readable', look); s.on('end', end); s.on('close', end); s.on('error', end); look();
    });
  }
  async open(service: string): Promise<net.Socket> { let s: net.Socket; try { s = await this.connect(); } catch { await this.start(); s = await this.connect(); } await this.ask(s, `host:transport:${this.serial}`); await this.ask(s, service); return s; }

  // follows which phones are there, for as long as the app runs
  track(cb: (d: Device[]) => void): void {
    const again = () => { if (!this.ended) setTimeout(() => this.track(cb), 1200); };
    void (async () => {
      try {
        let s: net.Socket; try { s = await this.connect(); } catch { await this.start(); s = await this.connect(); } this.tracker = s; await this.ask(s, 'host:track-devices-l');
        for (;;) { const n = parseInt((await this.read(s, 4)).toString(), 16), t = n ? (await this.read(s, n)).toString() : ''; cb(t.split('\n').filter(Boolean).map(l => { const m = /^(\S+)\s+(.*?)(?:\s+(?:usb:|product:|transport_id:|model:)|$)/.exec(l); return { serial: m?.[1] || '', state: (m?.[2] || '').replace(/\s.*$/, ''), model: (/model:(\S+)/.exec(l)?.[1] || '').replace(/_/g, ' ') }; }).filter(d => !/^emulator-/.test(d.serial) || process.env.PX_TRY)); }
      } catch { cb([]); again(); }
    })();
  }

  // runs something on the phone. Lines arrive while it runs; the answer comes at the end
  async run(cmd: string, o: { line?: (l: string) => void; timeout?: number; input?: string; stop?: (f: () => void) => void } = {}): Promise<{ code: number; out: string }> {
    const s = await this.open(`shell,v2,raw:${cmd}`); let out = '', rest = '', code = -1, buf: Buffer = Buffer.alloc(0), ended = false; const put = (id: number, d: Buffer) => { const h = Buffer.alloc(5); h[0] = id; h.writeUInt32LE(d.length, 1); s.write(Buffer.concat([h, d])); };
    if (o.input !== undefined) put(0, Buffer.from(o.input)); put(3, Buffer.alloc(0));
    return new Promise((ok, no) => {
      const t = o.timeout ? setTimeout(() => { s.destroy(); no(new CableError('no answer in time')); }, o.timeout) : null; o.stop?.(() => { code = 130; s.destroy(); });
      const end = () => { if (ended) return; ended = true; if (t) clearTimeout(t); if (rest && o.line) o.line(rest); if (code === -1) no(new CableError('the cable came off')); else ok({ code, out: out.trimEnd() }); };
      s.on('data', (d: Buffer) => {
        buf = buf.length ? Buffer.concat([buf, d]) : d; while (buf.length >= 5) { const n = buf.readUInt32LE(1); if (buf.length < 5 + n) break; const id = buf[0], x = buf.subarray(5, 5 + n); buf = buf.subarray(5 + n); if (id === 3) code = x[0]; else if (id === 1 || id === 2) { const text = x.toString('utf8').replace(/\r/g, ''); if (out.length < 4e6) out += text; if (o.line) { rest += text; const l = rest.split('\n'); rest = l.pop()!; l.forEach(o.line); } } }
      }); s.on('end', end); s.on('close', end); s.on('error', () => { /* close follows */ });
    });
  }
  async text(cmd: string, timeout = 20000): Promise<string> { return (await this.run(cmd, { timeout })).out; }
  // inside Termux, as Termux itself. Works because the official GitHub build lets the cable in
  inTermux(cmd: string): string { return `run-as com.termux ${cmd}`; }

  async push(local: string, remote: string, mode: number, moved: (n: number) => void, stop?: () => boolean): Promise<void> {
    const s = await this.open('sync:'), size = fs.statSync(local).size, head = Buffer.from(`${remote},${mode | 0o100000}`), h = Buffer.alloc(8); h.write('SEND'); h.writeUInt32LE(head.length, 4); s.write(Buffer.concat([h, head])); let sent = 0; const f = fs.createReadStream(local, { highWaterMark: 64 * 1024 }); let broke: Error | null = null; s.on('error', e => { broke = e; }); s.on('close', () => { broke ||= new Error('closed'); });
    for await (const c of f) { if (stop?.()) { s.destroy(); throw new CableError('stopped'); } if (broke) throw new CableError('the cable came off'); const d = Buffer.alloc(8); d.write('DATA'); d.writeUInt32LE((c as Buffer).length, 4); s.write(d); if (!s.write(c as Buffer)) await new Promise<void>(r => { const go = () => { s.off('drain', go); s.off('close', go); r(); }; s.on('drain', go); s.on('close', go); }); sent += (c as Buffer).length; moved((c as Buffer).length); }
    if (broke) throw new CableError('the cable came off'); const d = Buffer.alloc(8); d.write('DONE'); d.writeUInt32LE(Math.floor(Date.now() / 1000), 4); s.write(d); const a = await this.read(s, 8); if (a.subarray(0, 4).toString() !== 'OKAY') { const n = a.readUInt32LE(4); throw new Error((await this.read(s, n)).toString()); } s.destroy(); if (sent !== size) throw new Error('the file changed while it was sent');
  }
  // a port of the phone, reachable on this computer only
  async forward(remote: number, want = 0): Promise<number> { const s = await this.connect(); await this.ask(s, `host-serial:${this.serial}:forward:tcp:${want};tcp:${remote}`); await this.read(s, 4).catch(() => Buffer.alloc(0)); if (want) { s.destroy(); return want; } const n = parseInt((await this.read(s, 4)).toString(), 16), p = Number((await this.read(s, n)).toString()); s.destroy(); return p; }
  async raw(cmd: string): Promise<net.Socket> { return this.open(`exec:${cmd}`); }
  // the service was started by this app, so it goes with it: otherwise it would hold on to the phone, and to its own file
  end(): void { this.ended = true; this.tracker?.destroy(); if (this.mine) { const s = net.connect(this.port, '127.0.0.1', () => { s.end('0009host:kill'); }); s.on('error', () => undefined); } }
  static quote = q;
}
