import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 96, h: 64 };

const fmt = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(3);
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  return String(v);
};

export const Mcp3008UI = ({ state }: { state?: any }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <svg width="100%" height="100%" viewBox="0 0 96 64" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="94" height="62" rx="5" fill="#0f172a" stroke="#334155" />
      <rect x="12" y="12" width="72" height="40" rx="3" fill="#1e293b" stroke="#475569" />
      <text x="6" y="14" fill="#93c5fd" font-size="8" font-family="monospace">CH <tspan fill="#f8fafc">{fmt(state?.channel)}</tspan></text>
      <text x="6" y="25" fill="#93c5fd" font-size="8" font-family="monospace">CODE <tspan fill="#f8fafc">{fmt(state?.code)}</tspan></text>
      <text x="6" y="36" fill="#93c5fd" font-size="8" font-family="monospace">VOLTS <tspan fill="#f8fafc">{fmt(state?.voltage)}</tspan></text>
      <text x="6" y="47" fill="#93c5fd" font-size="8" font-family="monospace">FRAME <tspan fill="#f8fafc">{fmt(state?.frame)}</tspan></text>
      {[["VDD","power",10,62],["VREF","power",22,62],["GND","power",34,62],["CLK","input",46,62],["DIN","input",58,62],["DOUT","output",70,62],["CS","input",82,62],["CH0","analog",8,6],["CH1","analog",26,6],["CH2","analog",44,6],["CH3","analog",62,6],["CH4","analog",80,6],["CH5","analog",8,18],["CH6","analog",26,18],["CH7","analog",44,18]].map((p) => (
        <circle key={p[0]} cx={Math.max(7, Math.min(96 - 7, Number(p[2])))} cy={Number(p[3]) > 64 / 2 ? 64 - 4 : 5} r="2.2"
          fill={p[1] === 'power' ? '#22c55e' : p[1] === 'analog' ? '#f59e0b' : '#94a3b8'} />
      ))}
    </svg>
  </div>
);

export const Mcp3008ContextMenu = () => null;
