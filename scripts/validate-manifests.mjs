/**
 * validate-manifests.mjs — warn-only Manifest v1 check across src/components/*\/manifest.json.
 *
 * Calls validateManifestV1() from src/core/manifest-validate.ts.
 * Always exits 0 (warn-only by design while Phase 3 migrations complete).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateManifestV1 } from '../src/core/manifest-validate.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const componentsDir = path.join(repoRoot, 'src', 'components');

let checked = 0;
let warningCount = 0;
let errorCount = 0;

const entries = fs.readdirSync(componentsDir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .sort((a, b) => a.name.localeCompare(b.name));

for (const entry of entries) {
  const manifestPath = path.join(componentsDir, entry.name, 'manifest.json');
  if (!fs.existsSync(manifestPath)) continue;
  checked++;
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    errorCount++;
    console.warn(`[manifest-validate] ${entry.name}: invalid JSON (${err?.message || err})`);
    continue;
  }
  const res = validateManifestV1(parsed);
  for (const e of res.errors) {
    errorCount++;
    console.warn(`[manifest-validate] ${entry.name} error: ${e}`);
  }
  for (const w of res.warnings) {
    warningCount++;
    if (process.env.VERBOSE_MANIFEST_WARNINGS === '1') {
      console.warn(`[manifest-validate] ${entry.name} warn: ${w}`);
    }
  }
}

console.log(`[manifest-validate] checked ${checked} manifests (${warningCount} warnings, ${errorCount} errors, warn-only)`);

