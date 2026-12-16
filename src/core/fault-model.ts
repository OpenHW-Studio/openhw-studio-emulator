// fault-model.ts — FaultModel helpers (Phase 3C, additive).
//
// Source docs: UNIFIED-API-PLAN.md §5 Phase 3C and §6F; API-CATALOG.md §9.7
// (determinism / seeded runs) and §9.8 (FaultModel). The frozen types live in
// `./extensions` (`FaultModel`, `FaultDescriptor`, `FaultKind`, `RngFn`) and
// `./types` (`ComponentContext.rng`/`setSeed`); this module only adds pure
// runtime helpers over them. No descriptor semantics are changed here.
//
// ── Runner call contract (the Phase 3C UI seam; no UI is built here) ───────
// A runner (or a future teaching UI) drives faults exclusively through the
// frozen interface, implemented as safe defaults on `BaseComponent`:
//
//   comp.injectFault({ kind: 'nack-storm', rate: 0.5 });  // validate+clamp inside
//   // ... run the circuit ...
//   comp.clearFault?.();                                  // BaseComponent provides it
//
// Contract points a runner author must honor:
//   1. `injectFault` validates: unknown `kind` or a present-but-invalid
//      `durationCycles` (non-finite or <= 0) rejects the whole descriptor
//      (previous fault, if any, is left unchanged). Out-of-range `rate` is
//      clamped, not rejected (see `validateFault`). A non-string/empty `pin`
//      is dropped (pin-scoped kinds then affect no pin).
//   2. `durationCycles` expiry is component-side and EVENT-counted in the
//      reference implementations (pin accesses in BaseComponent; addressed
//      STARTs / result bytes in the BME280/MCP3008 references). A runner that
//      wants true engine-cycle expiry MUST call `clearFault()` itself when
//      its own cycle budget elapses — the component cannot see engine cycles
//      on the pin path. `isFaultExpired(fault, elapsed)` is the shared check.
//   3. `clock-drift` is runner-applied: the runner owns the cycle counter, so
//      it passes nominal cycles through `driftedCycles(cycles, fault.rate)`
//      before delivering them to `update()`. No component applies drift to
//      itself in this phase.
//   4. Determinism (catalog §9.7): fault gates NEVER use `ctx.rng()` and
//      NEVER `Math.random()`. Coupling faults to `ctx.rng()` would make the
//      fault sequence depend on how much randomness a component happened to
//      consume; instead every gate here is seeded from the descriptor itself
//      (`faultSeed`) and advanced by an explicit counter/LCG step, so the
//      same descriptor + same transfer sequence replays bit-exact.
//      `ctx.rng()`/`setSeed` remain the runner-owned seam for component
//      randomness (FE proof: `AvrEngineAdapter.setSeed` + mulberry32 `rng`
//      handed out by `contextFor` in `avr-runner.ts`, Phase 2).
//   5. `clearFault()` is optional in the frozen `FaultModel` type; runners
//      must feature-check (`comp.clearFault?.()`) for non-BaseComponent
//      implementations. `BaseComponent.clearFault` always exists.
//
// ── Stuck-level convention (frozen-descriptor limit) ───────────────────────
// `FaultDescriptor` has no value field (extensions.ts TODO: confirm whether
// 'stuck-at' needs one). Until it does, this module + BaseComponent use:
//   - 'stuck-at': the pin reads `STUCK_AT_HIGH_VOLTS` (5.0 V, logic HIGH)
//     and writes to it are swallowed, for as long as the fault is active.
//   - 'stuck-pin': the pin is frozen at the voltage it held when the fault
//     was injected (captured by BaseComponent.injectFault); writes swallowed.
// Both ignore `rate` (stuck is stuck — rate gates only the probabilistic
// kinds 'nack-storm'/'corrupt-byte' via `shouldTrigger`/LCG roll).
//
// ── Why BaseComponent/BME280/MCP3008 do not import this file at runtime ────
// `BaseComponent` today carries only type-only core imports, which keeps the
// protocol/component files importable by the node mirror harness in
// `new-components.test.mjs` (it copies an explicit file list). The reference
// implementations therefore inline the few lines they need (kind whitelist +
// clamp in BaseComponent; FNV seed + LCG step in the two logic files) and
// mirror the algorithms here exactly. Keep the two in sync; dedupe by adding
// `core/fault-model.ts` to that harness list when its owner next touches it.

