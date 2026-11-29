import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 100, h: 64 };

const fmt = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(3);
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  return String(v);
};

export const HC138UI = ({ state }: { state?: any }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <svg width="100%" height="100%" viewBox="0 0 100 64" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="98" height="62" rx="5" fill="#0f172a" stroke="#334155" />
      <rect x="12" y="12" width="76" height="40" rx="3" fill="#1e293b" stroke="#475569" />
      <text x="6" y="14" fill="#93c5fd" font-size="8" font-family="monospace">SEL <tspan fill="#f8fafc">{fmt(state?.selected)}</tspan></text>
      <text x="6" y="25" fill="#93c5fd" font-size="8" font-family="monospace">ENABLE <tspan fill="#f8fafc">{fmt(state?.enabled)}</tspan></text>
      <text x="6" y="36" fill="#93c5fd" font-size="8" font-family="monospace">OUTPUT <tspan fill="#f8fafc">{fmt(state?.decoded)}</tspan></text>
      {[["VCC","power",12,62],["GND","power",26,62],["A","input",38,62],["B","input",50,62],["C","input",62,62],["G1","input",74,62],["G2A","input",86,62],["G2B","input",98,62],["Y0","output",10,8],["Y1","output",22,8],["Y2","output",34,8],["Y3","output",46,8],["Y4","output",58,8],["Y5","output",70,8],["Y6","output",82,8],["Y7","output",94,8]].map((p) => (
        <circle key={p[0]} cx={Math.max(7, Math.min(100 - 7, Number(p[2])))} cy={Number(p[3]) > 64 / 2 ? 64 - 4 : 5} r="2.2"
          fill={p[1] === 'power' ? '#22c55e' : p[1] === 'analog' ? '#f59e0b' : '#94a3b8'} />
      ))}
    </svg>
  </div>
);

export const HC138ContextMenu = () => null;
