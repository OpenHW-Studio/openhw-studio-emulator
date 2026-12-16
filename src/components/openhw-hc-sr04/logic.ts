import { BaseComponent } from '../BaseComponent';
import type { StepContext } from '../../core/types';
import { createValidationIssue } from '../component-schema.js';
import { PulseProtocol } from '../../protocol-handlers/index';

export class HCSR04Logic extends PulseProtocol {
    private isEchoing = false;

    private lastActiveCycle = -1;
    private lastUpdateCycleHC = 0;
    private lastSeenTriggerCount = 0;

    /** Runner fine-slicing gate (STM32F1): true from TRIG acceptance
     *  until ~30ms after the echo completes, so the runner slices
     *  ticks to µs granularity and the scheduled ECHO edges land
     *  inside the guest's pulseIn window instead of at coarse batch
     *  boundaries. The post-echo margin covers pulseIn settle and
     *  the guest's next trigger pulse. */
    public isTransactionActive(): boolean {
        if (this.isEchoing) return true;
        if (this.lastActiveCycle < 0) return false;
        let perUs = 16;
        try {
            const v = Number((this as any)._boardCyclesPerUs?.());
            if (Number.isFinite(v) && v > 0) perUs = v;
        } catch { /* keep default */ }
        return this.lastUpdateCycleHC - this.lastActiveCycle < 30000 * perUs;
    }

