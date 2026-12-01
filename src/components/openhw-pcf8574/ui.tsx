import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 96, h: 68 };

const fmt = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(3);
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  return String(v);
};

export const Pcf8574UI = ({ state }: { state?: any }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <svg width="100%" height="100%" viewBox="0 0 96 68" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="94" height="66" rx="5" fill="#0f172a" stroke="#334155" />
      <rect x="12" y="12" width="72" height="44" rx="3" fill="#1e293b" stroke="#475569" />
      <text x="6" y="14" fill="#93c5fd" font-size="8" font-family="monospace">LATCH <tspan fill="#f8fafc">{fmt(state?.latch)}</tspan></text>
      <text x="6" y="25" fill="#93c5fd" font-size="8" font-family="monospace">PORT <tspan fill="#f8fafc">{fmt(state?.port)}</tspan></text>
      <text x="6" y="36" fill="#93c5fd" font-size="8" font-family="monospace">MASK <tspan fill="#f8fafc">{fmt(state?.direction)}</tspan></text>
      <text x="6" y="47" fill="#93c5fd" font-size="8" font-family="monospace">INT <tspan fill="#f8fafc">{fmt(state?.interrupt)}</tspan></text>
      {[["VCC","power",12,66],["GND","power",26,66],["SCL","input",42,66],["SDA","bidirectional",56,66],["A0","input",68,66],["A1","input",78,66],["A2","input",88,66],["INT","output",10,8],["P0","bidirectional",10,50],["P1","bidirectional",21,50],["P2","bidirectional",32,50],["P3","bidirectional",43,50],["P4","bidirectional",54,50],["P5","bidirectional",65,50],["P6","bidirectional",76,50],["P7","bidirectional",87,50]].map((p) => (
        <circle key={p[0]} cx={Math.max(7, Math.min(96 - 7, Number(p[2])))} cy={Number(p[3]) > 68 / 2 ? 68 - 4 : 5} r="2.2"
          fill={p[1] === 'power' ? '#22c55e' : p[1] === 'analog' ? '#f59e0b' : '#94a3b8'} />
      ))}
    </svg>
  </div>
);

export const Pcf8574ContextMenu = () => null;
