// HAND-WRITTEN OVERRIDE — regeneration skips this file.
// Raspberry Pi Pico board symbol; GP/power/ground ids come from manifest.json.
import type { SchematicSymbol } from "../schematic-types";
import { makeBoardSymbol } from "../schematic-helpers";
import manifest from "./manifest.json";

const symbol: SchematicSymbol = makeBoardSymbol(manifest, {
  title: "Raspberry Pi Pico",
  subtitle: "RP2040 · {{type}}",
  refPrefix: "U",
});
symbol.source = "handwritten";
export default symbol;
