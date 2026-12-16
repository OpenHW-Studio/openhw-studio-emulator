# ADR 0001: Unified Virtual-Component API

- **Status:** Accepted — pending user confirmation on §7 defaults
- **Date:** 2026-12-16
- **Package:** `@openhw/emulator`
- **Source plan:** `UNIFIED-API-PLAN.md` §§3, 4, 5 (Phase 1), 7

## Context

Measured fragmentation (2026-12-16; `UNIFIED-API-PLAN.md` §1):

- **Three component worlds with no common interface.** 129× `BaseComponent`,
  53× protocol classes (`I2CProtocol` 17, `SPIProtocol` 11, `PWM` 3,
  `UART` 2, `Pulse` 2, `NeoPixel` 2, `I2S` 2, `OneWire` 1) spread over
  8 classes, and 7× `WasmComponent` — no common interface between the
  three worlds.
- **Lifecycle is effectively absent.** `init()` in 3 files, `reset()` in 4,
  `destroy()` in 8, `tick()` in 1 — of ~1,100 logic files (<1%). Setup and
  teardown are not guaranteed.
- **Pin access is not uniform.** `setPinVoltage` appears in 58 files and
  `getPinVoltage` in 68; the rest poke `this.pins`/`attrs`/runner handles
  directly.
- **~10 undocumented runner handles.** Optional handles such as
  `_driveBoardPin`, `_boardNetOf`, `_scheduleBoardCycles`,
  `_boardCyclesNow`, `_boardCyclesPerUs`, `_boardTimeMs`, `_boardPinOf`,
  `_simUpdatePhysics` are installed per-runner "only if missing", with no
  typed contract.
- **Package shape leaks the frontend into core.** `@openhw/emulator`
  v1.0.2 has `main` pointing at raw TS source, no `exports` map, and
  `react`/`react-dom` are core `dependencies` — so every consumer of core
  pays for (and is coupled to) React.

What already works and must not regress: every runner steps components via
`inst.update(cpuCycles, currentWires, allInstances)`, and `bridge-drive.ts`
already enforces "components never reach into runner internals."

## Decision

Adopt one versioned contract with two faces, frozen in Phase 1
(`UNIFIED-API-PLAN.md` §§3–5). No component behavior or simulation
semantics change under this decision; Phases 2–4 implement it
incrementally.

### Two-face v1 contract

**Component side — implemented by every virtual component:**

- `IComponent`: `id`, `type`,
  `init(ctx: ComponentContext)`, `update(ctx: StepContext)`,
  `reset()`, `destroy()` (guaranteed, unlike today),
  `getPin(pinId)` / `setPin(pinId, volts)` as the *only* pin-read /
  pin-write paths, and `capabilities()` declaring protocol support
  (`'i2c' | 'spi' | 'uart' | ...`).
- `ProtocolHandler<Req, Res>`: one handler shape for every protocol,
  replacing the 8 protocol classes — `protocol`
  (`'i2c'|'spi'|'uart'|'1wire'|'pwm'|'i2s'|'neopixel'|'sd'|'gpio'`),
  `attach(comp)`, `onTransfer(req)`, and optional `onSelect(selected)`
  for CS/SS gating.
- Glue: `ComponentContext` (`engine`, `netOf(pinId)`, `peers()`, plus
  `hosts?` and `rng()`) and `StepContext` (`cycles`, `dtUs`, `wires`).
  Manifest schema v1 adds `apiVersion: 1`, `capabilities[]`, handler
  declarations per protocol, and a `domain` per net; existing manifests
  remain valid (defaults applied).

**Engine side — implemented once per engine family, in the runner:**

- `EngineAdapter`: `capabilities()`, `drivePin(boardPin, high)`,
  optional `readPin?(boardPin)`, `nowCycles()` / `nowUs()`,
  `schedule(delayCycles, cb)`, and optional `stepQuantum?(cycles)` for
  dual-core / WASM engines (e.g. UNO R4, micro:bit). Translation between
  component expectations and engine details lives here, nowhere else:
  components never see engine details, and runners never see component
  internals.

