# Integrating with `@openhw/emulator` (Unified API v1)

This guide covers how to author a v1 component, protocol handler, engine adapter, and extension against `@openhw/emulator`, plus how to migrate legacy components off `_board*` handles.

Canonical contracts live in:
- [src/core/types.ts](src/core/types.ts) (`IComponent`, `ComponentContext`, `StepContext`, `ProtocolHandler`, `EngineAdapter`, `ComponentManifest`)
- [src/core/extensions.ts](src/core/extensions.ts) (`AnalogDevice`, `PhysicsDevice`, `PowerDomain`, `HostProvider`, `FaultModel`, `AudioSink`, `Telemetry`, `SyncState`, `DisplaySurface`, `FirmwareTarget`)
- [src/core/manifest-validate.ts](src/core/manifest-validate.ts) (`validateManifestV1`)
- [src/core/conformance.test.mjs](src/core/conformance.test.mjs) (executable contract suite)

---

## 1. Hello World: Minimal v1 Component

Create a folder under `src/components/<name>/` with `manifest.json` and `logic.ts`:

```json
{
  "type": "openhw-example-sensor",
  "apiVersion": 1,
  "capabilities": ["gpio"],
  "handlers": { "gpio": { "pin": "OUT" } },
  "pins": [
    { "id": "VCC", "type": "power" },
    { "id": "GND", "type": "power" },
    { "id": "OUT", "type": "output" }
  ],
  "attrs": { "threshold": 2.5 }
}
```

```ts
import { BaseComponent } from '../BaseComponent';
import type { StepContext } from '../../core/types';

export class ExampleSensorLogic extends BaseComponent {
  constructor(id: string, manifest: any) {
    super(id, manifest);
    this.state = { ...this.state, tripped: false };
  }

  reset(): void {
    super.reset();
    this.state = { ...this.state, tripped: false };
  }

  update(timeOrCtx: number | StepContext): void {
    const _cycles = typeof timeOrCtx === 'object' ? timeOrCtx.cycles : timeOrCtx;
    const vcc = this.getPin('VCC');
    const tripped = vcc >= Number(this.attrs?.threshold ?? 2.5);
    if (tripped !== this.state.tripped) {
      this.state.tripped = tripped;
      this.stateChanged = true;
    }
    this.setPin('OUT', tripped ? vcc : 0);
  }
}
```

**Rules for v1 components:**
- `manifest.json` must declare `"apiVersion": 1`, `"pins": [...]` (use `[]` for pinless virtual devices), and honest `"capabilities": [...]`.
- `reset()` must restore power-on constructor state (not `init()` mutations).
- `update()` must accept `number | StepContext` and avoid per-tick heap allocations.

---

## 2. Hello World: `ProtocolHandler` (via `I2CProtocolShim`, `CANProtocolShim`, or direct)

For new I2C/SPI/UART/1-Wire/PWM/I2S/NeoPixel/SD/CAN devices, implement `ProtocolHandler` (or wrap a legacy `I2CProtocol` subclass with `I2CProtocolShim`, or a CAN handler with `CANProtocolShim` from [src/protocol-handlers/shims.ts](src/protocol-handlers/shims.ts)):

```ts
import type { ProtocolHandler, ProtocolTransfer } from '@openhw/emulator/core';

export class EchoI2CHandler implements ProtocolHandler<'i2c'> {
  readonly protocol = 'i2c' as const;
  private regs = new Uint8Array(16);

  onTransfer(tx: ProtocolTransfer<'i2c'>) {
    if (tx.op === 'write' && tx.reg !== undefined) {
      for (let i = 0; i < tx.data.length; i++) {
        this.regs[(tx.reg + i) & 0x0f] = tx.data[i];
      }
      return { ack: true, data: [] };
    }
    const count = tx.count ?? 1;
    const start = tx.reg ?? 0;
    const out = Array.from({ length: count }, (_, i) => this.regs[(start + i) & 0x0f]);
    return { ack: true, data: out };
  }
}
```

For CAN devices, implement `CANHandlerLike` (`onCANFrame(frame: CANFrame)`) and wrap with `CANProtocolShim`, or implement `ProtocolHandler<CANTransferReq, CANTransferRes>` directly (`protocol: 'can'`).

---

## 3. Hello World: `EngineAdapter`

Runners expose an `EngineAdapter` to decouple components from board-specific globals:

```ts
import type { EngineAdapter } from '@openhw/emulator/core';

export function createMinimalAdapter(): EngineAdapter {
  let cycles = 0;
  const queue: Array<{ at: number; cb: () => void }> = [];
  return {
    capabilities: () => ['gpio', 'i2c'],
    drivePin: (_boardPin, _high) => { /* push external level into MCU port */ },
    readPin: (_boardPin) => null,
    nowCycles: () => cycles,
    nowUs: () => cycles / 16,
    schedule: (delayCycles, cb) => { queue.push({ at: cycles + delayCycles, cb }); },
    stepQuantum: (n) => { cycles += n; },
  };
}
```

