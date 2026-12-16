import { I2CProtocol } from '../../protocol-handlers/i2c-device';
import type { StepContext } from '../../core/types';
import { cyclesToUs, disconnectedPins, driveLogicPin, issue, numericAttr } from '../bridge-drive';

// DS3231 — I2C real-time clock with BCD time/date registers, square-wave
// output and temperature readout. Time advances from ENGINE CYCLES (not wall
// clock), so a paused simulation never drifts and a replay is bit-identical.

const bcd = (n: number): number => ((Math.floor(n / 10) << 4) | (n % 10)) & 0xff;
const unbcd = (n: number): number => ((n >> 4) & 0xf) * 10 + (n & 0xf);

export class DS3231Logic extends I2CProtocol {
    private epoch: number;
    private subSecondUs = 0;
    private control = 0x08; // INTCN set, 1 Hz square wave when cleared
    private status = 0x00;
    private tempC: number;
    private sqwHigh = false;
    private lastCycles = 0;
    private halted = false;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.epoch = Math.floor(numericAttr(manifest?.attrs?.epoch, 1767225600));
        this.tempC = numericAttr(manifest?.attrs?.temperature, 23.5);
        this.state = { ...this.state, epoch: this.epoch, time: this.timeString(), sqw: false, temperature: this.tempC };
    }

    private parts(): Date { return new Date(this.epoch * 1000); }

    private timeString(): string {
        const d = this.parts();
        return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}:${String(d.getUTCSeconds()).padStart(2, '0')}`;
    }

    private dateString(): string {
        const d = this.parts();
        return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    }

    private register(reg: number): number {
        const d = this.parts();
        switch (reg & 0xff) {
            case 0x00: return this.halted ? 0x80 : bcd(d.getUTCSeconds());
            case 0x01: return bcd(d.getUTCMinutes());
            case 0x02: return bcd(d.getUTCHours());
            case 0x03: return bcd(d.getUTCDay() || 7);
            case 0x04: return bcd(d.getUTCDate());
            case 0x05: return bcd(d.getUTCMonth() + 1);
            case 0x06: return bcd(d.getUTCFullYear() % 100);
            case 0x07: return this.control;
            case 0x08: return this.status;
            case 0x09: return 0; // aging offset
            case 0x11: { const t = Math.round(this.tempC * 4); return (t >> 2) & 0xff; }
            case 0x12: return (Math.round(this.tempC * 4) & 3) << 6;
            case 0x13: case 0x14: case 0x15: return 0;
            default: return 0;
        }
    }

    onI2CWriteRegister(reg: number, data: number[]): void {
        // Repeated-start register-pointer writes arrive with no data; on
        // real hardware they only set the pointer. Without this guard the
        // pointer write re-ran the register write with value 0 (e.g. a
        // seconds read reset the clock to :00).
        if (!data.length) return;
        const value = data[0] & 0xff;
        if (reg === 0x00) this.halted = (value & 0x80) !== 0;
        if (reg >= 0x00 && reg <= 0x06) {
            // Rebuild UTC time from the six BCD fields the guest just wrote.
            const d = this.parts();
            let sec = unbcd(value), min = d.getUTCMinutes(), hour = d.getUTCHours();
            let date = d.getUTCDate(), month = d.getUTCMonth() + 1, year = d.getUTCFullYear();
            if (reg === 0x01) min = unbcd(value);
            if (reg === 0x02) hour = unbcd(value & 0x3f);
            if (reg === 0x04) date = unbcd(value);
            if (reg === 0x05) month = unbcd(value & 0x7f);
            if (reg === 0x06) year = 2000 + unbcd(value);
            this.epoch = Math.floor(Date.UTC(year, month - 1, date, hour, min, sec) / 1000);
            this.subSecondUs = 0;
        } else if (reg === 0x07) {
            this.control = value;
        } else if (reg === 0x08) {
            this.status &= ~(value & 0x60); // flags are write-to-clear
        }
        this.setState({ epoch: this.epoch, time: this.timeString(), date: this.dateString() });
    }

    onI2CReadRequest(reg: number, count: number): number[] {
        const out: number[] = [];
        for (let addr = reg & 0xff; out.length < count; addr++) out.push(this.register(addr));
        return out.slice(0, count);
    }

    onEvent(event: any): void {
        if (event?.type === 'set-time' && event.epoch !== undefined) {
            this.epoch = Math.floor(numericAttr(event.epoch, this.epoch));
            this.subSecondUs = 0;
        }
        if (event?.temperature !== undefined) this.tempC = numericAttr(event.temperature, this.tempC);
        this.setState({ epoch: this.epoch, time: this.timeString(), date: this.dateString(), temperature: this.tempC });
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        const i2cAddress = this.getI2CAddress();
        super.reset();
        this.epoch = Math.floor(numericAttr(this.manifest?.attrs?.epoch, 1767225600));
        this.tempC = numericAttr(this.manifest?.attrs?.temperature, 23.5);
        this.subSecondUs = 0;
        this.control = 0x08;
        this.status = 0x00;
        this.sqwHigh = false;
        this.lastCycles = 0;
        this.halted = false;
        this.state = {
            i2cAddress, i2cRxBytes: 0, i2cTxBytes: 0, lastRegister: null, lastWriteData: [], lastReadData: [],
            epoch: this.epoch, time: this.timeString(), sqw: false, temperature: this.tempC,
        };
    }

    update(cpuCyclesOrCtx: number | StepContext, legacyWires?: any[], legacyInstances?: any): void {
        const cpuCycles = cpuCyclesOrCtx && typeof cpuCyclesOrCtx === 'object' ? (cpuCyclesOrCtx as StepContext).cycles : (cpuCyclesOrCtx as number);
        void legacyWires; void legacyInstances;
        const delta = cyclesToUs(this as any, cpuCycles - this.lastCycles);
        this.lastCycles = cpuCycles;
        if (delta <= 0 || delta > 60_000_000 || this.halted) return;
        this.subSecondUs += delta;
        while (this.subSecondUs >= 1_000_000) {
            this.epoch++;
            this.subSecondUs -= 1_000_000;
            this.setState({ epoch: this.epoch, time: this.timeString(), date: this.dateString() });
        }
        // SQW is disabled while INTCN is set (alarm mode); 1 Hz otherwise.
        if ((this.control & 0x04) === 0) {
            const high = this.subSecondUs < 500_000;
            if (high !== this.sqwHigh) {
                this.sqwHigh = high;
                driveLogicPin(this, 'SQW', high);
                this.setState({ sqw: high });
            }
        }
    }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            time: this.timeString(), date: this.dateString(),
            temperature: Number(this.tempC.toFixed(2)), sqw: this.sqwHigh,
        });
    }

    uiState() {
        return { f: { epoch: this.epoch, sqw: this.sqwHigh ? 1 : 0 }, i: {} };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'SCL', 'SDA']);
        if (missing.length) return issue('ds3231-wiring', `⚠️ [DS3231 ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire power and I2C bus.');
        return null;
    }
}
