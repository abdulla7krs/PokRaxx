import React, { useEffect, useState } from 'react';
import { BackspaceIcon, EyeIcon, EyeSlashIcon } from '@heroicons/react/24/outline';
import { setToken } from '../auth';
import { L, Lserver } from '../L';
import { NAME, OWNER, SITE, YEAR } from '../brand';

// @group PasswordGate : the door inside the house. From the internet it stands behind the Google sign-in and the fingerprint; on the
// cable it is the only one. The four digits, when there are some, only count on the cable.
const DIGITS = 4;
const PasswordGate: React.FC<{ onUnlock: () => void; pinSet: boolean; passwordSet: boolean }> = ({ onUnlock, pinSet, passwordSet }) => {
  const [mode, setMode] = useState<'pin' | 'password'>(pinSet ? 'pin' : 'password'), [pin, setPin] = useState(''), [password, setPassword] = useState(''), [show, setShow] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const open = async (url: string, body: object) => {
    setBusy(true); setErr('');
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), j = await r.json();
      if (j.success) { if (j.token) setToken(j.token); onUnlock(); return; }
      setErr(Lserver(j.error) || L('That is not right.'));
    } catch { setErr(L('The server does not answer. Try again in a moment.')); }
    setBusy(false); setPin(''); setPassword('');
  };
  const digit = (d: string) => { if (busy || pin.length >= DIGITS) return; const next = pin + d; setPin(next); setErr(''); if (next.length === DIGITS) void open('/api/auth/pin/verify', { pin: next }); };
  useEffect(() => {
    if (mode !== 'pin') return; const key = (e: KeyboardEvent) => { if (/^\d$/.test(e.key)) digit(e.key); else if (e.key === 'Backspace') setPin(p => p.slice(0, -1)); };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  });
  return (
    <main className="min-h-screen flex items-center justify-center bg-page px-5 py-10">
      <div className="w-full max-w-xs">
        <img src={`${process.env.PUBLIC_URL}/logo192.svg`} alt="" className="h-16 w-16 mx-auto" />
        <h1 className="text-3xl text-center m-0 mt-4"><bdi>{NAME}</bdi></h1>
        {mode === 'pin' ? <div className="mt-7">
          <p className="m-0 text-center text-sm text-muted">{L('Enter your four digits')}</p>
          <div className="flex justify-center gap-4 my-5" aria-label={L('{0} of 4 digits', pin.length)}>{Array.from({ length: DIGITS }, (_, i) => <span key={i} className={`h-3.5 w-3.5 rounded-full ${i < pin.length ? 'bg-accent' : 'bg-line-strong'}`} />)}</div>
          <div className="grid grid-cols-3 gap-2.5" dir="ltr">{['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => <button key={d} type="button" disabled={busy} onClick={() => digit(d)} className="fig h-14 rounded-lg bg-surface border border-line text-xl hover:bg-raise">{d}</button>)}
            <span /><button type="button" disabled={busy} onClick={() => digit('0')} className="fig h-14 rounded-lg bg-surface border border-line text-xl hover:bg-raise">0</button>
            <button type="button" aria-label={L('Delete the last digit')} disabled={!pin} onClick={() => setPin(p => p.slice(0, -1))} className="h-14 flex items-center justify-center text-subtle disabled:opacity-30"><BackspaceIcon className="h-6 w-6" /></button></div>
        </div> : <form className="mt-7" onSubmit={e => { e.preventDefault(); if (password) void open('/api/auth/verify', { password }); }}>
          <input type="text" name="username" autoComplete="username" defaultValue="dashboard" className="hidden" aria-hidden="true" tabIndex={-1} readOnly />
          <label className="block"><span className="label">{L('Password')}</span>
            <span className="relative block"><input type={show ? 'text' : 'password'} name="password" autoComplete="current-password" autoFocus dir="ltr" value={password} onChange={e => setPassword(e.target.value)} className="w-full !pe-11 min-h-[2.75rem]" />
              <button type="button" aria-label={show ? L('Hide the password') : L('Show the password')} onClick={() => setShow(!show)} className="absolute end-1 top-1/2 -translate-y-1/2 btn-icon">{show ? <EyeSlashIcon /> : <EyeIcon />}</button></span></label>
          <button type="submit" disabled={busy || !password} className="btn-primary w-full mt-4">{busy ? L('One moment…') : L('Open')}</button>
        </form>}
        {err && <p role="alert" className="note note-bad mt-4 text-center">{err}</p>}
        {pinSet && passwordSet && <button type="button" className="keep block mx-auto mt-5 text-sm text-accent underline underline-offset-4" onClick={() => { setMode(mode === 'pin' ? 'password' : 'pin'); setErr(''); setPin(''); }}>{mode === 'pin' ? L('Use the password') : L('Use the four digits')}</button>}
        <p className="m-0 mt-10 text-center text-xs text-faint">© {YEAR} {OWNER}، <a href={SITE.url} target="_blank" rel="noreferrer" className="text-inherit underline underline-offset-4"><bdi dir="ltr">{SITE.name}</bdi></a></p>
      </div>
    </main>
  );
};
export default PasswordGate;
