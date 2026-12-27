import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 165, h: 312.5 };

export const ESP32S31UI = ({ id, attrs, isRunning }: { id: string, attrs: any, isRunning?: boolean }) => {
  void id; void attrs; void isRunning;
  return (
    <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
      <svg width="100%" height="100%" viewBox={`0 0 ${BOUNDS.w} ${BOUNDS.h}`}
           xmlns="http://www.w3.org/2000/svg" style={{ display: 'block', pointerEvents: 'none' }}>
        <rect x="1" y="1" width={BOUNDS.w - 2} height={BOUNDS.h - 2} rx="6" fill="#152a2f" stroke="#2f7d73" />
        <rect x="12" y="20" width={BOUNDS.w - 24} height={BOUNDS.h - 40} rx="4" fill="#1b3b3e" stroke="#3f9c8f" strokeWidth="0.7" />
        <text x={BOUNDS.w / 2} y={BOUNDS.h / 2 - 14} textAnchor="middle" fill="#d7f5ec" fontSize="13" fontWeight="bold" fontFamily="sans-serif">ESP32-S31</text>
        <text x={BOUNDS.w / 2} y={BOUNDS.h / 2 + 4} textAnchor="middle" fill="#8fd8c6" fontSize="8" fontFamily="sans-serif">RISC-V · 320 MHz · esp32sim</text>
        <text x={BOUNDS.w / 2} y={BOUNDS.h / 2 + 20} textAnchor="middle" fill="#6fae9f" fontSize="7" fontFamily="sans-serif">esp32sim · host bridge</text>
        <g key="LEN"><circle cx="7.5" cy="37.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="40" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">EN</text></g>
        <g key="L0"><circle cx="7.5" cy="52.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="55" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">0</text></g>
        <g key="L2"><circle cx="7.5" cy="67.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="70" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">2</text></g>
        <g key="L3"><circle cx="7.5" cy="82.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="85" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">3</text></g>
        <g key="L4"><circle cx="7.5" cy="97.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="100" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">4</text></g>
        <g key="L5"><circle cx="7.5" cy="112.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="115" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">5</text></g>
        <g key="L6"><circle cx="7.5" cy="127.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="130" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">6</text></g>
        <g key="L7"><circle cx="7.5" cy="142.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="145" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">7</text></g>
        <g key="L8"><circle cx="7.5" cy="157.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="160" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">8</text></g>
        <g key="L9"><circle cx="7.5" cy="172.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="175" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">9</text></g>
        <g key="L10"><circle cx="7.5" cy="187.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="190" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">10</text></g>
        <g key="L11"><circle cx="7.5" cy="202.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="205" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">11</text></g>
        <g key="L12"><circle cx="7.5" cy="217.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="220" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">12</text></g>
        <g key="L13"><circle cx="7.5" cy="232.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="235" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">13</text></g>
        <g key="L14"><circle cx="7.5" cy="247.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="250" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">14</text></g>
        <g key="L15"><circle cx="7.5" cy="262.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="265" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">15</text></g>
        <g key="R16"><circle cx="157.5" cy="37.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="40" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">16</text></g>
        <g key="R22"><circle cx="157.5" cy="52.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="55" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">22</text></g>
        <g key="R25"><circle cx="157.5" cy="67.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="70" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">25</text></g>
        <g key="R26"><circle cx="157.5" cy="82.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="85" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">26</text></g>
        <g key="R32"><circle cx="157.5" cy="97.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="100" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">32</text></g>
        <g key="R33"><circle cx="157.5" cy="112.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="115" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">33</text></g>
        <g key="R36"><circle cx="157.5" cy="127.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="130" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">36</text></g>
        <g key="R42"><circle cx="157.5" cy="142.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="145" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">42</text></g>
        <g key="R50"><circle cx="157.5" cy="157.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="160" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">50</text></g>
        <g key="R51"><circle cx="157.5" cy="172.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="175" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">51</text></g>
        <g key="RGND"><circle cx="157.5" cy="187.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="190" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">GND</text></g>
        <g key="RGND_1"><circle cx="157.5" cy="202.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="205" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">GND.1</text></g>
        <g key="RGND_2"><circle cx="157.5" cy="217.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="220" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">GND.2</text></g>
        <g key="R3V3"><circle cx="157.5" cy="232.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="235" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">3V3</text></g>
        <g key="R5V"><circle cx="157.5" cy="247.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="250" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">5V</text></g>
      </svg>
    </div>
  );
};
