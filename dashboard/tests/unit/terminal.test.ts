// The project terminal: a clean start, notes outside the terminal, and no broken letters
import assert from 'assert';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'term-'));
fs.mkdirSync(path.join(dir, 'apps', 'demo'), { recursive: true }); fs.writeFileSync(path.join(dir, 'key'), 'x');
// a stand-in for ssh: prints what the sandbox prints, then echoes one Arabic line cut in the middle of a letter
fs.writeFileSync(path.join(dir, 'ssh'), `#!/bin/bash
printf "\\033[1;33mWarning:\\033[0;33m binding '--bind=/x/ezterm/proc:/proc' overlaps with an existing one at destination '/proc'.\\033[0m\\r\\n" >&2
sleep 0.2; printf '💻 طرفية معزولة لمشروع demo — تشوف ملفات هذا المشروع بس.\\r\\n'; sleep 0.2; printf '\\033[1;32mdemo\\033[0m:~$ '
while read -r l; do [ "$l" = bye ] && exit 0; printf '\\330'; sleep 0.2; printf '\\252\\331\\205 %s\\r\\ndemo:~$ ' "$l"; done
`, { mode: 0o755 });
process.env.EZPM2GUI_APPS_DIR = path.join(dir, 'apps'); process.env.EZTERM_KEY = path.join(dir, 'key'); process.env.PATH = `${dir}:${process.env.PATH}`;

async function main() {
  const { Server } = await import('socket.io'); const { io } = require(path.resolve(__dirname, '../../src/client/node_modules/socket.io-client')) as { io: any };
  const { setupTerminal, cleanStart } = await import('../../src/server/routes/terminal');
  assert.strictEqual(cleanStart("Warning: binding 'a' overlaps with an existing one at destination '/proc'.\r\nhello $ "), 'hello $ ');
  const srv = http.createServer(); const ios = new Server(srv); let denied = false;
  setupTerminal(ios, { allow: () => (denied ? 'انتهت صلاحيتك' : null) });
  await new Promise<void>(r => srv.listen(0, '127.0.0.1', () => r()));
  const s = io(`http://127.0.0.1:${(srv.address() as any).port}`, { transports: ['websocket'] });
  let text = '', exits = 0; const notes: string[] = [];
  s.on('term:data', (d: string) => { text += d; }); s.on('term:note', (n: string) => notes.push(n)); s.on('term:exit', () => { exits++; });
  const until = async (f: () => boolean, what: string) => { for (let i = 0; i < 100; i++) { if (f()) return; await new Promise(r => setTimeout(r, 50)); } assert.fail(`${what} — got ${JSON.stringify({ text, notes, exits })}`); };

  s.emit('term:open', { name: 'demo', cols: 80, rows: 24 }); await until(() => text.includes('$ '), 'prompt');
  assert.strictEqual(text, '\x1b[1;32mdemo\x1b[0m:~$ ', 'nothing but the prompt');
  s.emit('term:input', 'x\n'); await until(() => text.includes('x\r\n'), 'answer');
  assert.ok(text.includes('تم x'), `letters arrive whole: ${JSON.stringify(text)}`);
  s.emit('term:input', 'bye\n'); await until(() => exits === 1, 'end'); assert.deepStrictEqual(notes, ['انتهت الجلسة']);
  s.emit('term:open', { name: '../etc', cols: 80, rows: 24 }); await until(() => exits === 2, 'refused name'); assert.strictEqual(notes[1], 'اسم مشروع غير صالح');
  text = ''; s.emit('term:open', { name: 'demo', cols: 80, rows: 24 }); await until(() => text.includes('$ '), 'second session');
  denied = true; s.emit('term:input', 'x\n'); await until(() => exits === 3, 'access ended'); assert.strictEqual(notes[2], 'انتهت صلاحيتك');
  await new Promise(r => setTimeout(r, 500)); assert.strictEqual(notes.length, 3, 'one note for one ending');
  s.close(); ios.close(); fs.rmSync(dir, { recursive: true, force: true }); console.log('terminal: all tests passed');
}
main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
