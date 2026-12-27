# @openhw/emulator — API Catalogue (v1)

**Status:** CONTRACT SPEC (target v1 — see `UNIFIED-API-PLAN.md` for the phased migration).
Entries marked `existing` describe today's code; `new` entries are introduced by the unified API.
Everything here is versioned together as **API v1**; breaking changes bump the major.

---

## 0. How to read this catalogue

- **Component side** — what a virtual component implements.
- **Engine side** — what a runner/engine provides (`EngineAdapter`).
- **Glue** — helpers that connect the two (and legacy adapters during migration).

---

## 1. Component side — `IComponent` (new contract, `BaseComponent` becomes the reference impl)

| API | Signature | Existing? | Explanation |
|---|---|---|---|
| `id` | `readonly string` | existing | Unique instance id inside a circuit. Immutable after construction. |
| `type` | `readonly string` | existing | Manifest type key, e.g. `openhw-bme280`. Selects pins, defaults, UI shell. |
| `init(ctx)` | `(ctx: ComponentContext) => void` | **new** (today: constructor side-effects) | One-time setup *after* the runner attaches services. The only place engine/net access is guaranteed. Must be idempotent-safe. |
| `update(ctx)` | `(ctx: StepContext) => void` | existing (signature standardized) | Called every tick with monotonic cycles. Today runners call `update(cpuCycles, wires, instances)`; v1 passes a context object wrapping the same data. Must never throw into the tick (runners catch). |
| `reset()` | `() => void` | **new guarantee** (today: 4/1100 files) | Return to power-on state: pins cleared, protocol state machines reset, timers cancelled. Called on sim restart. Default impl clears pins + state. |
| `destroy()` | `() => void` | **new guarantee** (today: 8/1100) | Release everything: unschedule callbacks, detach handlers, free WASM handles. Called on removal. Default impl is a safe no-op. |
| `getPin(pinId)` | `(string) => number` | existing (formalized) | Pin voltage in volts. The **only** sanctioned pin-read path in v1. |
| `setPin(pinId, volts)` | `(string, number) => void` | existing (formalized) | Set own pin voltage. The **only** sanctioned pin-write path in v1. |
| `capabilities()` | `() => string[]` | **new** | Declares supported protocols/features (`'i2c'`, `'spi'`, `'quantum-sync'`, …). Runners/UI branch on this, never on board type. |

## 2. Protocol side — one handler shape for every protocol

Today there are 8 incompatible handler classes. v1 replaces them with adapters
implementing one shape; existing classes keep working behind shims during migration.

| API | Signature | Existing? | Explanation |
|---|---|---|---|
| `protocol` | `readonly ProtocolName` | **new** | `'i2c' \| 'spi' \| 'uart' \| '1wire' \| 'pwm' \| 'i2s' \| 'neopixel' \| 'sd' \| 'gpio' \| 'can'` |
| `attach(comp)` | `(comp: IComponent) => void` | **new** (today: implicit via extends) | Bind handler to its component; handler reads/writes pins only via `comp.getPin/setPin`. |
| `onTransfer(req)` | `(req: Req) => Res \| Promise<Res>` | **new** (today: `onI2C`, `onSPI`, … per-class) | One transfer entry point for all protocols. `Req`/`Res` are per-protocol typed payloads (byte arrays, register maps, samples). |
| `onSelect(selected)` | `(boolean) => void` (optional) | **new** | Standardized CS/SS/enable gating (today each protocol invents its own). |
| `I2CProtocol` shim | class | existing (17 comps) | Legacy adapter: register-map transfers → `onTransfer({op:'read'\|'write', addr, reg, data})`. |
| `SPIProtocol` shim | class | existing (11 comps) | Legacy adapter: byte-stream transfers → `onTransfer({bytes, dc?, csActive})`. |
| `PWMProtocol` / `PulseProtocol` shim | class | existing (5 comps) | Duty/period reports → `onTransfer({duty, periodUs})` / pulse edges. |
| `UARTProtocol` shim | class | existing (2 comps) | Byte stream → `onTransfer({bytes})`; RX via `ctx.engine` pin drive. |
| `NeoPixelProtocol` shim | class | existing (2 comps) | GRB frame → `onTransfer({pixels: [r,g,b][]})`. |
| `I2SProtocol` shim | class | existing (2 comps) | Sample frames → `onTransfer({samples: Int16Array, channels})`. |
| `OneWireProtocol` shim | class | existing (1 comp) | Bit-level presence/data → `onTransfer({bits})` + timed response via `schedule`. |
| `CANProtocolShim` | class | **new** | CAN bus frames → `onTransfer({ op?, frame: { id, data, extended?, rtr?, dlc? } })` returning `{ ack, frames }`. |
| `AnalogProtocol` | class | existing (consumer side) | Samples a pin, averages, emits `onAnalogVoltageChange(pin, volts, rawAdc)`. Stays as the consumer pattern; producers use `AnalogDevice` (§3). |

