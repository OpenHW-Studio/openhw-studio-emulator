import { BaseComponent } from '../BaseComponent';
import { createValidationIssue } from '../component-schema.js';

type ProtocolState = 'IDLE' | 'WAKE_WAIT' | 'ACKING' | 'SENDING';

const DHT_LOG = false; // set to false to silence all DHT logs

function dhtLog(...args: any[]) {
    if (DHT_LOG) console.log('[DHT22]', ...args);
}

export class DHT22Logic extends BaseComponent {
    private protocolState: ProtocolState = 'IDLE';
    private wakeStartCycles: number = 0;

    private temperature: number = 24.0;
    private humidity: number = 50.0;

    private dataBits: boolean[] = [];
    private bitIndex: number = 0;

    // Injected by avr-runner.ts
    private _simCpu?: any;

    constructor(id: string, manifest: any) {
        super(id, manifest);

        this.temperature = this.state?.temperature ?? 24.0;
        this.humidity = this.state?.humidity ?? 50.0;

        this._setVoltageInternal(5.0);
        dhtLog(`[${id}] Constructed. T=${this.temperature} H=${this.humidity}`);
    }

    /**
     * Resolve the Arduino board pin (e.g. "5") connected to our DATA/SDA pin.
     * Cached after first successful lookup. Does NOT cache null (retries each call if not found).
     */
    private getConnectedBoardPin(): string | null {
        if ((this as any)._connectedPin != null) return (this as any)._connectedPin;
        // Full-netlist pin lookup first: _boardNetOf only claims passive
        // nets, so DHT DATA on an active net resolved null and ACK drives
        // never reached the engine pin.
        try {
            const pinOf = (this as any)._boardPinOf;
            if (typeof pinOf === 'function') {
                for (const pn of ['DATA', 'SDA']) {
                    const pin = pinOf(pn);
                    if (pin) { (this as any)._connectedPin = pin; return pin; }
                }
            }
        } catch { /* fall through */ }
        // Runner-agnostic net query next (plan §5.3); legacy wire scan below.
        try {
            const netOf = (this as any)._boardNetOf;
            if (typeof netOf === 'function') {
                for (const pn of ['DATA', 'SDA']) {
                    const pin = netOf(pn);
                    if (pin) { (this as any)._connectedPin = pin; return pin; }
                }
            }
        } catch { /* fall through to legacy scan */ }
        const runner = this._simCpu?._avrRunner;
        if (runner?.currentWires) {
            for (const wire of runner.currentWires) {
                const from: string = wire.from || '';
                const to: string = wire.to || '';
                if (from.startsWith(this.id + ':')) {
                    const parts = to.split(':');
                    const pin = parts[1] ?? null;
                    if (pin) {
                        (this as any)._connectedPin = pin;
                        dhtLog(`[${this.id}] Resolved board pin = "${pin}" (from wire from="${from}" to="${to}")`);
                        return pin;
                    }
                } else if (to.startsWith(this.id + ':')) {
                    const parts = from.split(':');
                    const pin = parts[1] ?? null;
                    if (pin) {
                        (this as any)._connectedPin = pin;
                        dhtLog(`[${this.id}] Resolved board pin = "${pin}" (from wire from="${from}" to="${to}")`);
                        return pin;
                    }
                }
            }
        }
        // Do not cache null — retry next time so we find it once _simCpu is ready
        return null;
    }

    private _setVoltageInternal(voltage: number) {
        (this as any)._lastDrivenVoltage = voltage;
        if (this.pins['SDA']) this.pins['SDA'].voltage = voltage;
        if (this.pins['DATA']) this.pins['DATA'].voltage = voltage;
        try { this.setPinVoltage('SDA', voltage); } catch (_) {}
        try { this.setPinVoltage('DATA', voltage); } catch (_) {}
    }

    /**
     * Drive the data bus to a voltage level.
     * Fast path: _setAvrPinDirect writes directly to PIND (no netlist traversal).
     * Fallback: _simUpdatePhysics propagates through breadboard multi-hop paths.
     * Re-entrancy safe: repropagateAllVoltages uses customCompId guard so it never
     * calls onPinStateChange back on this component, and the ACKING/SENDING guard
     * in onPinStateChange provides a second layer of protection.
     */
    /**
     * Schedule a callback in engine steps/cycles. Prefers the
     * runner-agnostic clock service (plan §5.3); falls back to the AVR
     * CPU clock events. Identical timing either way on AVR.
     */
    private schedule(delayCycles: number, cb: () => void): void {
        try {
            const sched = (this as any)._scheduleBoardCycles;
            if (typeof sched === 'function') { sched(cb, delayCycles); return; }
        } catch { /* fall through */ }
        try { (this as any)._simCpu?.addClockEvent?.(cb, delayCycles); } catch { /* ignore */ }
    }

