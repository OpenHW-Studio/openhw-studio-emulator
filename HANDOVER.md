# HANDOVER — Unified Virtual-Component API (Phases 0–4)

**Written:** 2026-12-16 · **State:** Phases 0, 1, 2, 3-foundation, 3B, 3C done+committed. Phase 3 family migration ~75% done. Phase 4 prep done, integration pending.
**Repos:** `openhw-studio-emulator` (branch `md`), `OpenHW-studio-frontend` (branch `md`). **All commits LOCAL — nothing pushed except where noted. Do NOT push without explicit user instruction.**

Read order: this file → `UNIFIED-API-PLAN.md` (design + §7 open questions) → `API-CATALOG.md` (every API) → `PHASE0-BASELINE.md` (measurements) → `docs/adr/0001-unified-component-api.md`.

---

## 1. What exists now (committed)

### Emulator repo (`openhw-studio-emulator`, md)
| Commit | Contents |
|---|---|
| `167378a` | UNIFIED-API-PLAN.md (the plan) |
| `47cc303` | platform-concern APIs added to plan+catalogue |
| `4e8d823` | full-coverage decision (PhysicsDevice/PowerDomain/HostProvider) |
| `0bc72f8` | API-CATALOG.md + coverage-limits addendum |
| `451a241` | **Phase 1 freeze**: `src/core/types.ts` (14 exports), `extensions.ts` (33), `core/index.ts` barrel, `package.json` exports map (`.`, `./components`, `./protocols`, `./core`; `./boards`+`./react` DEFERRED per ADR addendum), react/react-dom → peer+dev, ADR-0001, `component-inventory.tsv`, `PHASE0-BASELINE.md` |
| `9d2c2a8` | **Phase 3 foundation**: BaseComponent implements IComponent (additive: init/reset/destroy/getPin/setPin/capabilities/emitTelemetry; update widened to `number\|StepContext`), 8 ProtocolHandler shims (`src/protocol-handlers/shims.ts`), `src/core/manifest-validate.ts` (warn-only, no callers yet), ADXL345 reset-visibility fix |
| `4a6feeb` | **Phase 3C**: `src/core/fault-model.ts`, BaseComponent fault plumbing (single null-check), BME280 nack-storm, MCP3008 corrupt-byte, `faults-determinism.test.mjs` 5/5 |
| `3a0f291` | **Phase 3B**: AnalogDevice stamps (8 electrical folders), PhysicsDevice (servo/motor), `src/core/host-providers.ts`, `src/core/audio-sink.ts`, Uno FirmwareTarget (returns null), camera manifest caps, `extensions-3b.test.mjs` 15/15 |
| `f06fc02` | baseline/evidence docs update |
| `f687789` | **Logic gates family** (19 folders migrated) |
| `b9b1f96` | **Phase 4 prep**: `import-audit.tsv` (164 sanctioned/33 benign/13 migrate), `src/core/conformance.test.mjs` (8 subtests, pass under `--experimental-transform-types`) |
| `9370ec8` | **Sensors family** (~23 folders) — VERIFIED by integrator pre-commit (pins untouched vs HEAD, valid JSON, 3C fault branches intact) |
| `ea18b2c` | **Displays family** (~14 folders: reset clears VRAM + dirty queue, caps) — ili9341-touch EXCLUDED (see §4) |

### Frontend repo (md) — Phase 2 EngineAdapters
| Commit | Contents |
|---|---|
| `f45e5e44` | `AvrEngineAdapter` + `ArmEngineAdapter` (typed, setSeed/mulberry32 rng, legacy handles re-installed FROM adapters, `@deprecated` marks). **FE build verified green 28.45s.** |
| `67cb2c2c` | ESP32/Pico/STM32F1/F4 subclass adapters delegating to canonical ARM-base RNG. tsc: zero errors in new code. |
| `e5fe7b39` | UNO R4 (real `stepQuantum`), micro:bit, retro, sbcemu×2, rpi-pyodide adapters. Persistence backing=memory where real; none on retro/pi3. User uno-r4 WIP preserved verbatim. |

