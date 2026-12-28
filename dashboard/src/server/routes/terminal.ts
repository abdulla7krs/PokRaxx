// @group Terminal : per-project isolated shell over socket.io.
// The dashboard runs inside proot, so it cannot sandbox a shell itself. It SSHes to Termux (127.0.0.1:8022) with a
// dedicated key whose authorized_keys entry is restricted to a forced command (~/bin/ezterm.sh). That script starts a
// fresh `proot-distro login --isolated` where only this project's folder exists, /root is a per-project home and /proc is fake.
import fs from 'fs';
import path from 'path';
import { spawn, ChildProcess } from 'child_process';
import type { Server as SocketIOServer, Socket } from 'socket.io';

const APPS = process.env.EZPM2GUI_APPS_DIR || '/root/apps';
const NAME_RE = /^[a-z0-9][a-z0-9_-]{1,40}$/;
const KEY = process.env.EZTERM_KEY || '/root/.ezpm2gui/ezterm_key';
const TERMUX_USER = process.env.EZTERM_USER || 'u0_a355';
const IDLE_MS = 30 * 60 * 1000;
// What the sandbox prints before its first prompt: a warning about our own bind mounts, and an Arabic greeting. The terminal draws
// every letter in its own box from left to right, so Arabic comes out reversed in it; the page says it above the terminal instead.
export const cleanStart = (s: string) => s.replace(/[^\n]*overlaps with an existing one[^\n]*(\n|$)/g, '').replace(/[^\n]*طرفية معزولة لمشروع[^\n]*(\n|$)/g, '');
const atPrompt = (s: string) => /[$#] $/.test(s.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, ''));

export interface TermPolicy { allow?: (socket: Socket, name: string) => string | null; onOpen?: (socket: Socket, name: string) => void; }
export function setupTerminal(io: SocketIOServer, policy: TermPolicy = {}) {
  io.on('connection', (socket: Socket) => {
    let child: ChildProcess | null = null; let idle: NodeJS.Timeout | null = null; let cur = '';
    const note = (text: string) => socket.emit('term:note', text); // shown above the terminal
    const stop = (why?: string) => {
      if (idle) clearTimeout(idle); idle = null;
      if (child) { try { child.kill('SIGHUP'); } catch { /* ignore */ } child = null; if (why) note(why); socket.emit('term:exit'); }
    };
    const bump = () => { if (idle) clearTimeout(idle); idle = setTimeout(() => stop('انقفلت الطرفية بعد 30 دقيقة بدون استخدام'), IDLE_MS); };
    socket.on('term:open', (o: { name?: string; cols?: number; rows?: number }) => {
      stop();
      const name = String(o?.name || '');
      if (!NAME_RE.test(name) || !fs.existsSync(path.join(APPS, name))) { note('اسم مشروع غير صالح'); socket.emit('term:exit'); return; }
      const deny = policy.allow?.(socket, name); if (deny) { note(deny); socket.emit('term:exit'); return; }
      if (!fs.existsSync(KEY)) { note('مفتاح الطرفية غير موجود على السيرفر'); socket.emit('term:exit'); return; }
      const cols = Math.min(300, Math.max(20, Math.floor(Number(o?.cols) || 100))), rows = Math.min(120, Math.max(5, Math.floor(Number(o?.rows) || 30)));
      child = spawn('ssh', ['-tt', '-i', KEY, '-p', '8022', '-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=/dev/null', '-o', 'LogLevel=ERROR',
        '-o', 'BatchMode=yes', '-o', 'ServerAliveInterval=30', `${TERMUX_USER}@127.0.0.1`, `${name} ${cols} ${rows}`], { stdio: ['pipe', 'pipe', 'pipe'] });
      let start: string | null = ''; // everything up to the first prompt is held back for a moment and cleaned
      const begin = () => { if (start === null) return; const s = cleanStart(start); start = null; clearTimeout(held); if (s) socket.emit('term:data', s); };
      const held = setTimeout(begin, 6000);
      const out = (s: string) => { if (start === null) { socket.emit('term:data', s); return; } start += s; if (atPrompt(start)) begin(); };
      child.stdout?.setEncoding('utf8').on('data', out); child.stderr?.setEncoding('utf8').on('data', out);
      const mine = child;
      child.on('close', () => { begin(); if (child === mine) { child = null; note('انتهت الجلسة'); socket.emit('term:exit'); } });
      policy.onOpen?.(socket, name); cur = name;
      bump();
    });
    socket.on('term:input', (d: unknown) => { if (child && cur && policy.allow?.(socket, cur)) { stop('انتهت صلاحيتك'); return; } if (child && typeof d === 'string' && d.length < 65536) { child.stdin?.write(d); bump(); } });
    socket.on('term:close', () => stop());
    socket.on('disconnect', () => stop());
  });
}
