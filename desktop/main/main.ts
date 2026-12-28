// The app: one window, and behind it the part that talks to the phone. The window can only ask for what is in the list of commands.
import { app, BrowserWindow, dialog, ipcMain, net, powerSaveBlocker, protocol, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Command, Lang, State } from '../shared';
import { Engine } from './engine';
import type { UsbSeen } from './usb';

const HOME = 'app://pokraxx', here = (...p: string[]) => path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', 'resources'), ...p);
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
if (!app.requestSingleInstanceLock()) app.quit();
app.setAppUserModelId('om.pokraxx.setup'); if (process.env.PX_DATA) app.setPath('userData', process.env.PX_DATA);

const SETTINGS = () => path.join(app.getPath('userData'), 'settings.json'); const settings = (): { lang?: Lang; made?: Record<string, string[]> } => { try { return JSON.parse(fs.readFileSync(SETTINGS(), 'utf8')); } catch { return {}; } };
const COMMANDS = new Set<Command['do']>(['lang', 'find', 'plan', 'skip', 'account', 'drop', 'drophost', 'dropold', 'take', 'prints', 'dropprint', 'nameprint', 'dashup', 'pause', 'newname', 'look', 'install', 'stop', 'again', 'link', 'unlink', 'finger', 'check', 'open', 'video']);
let win: BrowserWindow | null = null, engine: Engine | null = null, awake = -1, leaving = false;

app.whenReady().then(() => {
  const ui = path.join(__dirname, 'ui');
  protocol.handle('app', async q => { const u = new URL(q.url), f = path.normalize(path.join(ui, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname))); if (u.host !== 'pokraxx' || !f.startsWith(ui + path.sep)) return new Response('', { status: 404 }); try { return await net.fetch(pathToFileURL(f).toString()); } catch { return new Response('', { status: 404 }); } });
  // the window may see which phone is plugged in, and nothing else of this computer
  const ses = session.defaultSession; ses.setPermissionRequestHandler((_w, p, cb) => cb(p === 'clipboard-sanitized-write')); ses.setPermissionCheckHandler((_w, p, origin) => (p as string) === 'usb' && origin.startsWith(HOME)); ses.setDevicePermissionHandler(d => d.deviceType === 'usb' && d.origin.startsWith(HOME));
  const lang: Lang = settings().lang || ((app.getPreferredSystemLanguages()[0] || app.getLocale()).toLowerCase().startsWith('ar') ? 'ar' : 'en'), exe = process.platform === 'win32' ? 'adb.exe' : 'adb';
  engine = new Engine({ adb: process.env.PX_ADB || here('adb', exe), payload: process.env.PX_PAYLOAD || here('payload'), log: path.join(app.getPath('userData'), 'logs', 'pokraxx.log'), version: app.getVersion(), lang, os: process.platform, made: settings().made || {}, keep: made => { try { fs.writeFileSync(SETTINGS(), JSON.stringify({ ...settings(), made })); } catch { /* the account page still finds them */ } }, open: url => { if (/^(https:\/\/|http:\/\/localhost:\d+\/)/.test(url)) void shell.openExternal(url); } });
  win = new BrowserWindow({ width: 1240, height: 800, minWidth: 1040, minHeight: 680, show: false, backgroundColor: '#05100e', title: 'PokRaxx', titleBarStyle: 'hidden', ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 18, y: 18 } } : { titleBarOverlay: { color: '#00000000', symbolColor: '#f5e9d0', height: 52 } }), icon: here('icon.png'), webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false } });
  win.removeMenu(); win.once('ready-to-show', () => win?.show()); win.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); win.webContents.on('will-navigate', e => e.preventDefault()); win.webContents.on('will-attach-webview', e => e.preventDefault());
  const send = (what: string, v: unknown) => { if (win && !win.isDestroyed()) win.webContents.send(what, v); }; let pending = false;
  engine.on('state', (s: State) => { if (pending) return; pending = true; setImmediate(() => { pending = false; send('state', engine!.s); }); const busy = !!s.job?.on; if (busy && awake < 0) awake = powerSaveBlocker.start('prevent-app-suspension'); if (!busy && awake >= 0) { powerSaveBlocker.stop(awake); awake = -1; } if (win && !win.isDestroyed()) win.setProgressBar(busy ? s.job!.all : -1); });
  engine.on('lines', l => send('lines', l)); engine.on('video', c => send('video', c)); engine.on('lang', l => { try { fs.writeFileSync(SETTINGS(), JSON.stringify({ ...settings(), lang: l })); } catch { /* next time then */ } }); engine.on('showlog', () => shell.showItemInFolder(engine!.o.log)); engine.on('showlicences', () => void shell.openPath(here('licences', 'LICENCES.txt')));
  const mine = (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) => e.senderFrame?.url.startsWith(HOME + '/') === true;
  ipcMain.handle('state', e => (mine(e) ? engine!.s : null)); ipcMain.handle('act', (e, c: Command) => (mine(e) && c && typeof c === 'object' && COMMANDS.has(c.do) ? engine!.act(c) : { ok: false }));
  ipcMain.on('usb', (e, l: UsbSeen[]) => { if (mine(e) && Array.isArray(l)) engine!.seen(l.slice(0, 40).map(u => ({ vendor: Number(u.vendor) || 0, product: String(u.product || ''), maker: String(u.maker || ''), debug: u.debug === true }))); });
  win.on('close', e => { const s = engine!.s; if (leaving || !s.job?.on) return; e.preventDefault(); const ar = s.lang === 'ar', r = dialog.showMessageBoxSync(win!, { type: 'none', title: 'PokRaxx', message: ar ? 'التثبيت لم ينتهِ بعد' : 'The installation is not finished', detail: ar ? 'إذا أغلقت الآن يتوقف. يمكنك أن تكمل لاحقاً من المكان نفسه.' : 'Closing now stops it. You can go on later from the same place.', buttons: ar ? ['ابقَ', 'أغلق'] : ['Stay', 'Close'], defaultId: 0, cancelId: 0 }); if (r === 1) { leaving = true; void engine!.act({ do: 'stop' }); setTimeout(() => app.quit(), 600); } });
  void win.loadURL(`${HOME}/index.html`); engine.begin(); if (process.env.PX_SHOT) shots();
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } }); app.on('window-all-closed', () => app.quit()); app.on('will-quit', () => engine?.end());

// for the app's own test: a picture of the window every so often, and a line about where it is
function shots() { const dir = process.env.PX_SHOT!; fs.mkdirSync(dir, { recursive: true }); let n = 0; const go = async () => { try { const i = await win!.webContents.capturePage(); fs.writeFileSync(path.join(dir, `${String(n++).padStart(4, '0')}.jpg`), i.toJPEG(82)); } catch { /* the window is closing */ } if (win && !win.isDestroyed()) setTimeout(go, Number(process.env.PX_EVERY || 1000)); }; setTimeout(go, 800); }
