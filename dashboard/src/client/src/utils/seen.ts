// @group Seen : a small mark on «وش الجديد» until it was opened once in this version. No window in the way.
const KEY = 'ez-seen-version'; let current = '';
export const SEEN_EVENT = 'ez-seen';
export const setVersion = (v: string) => { current = v; };
export const isFresh = (): boolean => { if (!current) return false; try { return localStorage.getItem(KEY) !== current; } catch { return false; } };
export function markSeen(): void { if (current) try { localStorage.setItem(KEY, current); } catch { /* storage closed */ } window.dispatchEvent(new Event(SEEN_EVENT)); }
