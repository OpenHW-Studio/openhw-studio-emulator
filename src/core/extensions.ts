/**
 * extensions.ts — Unified API v1 extension contracts (Phase 1 freeze).
 *
 * Source docs: UNIFIED-API-PLAN.md §3, §6B–§6F and API-CATALOG.md §2, §3,
 * §8, §9. Types only — no runtime behavior in this module.
 *
 * STATUS: Phase 1 freeze draft. Defaults below are provisional pending user
 * confirmation (UNIFIED-API-PLAN.md §7 open questions): SemVer 1.0.0
 * contract versioning, the `PowerDomainId` / `HostCapability` / `FaultKind`
 * enumerations, `FirmwareArtifacts` payload encodings, and the synchronous
 * `FileSystemLike` signatures. The integrator confirms or amends these
 * before the freeze is declared final; no implementation code should treat
 * them as settled until then.
 *
 * INTEGRATED (Phase 1, 2026-12-16): stand-ins replaced with real imports
 * from './types'. `PowerDomainId` and `HostCapability` have a single home
 * in types.ts and are re-exported here for catalog convenience. Extension
 * interfaces are standalone mixins: a component implements `IComponent`
 * AND whichever extension(s) it supports.
 *
 * STRICTNESS: no `any` is used anywhere in this file. Where reality is
 * dynamically typed today (host invocation payloads, display canvas
 * handles, telemetry payloads), `unknown` is used instead so implementers
 * narrow at their own boundary rather than leaking `any` into the contract.
 */

import type { HostCapability, IComponent, PowerDomainId } from './types';

export type { HostCapability, PowerDomainId };

// ---------------------------------------------------------------------------
// §6B AnalogDevice / AnalogSolverLike (API-CATALOG.md §3)
// ---------------------------------------------------------------------------

/**
 * Element types supported by the shared bespoke MNA solver. Scope is
 * deliberately the current solver's only: R, C, D (PWL diode), Q
 * (PWL NPN), V, I, E, G, SW. No L, no MOSFET/PNP, no AC analysis
 * (catalog §8 solver-grade boundary).
 */
export type AnalogElementType = 'R' | 'C' | 'D' | 'V' | 'I' | 'E' | 'G' | 'SW' | 'Q';

/**
 * Optional per-element parameters accepted by `AnalogSolverLike.add`.
 * Mirrors the real solver's `extra` bag: numeric model parameters
 * (diode `vdrop`/`ron`, controlled-source `gain`, NPN `beta`/`vbeOn`/
 * `rbe`/`vceSat`/`rce`) plus optional control-node names `c`/`d`
 * (default 'GND' in the real solver). Provisional: confirm field set
 * against the solver during integration.
 */
export interface AnalogElementExtra {
  /** Diode forward drop (V). Default in real solver: 0.7. */
  vdrop?: number;
  /** Diode on-resistance (Ω). Default: 1. */
  ron?: number;
  /** Controlled-source gain (E/G). Default: 1. */
  gain?: number;
  /** NPN beta. Default: the element `value` passed to `add`. */
  beta?: number;
  /** NPN Vbe(on) (V). Default: 0.7. */
  vbeOn?: number;
  /** NPN base resistance (Ω). Default: 100. */
  rbe?: number;
  /** NPN Vce saturation (V). Default: 0.2. */
  vceSat?: number;
  /** NPN saturation resistance (Ω). Default: 5. */
  rce?: number;
  /** Control node name for E/G positive control input, or base node for Q (NPN). Default: 'GND'. */
  c?: string;
  /** Control node name for E/G negative control input (or SW control). Default: 'GND'. */
  d?: string;
  /** Solver-specific extras not enumerated above. */
  [key: string]: number | string | undefined;
}

/**
 * Structural view of the existing bespoke MNA `AnalogSolver`
 * (catalog §3), narrowed to the surface `AnalogDevice` implementations
 * may use. Sign convention (from the real solver): every reported
 * current is positive flowing from terminal `a` to terminal `b`; a
 * delivering voltage source therefore reports negative branch current.
 */
