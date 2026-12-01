/**
 * Shared, deterministic geometry for component schematic symbols.
 *
 * Symbols are wiring/view aids, NOT SPICE netlists. Every pin id printed on a
 * symbol is read from that component's manifest.json; we never invent pin
 * names or electrical semantics here. Pins always land exactly on the edge
 * of `bodyBounds`, so the router can start every wire outside the body.
 */
import type {
  SchematicManifestLike,
  SchematicPin,
  SchematicPinSide,
  SchematicSymbol,
  SchematicSymbolBodyBounds,
} from "./schematic-types";

const SIDES: SchematicPinSide[] = ["left", "right", "top", "bottom"];
const INSET = 12;
const round2 = (n: number) => Math.round(n * 100) / 100;

export function escapeXml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) => {
    switch (c) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case '"': return "&quot;";
      default: return "&#39;";
    }
  });
}

const attrText = (
  x: number,
  y: number,
  content: string,
  opts: {
    size?: number;
    anchor?: "start" | "middle" | "end";
    weight?: string;
    fill?: string;
    family?: string;
  } = {},
) => {
  const {
    size = 7,
    anchor = "middle",
    weight = "",
    fill = "#1a1a1a",
    family = "monospace",
  } = opts;
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" font-family="${family}"${weight ? ` font-weight="${weight}"` : ""} fill="${fill}">${escapeXml(content)}</text>`;
};

export const bodyBoundsOf = (width: number, height: number): SchematicSymbolBodyBounds => ({
  x: INSET,
  y: INSET,
  w: Math.max(1, width - INSET * 2),
  h: Math.max(1, height - INSET * 2),
});

/** Infer which edge of the physical component a manifest pin sits on. */
export function inferSide(
  pin: { x?: number; y?: number; exit?: string },
  w: number,
  h: number,
): SchematicPinSide {
  const exit = String(pin.exit || "").toLowerCase();
  if (SIDES.includes(exit as SchematicPinSide)) return exit as SchematicPinSide;

  const x = Number(pin.x ?? w / 2);
  const y = Number(pin.y ?? h / 2);
  const d = [x, w - x, y, h - y];
  let best = 0;
  for (let i = 1; i < d.length; i++) if (d[i] < d[best]) best = i;
  return SIDES[best];
}

/**
 * Manifest pins -> evenly distributed body-edge pins. Output is fully
 * deterministic: the same manifest always yields identical geometry, with
 * unique coordinates even for very wide pin headers (e.g. breadboards).
 */
export function layoutPins(manifest: SchematicManifestLike): {
  pins: SchematicPin[];
  width: number;
  height: number;
  bounds: SchematicSymbolBodyBounds;
} {
  const raw = Array.isArray(manifest.pins) ? manifest.pins : [];
  const w0 = Math.max(1, Number(manifest.w) || 100);
  const h0 = Math.max(1, Number(manifest.h) || 80);

  const groups: Record<SchematicPinSide, Array<{ id: string; label: string; u: number }>> = {
    left: [], right: [], top: [], bottom: [],
  };
  raw.forEach((pin) => {
    const id = String(pin?.id ?? "");
    if (!id) return;
    let side = inferSide(pin as { x?: number; y?: number }, w0, h0);
    // Convention: supply pins belong on the top/bottom rails, regardless of
    // where their physical pad sits on the board. GND/VSS go to the bottom.
    const text = `${id} ${String(pin?.type || "")} ${String(pin?.description || "")}`.toLowerCase();
    if (/\bpower\b|vcc|vdd|vin|3v3|5v|v\+|\bgnd\b|ground|vss/i.test(text)) {
      side = /gnd|ground|vss|\b-\b/i.test(text) ? "bottom" : "top";
    }
    const u = side === "left" || side === "right" ? Number(pin.y ?? h0 / 2) : Number(pin.x ?? w0 / 2);
    groups[side].push({ id, label: id, u });
  });
  (Object.keys(groups) as SchematicPinSide[]).forEach((side) => {
    groups[side].sort((a, b) => a.u - b.u || a.id.localeCompare(b.id));
  });

  const maxPer = Math.max(1, ...SIDES.map((s) => groups[s].length));
  const longest = Math.max(
    4,
    ...raw.map((p) => String(p?.id ?? "").length),
    String(manifest.type || "").length,
  );
  const width = Math.min(190, Math.max(96, 30 + longest * 7));
  const height = Math.max(56, Math.min(260, maxPer * 11 + 26));
  const bounds = bodyBoundsOf(width, height);

  const used = new Set<string>();
  const pins: SchematicPin[] = [];
  SIDES.forEach((side) => {
    const list = groups[side];
    list.forEach((pin, i) => {
      // Keep a small margin from the corners so top/bottom pins never share
      // coordinates with left/right pins.
      const t = 0.06 + (0.88 * (i + 1)) / (list.length + 1);
      let x = 0, y = 0;
      if (side === "left") { x = bounds.x; y = bounds.y + t * bounds.h; }
      else if (side === "right") { x = bounds.x + bounds.w; y = bounds.y + t * bounds.h; }
      else if (side === "top") { x = bounds.x + t * bounds.w; y = bounds.y; }
      else { x = bounds.x + t * bounds.w; y = bounds.y + bounds.h; }
      x = round2(x);
      y = round2(y);
      // Defensive uniqueness for pathological pin counts (the t spacing is
      // normally already unique at 2-decimal precision).
      let key = `${x},${y}`;
      let guard = 0;
      while (used.has(key) && guard++ < 1000) {
        if (side === "left" || side === "right") y = round2(Math.min(bounds.y + bounds.h - 0.01, y + 0.01));
        else x = round2(Math.min(bounds.x + bounds.w - 0.01, x + 0.01));
        key = `${x},${y}`;
      }
      used.add(key);
      pins.push({ ...pin, x, y, side });
    });
  });
  return { pins, width, height, bounds };
}

