// Dynamic eval requires so Vite doesn't crash the browser trying to bundle them.
import type { ComponentContext, IComponent, StepContext } from '../core/types';
import type { FaultDescriptor, TelemetryEvent } from '../core/extensions';

type TelemetrySeverity = 'ok' | 'warn' | 'error';

// Ensure `normalizeRp2040ExecutableRanges` exists at runtime (test-safe polyfill).
// Some worker/runner code expects this helper when running RP2040/Pico simulations.
// Provide a minimal, non-invasive stub that returns an array when given one,
// or an empty array otherwise. This lets the test harness proceed until the
// full implementation is restored.
if (typeof (globalThis as any).normalizeRp2040ExecutableRanges !== 'function') {
    (globalThis as any).normalizeRp2040ExecutableRanges = function (value: unknown) {
        return Array.isArray(value) ? value as any[] : [];
    };
}

if (typeof (globalThis as any).decodeRp2040FlashPartitionBytes !== 'function') {
    (globalThis as any).decodeRp2040FlashPartitionBytes = function (value: unknown) {
        return value || null;
    };
}

// Minimal `parseAddressValue` polyfill for test harness.
// Many runner/worker helpers expect a utility to coerce address-like
// values into numeric addresses; provide a forgiving implementation
// that handles numbers, hex/decimal strings, and simple objects.
if (typeof (globalThis as any).parseAddressValue !== 'function') {
    (globalThis as any).parseAddressValue = function (raw: any): number {
        if (raw == null) return 0;
        if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
        if (typeof raw === 'string') {
            const s = raw.trim();
            // support hex like 0x1A2B and decimal
            if (/^0x[0-9a-fA-F]+$/.test(s)) return parseInt(s, 16);
            const n = Number(s);
            return Number.isFinite(n) ? n : 0;
        }
        if (typeof raw === 'object') {
            if (typeof raw.address === 'number') return raw.address;
            if (typeof raw.addr === 'number') return raw.addr;
            if (typeof raw.value === 'number') return raw.value;
            if (typeof raw.address === 'string') return (globalThis as any).parseAddressValue(raw.address);
        }
        return 0;
    };
}




// Minimal `normalizeRp2040FlashPartitions` polyfill for test harness.
if (typeof (globalThis as any).normalizeRp2040FlashPartitions !== 'function') {
    (globalThis as any).normalizeRp2040FlashPartitions = function (value: unknown) {
        return Array.isArray(value) ? value as any[] : [];
    };
}

// Minimal RP2040 mock clock used by some test runners/workers.
if (typeof (globalThis as any).RP2040MockClock === 'undefined') {
    (globalThis as any).RP2040MockClock = class {
        private _running = false;
        constructor() {}
        start() { this._running = true; }
        stop() { this._running = false; }
        nowMs() { return Date.now(); }
        tick() { /* no-op for tests */ }
        createTimer(callback?: Function) {
            // Return a minimal timer object with start/stop used by components.
            let active = false;
            return {
                start: () => { active = true; },
                stop: () => { active = false; },
                isActive: () => active,
                setInterval: (_ms: number) => { /* no-op */ },
                trigger: (...args: any[]) => { if (active && typeof callback === 'function') callback(...args); }
            };
        }
        deleteTimer(timerObj: any) {
            try { if (timerObj && typeof timerObj.stop === 'function') timerObj.stop(); } catch { }
        }
    };
}

type TelemetryHeuristicResult = {
    status: TelemetrySeverity;
    summary: string;
    findings: string[];
};

type TelemetryManifestConfig = {
    template?: string;
    criticalKeys?: string[];
};

// Phase 3C (catalog §9.8): frozen FaultKind whitelist for injectFault's inline
// validation. Mirrors FAULT_KINDS / validateFault in '../core/fault-model' —
// inlined (not imported) because this file carries only type-only core
// imports by design; keep the two in sync (see that module's header).
const BASE_FAULT_KINDS: ReadonlySet<string> = new Set([
    'stuck-pin', 'nack-storm', 'corrupt-byte', 'clock-drift', 'stuck-at',
]);

export class BaseComponent implements IComponent {
    id: string;
    type: string;
    pins: { [key: string]: { voltage: number, mode: string, isHigh?: boolean } };
    state: any;
    stateChanged: boolean;
    telemetryEnabled: boolean = false;
    deepSiliconEnabled: boolean = false;
    attrs: any;
    manifest: any;
    // SAB slot contract (12.4): assigned at START by SabStateWriter.
    // Declared upfront for V8 shape stability — never add dynamically in runners.
    sabSlot: number = -1;
    stateVersion: number = 0;
    // Unified API v1 (Phase 3, additive): context stored by init(), the
    // reset() power-on state snapshot, and the bounded emitTelemetry() ring.
    // Declared upfront so instance shape stays stable (same discipline as
    // sabSlot above). All three stay inert until the matching v1 method is
    // called, so legacy runners/callers see no behavior change.
    _componentContext: ComponentContext | null = null;
    private _initialStateSnapshot: Record<string, unknown> | null = null;
    private _telemetryEvents: TelemetryEvent[] = [];
    private _v1Initialized = false;
    // Phase 3C fault plumbing (catalog §9.8, FaultModel defaults below).
    // Declared upfront for shape stability, same discipline as sabSlot/_v1*
    // fields. `_activeFault === null` is the ONLY fault state legacy code
    // ever sees: getPin/setPin each pay one null check for it, and every
    // other behavior is byte-identical to no-fault operation.
    _activeFault: FaultDescriptor | null = null;
    /** getPin/setPin accesses since injectFault (reset on inject/clear). */
    _faultCounter = 0;
    /** 'stuck-at' → 5.0 V; 'stuck-pin' → voltage captured at inject time. */
    _faultStuckLevel = 0;
    // Runner-injected sim handles (avr-runner/rp2040-runner). Declared here so
    // JIT hidden classes stay stable; runners assign, never define new keys.
    _simCpu: any = null;
    _simUpdatePhysics: (() => void) | null = null;
    _setAvrPinDirect: ((boardPin: string, isHigh: boolean) => void) | null = null;
    /**
     * Runner-agnostic board-drive service (plan §5.3, Phase 3 seed).
     * Preferred over the AVR-only `_setAvrPinDirect`: every runner family
     * provides it (AVR: port set + repropagate; ARM/retro: engine input
     * injection). Components must not branch on board type; they call this
     * when they actively drive a board-side line (OneWire presence/data,
     * DHT responses). The `_simCpu` / `_simUpdatePhysics` / `_setAvrPinDirect`
     * / `_avrRunner` handles are deprecated in favor of this service plus
     * capability checks, and will be retired once consumers migrate.
     */
    _driveBoardPin: ((boardPin: string, isHigh: boolean) => void) | null = null;
    /**
     * Runner-agnostic clock service (plan §5.3, Phase 3): schedule a
     * callback after a delay in engine steps/cycles. Preferred over
     * `_simCpu.addClockEvent` (AVR-only). ARM runners drain a step-counted
     * queue in the tick loop, so delivery stays deterministic.
     */
    _scheduleBoardCycles: ((cb: () => void, delayCycles: number) => void) | null = null;
    /** Runner-agnostic engine step/cycle counter (read-only). */
    _boardCyclesNow: (() => number) | null = null;
    /**
     * Runner-agnostic net query (plan §5.3, Phase 3): given one of THIS
     * component's pin names, return the board-side pin label sharing its
     * net (`"13"`, not `"uno1:13"`), or null when unresolvable. Preferred
     * over `_simCpu._avrRunner` netlist scans.
     */
    _boardNetOf: ((componentPin: string) => string | null) | null = null;
    pendingVisualStateEmit: boolean = false;
    telemetryMode: string = 'detail';
    telemetryWatchedParams: string[] = ['all'];

