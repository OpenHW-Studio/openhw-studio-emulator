// HAND-WRITTEN OVERRIDE — regeneration skips this file.
// Raspberry Pi 4 B board symbol; pin names from manifest.json.
import type { SchematicSymbol } from "../schematic-types";
import { makeBoardSymbol } from "../schematic-helpers";
import manifest from "./manifest.json";

const symbol: SchematicSymbol = makeBoardSymbol(manifest, {
  title: "Raspberry Pi 4 B",
  subtitle: "40-pin header · {{type}}",
  refPrefix: "U",
});
symbol.source = "handwritten";
export default symbol;