export interface AnalogSolverLike {
  /**
   * Stamp an element between nodes `a` and `b`. Returns the element key
   * (upper-cased name) in the real solver.
   */
  add(
    type: AnalogElementType,
    name: string,
    a: string,
    b: string,
    value: number,
    extra?: AnalogElementExtra,
  ): string;
  /** Update a stamped element's value. Returns the value set (real solver). Throws on unknown element. */
  set(name: string, value: number): number;
  /**
   * Advance the solver by `dtUs` against the given rail. Returns the
   * settled node-voltage map (node name → volts) in the real solver.
   */
  solve(dtUs: number, railVolts: number): Record<string, number>;
  /** Voltage at a node name; 0 for unknown nodes (real solver). */
  voltage(name: string): number;
  /** Current through a stamped element, a→b positive; 0 if none solved yet. */
  current(name: string): number;
  /** Accumulated charge through a stamped element; 0 if none. */
  charge(name: string): number;
  /** Max absolute KCL residual across nodes after the last solve. Solver-owned; read-only to devices. */
  readonly kclResidual: number;
}

/**
 * §6B — a raw electrical part (resistor, diode, NPN, battery,
 * photodiode/photoresistor/NTC divider, joystick pot) implemented by
 * stamping elements into the shared solver at init. The solver then
 * owns node voltages/currents (solver-grade fidelity, catalog §8).
 * `AnalogProtocol` (protocol-handlers/analog-device.ts) is the consumer
 * side of this seam and is unchanged.
 */
export interface AnalogDevice {
  /** Stamp this device's elements into the shared solver. Called once at init. */
  stamp(solver: AnalogSolverLike): void;
  /**
   * Live parameter update from the environment model (pot wiper
   * position, lux, temperature). Implementations re-stamp or `set()`
   * element values accordingly.
   */
  onParamsChanged?(params: Readonly<Record<string, number>>): void;
}

// ---------------------------------------------------------------------------
// §6C PhysicsDevice (API-CATALOG.md §9.1)
// ---------------------------------------------------------------------------

/** Electrical read-back handed to `PhysicsDevice.step` each tick. */
export interface PhysicsElectrical {
  /** Voltage on one of the component's own pins, in volts. */
  voltage(pinId: string): number;
}

/** Telemetry/UI readout for coupled electro-mechanical devices. */
export interface PhysicsTorqueInfo {
  torqueNm: number;
  speedRadS: number;
}

/**
 * §6C — coupled electro-mechanical component (servo, DC/stepper motor).
 * Mechanical state lives INSIDE the component; electrical pins are read
 * via the `step` accessor and driven back via the component's own
 * `setPin` (see `IComponent`). Integration is the component's own
 * model — the API standardizes the seam, not the fidelity
 * (behavioral-coupled promise, catalog §8).
 */
export interface PhysicsDevice {
  /** Advance mechanical state by `dtUs` microseconds of simulated time. */
  step(dtUs: number, electrical: PhysicsElectrical): void;
  /** Optional torque/speed readout for telemetry and UI. */
  torqueInfo?(): PhysicsTorqueInfo;
}

// ---------------------------------------------------------------------------
// §6D PowerDomain (API-CATALOG.md §9.2)
// ---------------------------------------------------------------------------

/**
 * §6D — mains/HV/RF safety seam. Prevents invalid cross-domain
 * connections; mains/RF waveforms are never simulated (safety-seam-only
 * promise, catalog §8). Bridging domains requires an isolator component
 * (relay, optocoupler, isolated DC-DC) modeled as a component.
 */
export interface PowerDomain {
  /** Which domain a net belongs to (from the manifest netlist). */
  domainOf(net: string): PowerDomainId;
  /** Throws (or validation-errors) when two domains meet without an isolator. */
  assertCompatible(netA: string, netB: string): void;
}

// ---------------------------------------------------------------------------
// §6E HostProvider (API-CATALOG.md §9.3)
// ---------------------------------------------------------------------------

