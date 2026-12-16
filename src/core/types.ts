/**
 * @openhw/emulator — core contract types (API v1, Phase 1 freeze).
 *
 * Source of truth: `UNIFIED-API-PLAN.md` §3 (target contract) and §4
 * (package layout), and `API-CATALOG.md` §1 (IComponent), §4
 * (EngineAdapter), §5 (glue/contexts), §6 (manifest v1) and §7 (package
 * subpaths). This file is the `@openhw/emulator` core entry's type surface:
 * zero React/DOM imports, no runtime code — every export is erased at
 * compile time.
 *
 * Phase 1 is a freeze with no behavior change: `BaseComponent`
 * (`src/components/BaseComponent.ts`) is the reference implementation this
 * contract targets in Phase 3, but does not implement it yet — today it
 * exposes the legacy names/call shapes (`getPinVoltage`/`setPinVoltage`,
 * positional `update(cpuCycles, wires, instances)`, loose `pins`/`attrs`/
 * `manifest: any`, `sabSlot`, gated telemetry fields `telemetryEnabled`/
 * `telemetryMode`/`telemetryWatchedParams`) and lacks guaranteed
 * `init`/`reset`/`destroy`/`capabilities`. The mapping from those legacy
 * runner handles to this contract is noted per-interface below; formalizing
 * telemetry/sync-state on the component itself belongs to the extension
 * types, not this core file.
 *
 * Extension types live in the sibling `extensions.ts` (`AnalogDevice`,
 * `PhysicsDevice`, `PowerDomain`, `HostProvider`, `Telemetry`, `SyncState`,
 * `DisplaySurface`, `FirmwareTarget`, `AudioSink`, `Persistence`,
 * `FaultModel`, …). Core owns the `PowerDomainId`/`HostCapability` unions
 * and references `HostProvider` structurally under `ComponentContext.hosts`;
 * extensions.ts imports back from here (type-only, no cycle at runtime —
 * both files are erased at compile time).
 *
 * TODO(user-confirm): pending user confirmation — contract version defaults
 * to SemVer `1.0.0` frozen at Phase 1 (vs `0.x` until external users exist),
 * and package license defaults to the current `ISC` (vs MIT/Apache-2.0).
 * See `UNIFIED-API-PLAN.md` §7 open questions 1–2.
 */

/** Protocols with a single unified {@link ProtocolHandler} shape (catalog §2). */
import type { HostProvider, StimulusDescriptor } from './extensions';

export type ProtocolName =
    | 'i2c'
    | 'spi'
    | 'uart'
    | '1wire'
    | 'pwm'
    | 'i2s'
    | 'neopixel'
    | 'sd'
    | 'gpio'
    | 'can';

/** Canonical CAN bus frame (Unified API v1). */
export interface CANFrame {
    /** 11-bit standard or 29-bit extended arbitration ID. */
    id: number;
    /** Payload bytes (0..8 for classic CAN). */
    data: readonly number[];
    /** True for 29-bit extended identifier. */
    extended?: boolean;
    /** True for Remote Transmission Request frame. */
    rtr?: boolean;
    /** Data length code (defaults to `data.length`). */
    dlc?: number;
}

/** CAN ProtocolHandler request payload. */
export interface CANTransferReq {
    op?: 'tx' | 'rx';
    frame: CANFrame;
}

/** CAN ProtocolHandler response payload. */
export interface CANTransferRes {
    ack: boolean;
    frames: CANFrame[];
}

/**
 * Host-service capabilities a `HostProvider` (extension types, sibling file)
 * can be injected for via {@link ComponentContext.hosts} (catalog §9.3).
 * The provider interface itself is not defined here; core only names the
 * slots so runners/UI branch on capability strings, never on host details.
 */
export type HostCapability =
    | 'camera'
    | 'network'
    | 'location'
    | 'audio'
    | 'usb'
    | 'files';

/**
 * Power-domain tag carried by every net (plan §6D, catalog §9.2).
 * `logic` is the default for untagged nets. This union is the only
 * power-domain type owned by core; the `PowerDomain` interface
 * (`domainOf`/`assertCompatible`, iso­lator validation) is owned by the
 * extension types.
 */
