import React, { useEffect, useRef, useState } from 'react';

export const BOUNDS = { x: 0, y: 0, w: 390, h: 430 };

const LEFT_PINS = [
  { id: 'EN', y: 42 },
  { id: '0', y: 57 },
  { id: '6', y: 72 },
  { id: '7', y: 87 },
  { id: '8', y: 102 },
  { id: '9', y: 117 },
  { id: '10', y: 132 },
  { id: '11', y: 147 },
  { id: '12', y: 162 },
  { id: '13', y: 177 },
  { id: '14', y: 192 },
  { id: '25', y: 207 },
  { id: '26', y: 222 },
  { id: '27', y: 237 },
  { id: '32', y: 252 },
  { id: '33', y: 267 },
  { id: '34', y: 282 },
  { id: '35', y: 297 },
  { id: '36', y: 312 },
  { id: '40', y: 327 },
  { id: '42', y: 342 },
  { id: '43', y: 357 },
  { id: '45', y: 372 },
  { id: 'GND', y: 387 },
];

const RIGHT_PINS = [
  { id: '1', y: 42 },
  { id: '2', y: 57 },
  { id: '3', y: 72 },
  { id: '4', y: 87 },
  { id: '5', y: 102 },
  { id: '15', y: 117 },
  { id: '16', y: 132 },
  { id: '17', y: 147 },
  { id: '18', y: 162 },
  { id: '19', y: 177 },
  { id: '21', y: 192 },
  { id: '22', y: 207 },
  { id: '23', y: 222 },
  { id: '50', y: 237 },
  { id: '51', y: 252 },
  { id: '52', y: 267 },
  { id: '53', y: 282 },
  { id: '55', y: 297 },
  { id: '56', y: 312 },
  { id: 'GND.1', y: 327 },
  { id: 'GND.2', y: 342 },
  { id: '3V3', y: 357 },
  { id: '5V', y: 372 },
];

