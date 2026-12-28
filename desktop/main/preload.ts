// The only bridge between the window and the part behind it.
import { contextBridge, ipcRenderer } from 'electron';
const on = (what: string) => (cb: (v: any) => void) => { const f = (_e: unknown, v: any) => cb(v); ipcRenderer.on(what, f); return () => { ipcRenderer.off(what, f); }; };
contextBridge.exposeInMainWorld('pokraxx', { state: () => ipcRenderer.invoke('state'), act: (c: unknown) => ipcRenderer.invoke('act', c), on: on('state'), video: on('video'), lines: on('lines'), usb: (l: unknown) => ipcRenderer.send('usb', l) });