## 3. Analog side — `AnalogDevice` (8th primitive, new)

Connects raw electrical parts (resistor, diode, NPN, battery, photodiode,
potentiometers) to the shared bespoke MNA solver. Scope is deliberately the
current solver's: R, C, PWL diode, PWL NPN, V, I, E, G, SW — nothing more.

| API | Signature | Existing? | Explanation |
|---|---|---|---|
| `stamp(solver)` | `(solver: AnalogSolverLike) => void` | **new** | Stamp this device's elements into the shared solver at init. The solver then owns all node voltages/currents. |
| `onParamsChanged(params)` | `(Record<string, number>) => void` (optional) | **new** | Live parameter updates: pot wiper position, lux, temperature. Re-stamps/updates element values. |
| `AnalogSolverLike` | interface | existing (`AnalogSolver`) | `add(type,name,a,b,value,extra)`, `set(name,value)`, `solve(dtUs, rail)`, `voltage(node)`, `current(name)`, `charge(name)`, `kclResidual`. Regression-tested in FE `tests/unit/pyodide-analog.test.mjs`. |

## 4. Engine side — `EngineAdapter` (implemented once per engine family, in the runner)

| API | Signature | Existing? | Explanation |
|---|---|---|---|
| `capabilities()` | `() => string[]` | **new** | Engine feature flags: `'gpio'`, `'i2c'`, `'spi'`, `'pwm'`, `'quantum-sync'`, `'persistence'`, … Components branch on this. |
| `drivePin(boardPin, high)` | `(string, boolean) => void` | existing (`_driveBoardPin`) | Drive a board-side net to a logic level. AVR: `driveInput()`; ARM: `engine.setGpioInput()`; others: their equivalent. |
| `readPin(boardPin)` | `(string) => number \| null` (optional) | **new** | Sample a board pin's voltage, or `null` when the engine can't. |
| `nowCycles()` | `() => number` | existing (`_boardCyclesNow`) | Monotonic engine cycle counter (same value `update()` receives). |
| `nowUs()` | `() => number` | existing (`_boardCyclesPerUs` + `cyclesToUs`) | Simulated microseconds. Per-engine cycles/µs scale hides here. |
| `schedule(delayCycles, cb)` | `(number, () => void) => void` | existing (`_scheduleBoardCycles`) | Run `cb` after N engine cycles (OneWire/DHT responses, PWM edges). AVR: `addClockEvent`; ARM: sched queue. |
| `stepQuantum(cycles)` | `(number) => void` (optional) | **new** (today: per-runner code) | Advance a dual-core/WASM engine by a quantum and sync. Required only by engines declaring `'quantum-sync'` (UNO R4, micro:bit). |
| `netOf(componentPin)` | `(string) => string \| null` | existing (`_boardNetOf` + `_boardPinOf`) | Resolve own pin → board pin via the netlist. Exposed on the context, not the adapter (see §5). |