export type PowerDomainId = 'logic' | 'isolated-low' | 'mains' | 'rf';

/**
 * Component side of the contract (catalog §1) — implemented by every
 * virtual component; `BaseComponent` becomes the reference implementation.
 *
 * Reality anchors in `BaseComponent`: `id`/`type` map 1:1 to its `id`/
 * `type` fields; `getPin`/`setPin` formalize today's
 * `getPinVoltage(pinId)`/`setPinVoltage(pinId, volts)`; `update` replaces
 * today's positional `update(cpuCycles, currentWires, allInstances)` with
 * a context object wrapping the same data. Its other fields (`pins` record
 * of `{voltage, mode, isHigh?}`, `attrs`, raw `manifest`, `sabSlot`,
 * telemetry state) are reference-implementation details, not core contract
 * members.
 */
export interface IComponent {
    /** Unique instance id inside a circuit. Immutable after construction. */
    readonly id: string;
    /** Manifest type key, e.g. `openhw-bme280`. Selects pins/defaults/UI shell. */
    readonly type: string;
    /**
     * One-time setup *after* the runner attaches services — the only place
     * engine/net access is guaranteed. Replaces constructor side-effects.
     * Must be idempotent-safe.
     */
    init(ctx: ComponentContext): void;
    /**
     * Called every tick with monotonic simulated cycles. Must never throw
     * into the tick (runners catch). See {@link StepContext} for the
     * allocation-free discipline that applies to implementations.
     */
    update(ctx: StepContext): void;
    /**
     * Return to power-on state: pins cleared, protocol state machines
     * reset, timers cancelled. Called on sim restart.
     */
    reset(): void;
    /**
     * Release everything: unschedule callbacks, detach handlers, free WASM
     * handles. Called on removal. Safe no-op is a valid default.
     */
    destroy(): void;
    /** Pin voltage in volts. The ONLY sanctioned pin-read path in v1. */
    getPin(pinId: string): number;
    /** Set own pin voltage. The ONLY sanctioned pin-write path in v1. */
    setPin(pinId: string, volts: number): void;
    /**
     * Declares supported protocols/features (`'i2c'`, `'spi'`, `'uart'`,
     * `'quantum-sync'`, …; see also {@link ProtocolName}). Runners/UI
     * branch on this, never on board type. Should equal the manifest's
     * `capabilities[]` when present.
     */
    capabilities(): string[];
}

/**
 * ONE handler shape for every protocol (catalog §2), replacing the legacy
 * per-protocol classes (`I2CProtocol`, `SPIProtocol`, …), which keep
 * working behind shims during migration. Handlers read/write pins only
 * via the attached component's `getPin`/`setPin`. `Req`/`Res` are
 * per-protocol typed payloads (byte arrays, register maps, sample frames)
 * owned by the protocol adapters, not by core.
 */
export interface ProtocolHandler<Req, Res> {
    readonly protocol: ProtocolName;
    /** Bind handler to its component. Called once by the runner/registry. */
    attach(comp: IComponent): void;
    /** Single transfer entry point for all protocols. */
    onTransfer(req: Req): Res | Promise<Res>;
    /** Standardized CS/SS/enable gating (today each protocol invents its own). */
    onSelect?(selected: boolean): void;
}

/**
 * Engine side of the contract (catalog §4) — implemented once per engine
 * family, in the runner. Components never see engine details; runners
 * never see component internals. Translation lives here, nowhere else.
 *
 * Formalizes the runner handles `BaseComponent`/`bridge-drive.ts`
 * (`DriveCapable`) carry today: `_driveBoardPin` → {@link EngineAdapter.drivePin},
 * `_boardCyclesNow` → `nowCycles`, `_boardCyclesPerUs` → the scale hidden
 * behind `nowUs`, `_scheduleBoardCycles` → `schedule` (note the adapter
 * normalizes the legacy `(cb, delayCycles)` order to `(delayCycles, cb)`),
 * and `_boardNetOf` → {@link ComponentContext.netOf} (kept on the context,
 * not the adapter — catalog §4/§5).
 */
