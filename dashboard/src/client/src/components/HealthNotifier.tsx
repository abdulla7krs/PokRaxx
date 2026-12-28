import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ExclamationTriangleIcon, FireIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { isNote, useAlerts } from '../utils/useAlerts';

// @group HealthNotifier : alerts reach the owner wherever they are in the dashboard:
//  - a strip on top of every page while something is wrong (a problem nobody sees can run for hours)
//  - a system notification for every new alert, when notifications are allowed (PWA-safe)
const KEY = 'ph_notified';
const read = (): number[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const show = async (title: string, body: string, tag: string) => {
  try { const reg = await navigator.serviceWorker?.getRegistration(); if (reg) return void await reg.showNotification(title, { body, tag, icon: '/logo192.png' }); new Notification(title, { body, tag }); } catch { /* not allowed */ }
};
export default function HealthNotifier() {
  const { alerts, active, loaded } = useAlerts(), seen = useRef<Set<number>>(new Set(read())), [hidden, setHidden] = useState<number[]>([]), here = useLocation().pathname === '/monitoring';
  useEffect(() => {
    if (!loaded) return;
    const first = seen.current.size === 0, allowed = 'Notification' in window && Notification.permission === 'granted';
    for (const a of alerts) {
      if (seen.current.has(a.t)) continue; seen.current.add(a.t);
      if (!first && allowed && (!a.resolved || (isNote(a) && (a.level !== 'info' || a.key === 'guest')))) void show('سيرفر الجوال', a.msg, a.key);
    }
    try { localStorage.setItem(KEY, JSON.stringify([...seen.current].slice(-300))); } catch { /* storage full or closed */ }
  }, [alerts, loaded]);
  const list = active.filter(a => !hidden.includes(a.t));
  if (!list.length || here) return null; // that page shows them itself
  const crit = list.some(a => a.level === 'crit'), Icon = crit ? FireIcon : ExclamationTriangleIcon;
  return (
    <div dir="rtl" role="alert" className={`flex items-start gap-3 rounded-lg px-4 py-3 mb-4 text-sm font-medium ${crit ? 'bg-bad/15 text-bad' : 'bg-warn/15 text-warn'}`}>
      <Icon className="h-5 w-5 shrink-0 mt-px" aria-hidden="true" />
      <div className="flex-1 min-w-0 space-y-0.5">{list.slice(0, 3).map(a => <div key={a.t}>{a.msg}</div>)}{list.length > 3 && <div className="text-xs">و{list.length - 3} غيرها</div>}</div>
      <Link to="/monitoring" className="keep underline underline-offset-4 whitespace-nowrap text-inherit">التفاصيل</Link>
      <button type="button" onClick={() => setHidden(h => [...h, ...list.map(a => a.t)])} aria-label="إخفاء التنبيه" className="keep -m-1 p-1 rounded opacity-80 hover:opacity-100"><XMarkIcon className="h-5 w-5" /></button>
    </div>
  );
}
