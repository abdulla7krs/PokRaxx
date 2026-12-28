import React from 'react';

// @group Switch : on or off, at once
const Switch: React.FC<{ on: boolean; onChange: () => void; disabled?: boolean; label?: string; labelledBy?: string }> = ({ on, onChange, disabled, label, labelledBy }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} aria-labelledby={labelledBy} disabled={disabled} onClick={onChange}
    className={`relative shrink-0 w-12 h-7 rounded-full transition-colors disabled:opacity-50 ${on ? 'bg-accent' : 'bg-line-strong'}`}>
    <span className={`absolute top-1 h-5 w-5 rounded-full transition-[inset-inline-start] duration-150 ${on ? 'start-6 bg-page' : 'start-1 bg-ink'}`} />
  </button>
);
export default Switch;
