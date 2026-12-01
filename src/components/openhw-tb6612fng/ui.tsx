import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 110, h: 76 };

const fmt = (v: unknown): string => {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(3);
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  return String(v);
};

export const Tb6612fngUI = ({ state }: { state?: any }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <svg width="100%" height="100%" viewBox="0 0 110 76" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
      <rect x="1" y="1" width="108" height="74" rx="5" fill="#0f172a" stroke="#334155" />
      <rect x="12" y="12" width="86" height="52" rx="3" fill="#1e293b" stroke="#475569" />
      <text x="6" y="14" fill="#93c5fd" font-size="8" font-family="monospace">STBY <tspan fill="#f8fafc">{fmt(state?.standby)}</tspan></text>
      <text x="6" y="25" fill="#93c5fd" font-size="8" font-family="monospace">A <tspan fill="#f8fafc">{fmt(state?.speedA)}</tspan></text>
      <text x="6" y="36" fill="#93c5fd" font-size="8" font-family="monospace">DIRA <tspan fill="#f8fafc">{fmt(state?.dirA)}</tspan></text>
      <text x="6" y="47" fill="#93c5fd" font-size="8" font-family="monospace">B <tspan fill="#f8fafc">{fmt(state?.speedB)}</tspan></text>
      <text x="6" y="58" fill="#93c5fd" font-size="8" font-family="monospace">DIRB <tspan fill="#f8fafc">{fmt(state?.dirB)}</tspan></text>
      {[["VM","power",10,74],["VCC","power",22,74],["GND","power",34,74],["STBY","input",46,74],["PWMA","pwm",58,74],["AIN1","input",70,74],["AIN2","input",82,74],["PWMB","pwm",94,74],["BIN1","input",10,8],["BIN2","input",24,8],["AO1","output",10,60],["AO2","output",28,60],["BO1","output",72,60],["BO2","output",90,60]].map((p) => (
        <circle key={p[0]} cx={Math.max(7, Math.min(110 - 7, Number(p[2])))} cy={Number(p[3]) > 76 / 2 ? 76 - 4 : 5} r="2.2"
          fill={p[1] === 'power' ? '#22c55e' : p[1] === 'analog' ? '#f59e0b' : '#94a3b8'} />
      ))}
    </svg>
  </div>
);

export const Tb6612fngContextMenu = () => null;
