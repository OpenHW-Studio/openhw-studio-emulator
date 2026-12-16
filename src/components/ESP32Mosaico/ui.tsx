import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 220, h: 420 };

const LEFT_PINS = [
  { id: 'EN', y: 37.5 },
  { id: '0', y: 52.5 },
  { id: '6', y: 67.5 },
  { id: '7', y: 82.5 },
  { id: '8', y: 97.5 },
  { id: '9', y: 112.5 },
  { id: '10', y: 127.5 },
  { id: '11', y: 142.5 },
  { id: '12', y: 157.5 },
  { id: '13', y: 172.5 },
  { id: '14', y: 187.5 },
  { id: '25', y: 202.5 },
  { id: '26', y: 217.5 },
  { id: '27', y: 232.5 },
  { id: '32', y: 247.5 },
  { id: '33', y: 262.5 },
  { id: '34', y: 277.5 },
  { id: '35', y: 292.5 },
  { id: '36', y: 307.5 },
  { id: '40', y: 322.5 },
  { id: '42', y: 337.5 },
  { id: '43', y: 352.5 },
  { id: '45', y: 367.5 },
  { id: 'GND', y: 382.5 },
];

const RIGHT_PINS = [
  { id: '1', y: 37.5 },
  { id: '2', y: 52.5 },
  { id: '3', y: 67.5 },
  { id: '4', y: 82.5 },
  { id: '5', y: 97.5 },
  { id: '15', y: 112.5 },
  { id: '16', y: 127.5 },
  { id: '17', y: 142.5 },
  { id: '18', y: 157.5 },
  { id: '19', y: 172.5 },
  { id: '21', y: 187.5 },
  { id: '22', y: 202.5 },
  { id: '23', y: 217.5 },
  { id: '50', y: 232.5 },
  { id: '51', y: 247.5 },
  { id: '52', y: 262.5 },
  { id: '53', y: 277.5 },
  { id: '55', y: 292.5 },
  { id: '56', y: 307.5 },
  { id: 'GND.1', y: 322.5 },
  { id: 'GND.2', y: 337.5 },
  { id: '3V3', y: 352.5 },
  { id: '5V', y: 367.5 },
];

export const ESP32MosaicoUI = ({ id, attrs, state, isRunning }: { id: string; attrs: any; state?: any; isRunning?: boolean }) => {
  void id; void attrs; void isRunning;
  const dispOn = Boolean(state?.displayOn);
  const touched = Boolean(state?.touched);
  const charge = Number(state?.charge ?? 80);
  const playing = Boolean(state?.isPlaying);
  const ax = Number(state?.ax ?? 0);
  const az = Number(state?.az ?? 1);

  return (
    <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
      <svg width="100%" height="100%" viewBox={`0 0 ${BOUNDS.w} ${BOUNDS.h}`}
           xmlns="http://www.w3.org/2000/svg" style={{ display: 'block', pointerEvents: 'none' }}>
        <rect x="1" y="1" width={BOUNDS.w - 2} height={BOUNDS.h - 2} rx="6" fill="#152a2f" stroke="#2f7d73" />
        <rect x="14" y="20" width={BOUNDS.w - 28} height={BOUNDS.h - 40} rx="4" fill="#1b3b3e" stroke="#3f9c8f" strokeWidth="0.7" />

        <text x={BOUNDS.w / 2} y="36" textAnchor="middle" fill="#d7f5ec" fontSize="11" fontWeight="bold" fontFamily="sans-serif">ESP-Mosaico</text>
        <text x={BOUNDS.w / 2} y="47" textAnchor="middle" fill="#8fd8c6" fontSize="6.5" fontFamily="sans-serif">ESP32-S31 · 320 MHz · 16 MiB</text>

        {/* Integrated CO5300 480x480 AMOLED + CST9220 Touch preview */}
        <rect x="44" y="58" width="132" height="132" rx="6" fill={dispOn ? '#0b192c' : '#080e17'} stroke={dispOn ? '#38bdf8' : '#334155'} strokeWidth="1.2" />
        <text x={BOUNDS.w / 2} y="114" textAnchor="middle" fill={dispOn ? '#e0f2fe' : '#64748b'} fontSize="8" fontFamily="monospace">
          {dispOn ? `AMOLED ON (${state?.written ?? 0}px)` : 'AMOLED 480x480'}
        </text>
        <text x={BOUNDS.w / 2} y="128" textAnchor="middle" fill={touched ? '#34d399' : '#64748b'} fontSize="7" fontFamily="monospace">
          {touched ? `TOUCH (${state?.touchX ?? 0},${state?.touchY ?? 0})` : 'TOUCH IDLE'}
        </text>

        {/* Onboard peripheral status badges: Speaker, IMU, Battery, Camera, Interact */}
        <rect x="44" y="200" width="132" height="66" rx="4" fill="#102529" stroke="#2d6a63" strokeWidth="0.8" />
        <text x="50" y="214" fill="#9fd8c6" fontSize="6.8" fontFamily="monospace">
          SPK: {playing ? 'ACTIVE' : 'IDLE'} ({state?.volumeDb ?? 0}dB)
        </text>
        <text x="50" y="227" fill="#9fd8c6" fontSize="6.8" fontFamily="monospace">
          IMU: ({ax.toFixed(1)}, {az.toFixed(1)}g)
        </text>
        <text x="50" y="240" fill="#9fd8c6" fontSize="6.8" fontFamily="monospace">
          BAT: {charge}% ({state?.voltage ?? 3900}mV)
        </text>
        <text x="50" y="253" fill="#9fd8c6" fontSize="6.8" fontFamily="monospace">
          CAM: {state?.frames ?? 0}f  IO: L{state?.keyL ? '1' : '0'}/R{state?.keyR ? '1' : '0'}
        </text>

        {LEFT_PINS.map((p) => (
          <g key={`L_${p.id}`}>
            <circle cx="7.5" cy={p.y} r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" />
            <text x="14.5" y={p.y + 2.5} fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">{p.id}</text>
          </g>
        ))}
        {RIGHT_PINS.map((p) => (
          <g key={`R_${p.id}`}>
            <circle cx="212.5" cy={p.y} r="3.2" fill="#d4af37" stroke="#7c5c10" strokeWidth="0.6" />
            <text x="205.5" y={p.y + 2.5} textAnchor="end" fill="#a7d7c5" fontSize="6.5" fontFamily="monospace">{p.id}</text>
          </g>
        ))}
      </svg>
    </div>
  );
};