Deprecated runner handles (removed after Phase-4 audit = zero callers):
`_simCpu`, `_setAvrPinDirect`, `_simUpdatePhysics`, `_scheduleBoardCycles`,
`_boardCyclesNow`, `_boardCyclesPerUs`, `_boardTimeMs`, `_boardNetOf`,
`_boardPinOf`, `_driveBoardPin` — each maps 1:1 to an `EngineAdapter` method above.

## 5. Glue — contexts and helpers

| API | Signature | Existing? | Explanation |
|---|---|---|---|
| `ComponentContext` | `{ engine, netOf, peers(), hosts? }` | **new** (today: loose handles) | The only object `init()` receives. Headless/test default: no-op engine + empty peers + no hosts, so components instantiate safely anywhere. |
| `StepContext` | `{ cycles, dtUs, wires, peers }` | **new wrapping** (today: positional args) | Per-tick data. `wires` = net → endpoints map (unchanged semantics). Allocation-free: same object reused per component. |
| `driveLogicPin(comp, pinId, high)` | helper | existing (`bridge-drive.ts`) | Set own pin + notify engine via adapter. The pattern every active-drive component uses (OneWire presence, DHT response). |
| `cyclesToUs(cycles)` | helper | existing | Engine cycles → µs using the adapter's scale. |
| `numericAttr(value, fallback)` | helper | existing | Forgiving hex/dec/object → number coercion for attrs. |
| `disconnectedPins(comp, graph, ids)` | helper | existing | Connectivity validation shared by peripheral models. |
| `issue(ruleId, message, compIds, remediation)` | helper | existing | Standard telemetry/validation issue shape. |

## 6. Manifest (schema v1)

| Field | Type | Existing? | Explanation |
|---|---|---|---|
| `type` | string | existing | Component type key (`openhw-bme280`). |
| `pins[]` | `{id, …}` | existing | Pin definitions; ids must match `getPin/setPin` usage exactly. |
| `apiVersion` | `1` | **new** | Contract version this component targets. Absent = legacy (shim path). |
| `capabilities[]` | string[] | **new** | Declared features; must equal `capabilities()` at runtime. |
| `handlers` | `{i2c?: …, spi?: …}` | **new** | Per-protocol handler declarations → which `ProtocolHandler` the runner instantiates. |
| `ui.svg` / `ui.interactive` | path / string[] | existing | Artwork + interactive element ids (owned by the `/react` adapter subpath in v1). |
| `wasm` | `{abi, file, …}` | existing | WASM-heavy components; wrapped behind the same `IComponent` face, ABI unchanged. |
| `libraries` | string[] | existing | Arduino libraries the generated-code path needs. |
| `stimuli` | `StimulusDescriptor[]` | **new** | Declarative environment/stimulus controls (`{ id, key, kind, min?, max?, default?, options? }`) feeding `StimulusTarget`. |

## 7. Package subpaths (frozen names)

| Subpath | Contents | Notes |
|---|---|---|
| `@openhw/emulator` | Core types, `BaseComponent` reference impl | Zero React/DOM. The v1 contract lives here. |
| `@openhw/emulator/components` | Registry + all built-in components | Tree-shakable; import only what you wire. |
| `@openhw/emulator/protocols` | `ProtocolHandler` base + legacy shims + `AnalogProtocol` | §2 of this catalogue. |
| `@openhw/emulator/core` | Pure TypeScript contract barrel (`types`, `extensions`, `manifest-validate`, `fault-model`, `host-providers`, `audio-sink`) | Zero React/DOM. |
| `@openhw/emulator/schema` | Validation schema helpers (`component-schema.js`) | Circuit validation issue & rule types. |
| `@openhw/emulator/boards` | Board shells (`src/boards/index.ts`: `BoardShellDefinition`, `BOARD_PROFILES`, `toBoardShell`, `getBoardPinIds`) | Zero React/DOM; reuses board manifests behind `EngineAdapter`. |
| `@openhw/emulator/react` | Optional SVG/UI adapters (`src/react/index.ts`: `SvgComponentShell`, `DisplayRenderContext`, `useDisplayRenderWorker`) | Optional; `react` is a peer dependency only. |

