import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 160, h: 96 };

export const SdioHostUI = ({ state, attrs }: { state?: any; attrs?: any }) => {
  const st = String(state?.sdioState || 'inactive');
  const rx = Number(state?.packetsReceived || 0);
  const tx = Number(state?.packetsSent || 0);
  const label = st === 'command' ? 'CMD' : st === 'init' ? 'INIT' : st === 'standby' ? 'STBY' : 'OFF';
  const color = st === 'command' && rx > 0 ? '#22c55e' : st === 'command' ? '#f59e0b' : '#64748b';
  return (
    <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 96" width="100%" height="100%" style={{ display: 'block' }}>
        <rect x="2" y="2" width="156" height="92" rx="10" fill="#0f172a" stroke="#38bdf8" strokeWidth="2" />
        <circle cx="24" cy="30" r="10" fill={color} opacity="0.35" />
        <circle cx="24" cy="30" r="5" fill={color} />
        <text x="42" y="34" fill="#f8fafc" fontSize="12" fontWeight="700" fontFamily="system-ui, sans-serif">
          SDIO Host
        </text>
        <text x="42" y="52" fill="#7dd3fc" fontSize="10" fontFamily="monospace">
          {label} R4={state?.r4Hex || '—'}
        </text>
        <text x="16" y="74" fill="#94a3b8" fontSize="10" fontFamily="monospace">
          tx={tx} rx={rx} {String(attrs?.packet || '')}
        </text>
      </svg>
    </div>
  );
};
