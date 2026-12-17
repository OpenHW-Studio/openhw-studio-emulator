import React, { useMemo } from 'react';

export const BOUNDS = { x: 0, y: 0, w: 180, h: 116 };

export const St7565UI = ({ state }: { state?: any }) => {
    const vram: number[] = Array.isArray(state?.vram) ? state.vram : [];
    const displayOn = Boolean(state?.displayOn);
    const inverted = Boolean(state?.inverted);
    const allPixelsOn = Boolean(state?.allPixelsOn);
    const backlight = state?.backlight !== false;

    const pixelPath = useMemo(() => {
        if (!displayOn || vram.length < 1024) return '';
        let d = '';
        for (let page = 0; page < 8; page++) {
            for (let x = 0; x < 128; x++) {
                const b = vram[page * 128 + x] & 0xff;
                if (!b && !inverted && !allPixelsOn) continue;
                for (let bit = 0; bit < 8; bit++) {
                    const lit = allPixelsOn || (((b >> bit) & 1) !== 0) !== inverted;
                    if (lit) {
                        const y = page * 8 + bit;
                        d += `M ${x} ${y} h 1 v 1 h -1 Z `;
                    }
                }
            }
        }
        return d;
    }, [vram, displayOn, inverted, allPixelsOn]);

    const bgColor = backlight ? '#fb923c' : '#451a03';
    const pxColor = '#1c1917';

    return (
        <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
            <svg width="100%" height="100%" viewBox="0 0 180 116" style={{ display: 'block', pointerEvents: 'none' }} xmlns="http://www.w3.org/2000/svg">
                <rect x="2" y="2" width="176" height="112" rx="6" fill="#1e293b" stroke="#475569" strokeWidth="1.5" />
                <rect x="14" y="10" width="152" height="82" rx="4" fill="#0f172a" stroke="#334155" />
                <rect x="26" y="19" width="128" height="64" rx="2" fill={bgColor} />
                {pixelPath && (
                    <g transform="translate(26, 19)">
                        <path d={pixelPath} fill={pxColor} />
                    </g>
                )}
                <text x="90" y="103" textAnchor="middle" fill="#cbd5e1" fontSize="7" fontFamily="monospace">
                    ST7565 128x64
                </text>
            </svg>
        </div>
    );
};

export const St7565ContextMenu = () => null;

