import React, { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { getSocketUrl } from '../utils/socket-url';
import { ArrowPathIcon } from '@heroicons/react/24/outline';
import { getToken } from '../auth';

// @group ProjectTerminal : isolated shell for one project (server side: routes/terminal.ts -> ezterm.sh)
const ProjectTerminal: React.FC<{ name: string }> = ({ name }) => {
  const box = useRef<HTMLDivElement>(null); const term = useRef<Terminal | null>(null); const sock = useRef<Socket | null>(null); const fit = useRef<FitAddon | null>(null);
  const [state, setState] = useState<'connecting' | 'open' | 'closed'>('connecting'); const [gen, setGen] = useState(0); const [note, setNote] = useState('');
  useEffect(() => {
    const t = new Terminal({ cursorBlink: true, fontSize: 13, fontFamily: "'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace", theme: { background: '#060c0e', foreground: '#d2dedd', cursor: '#45d0e6', selectionBackground: '#2b5560' }, scrollback: 5000, convertEol: false });
    const f = new FitAddon(); t.loadAddon(f); t.open(box.current!); try { f.fit(); } catch { /* ignore */ }
    term.current = t; fit.current = f;
    const s = io(getSocketUrl(), { transports: ['websocket', 'polling'], reconnection: false, auth: (cb: (d: { token?: string }) => void) => cb({ token: getToken() || undefined }) });
    sock.current = s;
    s.on('connect', () => { setState('open'); setNote(''); s.emit('term:open', { name, cols: t.cols, rows: t.rows }); t.focus(); });
    s.on('connect_error', () => { setState('closed'); setNote('ما قدرت أتصل بالسيرفر'); });
    s.on('term:note', (text: string) => setNote(String(text))); // Arabic cannot be drawn properly inside the terminal itself
    s.on('term:data', (d: string) => t.write(d));
    s.on('term:exit', () => setState('closed'));
    s.on('disconnect', why => { setState('closed'); if (why !== 'io client disconnect') setNote(n => n || 'انقطع الاتصال، وانقفلت الجلسة. افتح جلسة جديدة.'); });
    const sub = t.onData(d => s.emit('term:input', d));
    return () => { sub.dispose(); s.emit('term:close'); s.disconnect(); t.dispose(); };
  }, [name, gen]);
  const send = (txt: string) => { sock.current?.emit('term:input', txt); term.current?.focus(); };
  const open = state === 'open';
  return (
    <section className="card" aria-label="الطرفية">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <span role="status" className={`chip ${open ? 'chip-ok' : state === 'connecting' ? 'chip-warn' : ''}`}><span className={`dot !w-2 !h-2 ${open ? 'dot-ok' : state === 'connecting' ? 'dot-warn' : ''}`} />{open ? 'مفتوحة' : state === 'connecting' ? 'تفتح…' : 'مقفولة'}</span>
        <div className="flex gap-1.5 overflow-x-auto max-w-full" dir="ltr">
          {['npm install', 'npm run deploy', 'ls -la', 'clear'].map(c => <button key={c} type="button" className="btn btn-sm font-code !font-normal" onClick={() => send(`${c}\r`)} disabled={!open}>{c}</button>)}
          <button type="button" className="btn btn-sm font-code !font-normal" title="يوقف البرنامج اللي شغّال في الطرفية" onClick={() => send('\x03')} disabled={!open}>Ctrl+C</button>
        </div>
        <button type="button" className="btn btn-sm ms-auto" onClick={() => { setState('connecting'); setNote(''); setGen(g => g + 1); }}><ArrowPathIcon />جلسة جديدة</button>
      </div>
      {note && <p className="note note-warn mt-0 mb-3">{note}</p>}
      <div dir="ltr" ref={box} className="h-[60vh] w-full rounded p-2 border border-line overflow-clip" style={{ background: '#060c0e' }} />
      <p className="hint m-0 mt-3">تشوف مجلد هذا المشروع بس. اللي تشغّله هنا ينقفل لما تطلع من الصفحة، وللتشغيل الدائم استخدم زر التشغيل فوق. وتنقفل لحالها بعد 30 دقيقة بدون استخدام.</p>
    </section>
  );
};
export default ProjectTerminal;
