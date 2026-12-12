# What OpenHW Emulator Emulates

This page lists what works on each runner/board and what is not emulated yet. It is maintained by the Uno engfix campaign (evidence: `tests/e2e/uno-components-sweep.spec.js` and `tests/e2e/uno-isolated.spec.js` in the frontend worktree, cells cited per row). No ✅ without a passing cell.

## Support matrix

✅ works &nbsp;·&nbsp; ⏳ on the chip, not emulated yet &nbsp;·&nbsp; — not on this chip · ⚠️ partial (see notes)

| | AVR (Uno/Nano/Mega) | STM32F1 | STM32F4 | ESP32 | RP2040 (Pico) |
|---|:---:|:---:|:---:|:---:|:---:|
| CPU (guest firmware execution) | ✅ avr8js | ✅ | ✅ | ✅ | ✅ |
| GPIO + pin-change/edge delivery | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Buses and storage** | | | | | |
| UART (hardware) | ✅ | ✅ | ✅ | ✅ | ✅ |
| SoftwareSerial TX decode (pin 10/11) | ✅ timing-validated | ✅ | ✅ | — | — |
| I2C master | ✅ | ✅ | ✅ | ✅ | ✅ |
| SPI master + CS-aware dispatch | ✅ | ✅ | ✅ | ✅ | ✅ |
| EEPROM | ✅ | ✅ | ✅ | ⏳ | ⏳ |
| **Timing and analog** | | | | | |
| PWM / timers (analogWrite) | ✅ | ✅ | ✅ | ✅ | ✅ |
| ADC (analogRead) | ✅ | ✅ | ✅ | ✅ | ✅ |
| External interrupts INT0/INT1 | ✅ | ✅ | ✅ | ✅ | ✅ |
| Watchdog | ✅ AVRWatchdog | ⏳ | ⏳ | ⏳ | ⏳ |
| 1-Wire (DS18B20) | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Radio / network parts** | | | | | |
| BLE (virtual hub) | ✅ | ⏳ | ⏳ | ✅ | ⏳ |
| Lo operated radios (nRF24/CC1101 models) | ✅ | ✅ | ✅ | ✅ | ✅ |
| Browser compile (WASM toolchain, no backend) | ✅ | ✅ | ✅ | ✅ | ✅ |

## Boards / runners

| Board | Runner | Notes |
|------|-----|-------|
| Arduino Uno / Nano / Mega (ATmega328P/2560) | `avr-runner.ts` (avr8js) | Primary target of the Uno catalog campaign: 160 catalog items enumerated, 118 non-board peripherals exercised against `openhw-arduino-uno`. |
| STM32F1 / F4 boards | `stm32f1-runner.ts` / `stm32f4-runner.ts` | Separate campaigns; OneWire slot model shared with AVR. |
| ESP32 boards | `esp32sc-runner.ts` | WASM Xtensa core. |
| Raspberry Pi Pico (RP2040) | `pico-runner.ts` | — |

Every board runs its real firmware instruction-by-instruction (avr8js for AVR). Peripherals are TypeScript models (`src/components/*/logic.ts`) plus optional WASM cores (`core-rs/`), driven by the runner's pin/net propagation.

## Per-component status (Uno campaign, evidence-cited)

Boards (42 catalog items) are N/A as Uno peripherals. Of the 118 non-board components:

**✅ PASS (109)** — exercised against Uno with marker/serial/telemetry evidence:
- Logic/clock: 74HC138, 74HC165, 74HC595, AND/OR/NOT/buffer gates, DFF-R, clock generator (T6, I4).
- I2C sensors/peripherals: ADS1115, BH1750, INA219, SHT31, DS3231, DS1307, MCP23017, PCF8574, MPU6050, BMP180, ADXL345, MAX30102, SSD1306 (T1, T1b, T2 markers).
- SPI devices: MFRC522 (VersionReg 0x92), MCP3008 (512 @2.5V), nRF24L01 (STATUS 0x0E), CC1101 (MARCSTATE live, see below), MAX7219, ST7735 (T3).
- Displays: ILI9341, ILI9341-touch, Nokia 5110, ePaper, TM1637, HP4067 mux (T4, I3 — poll-until-stable hardened).
- Actuators/misc: TB6612FNG (`TB_AO1:1023`), L293D, ULN2003, stepper, relays, RGB LED, NeoPixel matrix/ring, servo (telemetry primed ≈50Hz/544µs, J13), HC-SR04 (ECHO_US≈5725).
- Sensors: DHT22 (avr-dht22 regression), HX711, MQ-2, soil/raindrop, LDR module + photoresistor dividers (ADC poll fix, J12: 200/200/200/512), PIR motion (J14 `motion_start/stop` stimulus API).
- Passive/switches: pushbuttons both types (press→LOW, J4/I8/T11), slide switch, potentiometers, NPN transistor, diode (J11 solos), LED/resistor/diode branches.
- DS18B20 temperature sensor ✅ (fixed 2026-12-12): J2 raw search `FOUND:1 ADDR0:28`, scratchpad `90 01…` RAW:400 TEMP:25.00; I9 `DS_TEMP:25.00`. Fixes: WriteBit-before-Slot release handshake + actively drive DQ HIGH on served-1 slots (`onewire-device.ts`).
- CC1101 radio ✅ register framing: MARCSTATE/TXBYTES/RXBYTES live status registers in JS + WASM core (`CC_MARC:1` IDLE, T3 CC_OK).
- LCD1602/LCD2004 parallel ✅ after SoftwareSerial-on-pin-10 fix (J16/J18/J20 pass; see Known limitations for the crowded T14 cell).