/** Deterministic base symbol: a labelled rectangle plus one pin per manifest pin. */
export function makeBaseSymbol(manifest: SchematicManifestLike): SchematicSymbol {
  const { pins, width, height, bounds } = layoutPins(manifest);
  const body = [
    `<rect x="${bounds.x}" y="${bounds.y}" width="${bounds.w}" height="${bounds.h}" rx="3" fill="#fff" stroke="#1a1a1a" stroke-width="1.5"/>`,
    attrText(width / 2, bounds.y + 20, "{{label}}", { size: 9, weight: "bold", family: "sans-serif" }),
    attrText(width / 2, bounds.y - 3, "{{ref}}", { size: 7, fill: "#555" }),
    attrText(width / 2, bounds.y + bounds.h - 8, "{{type}}", { size: 6, fill: "#888" }),
  ];
  return {
    width,
    height,
    bodyBounds: bounds,
    refPrefix: "U",
    pins,
    body,
    source: "generated",
    note: "Base wiring symbol derived from manifest.json pins; no electrical behaviour implied.",
  };
}

/** Map body-edge pins from one symbol box to a larger one. */
function rescalePins(
  pins: SchematicPin[],
  from: SchematicSymbolBodyBounds,
  to: SchematicSymbolBodyBounds,
): SchematicPin[] {
  return pins.map((p) => {
    if (p.side === "left") return { ...p, x: to.x, y: round2(to.y + ((p.y - from.y) / from.h) * to.h) };
    if (p.side === "right") return { ...p, x: to.x + to.w, y: round2(to.y + ((p.y - from.y) / from.h) * to.h) };
    if (p.side === "top") return { ...p, x: round2(to.x + ((p.x - from.x) / from.w) * to.w), y: to.y };
    return { ...p, x: round2(to.x + ((p.x - from.x) / from.w) * to.w), y: to.y + to.h };
  });
}

/** Board-style symbol: rounded board outline, mounting holes and a silkscreen title. */
export function makeBoardSymbol(
  manifest: SchematicManifestLike,
  opts: { refPrefix?: string; title?: string; subtitle?: string } = {},
): SchematicSymbol {
  const { pins, width, height, bounds } = layoutPins(manifest);
  const w = Math.max(width, 140);
  const h = Math.max(height, 96);
  const nb = bodyBoundsOf(w, h);
  const hole = (cx: number, cy: number) =>
    `<circle cx="${cx}" cy="${cy}" r="2.5" fill="#fff" stroke="#666" stroke-width="1"/>`;
  const body = [
    `<rect x="${nb.x}" y="${nb.y}" width="${nb.w}" height="${nb.h}" rx="8" fill="#eef3f7" stroke="#1a1a1a" stroke-width="1.5"/>`,
    `<rect x="${nb.x + 8}" y="${nb.y + 8}" width="${nb.w - 16}" height="${nb.h - 16}" rx="4" fill="none" stroke="#9aa5b1" stroke-width="0.8"/>`,
    hole(nb.x + 8, nb.y + 8), hole(nb.x + nb.w - 8, nb.y + 8),
    hole(nb.x + 8, nb.y + nb.h - 8), hole(nb.x + nb.w - 8, nb.y + nb.h - 8),
    attrText(w / 2, h / 2 - 3, opts.title || "{{label}}", {
      size: 11, weight: "bold", family: "sans-serif",
    }),
    attrText(w / 2, h / 2 + 13, opts.subtitle || "{{type}}", {
      size: 7, fill: "#555", family: "sans-serif",
    }),
    attrText(w / 2, 9, "{{ref}}", { size: 8, weight: "bold" }),
  ];
  return {
    width: w,
    height: h,
    bodyBounds: nb,
    refPrefix: opts.refPrefix || "U",
    pins: rescalePins(pins, bounds, nb),
    body,
    source: "board-template",
    note: "Board-outline wiring symbol. Header/pin positions are schematic only.",
  };
}

/** DIP-style IC symbol with the pin-1 notch, from manifest pins. */
export function makeIcSymbol(
  manifest: SchematicManifestLike,
  opts: { refPrefix?: string; title?: string } = {},
): SchematicSymbol {
  const { pins, width, height, bounds } = layoutPins(manifest);
  const w = Math.max(width, 110);
  const h = Math.max(height, 72);
  const nb = bodyBoundsOf(w, h);
  const body = [
    `<rect x="${nb.x}" y="${nb.y}" width="${nb.w}" height="${nb.h}" fill="#fff" stroke="#1a1a1a" stroke-width="1.5"/>`,
    `<path d="M${nb.x},${nb.y + 10} A10,10 0 0 1 ${nb.x + 10},${nb.y}" fill="#fff" stroke="#1a1a1a" stroke-width="1"/>`,
    attrText(w / 2 + 4, h / 2, opts.title || "{{label}}", {
      size: 10, weight: "bold", family: "sans-serif",
    }),
    attrText(w / 2 + 4, h / 2 + 15, "{{type}}", { size: 7, fill: "#777" }),
    attrText(w / 2, 9, "{{ref}}", { size: 8, weight: "bold" }),
  ];
  return {
    width: w,
    height: h,
    bodyBounds: nb,
    refPrefix: opts.refPrefix || "U",
    pins: rescalePins(pins, bounds, nb),
    body,
    source: "ic-template",
    note: "DIP-style outline from manifest pins; no logic behaviour implied.",
  };
}
