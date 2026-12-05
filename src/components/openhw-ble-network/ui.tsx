import React from 'react';

export const BOUNDS = { x: 0, y: 0, w: 120, h: 80 };

export const BLENetworkUI = ({ attrs }: { state?: any; attrs?: any }) => {
  let count = 0;
  try {
    const parsed = JSON.parse(String(attrs?.bleVirtualDevices || '[]'));
    if (Array.isArray(parsed)) count = parsed.length;
  } catch { /* ignore */ }

  return (
    <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80" width="100%" height="100%" style={{ display: 'block' }}>
        <rect x="2" y="2" width="116" height="76" rx="10" fill="#0f172a" stroke="#3b82f6" strokeWidth="2" />
        <circle cx="28" cy="40" r="16" fill="#1d4ed8" opacity="0.25" />
        <path
          d="M24 28 L33 36 L24 44 L33 52 L24 60 M28 24 L28 64"
          transform="translate(0,-4)"
          fill="none"
          stroke="#60a5fa"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <text x="50" y="34" fill="#f8fafc" fontSize="11" fontWeight="700" fontFamily="system-ui, sans-serif">
          BLE Air
        </text>
        <text x="50" y="50" fill="#93c5fd" fontSize="9.5" fontFamily="monospace">
          {count} dev{count === 1 ? '' : 's'}
        </text>
      </svg>
    </div>
  );
};

