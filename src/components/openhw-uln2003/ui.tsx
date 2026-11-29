import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 96, h: 60 };

const fmt = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(3);
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  return String(v);
};

export const Uln2003UI = ({ state }: { state?: any }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <svg width="100%" height="100%" viewBox="0 0 96 60" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="94" height="58" rx="5" fill="#0f172a" stroke="#334155" />
      <rect x="12" y="12" width="72" height="36" rx="3" fill="#1e293b" stroke="#475569" />
      <text x="6" y="14" fill="#93c5fd" font-size="8" font-family="monospace">PHASE <tspan fill="#f8fafc">{fmt(state?.phase)}</tspan></text>
      <text x="6" y="25" fill="#93c5fd" font-size="8" font-family="monospace">STEPS <tspan fill="#f8fafc">{fmt(state?.steps)}</tspan></text>
      <text x="6" y="36" fill="#93c5fd" font-size="8" font-family="monospace">DIR <tspan fill="#f8fafc">{fmt(state?.direction)}</tspan></text>
      <text x="6" y="47" fill="#93c5fd" font-size="8" font-family="monospace">ANGLE <tspan fill="#f8fafc">{fmt(state?.angle)}</tspan></text>
      {[["VCC","power",12,58],["GND","power",26,58],["IN1","input",40,58],["IN2","input",52,58],["IN3","input",64,58],["IN4","input",76,58],["COM","power",88,58]].map((p) => (
        <circle key={p[0]} cx={Math.max(7, Math.min(96 - 7, Number(p[2])))} cy={Number(p[3]) > 60 / 2 ? 60 - 4 : 5} r="2.2"
          fill={p[1] === 'power' ? '#22c55e' : p[1] === 'analog' ? '#f59e0b' : '#94a3b8'} />
      ))}
    </svg>
  </div>
);

export const Uln2003ContextMenu = () => null;