/** Host providers keyed by capability, as carried on `ComponentContext.hosts`. */
export type HostProviders = Partial<Record<HostCapability, HostProvider>>;

/**
 * §6E — a host/cloud-coupled capability injected by the embedding app
 * (browser providers in the FE; null/absent headless and in tests).
 * When unavailable, the consuming component degrades deterministically
 * (no capture, no fix, no link) instead of throwing
 * (host-passthrough promise, catalog §8).
 */
export interface HostProvider {
  readonly capability: HostCapability;
  /** Is the host service usable right now (permission, gateway reachable, …)? */
  available(): boolean;
  /**
   * Perform a host operation. `args`/`result` are `unknown` because the
   * operation vocabulary is per-capability; implementers narrow at their
   * boundary. Must not throw into the simulation tick.
   */
  invoke?(op: string, args?: unknown): unknown;
}

// ---------------------------------------------------------------------------
// §6F Telemetry (API-CATALOG.md §9.4; mirrors BaseComponent gates)
// ---------------------------------------------------------------------------

/**
 * Telemetry verbosity. Mirrors the existing `BaseComponent.telemetryMode`
 * field (a plain `string` today, default `'detail'`), narrowed to the
 * two sanctioned values for v1.
 * TODO(integration): tighten `BaseComponent.telemetryMode` to this type
 * during Phase 3 migration; legacy string values map `'detail'`→detail,
 * anything else→`'summary'`.
 */
export type TelemetryMode = 'detail' | 'summary';

/** Severity vocabulary from BaseComponent (`TelemetrySeverity` today). */
export type TelemetrySeverity = 'ok' | 'warn' | 'error';

/**
 * Manifest telemetry config, mirroring the shape BaseComponent already
 * parses from `manifest.telemetry` ({ template?, criticalKeys? }).
 * TODO(integration): fold into manifest v1 schema in types.ts.
 */
export interface TelemetryManifest {
  template?: string;
  criticalKeys?: string[];
}

/**
 * One structured telemetry report from a component. Formalizes the
 * gated hooks in BaseComponent (trackUpdate/trackPinEdge/trackIo,
 * `onTelemetryFinding`, `setCustomTelemetry`): when telemetry is
 * disabled, emitting is a guaranteed no-op (zero-cost T1 gate).
 */
export interface TelemetryEvent {
  /** Emitting component instance id. */
  readonly componentId?: string;
  /**
   * Free-form event kind, e.g. 'register-read', 'frame-rendered',
   * 'violation', 'custom'. Not enumerated in v1.
   */
  readonly kind: string;
  /** Finding severity; mirrors `onTelemetryFinding`'s warn|error usage. */
  readonly severity?: TelemetrySeverity;
  /** Human-readable summary text. */
  readonly message?: string;
  /** Engine cycles at emission, when known. */
  readonly cycles?: number;
  /**
   * Structured payload (register values, metrics, custom telemetry).
   * `unknown` values keep the zero-cost/allocation discipline on the
   * emitter: build payloads only when telemetry is enabled.
   */
  readonly data?: Readonly<Record<string, unknown>>;
}

/** Emit-side telemetry contract (catalog §9.4 `emitTelemetry`). */
export interface TelemetryEmitter {
  /** Report an event; guaranteed no-op while telemetry is disabled. */
  emitTelemetry(event: TelemetryEvent): void;
}

// ---------------------------------------------------------------------------
// §6F SyncState (API-CATALOG.md §9.5; mirrors BaseComponent.getSyncState)
// ---------------------------------------------------------------------------

/**
 * Read-only UI/state snapshot polled by runners (today:
 * `BaseComponent.getSyncState()` — component state plus pins, pin
 * toggles, analog voltages and traffic counters). Values must be
 * plain serializable data; the runner owns transport.
 * Alias (not an interface) by design: components add their own keys
 * freely, and the determinism proof hashes this object.
 */
export type SyncState = Record<string, unknown>;

