import React, { useEffect, useRef, useState } from 'react';

export const BOUNDS = { x: 0, y: 0, w: 300, h: 320 };

const LEFT_PINS = [
  { id: 'EN', y: 36 },
  { id: '0', y: 46.8 },
  { id: '6', y: 57.6 },
  { id: '7', y: 68.4 },
  { id: '8', y: 79.2 },
  { id: '9', y: 90 },
  { id: '10', y: 100.8 },
  { id: '11', y: 111.6 },
  { id: '12', y: 122.4 },
  { id: '13', y: 133.2 },
  { id: '14', y: 144 },
  { id: '25', y: 154.8 },
  { id: '26', y: 165.6 },
  { id: '27', y: 176.4 },
  { id: '32', y: 187.2 },
  { id: '33', y: 198 },
  { id: '34', y: 208.8 },
  { id: '35', y: 219.6 },
  { id: '36', y: 230.4 },
  { id: '40', y: 241.2 },
  { id: '42', y: 252 },
  { id: '43', y: 262.8 },
  { id: '45', y: 273.6 },
  { id: 'GND', y: 284.4 },
];

const RIGHT_PINS = [
  { id: '1', y: 36 },
  { id: '2', y: 46.8 },
  { id: '3', y: 57.6 },
  { id: '4', y: 68.4 },
  { id: '5', y: 79.2 },
  { id: '15', y: 90 },
  { id: '16', y: 100.8 },
  { id: '17', y: 111.6 },
  { id: '18', y: 122.4 },
  { id: '19', y: 133.2 },
  { id: '21', y: 144 },
  { id: '22', y: 154.8 },
  { id: '23', y: 165.6 },
  { id: '50', y: 176.4 },
  { id: '51', y: 187.2 },
  { id: '52', y: 198 },
  { id: '53', y: 208.8 },
  { id: '55', y: 219.6 },
  { id: '56', y: 230.4 },
  { id: 'GND.1', y: 241.2 },
  { id: 'GND.2', y: 252 },
  { id: '3V3', y: 262.8 },
  { id: '5V', y: 273.6 },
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
  const dispOn = Boolean(state?.displayOn);
  const rawVram = state?.vram;
  const vram: ArrayLike<number> = Array.isArray(rawVram) || ArrayBuffer.isView(rawVram) ? (rawVram as ArrayLike<number>) : [];
  const vramWidth = Number(state?.vramWidth ?? 96);
  const vramHeight = Number(state?.vramHeight ?? 96);
  const hasVram = dispOn && vram.length >= vramWidth * vramHeight && vramWidth > 0 && vramHeight > 0;
  const touched = Boolean(touchPreview?.active || state?.touched);
  const touchX = touchPreview?.active ? touchPreview.x : (state?.touchX ?? 0);
  const touchY = touchPreview?.active ? touchPreview.y : (state?.touchY ?? 0);
  const charge = Number(state?.charge ?? 80);
  const playing = Boolean(state?.isPlaying);
  const brightnessPct = Math.round((Number(state?.brightness ?? 0) / 255) * 100);
  const aiActive = Boolean(aiPressed || state?.keyL || state?.keyR || state?.motion);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !hasVram) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (canvas.width !== vramWidth) canvas.width = vramWidth;
    if (canvas.height !== vramHeight) canvas.height = vramHeight;
    const img = ctx.createImageData(vramWidth, vramHeight);
    const data = img.data;
    for (let i = 0; i < vramWidth * vramHeight; i++) {
      const rgb = vram[i] ?? 0;
      const o = i * 4;
      data[o] = (rgb >> 16) & 0xff;
      data[o + 1] = (rgb >> 8) & 0xff;
      data[o + 2] = rgb & 0xff;
      data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, [hasVram, vram, vramWidth, vramHeight]);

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
    onInteract?.(payload);
    attrs?.onInteract?.(payload);
    const compId = comp?.id ?? id;
    if (compId && updateComponentAttr) {
      updateComponentAttr(compId, 'touchEvent', { ...payload, ts: Date.now() });
    }
  };

  const handleScreenMouseDown = (e: React.MouseEvent<SVGRectElement>) => {
    e.stopPropagation();
    const { x, y } = mapPointerToScreen(e);
    setTouchPreview({ active: true, x, y });
    emitTouch('touch-down', x, y);
  };

  const handleScreenMouseMove = (e: React.MouseEvent<SVGRectElement>) => {
    if (!touchPreview?.active) return;
    e.stopPropagation();
    const { x, y } = mapPointerToScreen(e);
    setTouchPreview({ active: true, x, y });
    emitTouch('touch-move', x, y);
  };

  const handleScreenMouseUp = (e: React.MouseEvent<SVGRectElement>) => {
    if (!touchPreview?.active) return;
    e.stopPropagation();
    const { x, y } = mapPointerToScreen(e);
    setTouchPreview(null);
    emitTouch('touch-up', x, y);
  };

  const handleScreenMouseLeave = (e: React.MouseEvent<SVGRectElement>) => {
    if (!touchPreview?.active) return;
    const { x, y } = mapPointerToScreen(e);
    setTouchPreview(null);
    emitTouch('touch-up', x, y);
  };

  const handleAiButton = (pressed: boolean) => {
    setAiPressed(pressed);
    const payload = { type: pressed ? 'press' : 'release', key: 'l' };
    onInteract?.(payload);
    attrs?.onInteract?.(payload);
    const compId = comp?.id ?? id;
    if (compId && updateComponentAttr) {
      updateComponentAttr(compId, 'aiButton', pressed);
    }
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
        <rect x="2" y="2" width={BOUNDS.w - 4} height={BOUNDS.h - 4} rx="40" fill="url(#mosaicoBezel)" stroke="#94a3b8" strokeWidth="1.5" />
        <rect x="16" y="10" width={BOUNDS.w - 32} height={BOUNDS.h - 20} rx="34" fill="#ffffff" stroke="#cbd5e1" strokeWidth="0.9" />

        {/* Top label */}
        <text x={BOUNDS.w / 2} y="27" textAnchor="middle" fill="#334155" fontSize="9.5" fontWeight="bold" fontFamily="sans-serif">
          ESP-Mosaico · ESP32-S31
        </text>

        {/* Centered rounded-square black AMOLED screen (CO5300 480x480 + CST9220 touch) */}
        <rect
          x="55"
          y="42"
          width="190"
          height="190"
          rx="28"
          fill="#05070b"
          stroke={dispOn ? '#38bdf8' : '#1e293b'}
          strokeWidth="2.2"
          data-mosaico-screen="true"
          style={{ cursor: 'crosshair', pointerEvents: 'auto' }}
          onMouseDown={handleScreenMouseDown}
          onMouseMove={handleScreenMouseMove}
          onMouseUp={handleScreenMouseUp}
          onMouseLeave={handleScreenMouseLeave}
        />
        {!hasVram && (
          <>
            <rect x="62" y="49" width="176" height="176" rx="22" fill={dispOn ? '#0b192c' : '#090d14'} />
            <text x={BOUNDS.w / 2} y="124" textAnchor="middle" fill={dispOn ? '#e0f2fe' : '#64748b'} fontSize="10" fontWeight="bold" fontFamily="monospace">
              {dispOn ? `AMOLED ON` : 'CO5300 480x480'}
            </text>
            <text x={BOUNDS.w / 2} y="140" textAnchor="middle" fill={dispOn ? '#7dd3fc' : '#475569'} fontSize="8" fontFamily="monospace">
              {dispOn ? `${state?.written ?? 0} px · ${brightnessPct}%` : 'Standby'}
            </text>
            <text x={BOUNDS.w / 2} y="156" textAnchor="middle" fill={touched ? '#34d399' : '#475569'} fontSize="7.5" fontFamily="monospace">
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
            <rect x="55" y="246" width="58" height="22" rx="11" fill={aiActive ? '#0ea5e9' : '#e2e8f0'} stroke="#94a3b8" strokeWidth="0.8" />
            <text x="84" y="260" textAnchor="middle" fill={aiActive ? '#ffffff' : '#334155'} fontSize="7.5" fontWeight="bold" fontFamily="sans-serif">
              AI button
            </text>
          </g>

          <rect x="121" y="246" width="58" height="22" rx="11" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="0.8" />
          <text x="150" y="260" textAnchor="middle" fill="#334155" fontSize="7.5" fontWeight="bold" fontFamily="monospace">
            panel {brightnessPct}%
          </text>

          <rect x="187" y="246" width="58" height="22" rx="11" fill={playing ? '#10b981' : '#e2e8f0'} stroke="#94a3b8" strokeWidth="0.8" />
          <text x="216" y="260" textAnchor="middle" fill={playing ? '#ffffff' : '#334155'} fontSize="7.5" fontWeight="bold" fontFamily="sans-serif">
            motor
          </text>
        </g>

        <text x={BOUNDS.w / 2} y="286" textAnchor="middle" fill="#475569" fontSize="7" fontFamily="monospace">
          BAT {charge}% · SPK {playing ? 'ON' : 'IDLE'} · CAM {state?.frames ?? 0}f
        </text>

        {/* Border pins */}
        {LEFT_PINS.map((p) => (
          <g key={`L_${p.id}`}>
            <circle cx="7.5" cy={p.y} r="2.6" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.5" />
            <text x="13" y={p.y + 2} fill="#475569" fontSize="5.8" fontFamily="monospace">{p.id}</text>
          </g>
        ))}
        {RIGHT_PINS.map((p) => (
          <g key={`R_${p.id}`}>
            <circle cx="292.5" cy={p.y} r="2.6" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.5" />
            <text x="287" y={p.y + 2} textAnchor="end" fill="#475569" fontSize="5.8" fontFamily="monospace">{p.id}</text>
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
            left: 62,
            top: 49,
            width: 176,
            height: 176,
            borderRadius: 22,
            pointerEvents: 'none',
            imageRendering: 'pixelated',
            zIndex: 2,
          }}
        />
      )}
      {hasVram && touched && (
        <div
          style={{
            position: 'absolute',
            left: 72,
            top: 202,
            width: 156,
            textAlign: 'center',
            color: '#34d399',
            background: 'rgba(5, 7, 11, 0.72)',
            borderRadius: 6,
            padding: '1px 4px',
            fontSize: 8,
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