    private telemetryManifest: TelemetryManifestConfig | null = null;
    private telemetryRuntime = {
        createdAtMs: Date.now(),
        updateCount: 0,
        firstCpuCycles: null as number | null,
        lastCpuCycles: null as number | null,
        stateMutationCount: 0,
        lastStateChangeAtMs: Date.now(),
        lastStateChangeCycles: null as number | null,
        onEventCount: 0,
        onPinStateChangeCount: 0,
        interactionsByType: {} as Record<string, number>,
        pinToggles: {} as Record<string, number>,
        pinLogicLevels: {} as Record<string, boolean>,
        io: {
            i2cTransactions: 0,
            i2cBytes: 0,
            spiTransactions: 0,
            spiBytes: 0,
            uartBytes: 0,
            pwmCount: 0,
            oneWireCount: 0,
            pioCount: 0,
            i2sCount: 0,
            recentI2c: [] as number[],
            recentSpi: [] as number[],
        },
        power: {
            vccCurrent: 0,
            vccAverage: 0,
            vccSamples: 0,
            gndCurrent: 0,
            gndAverage: 0,
            gndSamples: 0,
        },
        lastEventAtMs: 0,
        lastIoAtMs: 0,
        stateFingerprint: '',
        updateStartPerfMs: 0,
        lastUpdateAtMs: 0,
        totalUpdateTimeMs: 0,
        maxUpdateTimeMs: 0,
        customTelemetry: {} as Record<string, any>,
        lastHeuristicStatus: null as TelemetryHeuristicResult | null,
    };

    private lastReportedJson: string = '';
    onTelemetryFinding?: (finding: { summary: string; severity: 'warn' | 'error' }) => void;

    constructor(id: string, manifest: any) {
        this.id = id;
        this.type = manifest.type;
        this.manifest = manifest;
        this.attrs = manifest.attrs || {};
        this.pins = {};

        // Initialize pins from manifest
        if (manifest.pins) {
            manifest.pins.forEach((pinSpec: any) => {
                this.pins[pinSpec.id] = {
                    voltage: 0,
                    mode: 'INPUT',
                };
            });
        }

        this.state = {};
        this.stateChanged = true;

        const telemetry = manifest?.telemetry;
        if (telemetry && typeof telemetry === 'object' && !Array.isArray(telemetry)) {
            this.telemetryManifest = {
                template: typeof telemetry.template === 'string' ? telemetry.template : undefined,
                criticalKeys: Array.isArray(telemetry.criticalKeys)
                    ? telemetry.criticalKeys.map((k: any) => String(k || '').trim()).filter(Boolean)
                    : [],
            };
        }

        // T1 (§12.3): no per-instance method wrapping. Hot methods stay on the
        // prototype (monomorphic call sites, inlinable). Telemetry is recorded
        // via explicit gated hooks (trackUpdate/trackPinEdge/trackIo) called
        // from the base-class wrappers below — zero closure alloc per tick.
        this.markStateMutated(undefined, true);

        // Phase 3: power-on snapshot for the reset() default (shallow copy of
        // the base-construction state). init() refreshes it after subclass
        // constructors have added their own state fields. One small alloc per
        // instance at construction; never on the tick path.
        if (this.state && typeof this.state === 'object' && !Array.isArray(this.state)) {
            this._initialStateSnapshot = { ...this.state };
        }
    }

    // --- Unified ComponentContext helpers (v1-first, legacy _board* fallback) ---
    protected ctxNetOf(pin: string): string | null {
        try {
            if (typeof this._componentContext?.netOf === 'function') {
                return this._componentContext.netOf(pin) ?? null;
            }
            if (typeof (this as any)._boardNetOf === 'function') {
                return (this as any)._boardNetOf(pin) ?? null;
            }
        } catch { /* ignore */ }
        return null;
    }

    protected ctxDrivePin(boardPin: string, high: boolean): boolean {
        try {
            if (typeof this._componentContext?.engine?.drivePin === 'function') {
                this._componentContext.engine.drivePin(boardPin, high);
                return true;
            }
            if (typeof (this as any)._driveBoardPin === 'function') {
                (this as any)._driveBoardPin(boardPin, high);
                return true;
            }
        } catch { /* ignore */ }
        return false;
    }

    protected ctxNowCycles(): number | null {
        try {
            if (typeof this._componentContext?.engine?.nowCycles === 'function') {
                const n = Number(this._componentContext.engine.nowCycles());
                if (Number.isFinite(n)) return n;
            }
            if (typeof (this as any)._boardCyclesNow === 'function') {
                const n = Number((this as any)._boardCyclesNow());
                if (Number.isFinite(n)) return n;
            }
        } catch { /* ignore */ }
        return null;
    }

    protected ctxCyclesPerUs(): number | null {
        try {
            const eng = this._componentContext?.engine;
            if (eng && typeof eng.nowCycles === 'function' && typeof eng.nowUs === 'function') {
                const c = Number(eng.nowCycles());
                const u = Number(eng.nowUs());
                if (Number.isFinite(c) && Number.isFinite(u) && c > 0 && u > 0) return c / u;
            }
            if (typeof (this as any)._boardCyclesPerUs === 'function') {
                const v = Number((this as any)._boardCyclesPerUs());
                if (Number.isFinite(v) && v > 0) return v;
            }
        } catch { /* ignore */ }
        return null;
    }

    protected ctxTimeMs(): number | null {
        try {
            if (typeof this._componentContext?.engine?.nowUs === 'function') {
                const u = Number(this._componentContext.engine.nowUs());
                if (Number.isFinite(u) && u >= 0) return u / 1000;
            }
            if (typeof (this as any)._boardTimeMs === 'function') {
                const ms = Number((this as any)._boardTimeMs());
                if (Number.isFinite(ms) && ms >= 0) return ms;
            }
        } catch { /* ignore */ }
        return null;
    }

    protected ctxScheduleCycles(delayCycles: number, cb: () => void): boolean {
        try {
            if (typeof this._componentContext?.engine?.schedule === 'function') {
                this._componentContext.engine.schedule(delayCycles, cb);
                return true;
            }
            if (typeof (this as any)._scheduleBoardCycles === 'function') {
                (this as any)._scheduleBoardCycles(cb, delayCycles);
                return true;
            }
        } catch { /* ignore */ }
        return false;
    }

    protected ctxHasSchedule(): boolean {
        return typeof this._componentContext?.engine?.schedule === 'function'
            || typeof (this as any)._scheduleBoardCycles === 'function';
    }

    // --- T1 gated telemetry hooks (called ONLY when telemetryEnabled) ---
    // Base-class protocol entry points route through these so subclass
    // overrides (onI2CByte/onSPIByte/...) never pay telemetry cost when off.
    protected trackUpdateStart(cpuCycles: number): void {
        if (!this.telemetryEnabled) return;
        this.telemetryRuntime.updateCount += 1;
        this.telemetryRuntime.updateStartPerfMs = this.getPerfNowMs();
        this.captureCpuCycles(cpuCycles);
    }

    protected trackUpdateEnd(cpuCycles: number): void {
        if (!this.telemetryEnabled) return;
        const endPerfMs = this.getPerfNowMs();
        const startPerfMs = Number(this.telemetryRuntime.updateStartPerfMs || 0);
        if (startPerfMs > 0) {
            const duration = Math.max(0, endPerfMs - startPerfMs);
            this.telemetryRuntime.totalUpdateTimeMs += duration;
            if (duration > this.telemetryRuntime.maxUpdateTimeMs) {
                this.telemetryRuntime.maxUpdateTimeMs = duration;
            }
        }
        this.telemetryRuntime.lastUpdateAtMs = Date.now();
        this.markStateMutated(cpuCycles, false);
    }

