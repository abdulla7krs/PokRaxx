// @group FrontDoor : while a website restarts, its visitors wait a few seconds instead of getting an error page. The dashboard takes the
// website's local port the moment the old copy lets go of it, keeps whoever comes waiting, gives the port to the new copy when that
// one asks for it (handover.ts), and then passes everybody on. The same idea as doorman.ts for the dashboard's own portal.
import fs from 'fs';
import path from 'path';
import { runDoorman } from './doorman';
import { lexists, readOwn, writeOwn } from '../../utils/nofollow';
import { readStart, sitePort } from '../../utils/sandbox';

const APPS = process.env.EZPM2GUI_APPS_DIR || '/root/apps', HOMES = path.join(path.dirname(APPS), '.project-homes');
const RUNNER = process.env.EZRUN_SCRIPT || '/data/data/com.termux/files/home/bin/ezrun.sh';

// the ports a project's own settings name: PORT in its .env, a port in its start command, or the one it was given for a plain website
export function ownPorts(name: string): number[] {
  const out = new Set<number>(); let env = '';
  try { env = readOwn(path.join(APPS, name, '.env')); } catch { /* none */ }
  const p = +((env.match(/^\s*(?:export\s+)?PORT\s*=\s*['"]?(\d+)/m) || [])[1] || 0); if (p) out.add(p);
  for (const m of readStart(name).matchAll(/(?:--port[= ]|-p |http\.server )(\d{2,5})/g)) out.add(+m[1]);
  out.add(sitePort(name));
  return [...out].filter(x => x > 0 && x < 65536);
}
// Only for a Node program that is started in the usual way, because only that loads the helper; anything else would find its port
// taken and fall over. And only when the start script on the phone is new enough to load it.
export function canHold(name: string): boolean {
  const start = readStart(name).trim(), script = (start.match(/^npm (?:run )?(start|(?<=run )[\w:-]+)$/) || [])[1]; let cmd = start;
  if (script) { try { cmd = String(JSON.parse(readOwn(path.join(APPS, name, 'package.json'))).scripts?.[script] || ''); } catch { return false; } }
  if (!/^node\s+[^-\s]/.test(cmd.trim()) || /NODE_OPTIONS/.test(`${start} ${cmd}`)) return false;
  try { return fs.readFileSync(RUNNER, 'utf8').includes('.ez-door'); } catch { return false; }
}

export interface Door { port: number; free: () => boolean; expect: () => void; end: () => void }
export function holdDoor(name: string, port: number): Door {
  const mark = path.join(HOMES, name, '.tmp', '.ez-door'), ask = `${mark}.ask`, clear = () => { for (const f of [ask, mark]) try { fs.unlinkSync(f); } catch { /* not there */ } };
  let leave = () => { /* set at once */ }, free = false; clear();
  runDoorman(port, '127.0.0.1', fn => { leave = fn; }, () => { /* everybody is inside */ });
  // the port is free as soon as leave() has been called; taking the question away is the answer
  const letGo = () => { if (free) return; free = true; clearInterval(look); leave(); clear(); };
  const look = setInterval(() => { if (lexists(ask)) letGo(); }, 20);
  return { port, free: () => free, end: letGo, expect: () => { try { writeOwn(mark, String(port), 0o600); } catch { letGo(); } } }; // no place for the note: then as before
}
