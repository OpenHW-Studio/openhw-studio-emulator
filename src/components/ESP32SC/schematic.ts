// HAND-WRITTEN OVERRIDE — regeneration skips this file.
// Classic ESP32 (esp32sim) wiring board symbol; pins from manifest.json.
import type { SchematicSymbol } from "../schematic-types";
import { makeBoardSymbol } from "../schematic-helpers";
import manifest from "./manifest.json";

const symbol: SchematicSymbol = makeBoardSymbol(manifest, {
  title: "ESP32 classic",
  subtitle: "{{type}}",
  refPrefix: "U",
});
symbol.source = "handwritten";
export default symbol;