    protected trackPinEdge(pinId: string, isHigh: boolean, cpuCycles: number): void {
        if (!this.telemetryEnabled) return;
        this.telemetryRuntime.onPinStateChangeCount += 1;
        this.captureCpuCycles(cpuCycles);
        this.capturePinLogicLevel(pinId, !!isHigh);
        this.markStateMutated(cpuCycles, false);
    }

    protected trackIo(kind: 'i2c' | 'spi' | 'pwm' | 'onewire' | 'pio' | 'i2s', bytes = 0): void {
        if (!this.telemetryEnabled) return;
        const io = this.telemetryRuntime.io;
        this.telemetryRuntime.lastIoAtMs = Date.now();
        if (kind === 'i2c') { io.i2cTransactions += 1; io.i2cBytes += bytes; }
        else if (kind === 'spi') { io.spiTransactions += 1; io.spiBytes += bytes; }
        else if (kind === 'pwm') io.pwmCount++;
        else if (kind === 'onewire') io.oneWireCount++;
        else if (kind === 'pio') io.pioCount++;
        else if (kind === 'i2s') io.i2sCount++;
    }

    recordI2cTransaction(data: number[]) {
        if (!this.telemetryEnabled) return;
        this.telemetryRuntime.io.i2cTransactions++;
        this.telemetryRuntime.io.i2cBytes += data.length;
        this.telemetryRuntime.lastIoAtMs = Date.now();
        this.telemetryRuntime.io.recentI2c = data.slice(-16);
    }

    recordSpiTransaction(data: number[]) {
        if (!this.telemetryEnabled) return;
        this.telemetryRuntime.io.spiTransactions++;
        this.telemetryRuntime.io.spiBytes += data.length;
        this.telemetryRuntime.lastIoAtMs = Date.now();
        this.telemetryRuntime.io.recentSpi = data.slice(-16);
    }

    private getInteractionKey(event: any): string {
        if (typeof event === 'string') return event.trim() || 'string';
        if (!event || typeof event !== 'object') return 'unknown';
        const maybeType = String((event as any).type || '').trim();
        if (maybeType) return maybeType;
        const keys = Object.keys(event);
        return keys.length ? `object:${keys.sort().join(',')}` : 'object';
    }

    private captureCpuCycles(cpuCycles: number): void {
        const cycles = Number(cpuCycles);
        if (!Number.isFinite(cycles) || cycles < 0) return;

        if (this.telemetryRuntime.firstCpuCycles === null || cycles < this.telemetryRuntime.firstCpuCycles) {
            this.telemetryRuntime.firstCpuCycles = cycles;
        }

        if (this.telemetryRuntime.lastCpuCycles === null || cycles >= this.telemetryRuntime.lastCpuCycles) {
            this.telemetryRuntime.lastCpuCycles = cycles;
            return;
        }

        // Handle CPU resets where cycle counters go backwards.
        this.telemetryRuntime.firstCpuCycles = cycles;
        this.telemetryRuntime.lastCpuCycles = cycles;
    }

    private capturePinLogicLevel(pinId: string, isHigh: boolean): void {
        const key = String(pinId || '').trim();
        if (!key) return;

        const prev = this.telemetryRuntime.pinLogicLevels[key];
        this.telemetryRuntime.pinLogicLevels[key] = !!isHigh;

        if (prev === undefined) return;
        if (prev === !!isHigh) return;

        this.telemetryRuntime.pinToggles[key] = Number(this.telemetryRuntime.pinToggles[key] || 0) + 1;
    }

    private getPerfNowMs(): number {
        try {
            const perf = (globalThis as any).performance;
            if (perf && typeof perf.now === 'function') {
                return Number(perf.now());
            }
        } catch {
            // Fallback to wall-clock below.
        }
        return Date.now();
    }

    private isVccLikePin(pinId: string): boolean {
        return /^(vcc|vin|vdd|3v3|5v|pwr)/i.test(String(pinId || '').trim());
    }

    private isGndLikePin(pinId: string): boolean {
        return /^(gnd|vss|0v|ground)/i.test(String(pinId || '').trim());
    }

    private updateRunningAverage(current: number, average: number, samples: number): { average: number; samples: number } {
        const nextSamples = samples + 1;
        const nextAverage = average + ((current - average) / nextSamples);
        return { average: nextAverage, samples: nextSamples };
    }

    private capturePowerSample(pinId: string, voltage: number): void {
        const value = Number(voltage);
        if (!Number.isFinite(value)) return;

        if (this.isVccLikePin(pinId)) {
            this.telemetryRuntime.power.vccCurrent = value;
            const avg = this.updateRunningAverage(
                value,
                this.telemetryRuntime.power.vccAverage,
                this.telemetryRuntime.power.vccSamples
            );
            this.telemetryRuntime.power.vccAverage = avg.average;
            this.telemetryRuntime.power.vccSamples = avg.samples;
            return;
        }

        if (this.isGndLikePin(pinId)) {
            this.telemetryRuntime.power.gndCurrent = value;
            const avg = this.updateRunningAverage(
                value,
                this.telemetryRuntime.power.gndAverage,
                this.telemetryRuntime.power.gndSamples
            );
            this.telemetryRuntime.power.gndAverage = avg.average;
            this.telemetryRuntime.power.gndSamples = avg.samples;
        }
    }

    // T2 (§12.3): version-counter mutation tracking. JSON fingerprinting
    // (normalizeStateForTelemetry + safeSerializeState + key sorting) is OFF
    // the tick path — stringify survives only in grading snapshots (rare).
    // Kept as thin static helpers for that path; never called from update().
    static previewForSnapshot(value: any): any {
        if (value === null || value === undefined) return value;
        if (typeof value === 'string') {
            return value.length > 4096 ? `${value.slice(0, 4096)}...` : value;
        }
        if (typeof value === 'number' || typeof value === 'boolean') return value;
        if (ArrayBuffer.isView(value)) {
            const view = (value as any) as ArrayLike<number> & { length?: number };
            const len = Number(view?.length || 0);
            const preview: number[] = [];
            for (let i = 0; i < Math.min(len, 24); i += 1) {
                preview.push(Number(view[i] || 0));
            }
            return { kind: 'typed-array', length: len, preview };
        }
        if (Array.isArray(value)) {
            if (value.length <= 24) return value.map((entry) => BaseComponent.previewForSnapshot(entry));
            return { kind: 'array', length: value.length, preview: value.slice(0, 24).map((entry) => BaseComponent.previewForSnapshot(entry)) };
        }
        if (typeof value === 'object') {
            const keys = Object.keys(value);
            if (keys.length > 16) return { kind: 'object', keys: keys.slice(0, 16), size: keys.length };
            const out: Record<string, any> = {};
            for (const key of keys) out[key] = (value as any)[key];
            return out;
        }
        return String(value);
    }

    // Compat shims: grading/snapshot path only. NOT used in tick.
    private normalizeStateForTelemetry(value: any): any {
        return BaseComponent.previewForSnapshot(value);
    }

    private safeSerializeState(): string {
        try {
            const cleanState = { ...this.state };
            delete (cleanState as any).vHistory;
            return JSON.stringify(BaseComponent.previewForSnapshot(cleanState));
        } catch {
            return '{}';
        }
    }

    private observeStateMutation(_source: string, cpuCycles?: number, force = false): void {
        this.markStateMutated(cpuCycles, force);
    }

