import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 100, h: 64 };

export const CanTransceiverUI = ({ state }: { state?: any }) => (
    <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
        <svg width="100%" height="100%" viewBox="0 0 100 64" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
            <rect x="1" y="1" width="98" height="62" rx="5" fill="#0f172a" stroke="#334155" />
            <text x="8" y="20" fill="#93c5fd" fontSize="9" fontFamily="monospace">openhw-can-transceiver</text>
            <text x="8" y="36" fill="#f8fafc" fontSize="8" fontFamily="monospace">{state?.ready ? 'READY' : 'IDLE'}</text>
        </svg>
    </div>
);

export const CanTransceiverContextMenu = () => null;
