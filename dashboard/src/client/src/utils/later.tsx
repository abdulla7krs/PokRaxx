import React, { Suspense } from 'react';

// @group Later : a big part that only one page needs is fetched when that page is opened, so the dashboard itself opens quickly.
// After an update the old pieces are gone from the server: the page then loads itself again, once.
export function later<P extends object>(get: () => Promise<{ default: React.ComponentType<P> }>): React.FC<P> {
  const Piece = React.lazy(() => get().then(m => { try { sessionStorage.removeItem('ez-again'); } catch { /* private window */ } return m; }).catch(e => {
    let again = true; try { again = !!sessionStorage.getItem('ez-again'); sessionStorage.setItem('ez-again', '1'); } catch { /* private window */ }
    if (again) throw e; window.location.reload(); return new Promise<never>(() => {});
  })) as unknown as React.ComponentType<P>;
  return props => <Suspense fallback={<p className="note m-0">لحظة…</p>}><Piece {...props} /></Suspense>;
}