## 8. Fidelity boundaries (what each interface promises)

Every component class has an API (decision 2026-12-16: full coverage).
What varies is the **promise** — stated here so nobody over-trusts a model:

- **Solver-grade** (§3 `AnalogDevice`): node voltages/currents are solved.
  Scope: R, C, PWL diode, PWL NPN, V, I, E, G, SW only. No MOSFET/PNP,
  inductors, AC analysis, subcircuits, exponential models, foundry libs.
- **Behavioral-coupled** (§9.1 `PhysicsDevice`): electrical↔mechanical
  feedback exists, integration is per-component; accuracy is whatever the
  component's model claims, documented per component.
- **Safety-seam only** (§9.2 `PowerDomain`): domains prevent invalid
  connections; mains/RF waveforms are never simulated.
- **Host-passthrough** (§9.3 `HostProvider`): behavior comes from the host;
  unavailable provider ⇒ deterministic offline degradation, never a throw.

## 9. Extension interfaces (full coverage)

### 9.1 `PhysicsDevice` — coupled electro-mechanical components

| API | Signature | Existing? | Explanation |
|---|---|---|---|
| `step(dtUs, electrical)` | `(number, {voltage(pinId)}) => void` | **new** (today: physics hidden inside `update()`) | Advance mechanical state by dt. Electrical input read via the provided accessor; pin currents/drives written back via `setPin`. |
| `torqueInfo()` | `() => {torqueNm, speedRadS}` (optional) | **new** | Telemetry/UI readout for coupled devices (servo load, motor RPM). |

Applies to: servo (position/torque/current-draw coupling), DC/stepper motors
(back-EMF, inertia). Promise: behavioral-coupled, not a physics engine.

### 9.2 `PowerDomain` — mains/HV/RF safety seam

| API | Signature | Existing? | Explanation |
|---|---|---|---|
| `PowerDomainId` | `'logic' \| 'isolated-low' \| 'mains' \| 'rf'` | **new** | Domain tag every net carries (`logic` default). |
| `domainOf(net)` | `(string) => PowerDomainId` | **new** | Which domain a net belongs to (from manifest). |
| `assertCompatible(a, b)` | `(string, string) => void` | **new** | Throws/validates when two domains meet without an isolator component (relay, optocoupler, isolated DC-DC). |

Promise: safety seam only — no mains/RF waveform simulation. RF radio chips
remain register-level behavior.

### 9.3 `HostProvider` — host/cloud-coupled devices

| API | Signature | Existing? | Explanation |
|---|---|---|---|
| `capability` | `'camera' \| 'network' \| 'location' \| 'audio' \| 'usb' \| 'files'` | **new** | Which host service this provider implements. |
| `available()` | `() => boolean` | **new** | Is the host service usable right now (permission granted, gateway reachable…)? |
| `invoke(op, args?)` | `(string, unknown?) => unknown` (optional) | **new** (today: ad-hoc globals) | Perform a host operation. Unavailable ⇒ component degrades deterministically; never throws into the tick. |

Injected via `ComponentContext.hosts?: Partial<Record<capability, HostProvider>>`.
Populated capabilities: `camera`, `network`, `location`, `audio` (§9.10), `usb`, `files`.
Browser injects real providers; headless/test injects none. Applies to:
camera capture, GPS live feed, BLE/network gateway, USB gadget, audio out.

### 9.4 `Telemetry` — observability (zero-cost when disabled)

| API | Signature | Existing? | Explanation |
|---|---|---|---|
| `telemetryEnabled` / `telemetryMode` | fields | existing (`BaseComponent`) | Master switch + `'detail' \| 'summary'` verbosity. Runner-set, manifest-tunable (`telemetry.template`, `criticalKeys`, `watchedParams`). |
| `emitTelemetry(event)` | `(TelemetryEvent) => void` | **new** (today: gated hooks in base class) | Component reports a structured event (register read, frame rendered, violation). When disabled this is a guaranteed no-op — the T1 gate pattern, formalized. |

### 9.5 `SyncState` — UI/state mirroring

