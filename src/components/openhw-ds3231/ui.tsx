import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 96, h: 62 };

const fmt = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(3);
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  return String(v);
};

export const Ds3231UI = ({ state }: { state?: any }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <svg width="100%" height="100%" viewBox="0 0 96 62" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="94" height="60" rx="5" fill="#0f172a" stroke="#334155" />
      <rect x="12" y="12" width="72" height="38" rx="3" fill="#1e293b" stroke="#475569" />
      <text x="6" y="14" fill="#93c5fd" font-size="8" font-family="monospace">TIME <tspan fill="#f8fafc">{fmt(state?.time)}</tspan></text>
      <text x="6" y="25" fill="#93c5fd" font-size="8" font-family="monospace">DATE <tspan fill="#f8fafc">{fmt(state?.date)}</tspan></text>
      <text x="6" y="36" fill="#93c5fd" font-size="8" font-family="monospace">SQW <tspan fill="#f8fafc">{fmt(state?.sqw)}</tspan></text>
      <text x="6" y="47" fill="#93c5fd" font-size="8" font-family="monospace">TEMP <tspan fill="#f8fafc">{fmt(state?.temperature)}</tspan></text>
      {[["VCC","power",12,60],["GND","power",26,60],["SCL","input",42,60],["SDA","bidirectional",56,60],["SQW","output",70,60],["32K","output",82,60],["RST","input",10,6]].map((p) => (
        <circle key={p[0]} cx={Math.max(7, Math.min(96 - 7, Number(p[2])))} cy={Number(p[3]) > 62 / 2 ? 62 - 4 : 5} r="2.2"
          fill={p[1] === 'power' ? '#22c55e' : p[1] === 'analog' ? '#f59e0b' : '#94a3b8'} />
      ))}
    </svg>
  </div>
);

export const Ds3231ContextMenu = () => null;
