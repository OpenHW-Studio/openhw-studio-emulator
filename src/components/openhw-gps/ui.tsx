import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 88, h: 58 };

const fmt = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(6);
  return String(v);
};

export const GpsUI = ({ state }: { state?: any }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <svg width="100%" height="100%" viewBox="0 0 88 58" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="86" height="56" rx="5" fill="#0f172a" stroke="#334155" />
      <rect x="12" y="12" width="64" height="34" rx="3" fill="#1e293b" stroke="#475569" />
      <circle cx="68" cy="22" r="6" fill="none" stroke="#93c5fd" strokeWidth="1.2" />
      <text x="6" y="24" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">LAT <tspan fill="#f8fafc">{fmt(state?.latitude)}</tspan></text>
      <text x="6" y="36" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">LON <tspan fill="#f8fafc">{fmt(state?.longitude)}</tspan></text>
      <text x="6" y="46" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">SENT <tspan fill="#f8fafc">{fmt(state?.sentencesEmitted)}</tspan></text>
      {[["VCC",16],["GND",34],["TX",52],["RX",70]].map(([p, x]) => (
        <circle key={p} cx={x} cy={54} r="2.2" fill={(p === 'VCC' || p === 'GND') ? '#22c55e' : '#94a3b8'} />
      ))}
    </svg>
  </div>
);

export const GpsContextMenu = ({ attrs, onUpdate }: { attrs: any; onUpdate: (key: string, value: any) => void }) => (
  <>
    <span style={{ fontSize: 12, color: 'var(--text2)' }}>Latitude (decimal °):</span>
    <input
      type="number" step="0.000001" value={attrs?.latitude ?? '48.117300'}
      onChange={e => onUpdate('latitude', e.target.value)}
      style={{ background: 'var(--card)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 4, padding: 2, outline: 'none' }}
    />
    <span style={{ fontSize: 12, color: 'var(--text2)' }}>Longitude (decimal °):</span>
    <input
      type="number" step="0.000001" value={attrs?.longitude ?? '11.516667'}
      onChange={e => onUpdate('longitude', e.target.value)}
      style={{ background: 'var(--card)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 4, padding: 2, outline: 'none' }}
    />
    <span style={{ fontSize: 12, color: 'var(--text2)' }}>UTC time (hhmmss):</span>
    <input
      type="text" value={attrs?.utcTime ?? '123519'}
      onChange={e => onUpdate('utcTime', e.target.value)}
      style={{ background: 'var(--card)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 4, padding: 2, outline: 'none' }}
    />
  </>
);
