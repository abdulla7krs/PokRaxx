import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckIcon, ComputerDesktopIcon, MoonIcon, SunIcon } from '@heroicons/react/24/outline';
import PageHeader from './PageHeader';
import { sure } from './Ask';
import { clearToken, lock, notifyAuthConfigChanged, setToken, withAuthSessionChange } from '../auth';
import { ACCENT_STORAGE_KEY, AccentColor, accentHex, getLook, getTextSize, getThemePreference, lookIsDark, normalizeAccentColor, setLook, TEXT_SIZE_KEY, THEME_STORAGE_KEY } from '../utils/theme';
import { duration, L, Lserver } from '../L';
import { NAME, OWNER, SITE, YEAR } from '../brand';
import { bad, good, Said } from './project/shared';

// @group Settings : only what really changes something. How it looks is kept on this device, the password on the server.
const pick = (on: boolean) => `btn ${on ? '!bg-accent/15 !border-accent/60 !text-accent' : ''}`;
const Row: React.FC<{ title: string; hint?: string; children: React.ReactNode }> = ({ title, hint, children }) => <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-4"><div className="min-w-0 flex-1 basis-56"><h3 className="text-sm font-semibold m-0">{title}</h3>{hint && <p className="hint m-0">{hint}</p>}</div>{children}</div>;
const send = async (url: string, method: string, body: object) => { const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return r.json(); };

