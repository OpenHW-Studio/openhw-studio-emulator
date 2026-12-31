import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 180, h: 96 };

const fmt = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2);
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  return String(v);
};

export const Co5300UI = ({ state }: { state?: any }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <svg width="100%" height="100%" viewBox="0 0 180 96" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="178" height="94" rx="5" fill="#0f172a" stroke="#334155" />
      <rect x="12" y="10" width="156" height="62" rx="3" fill="#1e293b" stroke="#475569" />
      <text x="6" y="20" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">PIXELS <tspan fill="#f8fafc">{fmt(state?.written)}</tspan></text>
      <text x="6" y="31" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">CMD <tspan fill="#f8fafc">{fmt(state?.lastCommand)}</tspan></text>
      <text x="6" y="42" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">ON <tspan fill="#f8fafc">{fmt(state?.displayOn)}</tspan></text>
      <text x="6" y="53" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">BRI <tspan fill="#f8fafc">{fmt(state?.brightness)}</tspan></text>
      {[["VCC",12],["GND",29],["CS",47],["SCK",64],["D0",81],["D1",99],["D2",116],["D3",133],["TE",151],["RESET",168]].map(([n, x]) => (
        <circle key={n} cx={x} cy={92} r="2.2" fill="#94a3b8" />
      ))}
    </svg>
  </div>
);

export const Co5300UIContextMenu = () => null;
