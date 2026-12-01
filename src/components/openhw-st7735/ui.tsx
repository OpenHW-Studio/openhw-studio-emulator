import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 104, h: 72 };

const fmt = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(3);
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  return String(v);
};

export const St7735UI = ({ state }: { state?: any }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <svg width="100%" height="100%" viewBox="0 0 104 72" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="102" height="70" rx="5" fill="#0f172a" stroke="#334155" />
      <rect x="12" y="12" width="80" height="48" rx="3" fill="#1e293b" stroke="#475569" />
      <text x="6" y="14" fill="#93c5fd" font-size="8" font-family="monospace">X <tspan fill="#f8fafc">{fmt(state?.cursorX)}</tspan></text>
      <text x="6" y="25" fill="#93c5fd" font-size="8" font-family="monospace">Y <tspan fill="#f8fafc">{fmt(state?.cursorY)}</tspan></text>
      <text x="6" y="36" fill="#93c5fd" font-size="8" font-family="monospace">PIXELS <tspan fill="#f8fafc">{fmt(state?.written)}</tspan></text>
      <text x="6" y="47" fill="#93c5fd" font-size="8" font-family="monospace">CMD <tspan fill="#f8fafc">{fmt(state?.lastCommand)}</tspan></text>
      {[["VCC","power",12,70],["GND","power",24,70],["CS","input",38,70],["RESET","input",50,70],["DC","input",62,70],["MOSI","input",74,70],["SCK","input",86,70],["LED","power",98,70]].map((p) => (
        <circle key={p[0]} cx={Math.max(7, Math.min(104 - 7, Number(p[2])))} cy={Number(p[3]) > 72 / 2 ? 72 - 4 : 5} r="2.2"
          fill={p[1] === 'power' ? '#22c55e' : p[1] === 'analog' ? '#f59e0b' : '#94a3b8'} />
      ))}
    </svg>
  </div>
);

export const St7735ContextMenu = () => null;