    // Schedule at an absolute edge stamp + offset (board cycles); falls
    // back to a relative delay. The ACK must land at release+30us in
    // guest time regardless of slice delivery latency.
    private scheduleAt(stampCycles: number, offsetUs: number, cb: () => void): void {
        try {
            const nowFn = (this as any)._boardCyclesNow;
            if (Number.isFinite(stampCycles) && typeof nowFn === 'function') {
                const delay = Math.max(0, Math.floor(stampCycles + this.usToCycles(offsetUs) - Number(nowFn())));
                this.schedule(delay, cb);
                return;
            }
        } catch { /* fall through */ }
        this.schedule(this.usToCycles(offsetUs), cb);
    }

    private hasClock(): boolean {
        return typeof (this as any)._scheduleBoardCycles === 'function'
            || typeof (this as any)._simCpu?.addClockEvent === 'function';
    }

    /** Board steps per microsecond (AVR 16MHz legacy default; F1 72 via
     * the runner's _boardCyclesPerUs service). All slot timing derives
     * from this so the model scales across core clocks. */
    private cyclesPerUs(): number {
        try {
            const v = Number((this as any)._boardCyclesPerUs?.());
            if (Number.isFinite(v) && v >= 1 && v <= 1000) return v;
        } catch { /* fall through */ }
        return 16;
    }

    private usToCycles(us: number): number {
        return Math.max(1, Math.floor(us * this.cyclesPerUs()));
    }

    /** Runner fine-slicing gate: true while a transaction is in flight
     * (WAKE negotiation, ACK, or bit send). Lets the F1 runner slice
     * ticks to bit-slot granularity only when needed. */
    public isTransactionActive(): boolean {
        return this.protocolState !== 'IDLE';
    }

    private drivePin(voltage: number) {
        this._setVoltageInternal(voltage);
        const isHigh = voltage > 1.8;
        // Claim the bus while driving: the runner's periodic repropagate
        // would otherwise re-assert INPUT_PULLUP HIGH onto the AVR pin and
        // clobber our ACK/data LOWs within microseconds (Arduino then reads
        // HIGH forever → TIMEOUT → NaN). Same _drivingBus contract as
        // OneWireProtocol. Cleared when the bus returns to IDLE below.
        (this as any)._drivingBus = true;

        // Board drive via the runner-agnostic bus service when available
        // (plan §5.3); legacy AVR-only fast path otherwise.
        const boardPin = this.getConnectedBoardPin();
        if (boardPin && typeof (this as any)._driveBoardPin === 'function') {
            (this as any)._driveBoardPin(boardPin, isHigh);
        } else if (boardPin && typeof (this as any)._setAvrPinDirect === 'function') {
            (this as any)._setAvrPinDirect(boardPin, isHigh);
        } else if (!boardPin) {
            dhtLog(`[${this.id}] WARN drivePin(${voltage.toFixed(1)}V): boardPin not resolved yet, relying on _simUpdatePhysics only`);
        }

        // Fallback: propagate through full netlist (handles breadboard multi-hop paths)
        this._simUpdatePhysics?.();
    }

    onEvent(event: any) {
        if (event.type === 'temperature') {
            this.temperature = event.value;
            this.setState({ temperature: this.temperature });
            dhtLog(`[${this.id}] onEvent → temperature=${this.temperature}`);
        } else if (event.type === 'humidity') {
            this.humidity = event.value;
            this.setState({ humidity: this.humidity });
            dhtLog(`[${this.id}] onEvent → humidity=${this.humidity}`);
        }
    }

    onPinStateChange(pin: string, isHigh: boolean, cycles: number) {
        // Log EVERY call so we can see unexpected re-entries
        dhtLog(`[${this.id}] onPinStateChange pin="${pin}" isHigh=${isHigh} state=${this.protocolState} cycles=${cycles}`);

        // Guard: ignore self-induced callbacks while driving the bus
        if (this.protocolState === 'ACKING' || this.protocolState === 'SENDING') {
            dhtLog(`[${this.id}]   → IGNORED (state=${this.protocolState})`);
            return;
        }
        if (pin !== 'SDA' && pin !== 'DATA') {
            dhtLog(`[${this.id}]   → IGNORED (wrong pin "${pin}")`);
            return;
        }

        if (!isHigh && this.protocolState === 'IDLE') {
            // Arduino pulled LOW — start signal begins
            this.protocolState = 'WAKE_WAIT';
            this.wakeStartCycles = cycles;
            dhtLog(`[${this.id}]   → IDLE→WAKE_WAIT (LOW detected at cycles=${cycles})`);

        } else if (isHigh && this.protocolState === 'WAKE_WAIT') {
            // Arduino released the bus — measure LOW duration
            const wakeUs = (cycles - this.wakeStartCycles) / this.cyclesPerUs();
            dhtLog(`[${this.id}]   → WAKE_WAIT got HIGH. wakeUs=${wakeUs.toFixed(1)}us (need ≥500us)`);

            if (wakeUs >= 500) {
                dhtLog(`[${this.id}]   → Starting ACK sequence`);
                this._releaseStamp = cycles;
                this.startAckSequence();
            } else {
                dhtLog(`[${this.id}]   → Wake too short (${wakeUs.toFixed(1)}us < 500us) — ignored`);
                this.protocolState = 'IDLE';
            }

        } else {
            // Unexpected combination — log it so we can see what's happening
            dhtLog(`[${this.id}]   → UNEXPECTED: pin=${pin} isHigh=${isHigh} in state=${this.protocolState}`);
        }
    }

