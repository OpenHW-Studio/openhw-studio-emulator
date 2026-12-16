# Unified Virtual-Component API — Implementation Plan

**Status:** DRAFT for review · **Created:** 2026-12-16 · **Branch:** `md` (no push without explicit say-so)
**Decision recorded here:** `docs/adr/0001-unified-component-api.md` (to be created in Phase 1)

---

## 1. Problem (measured, 2026-12-16)

Components run, but there is no universal *public* contract:

| Area | Measured state |
|---|---|
| Component bases | 129× `BaseComponent`, 53× protocol classes (`I2CProtocol` 17, `SPIProtocol` 11, `PWM` 3, `UART` 2, `Pulse` 2, `NeoPixel` 2, `I2S` 2, `OneWire` 1), 7× `WasmComponent` — no common interface between the three worlds |
| Lifecycle | `init()` 3 files, `reset()` 4, `destroy()` 8, `tick()` 1 (of ~1,100 logic files) — setup/teardown is not guaranteed |
| Pin access | `setPinVoltage` 58 files, `getPinVoltage` 68 — the rest poke `this.pins`/`attrs`/runner handles directly |
| Runner services | ~10 optional undocumented handles (`_driveBoardPin`, `_boardNetOf`, `_scheduleBoardCycles`, `_boardCyclesNow`, `_boardCyclesPerUs`, `_boardTimeMs`, `_boardPinOf`, `_simUpdatePhysics`, …) installed per-runner "only if missing" |
| Package | `@openhw/emulator` v1.0.2 exists, but `main` points at raw TS source, no `exports` map, and `react`/`react-dom` are core dependencies |

What already works and must not regress: every runner steps components via
`inst.update(cpuCycles, currentWires, allInstances)`; `bridge-drive.ts`
already enforces "components never reach into runner internals."

## 2. Goal

One versioned contract (`@openhw/emulator` v1) with two faces:

- **Component side** — `IComponent` + one `ProtocolHandler<Req,Res>` shape for
  every protocol. A component author writes against this only.
- **Engine side** — `EngineAdapter`: implemented once per engine family in the
  runner. Components never see engine details; runners never see component
  internals. Translation lives here, nowhere else.

Non-goals: rewriting component behavior, changing simulation semantics,
moving engines to npm in this plan (path-swap per AGENTS.md is separate),
any push to remote without explicit instruction.

## 3. Target contract (v1, frozen in Phase 1)

```ts
// ── Component side (implemented by every virtual component) ──
interface IComponent {
  readonly id: string;
  readonly type: string;
  init(ctx: ComponentContext): void;        // replaces constructor side-effects
  update(ctx: StepContext): void;           // cycles, dtUs, wires, peers (as today)
  reset(): void;                            // guaranteed (today: 4/1100 files)
  destroy(): void;                          // guaranteed (today: 8/1100 files)
  getPin(pinId: string): number;            // volts; the ONLY pin-read path
  setPin(pinId: string, volts: number): void; // the ONLY pin-write path
  capabilities(): string[];                 // declares 'i2c'|'spi'|'uart'|... support
}

// ── ONE handler shape for every protocol (replaces 8 classes) ──
interface ProtocolHandler<Req, Res> {
  readonly protocol: 'i2c'|'spi'|'uart'|'1wire'|'pwm'|'i2s'|'neopixel'|'sd'|'gpio';
  attach(comp: IComponent): void;
  onTransfer(req: Req): Res | Promise<Res>;
  onSelect?(selected: boolean): void;       // CS/SS gating, standardized
}

// ── Engine side (implemented once per engine family, in the runner) ──
interface EngineAdapter {
  capabilities(): string[];                 // 'gpio','i2c','spi','pwm','quantum-sync','persistence',...
  drivePin(boardPin: string, high: boolean): void;
  readPin?(boardPin: string): number | null;
  nowCycles(): number; nowUs(): number;
  schedule(delayCycles: number, cb: () => void): void;
  stepQuantum?(cycles: number): void;       // dual-core / WASM engines (UNO R4, micro:bit)
}

// ── Glue handed to components ──
interface ComponentContext {
  engine: EngineAdapter;                    // safe no-op defaults when headless/test
  netOf(pinId: string): string | null;
  peers(): IComponent[];
}
interface StepContext {
  cycles: number; dtUs: number;
  wires: ReadonlyMap<string, string[]>;     // net -> endpoints (as today)
}
```

