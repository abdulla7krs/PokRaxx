import React from 'react';
import { size } from '../../L';

// @group Project : what the parts of the project page share. The guests' gate shows the same page with fewer rights
export const IS_GUEST = !!(window as any).__EZ_GUEST__;
export const PAPI = IS_GUEST ? '/api/guest/p' : '/api/projects';
export const CanCtx = React.createContext<(right: string) => boolean>(() => true);
export const errOf = (e: any): string => e?.response?.data?.error || e?.message || 'صار خطأ';
export type Tone = 'ok' | 'warn' | 'bad' | '';
export const STATE: Record<string, [string, Tone]> = {
  online: ['شغّال', 'ok'], stopped: ['موقوف', 'warn'], errored: ['متعطّل', 'bad'], launching: ['يشتغل…', 'warn'], stopping: ['يتوقف…', 'warn'], 'waiting restart': ['يرجع يشتغل…', 'warn'], 'not-running': ['ما يشتغل', ''],
};
export const bytes = (b: number | null | undefined) => (b == null ? '—' : size(b, b > 1073741824 ? 1 : 0));
export const memLimit = (m: string) => m.replace('M', ' ميجا').replace('G', ' جيجا');
export const LIMITS = ['128M', '256M', '384M', '512M', '768M', '1G'];
export function saveAs(data: Blob, name: string) { const u = URL.createObjectURL(data), a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 30000); }
export interface Said { text: string; tone: Tone }
export const good = (text: string): Said => ({ text, tone: 'ok' }), bad = (text: string): Said => ({ text, tone: 'bad' });
