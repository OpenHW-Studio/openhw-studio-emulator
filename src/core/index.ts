/**
 * @openhw/emulator — core barrel (API v1, Phase 1 freeze).
 *
 * This is the `.` entry's type surface: the two-face contract (component
 * side + engine side) from `./types`, plus every extension interface from
 * `./extensions`. Types only — this barrel emits no runtime code, so
 * importing it costs nothing at runtime and keeps the allocation-free
 * `update()` discipline (plan §6) intact by construction.
 *
 * TODO(user-confirm): pending confirmation — SemVer 1.0.0 frozen contract,
 * ISC license. See UNIFIED-API-PLAN.md §7 and docs/adr/0001-*.md.
 */
export * from './types';
export * from './extensions';
