import React, { useEffect, useRef, useState } from 'react';
import { L } from '../L';

// @group Ask : a question in the dashboard's own look instead of the browser's grey box.
//   if (await ask({ title: 'Delete it?', yes: 'Delete', danger: true })) ...      const name = await ask({ title: 'Name', value: '' })
export interface Question { title: string; text?: React.ReactNode; yes?: string; danger?: boolean; value?: string; label?: string; ltr?: boolean }
type Open = Question & { done: (answer: string | null) => void };
let open: ((q: Open) => void) | null = null;
// the answer: null = cancelled; the text typed in; or '' for a plain yes
export const ask = (q: Question): Promise<string | null> => new Promise(done => { if (open) open({ ...q, done }); else done(null); });
export const sure = async (q: Question): Promise<boolean> => (await ask(q)) !== null;

export const AskHost: React.FC = () => {
  const [q, setQ] = useState<Open | null>(null), [text, setText] = useState(''), box = useRef<HTMLDialogElement>(null), field = useRef<HTMLInputElement>(null);
  useEffect(() => { open = next => { setText(next.value ?? ''); setQ(next); }; return () => { open = null; }; }, []);
  useEffect(() => { const d = box.current; if (!d || !q) return; if (d.showModal) d.showModal(); else d.setAttribute('open', ''); field.current?.select(); }, [q]);
  if (!q) return null;
  const end = (answer: string | null) => { box.current?.close?.(); setQ(null); q.done(answer); };
  const typed = q.value !== undefined, empty = typed && !text.trim();
  return (
    <dialog ref={box} aria-labelledby="ask-title" onCancel={e => { e.preventDefault(); end(null); }} onClick={e => { if (e.target === box.current) end(null); }} className="ask-box">
      <form onSubmit={e => { e.preventDefault(); if (!empty) end(typed ? text.trim() : ''); }} className="p-5">
        <h2 id="ask-title" className="text-lg leading-snug m-0">{q.title}</h2>
        {q.text && <div className="mt-2 text-sm text-muted">{q.text}</div>}
        {typed && <label className="block mt-4">{q.label && <span className="label">{q.label}</span>}<input ref={field} autoFocus value={text} onChange={e => setText(e.target.value)} dir={q.ltr ? 'ltr' : undefined} className="w-full" autoCapitalize="off" autoCorrect="off" spellCheck={false} /></label>}
        <div className="flex gap-2 mt-5">
          <button type="submit" autoFocus={!typed && !q.danger} disabled={empty} className={`${q.danger ? 'btn-danger-solid' : 'btn-primary'} flex-1`}>{q.yes ?? L('OK')}</button>
          <button type="button" autoFocus={!typed && q.danger} onClick={() => end(null)} className="btn flex-1">{L('Cancel')}</button>
        </div>
      </form>
    </dialog>
  );
};