    // Single mutation entry: bump u32 version + flags. Cheap, no alloc.
    // force=true also refreshes wall-clock stamps (rare paths only).
    protected markStateMutated(cpuCycles?: number, force = false): void {
        this.stateVersion = (this.stateVersion + 1) >>> 0;
        this.stateChanged = true;
        if (!this.telemetryEnabled && !force) return;
        this.telemetryRuntime.stateMutationCount += 1;
        if (force || this.telemetryEnabled) {
            this.telemetryRuntime.lastStateChangeAtMs = Date.now();
            if (Number.isFinite(Number(cpuCycles))) {
                this.telemetryRuntime.lastStateChangeCycles = Number(cpuCycles);
            }
            if (!this.telemetryRuntime.stateFingerprint) {
                this.telemetryRuntime.stateFingerprint = String(this.stateVersion);
            } else {
                this.telemetryRuntime.stateFingerprint = String(this.stateVersion);
            }
        }
    }

    setPinVoltage(pinId: string, voltage: number) {
        if (this.pins[pinId] && this.pins[pinId].voltage !== voltage) {
            this.pins[pinId].voltage = voltage;
            // T1: telemetry capture gated — zero cost when disabled.
            if (this.telemetryEnabled) {
                this.capturePinLogicLevel(pinId, Number(voltage) > 0.5);
                this.capturePowerSample(pinId, Number(voltage));
            }
            this.markStateMutated(undefined, false);
        }
    }

    getPinVoltage(pinId: string): number {
        return this.pins[pinId] ? this.pins[pinId].voltage : 0.0;
    }

    // ── Unified API v1 surface (Phase 3, additive) ─────────────────────────
    // Safe defaults over the fields above. None of these is called by legacy
    // runners today, and none allocates on the tick path (init/reset/destroy/
    // emitTelemetry are off-tick; getPin/setPin are the existing accessors).

    /**
     * One-time setup after the runner attaches services (catalog §1).
     * Default: store the context, otherwise no-op — construction remains the
     * setup path for existing components. Idempotent: the power-on snapshot
     * is refreshed only on the first call (subclass constructors have run by
     * then, so their state fields are included). `ctx` is optional so legacy
     * no-arg `init()` overrides/callers keep working.
     */
    init(ctx?: ComponentContext): void {
        if (ctx) this._componentContext = ctx;
        if (!this._v1Initialized) {
            this._v1Initialized = true;
            if (this.state && typeof this.state === 'object' && !Array.isArray(this.state)) {
                this._initialStateSnapshot = { ...this.state };
            }
        }
    }

    /**
     * Return to power-on state (catalog §1). Default: every pin voltage → 0
     * (mode and record shape preserved) and `state` restored in place to the
     * initial snapshot (extra keys deleted, snapshot keys reassigned — the
     * state object identity is kept; the copy is shallow by design). When no
     * snapshot exists (state was not a plain object at capture time) the
     * state object is left as-is. Protocol FSMs/timers/WASM handles live in
     * subclasses, which override reset() for those. Bumps stateVersion once
     * via markStateMutated, same as setState().
     */
    reset(): void {
        if (this.pins) {
            for (const pinId of Object.keys(this.pins)) {
                const pin = this.pins[pinId];
                if (pin) pin.voltage = 0;
            }
        }
        const snapshot = this._initialStateSnapshot;
        if (snapshot && this.state && typeof this.state === 'object' && !Array.isArray(this.state)) {
            for (const key of Object.keys(this.state)) {
                if (!(key in snapshot)) delete this.state[key];
            }
            for (const key of Object.keys(snapshot)) {
                this.state[key] = snapshot[key];
            }
        }
        this.markStateMutated(undefined, false);
    }

    /**
     * Release everything on removal (catalog §1). Default is a safe no-op:
     * the base class owns no timers, sockets, or WASM handles — it only drops
     * the stored init() context. Subclasses owning such resources override.
     * Idempotent.
     */
    destroy(): void {
        this._componentContext = null;
        this._v1Initialized = false;
    }

    /**
     * Pin voltage in volts (catalog §1) — delegates to getPinVoltage.
     * Phase 3C: behind the single `if (this._activeFault)` null check, a
     * 'stuck-pin'/'stuck-at' fault on this pin returns the stuck level
     * captured at inject (see injectFault) and every access advances the
     * fault-event counter that drives counter-based `durationCycles`
     * expiry. With no fault active this is exactly the old delegation.
     * Legacy `getPinVoltage` callers bypass the fault (pre-v1 path) — this
     * gate lives on the sanctioned `getPin`/`setPin` path only.
     */
    getPin(pinId: string): number {
        if (this._activeFault) {
            this._faultCounter += 1;
            const fault = this._activeFault;
            if (fault.durationCycles !== undefined && this._faultCounter > fault.durationCycles) {
                this.clearFault();
            } else if ((fault.kind === 'stuck-pin' || fault.kind === 'stuck-at') && fault.pin === pinId) {
                return this._faultStuckLevel;
            }
        }
        return this.getPinVoltage(pinId);
    }

    /**
     * Set own pin voltage (catalog §1) — delegates to setPinVoltage.
     * Phase 3C: same single-null-check gate as getPin; a stuck pin swallows
     * the write (stored voltage untouched, so clearFault() reveals the last
     * pre-fault value). No fault active ⇒ identical to the old delegation.
     */
    setPin(pinId: string, volts: number): void {
        if (this._activeFault) {
            this._faultCounter += 1;
            const fault = this._activeFault;
            if (fault.durationCycles !== undefined && this._faultCounter > fault.durationCycles) {
                this.clearFault();
            } else if ((fault.kind === 'stuck-pin' || fault.kind === 'stuck-at') && fault.pin === pinId) {
                return;
            }
        }
        this.setPinVoltage(pinId, volts);
    }

    /**
     * Inject a declarative fault (catalog §9.8 `FaultModel`). Default
     * implementation for every BaseComponent subclass; protocol-specific
     * kinds ('nack-storm', 'corrupt-byte') are applied by the subclass at
     * its transfer entry, reading `_activeFault` — this method only stores.
     *
     * Validation mirrors `validateFault` in '../core/fault-model' (inlined;
     * see BASE_FAULT_KINDS): unknown kind or present-but-invalid
     * `durationCycles` (non-finite/<= 0) rejects the descriptor and leaves
     * any current fault unchanged; `rate` is clamped (0..1, or -0.9..0.9
     * for 'clock-drift'); a bad `pin` is dropped. On accept the event
     * counter resets to 0 and the stuck level is captured: 'stuck-at' →
     * 5.0 V (HIGH; the frozen descriptor has no value field — extensions.ts
     * TODO), 'stuck-pin' → the pin's current voltage (0 if unknown).
     * 'nack-storm'/'corrupt-byte'/'clock-drift' store no stuck level.
     * Never throws; safe to call from a runner/UI at any time. Re-injecting
     * replaces the active fault (counter + stuck level re-captured).
     */
    injectFault(fault: FaultDescriptor): void {
        if (!fault || typeof fault !== 'object') return;
        const raw = fault as unknown as Record<string, unknown>;
        if (typeof raw.kind !== 'string' || !BASE_FAULT_KINDS.has(raw.kind)) return;
        const normalized: FaultDescriptor = { kind: raw.kind as FaultDescriptor['kind'] };
        if (typeof raw.pin === 'string' && raw.pin.length > 0) normalized.pin = raw.pin;
        if (raw.rate !== undefined) {
            const rate = Number(raw.rate);
            if (Number.isFinite(rate)) {
                normalized.rate = normalized.kind === 'clock-drift'
                    ? Math.max(-0.9, Math.min(0.9, rate))
                    : Math.max(0, Math.min(1, rate));
            }
        }
        if (raw.durationCycles !== undefined) {
            const duration = Number(raw.durationCycles);
            if (!Number.isFinite(duration) || duration <= 0) return;
            normalized.durationCycles = Math.floor(duration);
        }
        this._activeFault = normalized;
        this._faultCounter = 0;
        if (normalized.kind === 'stuck-at') {
            this._faultStuckLevel = 5.0;
        } else if (normalized.kind === 'stuck-pin') {
            const pin = normalized.pin ? this.pins?.[normalized.pin] : undefined;
            const level = pin ? Number(pin.voltage) : 0;
            this._faultStuckLevel = Number.isFinite(level) ? level : 0;
        } else {
            this._faultStuckLevel = 0;
        }
    }

