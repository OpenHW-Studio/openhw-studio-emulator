/**
 * Contract for the Schematic View symbol data that lives next to each
 * component's logic/UI code (src/components/<component>/schematic.ts).
 *
 * This is a WIRING / VIEW symbol, not a SPICE netlist. It says nothing about
 * electrical behaviour: it only gives a drawable body and the pin names and
 * positions that the frontend uses to route wires and print labels. Pin ids
 * and labels always come from the component's manifest.json.
 */
export type SchematicPinSide = "left" | "right" | "top" | "bottom";

export interface SchematicPin {
  /** Manifest pin id — wire endpoints use this exact string. */
  id: string;
  /** Text printed next to the pin; defaults to id when absent. */
  label?: string;
  /** X relative to the symbol's top-left corner. */
  x: number;
  /** Y relative to the symbol's top-left corner. */
  y: number;
  side: SchematicPinSide;
}

export interface SchematicSymbolBodyBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SchematicSymbol {
  /** Symbol box, in the same arbitrary units used by pin x/y and body SVG. */
  width: number;
  height: number;
  /**
   * The drawn body rectangle. Every pin sits exactly on one of its four
   * edges; the frontend router treats this rectangle as an obstacle.
   */
  bodyBounds: SchematicSymbolBodyBounds;
  /** Reference designator prefix (D1, R1, U1, ...). */
  refPrefix: string;
  pins: SchematicPin[];
  /**
   * SVG fragments drawn at the symbol origin. Supported text tokens:
   * {{ref}}, {{label}}, {{type}}, {{value}}. Pin label text is rendered by
   * the frontend from `pins`, so the body should only draw graphics.
   */
  body: string[];
  source: "generated" | "board-template" | "ic-template" | "handwritten";
  note?: string;
}

/** The subset of manifest.json used when deriving a symbol. */
export interface SchematicManifestLike {
  type: string;
  label?: string;
  w?: number;
  h?: number;
  attrs?: Record<string, unknown>;
  pins?: Array<{
    id: string;
    x?: number;
    y?: number;
    type?: string;
    description?: string;
  }>;
}
