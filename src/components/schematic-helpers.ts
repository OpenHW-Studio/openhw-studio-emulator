/**
 * Shared, deterministic geometry for component schematic symbols.
 *
 * Symbols are wiring/view aids, NOT SPICE netlists. Every pin id printed on a
 * symbol is read from that component's manifest.json; we never invent pin
 * names or electrical semantics here.
 */
import type {
  SchematicManifestLike,
  SchematicPin,
  SchematicPinSide,
  SchematicSymbol,
} from "./schematic-types";

const SIDES: SchematicPinSide[] = ["left", "right", "top", "bottom"];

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
 * Manifest pins -> evenly distributed symbol-edge pins. The output is fully
 * deterministic: same manifest always yields identical geometry and labels.
 */
export function layoutPins(manifest: SchematicManifestLike): {
  pins: SchematicPin[];
  width: number;
  height: number;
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
    const side = inferSide(pin as { x?: number; y?: number }, w0, h0);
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

  const pins: SchematicPin[] = [];
  SIDES.forEach((side) => {
    const list = groups[side];
    list.forEach((pin, i) => {
      const t = (i + 1) / (list.length + 1);
      if (side === "left") pins.push({ ...pin, x: 0, y: Math.round(t * height), side });
      else if (side === "right") pins.push({ ...pin, x: width, y: Math.round(t * height), side });
      else if (side === "top") pins.push({ ...pin, x: Math.round(t * width), y: 0, side });
      else pins.push({ ...pin, x: Math.round(t * width), y: height, side });
    });
  });
  return { pins, width, height };
}

/** Deterministic base symbol: a labelled rectangle plus one pin per manifest pin. */
export function makeBaseSymbol(manifest: SchematicManifestLike): SchematicSymbol {
  const { pins, width, height } = layoutPins(manifest);
  const inset = 12;
  const body = [
    `<rect x="${inset}" y="${inset}" width="${width - inset * 2}" height="${height - inset * 2}" rx="3" fill="#fff" stroke="#1a1a1a" stroke-width="1.5"/>`,
    attrText(width / 2, inset + 16, "{{label}}", { size: 9, weight: "bold", family: "sans-serif" }),
    attrText(width / 2, inset - 3, "{{ref}}", { size: 7, fill: "#555" }),
    attrText(width / 2, height - inset - 4, "{{type}}", { size: 6, fill: "#888" }),
  ];
  return {
    width,
    height,
    refPrefix: "U",
    pins,
    body,
    source: "generated",
    note: "Base wiring symbol derived from manifest.json pins; no electrical behaviour implied.",
  };
}

/** Board-style symbol: rounded board outline, mounting holes and a silkscreen title. */
export function makeBoardSymbol(
  manifest: SchematicManifestLike,
  opts: { refPrefix?: string; title?: string; subtitle?: string } = {},
): SchematicSymbol {
  const { pins, width, height } = layoutPins(manifest);
  const w = Math.max(width, 140);
  const h = Math.max(height, 96);
  // Re-centre edge pins after widening/heightening the board body.
  const adjusted = pins.map((p) => {
    if (p.side === "left") return { ...p, y: Math.round((p.y / height) * h) };
    if (p.side === "right") return { ...p, x: w, y: Math.round((p.y / height) * h) };
    if (p.side === "top") return { ...p, x: Math.round((p.x / width) * w) };
    return { ...p, x: Math.round((p.x / width) * w), y: h };
  });
  const hole = (cx: number, cy: number) =>
    `<circle cx="${cx}" cy="${cy}" r="2.5" fill="#fff" stroke="#666" stroke-width="1"/>`;
  const body = [
    `<rect x="12" y="12" width="${w - 24}" height="${h - 24}" rx="8" fill="#eef3f7" stroke="#1a1a1a" stroke-width="1.5"/>`,
    `<rect x="20" y="20" width="${w - 40}" height="${h - 40}" rx="4" fill="none" stroke="#9aa5b1" stroke-width="0.8"/>`,
    hole(20, 20), hole(w - 20, 20), hole(20, h - 20), hole(w - 20, h - 20),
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
    refPrefix: opts.refPrefix || "U",
    pins: adjusted,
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
  const { pins, width, height } = layoutPins(manifest);
  const w = Math.max(width, 110);
  const h = Math.max(height, 72);
  const adjusted = pins.map((p) => {
    if (p.side === "left") return { ...p, y: Math.round((p.y / height) * h) };
    if (p.side === "right") return { ...p, x: w, y: Math.round((p.y / height) * h) };
    if (p.side === "top") return { ...p, x: Math.round((p.x / width) * w) };
    return { ...p, x: Math.round((p.x / width) * w), y: h };
  });
  const body = [
    `<rect x="12" y="12" width="${w - 24}" height="${h - 24}" fill="#fff" stroke="#1a1a1a" stroke-width="1.5"/>`,
    `<path d="M12,22 A10,10 0 0 1 22,12" fill="#fff" stroke="#1a1a1a" stroke-width="1"/>`,
    attrText(w / 2 + 4, h / 2, opts.title || "{{label}}", {
      size: 10, weight: "bold", family: "sans-serif",
    }),
    attrText(w / 2 + 4, h / 2 + 15, "{{type}}", { size: 7, fill: "#777" }),
    attrText(w / 2, 9, "{{ref}}", { size: 8, weight: "bold" }),
  ];
  return {
    width: w,
    height: h,
    refPrefix: opts.refPrefix || "U",
    pins: adjusted,
    body,
    source: "ic-template",
    note: "DIC-style outline from manifest pins; no logic behaviour implied.",
  };
}
