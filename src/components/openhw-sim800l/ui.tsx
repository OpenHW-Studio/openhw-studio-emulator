import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 88, h: 58 };

const fmt = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  return String(v);
};

export const Sim800lUI = ({ state }: { state?: any }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <svg width="100%" height="100%" viewBox="0 0 88 58" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="86" height="56" rx="5" fill="#0f172a" stroke="#334155" />
      <rect x="12" y="12" width="64" height="34" rx="3" fill="#1e293b" stroke="#475569" />
      <text x="44" y="28" textAnchor="middle" fill="#f8fafc" fontSize="9" fontFamily="monospace">SIM800L GSM</text>
      <text x="6" y="52" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">SMS <tspan fill="#f8fafc">{fmt(state?.smsSent)}</tspan> CSQ <tspan fill="#f8fafc">{fmt(state?.csq)}</tspan></text>
      {[["VCC",16],["GND",34],["RXD",52],["TXD",70]].map(([p, x]) => (
        <circle key={p} cx={x} cy={54} r="2.2" fill={(p === 'VCC' || p === 'GND') ? '#22c55e' : '#94a3b8'} />
      ))}
    </svg>
  </div>
);

export const Sim800lContextMenu = ({ attrs, onUpdate }: { attrs: any; onUpdate: (key: string, value: any) => void }) => (
  <>
    <span style={{ fontSize: 12, color: 'var(--text2)' }}>CSQ signal level (0–31):</span>
    <input
      type="number" min="0" max="31" value={attrs?.csq ?? '23'}
      onChange={e => onUpdate('csq', e.target.value)}
      style={{ background: 'var(--card)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 4, padding: 2, outline: 'none' }}
    />
  </>
);
