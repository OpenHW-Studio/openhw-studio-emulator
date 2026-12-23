import React, { useMemo, useState } from 'react';

export const BOUNDS = { x: 0, y: 0, w: 436, h: 192 };

const LCD_X = 47;
const LCD_Y = 58;
const LCD_W = 168;
const LCD_H = 84;
const LCD_SCALE = LCD_W / 128; // exact 2:1 scale factor (1.3125x)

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
        const parts: string[] = [];
        for (let y = 0; y < 64; y++) {
            const pageOffset = (y >> 3) * 128;
            const mask = 1 << (y & 7);
            let runStart = -1;
            for (let x = 0; x < 128; x++) {
                const bit = (vram[pageOffset + x] & mask) !== 0;
                const lit = allPixelsOn || (bit !== inverted);
                if (lit) {
                    if (runStart < 0) runStart = x;
                } else if (runStart >= 0) {
                    parts.push(`M${runStart} ${y}h${x - runStart}v1h${runStart - x}z`);
                    runStart = -1;
                }
            }
            if (runStart >= 0) {
                parts.push(`M${runStart} ${y}h${128 - runStart}v1h${runStart - 128}z`);
            }
        }
        return parts.join('');
    }, [vram, displayOn, inverted, allPixelsOn]);

    const press = (button: string, pressed: boolean, e?: React.PointerEvent<SVGElement>) => {
        if (e) {
            e.stopPropagation();
            if (pressed) {
                try { (e.currentTarget as Element).setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
            }
        }
        setLocalButtons((prev) => (prev[button] === pressed ? prev : { ...prev, [button]: pressed }));
        const ev = { type: 'button', button, pressed };
        if (typeof onInteract === 'function') onInteract(ev);
        else if (typeof attrs?.onInteract === 'function') attrs.onInteract(ev);
        else if (typeof updateComponentAttr === 'function' && comp?.id) {
            updateComponentAttr(comp.id, 'lastButton', pressed ? button : 'NONE');
        }
    };

    const btnHandlers = (button: string) => ({
        style: { cursor: 'pointer', touchAction: 'none' as const },
        onPointerDown: (e: React.PointerEvent<SVGElement>) => press(button, true, e),
        onPointerUp: (e: React.PointerEvent<SVGElement>) => press(button, false, e),
        onPointerCancel: (e: React.PointerEvent<SVGElement>) => press(button, false, e),
        onPointerLeave: () => setLocalButtons((prev) => (prev[button] ? { ...prev, [button]: false } : prev)),
    });

    const btnFill = (button: string, base: string, active = '#fdba74') => (buttons[button] ? active : base);

    return (
        <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
            <svg width="100%" height="100%" viewBox="0 0 436 192" style={{ display: 'block' }} xmlns="http://www.w3.org/2000/svg">
                {/* Top 18-pin GPIO header (15px uniform pitch matching UNO) */}
                <rect x="18" y="2" width="275" height="16" rx="3" fill="#1e293b" stroke="#475569" strokeWidth="1" />
                {Array.from({ length: 18 }).map((_, i) => (
                    <circle key={i} cx={28 + i * 15} cy={10} r="3" fill="#eab308" stroke="#713f12" strokeWidth="0.8" />
                ))}

                {/* Outer horizontal Flipper Zero body (100x40mm ~2.5:1 ratio) */}
                <rect x="8" y="18" width="420" height="166" rx="26" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="2" />
                <rect x="13" y="23" width="410" height="156" rx="22" fill="none" stroke="#e2e8f0" strokeWidth="1.5" />

                {/* Left IR window & orange side accent */}
                <rect x="8" y="54" width="6" height="44" rx="3" fill="#0f172a" />
                <rect x="8" y="108" width="6" height="42" rx="3" fill="#ff8200" />
                {/* Right orange bumper & lanyard slot */}
                <rect x="422" y="64" width="6" height="72" rx="3" fill="#ff8200" />
                <rect x="411" y="42" width="7" height="22" rx="3.5" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="1" />

                {/* Dark charcoal LCD bezel */}
                <rect x="28" y="38" width="206" height="116" rx="14" fill="#18181b" stroke="#09090b" strokeWidth="2" />
                <rect x="33" y="43" width="196" height="106" rx="10" fill="none" stroke="#27272a" strokeWidth="1" />

                {/* Amber 2:1 ST7565 LCD active area (168x84, crisp integer-ratio scale from 128x64) */}
                <rect
                    data-flipper-lcd="true"
                    x={LCD_X}
                    y={LCD_Y}
                    width={LCD_W}
                    height={LCD_H}
                    rx="3"
                    fill={backlight ? '#ff8a00' : '#451a03'}
                    stroke="#c2410c"
                    strokeWidth="1"
                />
                {pixelPath && (
                    <g transform={`translate(${LCD_X}, ${LCD_Y}) scale(${LCD_SCALE})`}>
                        <path d={pixelPath} fill="#1c1917" />
                    </g>
                )}

                {/* Status RGB LED & FLIPPER branding */}
                <circle cx="44" cy="48" r="3.5" fill={ledColor} stroke="#7c2d12" strokeWidth="0.6" />
                <text
                    x="131"
                    y="51"
                    textAnchor="middle"
                    fill="#ff8200"
                    fontSize="8.5"
                    fontFamily="sans-serif"
                    fontWeight="700"
                    letterSpacing="1.6"
                >
                    FLIPPER ZERO
                </text>

                {/* Bottom speaker grille slots */}
                <line x1="76" y1="166" x2="108" y2="166" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" />
                <line x1="115" y1="166" x2="147" y2="166" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" />
                <line x1="154" y1="166" x2="186" y2="166" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" />

                {/* Circular 5-way D-pad dish */}
                <circle cx="316" cy="96" r="46" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="2" />
                <circle cx="316" cy="96" r="40" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth="1" />

                {/* Subtle diagonal segment dividers */}
                <line x1="286" y1="66" x2="346" y2="126" stroke="#cbd5e1" strokeWidth="0.9" />
                <line x1="346" y1="66" x2="286" y2="126" stroke="#cbd5e1" strokeWidth="0.9" />

                {/* UP sector */}
                <g data-flipper-btn="UP" {...btnHandlers('UP')}>
                    <path d="M 316 96 L 288 68 A 40 40 0 0 1 344 68 Z" fill={btnFill('UP', 'transparent', 'rgba(255,130,0,0.28)')} />
                    <path d="M 316 61 l -5.5 6.5 h 11 z" fill={buttons['UP'] ? '#c2410c' : '#475569'} />
                </g>

                {/* DOWN sector */}
                <g data-flipper-btn="DOWN" {...btnHandlers('DOWN')}>
                    <path d="M 316 96 L 344 124 A 40 40 0 0 1 288 124 Z" fill={btnFill('DOWN', 'transparent', 'rgba(255,130,0,0.28)')} />
                    <path d="M 316 131 l -5.5 -6.5 h 11 z" fill={buttons['DOWN'] ? '#c2410c' : '#475569'} />
                </g>

                {/* LEFT sector */}
                <g data-flipper-btn="LEFT" {...btnHandlers('LEFT')}>
                    <path d="M 316 96 L 288 124 A 40 40 0 0 1 288 68 Z" fill={btnFill('LEFT', 'transparent', 'rgba(255,130,0,0.28)')} />
                    <path d="M 281 96 l 6.5 -5.5 v 11 z" fill={buttons['LEFT'] ? '#c2410c' : '#475569'} />
                </g>

                {/* RIGHT sector */}
                <g data-flipper-btn="RIGHT" {...btnHandlers('RIGHT')}>
                    <path d="M 316 96 L 344 68 A 40 40 0 0 1 344 124 Z" fill={btnFill('RIGHT', 'transparent', 'rgba(255,130,0,0.28)')} />
                    <path d="M 351 96 l -6.5 -5.5 v 11 z" fill={buttons['RIGHT'] ? '#c2410c' : '#475569'} />
                </g>

                {/* Center OK button */}
                <g data-flipper-btn="OK" {...btnHandlers('OK')}>
                    <circle cx="316" cy="96" r="19" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="1" />
                    <circle cx="316" cy="96" r="16" fill={btnFill('OK', '#ff8200', '#ea580c')} stroke="#c2410c" strokeWidth="1.4" />
                    <circle cx="316" cy="96" r="12" fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="1" />
                </g>

                {/* Back button tucked bottom-right of D-pad */}
                <g data-flipper-btn="BACK" {...btnHandlers('BACK')}>
                    <circle cx="378" cy="138" r="17" fill={btnFill('BACK', '#e2e8f0', '#fdba74')} stroke="#94a3b8" strokeWidth="1.6" />
                    <path
                        d="M 384 140 h -9 a 3 3 0 0 1 0 -6 h 7 m -4 -3 l -3 3 l 3 3"
                        fill="none"
                        stroke="#334155"
                        strokeWidth="1.7"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    />
                </g>
            </svg>
        </div>
    );
};

export const FlipperZeroContextMenu = () => null;