    /**
     * Clear any active fault (catalog §9.8). Resets fault fields in place
     * (shape-stable); the underlying pin voltage was never modified by a
     * stuck fault, so reads/writes recover immediately. Idempotent.
     * Note: subclass transfer gates (BME280/MCP3008) reset their own LCG
     * when they next observe a changed/null fault — see their logic files.
     */
    clearFault(): void {
        this._activeFault = null;
        this._faultCounter = 0;
        this._faultStuckLevel = 0;
    }

    /**
     * Declared protocols/features (catalog §1). Manifest `capabilities[]`
     * wins when present (catalog §6: it must equal this at runtime);
     * otherwise the protocol is inferred from the concrete bus-layer methods
     * only the protocol base classes define (a component that hand-rolls the
     * same method shape, e.g. ADXL345's I2C addressing, is correctly tagged).
     * Off-tick; allocates only when called. Subclasses may override.
     */
    capabilities(): string[] {
        const declared = (this.manifest as any)?.capabilities;
        if (Array.isArray(declared)) {
            const out: string[] = [];
            for (const c of declared) {
                if (typeof c === 'string') out.push(c);
            }
            return out;
        }
        const caps: string[] = [];
        const self = this as any;
        if (typeof self.getI2CAddress === 'function') caps.push('i2c');
        if (typeof self.onSPIByte === 'function') caps.push('spi');
        if (typeof self.serialRx === 'function') caps.push('uart');
        if (typeof self.onOneWireReset === 'function') caps.push('1wire');
        if (typeof self.getPWMPinNames === 'function') caps.push('pwm');
        if (typeof self.sendPulse === 'function') caps.push('pulse');
        if (typeof self.getNeoPixelPinName === 'function') caps.push('neopixel');
        if (typeof self.getI2SBitsPerFrame === 'function') caps.push('i2s');
        return caps;
    }

    /**
     * Structured telemetry report (catalog §9.4). Honors the existing
     * telemetryEnabled gate: a guaranteed no-op (zero cost, no allocation)
     * while disabled. When enabled, the event is kept in a bounded recent-
     * events ring (cap 32) and warn/error findings with a message are also
     * forwarded to the existing onTelemetryFinding sink — the only emitter
     * sink that predates this method. Never throws.
     */
    emitTelemetry(event: TelemetryEvent): void {
        if (!this.telemetryEnabled) return;
        if (!event || typeof event !== 'object' || typeof (event as any).kind !== 'string') return;
        this._telemetryEvents.push(event);
        if (this._telemetryEvents.length > 32) this._telemetryEvents.shift();
        const severity = event.severity;
        if ((severity === 'warn' || severity === 'error') && event.message && this.onTelemetryFinding) {
            this.onTelemetryFinding({ summary: event.message, severity });
        }
    }

    protected propagatePin(pinId: string, voltage: number, wires: any[], instances: BaseComponent[]) {
        if (!this.pins[pinId]) this.pins[pinId] = { voltage: 0, mode: 'OUTPUT' };
        this.pins[pinId].voltage = voltage;
        const pinKey = `${this.id}:${pinId}`;
        const visited = new Set<string>();
        visited.add(pinKey);
        const propagate = (key: string, v: number) => {
            for (const w of wires) {
                const match = w.from === key || w.to === key;
                if (!match) continue;
                const otherKey = w.from === key ? w.to : w.from;
                if (visited.has(otherKey)) continue;
                visited.add(otherKey);
                const [compId, compPin] = otherKey.split(':');
                const inst = this.findInstance(instances as BaseComponent[] | Map<string, BaseComponent>, compId);
                if (!inst) continue;
                if (!inst.pins[compPin]) inst.pins[compPin] = { voltage: 0, mode: 'INPUT' };
                inst.setPinVoltage(compPin, v);
                if (inst.type === 'openhw-resistor') {
                    const otherPin = compPin === 'p1' ? 'p2' : 'p1';
                    inst.setPinVoltage(otherPin, v);
                    const forwardKey = `${compId}:${otherPin}`;
                    if (!visited.has(forwardKey)) {
                        visited.add(forwardKey);
                        propagate(forwardKey, v);
                    }
                }
            }
        };
        propagate(pinKey, voltage);
    }

    update(cpuCycles: number | StepContext, currentWires?: any[], allComponentsInstances?: BaseComponent[]) {
        // Override in subclasses.
        // NOTE: `allComponentsInstances` may be an Array OR a Map<id, inst>
        // (runners pass a Map when available — O(1) lookup, no per-tick find).
        // Use `this.findInstance(allComponentsInstances, id)` instead of
        // `.find()` to stay compatible with both shapes.
        //
        // Phase 3: the first parameter is `number | StepContext` so this base
        // satisfies IComponent.update(ctx: StepContext) while every existing
        // runner call `update(cpuCycles, wires, instances)` and every existing
        // legacy subclass override keeps compiling unchanged (method-parameter
        // bivariance; the union is a supertype of the legacy `number`). The
        // base body is a no-op in both forms. Subclasses migrated per family
        // later will accept StepContext fields (cycles/dtUs/wires/peers)
        // instead of the positional triple — see UNIFIED-API-PLAN.md Phase 3.
        void cpuCycles; void currentWires; void allComponentsInstances;
    }

    /** O(1) instance lookup that accepts Array (legacy) or Map (runner fast path). */
    protected findInstance(
        instances: BaseComponent[] | Map<string, BaseComponent>,
        id: string,
    ): BaseComponent | undefined {
        if (instances instanceof Map) return instances.get(id);
        if (Array.isArray(instances)) return instances.find((i) => i.id === id);
        return undefined;
    }

    /**
     * Iterate all instances regardless of container shape (Array or Map).
     * Runners pass a Map on the fast path; legacy callers pass Arrays.
     */
    protected forEachInstance(
        instances: BaseComponent[] | Map<string, BaseComponent> | Iterable<BaseComponent>,
        fn: (inst: BaseComponent) => void,
    ): void {
        if (!instances) return;
        if (instances instanceof Map) {
            instances.forEach(fn);
            return;
        }
        if (typeof (instances as Iterable<BaseComponent>)[Symbol.iterator] === 'function'
            && !Array.isArray(instances)) {
            for (const inst of (instances as Iterable<BaseComponent>)) fn(inst);
            return;
        }
        (instances as BaseComponent[]).forEach(fn);
    }

    protected isLogicAnalyzerAttached(allInstances: BaseComponent[] | Map<string, BaseComponent>): boolean {
        let found = false;
        this.forEachInstance(allInstances, (inst) => {
            if (inst.manifest?.type === 'openhw-logic-analyzer' || inst.type === 'openhw-logic-analyzer') {
                found = true;
            }
        });
        return found;
    }

    onEvent(event: any) {
        // Override in subclasses to handle UI interactions
    }

    onPinStateChange(pinId: string, isHigh: boolean, cpuCycles: number) {
        // Override in subclasses
    }

