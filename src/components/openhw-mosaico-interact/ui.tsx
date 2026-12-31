import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 130, h: 72 };

const fmt = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2);
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  return String(v);
};

export const MosaicoInteractUI = ({ state }: { state?: any }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <svg width="100%" height="100%" viewBox="0 0 130 72" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="128" height="70" rx="5" fill="#0f172a" stroke="#334155" />
      <rect x="12" y="10" width="106" height="38" rx="3" fill="#1e293b" stroke="#475569" />
      <text x="6" y="20" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">TYPE <tspan fill="#f8fafc">{fmt(state?.type)}</tspan></text>
      <text x="6" y="31" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">KEY_L <tspan fill="#f8fafc">{fmt(state?.keyL)}</tspan></text>
      <text x="6" y="42" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">PIR <tspan fill="#f8fafc">{fmt(state?.motion)}</tspan></text>
      <text x="6" y="53" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">LIGHT <tspan fill="#f8fafc">{fmt(state?.light)}</tspan></text>
      {[["VCC",12],["GND",27],["SCL",42],["SDA",57],["KEY_L",73],["KEY_R",88],["PIR",103],["LDR",118]].map(([n, x]) => (
        <circle key={n} cx={x} cy={68} r="2.2" fill="#94a3b8" />
      ))}
    </svg>
  </div>
);

export const MosaicoInteractUIContextMenu = () => null;
