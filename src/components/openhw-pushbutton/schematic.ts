// HAND-WRITTEN OVERRIDE — regeneration skips this file.
// Normally-open 4-terminal push button. Pin ids 1l/2l/1r/2r come from
// manifest.json; the drawing is a wiring symbol, not a switch model.
import type { SchematicSymbol } from "../schematic-types";

const S = '#1a1a1a';
const line = (x1: number, y1: number, x2: number, y2: number, sw = 1.5) =>
  `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${S}" stroke-width="${sw}"/>`;

const symbol: SchematicSymbol = {
  width: 84,
  height: 62,
  bodyBounds: { x: 0, y: 0, w: 84, h: 62 },
  refPrefix: "S",
  source: "handwritten",
  pins: [
    { id: "1l", label: "1l", x: 0, y: 16, side: "left" },
    { id: "2l", label: "2l", x: 0, y: 46, side: "left" },
    { id: "1r", label: "1r", x: 84, y: 16, side: "right" },
    { id: "2r", label: "2r", x: 84, y: 46, side: "right" },
  ],
  body: [
    line(0, 16, 24, 16),
    line(0, 46, 24, 46),
    line(24, 10, 24, 52),
    line(60, 10, 60, 52),
    line(60, 16, 84, 16),
    line(60, 46, 84, 46),
    line(24, 16, 60, 10, 2),
    line(42, 4, 42, 11),
    line(34, 4, 50, 4, 2),
    `<text x="42" y="59" text-anchor="middle" font-size="8" font-family="monospace" font-weight="bold" fill="${S}">{{ref}}</text>`,
    `<text x="42" y="25" text-anchor="middle" font-size="7" font-family="sans-serif" fill="#555">{{label}}</text>`,
  ],
};

export default symbol;
