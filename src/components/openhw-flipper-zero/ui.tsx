import React, { useMemo, useState } from 'react';

export const BOUNDS = { x: 0, y: 0, w: 360, h: 170 };

export const FlipperZeroUI = ({
    state,
    attrs,
    comp,
    updateComponentAttr,
    onInteract,
}: {
    state?: any;
    attrs?: any;
    comp?: any;
    updateComponentAttr?: (id: string, key: string, val: any) => void;
    onInteract?: (event: { type: string; button: string; pressed: boolean }) => void;
}) => {
    const [localButtons, setLocalButtons] = useState<Record<string, boolean>>({});
    const vram: number[] = Array.isArray(state?.vram) ? state.vram : [];
    const displayOn = Boolean(state?.displayOn);
    const inverted = Boolean(state?.inverted);
    const allPixelsOn = Boolean(state?.allPixelsOn);
    const backlight = state?.backlight !== false;
    const buttons = { ...(state?.buttons || {}), ...localButtons };
    const ledRgb = Array.isArray(state?.ledRgb) ? state.ledRgb : [255, 130, 0];
    const ledColor = `rgb(${ledRgb[0]}, ${ledRgb[1]}, ${ledRgb[2]})`;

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

    const press = (button: string, pressed: boolean) => {
        setLocalButtons((prev) => ({ ...prev, [button]: pressed }));
        const ev = { type: 'button', button, pressed };
        if (typeof onInteract === 'function') onInteract(ev);
        else if (typeof attrs?.onInteract === 'function') attrs.onInteract(ev);
        else if (typeof updateComponentAttr === 'function' && comp?.id) {
            updateComponentAttr(comp.id, 'lastButton', pressed ? button : 'NONE');
        }
    };

    const btnFill = (button: string, base: string) => (buttons[button] ? '#fdba74' : base);

    return (
        <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
            <svg width="100%" height="100%" viewBox="0 0 360 170" style={{ display: 'block' }} xmlns="http://www.w3.org/2000/svg">
                {/* Top 18-pin GPIO header */}
                <rect x="20" y="2" width="288" height="16" rx="3" fill="#1e293b" stroke="#475569" strokeWidth="1" />
                {Array.from({ length: 18 }).map((_, i) => (
                    <circle key={i} cx={28 + i * 16} cy={10} r="3" fill="#eab308" stroke="#713f12" strokeWidth="0.8" />
                ))}

                {/* Rounded Flipper Zero shell */}
                <rect x="6" y="16" width="348" height="148" rx="22" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth="2" />
                <rect x="6" y="56" width="6" height="68" rx="3" fill="#f97316" />
                <rect x="348" y="56" width="6" height="68" rx="3" fill="#f97316" />

                {/* Dark-grey LCD bezel + live 128x64 ST7565 canvas */}
                <rect x="22" y="34" width="166" height="104" rx="10" fill="#1f2937" stroke="#0f172a" strokeWidth="2" />
                <rect data-flipper-lcd="true" x="41" y="54" width="128" height="64" rx="2" fill={backlight ? '#fb923c' : '#451a03'} />
                {pixelPath && (
                    <g transform="translate(41, 54)">
                        <path d={pixelPath} fill="#1c1917" />
                    </g>
                )}

                {/* Status LED & branding */}
                <circle cx="32" cy="44" r="3.5" fill={ledColor} />
                <text x="105" y="47" textAnchor="middle" fill="#f97316" fontSize="8" fontFamily="monospace" fontWeight="bold">
                    FLIPPER ZERO
                </text>

                {/* Speaker grille */}
                {[0, 1, 2, 3].map((i) => (
                    <line key={i} x1="200" y1={134 + i * 5} x2="220" y2={134 + i * 5} stroke="#94a3b8" strokeWidth="1.8" strokeLinecap="round" />
                ))}

                {/* 5-way D-pad */}
                <circle cx="268" cy="84" r="36" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="2" />
                <circle
                    data-flipper-btn="UP"
                    cx="268" cy="60" r="9" fill={btnFill('UP', '#cbd5e1')} stroke="#64748b" strokeWidth="1"
                    style={{ cursor: 'pointer' }}
                    onMouseDown={() => press('UP', true)} onMouseUp={() => press('UP', false)}
                    onMouseLeave={() => buttons['UP'] && press('UP', false)}
                />
                <circle
                    data-flipper-btn="DOWN"
                    cx="268" cy="108" r="9" fill={btnFill('DOWN', '#cbd5e1')} stroke="#64748b" strokeWidth="1"
                    style={{ cursor: 'pointer' }}
                    onMouseDown={() => press('DOWN', true)} onMouseUp={() => press('DOWN', false)}
                    onMouseLeave={() => buttons['DOWN'] && press('DOWN', false)}
                />
                <circle
                    data-flipper-btn="LEFT"
                    cx="244" cy="84" r="9" fill={btnFill('LEFT', '#cbd5e1')} stroke="#64748b" strokeWidth="1"
                    style={{ cursor: 'pointer' }}
                    onMouseDown={() => press('LEFT', true)} onMouseUp={() => press('LEFT', false)}
                    onMouseLeave={() => buttons['LEFT'] && press('LEFT', false)}
                />
                <circle
                    data-flipper-btn="RIGHT"
                    cx="292" cy="84" r="9" fill={btnFill('RIGHT', '#cbd5e1')} stroke="#64748b" strokeWidth="1"
                    style={{ cursor: 'pointer' }}
                    onMouseDown={() => press('RIGHT', true)} onMouseUp={() => press('RIGHT', false)}
                    onMouseLeave={() => buttons['RIGHT'] && press('RIGHT', false)}
                />
                <circle
                    data-flipper-btn="OK"
                    cx="268" cy="84" r="13" fill={btnFill('OK', '#f97316')} stroke="#c2410c" strokeWidth="1.5"
                    style={{ cursor: 'pointer' }}
                    onMouseDown={() => press('OK', true)} onMouseUp={() => press('OK', false)}
                    onMouseLeave={() => buttons['OK'] && press('OK', false)}
                />

                {/* Back button */}
                <g
                    data-flipper-btn="BACK"
                    style={{ cursor: 'pointer' }}
                    onMouseDown={() => press('BACK', true)} onMouseUp={() => press('BACK', false)}
                    onMouseLeave={() => buttons['BACK'] && press('BACK', false)}
                >
                    <circle cx="320" cy="126" r="14" fill={btnFill('BACK', '#e2e8f0')} stroke="#94a3b8" strokeWidth="1.5" />
                    <path d="M 325 126 h -9 l 3 -3 m -3 3 l 3 3" fill="none" stroke="#334155" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </g>
            </svg>
        </div>
    );
};

export const FlipperZeroContextMenu = () => null;
