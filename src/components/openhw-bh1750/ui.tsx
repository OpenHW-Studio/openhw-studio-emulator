import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 86, h: 54 };

const fmt = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(3);
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  return String(v);
};

export const Bh1750UI = ({ state }: { state?: any }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <svg width="100%" height="100%" viewBox="0 0 86 54" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="84" height="52" rx="5" fill="#0f172a" stroke="#334155" />
      <rect x="12" y="12" width="62" height="30" rx="3" fill="#1e293b" stroke="#475569" />
      <text x="6" y="14" fill="#93c5fd" font-size="8" font-family="monospace">LUX <tspan fill="#f8fafc">{fmt(state?.lux)}</tspan></text>
      <text x="6" y="25" fill="#93c5fd" font-size="8" font-family="monospace">RAW <tspan fill="#f8fafc">{fmt(state?.raw)}</tspan></text>
      <text x="6" y="36" fill="#93c5fd" font-size="8" font-family="monospace">MODE <tspan fill="#f8fafc">{fmt(state?.mode)}</tspan></text>
      <text x="6" y="47" fill="#93c5fd" font-size="8" font-family="monospace">MT <tspan fill="#f8fafc">{fmt(state?.mtreg)}</tspan></text>
      {[["VCC","power",12,52],["GND","power",26,52],["SCL","input",44,52],["SDA","bidirectional",58,52],["ADDR","input",74,52]].map((p) => (
        <circle key={p[0]} cx={Math.max(7, Math.min(86 - 7, Number(p[2])))} cy={Number(p[3]) > 54 / 2 ? 54 - 4 : 5} r="2.2"
          fill={p[1] === 'power' ? '#22c55e' : p[1] === 'analog' ? '#f59e0b' : '#94a3b8'} />
      ))}
    </svg>
  </div>
);

export const Bh1750ContextMenu = () => null;
