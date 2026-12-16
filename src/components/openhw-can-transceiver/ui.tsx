import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 100, h: 64 };

export const CanTransceiverUI = ({ state, attrs }: { state?: any; attrs?: any }) => {
    const channel = String(state?.channel || attrs?.channel || 'CAN1');
    const variant = String(state?.variant || attrs?.variant || 'TJA1050');
    const rxCount = Number(state?.rxCount ?? 0);

    return (
        <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
            <svg width="100%" height="100%" viewBox="0 0 100 64" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
                <rect x="1" y="1" width="98" height="62" rx="5" fill="#0f172a" stroke="#38bdf8" strokeWidth="1.2" />
                <text x="8" y="17" fill="#93c5fd" fontSize="8.5" fontFamily="monospace" fontWeight="bold">
                    {channel} · {variant}
                </text>
                <text x="8" y="32" fill="#f8fafc" fontSize="8" fontFamily="monospace">
                    {state?.ready ? 'READY' : 'IDLE'} · RX:{rxCount}
                </text>
                <text x="8" y="47" fill="#94a3b8" fontSize="7" fontFamily="monospace">
                    VCC GND TX RX
                </text>
            </svg>
        </div>
    );
};

export const CanTransceiverContextMenu = () => null;
