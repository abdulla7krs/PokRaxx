// @group SignInAgain : over the internet the dashboard is behind a Google sign-in that runs out once a day. On a page that is still open every request then ends
// as a plain "network error", as if the server were gone. This finds out what it really is and says so, with one button. Nothing reloads by itself: somebody may be
// in the middle of writing something. Signed in again in another tab? Then the note goes away and the page works on.
const ID = 'ez-sign-in-again';
let last = 0, timer: ReturnType<typeof setTimeout> | null = null;
type Get = (url: string, init?: RequestInit) => Promise<Response>;
// Cloudflare answers with a way to its sign-in page; the dashboard itself never answers this address with a redirect
// (Google), and the door with the fingerprint with a mark of its own
export async function ranOut(get: Get): Promise<'' | 'google' | 'finger'> { try { const r = await get('/api/auth/status', { redirect: 'manual', cache: 'no-store', credentials: 'same-origin' }); return r.type === 'opaqueredirect' ? 'google' : r.status === 401 && r.headers?.get('x-door') ? 'finger' : ''; } catch { return ''; } }
export const signInRanOut = async (get: Get): Promise<boolean> => (await ranOut(get)) !== '';

function note(by: 'google' | 'finger'): void {
  if (document.getElementById(ID)) return;
  const box = document.createElement('div'), text = document.createElement('span'), go = document.createElement('button'); box.id = ID; box.dir = 'rtl'; box.setAttribute('role', 'alert');
  box.style.cssText = 'position:fixed;inset-inline:12px;bottom:44px;z-index:2147483000;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:center;padding:12px 16px;border-radius:10px;border:1px solid #22d3ee;background:#0a1a1f;color:#e8f9fc;font-size:14px;line-height:1.6;box-shadow:0 8px 30px rgba(0,0,0,.5)';
  text.textContent = `انتهى دخولك ${by === 'finger' ? 'بالبصمة' : 'بجوجل'} (يتجدد كل يوم عشان الأمان). السيرفر شغّال عادي.`; go.textContent = 'ادخل من جديد'; go.type = 'button';
  go.style.cssText = 'padding:6px 16px;border-radius:8px;border:0;background:#22d3ee;color:#04151a;font-weight:600;cursor:pointer'; go.onclick = () => window.location.reload();
  box.append(text, go); document.body.appendChild(box);
}
const clear = () => { document.getElementById(ID)?.remove(); if (timer) clearTimeout(timer); timer = null; };
// called whenever a request got no answer at all; asks at most every ten seconds
export async function checkSignIn(get: Get, now = Date.now()): Promise<void> {
  if (now - last < 10e3) return; last = now;
  const by = await ranOut(get); if (!by) { clear(); return; }
  note(by); if (timer) clearTimeout(timer); timer = setTimeout(() => { last = 0; void checkSignIn(get); }, 15e3);
}
export const resetSignInCheck = (): void => { last = 0; clear(); }; // for tests