Note the argument order: `EngineAdapter.schedule(delayCycles, cb)` normalizes the legacy `_scheduleBoardCycles(cb, delayCycles)` order.

---

## 4. Hello World: Extensions (`AnalogDevice` & `StimulusTarget`)

Implement `AnalogDevice` from `@openhw/emulator/core` to stamp into the shared MNA solver (`AnalogSolver`). Use `${this.id}:${pin}` for pin nodes (and `${this.id}:__src` for internal nodes such as battery EMF). Implement `StimulusTarget` (`onEnvironmentChanged(env)`) and declare `stimuli[]` in `manifest.json` to receive environment/stimulus updates from runners:

```ts
import { BaseComponent } from '../BaseComponent';
import type { AnalogDevice, AnalogSolverLike } from '../../core/extensions';

export class PotDividerLogic extends BaseComponent implements AnalogDevice {
  private solver: AnalogSolverLike | null = null;
  private rTop = '';
  private rBot = '';

  stamp(solver: AnalogSolverLike): void {
    this.solver = solver;
    this.rTop = solver.add('R', `${this.id}_TOP`, `${this.id}:VCC`, `${this.id}:SIG`, 5000);
    this.rBot = solver.add('R', `${this.id}_BOT`, `${this.id}:SIG`, `${this.id}:GND`, 5000);
  }

  onParamsChanged(params: Readonly<Record<string, number>>): void {
    if (!this.solver || typeof params.wiper !== 'number') return;
    const w = Math.max(0.001, Math.min(0.999, params.wiper));
    this.solver.set(this.rTop, 10000 * (1 - w));
    this.solver.set(this.rBot, 10000 * w);
  }
}
```

---

## 5. Component Author Migration Guide (`_board*` → `ComponentContext`)

When migrating a component off legacy runner-injected `_board*` handles:

| Legacy handle | v1 replacement | Notes |
|---|---|---|
| `_driveBoardPin(boardPin, high)` | `ctx.engine.drivePin(boardPin, high)` | Keep fallback until all runners call `inst.init(ctx)` |
| `_boardCyclesNow()` | `ctx.engine.nowCycles()` | Monotonic engine cycle count |
| `_boardCyclesPerUs()` | Derive from `ctx.engine.nowUs()` | Avoid exposing raw MHz assumptions |
| `_boardTimeMs()` | `ctx.engine.nowUs() / 1000` | Simulated ms |
| `_scheduleBoardCycles(cb, delay)` | `ctx.engine.schedule(delay, cb)` | **Argument order swapped** |
| `_boardPinOf(pin)` / `_boardPinFor(pin)` / `_boardNetOf(pin)` | `ctx.netOf(pin)` | Returns `string \| null` |

### Remaining `_board*` / `_driveBoardPin` / `_scheduleBoardCycles` Caller Inventory

As of Phase 4, FE runners (`avr-runner.ts`, `arm-runner-base.ts`) still install the legacy handles on component instances and do not yet invoke `inst.init(adapter.contextFor(id))` for every component. The following files in `openhw-studio-emulator/src/` retain fallback callers (and must keep them until runners call `init(ctx)`):

- **Core / Shared helpers:** `src/components/BaseComponent.ts` (4 refs), `src/components/bridge-drive.ts` (7 refs)
- **Protocol handlers:** `src/protocol-handlers/onewire-device.ts` (13 refs), `src/protocol-handlers/neopixel-device.ts` (6 refs), `src/protocol-handlers/keypad.ts` (4 refs), `src/protocol-handlers/pulse-device.ts` (2 refs)
- **Components (17 files):** `DHT-22/logic.ts` (10), `openhw-hc-sr04/logic.ts` (8), `openhw-ir-receiver/logic.ts` (5), `PIR-Motion-Sensor/logic.ts` (5), `logic-d-flipflop/logic.ts` (4), `logic-d-flipflop-r/logic.ts` (4), `logic-d-flipflop-dsr/logic.ts` (4), `MQ2-gas-sensor/logic.ts` (3), `openhw-74hc165/logic.ts` (3), `openhw-hx711_5/logic.ts` (3), `openhw-inmp441/logic.ts` (3), `openhw-rotary-encoder/logic.ts` (3), `openhw-sph0645/logic.ts` (3), `openhw-servo/logic.ts` (2), `openhw-buzzer/logic.ts` (1), `openhw-led/logic.ts` (1)
- **Tests (reference/contract):** `src/components/new-components.test.mjs` (2), `src/core/conformance.test.mjs` (1)