Manifest schema v1 adds: `apiVersion: 1`, `capabilities[]`, handler
declarations per protocol. Existing manifests remain valid (defaults applied).

## 4. Package layout (exports map, per AGENTS.md npm-path rule)

```
@openhw/emulator            core types + BaseComponent (entry: dist)
@openhw/emulator/components registry + all built-in components
@openhw/emulator/protocols  ProtocolHandler base + 8 protocol adapters
@openhw/emulator/boards     board shells (pin maps, runners' board defs)
@openhw/emulator/react      OPTIONAL UI adapters (svg shells) — peer dep, never core
```

Rules: (a) core has **zero** React/DOM imports; (b) FE imports only via these
paths (`importEngine` stays the single resolution point during transition);
(c) published subpath names are frozen from day one — local-folder → npm swap
is a root-only change in `importEngine` + `vite.config.js` aliases.

## 5. Phases (each ends green: build + tests + one browser cell per board family)

Sequencing rule: **freeze everything in Phase 1** (types are cheap now,
expensive later); **implement in dependency order** — contract surface first,
behavior per family after. Items from §6A/§6F are tagged `[6B]`…`[6F]` where
they land; nothing ships as "later, maybe" — every catalogued API has a phase.

### Phase 0 — Baseline (0.5 day)
- [x] Record current test/build state: emulator `npm test`, FE `npm run build`, 1 e2e cell per family (AVR Uno, Pico, ESP32, STM32, UNO R4, micro:bit, SBC)
- [x] Snapshot component inventory (type → base class → handler) to TSV

### Phase 1 — Freeze v1 types, FULL surface (2–3 days) — *no behavior change*
- [x] `src/core/types.ts`: `IComponent`, `ProtocolHandler`, `EngineAdapter`, `ComponentContext` (incl. `hosts?`, `rng()`), `StepContext`, manifest v1 schema (incl. `domain` per net)
- [x] Extensions frozen in the same pass: `[6B]` `AnalogDevice`/`AnalogSolverLike`, `[6C]` `PhysicsDevice`/`torqueInfo`, `[6D]` `PowerDomain`, `[6E]` `HostProvider`, `[6F]` `Telemetry`/`SyncState`/`DisplaySurface`/`FirmwareTarget`/`AudioSink`/`Persistence`/`FaultModel` + determinism (`setSeed`)
- [x] ADR `docs/adr/0001-unified-component-api.md` recording this decision + the two-face design + full-coverage principle
- [x] `package.json`: `exports` map (§4), `types` entry; remove `react`/`react-dom` from core deps → move to `peerDependencies` + `/react` subpath; keep `main` working during transition (`./boards` and `./react` deferred per ADR-0001 addendum; `./schema` added)
- [x] Exit gate: emulator build + tests unchanged-green; FE build unchanged; catalogue (§9) matches exported types 1:1

### Phase 2 — EngineAdapter formalization (3–5 days)
- [x] Implement `EngineAdapter` in `avr-runner.ts` (`provideBusServices` → adapter class) and `arm-runner-base.ts` (same handle names, typed)
- [x] Extend to remaining runners by family: `esp32sc`, `pico`, `stm32f1/f4` (via arm base), `uno-r4` (+`stepQuantum`), `microbit-runner`, `retro`, `sbcemu`, `rpi-pyodide`
- [x] Each adapter declares `capabilities()`; components gain `ctx.engine.capabilities()` checks
- [x] `[6F]` Seed plumbing: runners own `setSeed`; `ctx.rng()` wired to a seeded PRNG (default: fixed seed in tests, time-derived in app)
- [x] `[6F]` `Persistence` capability: runners declare backing store (memory/OPFS/disk); `fw`/`sd` components read through `ctx` only
- [x] Deprecate raw handles: `_simCpu`, `_setAvrPinDirect`, `_simUpdatePhysics`, `_scheduleBoardCycles`, `_boardNetOf`, … → implemented *by* the adapter, marked `@deprecated`, removed only after Phase 4 audit shows zero callers
- [x] Exit gate: 1 e2e cell per family green; no component code changed yet

