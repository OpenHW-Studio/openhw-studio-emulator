// HAND-WRITTEN OVERRIDE — regeneration skips this file.
// Potentiometer wiring symbol; pin ids 1 / SIG / 2 come from manifest.json.
import type { SchematicSymbol } from "../schematic-types";

const S = '#1a1a1a';
const line = (x1: number, y1: number, x2: number, y2: number, sw = 1.5) =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${S}" stroke-width="${sw}"/>`;

const symbol: SchematicSymbol = {
  width: 92,
  height: 70,
  bodyBounds: { x: 0, y: 0, w: 92, h: 70 },
  refPrefix: "RV",
  source: "handwritten",
  pins: [
    { id: "1", label: "1", x: 0, y: 32, side: "left" },
    { id: "2", label: "2", x: 92, y: 32, side: "right" },
    { id: "SIG", label: "SIG", x: 46, y: 70, side: "bottom" },
  ],
  body: [
    line(0, 32, 16, 32),
    `<rect x="16" y="23" width="60" height="18" fill="#fff" stroke="${S}" stroke-width="1.5"/>`,
    line(76, 32, 92, 32),
    line(46, 41, 46, 58, 1.5),
    `<polygon points="41,48 51,48 46,39" fill="${S}"/>`,
    line(46, 58, 46, 70),
    `<text x="46" y="13" text-anchor="middle" font-size="8" font-family="sans-serif" fill="#555">{{label}}</text>`,
    `<text x="46" y="68" text-anchor="middle" font-size="8" font-family="monospace" font-weight="bold" fill="${S}">{{ref}}</text>`,
  ],
};

export default symbol;
