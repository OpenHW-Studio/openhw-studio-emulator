// HAND-WRITTEN OVERRIDE — regeneration skips this file.
// Raspberry Pi 3 B+ board symbol. Only the board outline/title is art; pin
// names and positions come from this folder's manifest.json.
import type { SchematicSymbol } from "../schematic-types";
import { makeBoardSymbol } from "../schematic-helpers";
import manifest from "./manifest.json";

const symbol: SchematicSymbol = makeBoardSymbol(manifest, {
  title: "Raspberry Pi 3 B+",
  subtitle: "40-pin header · {{type}}",
  refPrefix: "U",
});
symbol.source = "handwritten";
export default symbol;
