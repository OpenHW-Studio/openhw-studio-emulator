import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 150, h: 84 };

const fmt = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2);
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  return String(v);
};

export const Sc101iotUI = ({ state }: { state?: any }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <svg width="100%" height="100%" viewBox="0 0 150 84" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="148" height="82" rx="5" fill="#0f172a" stroke="#334155" />
      <rect x="12" y="10" width="126" height="50" rx="3" fill="#1e293b" stroke="#475569" />
      <text x="6" y="20" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">FORMAT <tspan fill="#f8fafc">{fmt(state?.format)}</tspan></text>
      <text x="6" y="31" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">SIZE <tspan fill="#f8fafc">{fmt(state?.width)}</tspan></text>
      <text x="6" y="42" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">FRAMES <tspan fill="#f8fafc">{fmt(state?.frames)}</tspan></text>
      {[["VCC",12],["GND",21],["SIOC",30],["SIOD",39],["PCLK",48],["VSYNC",57],["HREF",66],["D0",75],["D1",84],["D2",93],["D3",102],["D4",111],["D5",120],["D6",129],["D7",138]].map(([n, x]) => (
        <circle key={n} cx={x} cy={80} r="2.2" fill="#94a3b8" />
      ))}
    </svg>
  </div>
);

export const Sc101iotUIContextMenu = () => null;