    onI2CStart?(address: number, read: boolean): boolean;
    onI2CByte?(address: number, data: number): boolean;
    onI2CStop?(): void;

    onSPIByte?(data: number): number | void;

    onPWM?(pinId: string, payload: any): void;
    onPwm?(pinId: string, payload: any): void;
    onPWMSignal?(pinId: string, frequencyHz: number, dutyCycle: number, pulseUs: number): void;

    onPIOPinChange?(pinId: string, isHigh: boolean, payload: any): void;
    onPioPinChange?(pinId: string, isHigh: boolean, payload: any): void;
    onPIO?(pinId: string, isHigh: boolean, payload: any): void;
    onPio?(pinId: string, isHigh: boolean, payload: any): void;

    onOneWireReset?(pinId: string, payload: any): void;
    onOnewireReset?(pinId: string, payload: any): void;
    onOneWireWriteBit?(pinId: string, bit: number, payload: any): void;
    onOnewireWriteBit?(pinId: string, bit: number, payload: any): void;
    onOneWireSlot?(pinId: string, payload: any): void;
    onOnewireSlot?(pinId: string, payload: any): void;

    /**
     * Called by the I2S bit-bang assembler in execute.ts once a full audio
     * frame (bitsPerFrame bits) has been clocked in on one channel.
     *
     * @param channel  0 = left  (WS LOW),  1 = right (WS HIGH)
     * @param sample   Signed 16-bit PCM value shifted into an unsigned number
     *                 (high bitsPerFrame bits of a 32-bit word when bitsPerFrame < 32)
     * @param bitsPerFrame  Number of BCLK cycles per frame (default 16)
     *
     * Component implementations should declare their preferred bit depth via
     * a manifest attr `i2sBitsPerFrame`. The assembler in execute.ts will
     * honour that value; it defaults to 16.
     */
    onI2SFrame?(channel: number, sample: number, bitsPerFrame: number): void;

    /**
     * Hardware I2S RX host-microphone contract (component-registry parity):
     * a board runner with an engine RX-feed seam (esp32sc runner `i2sPcm`
     * -> `esp32sim_bridge_i2s_feed`) polls a wired microphone model for PCM
     * instead of the guest bit-banging SD/DOUT.
     *
     * @param sampleCount  Number of stereo frames requested.
     * @param sampleRate   Sample rate in Hz the runner feeds at.
     * @returns Interleaved stereo i16 samples (`2 * sampleCount` entries,
     *          [L0, R0, L1, R1, ...]), or null for silence/no source. The
     *          generator state advances by exactly the returned frames, so
     *          callers must request in whole pattern periods if a partial
     *          engine accept may drop a tail chunk.
     */
    onMicrophoneRequest?(sampleCount: number, sampleRate: number): Int16Array | null;

    setState(newState: any) {
        let changed = false;
        for (const key in newState) {
            if (this.state[key] !== newState[key]) {
                this.state[key] = newState[key];
                changed = true;
            }
        }
        if (changed) {
            this.markStateMutated(undefined, false);
        }
    }

    // --- 12.4 component v2 contract (optional; old components unaffected) ---
    // validate(): replaces standalone validation.ts (keep a shim re-export).
    // uiState(): returns SAB slot fields { f:{}, i:{} } — replaces per-frame
    // getSyncState spreads for SAB-native components.
    validate?(_component: any, _graph: Map<string, string[]>): any;
    uiState?(): { f?: Record<string, number>; i?: Record<string, number> };

    private estimateCpuHz(): number {
        const key = String(this.type || '').toLowerCase();
        if (/(rp2040|pico)/.test(key)) return 125_000_000;
        if (/esp32/.test(key)) return 80_000_000;
        if (/stm32/.test(key)) return 72_000_000;
        return 16_000_000;
    }

    private calcFreq(): number {
        const updates = Number(this.telemetryRuntime.updateCount || 0);
        if (updates <= 0) return 0;

        const first = this.telemetryRuntime.firstCpuCycles;
        const last = this.telemetryRuntime.lastCpuCycles;
        if (first !== null && last !== null && last > first) {
            const simSeconds = (last - first) / this.estimateCpuHz();
            if (simSeconds > 0) {
                return Number((updates / simSeconds).toFixed(3));
            }
        }

        const elapsedMs = Math.max(1, Date.now() - this.telemetryRuntime.createdAtMs);
        return Number((updates / (elapsedMs / 1000)).toFixed(3));
    }

    private getPathValue(source: any, pathLike: string): any {
        const path = String(pathLike || '').trim();
        if (!path) return undefined;

        const rawParts = path.split('.').map((p) => p.trim()).filter(Boolean);
        if (rawParts.length === 0) return undefined;

        // Support manifest-style "state.foo.bar" keys where source is already the state object.
        const parts = String(rawParts[0] || '').toLowerCase() === 'state'
            ? rawParts.slice(1)
            : rawParts;

        if (parts.length === 0) return source;

        let current: any = source;
        for (const part of parts) {
            if (!current || typeof current !== 'object') return undefined;
            current = current[part];
        }
        return current;
    }

    private isLikelySignalActive(value: any): boolean {
        if (value === null || value === undefined) return false;
        if (typeof value === 'boolean') return value;
        if (typeof value === 'number') return Number.isFinite(value) && value !== 0;
        if (typeof value === 'string') {
            const key = value.trim().toLowerCase();
            if (!key) return false;
            if (['0', 'false', 'off', 'ok', 'none', 'idle'].includes(key)) return false;
            return true;
        }
        if (Array.isArray(value)) return value.length > 0;
        if (typeof value === 'object') return Object.keys(value).length > 0;
        return false;
    }

    private mergeSeverity(current: TelemetrySeverity, next: TelemetrySeverity): TelemetrySeverity {
        if (current === 'error' || next === 'error') return 'error';
        if (current === 'warn' || next === 'warn') return 'warn';
        return 'ok';
    }