    private startAckSequence() {
        if (!this.hasClock()) {
            dhtLog(`[${this.id}] startAckSequence: ABORT — no clock service`);
            this.protocolState = 'IDLE';
            return;
        }
        this.protocolState = 'ACKING';
        dhtLog(`[${this.id}] startAckSequence: waiting 30us before ACK LOW`);
        this.scheduleAt((this as any)._releaseStamp ?? NaN, 30, () => this.sendAckLow());
    }

    private sendAckLow() {
        dhtLog(`[${this.id}] sendAckLow: driving LOW 80us`);
        this.drivePin(0);
        this.schedule(this.usToCycles(80), () => this.sendAckHigh());
    }

    private sendAckHigh() {
        dhtLog(`[${this.id}] sendAckHigh: driving HIGH 80us`);
        this.drivePin(5.0);
        this.schedule(this.usToCycles(80), () => {
            this.prepareDataBits();
            this.protocolState = 'SENDING';
            dhtLog(`[${this.id}] Starting data transmission (T=${this.temperature} H=${this.humidity})`);
            this.sendNextBit();
        });
    }

    private prepareDataBits() {
        // Re-read from component state in case sliders were changed
        if (this.state?.temperature !== undefined) this.temperature = Number(this.state.temperature);
        if (this.state?.humidity !== undefined) this.humidity = Number(this.state.humidity);

        const h = Math.min(1000, Math.max(0, Math.round(this.humidity * 10)));
        const rawT = Math.round(Math.abs(this.temperature) * 10);
        const tSign = this.temperature < 0 ? 0x8000 : 0x0000;
        const tEncoded = (rawT & 0x7FFF) | tSign;

        const b0 = (h >> 8) & 0xFF;
        const b1 = h & 0xFF;
        const b2 = (tEncoded >> 8) & 0xFF;
        const b3 = tEncoded & 0xFF;
        const b4 = (b0 + b1 + b2 + b3) & 0xFF;

        dhtLog(`[${this.id}] prepareDataBits: T=${this.temperature} H=${this.humidity} → bytes=[0x${b0.toString(16)},0x${b1.toString(16)},0x${b2.toString(16)},0x${b3.toString(16)}] cksum=0x${b4.toString(16)}`);

        this.dataBits = [];
        for (const b of [b0, b1, b2, b3, b4]) {
            for (let i = 7; i >= 0; i--) {
                this.dataBits.push(!!((b >> i) & 1));
            }
        }
        this.bitIndex = 0;
    }

    private sendNextBit() {
        if (!this.hasClock()) return;

        if (this.bitIndex >= 40) {
            dhtLog(`[${this.id}] All 40 bits sent — ending with 50us LOW then idle HIGH`);
            this.drivePin(0);
            this.schedule(this.usToCycles(50), () => {
                this.drivePin(5.0);
                this.protocolState = 'IDLE';
                (this as any)._drivingBus = false;
                dhtLog(`[${this.id}] Transmission complete → IDLE`);
            });
            return;
        }

        const bit = this.dataBits[this.bitIndex++];

        // Each bit: 50us LOW preamble, then 28us HIGH = '0' or 70us HIGH = '1'
        this.drivePin(0);
        this.schedule(this.usToCycles(50), () => {
            this.drivePin(5.0);
            const highUs = bit ? 70 : 28;
            this.schedule(this.usToCycles(highUs), () => {
                this.sendNextBit();
            });
        });
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.protocolState = 'IDLE';
        this.wakeStartCycles = 0;
        this.temperature = 24.0;
        this.humidity = 50.0;
        this.dataBits = [];
        this.bitIndex = 0;
        this._setVoltageInternal(5.0);
    }

    update() {}


    // 12.4 v2: numeric UI state for SAB slot {f0: temperature, f1: humidity} (via getSyncState snapshot).
    uiState() {
        const s: any = (typeof (this as any).getSyncState === 'function')
            ? ((this as any).getSyncState() || {}) : ((this as any).state || {});
        return {
            f: {temperature: Number((this as any).temperature ?? 0), humidity: Number((this as any).humidity ?? 0)},
            i: {},
        };
    }
    validate(component: any, graph: Map<string, string[]>, validator?: any) {
        const requiredPins = ['VCC', 'GND', 'DATA'];
        const missingPins = requiredPins.filter(pin => {
            const node = `${component.id}.${pin}`;
            return ((validator ? validator.getNeighbors(node) : (graph.get(node) || []))).length === 0;
        });

        if (missingPins.length > 0) {
            return createValidationIssue({
                ruleId: 'dht22-connection-check',
                severity: 'warn',
                message: `⚠️ [DHT22 ${component.id}] Pin Warning: The following pins are not connected: ${missingPins.join(', ')}. DHT22 sensor requires VCC, GND, and DATA pins to be fully wired.`,
                compIds: [component.id],
                remediation: 'Connect all DHT22 pins.',
                autoFix: true,
            });
        }

        return null;
    }
}
