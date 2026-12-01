// HAND-WRITTEN OVERRIDE — regeneration skips this file.
// LED wiring symbol: anode/cathode, diode body and emitted-light arrows.
// Pin ids A/K come from manifest.json; no electrical model is implied.
import type { SchematicSymbol } from "../schematic-types";

const S = '#1a1a1a';
const line = (x1: number, y1: number, x2: number, y2: number, sw = 1.5) =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${S}" stroke-width="${sw}"/>`;

const symbol: SchematicSymbol = {
  width: 78,
  height: 58,
  bodyBounds: { x: 0, y: 0, w: 78, h: 58 },
  refPrefix: "D",
  source: "handwritten",
  pins: [
    { id: "A", label: "A", x: 0, y: 28, side: "left" },
    { id: "K", label: "K", x: 78, y: 28, side: "right" },
  ],
  body: [
    line(0, 28, 18, 28),
    `<polygon points="18,14 18,42 50,28" fill="#ffe9e9" stroke="${S}" stroke-width="1.5"/>`,
    line(50, 14, 50, 42, 2),
    line(50, 28, 78, 28),
    line(40, 14, 53, 3, 1),
    line(34, 14, 47, 3, 1),
    `<polygon points="51,3 53,3 52,6" fill="${S}"/>`,
    `<polygon points="45,3 47,3 46,6" fill="${S}"/>`,
    `<text x="12" y="20" font-size="8" font-family="monospace" fill="#777">+</text>`,
    `<text x="68" y="20" font-size="8" font-family="monospace" fill="#777">−</text>`,
    `<text x="39" y="11" text-anchor="middle" font-size="8" font-family="sans-serif" fill="#555">{{label}}</text>`,
    `<text x="39" y="56" text-anchor="middle" font-size="8" font-family="monospace" font-weight="bold" fill="${S}">{{ref}}</text>`,
  ],
};

export default symbol;
