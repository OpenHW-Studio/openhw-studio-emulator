import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 100, h: 64 };

const fmt = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(3);
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  return String(v);
};

export const Ina219UI = ({ state }: { state?: any }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <svg width="100%" height="100%" viewBox="0 0 100 64" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="98" height="62" rx="5" fill="#0f172a" stroke="#334155" />
      <rect x="12" y="12" width="76" height="40" rx="3" fill="#1e293b" stroke="#475569" />
      <text x="6" y="14" fill="#93c5fd" font-size="8" font-family="monospace">VBUS <tspan fill="#f8fafc">{fmt(state?.busVoltage)}</tspan></text>
      <text x="6" y="25" fill="#93c5fd" font-size="8" font-family="monospace">VSHUNT <tspan fill="#f8fafc">{fmt(state?.shuntVoltage)}</tspan></text>
      <text x="6" y="36" fill="#93c5fd" font-size="8" font-family="monospace">CURR <tspan fill="#f8fafc">{fmt(state?.current)}</tspan></text>
      <text x="6" y="47" fill="#93c5fd" font-size="8" font-family="monospace">PWR <tspan fill="#f8fafc">{fmt(state?.power)}</tspan></text>
      {[["VCC","power",12,62],["GND","power",24,62],["SCL","input",40,62],["SDA","bidirectional",52,62],["A0","input",64,62],["A1","input",76,62],["VIN+","analog",10,6],["VIN-","analog",88,6]].map((p) => (
        <circle key={p[0]} cx={Math.max(7, Math.min(100 - 7, Number(p[2])))} cy={Number(p[3]) > 64 / 2 ? 64 - 4 : 5} r="2.2"
          fill={p[1] === 'power' ? '#22c55e' : p[1] === 'analog' ? '#f59e0b' : '#94a3b8'} />
      ))}
    </svg>
  </div>
);

export const Ina219ContextMenu = () => null;