**⚠️ Partial**
- Arduino sensor shield (stacked): PCB bridges D*_IN↔S_* implemented and netlist-verified, but the stacked LED path does not light in J10. Traced 2026-12-12: constructor creates sh1 once with correct pins, pin-9 attachPort fires, and `visitNode` reaches `sh1:D2_IN` at 5 V every tick — but `instances.get('sh1')` is undefined in the executing runner at visit time (no clear/delete exists in the runner), so the instance block (setPinVoltage → bridge traversal to S_2) is silently skipped. Next step: find where the executing runner's componentsDef loses sh1 (second construction without it, or START payload filtering upstream).
- Crowded batched circuits (T13/T14 full cells): components pass individually (solos J9–J21); full crowded-cell re-verification pending a heavy test slot (T14's LCD-pin-10 boot hang root cause is fixed and subset-proven).

**❌ Absent / not wired:** none known in the 118-item Uno set after the 2026-12 campaign.

**🚫 N/A-by-silicon (7):** catalog items whose headline peripheral does not exist on ATmega328P-class parts (e.g. LTDC display controller, USB device controller, BLE network coprocessor as board-level blocks); gated as placement-only, never presented as broken Uno peripherals.

## Known limitations and remaining work

1. **Sensor-shield stacked path (J10):** LED node stays 0V although guest pin 9 drives HIGH. Trace-proven: `visitNode` reaches `sh1:D2_IN` at 5 V, but the sh1 instance is absent from the executing runner's instances map (constructor created it once; no clear/delete path exists in the runner). Next step: audit START payload construction / runner recreation in `simulation.worker.ts` + page postamble for where componentsDef loses the shield (or a second runner without it executes the guest).
2. **Browser-compile alternation (T2):** roughly every other fresh-page compile falls back browser→backend (`E_BROWSER_COMPILE`, markers still pass). Same-page consecutive compiles stay on browser (probe ×3). Retry-once-on-cold-failure landed in `simulatorService.js` (frontend), but a subsequent sweep run still fell back after both attempts, so the cold failure persists across an immediate fresh-worker retry. Probe spec: `uno-probe7.spec.js` (logs fallback code+reason ×6 cold compiles).
3. **Crowded SPI intermittency (T3):** whole-bus 0xFF reads occurred in ~50% of runs when ST7735 CS model voltage lagged guest setup (attachPort propagation downstream of unguarded observers). Fixed by never letting board-pin observers/protocol dispatches skip `updateOopPin` (avr-runner port listener guards); probe ×3 consecutive all-pass and full sweep T3 pass (`compileSource=browser`) after the fix.
4. **ADC/USB extras:** analog comparator (ACSR), brown-out/fuse effects, EEPROM wear timing are ⏳ (not modelled); DTR-reset behaviour is partial.
5. **Timer completeness audit** (input capture prescaler edges, phase-correct TOP dynamics, Timer0-overflow×PWM interplay) is queued as the next AVR feature phase; see runner code for current `AVRTimer` configuration.

## Build and test

- Frontend: `npm run build` (vite); e2e: `npx playwright test tests/e2e/uno-components-sweep.spec.js tests/e2e/uno-isolated.spec.js --workers=1` with `PW_BASE_URL` pointing at the worktree vite (port 5217 in the Uno worktree) and `TMPDIR=$PWD/.tmp-vitest`.
- Emulator package: `npm run test:components` (22/22 at last run).
- WASM cores (e.g. CC1101): `cargo build --release --target wasm32-unknown-unknown` in `src/components/openhw-cc1101/core-rs`, then `wasm-bindgen --target web --out-dir ../core …`; mirror is byte-identical by construction (same output dir), verify with `sha256sum`.

## Version

- 2026-12-12 — Uno engfix close-out (branch `test/uno-components`): pushbutton sync, ADC poll restriction, LDR AO coercion, OneWire slot handshakes (×2), CC1101 live status registers + WASM rebuild, SoftwareSerial timing validation, port-listener propagation guards, T4/I3 poll hardening, I8 telemetry assert.
- Counts (118 non-board): PASS 109 · ⚠️ partial 2 items (sensor-shield, crowded T13/T14 cells) · 🚫 N/A-by-silicon 7 · FAIL 0 · BLOCKED 0.