export interface EngineAdapter {
    /**
     * Engine feature flags: `'gpio'`, `'i2c'`, `'spi'`, `'pwm'`,
     * `'quantum-sync'`, `'persistence'`, … Components branch on this.
     */
    capabilities(): string[];
    /** Drive a board-side net to a logic level. */
    drivePin(boardPin: string, high: boolean): void;
    /** Sample a board pin's voltage, or `null` when the engine cannot. */
    readPin?(boardPin: string): number | null;
    /** Monotonic engine cycle counter (same value `update()` receives). */
    nowCycles(): number;
    /** Simulated microseconds. Per-engine cycles/µs scale hides here. */
    nowUs(): number;
    /** Run `cb` after `delayCycles` engine cycles (timed bus responses, PWM edges). */
    schedule(delayCycles: number, cb: () => void): void;
    /**
     * Advance a dual-core/WASM engine by a quantum and sync. Required only
     * by engines declaring `'quantum-sync'` (UNO R4, micro:bit).
     */
    stepQuantum?(cycles: number): void;
}

/**
 * Glue handed to a component at `init()` (catalog §5) — the only object
 * `init` receives. Headless/test default: no-op engine + empty peers + no
 * hosts, so components instantiate safely anywhere.
 */
export interface ComponentContext {
    /** Engine adapter; safe no-op defaults when headless/test. */
    readonly engine: EngineAdapter;
    /**
     * Resolve one of this component's pins to the board-side pin label
     * sharing its net (`"13"`, not `"uno1:13"`), or `null` when
     * unresolvable. Formalizes `_boardNetOf`/`_boardPinOf`.
     */
    netOf(pinId: string): string | null;
    /** All component instances currently in the circuit. */
    peers(): IComponent[];
    /**
     * Optional injected host services, keyed by capability (catalog §9.3).
     * Values are `HostProvider`s from the extension types (`HostProviders`);
     * an absent/unavailable provider means deterministic offline
     * degradation, never a throw into the tick.
     */
    readonly hosts?: Readonly<Partial<Record<HostCapability, HostProvider>>>;
    /**
     * Seeded RNG from the context — the ONLY sanctioned randomness source
     * (catalog §9.7). Returns a number in `[0, 1)`. Components must route
     * all randomness through this so fixed-seed runs reproduce bit-exact.
     */
    rng(): number;
    /**
     * Optional determinism seam (catalog §9.7): seed the run's RNG.
     * Runners own the seed plumbing; when absent, `rng()` follows the
     * runner's default (fixed in tests, time-derived in app) and a run
     * cannot promise bit-exact reproducibility.
     */
    setSeed?(seed: number): void;
}

/**
 * Per-tick data passed to `IComponent.update()` (catalog §5).
 *
 * ALLOCATION-FREE DISCIPLINE — runners reuse one context object per
 * component per tick (mutating `cycles`/`dtUs` between calls); the `wires`
 * map and `peers` array are likewise reused, not rebuilt per tick.
 * Implementers must not allocate in `update()`: no fresh objects/arrays/
 * closures/strings on the tick path, no spreading context or peers.
 * Measured pace accuracy depends on this (plan §6 risk table; Phase 4
 * speed gate blocks merges that regress it).
 */
export interface StepContext {
    /** Monotonic engine cycles at this tick (same counter as `nowCycles()`). */
    readonly cycles: number;
    /** Simulated Δt since the previous tick, in microseconds. */
    readonly dtUs: number;
    /** Net name → endpoint pin ids (`"compId:pinId"`), as today. */
    readonly wires: ReadonlyMap<string, readonly string[]>;
    /** All component instances currently in the circuit (reused array). */
    readonly peers: readonly IComponent[];
}

/**
 * One pin definition in a v1 manifest (catalog §6). Aligns with the
 * existing `ComponentManifestPin` (`src/components/component-schema.d.ts`):
 * `id` must match `getPin`/`setPin` usage exactly; `type` is the legacy
 * free-form direction tag (`'power' | 'input' | 'output' | 'bidirectional'
 * | …` — kept a plain string so existing manifests stay valid).
 */
