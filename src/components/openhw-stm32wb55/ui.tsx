import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 140, h: 320 };

export const STM32WB55UI = ({ state }: { state?: any }) => {
    const ledOn = Boolean(state?.builtInLed);

    return (
        <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
            <svg viewBox="0 0 140 320" width="100%" height="100%" style={{ display: 'block' }} xmlns="http://www.w3.org/2000/svg">
                <rect x="4" y="4" width="132" height="312" rx="8" fill="#0f172a" stroke="#f97316" strokeWidth="1.5" />
                <rect x="36" y="96" width="68" height="68" rx="4" fill="#1e293b" stroke="#475569" />
                <text x="70" y="126" textAnchor="middle" fill="#fdba74" fontSize="9" fontFamily="monospace" fontWeight="bold">
                    STM32WB55
                </text>
                <text x="70" y="140" textAnchor="middle" fill="#94a3b8" fontSize="7" fontFamily="monospace">
                    RGV6 · 64MHz
                </text>
                <circle cx="70" cy="40" r="4" fill={ledOn ? '#fb923c' : '#334155'} />
                <text x="70" y="295" textAnchor="middle" fill="#cbd5e1" fontSize="7" fontFamily="monospace">
                    FLIPPER MCU
                </text>
            </svg>
        </div>
    );
};