### Phase 3 — Component-side unification (1–2 weeks, incremental per component)
- [x] `BaseComponent` implements `IComponent` fully (init/reset/destroy are real methods with safe defaults; `getPin/setPin` become the only sanctioned accessors)
- [x] `[6F]` Formalize existing behavior behind the frozen types: telemetry hooks → `emitTelemetry` (zero-cost gate kept), `getSyncState()` → optional `SyncState`, `IDisplayRenderer` → `DisplaySurface` capability
- [x] Protocol adapters: wrap the 8 existing handler classes as `ProtocolHandler<Req,Res>` shims (behavior untouched); new components write only the new shape
- [x] Migrate by family, smallest first: logic gates → sensors → displays → protocol slaves → WASM components → actuators/boards (same wrapper interface; `openhw-ili9341-touch` and `openhw-pico-2354b` excluded due to WIP)
- [x] Manifest v1 fields (`apiVersion`, `capabilities`, net `domain`) added per component during its migration; validator warns, never breaks
- [x] `[6D]` Power-domain tagging: `domain` on nets in migrated manifests; cross-domain validation warning (not error) during migration
- [x] Exit gate per family: component tests (`new-components.test.mjs`) + its e2e cells green before moving on

### Phase 3B — Extension implementations (parallel-safe, 1 week)
- [x] `[6B]` `AnalogDevice`: stamp the 8 electrical folders (resistor, diode, NPN, photodiode, photoresistor, NTC, battery, joystick) into the bespoke MNA solver; joystick dual-pot wiper via `onParamsChanged`
- [x] `[6C]` `PhysicsDevice`: servo (target-angle + torque current draw) and DC motor (back-EMF + inertia) reference implementations; telemetry via `torqueInfo()`
- [x] `[6E]` `HostProvider`: inject browser providers (camera/network/location/audio/USB/files) from FE; null-provider headless default; camera/BLE/USB components re-pointed to `ctx.hosts`
- [x] `[6F]` `FirmwareTarget`: board components expose `firmwareArtifacts()`; `useHardwareFlashing` consumes it (FE stays the transport owner)
- [x] `[6F]` `AudioSink`: buzzer/speaker/DAC components emit PCM to the sink; FE provides AudioContext backend (or null sink)
- [x] Exit gate: each extension has ≥1 component + ≥1 test/fixture proving conformance

### Phase 3C — Teaching & determinism features (3–4 days) `[6F]`
- [x] `FaultModel`: declarative fault descriptors (stuck pin, NACK storm, corrupt byte, clock drift); runner UI to inject/clear; reference implementation on 1 sensor + 1 protocol slave
- [x] Determinism proof: same seed + same sketch ⇒ identical `getSyncState()` hash at fixed cycles, in CI
- [ ] `[6D]` Hardening: cross-domain errors become build-blocking once all migrated manifests are tagged (Phase 4)
- [x] Exit gate: fault-injection cell passes (fault on → observed → fault off → recovered)