    private isUpdating: boolean = false;
    public echoOutputVoltage: number = 0.0;
    /** Telemetry counters: accepted TRIG pulses vs echoes started. A gap
     *  means a trigger arrived while the previous echo was still in flight
     *  (the model ignores retriggers, like real hardware). */
    private triggerCount = 0;
    private echoCount = 0;
    /** Cycle-domain diagnostics: width of each finished echo as the MODEL
     *  scheduled it. If this stays ~5800 us while the guest measures less,
     *  the guest's clock jumped during pulseIn; if it shrinks, a fall
     *  callback fired early. */
    private lastEchoWidthsUs: number[] = [];
    private echoRiseCycle = -1;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.attrs = manifest.attrs || {};
        this.state = {
            ...this.state,
            distance: parseFloat(this.attrs.distance || '100')
        };
        // Ensure ECHO defaults to 0.0V (LOW) at startup so pulseIn() won't time out
        this.echoOutputVoltage = 0.0;
        (this as any)._lastDrivenVoltage = 0.0;
        this._setVoltageInternal(0.0);
    }

    private getConnectedBoardPin(): string | null {
        if ((this as any)._connectedPin != null) return (this as any)._connectedPin;
        try {
            const netOf = (this as any)._boardNetOf;
            if (typeof netOf === 'function') {
                const pin = netOf('ECHO');
                if (pin) { (this as any)._connectedPin = pin; return pin; }
            }
        } catch { /* fall through to legacy scan */ }
        const runner = this._simCpu?._avrRunner;
        if (runner?.currentWires) {
            for (const wire of runner.currentWires) {
                const from: string = wire.from || '';
                const to: string = wire.to || '';
                if (from === `${this.id}:ECHO` || from === `${this.id}.ECHO`) {
                    const parts = to.split(/[:\.]/);
                    const pin = parts[1] ?? null;
                    if (pin) {
                        (this as any)._connectedPin = pin;
                        return pin;
                    }
                } else if (to === `${this.id}:ECHO` || to === `${this.id}.ECHO`) {
                    const parts = from.split(/[:\.]/);
                    const pin = parts[1] ?? null;
                    if (pin) {
                        (this as any)._connectedPin = pin;
                        return pin;
                    }
                }
            }
        }
        return null;
    }

    private _setVoltageInternal(voltage: number) {
        this.echoOutputVoltage = voltage;
        (this as any)._lastDrivenVoltage = voltage;
        if (!this.pins['ECHO']) this.pins['ECHO'] = { voltage: 0, mode: 'OUTPUT' };
        this.pins['ECHO'].voltage = voltage;
        try { this.setPin('ECHO', voltage); } catch (_) {}
    }

    private driveEcho(voltage: number) {
        if (this.isUpdating) return;
        this.isUpdating = true;
        // Claim the bus for the whole echo window (same _drivingBus
        // contract as OneWireProtocol): without it the runner's periodic
        // repropagate re-asserts pullup HIGH and pulseIn() never sees LOW.
        // Left claimed afterwards — ECHO idles LOW between measurements and
        // the stale LOW (_lastDrivenVoltage=0) keeps it correct.
        (this as any)._drivingBus = true;
        try {
            this._setVoltageInternal(voltage);
            const isHigh = voltage > 1.8;
            try {
                const nowC = Number((this as any)._boardCyclesNow?.()) || 0;
                if (isHigh) {
                    this.echoRiseCycle = nowC;
                } else if (this.echoRiseCycle >= 0) {
                    const perUs = Number((this as any)._boardCyclesPerUs?.()) || 16;
                    this.lastEchoWidthsUs.push(Number(((nowC - this.echoRiseCycle) / perUs).toFixed(1)));
                    if (this.lastEchoWidthsUs.length > 10) this.lastEchoWidthsUs.shift();
                    this.echoRiseCycle = -1;
                }
            } catch { /* diagnostics only */ }

            // Board drive via the bus service when available (plan §5.3);
            // legacy AVR-only fast path otherwise.
            const boardPin = this.getConnectedBoardPin();
            if (boardPin && typeof (this as any)._driveBoardPin === 'function') {
                (this as any)._driveBoardPin(boardPin, isHigh);
            } else if (boardPin && typeof (this as any)._setAvrPinDirect === 'function') {
                (this as any)._setAvrPinDirect(boardPin, isHigh);
            }

            // Fallback: propagate through full netlist
            if ((this as any)._simUpdatePhysics) {
                (this as any)._simUpdatePhysics();
            }
        } finally {
            this.isUpdating = false;
        }
    }

    onPulseReceived(pinId: string, isHighPulse: boolean, durationUs: number): void {
        // HC-SR04 triggers when TRIG pin receives a HIGH pulse.
        // Standard trigger is 10us, but check >= 8us to handle clock cycle/precision variations on AVR boards
        // durationUs === 0 means the runner could not resolve the width:
        // the engine reports GPIO edges without timestamps (esp32-emu
        // pollGpioChanges → [{pin, level}]), so both edges of a 10-12 us
        // TRIG pulse carry the same poll stamp and the delta is 0. The
        // pulse still HAPPENED — only its width is unknown — so accept it
        // and let startEcho() use the component's own distance. Boards
        // with cycle-accurate stamps (AVR) keep the >= 8 us noise floor.
        // >= 5 (not 8): runner fan-out stamps are slice-quantized on
        // STM32F1 (512-instr slices ≈ 7µs), so a true 10µs trigger
        // measures 0 / ~7.1 / ~14.2µs depending on slice phase — the
        // 7.1 case must accept or every second trigger is dropped.
        if (pinId === 'TRIG' && isHighPulse && (durationUs >= 5 || durationUs === 0)) {
            this.triggerCount++;
            this.startEcho();
        }
    }

    onEvent(event: any) {
        if (event.type === 'SET_ATTR') {
            this.attrs = this.attrs || {};
            this.attrs[event.key] = String(event.value);
            if (event.key === 'distance') {
                this.state.distance = String(event.value);
            }
            this.stateChanged = true;
        }
    }

    private startEcho() {
        if (this.isEchoing) return;
        this.echoCount++;

        const distance = parseFloat(String(this.attrs?.distance ?? this.state?.distance ?? '100'));
        const echoDurationUs = Math.max(116, Math.round(distance * 58));

        this.isEchoing = true;

        // Wait ~200us before driving ECHO high to simulate 8-cycle 40kHz sonic burst.
        // This gives the Arduino CPU enough time to hit the pulseIn() instruction.
        // Runner-agnostic clock service first (plan §5.3); legacy AVR clock
        // fallback; non-AVR pulse fallback last. Identical timing either way.
        const sched = (this as any)._scheduleBoardCycles;
        if (typeof sched === 'function') {
            // Board steps per microsecond from the runner (AVR 16, ESP32
            // measured); hard-coding 16 made every non-AVR echo window
            // ~6x short (25 cm read back as 4.2 cm on ESP32).
            let perUs = 16;
            try {
                const v = Number((this as any)._boardCyclesPerUs?.());
                if (Number.isFinite(v) && v > 0) perUs = v;
            } catch (_) { /* keep 16 */ }
            sched(() => {
                this.driveEcho(5.0); // Start pulse
                sched(() => {
                    this.driveEcho(0.0); // End pulse
                    this.isEchoing = false;
                }, echoDurationUs * perUs);
            }, 200 * perUs); // ~200us of sonic burst
            return;
        }
        const cpu = (this as any)._simCpu;
        if (cpu && typeof cpu.addClockEvent === 'function') {
            cpu.addClockEvent(() => {
                this.driveEcho(5.0); // Start pulse
                cpu.addClockEvent(() => {
                    this.driveEcho(0.0); // End pulse
                    this.isEchoing = false;
                }, echoDurationUs * 16);
            }, 200 * 16); // 200us at 16MHz
        } else {
            // Fallback for non-AVR runners
            this.sendPulse('ECHO', true, echoDurationUs, 0.0);
            this.isEchoing = false;
        }
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.isEchoing = false;
        this.lastActiveCycle = -1;
        this.lastUpdateCycleHC = 0;
        this.lastSeenTriggerCount = 0;
        this.isUpdating = false;
        this.triggerCount = 0;
        this.echoCount = 0;
        this.lastEchoWidthsUs = [];
        this.echoRiseCycle = -1;
        this.echoOutputVoltage = 0.0;
        (this as any)._lastDrivenVoltage = 0.0;
        this.state = {
            lastPulseDurationUs: 0, lastPulsePin: null,
            distance: parseFloat(this.attrs.distance || '100'),
        };
        this._setVoltageInternal(0.0);
    }

    update(cpuCyclesOrCtx: number | StepContext, legacyWires?: any[], legacyInstances?: any) {
        const ctx = cpuCyclesOrCtx && typeof cpuCyclesOrCtx === 'object' ? cpuCyclesOrCtx as StepContext : null;
        const cpuCycles = ctx ? ctx.cycles : (cpuCyclesOrCtx as number);
        let wires: any[] = legacyWires ?? [];
        if (ctx && Array.isArray((ctx as any).wires)) wires = (ctx as any).wires;
        else if (ctx && (ctx as any).wires instanceof Map) {
            wires = [];
            for (const endpoints of (ctx as any).wires.values()) {
                const list = [...endpoints];
                for (let i = 1; i < list.length; i++) wires.push({ from: list[0], to: list[i] });
            }
        }
        const instances: any = ctx ? (ctx.peers ?? legacyInstances ?? []) : (legacyInstances ?? []);
        super.update(cpuCycles, wires, instances);
        this.lastUpdateCycleHC = Number(cpuCycles) || 0;
        if (this.triggerCount !== this.lastSeenTriggerCount) {
            this.lastSeenTriggerCount = this.triggerCount;
            this.lastActiveCycle = this.lastUpdateCycleHC;
        }
        if (this.isEchoing) this.lastActiveCycle = this.lastUpdateCycleHC;
    }

    onCustomTelemetry() {
        const distance = parseFloat(String(this.attrs?.distance ?? this.state?.distance ?? '100'));
        const echoDurationUs = distance * 58; // Speed of sound: 340 m/s

        this.setCustomTelemetry({
            configuredDistance: distance,
            echoDurationUs: Number(echoDurationUs.toFixed(1)),
            isEchoing: this.isEchoing,
            triggers: this.triggerCount,
            echoes: this.echoCount,
            echoWidthsUs: this.lastEchoWidthsUs,
            lastMeasurement: this.state.distance || distance,
        });
    }

    // 12.4 v2: numeric UI state for SAB slot {f0: distance} (via getSyncState snapshot).
    uiState() {
        const s: any = (typeof (this as any).getSyncState === 'function')
            ? ((this as any).getSyncState() || {}) : ((this as any).state || {});
        return {
            f: {distance: Number(s.distance ?? 0)},
            i: {},
        };
    }
    validate(component: any, graph: Map<string, string[]>, validator?: any) {
        const triggerPin = `${component.id}.TRIG`;
        const echoPin = `${component.id}.ECHO`;
        const vccPin = `${component.id}.VCC`;
        const gndPin = `${component.id}.GND`;
        const issues = [];

        if (((validator ? validator.getNeighbors(vccPin) : (graph.get(vccPin) || []))).length > 0 && ((validator ? validator.getNeighbors(gndPin) : (graph.get(gndPin) || []))).length > 0) {
            if (((validator ? validator.getNeighbors(triggerPin) : (graph.get(triggerPin) || []))).length === 0) {
                issues.push(createValidationIssue({
                    ruleId: 'hc-sr04-connection-check',
                    severity: 'warn',
                    message: `⚠️ [Ultrasonic ${component.id}] Warning: TRIG pin is not connected. Sensor cannot be triggered.`,
                    compIds: [component.id],
                    remediation: 'Connect TRIG to a digital output pin.',
                    autoFix: true,
                }));
            }
            if (((validator ? validator.getNeighbors(echoPin) : (graph.get(echoPin) || []))).length === 0) {
                issues.push(createValidationIssue({
                    ruleId: 'hc-sr04-connection-check',
                    severity: 'warn',
                    message: `⚠️ [Ultrasonic ${component.id}] Warning: ECHO pin is not connected. No distance reading will be received.`,
                    compIds: [component.id],
                    remediation: 'Connect ECHO to a digital input pin.',
                    autoFix: true,
                }));
            }
        }

        return issues.length > 0 ? issues : null;
    }
}
