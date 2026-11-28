// HAND-WRITTEN OVERRIDE — regeneration skips this file.
// MAX7219 LED driver: DIP-style outline with the ten manifest pins.
import type { SchematicSymbol } from "../schematic-types";
import { makeIcSymbol } from "../schematic-helpers";
import manifest from "./manifest.json";

const symbol: SchematicSymbol = makeIcSymbol(manifest, {
  title: "MAX7219",
  refPrefix: "U",
});
symbol.source = "handwritten";
symbol.note = "MAX7219 driver wiring symbol; pin names come from manifest.json.";
export default symbol;
