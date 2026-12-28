import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircleIcon, ExclamationCircleIcon, ExclamationTriangleIcon, InformationCircleIcon, XMarkIcon } from '@heroicons/react/24/outline';

// @group Types
export interface Notification { id: string; message: string; type: 'error' | 'warn' | 'success' | 'info' }
export interface StatusBarStatus { connected: boolean; processCount: number; onlineCount: number; activeServer: string }

const LOOK = {
  error: { icon: ExclamationCircleIcon, tone: 'text-bad' }, warn: { icon: ExclamationTriangleIcon, tone: 'text-warn' },
  success: { icon: CheckCircleIcon, tone: 'text-ok' }, info: { icon: InformationCircleIcon, tone: 'text-info' },
};
const Toast: React.FC<{ n: Notification; onDismiss: (id: string) => void; stay: boolean }> = ({ n, onDismiss, stay }) => {
  const { t } = useTranslation(), { icon: Icon, tone } = LOOK[n.type] ?? LOOK.info;
  useEffect(() => { if (stay) return; const gone = setTimeout(() => onDismiss(n.id), n.type === 'error' ? 15000 : 9000); return () => clearTimeout(gone); }, [n.id, n.type, onDismiss, stay]);
  return (
    <li className="flex items-start gap-2.5 bg-surface border border-line-strong rounded-lg px-4 py-3 text-sm" style={{ boxShadow: 'var(--shadow)' }}>
      <Icon className={`h-5 w-5 shrink-0 ${tone}`} aria-hidden="true" />
      <span className="flex-1 min-w-0 break-words">{n.message}</span>
      <button type="button" onClick={() => onDismiss(n.id)} aria-label={t('statusBar.dismiss')} className="keep -m-1 p-1 rounded text-subtle hover:text-ink"><XMarkIcon className="h-5 w-5" /></button>
    </li>
  );
};

// @group StatusBar : what the dashboard has to say, as short messages at the bottom. While the server cannot be reached, that message stays
const StatusBar: React.FC<{ notifications: Notification[]; onDismiss: (id: string) => void; status: StatusBarStatus }> = ({ notifications, onDismiss, status }) => (
  <ul className="ez-toasts fixed z-[60] start-3 end-3 sm:end-auto sm:w-[26rem] sm:start-4 space-y-2 m-0 p-0 list-none" aria-live="polite">
    {notifications.slice(-3).map(n => <Toast key={n.id} n={n} onDismiss={onDismiss} stay={n.type === 'warn' && !status.connected} />)}
  </ul>
);
export default StatusBar;
