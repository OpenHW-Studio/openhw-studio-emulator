/**
 * manifest-validate.ts — Manifest v1 validator (Phase 3, additive).
 *
 * Pure, warn-only-by-design migration checker for ComponentManifest v1
 * (catalog §6, types.ts): it NEVER throws and has no callers wired yet
 * (Phase 4 wires it into the registry/build). Existing legacy manifests
 * must keep validating — every migration concern is a warning; only
 * structurally unusable input is an error:
 *
 *   errors   — manifest not an object; missing/non-string `type`;
 *              unsupported `apiVersion` (present but ≠ 1); `pins` missing,
 *              not an array, entries without a string `id`, or duplicate
 *              pin ids; `capabilities` present but not a string array;
 *              `handlers` present but not an object (or a handler entry
 *              that is not an object).
 *   warnings — `apiVersion` absent (legacy/shim path); capabilities ↔
 *              handlers inconsistency (declared protocol capability with
 *              no handler declaration, or handler declared without the
 *              capability); unknown handler protocol names; invalid
 *              `domain` values at manifest or pin level (valid set:
 *              PowerDomainId in types.ts); `autocoding.libraries` legacy
 *              location; malformed top-level `libraries`.
 *
 * `ok` is `errors.length === 0`; warnings never affect `ok`.
 */

import type { PowerDomainId, ProtocolName } from './types';

export interface ManifestV1ValidationResult {
    ok: boolean;
    errors: string[];
    warnings: string[];
}