FE commits before those (`2d353be1` squash of 158, `18ed351e` BJT fix, `d6a73977` capacitor-current fix + 19 analog tests) were already pushed/pending per earlier instructions — check `git log origin/md..HEAD` before assuming push state. **Backend** compiler-perf commits (`b29821f`,`6b49209`,`0360fcc`) and **emulator** servo fix were PUSHED earlier (`0360fcc`, `1365d49`); emulator plan commits from `167378a` onward are LOCAL ONLY.

## 2. Verified baselines (gates — must not regress)

- Emulator `npm test`: **32 pass / 11 skip / 2 fail** — the 2 fails are PRE-EXISTING `Autofix integration` CLI exit-code tests. Signature has held through every commit above. Components stage separately: 31/31.
- Emulator `npm run build`: RED pre-existing on user WIP `src/components/schematics.ts` ("schematic stubs out of date") — do not fix unless owner lands their WIP (it's their dirty file, see §4).
- FE `npm run build`: PASS recorded (37.9s, Lane B) with Phase 2 Lanes 1–3 in-tree. Re-verify at next RAM window (≥4096 MiB ×2 readings + PSI-full ≤2). Always `git checkout -- public/version.json` after builds.
- E2E cells (Lane B, recorded in PHASE0-BASELINE.md): ESP32/STM32/UNO R4/micro:bit/SBC PASS; Uno 6/7 (PB3 spec regex, cell bug not engine); Pico 0/2 navigation-destroyed (likely mid-run tree edits/restart — RETRY in quiet tree still owed).
- tsc: use FE binary `../OpenHW-studio-frontend/node_modules/.bin/tsc --noEmit --strict --skipLibCheck --module esnext --target es2022`. Bare `npx tsc` in emulator hits a placeholder package — don't.
- Tests need flags: emulator node tests run with `--experimental-transform-types` (see package.json test:components). Plain `node --test` on .ts-importing files FAILS spuriously.

## 3. What's left (next steps, in order)

1. **Protocol/radio/storage family** (~23 folders: mfrc522, nrf24l01, cc1101, sx1276, sim800l, gps, pcf8574, mcp23017, pca9685/9865, sd-card, sdio-host, inmp441, sph0645, pcm5102, max98357, 5w-speaker, usb-cdc-gadget, usb-device, ble-network, ir-receiver, ir-remote). Lane was launched, died on usage limit BEFORE editing (verify `git status` — if clean for these, it never started). Pattern: copy logic-gates/sensors migration (manifest apiVersion+caps, power-on reset, setPin swaps only where identical, update() untouched or trivial unwrap). AudioSink adoption only if trivially safe, else handoff note.
2. **Boards/CPU/breadboard family** (~50 folders: ESP32×5, Pico×6, STM32×11, UNO R4×2, micro:bit, Arduino×4, ATTiny85, PI3/4/5, RP4A/B, 6502/8051/8085/8086/8088/z80/rv32, breadboards×3, power-supply, charger, image, text, logic-analyzer, simulation-monitor). Lane died pre-edit. Mostly manifest-only (board shells have no logic.ts) — that still counts as migrated. Uno already has FirmwareTarget (3B) — add manifest fields only, preserve. Capabilities must be HONEST (evidence in folder code); `domain` tagging: leave unset (logic default) unless unambiguous.
3. **ili9341-touch** (see §4) — needs its owner's WIP landed or reviewed first; then migrate (manifest already touched by displays lane — verify compat) and commit separately.
4. **FE-build gate + Pico/Uno cells re-run** in a quiet tree at a ≥4 GiB window (owed since Phase 0; Lane B retry lane died on usage limit before running — `phase0-gate-rerun.md` will NOT exist; create it).
5. **Phase 4 integration**: (a) fix the 13 migrate-list deep imports per `import-audit.tsv`; (b) wire `validateManifestV1` into build/test (warn-only); (c) wire conformance.test.mjs into npm test globs; (d) runner wiring handoffs from 3B: call `stamp()/step()/onParamsChanged()` (nodes are `${id}:${pin}`; battery internal node `${id}:__src`); (e) speed gate: quiet-window 60s @1×/2× <1% error; (f) remove deprecated handles only after caller audit = 0.
6. **Known doc bug to reconcile**: frozen `AnalogElementExtra.d` docs say Q-control, real solver uses `extra.c` for Q base — 3B stamps set BOTH. Pick one in Phase 4 and update extensions.ts comment.
7. **Test-harness note**: `new-components.test.mjs` mirror-copies an explicit file list — new core files used at runtime (fault-model refs were INLINED in 3C for this reason) need mirror-list additions by that file's owner. Anchor: `src/components/faults-determinism.test.mjs` header explains.

## 4. DO NOT TOUCH (other lanes'/user's dirty WIP — verified authorship)

Emulator working tree currently also contains (leave exactly as-is):
- `src/components/index.ts` (modified: pico2354b export line) + `src/components/openhw-pico-2354b/` (untracked folder, manifest exists, NO logic.ts) — pico lane WIP, Dec 13.
- `src/components/schematics.ts` (modified — causes the pre-existing build red) — user WIP.
- `src/components/openhw-ili9341-touch/logic.ts` (+40 user lines) AND its `manifest.json` (displays lane touched it pre-crash: apiVersion/caps added ON TOP of user WIP — needs owner review before any commit of that folder).
FE working tree: unofficial uno-r4 vendor/engine modified files + `public/version.json` (build noise, revert freely) + untracked `tests/e2e/f1-bootprobe.spec.js`, `tests/e2e/uno-r4-components.spec.js` — uno lane WIP.

## 5. Standing rules (hard constraints)

- Branch `md` everywhere. **Commits local only; NEVER push without explicit user instruction.**
- Zero behavior change per migration slice: additive edits, legacy call paths byte-identical, subagent diffs spot-verified by integrator before commit (pattern: check reset bodies replicate constructors, manifest pins unchanged vs HEAD via `git show HEAD:<path>`).
- Skip-and-report beats forcing (precedents: 74hc165 duplicate update(), DHT-22 TS2415s, NLSF595 SPIProtocol private-state residue).
- RAM gates for heavy runs: MemAvailable ≥4096 MiB ×2 readings (5s apart) + PSI-full ≤2; scratch ONLY under `<repo>/.tmp-vitest` (never /tmp — tmpfs quota EDQUOT history); `TMPDIR/TEMP/TMP` → `.tmp-vitest` for playwright; e2e serial `--workers=1` per file; NO source edits mid-run (Vite HMR kills pages).
- Small tasks <2 min: run immediately if MemAvailable ≥3 GiB (log the value) — don't queue.
- §7 open questions (in UNIFIED-API-PLAN.md + ADR-0001, defaults marked pending): SemVer 1.0.0 frozen? License ISC vs MIT/Apache? Phase 3 scope all-families (assumed yes, in progress)? Boards reuse schemas (assumed yes)? — **User has not answered yet; form was presented in the originating session.** Do not silently change these defaults; ask.

## 6. Key file map

| File | What |
|---|---|
| `UNIFIED-API-PLAN.md` | Design, phases, §6A–6F extensions, §7 questions |
| `API-CATALOG.md` | Every API + fidelity promises (§8) + extensions (§9) |
| `src/core/types.ts` | Frozen core contract (14 exports) |
| `src/core/extensions.ts` | Frozen extensions (33 exports; `IComponentLike`/`ComponentContextLike` are DEPRECATED aliases — use types.ts names) |
| `src/core/manifest-validate.ts` | Warn-only v1 validator (no callers until Phase 4) |
| `src/core/conformance.test.mjs` | Contract scaffold (8 subtests; run with `--experimental-transform-types`) |
| `src/core/fault-model.ts`, `host-providers.ts`, `audio-sink.ts` | 3B/3C seams |
| `src/protocol-handlers/shims.ts` | 8 legacy-handler → ProtocolHandler adapters |
| `component-inventory.tsv` / `import-audit.tsv` / `PHASE0-BASELINE.md` | Phase 0 evidence |
| FE `src/worker/runners/*-runner.ts` | EngineAdapters live here (12 classes) |
| FE `tests/unit/pyodide-analog.test.mjs` | Analog solver regressions (19 tests) |

## 7. Suggested relaunch prompts (copy-paste starters)

- "Continue Phase 3 protocol family from HANDOVER.md §3.1 — same migration pattern as logic-gates (f687789), verify-then-commit discipline, signature must stay 32/11/2."
- "Continue Phase 3 boards family from HANDOVER.md §3.2 — manifest-heavy, honesty rules for capabilities/domain as written there."
- "Run the owed FE-build + Pico/Uno cell gate per HANDOVER.md §3.4 (RAM-gated, quiet tree)."