### Full-coverage extensions (§6A–§6F)

Every component class gets a contract; an interface existing is not a
claim of physical fidelity — fidelity promises are stated per interface.

- `AnalogDevice` / `AnalogSolverLike` — raw passives and two-terminal
  parts stamp into the bespoke MNA solver (R/C/PWL-diode/PWL-NPN scope
  only); `onParamsChanged` for potentiometer wipers, lux, temperature.
- `PhysicsDevice` — coupled electro-mechanical devices (servo, DC motor):
  mechanical state lives inside the component, `torqueInfo()` for
  telemetry/UI; behavioral-coupled, explicitly not a physics engine.
- `PowerDomain` — domain-tagged nets (`logic | isolated-low | mains |
  rf`); cross-domain shorts without an isolator component are a
  validation error. Mains/RF waveforms are not simulated.
- `HostProvider` — host/cloud-coupled devices (camera, network,
  location, audio, USB, files) injected via `ctx.hosts`, with a safe
  no-op/null default for headless and test runs.
- Platform concerns: `Telemetry` (zero-cost gated `emit`),
  `SyncState` (plus optional `applySyncState`), `DisplaySurface`,
  simulated-time discipline with seeded determinism (`ctx.rng()` /
  `setSeed`), `FaultModel` (declarative stuck-pin / NACK-storm /
  corruption injection for teaching), `FirmwareTarget` (hardware
  flashing seam), `AudioSink` (typed PCM), and `Persistence`
  (runner-owned backing store).

### Allocation-free `update()` discipline

`update()` sits on the per-tick hot path: the contract is
allocation-free there, and Phase 4's speed gate (quiet-window 60s @1×
and 2×, <1% error) blocks merge if the contract adds per-tick overhead.
Measure, don't assume.

### Five frozen package subpaths (§4)

Published subpath names are frozen from day one, so the later
local-folder → npm package swap (per `AGENTS.md`) is a root-only change
in `importEngine` plus `vite.config.js` aliases:

```
@openhw/emulator            core types + BaseComponent
@openhw/emulator/components registry + all built-in components
@openhw/emulator/protocols  ProtocolHandler base + protocol adapters
@openhw/emulator/boards     board shells (pin maps, board defs)
@openhw/emulator/react      OPTIONAL UI adapters — peer dep, never core
```

Rules: (a) core has zero React/DOM imports; (b) the frontend imports
only via these paths (`importEngine` stays the single resolution point
during transition); (c) subpath names never change after freezing.

## Defaults adopted — PENDING user confirmation

The following are the defaults from `UNIFIED-API-PLAN.md` §7, adopted
for Phase 1 so work can proceed. **Each is explicitly pending user
confirmation** and may be revised by the user without reopening the
rest of this decision:

1. **Versioning — PENDING user confirmation:** SemVer on the contract,
   `1.0.0` frozen (rather than `0.x` until external users exist).
2. **License — PENDING user confirmation:** keep the current `ISC`
   license for the published package (rather than moving to
   MIT/Apache-2.0).
3. **Phase 3 scope — PENDING user confirmation:** migrate all families
   (all 182 components), rather than only the 53 protocol-handler
   families and leaving plain `BaseComponent` logic gates on shims.
4. **Board shells — PENDING user confirmation:** `@openhw/emulator/boards`
   reuses the existing board definitions/schemas as-is, exposed behind
   `EngineAdapter`, rather than defining a new board schema at the
   same time.

## Addendum (2026-12-16, integration)

- `./boards` and `./react` subpaths are **deferred** in the Phase 1 exports map: `src/boards/` and `src/react/` do not exist yet (board shells live in runners today; SVG/UI adapters live FE-side). Both names stay reserved in plan §4 and are added when those homes land (Phase 2/3) — adding them now would export broken targets.
- FE-build exit gate deferred to Phase 2 (machine RAM gate; see `.tmp-vitest/phase0-baseline.md`). Emulator gates held: tests 32 pass / 11 skip / 2 pre-existing Autofix failures (unchanged signature); `npm run build` red pre-existing on user WIP `src/components/schematics.ts` (untouched).

