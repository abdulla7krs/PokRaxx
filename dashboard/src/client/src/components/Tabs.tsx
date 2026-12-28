import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';

// @group Tabs : a row of tabs. On a phone it slides sideways, and the open one is always brought into view.
export interface TabItem { key: string; name: React.ReactNode; icon?: React.ElementType; to?: string }
const Tabs: React.FC<{ label: string; items: TabItem[]; value?: string; onChange?: (key: string) => void }> = ({ label, items, value, onChange }) => {
  const row = useRef<HTMLDivElement>(null), links = items.some(i => i.to);
  useEffect(() => { // only the row itself slides, never the page
    const r = row.current, on = r?.querySelector('[aria-selected="true"], [aria-current="page"]'); if (!r || !on) return;
    const a = r.getBoundingClientRect(), b = on.getBoundingClientRect(); r.scrollBy?.({ left: b.left + b.width / 2 - a.left - a.width / 2 });
  }, [value, items.length]);
  const body = (i: TabItem) => <>{i.icon && <i.icon aria-hidden="true" />}{i.name}</>;
  if (links) return <nav ref={row} aria-label={label} className="tabs">{items.map(i => <Link key={i.key} to={i.to!} replace aria-current={value === i.key ? 'page' : undefined} className="tab no-underline">{body(i)}</Link>)}</nav>;
  return <div ref={row} role="tablist" aria-label={label} className="tabs">{items.map(i => <button key={i.key} type="button" role="tab" aria-selected={value === i.key} className="tab" onClick={() => onChange?.(i.key)}>{body(i)}</button>)}</div>;
};
export default Tabs;
