import { useEffect, useState } from 'react';
import axios from 'axios';

// @group Have : what this server has beyond the basics. Pages that would be empty on it are left out of the menus, the search and the help.
// internet: its address from outside. key: that address opens with a fingerprint (set up by the PokRaxx app), otherwise with one Google account. guests: the address of the portal for other people.
// wa: a WhatsApp archive bot runs here
export interface Have { internet: string; cable: number; guests: string; key: boolean; wa: boolean }
const KEY = 'ezpm2_have';
let now: Have = { internet: '', cable: 3101, guests: '', key: false, wa: false, ...(() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } })() };
let asked: Promise<void> | null = null;
export function useHave(): Have {
  const [have, set] = useState(now);
  useEffect(() => {
    let here = true;
    asked = asked || axios.get('/api/system/doors').then(r => { now = { ...now, ...r.data }; try { localStorage.setItem(KEY, JSON.stringify(now)); } catch { /* storage closed */ } }).catch(() => { asked = null; });
    void asked.then(() => { if (here) set(now); });
    return () => { here = false; };
  }, []);
  return have;
}
export const shown = (have: Have) => (item: { path: string }): boolean => (item.path === '/wa-archive' ? have.wa : item.path === '/guests' ? !!have.guests : true);