// Runtime mirrors of the core unions (types.ts exports are type-only, erased
// at compile time). Keep in sync with PowerDomainId / ProtocolName there.
const POWER_DOMAIN_IDS: readonly PowerDomainId[] = ['logic', 'isolated-low', 'mains', 'rf'];
const PROTOCOL_NAMES: readonly ProtocolName[] = [
    'i2c', 'spi', 'uart', '1wire', 'pwm', 'i2s', 'neopixel', 'sd', 'gpio', 'can',
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidDomain(value: unknown): value is PowerDomainId {
    return typeof value === 'string' && (POWER_DOMAIN_IDS as readonly string[]).includes(value);
}

/** Validate a ComponentManifest-shaped unknown value against manifest v1. Never throws. */
export function validateManifestV1(manifest: unknown): ManifestV1ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    try {
        if (!isPlainObject(manifest)) {
            errors.push('manifest must be an object');
            return { ok: false, errors, warnings };
        }
        const m = manifest;

        // type — required in every schema version.
        if (typeof m.type !== 'string' || m.type.trim() === '') {
            errors.push('manifest.type must be a non-empty string');
        }

        // apiVersion — absent = legacy (shim path, warning); present but ≠ 1 = error.
        if (m.apiVersion === undefined) {
            warnings.push('apiVersion absent: legacy manifest (shim path); add apiVersion: 1 for the v1 contract');
        } else if (m.apiVersion !== 1) {
            errors.push(`unsupported apiVersion ${String(m.apiVersion)}: expected 1`);
        }

        // capabilities — when present, an array of strings (duplicates warn).
        let capabilities: string[] | null = null;
        if (m.capabilities !== undefined) {
            if (!Array.isArray(m.capabilities) || m.capabilities.some((c) => typeof c !== 'string')) {
                errors.push('capabilities must be an array of strings');
            } else {
                capabilities = m.capabilities as string[];
                const seen = new Set<string>();
                for (const c of capabilities) {
                    if (seen.has(c)) warnings.push(`duplicate capability '${c}'`);
                    seen.add(c);
                }
            }
        }

        // handlers — per-protocol declarations; unknown protocols warn.
        let handlers: Record<string, unknown> | null = null;
        if (m.handlers !== undefined) {
            if (!isPlainObject(m.handlers)) {
                errors.push('handlers must be an object keyed by protocol name');
            } else {
                handlers = m.handlers;
                for (const key of Object.keys(handlers)) {
                    if (!(PROTOCOL_NAMES as readonly string[]).includes(key)) {
                        warnings.push(`handlers.${key}: unknown protocol '${key}' (not a ProtocolName)`);
                    }
                    const def = handlers[key];
                    if (!isPlainObject(def)) {
                        errors.push(`handlers.${key} must be an object`);
                        continue;
                    }
                    if ('address' in def && def.address !== undefined &&
                        (typeof def.address !== 'number' || !Number.isFinite(def.address))) {
                        warnings.push(`handlers.${key}.address must be a finite number when present`);
                    }
                    if ('pin' in def && def.pin !== undefined && typeof def.pin !== 'string') {
                        warnings.push(`handlers.${key}.pin must be a string when present`);
                    }
                }
            }
        }

        // capabilities ↔ handlers consistency (both directions, warn-only).
        if (capabilities && handlers) {
            for (const cap of capabilities) {
                if ((PROTOCOL_NAMES as readonly string[]).includes(cap) && !(cap in handlers)) {
                    warnings.push(`capability '${cap}' declared but no handlers.${cap} declaration`);
                }
            }
            for (const key of Object.keys(handlers)) {
                if ((PROTOCOL_NAMES as readonly string[]).includes(key) && !capabilities.includes(key)) {
                    warnings.push(`handlers.${key} declared but '${key}' not in capabilities`);
                }
            }
        } else if (handlers && !capabilities && m.capabilities === undefined) {
            warnings.push('handlers declared but capabilities absent: declare capabilities[] to match (catalog §6)');
        }

        // domain — manifest level (per-pin below). Invalid tag warns (Phase 3
        // migration rule: warn, never break); absent defaults to 'logic'.
        if (m.domain !== undefined && !isValidDomain(m.domain)) {
            warnings.push(
                `domain '${String(m.domain)}' is not a valid PowerDomainId (${POWER_DOMAIN_IDS.join(' | ')})`,
            );
        }

        // pins — required array; ids unique non-empty strings; per-pin domain warns.
        if (!Array.isArray(m.pins)) {
            errors.push('pins must be an array of pin definitions');
        } else {
            const pinIds = new Set<string>();
            for (let i = 0; i < m.pins.length; i++) {
                const pin: unknown = m.pins[i];
                if (!isPlainObject(pin)) {
                    errors.push(`pins[${i}] must be an object`);
                    continue;
                }
                if (typeof pin.id !== 'string' || pin.id === '') {
                    errors.push(`pins[${i}].id must be a non-empty string`);
                    continue;
                }
                if (pinIds.has(pin.id)) {
                    errors.push(`duplicate pin id '${pin.id}'`);
                }
                pinIds.add(pin.id);
                if (pin.domain !== undefined && !isValidDomain(pin.domain)) {
                    warnings.push(
                        `pins[${pin.id}].domain '${String(pin.domain)}' is not a valid PowerDomainId (${POWER_DOMAIN_IDS.join(' | ')})`,
                    );
                }
            }
        }

        // libraries — v1 location is top-level; autocoding.libraries is legacy.
        if (isPlainObject(m.autocoding) && 'libraries' in m.autocoding) {
            warnings.push('autocoding.libraries is the legacy location: move libraries to top-level `libraries` (v1)');
        }
        if (m.libraries !== undefined &&
            (!Array.isArray(m.libraries) || m.libraries.some((l) => typeof l !== 'string'))) {
            warnings.push('libraries must be an array of strings');
        }

        // stimuli — optional array of StimulusDescriptor objects.
        if (m.stimuli !== undefined) {
            if (!Array.isArray(m.stimuli)) {
                errors.push('stimuli must be an array of stimulus descriptors');
            } else {
                const stimIds = new Set<string>();
                for (let i = 0; i < m.stimuli.length; i++) {
                    const s: unknown = m.stimuli[i];
                    if (!isPlainObject(s)) {
                        errors.push(`stimuli[${i}] must be an object`);
                        continue;
                    }
                    if (typeof s.id !== 'string' || s.id === '') {
                        errors.push(`stimuli[${i}].id must be a non-empty string`);
                    } else if (stimIds.has(s.id)) {
                        errors.push(`duplicate stimulus id '${s.id}'`);
                    } else {
                        stimIds.add(s.id);
                    }
                    if (typeof s.key !== 'string' || s.key === '') {
                        errors.push(`stimuli[${i}].key must be a non-empty string`);
                    }
                    if (s.kind !== undefined && !['number', 'boolean', 'enum', 'string'].includes(String(s.kind))) {
                        warnings.push(`stimuli[${i}].kind '${String(s.kind)}' should be number | boolean | enum | string`);
                    }
                }
            }
        }
    } catch (err) {
        // Warn-only contract: never throw, even on exotic inputs (getters etc.).
        errors.push(`manifest validation failed: ${err instanceof Error ? err.message : String(err)}`);
    }

    return { ok: errors.length === 0, errors, warnings };
}
