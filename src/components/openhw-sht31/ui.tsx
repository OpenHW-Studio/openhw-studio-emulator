import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 88, h: 58 };

const fmt = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(3);
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  return String(v);
};

export const Sht31UI = ({ state }: { state?: any }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <svg width="100%" height="100%" viewBox="0 0 88 58" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="86" height="56" rx="5" fill="#0f172a" stroke="#334155" />
      <rect x="12" y="12" width="64" height="34" rx="3" fill="#1e293b" stroke="#475569" />
      <text x="6" y="14" fill="#93c5fd" font-size="8" font-family="monospace">TEMP <tspan fill="#f8fafc">{fmt(state?.temperature)}</tspan></text>
      <text x="6" y="25" fill="#93c5fd" font-size="8" font-family="monospace">RH <tspan fill="#f8fafc">{fmt(state?.humidity)}</tspan></text>
      <text x="6" y="36" fill="#93c5fd" font-size="8" font-family="monospace">CMD <tspan fill="#f8fafc">{fmt(state?.command)}</tspan></text>
      <text x="6" y="47" fill="#93c5fd" font-size="8" font-family="monospace">ALERT <tspan fill="#f8fafc">{fmt(state?.alert)}</tspan></text>
      {[["VCC","power",12,56],["GND","power",26,56],["SCL","input",44,56],["SDA","bidirectional",58,56],["ADDR","input",72,56],["ALERT","output",82,56]].map((p) => (
        <circle key={p[0]} cx={Math.max(7, Math.min(88 - 7, Number(p[2])))} cy={Number(p[3]) > 58 / 2 ? 58 - 4 : 5} r="2.2"
          fill={p[1] === 'power' ? '#22c55e' : p[1] === 'analog' ? '#f59e0b' : '#94a3b8'} />
      ))}
    </svg>
  </div>
);

export const Sht31ContextMenu = () => null;
