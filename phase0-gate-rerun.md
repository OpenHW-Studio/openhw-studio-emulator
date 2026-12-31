# Phase 0 & Phase 4 Gate Re-Run (2026-12-16)

**Machine window:** MemAvailable 6945 → 6831 MiB (5s apart), PSI full `avg10=0.00` (before FE build); 6458 MiB (before Pico quiet-tree re-run); 7125 MiB (before speed-panel quiet-tree re-run). All scratch/`TMPDIR`/`TEMP`/`TMP` directed to `<repo>/.tmp-vitest`.

## Emulator (`openhw-studio-emulator`, branch `md`)
- `npm run test:validation`: **32 pass / 11 skip / 2 fail** (pre-existing `Autofix integration` CLI exit-code subtests; signature held).
- `npm run validate:smoke`: **PASS** (all smoke cases passed).
- `npm run test:components`: **31/31 PASS**.
- `npm run test:conformance`: **10/10 PASS** (expanded conformance suite covering `IComponent`, `validateManifestV1`, `ProtocolHandler`/`I2CProtocolShim`, `EngineAdapter`, `AnalogDevice`, `PhysicsDevice`, `PowerDomain`, `HostProvider`, `FaultModel`, `AudioSink`).
- `npm run validate:manifests`: **168 manifests checked** (59 warnings, **0 errors**, warn-only exit 0).
- `node scripts/smoke-consumer.mjs`: **PASS** (`SMOKE_CONSUMER_PASS: 5/5 subpaths imported; NotGateLogic lifecycle verified`).
- `tsc --noEmit --strict --skipLibCheck --module esnext --target es2022` on `src/core/{types,extensions,manifest-validate,index,fault-model,host-providers,audio-sink}.ts` + `src/protocol-handlers/shims.ts`: **0 errors** in core/shims (3 pre-existing errors in transitive `openhw-neopixel-matrix/glue.ts` and `src/protocol-handlers/onewire-device.ts`).

## Frontend (`OpenHW-studio-frontend`, branch `md`)
- `npm run build`: **PASS in 29.35s** (`public/version.json` reverted via `git checkout -- public/version.json`).
- `tests/e2e/uno-phaseb.spec.js --workers=1`: **6/7 PASS** (3.5m). PB1, PB2, PB4, PB5, PB6, PB7 passed; PB3 failed only on the pre-existing `num(verdict.serial, 'C0:(\\d+)')` regex matching the first `C0:1` while serial output reached `C0:37 C1:37 CP:74`.
- `tests/e2e/pico-gpio-in.spec.js --workers=1` (quiet tree, `vite:200`, `health:200`): **2/2 PASS** (1.3m). Both `[1/2]` RP2040 (`PICO_IN_READY`, `PICO_IN_LEVEL:0:1`) and `[2/2]` RP2350-M33 (`PICO2_IN_READY`, `PICO2_IN_LEVEL:0:1`) passed.
- `tests/e2e/board-speed-panel.spec.js --workers=1` (quiet tree, `vite:200`, `health:200`): **2/4 PASS, 1 skipped** (1.5m). `openhw-rp4a` (`254%`, `guest 1580ms / wall 651ms`) and `openhw-pi5` (`171%`, `guest 2300ms / wall 1089ms`) passed; `openhw-pi3` hit `Execution context was destroyed` on cold first load; `openhw-rp4b` ran (`121%`, `guest 4630ms / wall 1482ms`) and failed assertion expecting `'MIPS'` in `shot.title`.