export const ESP32MosaicoUI = ({
  id,
  comp,
  attrs,
  state,
  isRunning,
  updateComponentAttr,
  onInteract,
}: {
  id?: string;
  comp?: any;
  attrs?: any;
  state?: any;
  isRunning?: boolean;
  updateComponentAttr?: (compId: string, key: string, value: any) => void;
  onInteract?: (event: any) => void;
}) => {
  void isRunning;
  const [touchPreview, setTouchPreview] = useState<{ active: boolean; x: number; y: number } | null>(null);
  const [aiPressed, setAiPressed] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const touchActiveRef = useRef(false);
  const lastMoveRef = useRef<{ x: number; y: number; ts: number }>({ x: -1, y: -1, ts: 0 });
  const aiPressedRef = useRef(false);
  const imageDataRef = useRef<ImageData | null>(null);
  const lastPaintedVramRef = useRef<unknown>(null);
  const dispOn = Boolean(state?.displayOn);
  const rawVram = state?.vram;
  const vramWidth = Number(state?.vramWidth ?? 480);
  const vramHeight = Number(state?.vramHeight ?? 480);
  const pixelCount = vramWidth > 0 && vramHeight > 0 ? vramWidth * vramHeight : 0;
  const vramLen = rawVram && typeof (rawVram as any).length === 'number' ? Number((rawVram as any).length) : 0;
  const isRgba = vramLen >= pixelCount * 4 && pixelCount > 0;
  const isRgb = !isRgba && vramLen >= pixelCount * 3 && pixelCount > 0;
  const isPacked = !isRgba && !isRgb && vramLen >= pixelCount && pixelCount > 0;
  const hasVram = dispOn && (isRgba || isRgb || isPacked);
  const touched = Boolean(touchPreview?.active || state?.touched);
  const touchX = touchPreview?.active ? touchPreview.x : (state?.touchX ?? 0);
  const touchY = touchPreview?.active ? touchPreview.y : (state?.touchY ?? 0);
  const charge = Number(state?.charge ?? 80);
  const playing = Boolean(state?.isPlaying);
  const brightnessPct = Math.round((Number(state?.brightness ?? 0) / 255) * 100);
  const aiActive = Boolean(aiPressed || state?.keyL || state?.keyR || state?.motion);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !hasVram || !rawVram) return;
    if (lastPaintedVramRef.current === rawVram && canvas.width === vramWidth && canvas.height === vramHeight) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (canvas.width !== vramWidth) canvas.width = vramWidth;
    if (canvas.height !== vramHeight) canvas.height = vramHeight;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    let img = imageDataRef.current;
    if (!img || img.width !== vramWidth || img.height !== vramHeight) {
      img = ctx.createImageData(vramWidth, vramHeight);
      imageDataRef.current = img;
    }
    const data = img.data;
    if (isRgba) {
      const src = rawVram as ArrayLike<number>;
      if (src instanceof Uint8ClampedArray || src instanceof Uint8Array) {
        data.set(src.subarray(0, pixelCount * 4));
      } else {
        for (let i = 0; i < pixelCount * 4; i++) data[i] = src[i] ?? 0;
      }
    } else if (isRgb) {
      const src = rawVram as ArrayLike<number>;
      for (let i = 0; i < pixelCount; i++) {
        const s = i * 3;
        const o = i * 4;
        data[o] = src[s] ?? 0;
        data[o + 1] = src[s + 1] ?? 0;
        data[o + 2] = src[s + 2] ?? 0;
        data[o + 3] = 255;
      }
    } else {
      const src = rawVram as ArrayLike<number>;
      for (let i = 0; i < pixelCount; i++) {
        const rgb = src[i] ?? 0;
        const o = i * 4;
        data[o] = (rgb >> 16) & 0xff;
        data[o + 1] = (rgb >> 8) & 0xff;
        data[o + 2] = rgb & 0xff;
        data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    lastPaintedVramRef.current = rawVram;
  }, [hasVram, rawVram, vramWidth, vramHeight, pixelCount, isRgba, isRgb]);

  const mapPointerToScreen = (e: React.MouseEvent<SVGRectElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 240, y: 240 };
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return {
      x: Math.round(nx * 480),
      y: Math.round(ny * 480),
    };
  };

  const emitTouch = (type: 'touch-down' | 'touch-move' | 'touch-up', x: number, y: number) => {
    const payload = { type, x, y };
    if (onInteract) onInteract(payload);
    else attrs?.onInteract?.(payload);
  };

  const handleScreenMouseDown = (e: React.MouseEvent<SVGRectElement>) => {
    e.stopPropagation();
    const { x, y } = mapPointerToScreen(e);
    touchActiveRef.current = true;
    lastMoveRef.current = { x, y, ts: Date.now() };
    setTouchPreview({ active: true, x, y });
    emitTouch('touch-down', x, y);
  };

  const handleScreenMouseMove = (e: React.MouseEvent<SVGRectElement>) => {
    if (!touchActiveRef.current) return;
    e.stopPropagation();
    const { x, y } = mapPointerToScreen(e);
    const now = Date.now();
    const prev = lastMoveRef.current;
    if (x === prev.x && y === prev.y) return;
    if (now - prev.ts < 16) return;
    lastMoveRef.current = { x, y, ts: now };
    setTouchPreview({ active: true, x, y });
    emitTouch('touch-move', x, y);
  };

  const handleScreenMouseUp = (e: React.MouseEvent<SVGRectElement>) => {
    if (!touchActiveRef.current) return;
    e.stopPropagation();
    touchActiveRef.current = false;
    const { x, y } = mapPointerToScreen(e);
    setTouchPreview(null);
    emitTouch('touch-up', x, y);
  };

  const handleScreenMouseLeave = (e: React.MouseEvent<SVGRectElement>) => {
    if (!touchActiveRef.current) return;
    touchActiveRef.current = false;
    const { x, y } = mapPointerToScreen(e);
    setTouchPreview(null);
    emitTouch('touch-up', x, y);
  };

  const handleAiButton = (pressed: boolean) => {
    if (aiPressedRef.current === pressed) return;
    aiPressedRef.current = pressed;
    setAiPressed(pressed);
    const payload = { type: pressed ? 'press' : 'release', key: 'l' };
    if (onInteract) onInteract(payload);
    else attrs?.onInteract?.(payload);
  };

  return (
    <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }} data-mosaico-has-vram={hasVram ? 'true' : 'false'}>
      <svg width="100%" height="100%" viewBox={`0 0 ${BOUNDS.w} ${BOUNDS.h}`}
           xmlns="http://www.w3.org/2000/svg" style={{ display: 'block', pointerEvents: 'none', position: 'relative', zIndex: 1 }}>
        <defs>
          <linearGradient id="mosaicoBezel" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#f8fafc" />
            <stop offset="55%" stopColor="#e2e8f0" />
            <stop offset="100%" stopColor="#cbd5e1" />
          </linearGradient>
        </defs>

        {/* Squircle white/silver outer bezel */}
        <rect x="2" y="2" width={BOUNDS.w - 4} height={BOUNDS.h - 4} rx="48" fill="url(#mosaicoBezel)" stroke="#94a3b8" strokeWidth="1.5" />
        <rect x="18" y="12" width={BOUNDS.w - 36} height={BOUNDS.h - 24} rx="40" fill="#ffffff" stroke="#cbd5e1" strokeWidth="0.9" />

        {/* Top label */}
        <text x={BOUNDS.w / 2} y="32" textAnchor="middle" fill="#334155" fontSize="11" fontWeight="bold" fontFamily="sans-serif">
          ESP-Mosaico · ESP32-S31
        </text>

        {/* Centered rounded-square black AMOLED screen (CO5300 480x480 + CST9220 touch) */}
        <rect
          x="60"
          y="50"
          width="270"
          height="270"
          rx="36"
          fill="#05070b"
          stroke={dispOn ? '#38bdf8' : '#1e293b'}
          strokeWidth="2.5"
          data-mosaico-screen="true"
          style={{ cursor: 'crosshair', pointerEvents: 'auto' }}
          onMouseDown={handleScreenMouseDown}
          onMouseMove={handleScreenMouseMove}
          onMouseUp={handleScreenMouseUp}
          onMouseLeave={handleScreenMouseLeave}
        />
        {!hasVram && (
          <>
            <rect x="69" y="59" width="252" height="252" rx="28" fill={dispOn ? '#0b192c' : '#090d14'} />
            <text x={BOUNDS.w / 2} y="170" textAnchor="middle" fill={dispOn ? '#e0f2fe' : '#64748b'} fontSize="12" fontWeight="bold" fontFamily="monospace">
              {dispOn ? `AMOLED ON` : 'CO5300 480x480'}
            </text>
            <text x={BOUNDS.w / 2} y="190" textAnchor="middle" fill={dispOn ? '#7dd3fc' : '#475569'} fontSize="9.5" fontFamily="monospace">
              {dispOn ? `${state?.written ?? 0} px · ${brightnessPct}%` : 'Standby'}
            </text>
            <text x={BOUNDS.w / 2} y="210" textAnchor="middle" fill={touched ? '#34d399' : '#475569'} fontSize="9" fontFamily="monospace">
              {touched ? `TOUCH (${touchX}, ${touchY})` : 'CST9220 Touch'}
            </text>
          </>
        )}

        {/* Bottom status pills: AI button, panel %, motor/audio/battery */}
        <g>
          <g
            data-mosaico-ai-btn="true"
            style={{ cursor: 'pointer', pointerEvents: 'auto' }}
            onMouseDown={(e) => {
              e.stopPropagation();
              handleAiButton(true);
            }}
            onMouseUp={(e) => {
              e.stopPropagation();
              handleAiButton(false);
            }}
            onMouseLeave={() => {
              if (aiPressed) handleAiButton(false);
            }}
          >
            <rect x="60" y="334" width="82" height="26" rx="13" fill={aiActive ? '#0ea5e9' : '#e2e8f0'} stroke="#94a3b8" strokeWidth="0.9" />
            <text x="101" y="350" textAnchor="middle" fill={aiActive ? '#ffffff' : '#334155'} fontSize="9" fontWeight="bold" fontFamily="sans-serif">
              AI button
            </text>
          </g>

          <rect x="154" y="334" width="82" height="26" rx="13" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="0.9" />
          <text x="195" y="350" textAnchor="middle" fill="#334155" fontSize="9" fontWeight="bold" fontFamily="monospace">
            panel {brightnessPct}%
          </text>

          <rect x="248" y="334" width="82" height="26" rx="13" fill={playing ? '#10b981' : '#e2e8f0'} stroke="#94a3b8" strokeWidth="0.9" />
          <text x="289" y="350" textAnchor="middle" fill={playing ? '#ffffff' : '#334155'} fontSize="9" fontWeight="bold" fontFamily="sans-serif">
            motor
          </text>
        </g>

        <text x={BOUNDS.w / 2} y="378" textAnchor="middle" fill="#475569" fontSize="8.5" fontFamily="monospace">
          BAT {charge}% · SPK {playing ? 'ON' : 'IDLE'} · CAM {state?.frames ?? 0}f
        </text>

        {/* Border pins (15px uniform pitch matching Arduino Uno) */}
        {LEFT_PINS.map((p) => (
          <g key={`L_${p.id}`}>
            <circle cx="9" cy={p.y} r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" />
            <text x="16" y={p.y + 2.5} fill="#475569" fontSize="7" fontFamily="monospace">{p.id}</text>
          </g>
        ))}
        {RIGHT_PINS.map((p) => (
          <g key={`R_${p.id}`}>
            <circle cx="381" cy={p.y} r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" />
            <text x="374" y={p.y + 2.5} textAnchor="end" fill="#475569" fontSize="7" fontFamily="monospace">{p.id}</text>
          </g>
        ))}
      </svg>
      {hasVram && (
        <canvas
          ref={canvasRef}
          data-mosaico-canvas="true"
          width={vramWidth}
          height={vramHeight}
          style={{
            position: 'absolute',
            left: 69,
            top: 59,
            width: 252,
            height: 252,
            borderRadius: 28,
            pointerEvents: 'none',
            imageRendering: 'auto',
            zIndex: 2,
          }}
        />
      )}
      {hasVram && touched && (
        <div
          style={{
            position: 'absolute',
            left: 95,
            top: 284,
            width: 200,
            textAlign: 'center',
            color: '#34d399',
            background: 'rgba(5, 7, 11, 0.72)',
            borderRadius: 8,
            padding: '2px 6px',
            fontSize: 9.5,
            fontFamily: 'monospace',
            pointerEvents: 'none',
            zIndex: 3,
          }}
        >
          {`TOUCH (${touchX}, ${touchY})`}
        </div>
      )}
    </div>
  );
};
