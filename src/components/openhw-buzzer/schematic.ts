// HAND-WRITTEN OVERRIDE — regeneration skips this file.
// Buzzer wiring symbol (sound arcs only); pin ids GND/SIG are from manifest.
import type { SchematicSymbol } from "../schematic-types";

const S = '#1a1a1a';

const symbol: SchematicSymbol = {
  width: 74,
  height: 56,
  bodyBounds: { x: 0, y: 0, w: 74, h: 56 },
  refPrefix: "BZ",
  source: "handwritten",
  pins: [
    { id: "GND", label: "GND", x: 0, y: 28, side: "left" },
    { id: "SIG", label: "SIG", x: 74, y: 28, side: "right" },
  ],
  body: [
    `<line x1="0" y1="28" x2="14" y2="28" stroke="${S}" stroke-width="1.5"/>`,
    `<circle cx="35" cy="28" r="20" fill="#fff" stroke="${S}" stroke-width="1.5"/>`,
    `<path d="M30,20 Q36,28 30,36" fill="none" stroke="${S}" stroke-width="1"/>`,
    `<path d="M36,17 Q44,28 36,39" fill="none" stroke="${S}" stroke-width="1"/>`,
    `<line x1="55" y1="28" x2="74" y2="28" stroke="${S}" stroke-width="1.5"/>`,
    `<text x="65" y="21" font-size="8" font-family="monospace" fill="#777">+</text>`,
    `<text x="35" y="14" text-anchor="middle" font-size="8" font-family="sans-serif" fill="#555">{{label}}</text>`,
    `<text x="35" y="55" text-anchor="middle" font-size="8" font-family="monospace" font-weight="bold" fill="${S}">{{ref}}</text>`,
  ],
};

export default symbol;