import type { FaultDescriptor, FaultKind } from './extensions';

/** Every frozen `FaultKind` (extensions.ts), as a runtime whitelist. */
export const FAULT_KINDS: readonly FaultKind[] = [
    'stuck-pin',
    'nack-storm',
    'corrupt-byte',
    'clock-drift',
    'stuck-at',
];

/** 'stuck-at' level in volts until the descriptor gains a value field. */
export const STUCK_AT_HIGH_VOLTS = 5.0;

/** Fractional bound for clock-drift rates: cycles scale by `1 + rate`. */
const MAX_DRIFT_RATE = 0.9;

function clamp(value: number, lo: number, hi: number): number {
    return value < lo ? lo : value > hi ? hi : value;
}

/**
 * Validate + normalize an untrusted fault descriptor (catalog §9.8 shape
 * `{kind, pin?, rate?, durationCycles?}`). Pure; never throws.
 *
 * Returns a fresh normalized copy, or `null` when the descriptor must be
 * rejected wholesale: not a plain object, `kind` outside the frozen
 * `FaultKind` union, or `durationCycles` present but non-finite / <= 0.
 * `rate` is clamped instead of rejected ('warn' = the copy may differ from
 * the input; callers needing the warning can diff input vs copy): `0..1`
 * for occurrence-probability kinds, `-0.9..0.9` for 'clock-drift' (signed
 * drift fraction — see `driftedCycles`). A non-finite `rate` is dropped
 * (absent-rate defaults then apply: probability 1, drift 0). A non-string
 * or empty `pin` is dropped. `durationCycles` is floored to whole cycles.
 */
export function validateFault(input: unknown): FaultDescriptor | null {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    const raw = input as Record<string, unknown>;
    if (typeof raw.kind !== 'string' || !(FAULT_KINDS as readonly string[]).includes(raw.kind)) {
        return null;
    }
    const fault: FaultDescriptor = { kind: raw.kind as FaultKind };
    if (typeof raw.pin === 'string' && raw.pin.length > 0) fault.pin = raw.pin;
    if (raw.rate !== undefined) {
        const rate = Number(raw.rate);
        if (Number.isFinite(rate)) {
            fault.rate = fault.kind === 'clock-drift'
                ? clamp(rate, -MAX_DRIFT_RATE, MAX_DRIFT_RATE)
                : clamp(rate, 0, 1);
        }
    }
    if (raw.durationCycles !== undefined) {
        const duration = Number(raw.durationCycles);
        if (!Number.isFinite(duration) || duration <= 0) return null;
        fault.durationCycles = Math.floor(duration);
    }
    return fault;
}

/**
 * Occurrence probability for probabilistic kinds after defaults/clamps:
 * absent `rate` means "always" (1) for nack/corrupt gates. For
 * 'clock-drift' the absent-rate default is 0 (no drift) — callers pass the
 * result to `driftedCycles`, where 0 is the identity. Assumes an already
 * validated descriptor; still clamps defensively so raw descriptors are safe.
 */
export function effectiveRate(fault: FaultDescriptor): number {
    if (fault.kind === 'clock-drift') {
        const rate = Number(fault.rate);
        return Number.isFinite(rate) ? clamp(rate, -MAX_DRIFT_RATE, MAX_DRIFT_RATE) : 0;
    }
    if (fault.rate === undefined) return 1;
    const rate = Number(fault.rate);
    return Number.isFinite(rate) ? clamp(rate, 0, 1) : 1;
}

/**
 * Deterministic uint32 seed derived ONLY from descriptor fields
 * (FNV-1a over `kind|pin|rate`). Same descriptor ⇒ same seed on every run,
 * platform and instance — this is what makes fault sequences replayable
 * without touching `ctx.rng()` (catalog §9.7). Mirrored inline by the
 * BME280/MCP3008 reference implementations; keep both copies identical.
 */
export function faultSeed(fault: FaultDescriptor): number {
    const text = `${fault.kind}|${fault.pin ?? ''}|${fault.rate ?? ''}`;
    let hash = 0x811c9dc5 >>> 0;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash >>> 0;
}

