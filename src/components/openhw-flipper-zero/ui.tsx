import React, { useEffect, useRef, useState } from 'react';

export const BOUNDS = { x: 0, y: 0, w: 436, h: 192 };

const LCD_X = 47;
const LCD_Y = 58;
const LCD_W = 168;
const LCD_H = 84;
const LCD_VRAM_BYTES = 1024;
const LCD_SAB_CTRL_OFFSET = 1024;

// Amber ST7565 palette (RGBA)
const FG_R = 0x1c, FG_G = 0x19, FG_B = 0x17;
const BG_ON_R = 0xff, BG_ON_G = 0x8a, BG_ON_B = 0x00;
const BG_OFF_R = 0x45, BG_OFF_G = 0x1a, BG_OFF_B = 0x03;

function renderSt7565ToCanvas(
    ctx: CanvasRenderingContext2D,
    img: ImageData,
    vram: ArrayLike<number>,
    displayOn: boolean,
    inverted: boolean,
    allPixelsOn: boolean,
    backlight: boolean,
): void {
    const data = img.data;
    const bgR = backlight ? BG_ON_R : BG_OFF_R;
    const bgG = backlight ? BG_ON_G : BG_OFF_G;
    const bgB = backlight ? BG_ON_B : BG_OFF_B;
    const hasVram = displayOn && vram && vram.length >= LCD_VRAM_BYTES;
    for (let y = 0; y < 64; y++) {
        const pageOff = (y >> 3) * 128;
        const mask = 1 << (y & 7);
        const rowOut = y * 128 * 4;
        for (let x = 0; x < 128; x++) {
            const lit = hasVram && (allPixelsOn || (((vram[pageOff + x] & mask) !== 0) !== inverted));
            const i = rowOut + x * 4;
            if (lit) {
                data[i] = FG_R; data[i + 1] = FG_G; data[i + 2] = FG_B; data[i + 3] = 255;
            } else {
                data[i] = bgR; data[i + 1] = bgG; data[i + 2] = bgB; data[i + 3] = 255;
            }
        }
    }
    ctx.putImageData(img, 0, 0);
}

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
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const imgRef = useRef<ImageData | null>(null);
    const lastSabFrameRef = useRef<number>(-1);

    const vramSab: SharedArrayBuffer | null =
        typeof SharedArrayBuffer !== 'undefined' && state?.vramSab instanceof SharedArrayBuffer
            ? state.vramSab
            : null;
    const vram: ArrayLike<number> = Array.isArray(state?.vram) || state?.vram instanceof Uint8Array ? state.vram : [];
    const displayOn = Boolean(state?.displayOn);
    const inverted = Boolean(state?.inverted);
    const allPixelsOn = Boolean(state?.allPixelsOn);
    const backlight = state?.backlight !== false;
    const buttons = { ...(state?.buttons || {}), ...localButtons };
    const ledRgb = Array.isArray(state?.ledRgb) ? state.ledRgb : [255, 130, 0];
    const ledColor = `rgb(${ledRgb[0]}, ${ledRgb[1]}, ${ledRgb[2]})`;

    // Zero-copy SharedArrayBuffer rAF loop (zero postMessage cloning, zero SVG rebuild)
    useEffect(() => {
        if (!vramSab) return;
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) return;
        if (!imgRef.current) imgRef.current = ctx.createImageData(128, 64);
        const sabBytes = new Uint8Array(vramSab, 0, LCD_VRAM_BYTES);
        const sabCtrl = new Int32Array(vramSab, LCD_SAB_CTRL_OFFSET, 2);
        let raf = 0;
        let cancelled = false;
        lastSabFrameRef.current = -1;
        const tick = () => {
            if (cancelled) return;
            const frame = Atomics.load(sabCtrl, 0);
            if (frame !== lastSabFrameRef.current) {
                lastSabFrameRef.current = frame;
                const flags = Atomics.load(sabCtrl, 1);
                renderSt7565ToCanvas(
                    ctx,
                    imgRef.current!,
                    sabBytes,
                    (flags & 1) !== 0,
                    (flags & 2) !== 0,
                    (flags & 4) !== 0,
                    (flags & 8) !== 0,
                );
            }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => {
            cancelled = true;
            if (raf) cancelAnimationFrame(raf);
        };
    }, [vramSab]);

    // Fallback: draw from state.vram when SharedArrayBuffer is unavailable
    useEffect(() => {
        if (vramSab) return;
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) return;
        if (!imgRef.current) imgRef.current = ctx.createImageData(128, 64);
        renderSt7565ToCanvas(ctx, imgRef.current, vram, displayOn, inverted, allPixelsOn, backlight);
    }, [vramSab, vram, displayOn, inverted, allPixelsOn, backlight]);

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

                {/* Amber 2:1 ST7565 LCD active area (168x84 backing rect; pixels drawn by crisp <canvas>) */}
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
            <canvas
                ref={canvasRef}
                data-flipper-lcd-canvas="true"
                width={128}
                height={64}
                style={{
                    position: 'absolute',
                    left: LCD_X,
                    top: LCD_Y,
                    width: LCD_W,
                    height: LCD_H,
                    borderRadius: 3,
                    imageRendering: 'pixelated',
                    pointerEvents: 'none',
                }}
            />
        </div>
    );
};

export const FlipperZeroContextMenu = () => null;
