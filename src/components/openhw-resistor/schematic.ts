// HAND-WRITTEN OVERRIDE — regeneration skips this file.
// Resistor wiring symbol with the value from component attrs (or manifest).
import type { SchematicSymbol } from "../schematic-types";

const S = '#1a1a1a';
const line = (x1: number, y1: number, x2: number, y2: number, sw = 1.5) =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${S}" stroke-width="${sw}"/>`;

const symbol: SchematicSymbol = {
  width: 80,
  height: 40,
  bodyBounds: { x: 0, y: 0, w: 80, h: 40 },
  refPrefix: "R",
  source: "handwritten",
  pins: [
    { id: "p1", label: "p1", x: 0, y: 20, side: "left" },
    { id: "p2", label: "p2", x: 80, y: 20, side: "right" },
  ],
  body: [
    line(0, 20, 16, 20),
    `<rect x="16" y="10" width="48" height="20" fill="#fff" stroke="${S}" stroke-width="1.5"/>`,
    line(64, 20, 80, 20),
    `<text x="40" y="24" text-anchor="middle" font-size="9" font-family="monospace" fill="${S}">{{value}}</text>`,
    `<text x="40" y="7" text-anchor="middle" font-size="7" font-family="sans-serif" fill="#555">{{label}}</text>`,
    `<text x="40" y="38" text-anchor="middle" font-size="8" font-family="monospace" font-weight="bold" fill="${S}">{{ref}}</text>`,
  ],
};

export default symbol;
