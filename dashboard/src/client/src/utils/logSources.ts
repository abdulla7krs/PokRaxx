import axios from 'axios';
import { stripAnsi } from './ansi';
import { saveAs } from '../components/project/shared';

// @group LogSources : where a program's log comes from: this phone, one of its projects (also for guests), or another server
export type Kind = 'out' | 'err';
export interface Tail { text: string; to?: number; fresh: boolean }
export interface OldFile { name: string; type: Kind; size: number; modified: number; current: boolean }
export interface LogSource {
  key: string; name: string; every: number;
  tail: (kind: Kind, from?: number) => Promise<Tail>;
  download?: (kind: Kind) => Promise<void>;
  clear?: () => Promise<void>;
  files?: { list: () => Promise<OldFile[]>; read: (f: OldFile) => Promise<{ text: string; shown: number; total: number }>; save: (f: OldFile) => Promise<void> };
  target?: { processId: number; connectionId?: string }; // for the AI helper
}
const get = async (url: string) => (await axios.get(url)).data, file = async (url: string, name: string) => saveAs((await axios.get(url, { responseType: 'blob' })).data, name), e = encodeURIComponent;
const bit = (url: (k: Kind) => string) => async (kind: Kind, from?: number): Promise<Tail> => { const r = await get(`${url(kind)}${from === undefined ? '' : `${url(kind).includes('?') ? '&' : '?'}from=${from}`}`); return { ...r, text: stripAnsi(r.text) }; };

export const localLogs = (id: number, name: string): LogSource => ({
  key: `local:${id}`, name, every: 1500, tail: bit(k => `/api/logs/${id}/${k}/tail`), download: k => file(`/api/logs/${id}/${k}/download`, `${name}-${k}.log`), target: { processId: id },
  files: { list: async () => (await get(`/api/log-files/${id}`)).files, read: f => get(`/api/log-files/${id}/${e(f.name)}?lines=2000`), save: f => file(`/api/log-files/${id}/${e(f.name)}/download`, f.name.replace(/\.gz$/, '')) },
});
export const projectLogs = (api: string, name: string, canClear: boolean, id?: number): LogSource => ({
  key: `project:${name}`, name, every: 1500, tail: bit(k => `${api}/${name}/logs/tail?type=${k}`), clear: canClear ? async () => { await axios.post(`${api}/${name}/logs/clear`); } : undefined,
  ...(id === undefined ? {} : { download: (k: Kind) => file(`/api/logs/${id}/${k}/download`, `${name}-${k}.log`), files: localLogs(id, name).files, target: { processId: id } }),
});
// another server is asked over SSH for its last lines; it cannot say what is new
export const remoteLogs = (server: string, id: number, name: string): LogSource => {
  const base = `/api/remote/${server}`;
  return {
    key: `${server}:${id}`, name, every: 5000, tail: async k => ({ text: stripAnsi(((await get(`${base}/logs/${id}/${k}?lines=1000`)).logs || []).join('\n')), fresh: true }), download: k => file(`${base}/logs/${id}/${k}/download`, `${name}-${k}.log`), target: { processId: id, connectionId: server },
    files: { list: async () => (await get(`${base}/log-files/${id}`)).files, read: f => get(`${base}/log-files/${id}/${e(f.name)}?lines=2000`), save: f => file(`${base}/log-files/${id}/${e(f.name)}/download`, f.name.replace(/\.gz$/, '')) },
  };
};
