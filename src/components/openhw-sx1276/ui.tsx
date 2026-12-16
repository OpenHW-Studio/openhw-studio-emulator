import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 96, h: 64 };

const fmt = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  return String(v);
};

export const Sx1276UI = ({ state }: { state?: any }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <svg width="100%" height="100%" viewBox="0 0 96 64" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="94" height="62" rx="5" fill="#0f172a" stroke="#475569" />
      <rect x="10" y="10" width="76" height="30" rx="3" fill="#1e293b" stroke="#334155" />
      <text x="48" y="28" textAnchor="middle" fill="#f8fafc" fontSize="9" fontFamily="monospace">SX1276 LoRa</text>
      <text x="8" y="52" fill="#93c5fd" fontSize="7.5" fontFamily="monospace">F <tspan fill="#f8fafc">{fmt(state?.frequencyHz)}</tspan> TX <tspan fill="#f8fafc">{fmt(state?.txPackets)}</tspan> RX <tspan fill="#f8fafc">{fmt(state?.rxPackets)}</tspan></text>
      {[["VCC",8],["GND",24],["NSS",40],["MOSI",56],["MISO",72],["SCK",88]].map(([p, x]) => (
        <circle key={p} cx={x} cy={60} r="2.2" fill={(p === 'VCC' || p === 'GND') ? '#22c55e' : '#94a3b8'} />
      ))}
    </svg>
  </div>
);

export const Sx1276ContextMenu = ({ attrs, onUpdate }: { attrs: any; onUpdate: (key: string, value: any) => void }) => (
  <>
    <span style={{ fontSize: 12, color: 'var(--text2)' }}>Mains frequency is set over SPI (RegFrf, 868 MHz = 0xD90000).</span>
  </>
);