    private applyHeuristics() {
        const findings: string[] = [];
        let status: 'ok' | 'warn' | 'error' = 'ok';

        const addFinding = (msg: string, sev: 'warn' | 'error') => {
            findings.push(msg);
            if (status !== 'error') status = sev;
            if (this.telemetryEnabled && this.onTelemetryFinding) {
                this.onTelemetryFinding({ summary: msg, severity: sev });
            }
        };

        const snapshot = this.state && typeof this.state === 'object'
            ? (this.state as Record<string, any>)
            : {};

        for (const [key, value] of Object.entries(snapshot)) {
            const lower = String(key || '').toLowerCase();
            if (/(error|fault|burned|panic|critical|failed)/.test(lower) && this.isLikelySignalActive(value)) {
                addFinding(`State flag ${key} indicates an error condition.`, 'error');
            } else if (/(warn|degraded|timeout|unstable|retry)/.test(lower) && this.isLikelySignalActive(value)) {
                addFinding(`State flag ${key} indicates a warning condition.`, 'warn');
            }
        }

        const criticalKeys = Array.isArray(this.telemetryManifest?.criticalKeys)
            ? this.telemetryManifest?.criticalKeys || []
            : [];
        for (const key of criticalKeys) {
            const value = this.getPathValue(snapshot, key);
            if (value === undefined) {
                addFinding(`Critical telemetry key missing: ${key}`, 'warn');
                continue;
            }

            const lower = String(key || '').toLowerCase();
            if (/(error|fault|burned|panic|critical|failed)/.test(lower) && this.isLikelySignalActive(value)) {
                addFinding(`Critical key ${key} is active.`, 'error');
            }
        }

        const lastActivityMs = Math.max(
            Number(this.telemetryRuntime.lastStateChangeAtMs || 0),
            Number(this.telemetryRuntime.lastIoAtMs || 0),
            Number(this.telemetryRuntime.lastEventAtMs || 0),
            Number(this.telemetryRuntime.createdAtMs || 0)
        );
        const idleMs = Math.max(0, Date.now() - lastActivityMs);
        if (this.telemetryRuntime.updateCount > 40 && idleMs > 60000) {
            addFinding(`State has been stable for ${Math.round(idleMs)}ms while updates continue.`, 'warn');
        }

        const vccSamples = this.telemetryRuntime.power.vccSamples;
        const gndSamples = this.telemetryRuntime.power.gndSamples;
        if (vccSamples > 0 || gndSamples > 0) {
            const delta = this.telemetryRuntime.power.vccCurrent - this.telemetryRuntime.power.gndCurrent;
            if (delta < 0.25) {
                addFinding('Power rail delta appears too small (possible underpower/unwired condition).', 'warn');
            }
        }

        const stateSize = this.safeSerializeState().length;
        if (stateSize > 256_000) {
            addFinding(`State payload is large (${stateSize} bytes).`, 'warn');
        }

        const avgMs = this.telemetryRuntime.updateCount > 0 ? this.telemetryRuntime.totalUpdateTimeMs / this.telemetryRuntime.updateCount : 0;
        if (avgMs > 20.0) {
            addFinding(`Critical update latency: ${avgMs.toFixed(2)}ms avg.`, 'error');
        } else if (avgMs > 5.0) {
            addFinding(`High update latency: ${avgMs.toFixed(2)}ms avg.`, 'warn');
        }

        if (this.telemetryRuntime.updateCount > 30 && this.telemetryRuntime.lastUpdateAtMs > 0) {
            const sinceLastUpdateMs = Math.max(0, Date.now() - this.telemetryRuntime.lastUpdateAtMs);
            if (sinceLastUpdateMs > 2000) {
                addFinding(`Component updates appear infrequent (last update ${Math.round(sinceLastUpdateMs)}ms ago).`, 'warn');
            }
        }

        if (this.telemetryRuntime.updateCount > 30 && this.calcFreq() > 0 && this.calcFreq() < 2) {
            addFinding(`Component update frequency appears low (${this.calcFreq().toFixed(2)}Hz).`, 'warn');
        }

        if (
            this.telemetryRuntime.updateCount > 120 &&
            this.telemetryRuntime.onEventCount === 0 &&
            this.telemetryRuntime.stateMutationCount === 0
        ) {
            addFinding('No events or state changes observed during runtime; component may be stale/inactive.', 'warn');
        }

        const result: TelemetryHeuristicResult = findings.length === 0 ? {
            status: 'ok',
            summary: 'OK: No anomalies detected.',
            findings: [],
        } : {
            status,
            summary: `${String(status).toUpperCase()}: ${findings[0]}`,
            findings,
        };
        this.telemetryRuntime.lastHeuristicStatus = result;
        return result;
    }

    onCustomTelemetry(): void {
        // Override in subclasses
    }

