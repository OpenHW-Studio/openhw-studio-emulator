import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 88, h: 58 };

const fmt = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2);
  return String(v);
};

export const Ms5611UI = ({ state }: { state?: any }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <svg width="100%" height="100%" viewBox="0 0 88 58" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="86" height="56" rx="5" fill="#0f172a" stroke="#334155" />
      <rect x="12" y="12" width="64" height="34" rx="3" fill="#1e293b" stroke="#475569" />
      <text x="6" y="26" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">MS5611 <tspan fill="#f8fafc">{fmt(state?.pressure)}Pa</tspan></text>
      <text x="6" y="38" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">TEMP <tspan fill="#f8fafc">{fmt(state?.temperature)}C</tspan></text>
      {[["VCC",12],["GND",26],["SCL",44],["SDA",58],["CSB",72]].map(([p, x]) => (
        <circle key={p} cx={x} cy={54} r="2.2" fill={(p === 'VCC' || p === 'GND') ? '#22c55e' : '#94a3b8'} />
      ))}
    </svg>
  </div>
);

export const Ms5611ContextMenu = ({ attrs, onUpdate }: { attrs: any; onUpdate: (key: string, value: any) => void }) => (
  <>
    <span style={{ fontSize: 12, color: 'var(--text2)' }}>Simulated Pressure (Pa):</span>
    <input
      type="number" step="1" value={attrs?.pressure ?? '100000'}
      onChange={e => onUpdate('pressure', e.target.value)}
      style={{ background: 'var(--card)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 4, padding: 2, outline: 'none' }}
    />
  </>
);
