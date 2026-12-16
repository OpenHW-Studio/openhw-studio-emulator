# Phase 0 baseline (2026-12-16)

Machine gates at measurement: MemAvailable 4653->4907 MiB, PSI full avg10=0.00 (both readings pass).

## Emulator `npm test` (openhw-studio-emulator @ md 167378a + local WIP)
- Result: 45 tests, 32 pass, 11 skipped, **2 FAIL (pre-existing)**
- Failures: `Autofix integration (CLI + MCP controller)` — 2 subtests failed (testCodeFailure). Unrelated to unified-API work; Phase 1 exit gate = same signature (32/11/2), no new failures.
- Inventory: component-inventory.tsv (169 folders; Base 127, I2C 15, SPI 8, Wasm 4+1, PWM 3, UART 2, Pulse 2, I2S 2, NeoPixel 2, OneWire 1, TwoWire 1, none 1) + manifest-inventory.tsv cross-check (subagent A, DONE):
  - 168/168 manifests parse, ZERO duplicate types, ZERO folder/type mismatches vs logic scan. Sole extra folder: `auth/` (ProtectedRoute.jsx, not a component).
  - `openhw-pico-2354b` HAS manifest (49 pins, board) but no logic.ts yet.
  - Pins: min 0 (6 folders), max breadboard 830. Libraries live at autocoding.libraries (34 nonempty / 21 empty / 113 absent), no top-level field.
  - Flags: board 36, display 14, sd-token 11.
  - Quirks: openhw-led manifest references nonexistent ./core/led_core_bg.wasm (note admits pure-JS smoke); 8 manifests reference missing ui.svg (RP4A/RP4B->PI4.svg, hp4067, image, ir-remote, lcd2004, lcd2004-i2c, text); ble-network + sdio-host have no ui/svg at all.

## Emulator build (Phase 1 gate check)
- `npm run build` FAILS pre-existing: `schematic stubs out of date (1 files): src/components/schematics.ts` — the user's dirty WIP file, untouched by Phase 1. Gate = signature unchanged (tests 32/11/2 held after integration ✓, types tsc strict ✓). Owner must regenerate schematics when landing their WIP.

## Phase 2 lane 3 (uno-r4/microbit/retro/sbcemu/rpi-pyodide adapters) — code landed, BUILD GATE BLOCKED-BY-RAM
- 6 files, +698/-3, esbuild syntax-clean per lane; uno-r4 user WIP verified preserved (driving bit + TEMP-DEBUG intact). stepQuantum REAL on uno-r4 (same runUntil quanta as _tick); persistence backing=memory on r4-wifi/microbit/sbcemu/pyodide, none on retro/pi3. NOT committed pending FE build (MemAvailable ~3.0-3.3 GiB, gate 4096; other lanes' Chromium consuming). Commit + build gate ride the first clean window with lanes 1/2.
- Lane B verdict (unchanged): DIED with machine app-crashes, no cells file. FE-build gate + cells deferred to first clean window (below).

## FE build + e2e cells (Subagent B verdict: DIED with machine app-crashes, no cells file produced)
- Per main-lane fallback directive: FE-build gate re-run requested, but MemAvailable fell 3962->1988 MiB across 6 polls (sibling lanes consuming) — below the 4096 MiB gate. **Gate deferred to Phase 2 exit gates** (first Phase-2 agent with a clean memory window runs FE build + 1 cell/family). Nothing heavy was launched under pressure.

## E2E cells per family (exit-gate seeds)
- PENDING (Subagent B): AVR Uno, Pico, ESP32, STM32, UNO R4, micro:bit, SBC — recorded, heavy runs RAM-gated/staggered.
