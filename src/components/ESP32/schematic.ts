// HAND-WRITTEN OVERRIDE — regeneration skips this file.
// ESP32 dev board: outline + module title; header pins from manifest.json.
import type { SchematicSymbol } from "../schematic-types";
import { makeBoardSymbol } from "../schematic-helpers";
import manifest from "./manifest.json";

const symbol: SchematicSymbol = makeBoardSymbol(manifest, {
  title: "ESP32",
  subtitle: "Dev board · {{type}}",
  refPrefix: "U",
});
symbol.source = "handwritten";
export default symbol;
