import React from 'react';

// UI-only board shell: the ESP32-C6 CPU/runner is the frontend's
// esp32sc-runner.ts (esp32sim host-bridge WASM). This draws the board art;
// no CPU logic lives in the emulator component.
export const BOUNDS = { x: 0, y: 0, w: 156.25, h: 282.5 };

export const Esp32C6UI = ({ id, attrs, isRunning }: { id: string, attrs: any, isRunning?: boolean }) => {
  void id; void attrs; void isRunning;
  return (
    <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
      <svg width="100%" height="100%" viewBox={`0 0 ${BOUNDS.w} ${BOUNDS.h}`}
           xmlns="http://www.w3.org/2000/svg" style={{ display: 'block', pointerEvents: 'none' }}>
        <rect x="1" y="1" width={BOUNDS.w - 2} height={BOUNDS.h - 2} rx="6" fill="#152a2f" stroke="#2f7d73" />
        <rect x="12" y="20" width={BOUNDS.w - 24} height={BOUNDS.h - 40} rx="4" fill="#1b3b3e" stroke="#3f9c8f" strokeWidth="0.7" />
        <text x={BOUNDS.w / 2} y={BOUNDS.h / 2 - 6} textAnchor="middle" fill="#d7f5ec" fontSize="13" fontWeight="bold" fontFamily="sans-serif">ESP32-C6</text>
        <text x={BOUNDS.w / 2} y={BOUNDS.h / 2 + 12} textAnchor="middle" fill="#8fd8c6" fontSize="8" fontFamily="sans-serif">RISC-V · 160 MHz · Wi-Fi 6</text>
        <text x={BOUNDS.w / 2} y={BOUNDS.h / 2 + 28} textAnchor="middle" fill="#6fae9f" fontSize="7" fontFamily="sans-serif">esp32sim · host bridge</text>
      </svg>
    </div>
  );
};
