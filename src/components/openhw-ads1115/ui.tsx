import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 96, h: 62 };

const fmt = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(3);
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  return String(v);
};

export const Ads1115UI = ({ state }: { state?: any }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <svg width="100%" height="100%" viewBox="0 0 96 62" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="94" height="60" rx="5" fill="#0f172a" stroke="#334155" />
      <rect x="12" y="12" width="72" height="38" rx="3" fill="#1e293b" stroke="#475569" />
      <text x="6" y="14" fill="#93c5fd" font-size="8" font-family="monospace">CH <tspan fill="#f8fafc">{fmt(state?.channel)}</tspan></text>
      <text x="6" y="25" fill="#93c5fd" font-size="8" font-family="monospace">CODE <tspan fill="#f8fafc">{fmt(state?.code)}</tspan></text>
      <text x="6" y="36" fill="#93c5fd" font-size="8" font-family="monospace">VOLTS <tspan fill="#f8fafc">{fmt(state?.voltage)}</tspan></text>
      <text x="6" y="47" fill="#93c5fd" font-size="8" font-family="monospace">ALERT <tspan fill="#f8fafc">{fmt(state?.alert)}</tspan></text>
      {[["VCC","power",10,60],["GND","power",24,60],["SCL","input",38,60],["SDA","bidirectional",52,60],["ADDR","input",66,60],["ALERT","output",80,60],["AIN0","analog",8,6],["AIN1","analog",30,6],["AIN2","analog",52,6],["AIN3","analog",74,6]].map((p) => (
        <circle key={p[0]} cx={Math.max(7, Math.min(96 - 7, Number(p[2])))} cy={Number(p[3]) > 62 / 2 ? 62 - 4 : 5} r="2.2"
          fill={p[1] === 'power' ? '#22c55e' : p[1] === 'analog' ? '#f59e0b' : '#94a3b8'} />
      ))}
    </svg>
  </div>
);

export const Ads1115ContextMenu = () => null;