| API | Signature | Existing? | Explanation |
|---|---|---|---|
| `getSyncState()` | `() => SyncState \| null` (optional) | existing (runners call it) | Read-only snapshot for UI/adapters (e.g. LED duty = illum/total, display dirty). Runners already poll it per tick; v1 makes it part of the contract. |
| `applySyncState?(state)` | `(SyncState) => void` (optional) | **new** | Restore a snapshot (undo, hot-reload, session restore). Absent ⇒ component is not restorable and the runner says so. |

### 9.6 `DisplaySurface` — streamed framebuffers

| API | Signature | Existing? | Explanation |
|---|---|---|---|
| `IDisplayRenderer` | `{ mount(canvas), render?(frame), unmount() }` | existing | OffscreenCanvas surface contract (ILI9341/SSD1306/e-paper/HUB75…). v1 absorbs it as the display capability: components declare `'display'`, runner supplies the surface. |
| dirty/frame pacing | via `StepContext` | existing (pattern) | Render only when dirty; heartbeat for blanking. Standardized so new displays don't reinvent pacing. |

### 9.7 `TimeControl` — clocks, stepping, speed (runner-side, component-visible)

| API | Signature | Existing? | Explanation |
|---|---|---|---|
| `nowUs()` / tick quantum | (see §4) | existing | Simulated time source. Components must use it, never wall-clock. |
| speed factor | runner setting (0.25×–8×) | existing | Pace multiplier; components stay correct at any factor because they integrate against simulated dt. |
| `setSeed?(seed)` / determinism | `(number) => void` (optional) | **new** | Fixed-seed runs reproduce bit-exact (grading, CI, bug reports). Components route all randomness through `ctx.rng()`. |
| `rng()` | `() => number` | **new** | Seeded RNG from the context — the only sanctioned randomness source. |

### 9.8 `FaultModel` — deliberate failure injection (teaching/robustness)

| API | Signature | Existing? | Explanation |
|---|---|---|---|
| `injectFault(fault)` | `(Fault) => void` (optional, runner-driven) | **new** | Runner asks a component to misbehave on purpose: stuck pin, NACK storm, corrupted byte, clock drift. For classroom fault-finding exercises. |
| `Fault` descriptor | `{kind, pin?, rate?, durationCycles?}` | **new** | Declarative; component applies it in `update()`/`onTransfer()` and clears after duration. |

### 9.9 `FirmwareTarget` — hardware flashing seam

| API | Signature | Existing? | Explanation |
|---|---|---|---|
| `firmwareArtifacts()` | `() => {hex?, elf?, uf2?, bin?} \| null` (optional, board-side) | **new** (today: FE-side `useHardwareFlashing`) | Board components expose compiled artifacts for WebSerial/USB flashing. Components (non-board) never implement this. |

### 9.10 `AudioSink` — sound output seam

| API | Signature | Existing? | Explanation |
|---|---|---|---|
| `AudioSink` | `push(samples: Int16Array, rateHz)`, `setGain(v)` | **new** (today: ad-hoc AudioContext in FE) | Buzzer/speaker/I²S-DAC components emit PCM into the sink; host provides the actual AudioContext (or a null sink headless). A `HostProvider` capability (`'audio'`) with a typed payload. |

### 9.11 `Persistence` — filesystems & saved state

| API | Signature | Existing? | Explanation |
|---|---|---|---|
| `fs()` | `() => FileSystemLike \| null` (capability `'persistence'`) | existing (littlefs/SD components) | Board/components expose a file API (LittleFS, SD). Runner decides the backing store (memory, OPFS, disk); component sees only the interface. |

### 9.12 `StimulusTarget` — environment & interactive stimuli

| API | Signature | Existing? | Explanation |
|---|---|---|---|
| `onEnvironmentChanged(env)` | `(Readonly<Record<string, number \| boolean \| string>>) => void` | **new** | Receives environment/stimulus updates (lux, temperature, force, etc.) declared via `manifest.stimuli[]` (`StimulusDescriptor`). |