const COLOURS: [AccentColor, string][] = [['blue', L('Blue')], ['green', L('Green')], ['purple', L('Purple')], ['orange', L('Orange')]];
const LookCard: React.FC = () => {
  const [, again] = useState(0), set = (key: string, value: string) => { setLook(key, value); again(n => n + 1); }, look = getLook(), size = getTextSize(), colour = normalizeAccentColor(localStorage.getItem(ACCENT_STORAGE_KEY));
  return (
    <section className="card !py-1 rows" id="look" aria-label={L('Look')}>
      <Row title={L('Look')} hint={L('On this device only.')}><div className="flex flex-wrap gap-2">{([['auto', L('Like the device'), ComputerDesktopIcon], ['dark', L('Dark'), MoonIcon], ['light', L('Light'), SunIcon]] as const).map(([k, l, I]) => <button key={k} type="button" aria-pressed={look === k} className={pick(look === k)} onClick={() => set(THEME_STORAGE_KEY, k)}><I />{l}</button>)}</div></Row>
      <Row title={L('Highlight colour')}><div className="flex gap-3">{COLOURS.map(([k, l]) => <button key={k} type="button" aria-pressed={colour === k} aria-label={l} title={l} onClick={() => set(ACCENT_STORAGE_KEY, k)} className={`keep h-11 w-11 rounded-full flex items-center justify-center border-2 ${colour === k ? 'border-ink' : 'border-transparent'}`}><span className="h-8 w-8 rounded-full flex items-center justify-center text-page" style={{ background: accentHex(k, getThemePreference(lookIsDark(look))) }}>{colour === k && <CheckIcon className="h-5 w-5" strokeWidth={3} aria-hidden="true" />}</span></button>)}</div></Row>
      <Row title={L('Size of the writing')}><div className="flex gap-2">{([['normal', L('Normal')], ['large', L('Large')], ['larger', L('Very large')]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={size === k} className={pick(size === k)} onClick={() => set(TEXT_SIZE_KEY, k)}>{l}</button>)}</div></Row>
    </section>
  );
};

interface Auth { passwordSet: boolean; pinSet: boolean; autoLockMinutes: number; canRemove?: boolean; viaInternet?: boolean }
type At = 'load' | 'password' | 'lock' | 'pin' | 'pinOff' | 'off'; // the answer stands right under the button that was pressed
const Security: React.FC = () => {
  const [a, setA] = useState<Auth | null>(null), [f, setF] = useState({ now: '', next: '', again: '', pin: '', pinAgain: '', key: '' }), [msg, setMsg] = useState<(Said & { at: At }) | null>(null), [busy, setBusy] = useState(false), set = (x: Partial<typeof f>) => setF(o => ({ ...o, ...x }));
  const load = useCallback(() => fetch('/api/auth/status').then(r => r.json()).then((j: Auth) => setA(j)).catch(() => setMsg({ at: 'load', ...bad(L('The server does not answer. Try again in a moment.')) })), []);
  useEffect(() => { void load(); }, [load]);
  const say = (at: At, m: Said) => setMsg({ at, ...m }), said = (at: At) => (msg?.at === at ? <p role="status" className={`note mt-4 note-${msg.tone}`}>{msg.text}</p> : null);
  const run = async (at: At, f2: () => Promise<any>, done: string, then: (j: any) => void) => { setBusy(true); setMsg(null); try { const j = await f2(); if (j.success) { then(j); say(at, good(done)); } else say(at, bad(Lserver(j.error) || L('That did not work.'))); } catch { say(at, bad(L('The server does not answer. Try again in a moment.'))); } setBusy(false); };
  const told = (x: Auth) => { setA(x); notifyAuthConfigChanged({ passwordSet: x.passwordSet, pinSet: x.pinSet, autoLockMinutes: x.autoLockMinutes }); };
  const change = (e: React.FormEvent) => {
    e.preventDefault(); if (f.next.length < 8) { say('password', bad(L('At least 8 characters.'))); return; } if (f.next !== f.again) { say('password', bad(L('The two are not the same.'))); return; }
    // the new token is taken before failures of requests that were on their way are looked at
    void run('password', () => withAuthSessionChange(async () => { const j = await send('/api/auth/set', 'POST', { password: f.next, ...(a!.passwordSet ? { currentPassword: f.now } : {}) }); if (j.success && j.token) setToken(j.token); return j; }), a!.passwordSet ? L('The password is changed. Every other device has to sign in again.') : L('The dashboard now asks for the password.'), () => { set({ now: '', next: '', again: '' }); told({ ...a!, passwordSet: true }); void load(); });
  };
  if (!a) return <p className="note">{msg?.text ?? L('One moment…')}</p>;
  const field = (label: string, key: keyof typeof f, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => <label className="block"><span className="label">{label}</span><input type="password" dir="ltr" required className="w-full" value={f[key]} onChange={e => set({ [key]: e.target.value })} {...more} /></label>;
  return (
    <section className="card" id="security" aria-labelledby="h-sec">
      <div className="card-head"><h2 id="h-sec" className="card-title flex-1">{L('Sign-in')}</h2><span className={`chip ${a.passwordSet ? 'chip-ok' : 'chip-bad'}`}>{a.passwordSet ? L('Protected by a password') : L('No password')}</span></div>
      {!a.passwordSet && <p className="note note-warn mb-4">{L('Whoever reaches this page can do everything. Set a password first.')}</p>}
      <form noValidate className="grid sm:grid-cols-3 gap-4 items-end" onSubmit={change}>
        <input type="text" name="username" autoComplete="username" defaultValue="dashboard" className="hidden" aria-hidden="true" tabIndex={-1} readOnly />
        {a.passwordSet && field(L('Password now'), 'now', { autoComplete: 'current-password' })}{field(L('New password'), 'next', { autoComplete: 'new-password', minLength: 8 })}{field(L('New password once more'), 'again', { autoComplete: 'new-password' })}
        <div className="sm:col-span-3"><button type="submit" className="btn-primary" disabled={busy}>{a.passwordSet ? L('Change the password') : L('Switch the password on')}</button></div>
      </form>
      {said('password')}{!a.passwordSet && said('off')}
      {a.passwordSet && <div className="rows mt-5 border-t border-line">
        <Row title={L('Lock by itself')} hint={L('When nobody touches the dashboard.')}><select aria-label={L('Lock by itself')} value={a.autoLockMinutes} disabled={busy} onChange={e => { const m = +e.target.value; void run('lock', () => send('/api/auth/settings', 'PATCH', { autoLockMinutes: m }), m ? L('It locks after {0}.', duration(m * 60)) : L('It does not lock by itself any more.'), j => told({ ...a, autoLockMinutes: j.autoLockMinutes })); }}><option value={0}>{L('Never')}</option>{[...new Set([5, 10, 15, 30, 60, ...(a.autoLockMinutes ? [a.autoLockMinutes] : [])])].sort((x, y) => x - y).map(m => <option key={m} value={m}>{L('After {0}', duration(m * 60))}</option>)}</select>{msg?.at === 'lock' && <div className="basis-full [&>p]:mt-0">{said('lock')}</div>}</Row>
        {!a.viaInternet && <details className="py-4"><summary className="cursor-pointer text-sm font-semibold">{L('Four digits instead of the password')} <span className="font-normal text-subtle">{a.pinSet ? L('(on)') : L('(off)')}</span></summary>
          <p className="hint m-0 mt-2">{L('Quicker, and only on the cable. From the internet the password is always asked for.')}</p>
          <form noValidate className="grid sm:grid-cols-3 gap-4 items-end mt-3" onSubmit={e => { e.preventDefault(); if (!/^\d{4}$/.test(f.pin)) { say('pin', bad(L('Exactly four digits.'))); return; } if (f.pin !== f.pinAgain) { say('pin', bad(L('The two are not the same.'))); return; } void run('pin', () => send('/api/auth/pin/set', 'POST', { pin: f.pin }), L('The four digits are saved.'), () => { set({ pin: '', pinAgain: '' }); told({ ...a, pinSet: true }); }); }}>
            {field(L('Four digits'), 'pin', { inputMode: 'numeric', maxLength: 4, autoComplete: 'off' })}{field(L('Once more'), 'pinAgain', { inputMode: 'numeric', maxLength: 4, autoComplete: 'off' })}<button type="submit" className="btn justify-self-start" disabled={busy}>{L('Save')}</button></form>{said('pin')}
          {a.pinSet && <form noValidate className="grid sm:grid-cols-3 gap-4 items-end mt-4" onSubmit={e => { e.preventDefault(); void run('pinOff', () => send('/api/auth/pin/remove', 'DELETE', { password: f.key }), L('The four digits are switched off.'), () => { set({ key: '' }); told({ ...a, pinSet: false }); }); }}>{field(L('Password, to switch them off'), 'key', { autoComplete: 'current-password' })}<button type="submit" className="btn-danger justify-self-start" disabled={busy}>{L('Switch off')}</button></form>}{said('pinOff')}
        </details>}
        {a.canRemove && <details className="py-4"><summary className="cursor-pointer text-sm font-semibold">{L('Without a password')}</summary><form noValidate className="grid sm:grid-cols-3 gap-4 items-end mt-3" onSubmit={e => { e.preventDefault(); void run('off', () => send('/api/auth/remove', 'DELETE', { password: f.key }), L('The password is off.'), () => { clearToken(); set({ key: '' }); told({ passwordSet: false, pinSet: false, autoLockMinutes: 0 }); }); }}>{field(L('Password now'), 'key', { autoComplete: 'current-password' })}<button type="submit" className="btn-danger justify-self-start" disabled={busy}>{L('Take the password away')}</button></form>{said('off')}</details>}
      </div>}
    </section>
  );
};

const About: React.FC = () => {
  const [v, setV] = useState('');
  useEffect(() => { fetch('/api/update/current').then(r => r.json()).then(j => setV(j?.data?.currentVersion || '')).catch(() => { /* shown as a dash */ }); }, []);
  const forget = async () => { if (!(await sure({ title: L('Forget this device?'), text: L('The look, the lock and what was chosen here go back to the beginning, and it asks for the password again. Nothing changes on the server.'), yes: L('Forget'), danger: true }))) return; lock(); try { localStorage.clear(); } catch { /* closed */ } window.location.assign('/'); };
  return (
    <section className="card !py-1 rows" id="version" aria-label={L('This dashboard')}>
      <Row title={L('Version')} hint={L('Made for your server. The original from the internet would erase its features, so it is never installed over it.')}><bdi className="fig text-base" dir="ltr">{v || '—'}</bdi></Row>
      <Row title={L('Rights')} hint={`${NAME} © ${YEAR} ${OWNER}، ${SITE.name}`}><Link to="/rights" className="btn">{L('Open')}</Link></Row>
      <Row title={L("What's new")} hint={L('What changed in each version')}><Link to="/whats-new" className="btn">{L('Open')}</Link></Row>
      <Row title={L('Something hangs?')} hint={L('Self-repair restarts everything one after the other, this dashboard last.')}><Link to="/self-repair" className="btn">{L('Self-repair')}</Link></Row>
      <Row title={L('This device')} hint={L('Forgets what was chosen in this browser.')}><button type="button" className="btn" onClick={forget}>{L('Forget this device')}</button></Row>
    </section>
  );
};
const Settings: React.FC = () => {
  const [q] = useSearchParams(), box = useRef<HTMLDivElement>(null), at = q.get('section');
  useEffect(() => { if (at && at !== 'look') box.current?.querySelector(`#${at === 'security' ? 'security' : 'version'}`)?.scrollIntoView?.({ block: 'start' }); }, [at]);
  return <div ref={box} className="max-w-[52rem] space-y-4 [&>section]:scroll-mt-20"><PageHeader title={L('Settings')} subtitle={L('How it looks, the password, and this version.')} /><LookCard /><Security /><About /></div>;
};
export default Settings;
