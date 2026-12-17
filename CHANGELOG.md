# Changelog

All notable changes to `@openhw/emulator` for the Unified Virtual-Component API (`UNIFIED-API-PLAN.md`) are documented in this file.

## [1.0.2] — 2026-12-16 (Unified Virtual-Component API, Phases 1–4)

### Added
- **Phase 1 — Frozen v1 Contract (`src/core/`)**:
  - `src/core/types.ts`: `IComponent`, `ProtocolHandler<Req, Res>`, `EngineAdapter`, `ComponentContext`, `StepContext`, `ProtocolName`, `HostCapability`, `PowerDomainId`, and manifest v1 types.
  - `src/core/extensions.ts`: `AnalogDevice`, `AnalogSolverLike`, `PhysicsDevice`, `PowerDomain`, `HostProvider`, `Telemetry`, `SyncState`, `DisplaySurface`, `FirmwareTarget`, `AudioSink`, `Persistence`, `FaultModel`, and `FaultDescriptor`.
  - `src/core/index.ts` barrel and `docs/adr/0001-unified-component-api.md`.
  - `package.json` `exports` map (`.`, `./components`, `./protocols`, `./core`, `./schema`) and `react`/`react-dom` moved to `peerDependencies` + `devDependencies`.
- **Phase 3 — Component-Side Unification & Shims**:
  - `BaseComponent` implements `IComponent` (`init`, `reset`, `destroy`, `getPin`, `setPin`, `capabilities`, `emitTelemetry`, widened `update(number | StepContext)`).
  - `src/protocol-handlers/shims.ts`: 8 legacy protocol handler → `ProtocolHandler` adapters.
  - `src/core/manifest-validate.ts`: warn-only v1 manifest validator (`validateManifestV1`) and `scripts/validate-manifests.mjs`.
  - `src/core/conformance.test.mjs`: executable contract tests (`npm run test:conformance`).
  - Migrated component families across logic gates, sensors, displays, protocol/radio/storage/audio, actuators/misc, and boards/CPUs (`apiVersion: 1`, `capabilities[]`, power-on `reset()`, `StepContext`-compatible `update()`).
- **Phase 3B & 3C — Extensions & Fault Injection**:
  - `src/core/host-providers.ts`, `src/core/audio-sink.ts` (`NullAudioSink`, `WebAudioSink`), `src/core/fault-model.ts`.
  - `AnalogDevice` stamps on electrical components, `PhysicsDevice` on servo/motor, `FirmwareTarget` on Uno, `FaultModel` on BME280/MCP3008.
- **Phase 4 — Integration & Packaging**:
  - Wired `validate:manifests` and `test:conformance` into `package.json` (`build` and `test` scripts).
  - Reconciled `AnalogElementExtra.c` vs `AnalogElementExtra.d` docs in `src/core/extensions.ts` and removed unused `IComponentLike`/`ComponentContextLike` aliases.
  - Added `files` whitelist, typed `exports` entries, and `scripts/smoke-consumer.mjs` headless subpath smoke test.

### Notes
- Local workspace WIP (`src/components/schematics.ts`, `src/components/index.ts`, `src/components/openhw-ili9341-touch/`, `src/components/openhw-pico-2354b/`) remains untouched outside the v1 migration.
- Open questions in `UNIFIED-API-PLAN.md` §7 (SemVer `1.0.0` vs `0.x`, `ISC` vs `MIT`/`Apache-2.0`, board shell schema) remain pending user confirmation.

