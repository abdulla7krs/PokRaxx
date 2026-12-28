import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckIcon, ChevronDownIcon } from '@heroicons/react/24/outline';
import { RemoteConnection } from '../types/remote';
import { L } from '../L';

// @group ServerSwitcher : whose programs the pages show. It stands in the top bar only when there is a second server.
const ServerSwitcher: React.FC<{ activeServerId: string; connections: RemoteConnection[]; onSwitch: (serverId: string) => void }> = ({ activeServerId, connections, onSwitch }) => {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null), { t } = useTranslation(), local = activeServerId === 'local', now = connections.find(c => c.id === activeServerId);
  useEffect(() => {
    if (!open) return; const away = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', away); return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', away); };
  }, [open]);
  const row = (id: string, name: string, on: boolean, under?: string) => <li key={id}><button type="button" aria-current={activeServerId === id ? 'true' : undefined} onClick={() => { onSwitch(id); setOpen(false); }} className="keep w-full flex items-center gap-3 px-4 min-h-[3rem] text-start text-sm hover:bg-raise/60"><span className={`dot ${on ? 'dot-ok' : ''}`} /><span className="flex-1 min-w-0"><span className="block truncate font-medium text-ink">{name}</span>{under && <bdi className="block text-xs text-subtle truncate">{under}</bdi>}</span>{activeServerId === id && <CheckIcon className="h-5 w-5 text-accent" aria-hidden="true" />}</button></li>;
  return (
    <div ref={box} className="relative">
      <button type="button" aria-expanded={open} title={t('serverSwitcher.title')} onClick={() => setOpen(!open)} className={`btn btn-sm ${local ? '' : '!bg-accent/15 !border-accent/60 !text-accent'}`}><span className={`dot !w-2 !h-2 ${local || now?.connected ? 'dot-ok' : ''}`} /><span className="max-w-[7rem] truncate">{local ? t('serverSwitcher.local') : now?.name || L('Remote Server')}</span><ChevronDownIcon className={`transition-transform ${open ? 'rotate-180' : ''}`} /></button>
      {open && <ul className="absolute top-full mt-2 end-0 w-64 z-50 list-none m-0 p-0 py-1 rows bg-surface border border-line-strong rounded-lg overflow-hidden" style={{ boxShadow: 'var(--shadow)' }}>{row('local', t('serverSwitcher.local'), true)}{connections.map(c => row(c.id, c.name, c.connected, `${c.username}@${c.host}`))}</ul>}
    </div>
  );
};
export default ServerSwitcher;