/** Component side of the SyncState seam (catalog §9.5). */
export interface SyncStateProvider {
  /** Current snapshot for UI/adapters, or null when not applicable. */
  getSyncState(): SyncState | null;
  /**
   * Restore a snapshot (undo, hot-reload, session restore). Absent ⇒
   * the component is not restorable and the runner says so.
   */
  applySyncState?(state: SyncState): void;
}

// ---------------------------------------------------------------------------
// §6F DisplaySurface (API-CATALOG.md §9.6; mirrors IDisplayRenderer)
// ---------------------------------------------------------------------------

/**
 * One streamed display frame. Mirrors `DisplayFrame` in
 * display/IDisplayRenderer.ts, with `state` narrowed from
 * `Record<string, any>` to `Record<string, unknown>` for strictness
 * (the `any` there is today's debt, not v1 contract).
 * TODO(integration): reconcile with `DisplayFrame` — likely
 * `import type { DisplayFrame } from '../display/IDisplayRenderer'`
 * and delete this stand-in, keeping the `unknown` narrowing for `state`.
 */
export interface DisplayFrameLike {
  compId: string;
  displayType: string;
  width: number;
  height: number;
  /** Raw RGB/RGBA pixel data; transferable, ownership passes to the renderer. */
  buffer?: ArrayBuffer | null;
  /** Non-pixel display state (powerOn, vram, invert, …). */
  state?: Record<string, unknown>;
  timestamp: number;
}

/**
 * §6F display capability. Mirrors `IDisplayRenderer`
 * (mount/paint/destroy in the Render Worker) under v1 names:
 * `render` ≈ `paint`, `unmount` ≈ `destroy`.
 *
 * The canvas parameter is deliberately `unknown` so core stays DOM-free
 * (plan §4 rule: zero React/DOM imports in core). Implementations
 * narrow it to `OffscreenCanvas` at their boundary (method-syntax
 * bivariance makes renderer implementations with the narrower type
 * assignable).
 * TODO(integration): if types.ts adopts the DOM lib, narrow
 * `canvas: unknown` to `OffscreenCanvas` to match IDisplayRenderer.
 */
export interface DisplaySurface {
  /** Called once when the surface (OffscreenCanvas) is handed over. */
  mount(canvas: unknown): void;
  /** Called when the simulation stops or the component is removed. */
  unmount(): void;
  /** Optional per-frame paint; render only when dirty, heartbeat when blanking. */
  render?(frame: DisplayFrameLike): void;
}

// ---------------------------------------------------------------------------
// §6F FirmwareTarget (API-CATALOG.md §9.9)
// ---------------------------------------------------------------------------

/**
 * Compiled artifacts a BOARD component exposes for FE-side transport
 * (WebSerial/USB flashing today via `useHardwareFlashing`; the FE stays
 * the transport owner). Payload encodings are provisional pending
 * confirmation against the FE flashing path:
 * TODO(confirm): verify each artifact's representation (hex text vs
 * binary buffer) with the FE owner before freezing.
 */
export interface FirmwareArtifacts {
  hex?: string;
  elf?: ArrayBuffer;
  uf2?: ArrayBuffer;
  bin?: ArrayBuffer;
}

/** §6F — implemented by board components only; never by peripherals. */
export interface FirmwareTarget {
  /** Artifacts available to flash, or null when none can be produced now. */
  firmwareArtifacts(): FirmwareArtifacts | null;
}

// ---------------------------------------------------------------------------
// §6F AudioSink (API-CATALOG.md §9.10)
// ---------------------------------------------------------------------------

/**
 * §6F — typed PCM output seam. Buzzer/speaker/DAC components push
 * samples in; the host provides the actual AudioContext backend (or a
 * null sink headless). Also reachable as a `HostProvider` with
 * capability `'audio'` and a typed payload (catalog §9.10).
 */
export interface AudioSink {
  /** Push interleaved PCM frames at `rateHz`. */
  push(samples: Int16Array, rateHz: number): void;
  /** Set output gain (linear, nominal 0..1; exact range is host-defined). */
  setGain(v: number): void;
}

