import React from 'react';

// Bounding box for selection/hit detection.
export const BOUNDS = { x: 0, y: 0, w: 120, h: 90 };

const svgMarkup = `<svg width="100%" height="100%" viewBox="0 0 120 90" xmlns="http://www.w3.org/2000/svg" data-component="openhw-camera-module" data-bind-root="true">
  <rect x="1" y="1" width="118" height="88" rx="6" fill="#1e293b" stroke="#475569"/>
  <circle cx="60" cy="42" r="22" fill="#0f172a" stroke="#94a3b8" stroke-width="3"/>
  <circle cx="60" cy="42" r="11" fill="#334155" stroke="#64748b"/>
  <circle cx="55" cy="37" r="3" fill="#38bdf8" opacity="0.8"/>
  <rect x="46" y="72" width="28" height="6" rx="2" fill="#64748b"/>
  <text x="60" y="86" text-anchor="middle" fill="#cbd5e1" font-size="7" font-family="sans-serif">CSI CAMERA</text>
</svg>
`;

/** Host camera frame source. The Pyodide runner reads `state.frame` and
 * feeds it to picamera2 through the JS camera model (no internal pattern). */
export const CameraModuleUI = ({ id, attrs, isRunning }: { id: string, attrs: any, isRunning?: boolean }) => (
  <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} dangerouslySetInnerHTML={{ __html: svgMarkup }} />
  </div>
);
