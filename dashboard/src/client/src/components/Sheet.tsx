import React, { useEffect, useRef } from 'react';
import { XMarkIcon } from '@heroicons/react/24/outline';

// @group Sheet : a window over the page. On a phone it comes from below, on a laptop it stands in the middle. It is the browser's own
// <dialog>: the page behind cannot be reached with the keyboard, and Escape or the phone's back button closes the window, not the page.
interface Props { label: string; title?: React.ReactNode; onClose: () => void; onBack?: () => void; busy?: boolean; bare?: boolean; className?: string; children: React.ReactNode }
const Sheet: React.FC<Props> = ({ label, title, onClose, onBack, busy, bare, className = '', children }) => {
  const box = useRef<HTMLDialogElement>(null), over = useRef(false), show = () => { const d = box.current; if (!d || d.open) return; if (d.showModal) d.showModal(); else d.setAttribute('open', ''); };
  useEffect(() => {
    const d = box.current, before = document.activeElement as HTMLElement | null, page = document.documentElement, was = page.style.overflow; show(); page.style.overflow = 'hidden'; // the page behind stays where it is
    // on a phone the keyboard would jump over half of the window before anybody has read it
    if (window.matchMedia?.('(pointer: fine)').matches) d?.querySelector<HTMLElement>('[data-first], input:not([type="checkbox"], [type="radio"]), select, textarea')?.focus({ preventScroll: true });
    return () => { over.current = true; page.style.overflow = was; d?.close?.(); before?.focus?.({ preventScroll: true }); };
  }, []);
  const close = () => { if (!busy) onClose(); };
  return (
    <dialog ref={box} aria-label={label} dir="rtl" className={`sheet ${className}`} onCancel={e => { if (e.target !== box.current) return; e.preventDefault(); if (onBack) onBack(); else close(); }}
      onClose={e => { if (e.target !== box.current || over.current) return; if (busy) show(); else onClose(); }} onMouseDown={e => { if (e.target === box.current) close(); }}>
      {bare ? children : <div className="p-5 pb-6">
        <div className="flex items-start gap-3 mb-3"><h2 className="text-lg m-0 flex-1 min-w-0 break-words">{title ?? label}</h2><button type="button" aria-label="إغلاق" disabled={busy} className="btn-icon -me-2 -mt-1" onClick={close}><XMarkIcon /></button></div>
        {children}</div>}
    </dialog>
  );
};
export default Sheet;
