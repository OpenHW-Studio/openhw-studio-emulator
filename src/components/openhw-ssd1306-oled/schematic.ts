// HAND-WRITTEN OVERRIDE — regeneration skips this file.
// SSD1306 OLED module: screen outline from its manifest pins (GND/VCC/SCL/SDA).
import type { SchematicSymbol } from "../schematic-types";

const S = '#1a1a1a';

const symbol: SchematicSymbol = {
  width: 108,
  height: 76,
  bodyBounds: { x: 0, y: 0, w: 108, h: 76 },
  refPrefix: "U",
  source: "handwritten",
  pins: [
    { id: "GND", label: "GND", x: 28, y: 0, side: "top" },
    { id: "VCC", label: "VCC", x: 52, y: 0, side: "top" },
    { id: "SCL", label: "SCL", x: 72, y: 76, side: "bottom" },
    { id: "SDA", label: "SDA", x: 94, y: 76, side: "bottom" },
  ],
  body: [
    `<rect x="16" y="22" width="76" height="42" rx="2" fill="#dce7ef" stroke="${S}" stroke-width="1.5"/>`,
    `<rect x="23" y="28" width="62" height="26" fill="#101820" stroke="#557" stroke-width="0.8"/>`,
    `<text x="54" y="42" text-anchor="middle" font-size="10" font-family="sans-serif" font-weight="bold" fill="#d7f6ff">OLED</text>`,
    `<text x="54" y="51" text-anchor="middle" font-size="6" font-family="monospace" fill="#8fd">{{label}}</text>`,
    `<line x1="28" y1="0" x2="28" y2="22" stroke="${S}" stroke-width="1.5"/>`,
    `<line x1="52" y1="0" x2="52" y2="22" stroke="${S}" stroke-width="1.5"/>`,
    `<line x1="72" y1="64" x2="72" y2="76" stroke="${S}" stroke-width="1.5"/>`,
    `<line x1="94" y1="64" x2="94" y2="76" stroke="${S}" stroke-width="1.5"/>`,
    `<text x="54" y="18" text-anchor="middle" font-size="8" font-family="monospace" font-weight="bold" fill="${S}">{{ref}}</text>`,
  ],
};

export default symbol;