## Consequences

### What gets easier

- **New engine = 1 adapter.** Implementing `EngineAdapter` once per
  engine family is the whole engine-side job; components gain
  `ctx.engine.capabilities()` checks instead of probing undocumented
  runner handles.
- **New component = 1 contract.** One `IComponent` + one
  `ProtocolHandler<Req,Res>` shape (+ at most one extension interface)
  replaces three component worlds and 8 protocol classes.
- Lifecycle (`init`/`reset`/`destroy`), pin access (`getPin`/`setPin`),
  determinism (`setSeed`), and host coupling (`ctx.hosts`) become
  guaranteed, typed seams instead of per-file conventions.
- Core becomes frontend-agnostic: no React/DOM in core, React moves to
  a peer dependency behind the optional `/react` subpath.

### What it costs

- **Phase 2 (3–5 days):** formalize `EngineAdapter` in `avr-runner.ts`
  and `arm-runner-base.ts`, then extend by family (`esp32sc`, `pico`,
  `stm32f1/f4`, `uno-r4` with `stepQuantum`, `microbit-runner`, `retro`,
  `sbcemu`, `rpi-pyodide`); seed and persistence plumbing.
- **Phase 3 (1–2 weeks, incremental per component):** `BaseComponent`
  implements `IComponent` fully; protocol handlers wrapped as shims;
  migration by family, smallest first (logic gates → sensors →
  displays → protocol slaves → WASM components), each gated by
  component tests and e2e cells.
- **Phase 3B/3C (parallel-safe):** extension implementations
  (`AnalogDevice`, `PhysicsDevice`, `HostProvider`, `FirmwareTarget`,
  `AudioSink`, `FaultModel`, determinism proof).
- **Phase 4 (3–5 days):** frontend import funnel through package
  subpaths, executable conformance suite, speed gate, docs
  (`INTEGRATING.md`, migration guide), and deprecated-handle removal.
- **Phase 5:** publish readiness (`1.0.0` with `exports` build) only on
  explicit instruction.

### Escape hatches

- **Shims first:** the 8 existing protocol handler classes are wrapped
  as `ProtocolHandler<Req,Res>` shims with behavior untouched; new
  components write only the new shape.
- **Deprecated handles until zero callers:** raw handles (`_simCpu`,
  `_setAvrPinDirect`, `_simUpdatePhysics`, `_scheduleBoardCycles`,
  `_boardNetOf`, …) are implemented *by* the adapter, marked
  `@deprecated`, and removed only after the Phase 4 audit shows zero
  callers.
- Existing manifests remain valid (defaults applied); the manifest
  validator warns, never breaks, during migration.
- `main` keeps working during the transition while the `exports` map
  is introduced; local-folder → npm import swap stays a root-only
  change in `importEngine` + `vite.config.js` (per `AGENTS.md`).

## Alternatives considered

- **ngspice replacement — rejected.** Realtime mismatch: the bespoke
  MNA solver already fits every tick, whereas ngspice is a batch
  SPICE engine that does not fit the realtime stepping model. It is
  also outside the user-set scope for this work.
- **Contract-only, without the engine side — rejected.** If only the
  component side were contracted, engine↔component translation would
  leak back into components (per-runner handles, ad-hoc pin poking) —
  exactly the fragmentation measured above. The `EngineAdapter` face
  is what keeps translation in one place per engine family.
- **Big-bang rewrite — rejected.** 182 working components must not
  regress; a rewrite trades a working tree for migration risk. The
  phased plan (freeze types → adapters → shims → per-family migration,
  each phase ending green) keeps every step reversible and tested.

## References

- `UNIFIED-API-PLAN.md` §§1–7 (problem measurement, target contract,
  package layout, phases, risks, full-coverage extensions, open
  questions).
- `AGENTS.md` (engine sourcing: runner imports funnel through
  `importEngine` + `vite.config.js` `resolve.alias`; published module
  paths used from day one).
