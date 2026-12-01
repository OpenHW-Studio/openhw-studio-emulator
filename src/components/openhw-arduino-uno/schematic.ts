// HAND-WRITTEN OVERRIDE — regeneration skips this file.
// Arduino Uno board symbol; digital/analog/power pin ids come from manifest.json.
import type { SchematicSymbol } from "../schematic-types";
import { makeBoardSymbol } from "../schematic-helpers";
import manifest from "./manifest.json";

const symbol: SchematicSymbol = makeBoardSymbol(manifest, {
  title: "Arduino Uno",
  subtitle: "ATmega328P · {{type}}",
  refPrefix: "U",
});
symbol.source = "handwritten";
export default symbol;
