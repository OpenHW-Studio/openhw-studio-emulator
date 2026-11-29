#!/usr/bin/env node
/**
 * Validate every component's Schematic View symbol definition.
 *
 * Uses Node 22's built-in TypeScript type stripping (no extra dependency) to
 * evaluate the real TS modules in a temporary mirror of src/components. It
 * checks, for all 139 components:
 *   - a symbol.ts exists for EVERY component folder and is keyed by the
 *     manifest type (100% coverage is asserted, not just reported);
 *   - bodyBounds is finite, positive and inside the symbol box;
 *   - every manifest pin id appears exactly once;
 *   - every pin lies exactly on a bodyBounds edge, matching its declared side;
 *   - no two pins share the same (x, y) coordinate;
 *   - the body has drawable SVG fragments.
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stripTypeScriptTypes } from "node:module";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const componentsDir = path.join(root, "src", "components");
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "schematic-validate-"));
const errors = [];
const warnings = [];
const near = (a, b) => Math.abs(a - b) <= 0.02;

const folders = fs
  .readdirSync(componentsDir, { withFileTypes: true })
  .filter((e) => e.isDirectory() && fs.existsSync(path.join(componentsDir, e.name, "manifest.json")))
  .map((e) => e.name)
  .sort((a, b) => a.localeCompare(b));

// Coverage gate: a missing symbol file is a hard failure even before the
// TypeScript mirror is built (the old validator only noticed a missing export).
for (const folder of folders) {
  if (!fs.existsSync(path.join(componentsDir, folder, "schematic.ts"))) {
    errors.push(`${folder}/schematic.ts: missing symbol file (manifest exists)`);
  }
}

const relToTemp = (sourceFile, spec) => {
  const abs = path.resolve(path.dirname(sourceFile), spec);
  let target = path.relative(componentsDir, abs).replace(/\\/g, "/");
  if (target.endsWith(".json")) target += ".mjs";
  else if (target.endsWith(".ts")) target = target.replace(/\.ts$/, ".mjs");
  else target += ".mjs";
  const fromDir = path.relative(componentsDir, path.dirname(sourceFile)).replace(/\\/g, "/") || ".";
  let rel = path.posix.relative(fromDir, target);
  if (!rel.startsWith(".")) rel = `./${rel}`;
  return rel;
};

const tsFiles = [
  path.join(componentsDir, "schematic-types.ts"),
  path.join(componentsDir, "schematic-helpers.ts"),
  path.join(componentsDir, "schematics.ts"),
  ...folders.map((f) => path.join(componentsDir, f, "schematic.ts")),
];

try {
  for (const file of tsFiles) {
    const rel = path.relative(componentsDir, file).replace(/\.ts$/, ".mjs");
    const dest = path.join(tempRoot, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const js = stripTypeScriptTypes(fs.readFileSync(file, "utf8"))
      .replace(/from\s+(["'])([^"']+)\1/g, (_m, quote, spec) =>
        spec.startsWith(".") ? `from ${quote}${relToTemp(file, spec)}${quote}` : _m);
    fs.writeFileSync(dest, js);
  }

  for (const folder of folders) {
    const manifest = JSON.parse(fs.readFileSync(path.join(componentsDir, folder, "manifest.json"), "utf8"));
    const dest = path.join(tempRoot, folder, "manifest.json.mjs");
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, `export default ${JSON.stringify(manifest)};\n`);
  }

  const { SCHEMATICS } = await import(pathToFileURL(path.join(tempRoot, "schematics.mjs")).href);
  let checked = 0;

  for (const folder of folders) {
    const where = `${folder}/schematic.ts`;
    const manifest = JSON.parse(fs.readFileSync(path.join(componentsDir, folder, "manifest.json"), "utf8"));
    const type = String(manifest.type || folder);
    const sym = SCHEMATICS[type];
    if (!sym) { errors.push(`${where}: no SCHEMATICS entry for "${type}"`); continue; }
    checked++;

    const b = sym.bodyBounds;
    if (!b || ![b.x, b.y, b.w, b.h].every(Number.isFinite) || b.w <= 0 || b.h <= 0) {
      errors.push(`${where}: invalid bodyBounds ${JSON.stringify(b)}`);
      continue;
    }
    if (b.x < 0 || b.y < 0 || b.x + b.w > sym.width + 0.02 || b.y + b.h > sym.height + 0.02) {
      errors.push(`${where}: bodyBounds outside symbol box (${JSON.stringify(b)} vs ${sym.width}x${sym.height})`);
    }
    if (!Array.isArray(sym.body) || sym.body.length === 0 || !sym.body.every((s) => typeof s === "string" && s.includes("<"))) {
      errors.push(`${where}: body has no SVG fragments`);
    }

    // Geometry reorders pins by side; compare as a set, not by array order.
    const manifestIds = (manifest.pins || []).map((p) => String(p.id)).filter(Boolean);
    const symIds = (sym.pins || []).map((p) => String(p.id));
    const want = new Set(manifestIds);
    const got = new Set(symIds);
    if (want.size !== got.size || [...want].some((id) => !got.has(id))) {
      errors.push(`${where}: pin id set does not match manifest (${symIds.length} vs ${manifestIds.length})`);
    }
    if (symIds.length !== got.size) {
      errors.push(`${where}: duplicate pin id in symbol (${symIds.length - got.size} extra)`);
    }
    manifestIds.forEach((id) => {
      const n = symIds.filter((sid) => sid === id).length;
      if (n !== 1) errors.push(`${where}: pin ${id} appears ${n} times (expected exactly once)`);
    });

    const seen = new Set();
    for (const pin of sym.pins || []) {
      const key = `${Number(pin.x).toFixed(2)},${Number(pin.y).toFixed(2)}`;
      if (seen.has(key)) errors.push(`${where}: duplicate pin coordinate ${key} (${pin.id})`);
      seen.add(key);
      if (!Number.isFinite(pin.x) || !Number.isFinite(pin.y)) {
        errors.push(`${where}: pin ${pin.id} has non-finite coordinates`);
        continue;
      }
      if (pin.x < b.x - 0.02 || pin.x > b.x + b.w + 0.02 || pin.y < b.y - 0.02 || pin.y > b.y + b.h + 0.02) {
        errors.push(`${where}: pin ${pin.id} (${key}) outside bodyBounds`);
        continue;
      }
      const edges = {
        left: near(pin.x, b.x),
        right: near(pin.x, b.x + b.w),
        top: near(pin.y, b.y),
        bottom: near(pin.y, b.y + b.h),
      };
      const onEdges = Object.entries(edges).filter(([, ok]) => ok).map(([side]) => side);
      if (!onEdges.length) errors.push(`${where}: pin ${pin.id} (${key}) is not on a body edge`);
      else if (!onEdges.includes(pin.side)) {
        errors.push(`${where}: pin ${pin.id} side "${pin.side}" != edge ${onEdges.join("/")}`);
      }
      const mpin = (manifest.pins || []).find((p) => String(p.id) === String(pin.id));
      if (mpin?.type === "power" && pin.side !== "top" && pin.side !== "bottom") {
        warnings.push(`${where}: power pin ${pin.id} routed on ${pin.side} edge`);
      }
    }
  }

  const coverage = folders.length ? (100 * checked) / folders.length : 0;
  console.log(`Validated ${checked} symbols across ${folders.length} component folders.`);
  console.log(`Coverage: ${checked}/${folders.length} (${coverage.toFixed(1)}%) — every manifest-backed component has a symbol.`);
  if (checked !== folders.length) {
    errors.push(`incomplete schematic coverage: ${checked}/${folders.length}`);
  }
  console.log(`Edge placement: ${warnings.length} power pins on side edges (advisory).`);
  if (errors.length) {
    console.error(`FAILED with ${errors.length} error(s):`);
    errors.slice(0, 40).forEach((e) => console.error(`  - ${e}`));
    if (errors.length > 40) console.error(`  ... and ${errors.length - 40} more`);
    process.exit(1);
  }
  console.log("PASS: body bounds, pin edges, uniqueness and manifest pin ids are consistent.");
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