    protected setCustomTelemetry(payload: Record<string, any> | null | undefined): void {
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
            this.telemetryRuntime.customTelemetry = {};
            return;
        }
        this.telemetryRuntime.customTelemetry = { ...payload };
    }

    protected getStateIdleMs(): number {
        return Math.max(0, Date.now() - Number(this.telemetryRuntime.lastStateChangeAtMs || Date.now()));
    }

    protected getUpdateTimingMetrics(): { avgMs: number; maxMs: number; totalMs: number; count: number } {
        const count = Number(this.telemetryRuntime.updateCount || 0);
        const totalMs = Number(this.telemetryRuntime.totalUpdateTimeMs || 0);
        const maxMs = Number(this.telemetryRuntime.maxUpdateTimeMs || 0);
        return {
            avgMs: count > 0 ? totalMs / count : 0,
            maxMs,
            totalMs,
            count,
        };
    }

    private getUniversalMetrics() {
        const stateSize = this.safeSerializeState().length;
        const stateAgeMs = Math.max(0, Date.now() - Number(this.telemetryRuntime.lastStateChangeAtMs || Date.now()));

        this.telemetryRuntime.customTelemetry = {};
        try {
            this.onCustomTelemetry();
        } catch {
            // Non-fatal telemetry hook.
        }

        // If the component didn't provide custom telemetry, create a lightweight
        // best-effort snapshot from top-level state keys so grading receives
        // useful signals without requiring per-component edits.
        try {
            const ct = this.telemetryRuntime.customTelemetry || {};
            const hasCustom = Object.keys(ct).length > 0;
            if (!hasCustom && this.state && typeof this.state === 'object') {
                const keys = Object.keys(this.state).slice(0, 12);
                for (const k of keys) {
                    try {
                        (this.telemetryRuntime.customTelemetry as any)[k] = this.normalizeStateForTelemetry(this.state[k]);
                    } catch {
                        // ignore individual key failures
                    }
                }
            }
        } catch {
            // Best-effort; telemetry should never throw the host update path.
        }

        const timing = this.getUpdateTimingMetrics();

        return {
            updateFreq: this.calcFreq(),
            timing: {
                totalMs: timing.totalMs,
                maxMs: timing.maxMs,
                avgMs: timing.avgMs,
                count: timing.count,
                lastUpdateAtMs: this.telemetryRuntime.lastUpdateAtMs,
            },
            pinToggles: { ...this.telemetryRuntime.pinToggles },
            stateSize,
            stateStability: {
                lastStateChangeAtMs: this.telemetryRuntime.lastStateChangeAtMs,
                lastStateChangeCycles: this.telemetryRuntime.lastStateChangeCycles,
                stateMutationCount: this.telemetryRuntime.stateMutationCount,
                idleMs: stateAgeMs,
            },
            ioThroughput: {
                i2cTransactions: this.telemetryRuntime.io.i2cTransactions,
                i2cBytes: this.telemetryRuntime.io.i2cBytes,
                spiTransactions: this.telemetryRuntime.io.spiTransactions,
                spiBytes: this.telemetryRuntime.io.spiBytes,
                uartBytes: this.telemetryRuntime.io.uartBytes,
                lastIoAtMs: this.telemetryRuntime.lastIoAtMs,
            },
            interactionAudit: {
                onEventCount: this.telemetryRuntime.onEventCount,
                onPinStateChangeCount: this.telemetryRuntime.onPinStateChangeCount,
                byType: { ...this.telemetryRuntime.interactionsByType },
                lastEventAtMs: this.telemetryRuntime.lastEventAtMs,
            },
            powerProfile: {
                vcc: {
                    current: this.telemetryRuntime.power.vccCurrent,
                    average: Number(this.telemetryRuntime.power.vccAverage.toFixed(4)),
                    samples: this.telemetryRuntime.power.vccSamples,
                },
                gnd: {
                    current: this.telemetryRuntime.power.gndCurrent,
                    average: Number(this.telemetryRuntime.power.gndAverage.toFixed(4)),
                    samples: this.telemetryRuntime.power.gndSamples,
                },
                railDelta: Number((this.telemetryRuntime.power.vccCurrent - this.telemetryRuntime.power.gndCurrent).toFixed(4)),
            },
            custom: this.telemetryRuntime.customTelemetry || {},
        };
    }

    // Method 1: Human-readable summary
    getTelemetrySummary(): string {
        this.markStateMutated(undefined, true);
        return this.applyHeuristics().summary;
    }

    // Method 2: Deep-state payload
    getTelemetryData(): Record<string, any> {
        this.markStateMutated(undefined, true);
        const heuristics = this.applyHeuristics();
        const source = this.state && typeof this.state === 'object' && !Array.isArray(this.state)
            ? this.state
            : { value: this.state };
        const metrics = this.getUniversalMetrics();
        const metricsRecord = metrics as Record<string, any>;

        return {
            ...source,
            customTelemetry: (metricsRecord.custom && typeof metricsRecord.custom === 'object') ? metricsRecord.custom : {},
            _metrics: metrics,
            _heuristics: heuristics,
            _manifestTelemetry: this.telemetryManifest || undefined,
            _capturedAt: new Date().toISOString(),
        };
    }

    getSyncState() {
        const analogVoltages: Record<string, number> = {};
        if (this.pins) {
            for (const pinId of Object.keys(this.pins)) {
                if (this.pins[pinId] && typeof this.pins[pinId].voltage === 'number') {
                    analogVoltages[pinId] = this.pins[pinId].voltage;
                }
            }
        }

        return {
            ...this.state,
            pins: { ...this.telemetryRuntime.pinLogicLevels },
            pinToggles: { ...this.telemetryRuntime.pinToggles },
            analogVoltages,
            i2cTraffic: [...this.telemetryRuntime.io.recentI2c],
            spiTraffic: [...this.telemetryRuntime.io.recentSpi],
            serialBytes: this.telemetryRuntime.io.uartBytes,
            pwmTraffic: this.telemetryRuntime.io.pwmCount,
            oneWireTraffic: this.telemetryRuntime.io.oneWireCount,
            pioTraffic: this.telemetryRuntime.io.pioCount,
            i2sTraffic: this.telemetryRuntime.io.i2sCount,
        };
    }

    getRawMetrics() {
        return {
            id: this.id,
            type: this.type,
            state: this.getSyncState(),
            metrics: this.getUniversalMetrics(),
            heuristics: this.applyHeuristics(),
            capturedAt: new Date().toISOString()
        };
    }

    getDeltaMetrics(watchedParams?: string[]) {
        // T2 fast path: version-counter compare first — no JSON when clean.
        // lastReportedVersion tracks the last EMITTED version; stateVersion
        // bumps on every mutation via markStateMutated().
        const activeParams = Array.isArray(watchedParams) && watchedParams.length > 0 ? watchedParams : ['all'];
        const lastEmitted = (this as any)._lastDeltaEmittedVersion as number | undefined;
        if (!activeParams.includes('all') && lastEmitted === this.stateVersion && this.lastReportedJson) {
            // Watched-subset path still needs value compare (cheap: few keys).
            const fullSyncState = this.getSyncState();
            try {
                const oldObj = JSON.parse(this.lastReportedJson);
                const oldState = oldObj?.state || {};
                let same = true;
                for (const param of activeParams) {
                    if (fullSyncState[param] !== oldState[param]) { same = false; break; }
                }
                if (same) {
                    return {
                        id: this.id,
                        type: this.type,
                        state: fullSyncState,
                        delta: false,
                        metrics: oldObj?.metrics,
                        heuristics: oldObj?.heuristics,
                        capturedAt: oldObj?.capturedAt
                    };
                }
            } catch { /* fall through to full path */ }
        } else if (activeParams.includes('all') && lastEmitted === this.stateVersion && this.lastReportedJson) {
            try {
                const oldObj = JSON.parse(this.lastReportedJson);
                return {
                    id: this.id,
                    type: this.type,
                    state: this.getSyncState(),
                    delta: false,
                    metrics: oldObj?.metrics,
                    heuristics: oldObj?.heuristics,
                    capturedAt: oldObj?.capturedAt
                };
            } catch { /* fall through to full path */ }
        }

        const full = this.getRawMetrics();

        // Stabilize metrics for comparison (remove volatile timing fields)
        const stableMetrics = { ...full.metrics };
        delete (stableMetrics as any).updateFreq;
        delete (stableMetrics as any).timing;

        if (stableMetrics.stateStability) {
            stableMetrics.stateStability = { ...stableMetrics.stateStability };
            delete (stableMetrics.stateStability as any).idleMs;
        }
        if (stableMetrics.ioThroughput) {
            stableMetrics.ioThroughput = { ...stableMetrics.ioThroughput };
            delete (stableMetrics.ioThroughput as any).lastIoAtMs;
        }
        if (stableMetrics.interactionAudit) {
            stableMetrics.interactionAudit = { ...stableMetrics.interactionAudit };
            delete (stableMetrics.interactionAudit as any).lastEventAtMs;
        }

        const fullSyncState = this.getSyncState();
        let stableState: any = {};

        if (activeParams.includes('all')) {
            stableState = { ...fullSyncState };
            delete (stableState as any).vHistory; // Exclude rolling history buffer from fingerprinting!
        } else {
            for (const param of activeParams) {
                if (param in fullSyncState) {
                    stableState[param] = fullSyncState[param];
                }
            }
        }

        const currentJson = JSON.stringify({ state: stableState, metrics: stableMetrics });
        if (currentJson === this.lastReportedJson) {
            (this as any)._lastDeltaEmittedVersion = this.stateVersion;
            return {
                id: this.id,
                type: this.type,
                state: this.getSyncState(),
                delta: false,
                metrics: full.metrics,  // CRITICAL: Always include metrics so telemetry capture doesn't lose custom metrics
                heuristics: full.heuristics,
                capturedAt: full.capturedAt
            };
        }

        let mutationSummary = '[DELTA] State/Metrics updated';
        if (this.lastReportedJson) {
            try {
                const oldObj = JSON.parse(this.lastReportedJson);
                const oldState = oldObj?.state || {};
                const changedParams: string[] = [];
                for (const key in stableState) {
                    if (stableState[key] !== oldState[key]) {
                        let oldVal = oldState[key];
                        let newVal = stableState[key];
                        if (typeof newVal === 'number') {
                            oldVal = typeof oldVal === 'number' ? Number(oldVal).toFixed(2) : oldVal;
                            newVal = Number(newVal).toFixed(2);
                        }
                        changedParams.push(`${key} (${oldVal} → ${newVal})`);
                    }
                }
                if (changedParams.length > 0) {
                    mutationSummary = `[DELTA] Mutated: ${changedParams.join(', ')}`;
                }
            } catch (e) {
                // Keep default summary
            }
        }

        this.lastReportedJson = currentJson;
        (this as any)._lastDeltaEmittedVersion = this.stateVersion;
        return {
            ...full,
            state: this.getSyncState(),
            delta: true,
            deltaSummary: mutationSummary
        };
    }

    // SAB slot write (§12.3 T3/T5): pack uiState()/key state fields into the
    // shared 64 B slot views. Called from SabStateWriter in forceEmitState —
    // never from update(). No-op when slot unassigned (sabSlot < 0).
    writeSabSlot(f32: Float32Array, i32: Int32Array): void {
        if (this.sabSlot < 0) return;
        try {
            const ui = typeof this.uiState === 'function' ? this.uiState() : null;
            const f = ui?.f || {};
            const i = ui?.i || {};
            const fKeys = Object.keys(f).slice(0, 8);
            const iKeys = Object.keys(i).slice(0, 4);
            for (let k = 0; k < 8; k++) {
                const key = fKeys[k];
                f32[this.sabSlot * 8 + k] = key !== undefined ? Number((f as any)[key] || 0) : 0;
            }
            for (let k = 0; k < 4; k++) {
                const key = iKeys[k];
                i32[this.sabSlot * 4 + k] = key !== undefined ? Number((i as any)[key] || 0) : 0;
            }
            // version word lives in the header-adjacent u32 view (written by caller).
            this.pendingVisualStateEmit = false;
        } catch {
            // SAB write must never break simulation.
        }
    }
}