export interface PinDef {
    id: string;
    /** Legacy direction tag, e.g. `'input'`, `'power'`, `'bidirectional'`. */
    type?: string;
    /** UI-shell x position (owned by the `/react` adapter subpath). */
    x?: number;
    /** UI-shell y position (owned by the `/react` adapter subpath). */
    y?: number;
    description?: string;
    exit?: 'left' | 'right' | 'top' | 'bottom';
    /**
     * Power domain of the net this pin belongs to (plan §6D); absent means
     * the manifest-level `domain`, defaulting to `'logic'`.
     */
    domain?: PowerDomainId;
    [key: string]: unknown;
}

/**
 * Per-protocol handler declaration in a v1 manifest (catalog §6): tells
 * the runner which {@link ProtocolHandler} to instantiate for a protocol
 * the component declares support for. Payload is protocol-specific and
 * deliberately loose (`address`, `pin`, chip-select, …) because the
 * legacy handler classes took heterogeneous options; adapters own the
 * interpretation. `unknown` (not `any`) keeps it strict-friendly.
 */
export interface ManifestHandlerDef {
    /** I2C slave address, when the handler is an I2C device. */
    address?: number;
    /** Pin id the handler binds to (PWM/SD/GPIO-style handlers). */
    pin?: string;
    [key: string]: unknown;
}

/** Manifest `ui` block (catalog §6; artwork owned by the `/react` subpath). */
export interface ManifestUi {
    /**
     * SVG artwork path. Existing manifests carry it; optional in v1 so
     * headless/logic-only components need no artwork.
     */
    svg?: string;
    /** Interactive element ids inside the artwork. */
    interactive?: readonly string[];
    [key: string]: unknown;
}

/** Manifest `wasm` block (catalog §6) — ABI/behind-the-same-face, unchanged. */
export interface ManifestWasm {
    abi: number;
    file: string;
    exports?: readonly string[];
    fallback?: 'js';
    [key: string]: unknown;
}

/**
 * Manifest `telemetry` block (catalog §6/§9.4) — declarative config only.
 * Mirrors what `BaseComponent` reads today (`template`, `criticalKeys`)
 * plus the manifest-tunable `watchedParams` (its `telemetryWatchedParams`
 * field, default `['all']`). The runtime `Telemetry` interface itself is
 * owned by the extension types.
 */
export interface ManifestTelemetryConfig {
    template?: string;
    criticalKeys?: readonly string[];
    watchedParams?: readonly string[];
    [key: string]: unknown;
}

/**
 * Manifest schema v1 (catalog §6). Existing manifests remain valid —
 * absent `apiVersion` means legacy (shim path), and the index signature
 * keeps today's extra blocks (`label`, `group`, `w`/`h`, `attrs`,
 * `autowiring`, `autocoding`, `sab`, `sim`, `bounds`, …) legal without
 * core enumerating them. Note `libraries` is top-level in v1; today's
 * manifests nest it under `autocoding.libraries`, still reachable via
 * the index signature during migration.
 */
export interface ComponentManifest {
    /** Component type key, e.g. `openhw-bme280`. */
    type: string;
    /** Contract version this component targets. Absent = legacy (shim path). */
    apiVersion?: 1;
    /**
     * Declared features; must equal `capabilities()` at runtime when both
     * are present. Entries are capability strings (`ProtocolName`s and
     * feature flags like `'quantum-sync'`, `'persistence'`), per catalog §1.
     */
    capabilities?: readonly string[];
    /** Per-protocol handler declarations → handlers the runner instantiates. */
    handlers?: Partial<Record<ProtocolName, ManifestHandlerDef>>;
    /**
     * Default power domain for this component's nets (plan §6D); per-pin
     * `domain` overrides it. Absent = `'logic'`.
     */
    domain?: PowerDomainId;
    /** Pin definitions; ids must match `getPin`/`setPin` usage exactly. */
    pins: readonly PinDef[];
    /** Arduino libraries the generated-code path needs. */
    libraries?: readonly string[];
    ui?: ManifestUi;
    wasm?: ManifestWasm;
    telemetry?: ManifestTelemetryConfig;
    /** Optional declarative environment/stimulus controls (StimulusTarget). */
    stimuli?: readonly StimulusDescriptor[];
    [key: string]: unknown;
}