### Phase 4 — Integration & hardening (3–5 days)
- [x] FE: all emulator imports funnel through package subpaths via `importEngine` (delete deep relative imports to emulator folders)
- [ ] Conformance suite: `vendor/emulator-hook-specs/` promoted to executable contract tests (component↔handler↔adapter↔extensions) — an external implementation passes = compatible (`src/core/conformance.test.mjs` wired, expansion in progress)
- [ ] Speed gate: quiet-window 60s @1× and 2×, <1% error, per AGENTS.md (contract must not add per-tick overhead — measure, don't assume)
- [ ] Docs: `INTEGRATING.md` (hello-world: one component + one handler + one adapter + one extension example), migration guide for component authors
- [ ] Remove deprecated handles after caller audit = 0 (`IComponentLike`/`ComponentContextLike` removed; `_board*` handles still have component callers)

### Phase 5 — Publish readiness (when you say go)
- [x] Version `1.0.2` with `exports` map, `CHANGELOG.md`, `files` whitelist (tsc `dist/` emit pending build-step decision)
- [x] Smoke-consumer test: `scripts/smoke-consumer.mjs` imports all 5 exported subpaths headless and runs one component end-to-end
- [ ] Push + publish only on explicit instruction (standing rule)

## 6. Risks & mitigations

| Risk | Mitigation |
|---|---|
| Per-tick overhead breaks pace accuracy | Contract is allocation-free in `update()`; Phase 4 speed gate blocks merge |
| 182 components × migration churn | Adapter shims first; migrate per family with tests as gate — never big-bang |
| Dual-core engines (UNO R4 RA4M1+S3, micro:bit) don't fit single-adapter mold | `stepQuantum` + capabilities are first-class in v1, validated against both runners in Phase 2 |
| WASM components bypass TS contract | Same `IComponent` wrapper around the WASM boundary; ABI unchanged |
| Remote push of work-in-progress | Stay local: `md` branch, commits only, push solely on your word |

## 6A. Full-coverage API — every class gets an interface (2026-12-16, revised)

Decision: **every component class gets a contract.** The 7 core primitives
(GPIO, ProtocolHandler, timed update, EngineAdapter, WASM wrapper,
environment, manifest/UI) cover all digital/protocol components directly.
The remaining classes get extension interfaces (§6B–§6E). The API *describes*
each seam uniformly; what an implementation promises varies per class and is
stated honestly per interface — an interface existing is not a claim of
physical fidelity.

| Class | Examples in tree | Extension |
|---|---|---|
| Raw passives / two-terminal electrical parts | `openhw-resistor`, `openhw-diode`, `openhw-npn-transistor`, `openhw-photodiode`, `openhw-battery` | §6B `AnalogDevice` — stamps into the bespoke MNA solver (R/C/PWL-diode/PWL-NPN only) |
| True analog front-ends (continuous transfer) | joystick pots, NTC/photoresistor dividers | §6B `AnalogDevice` (`onParamsChanged` from environment) |
| Coupled multi-domain physics | servo under load, motor back-EMF + inertia | §6C `PhysicsDevice` — coupled electrical↔mechanical state, integrated per tick |
| Mains / high voltage / RF power | (none in tree; relay-module is logic-level) | §6D `PowerDomain` — domain-tagged nets; solver refuses cross-domain shorts; relay = domain bridge. RF stays chip-level behavior, never field simulation |
| Host-coupled devices | camera, GPS live, BLE/network gateway, USB gadget | §6E `HostProvider` — injected host capability; contract defines the seam + safe no-op default |
| Cloud/remote-backed | `openhw-ble-network`, gateway flows | §6E `HostProvider` (`'network'` capability) — same seam, different provider |

Everything is expressible. Fidelity promises (solver-grade vs behavioral
vs host-passthrough) are stated per interface in API-CATALOG.md §9.

## 6F. Platform concerns (checked 2026-12-16 — what the world ships that we lacked)

Audited against existing behavior + comparable platforms. All added to the
catalogue (API-CATALOG.md §9.4–§9.11); none requires new simulation machinery:

| Concern | Status in our code | API added |
|---|---|---|
| Telemetry/observability | exists (gated hooks in `BaseComponent`) | §9.4 `Telemetry.emit` — formalized, zero-cost off |
| UI state mirroring | exists (`getSyncState()` polled by runners) | §9.5 `SyncState` + optional `applySyncState` (undo/restore) |
| Display streaming | exists (`IDisplayRenderer`/OffscreenCanvas) | §9.6 `DisplaySurface` capability |
| Time control & pace | exists (simulated µs, speed factors) | §9.7 — components must use simulated time only |
| Determinism / seeded runs | **missing** (no seed anywhere) | §9.7 `ctx.rng()` + `setSeed` — required for grading/CI reproducibility |
| Fault injection (teaching) | **missing** | §9.8 `FaultModel` — declarative stuck-pin/NACK/corruption injection |
| Hardware flashing | exists FE-side (`useHardwareFlashing`, WebSerial) | §9.9 `FirmwareTarget` — board-side artifact seam |
| Audio output | exists ad-hoc (FE AudioContext) | §9.10 `AudioSink` — typed PCM seam |
| Persistence (FS) | exists (littlefs/SD) | §9.11 `Persistence` capability — runner owns backing store |

Deliberately still absent (no platform ships these as component contracts,
and we don't need them): collaborative multi-user editing of one circuit,
cloud rendering of boards, and hardware-in-the-loop pin sharing beyond the
existing WebSerial flash/read seam.

## 6B. `AnalogDevice` extension (the 8th primitive)

```ts
interface AnalogDevice {
  // Stamp this device into the shared MNA solver at init; the solver owns
  // voltages/currents. Supported element set = current solver scope only:
  // R, C, D (PWL), NPN (PWL), V, I, E, G, SW. No L, no MOSFET/PNP, no AC.
  stamp(solver: AnalogSolverLike): void;
  onParamsChanged?(params: Readonly<Record<string, number>>): void; // e.g. pot wiper, lux, temp
}
```

- Battery → ideal V + series R stamp. Resistor/diode/NPN → direct stamps.
  Photodiode/photoresistor/NTC → R stamp with `onParamsChanged` from the
  environment model. Joystick → two R stamps sharing one wiper param.
- `AnalogProtocol` (today: sampling + averaging) becomes the *consumer*
  side and stays unchanged in behavior.

## 6C. `PhysicsDevice` extension (coupled electro-mechanical)

```ts
interface PhysicsDevice {
  // Mechanical state lives INSIDE the component; electrical pins are driven
  // from physics and physics consumes electrical input — both directions,
  // every tick. Integration is the component's own (semi-implicit Euler at
  // tick rate); the API only standardizes the seam, not the fidelity.
  step(dtUs: number, electrical: { voltage(pinId: string): number }): void;
  torqueInfo(): { torqueNm: number; speedRadS: number }; // for telemetry/UI
}
```

- Servo: position/velocity state; PWM duty → target angle → torque model;
  pin current drawn ∝ torque (so a stalled servo visibly loads its supply).
- DC motor: back-EMF = `ke * speedRadS` subtracted from applied voltage in
  its own current equation; inertia integrates torque.
- Fidelity promise: **behavioral-coupled**, explicitly not a physics engine.
  Accuracy is whatever each component's model claims — documented per component.

## 6D. `PowerDomain` extension (mains / HV / RF safety seam)

```ts
type PowerDomainId = 'logic' | 'isolated-low' | 'mains' | 'rf';
interface PowerDomain {
  domainOf(net: string): PowerDomainId;
  assertCompatible(netA: string, netB: string): void; // throws on cross-domain short without an isolator
}
```

- Every net is domain-tagged in the manifest (`domain: 'logic'` default).
- Connecting nets of different domains without an isolator component
  (optocoupler, relay, isolated DC-DC — all expressed as components with
  `domainOf` on each side) is a **validation error**, not silent simulation.
- Mains/RF *waveforms* are not simulated; a mains-domain pin carries only a
  logic-level presence signal. RF devices (NRF24, SX1276, CC1101) remain
  chip-register behavior — this seam exists so HV parts can be *represented
  safely*, not so fields get solved.

## 6E. `HostProvider` extension (host/cloud-coupled devices)

```ts
interface HostProvider {
  readonly capability: 'camera' | 'network' | 'location' | 'audio' | 'usb' | 'files';
  available(): boolean;
  // Component calls the provider; when unavailable the component degrades
  // deterministically (no capture, no fix, no link) instead of throwing.
  invoke?(op: string, args?: unknown): unknown;
}
```

- Injected via `ComponentContext.hosts` (optional map by capability).
- Browser app injects real providers (getUserMedia, WebSocket gateway, GPS);
  headless/test injects null providers → deterministic offline behavior.
- This is the seam that already exists informally for BLE/network/camera —
  formalizing it means those components stop reaching for globals.

## 7. Open questions (pending user confirmation)

1. **Versioning:** SemVer on the contract (`1.0.0` frozen) — OK, or do you want `0.x` until external users exist?
2. **License for the published package:** current `ISC` — keep, or move to MIT/Apache-2.0 for wider adoption?
3. **Scope of Phase 3:** migrate all 182 now, or only the protocol-handler families (53) and leave plain `BaseComponent` logic gates on shims?
4. **Board shells:** should `@openhw/emulator/boards` reuse the existing board definitions as-is, or define a new board schema at the same time?