// ---------------------------------------------------------------------------
// §6F Persistence / FileSystemLike (API-CATALOG.md §9.11)
// ---------------------------------------------------------------------------

/**
 * Minimal file API a persistence-backed component/board exposes
 * (LittleFS, SD-card models). The runner decides the backing store
 * (memory, OPFS, disk); the component sees only this interface.
 * All members optional in v1: a backend implements what it supports.
 * Signatures are synchronous as the provisional default:
 * TODO(confirm): confirm sync vs async against the littlefs/SD
 * components before freezing.
 */
export interface FileSystemLike {
  /** Read a whole file, or null when absent. */
  readFile?(path: string): Uint8Array | null;
  /** Write/replace a whole file. */
  writeFile?(path: string, data: Uint8Array): void;
  /** List entry names in a directory (root when `path` omitted). */
  list?(path?: string): string[];
  /** Does `path` exist? */
  exists?(path: string): boolean;
}

/**
 * §6F — persistence capability (catalog §9.11 `fs()`, capability
 * `'persistence'`). Runners declare the backing store via their
 * EngineAdapter capabilities; components read through this seam only.
 */
export interface Persistence {
  /** The component/board file API, or null when no backing store exists. */
  fs(): FileSystemLike | null;
}

// ---------------------------------------------------------------------------
// §6F FaultModel (API-CATALOG.md §9.8)
// ---------------------------------------------------------------------------

/** Declarative fault kinds for classroom fault-finding exercises. */
export type FaultKind =
  | 'stuck-pin'
  | 'nack-storm'
  | 'corrupt-byte'
  | 'clock-drift'
  | 'stuck-at';

/**
 * One injected fault. `rate` is the provisional interpretation
 * (0..1 occurrence probability) and the stuck level for 'stuck-at' is
 * intentionally not yet encoded:
 * TODO(confirm): confirm `rate` semantics and whether 'stuck-at'
 * needs a `value` field before freezing.
 */
export interface FaultDescriptor {
  kind: FaultKind;
  /** Affected pin id, when the fault is pin-scoped. */
  pin?: string;
  /** Occurrence rate (provisional: probability per affected event). */
  rate?: number;
  /** Auto-clear after this many engine cycles; absent = until cleared. */
  durationCycles?: number;
}

/** Catalog alias (§9.8 names the descriptor `Fault`). */
export type Fault = FaultDescriptor;

/**
 * §6F — deliberate failure injection. Runner-driven; the component
 * applies the fault inside `update()`/`onTransfer()` and clears it
 * after `durationCycles` or on `clearFault()`. Never injected unless
 * the runner explicitly asks (teaching/robustness seam only).
 */
export interface FaultModel {
  injectFault(fault: FaultDescriptor): void;
  /** Clear any active fault early; absent = fault runs to its duration. */
  clearFault?(): void;
}

// ---------------------------------------------------------------------------
// §6F Determinism (API-CATALOG.md §9.7)
// ---------------------------------------------------------------------------

/**
 * Seeded random source: returns the next value in [0, 1). The only
 * sanctioned randomness source for components — obtained via
 * `ComponentContext.rng()` (types.ts) so fixed-seed runs reproduce
 * bit-exact (grading, CI, determinism proof). `setSeed` lives on the
 * runner/context side in types.ts, not here.
 */
export type RngFn = () => number;

// ---------------------------------------------------------------------------
// §6G StimulusTarget / StimulusDescriptor (Environment & interactive stimuli)
// ---------------------------------------------------------------------------

/** Declarative environment/stimulus control descriptor in `ComponentManifest.stimuli`. */
export interface StimulusDescriptor {
  id: string;
  key: string;
  kind: 'number' | 'boolean' | 'enum' | 'string';
  label?: string;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  default?: number | boolean | string;
  options?: readonly string[];
}

/**
 * Component extension for receiving continuous environment / stimulus updates
 * (lux, temperature, force, magnetic field, etc.) from runners or test harnesses.
 */
export interface StimulusTarget {
  onEnvironmentChanged(env: Readonly<Record<string, number | boolean | string>>): void;
}
