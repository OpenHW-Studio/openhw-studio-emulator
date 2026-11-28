import React from 'react';

// Bounding box for the selection ring and hit detection area.
export const BOUNDS = { x: 0, y: 0, w: 156.25, h: 312.5 };

// Board artwork. Inlined because UI sources are transpiled from raw text in
// the browser (no bundler-resolved asset imports are available here).
const svgMarkup = `<svg width="100%" height="100%" viewBox="0 0 156.25 312.5" xmlns="http://www.w3.org/2000/svg" data-component="openhw-pi3" data-bind-root="true">
  <!-- Placeholder art (component v2): replaced by real per-component SVG. -->
  <rect x="1" y="1" width="154.25" height="310.5" rx="6" fill="var(--board-body)" stroke="var(--board-stroke)" />
  <text x="78.125" y="156.25" text-anchor="middle" dominant-baseline="middle" fill="var(--board-ink)" font-size="9" font-family="sans-serif">Pi 3 B+</text>
  <circle cx="7.5" cy="37.8" r="2.5" fill="var(--board-pin)" data-pin="EN" />
  <circle cx="7.5" cy="52.8" r="2.5" fill="var(--board-pin)" data-pin="VP" />
  <circle cx="7.5" cy="67.8" r="2.5" fill="var(--board-pin)" data-pin="VN" />
  <circle cx="7.5" cy="82.8" r="2.5" fill="var(--board-pin)" data-pin="34" />
  <circle cx="7.5" cy="97.8" r="2.5" fill="var(--board-pin)" data-pin="35" />
  <circle cx="7.5" cy="112.8" r="2.5" fill="var(--board-pin)" data-pin="32" />
  <circle cx="7.5" cy="127.8" r="2.5" fill="var(--board-pin)" data-pin="33" />
  <circle cx="7.5" cy="142.8" r="2.5" fill="var(--board-pin)" data-pin="25" />
  <circle cx="7.5" cy="157.8" r="2.5" fill="var(--board-pin)" data-pin="26" />
  <circle cx="7.5" cy="172.8" r="2.5" fill="var(--board-pin)" data-pin="27" />
  <circle cx="7.5" cy="187.8" r="2.5" fill="var(--board-pin)" data-pin="14" />
  <circle cx="7.5" cy="202.8" r="2.5" fill="var(--board-pin)" data-pin="12" />
  <circle cx="7.5" cy="217.8" r="2.5" fill="var(--board-pin)" data-pin="13" />
  <circle cx="7.5" cy="232.8" r="2.5" fill="var(--board-pin)" data-pin="GND.2" />
  <circle cx="7.5" cy="247.8" r="2.5" fill="var(--board-pin)" data-pin="VIN" />
  <circle cx="157.8" cy="37.5" r="2.5" fill="var(--board-pin)" data-pin="23" />
  <circle cx="157.8" cy="52.5" r="2.5" fill="var(--board-pin)" data-pin="22" />
  <circle cx="157.8" cy="67.5" r="2.5" fill="var(--board-pin)" data-pin="1" />
  <circle cx="157.8" cy="82.5" r="2.5" fill="var(--board-pin)" data-pin="3" />
  <circle cx="157.8" cy="97.5" r="2.5" fill="var(--board-pin)" data-pin="21" />
  <circle cx="157.8" cy="112.5" r="2.5" fill="var(--board-pin)" data-pin="19" />
  <circle cx="157.8" cy="127.5" r="2.5" fill="var(--board-pin)" data-pin="18" />
  <circle cx="157.8" cy="142.5" r="2.5" fill="var(--board-pin)" data-pin="5" />
  <circle cx="157.8" cy="157.5" r="2.5" fill="var(--board-pin)" data-pin="17" />
  <circle cx="157.8" cy="172.5" r="2.5" fill="var(--board-pin)" data-pin="16" />
  <circle cx="157.8" cy="187.5" r="2.5" fill="var(--board-pin)" data-pin="4" />
  <circle cx="157.8" cy="202.5" r="2.5" fill="var(--board-pin)" data-pin="2" />
  <circle cx="157.8" cy="217.5" r="2.5" fill="var(--board-pin)" data-pin="15" />
  <circle cx="157.8" cy="232.5" r="2.5" fill="var(--board-pin)" data-pin="GND.1" />
  <circle cx="157.8" cy="247.5" r="2.5" fill="var(--board-pin)" data-pin="3V3" />
</svg>
`;

/**
 * UI-only board shell for Raspberry Pi 3 B+ (Pyodide). CPU/peripheral execution lives in the
 * Pyodide runner (src/worker/runners/rpi-pyodide-runner.ts); this component
 * contributes the canvas artwork and the 40-pin GPIO header map only.
 */
export const OpenhwPi3UI = ({ id, attrs, isRunning }: { id: string, attrs: any, isRunning?: boolean }) => {
  return (
    <div style={{ position: 'relative', width: BOUNDS.w, height: BOUNDS.h }}>
      <div
        data-board-type="openhw-pi3"
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
        dangerouslySetInnerHTML={{ __html: svgMarkup }}
      />
      <div style={{
        position: 'absolute', bottom: 2, left: 0, right: 0, textAlign: 'center',
        fontSize: 7, fontWeight: 'bold', color: 'var(--text3)', opacity: 0.15,
        pointerEvents: 'none', fontFamily: 'sans-serif'
      }}>
        OPENHW STUDIO · PYODIDE
      </div>
    </div>
  );
};
