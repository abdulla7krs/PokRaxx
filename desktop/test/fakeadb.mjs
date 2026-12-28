// A stand-in for Android's cable service, with a phone behind it that is a real, clean Termux in a container. It speaks the same language on its
process.on('uncaughtException', e => console.log('!', e.message));
// socket, so the app cannot tell the difference. Orders on /tmp/pxadb.ctl:  none | seen | asks | ready | off   (what the cable shows)
import net from 'node:net'; import { spawn } from 'node:child_process'; import fs from 'node:fs';
const PORT = Number(process.env.PX_ADB_PORT || 5099), BOX = 'px-termux', CTL = '/tmp/pxadb.ctl', watchers = new Set(), live = new Set(); let state = 'none';
const list = () => (state === 'ready' ? 'PXTEST01 device product:sapphire model:Redmi_Note_13 device:sapphire transport_id:1\n' : state === 'asks' ? 'PXTEST01 unauthorized transport_id:1\n' : state === 'off' ? 'PXTEST01 offline transport_id:1\n' : '');
const hex = s => Buffer.concat([Buffer.from(Buffer.byteLength(s).toString(16).padStart(4, '0')), Buffer.from(s)]), tell = () => watchers.forEach(w => w.write(hex(list())));
fs.writeFileSync(CTL, 'none'); setInterval(() => { const s = fs.readFileSync(CTL, 'utf8').trim(); if (s !== state) { state = s; tell(); if (s === 'none') for (const c of live) c.destroy(); } }, 100);
const sh = (cmd, tty) => spawn('docker', ['exec', '-i', '-w', '/', '-u', '0', BOX, '/system/bin/env', '-i', 'PATH=/fake:/system/bin', 'HOME=/', '/system/bin/sh', '-c', cmd], { stdio: ['pipe', 'pipe', 'pipe'] });
net.createServer(s => {
  let buf = Buffer.alloc(0), mode = 'ask', want = null; s.on('error', () => undefined); const ok = () => s.write('OKAY'), fail = t => { s.write('FAIL'); s.write(hex(t)); s.end(); };
  const pull = n => { if (buf.length < n) return null; const b = buf.subarray(0, n); buf = buf.subarray(n); return b; };
  const serve = q => {
    if (q === 'host:track-devices-l') { ok(); s.write(hex(list())); watchers.add(s); s.on('close', () => watchers.delete(s)); mode = 'idle'; return; } if (q === 'host:kill') { ok(); s.end(); return; }
    if (q.startsWith('host:transport:')) { if (state !== 'ready') return fail('device not found'); ok(); live.add(s); s.on('close', () => live.delete(s)); return; }
    const f = /^host-serial:[^:]+:forward:tcp:(\d+);tcp:(\d+)$/.exec(q); if (f) { const srv = net.createServer(c => { const t = net.connect(Number(f[2]), '127.0.0.1'); t.on('error', () => c.destroy()); c.on('error', () => t.destroy()); c.pipe(t); t.pipe(c); }); srv.listen(Number(f[1]), '127.0.0.1', () => { ok(); ok(); if (f[1] === '0') s.write(hex(String(srv.address().port))); }); return; }
    if (q === 'sync:') { ok(); mode = 'sync'; return; }
    if (q.startsWith('shell,v2,raw:')) { ok(); mode = 'shell'; const p = sh(q.slice(13)), pk = (id, d) => { const h = Buffer.alloc(5); h[0] = id; h.writeUInt32LE(d.length, 1); if (!s.destroyed) s.write(Buffer.concat([h, d])); }; want = p; p.stdout.on('data', d => pk(1, d)); p.stderr.on('data', d => pk(2, d)); p.on('close', c => { pk(3, Buffer.from([c ?? 1])); s.end(); }); s.on('close', () => p.kill()); return; }
    if (q.startsWith('exec:')) { ok(); mode = 'idle'; const cmd = q.slice(5); if (cmd.startsWith('screenrecord')) { const f = process.env.PX_VIDEO; if (!f) { s.end(); return; } const p = spawn('ffmpeg', ['-loglevel', 'error', '-re', '-stream_loop', '-1', '-i', f, '-c', 'copy', '-f', 'h264', '-']); p.stdout.pipe(s); s.on('close', () => p.kill()); return; } const p = sh(cmd); p.stdout.pipe(s); s.on('close', () => p.kill()); return; }
    fail('unknown: ' + q);
  };
  const eat = () => { for (;;) {
    if (mode === 'ask') { if (buf.length < 4) return; const n = parseInt(buf.subarray(0, 4).toString(), 16); if (buf.length < 4 + n) return; buf = buf.subarray(4); serve(pull(n).toString()); continue; }
    if (mode === 'shell') { if (buf.length < 5) return; const id = buf[0], n = buf.readUInt32LE(1); if (buf.length < 5 + n) return; pull(5); const d = pull(n); if (id === 0) want.stdin.write(d); if (id === 3) want.stdin.end(); continue; }
    if (mode === 'sync') { if (buf.length < 8) return; const id = buf.subarray(0, 4).toString(), n = buf.readUInt32LE(4); if (id === 'SEND') { if (buf.length < 8 + n) return; pull(8); const [f] = pull(n).toString().split(','); want = { f, p: spawn('docker', ['exec', '-i', '-w', '/', '-u', '0', '-e', 'PATH=/fake:/system/bin', BOX, '/system/bin/sh', '-c', `cat > '${f}' && chmod 644 '${f}'`], { stdio: ['pipe', 'ignore', 'inherit'] }) }; s.on('close', () => want.p.stdin.destroy()); continue; } if (id === 'DATA') { if (buf.length < 8 + n) return; pull(8); if (!want.p.stdin.write(pull(n))) { s.pause(); want.p.stdin.once('drain', () => { s.resume(); eat(); }); return; } continue; } if (id === 'DONE') { pull(8); want.p.stdin.end(); want.p.on('close', () => { const h = Buffer.alloc(8); h.write('OKAY'); s.write(h); }); continue; } return fail('sync ' + id); }
    return; } };
  s.on('data', d => { buf = buf.length ? Buffer.concat([buf, d]) : d; eat(); });
}).listen(PORT, '127.0.0.1', () => console.log('cable service on', PORT));
