import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 165, h: 282.5 };

export const UnoR4WifiUI = ({ id, attrs, isRunning }: { id: string, attrs: any, isRunning?: boolean }) => {
  void id; void attrs; void isRunning;
  return (
    <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
      <svg width="100%" height="100%" viewBox={`0 0 ${BOUNDS.w} ${BOUNDS.h}`}
           xmlns="http://www.w3.org/2000/svg" style={{ display: 'block', pointerEvents: 'none' }}>
        <rect x="1" y="1" width={BOUNDS.w - 2} height={BOUNDS.h - 2} rx="6" fill="#0b2a4a" stroke="#2f7d73" />
        <rect x="48" y="20" width={BOUNDS.w - 96} height="48" rx="3" fill="#222a2e" stroke="#4b5563" strokeWidth="0.7" />
        <rect x="66" y={BOUNDS.h - 16} width="33" height="15" rx="2" fill="#9ca3af" stroke="#4b5563" strokeWidth="0.6" />
        <text x={BOUNDS.w / 2} y={BOUNDS.h / 2 - 6} textAnchor="middle" fill="#d7f5ec" fontSize="11" fontWeight="bold" fontFamily="sans-serif">UNO R4 WIFI</text>
        <text x={BOUNDS.w / 2} y={BOUNDS.h / 2 + 10} textAnchor="middle" fill="#8fd8c6" fontSize="7" fontFamily="sans-serif">RA4M1 + ESP32-S3 modem · LED matrix</text>
        <g key="L0"><circle cx="7.5" cy="37.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="40.0" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">D0</text></g>
        <g key="L1"><circle cx="7.5" cy="52.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="55.0" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">D1</text></g>
        <g key="L2"><circle cx="7.5" cy="67.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="70.0" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">D2</text></g>
        <g key="L3"><circle cx="7.5" cy="82.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="85.0" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">D3</text></g>
        <g key="L4"><circle cx="7.5" cy="97.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="100.0" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">D4</text></g>
        <g key="L5"><circle cx="7.5" cy="112.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="115.0" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">D5</text></g>
        <g key="L6"><circle cx="7.5" cy="127.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="130.0" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">D6</text></g>
        <g key="L7"><circle cx="7.5" cy="142.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="145.0" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">D7</text></g>
        <g key="L8"><circle cx="7.5" cy="157.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="160.0" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">D8</text></g>
        <g key="L9"><circle cx="7.5" cy="172.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="175.0" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">D9</text></g>
        <g key="L10"><circle cx="7.5" cy="187.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="190.0" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">D10</text></g>
        <g key="L11"><circle cx="7.5" cy="202.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="205.0" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">D11</text></g>
        <g key="L12"><circle cx="7.5" cy="217.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="220.0" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">D12</text></g>
        <g key="R0"><circle cx="157.5" cy="37.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="40.0" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">D13</text></g>
        <g key="R1"><circle cx="157.5" cy="52.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="55.0" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">A0</text></g>
        <g key="R2"><circle cx="157.5" cy="67.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="70.0" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">A1</text></g>
        <g key="R3"><circle cx="157.5" cy="82.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="85.0" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">A2</text></g>
        <g key="R4"><circle cx="157.5" cy="97.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="100.0" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">A3</text></g>
        <g key="R5"><circle cx="157.5" cy="112.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="115.0" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">A4</text></g>
        <g key="R6"><circle cx="157.5" cy="127.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="130.0" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">A5</text></g>
        <g key="R7"><circle cx="157.5" cy="142.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="145.0" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">5V</text></g>
        <g key="R8"><circle cx="157.5" cy="157.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="160.0" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">3.3V</text></g>
        <g key="R9"><circle cx="157.5" cy="172.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="175.0" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">GND</text></g>
        <g key="R10"><circle cx="157.5" cy="187.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="190.0" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">GND</text></g>
        <g key="R11"><circle cx="157.5" cy="202.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="205.0" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">RESET</text></g>
        <g key="R12"><circle cx="157.5" cy="217.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="220.0" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">VIN</text></g>
      </svg>
    </div>
  );
};
