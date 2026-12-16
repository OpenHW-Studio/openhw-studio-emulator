import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 165, h: 297.5 };

export const ESP32MosaicoUI = ({ id, attrs, isRunning }: { id: string, attrs: any, isRunning?: boolean }) => {
  void id; void attrs; void isRunning;
  return (
    <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
      <svg width="100%" height="100%" viewBox={`0 0 ${BOUNDS.w} ${BOUNDS.h}`}
           xmlns="http://www.w3.org/2000/svg" style={{ display: 'block', pointerEvents: 'none' }}>
        <rect x="1" y="1" width={BOUNDS.w - 2} height={BOUNDS.h - 2} rx="6" fill="#152a2f" stroke="#2f7d73" />
        <rect x="12" y="20" width={BOUNDS.w - 24} height={BOUNDS.h - 40} rx="4" fill="#1b3b3e" stroke="#3f9c8f" strokeWidth="0.7" />
        <text x={BOUNDS.w / 2} y={BOUNDS.h / 2 - 14} textAnchor="middle" fill="#d7f5ec" fontSize="13" fontWeight="bold" fontFamily="sans-serif">ESP-Mosaico</text>
        <text x={BOUNDS.w / 2} y={BOUNDS.h / 2 + 4} textAnchor="middle" fill="#8fd8c6" fontSize="8" fontFamily="sans-serif">ESP32-S31 · 320 MHz · 16 MiB flash+PSRAM</text>
        <text x={BOUNDS.w / 2} y={BOUNDS.h / 2 + 20} textAnchor="middle" fill="#6fae9f" fontSize="7" fontFamily="sans-serif">esp32sim · host bridge</text>
        <g key="L34"><circle cx="7.5" cy="37.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="40" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">34</text></g>
        <g key="L35"><circle cx="7.5" cy="52.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="55" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">35</text></g>
        <g key="L32"><circle cx="7.5" cy="67.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="70" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">32</text></g>
        <g key="L33"><circle cx="7.5" cy="82.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="85" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">33</text></g>
        <g key="L25"><circle cx="7.5" cy="97.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="100" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">25</text></g>
        <g key="L26"><circle cx="7.5" cy="112.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="115" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">26</text></g>
        <g key="L27"><circle cx="7.5" cy="127.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="130" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">27</text></g>
        <g key="L14"><circle cx="7.5" cy="142.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="145" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">14</text></g>
        <g key="L12"><circle cx="7.5" cy="157.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="160" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">12</text></g>
        <g key="L13"><circle cx="7.5" cy="172.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="14.5" y="175" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">13</text></g>
        <g key="R23"><circle cx="157.5" cy="37.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="40" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">23</text></g>
        <g key="R22"><circle cx="157.5" cy="52.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="55" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">22</text></g>
        <g key="R1"><circle cx="157.5" cy="67.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="70" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">1</text></g>
        <g key="R3"><circle cx="157.5" cy="82.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="85" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">3</text></g>
        <g key="R21"><circle cx="157.5" cy="97.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="100" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">21</text></g>
        <g key="R19"><circle cx="157.5" cy="112.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="115" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">19</text></g>
        <g key="R18"><circle cx="157.5" cy="127.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="130" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">18</text></g>
        <g key="R5"><circle cx="157.5" cy="142.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="145" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">5</text></g>
        <g key="R17"><circle cx="157.5" cy="157.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="160" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">17</text></g>
        <g key="R16"><circle cx="157.5" cy="172.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="175" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">16</text></g>
        <g key="R4"><circle cx="157.5" cy="187.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="190" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">4</text></g>
        <g key="R2"><circle cx="157.5" cy="202.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="205" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">2</text></g>
        <g key="R15"><circle cx="157.5" cy="217.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="220" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">15</text></g>
        <g key="RGND_1"><circle cx="157.5" cy="232.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="235" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">GND.1</text></g>
        <g key="R3V3"><circle cx="157.5" cy="247.5" r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" /><text x="150.5" y="250" textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">3V3</text></g>
      </svg>
    </div>
  );
};