/** One step of the Numerical Recipes LCG used by the fault gates. Pure. */
export function lcgNext(state: number): number {
    return (Math.imul(state >>> 0, 1664525) + 1013904223) >>> 0;
}

/** Map an LCG state to a roll in `[0, 1)`. Pure. */
export function lcgValue(state: number): number {
    return (state >>> 0) / 4294967296;
}

/**
 * Stateful LCG stream seeded from the descriptor. Each call advances the
 * stream once and returns a roll in `[0, 1)`. Deterministic per descriptor;
 * two streams from equal descriptors produce identical sequences. Provided
 * for components that prefer a stream over the stateless `shouldTrigger`.
 */
export function createFaultLcg(fault: FaultDescriptor): () => number {
    let state = faultSeed(fault);
    return () => {
        state = lcgNext(state);
        return lcgValue(state);
    };
}

/** Splitmix-style mix of (seed, counter) into a roll in `[0, 1)`. Pure. */
export function hashFaultCounter(seed: number, counter: number): number {
    let x = (seed ^ Math.imul((counter >>> 0) + 1, 0x9e3779b1)) >>> 0;
    x ^= x >>> 16;
    x = Math.imul(x, 0x21f0aaad) >>> 0;
    x ^= x >>> 15;
    x = Math.imul(x, 0x735a2d97) >>> 0;
    x ^= x >>> 15;
    return (x >>> 0) / 4294967296;
}

/**
 * Deterministic rate gate for probabilistic faults ('nack-storm',
 * 'corrupt-byte'): hash of (descriptor seed, event counter) < rate.
 * Stateless — the caller owns the counter (increment once per affected
 * event) so replays from counter 0 reproduce exactly. `counter` should
 * start at 1 (increment before gating). Rate 1 always triggers, rate 0
 * never; absent rate defaults to 1 via `effectiveRate`. Not meaningful for
 * stuck/clock kinds (see header) except as a generic probability check.
 */
export function shouldTrigger(fault: FaultDescriptor, counter: number): boolean {
    const rate = effectiveRate(fault);
    if (rate >= 1) return true;
    if (rate <= 0) return false;
    return hashFaultCounter(faultSeed(fault), counter) < rate;
}

/**
 * Pin-stuck application: the stuck `level` wins, the live `value` is
 * ignored. A non-finite level degrades to 0 V rather than poisoning pins
 * with NaN. (BaseComponent inlines `return this._faultStuckLevel` on its
 * hot path instead of calling this; semantics are identical.)
 */
export function applyStuckPin(_value: number, level: number): number {
    return Number.isFinite(level) ? level : 0;
}

/**
 * Corrupt one byte by flipping exactly one bit (`bit` masked to 0..7).
 * The result always differs from the input in exactly that bit.
 */
export function corruptByte(byte: number, bit: number): number {
    const mask = 1 << ((Math.floor(Number(bit)) || 0) & 7);
    return (((byte & 0xff) ^ mask) & 0xff) >>> 0;
}

/**
 * Clock-drift scaling for runner-applied 'clock-drift' faults: nominal
 * cycles are stretched/shrunk deterministically as
 * `round(cycles * (1 + rate))` with `rate` clamped to `-0.9..0.9`
 * (positive = more cycles elapse per nominal tick, negative = fewer).
 * Non-finite/negative inputs degrade safely (rate → 0, cycles → 0).
 * Pure function of its arguments — no counter, no RNG.
 */
export function driftedCycles(cycles: number, rate: number): number {
    const base = Number(cycles);
    if (!Number.isFinite(base) || base <= 0) return 0;
    const drift = Number(rate);
    const clamped = Number.isFinite(drift) ? clamp(drift, -MAX_DRIFT_RATE, MAX_DRIFT_RATE) : 0;
    return Math.round(base * (1 + clamped));
}

/**
 * Shared `durationCycles` check: a fault with a duration is active for the
 * first `durationCycles` counted events and expired after that
 * (`elapsed > durationCycles`). No duration ⇒ never expires on its own
 * (until `clearFault()`). Component-side event counts are the caller's
 * responsibility — see the runner contract in the header.
 */
export function isFaultExpired(fault: FaultDescriptor, elapsedEvents: number): boolean {
    return fault.durationCycles !== undefined && elapsedEvents > fault.durationCycles;
}
