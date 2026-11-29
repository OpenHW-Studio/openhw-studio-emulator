import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 110, h: 92 };

const fmt = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(3);
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  return String(v);
};

export const Mcp23017UI = ({ state }: { state?: any }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <svg width="100%" height="100%" viewBox="0 0 110 92" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="108" height="90" rx="5" fill="#0f172a" stroke="#334155" />
      <rect x="12" y="12" width="86" height="68" rx="3" fill="#1e293b" stroke="#475569" />
      <text x="6" y="14" fill="#93c5fd" font-size="8" font-family="monospace">IODIRA <tspan fill="#f8fafc">{fmt(state?.iodira)}</tspan></text>
      <text x="6" y="25" fill="#93c5fd" font-size="8" font-family="monospace">GPIOA <tspan fill="#f8fafc">{fmt(state?.gpioA)}</tspan></text>
      <text x="6" y="36" fill="#93c5fd" font-size="8" font-family="monospace">GPIOB <tspan fill="#f8fafc">{fmt(state?.gpioB)}</tspan></text>
      <text x="6" y="47" fill="#93c5fd" font-size="8" font-family="monospace">INT <tspan fill="#f8fafc">{fmt(state?.interrupt)}</tspan></text>
      {[["VCC","power",12,90],["GND","power",28,90],["SCL","input",44,90],["SDA","bidirectional",60,90],["A0","input",76,90],["A1","input",88,90],["A2","input",100,90],["RESET","input",10,8],["INTA","output",98,8],["GPIOA0","bidirectional",10,74],["GPIOA1","bidirectional",22,74],["GPIOA2","bidirectional",34,74],["GPIOA3","bidirectional",46,74],["GPIOA4","bidirectional",58,74],["GPIOA5","bidirectional",70,74],["GPIOA6","bidirectional",82,74],["GPIOA7","bidirectional",94,74],["GPIOB0","bidirectional",10,60],["GPIOB1","bidirectional",22,60],["GPIOB2","bidirectional",34,60],["GPIOB3","bidirectional",46,60],["GPIOB4","bidirectional",58,60],["GPIOB5","bidirectional",70,60],["GPIOB6","bidirectional",82,60],["GPIOB7","bidirectional",94,60]].map((p) => (
        <circle key={p[0]} cx={Math.max(7, Math.min(110 - 7, Number(p[2])))} cy={Number(p[3]) > 92 / 2 ? 92 - 4 : 5} r="2.2"
          fill={p[1] === 'power' ? '#22c55e' : p[1] === 'analog' ? '#f59e0b' : '#94a3b8'} />
      ))}
    </svg>
  </div>
);

export const Mcp23017ContextMenu = () => null;
