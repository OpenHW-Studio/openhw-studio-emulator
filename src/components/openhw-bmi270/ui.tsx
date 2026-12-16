import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 120, h: 72 };

const fmt = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2);
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  return String(v);
};

export const Bmi270UI = ({ state }: { state?: any }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <svg width="100%" height="100%" viewBox="0 0 120 72" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="118" height="70" rx="5" fill="#0f172a" stroke="#334155" />
      <rect x="12" y="10" width="96" height="38" rx="3" fill="#1e293b" stroke="#475569" />
      <text x="6" y="20" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">AX <tspan fill="#f8fafc">{fmt(state?.ax)}</tspan></text>
      <text x="6" y="31" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">AY <tspan fill="#f8fafc">{fmt(state?.ay)}</tspan></text>
      <text x="6" y="42" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">AZ <tspan fill="#f8fafc">{fmt(state?.az)}</tspan></text>
      <text x="6" y="53" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">CFG <tspan fill="#f8fafc">{fmt(state?.configured)}</tspan></text>
      {[["VCC",12],["GND",31],["SCL",50],["SDA",70],["SDO",89],["INT",108]].map(([n, x]) => (
        <circle key={n} cx={x} cy={68} r="2.2" fill="#94a3b8" />
      ))}
    </svg>
  </div>
);

export const Bmi270UIContextMenu = () => null;
