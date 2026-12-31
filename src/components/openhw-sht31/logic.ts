import { I2CProtocol } from '../../protocol-handlers/i2c-device';
import type { StepContext } from '../../core/types';
import { cyclesToUs, disconnectedPins, driveLogicPin, issue, numericAttr } from '../bridge-drive';

// SHT31 — I2C temperature + relative humidity sensor.
// Write a 16-bit measurement command (HSB via the register pointer, LSB as
// data), wait the repeatability-dependent conversion time, then read six
// bytes: T MSB/LSB/CRC, RH MSB/LSB/CRC. CRC-8 uses polynomial 0x31 (init 0xFF).

const CMD_HIGH = 0x2c06;
const CMD_MEDIUM = 0x2c10;
const CMD_LOW = 0x2c1d;
const CMD_ONE_SHOT_HIGH = 0x2b06;
const CMD_SOFT_RESET = 0x30a2;
const CMD_HEATER_ON = 0x306d;
const CMD_HEATER_OFF = 0x3066;
const DURATION_US: Record<number, number> = { [CMD_HIGH]: 15000, [CMD_MEDIUM]: 8000, [CMD_LOW]: 4000, [CMD_ONE_SHOT_HIGH]: 15000 };

/** CRC-8 (polynomial x^8+x^5+x^4+1) used by SHT3x and SHT4x families. */
export function shtCrc(bytes: number[]): number {
    let crc = 0xff;
    for (const byte of bytes) {
        crc ^= byte & 0xff;
        for (let bit = 0; bit < 8; bit++) {
            crc = (crc & 0x80) ? ((crc << 1) ^ 0x31) & 0xff : (crc << 1) & 0xff;
        }
    }
    return crc;
}

export class SHT31Logic extends I2CProtocol {
    private temperature: number;
    private humidity: number;
    private command = 0;
    private ready = false;
    private heater = false;
    private alert = false;
    private startCycles = 0;
    private lastCycles = 0;
    private frame: number[] = [];
    private alertHigh: number;
    private alertLow: number;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.temperature = numericAttr(manifest?.attrs?.temperature, 24.5);
        this.humidity = numericAttr(manifest?.attrs?.humidity, 48);
        this.alertHigh = numericAttr(manifest?.attrs?.alertHigh, 60);
        this.alertLow = numericAttr(manifest?.attrs?.alertLow, 20);
        this.frame = this.measurementFrame();
        this.state = {
            ...this.state,
            temperature: this.temperature, humidity: this.humidity, command: 0, ready: true, alert: false,
        };
    }

    private measurementFrame(): number[] {
        const tRaw = Math.max(0, Math.min(65535, Math.round(((this.temperature + 45) / 175) * 65535)));
        const hRaw = Math.max(0, Math.min(65535, Math.round((this.humidity / 100) * 65535)));
        return [
            (tRaw >> 8) & 0xff, tRaw & 0xff, shtCrc([(tRaw >> 8) & 0xff, tRaw & 0xff]),
            (hRaw >> 8) & 0xff, hRaw & 0xff, shtCrc([(hRaw >> 8) & 0xff, hRaw & 0xff]),
        ];
    }

    private cmdBytes: number[] = [];

    private startMeasurement(cmd: number): void {
        this.command = cmd;
        this.ready = false;
        this.startCycles = this.lastCycles;
        this.setState({ command: cmd, ready: false });
    }

    // On real hardware the conversion starts when the command bytes are
    // clocked in. The bus layer otherwise commits the write only at STOP
    // or at the repeated-start read drain — on runners that infer read
    // phase from bus idleness (STM32F1) that drain happens at read time,
    // so the measurement would only start once the read already NACKed
    // with the not-ready frame. Start timing at byte completion; the
    // later commit (onI2CWriteRegister) must not restart it.
    onI2CStart(address: number, read: boolean): boolean {
        const ack = super.onI2CStart(address, read);
        if (ack && !read) this.cmdBytes = [];
        return ack;
    }

    onI2CByte(address: number, data: number): boolean {
        const r = super.onI2CByte(address, data);
        try {
            if (!this.state.lastReadMode) {
                this.cmdBytes.push(data & 0xff);
                if (this.cmdBytes.length === 2) {
                    const cmd = ((this.cmdBytes[0] & 0xff) << 8) | (this.cmdBytes[1] & 0xff);
                    if (DURATION_US[cmd] !== undefined) this.startMeasurement(cmd);
                }
            }
        } catch { /* byte tracking never breaks the bus */ }
        return r;
    }

    onI2CWriteRegister(reg: number, data: number[]): void {
        const cmd = ((reg & 0xff) << 8) | (data[0] & 0xff);
        if (cmd === CMD_SOFT_RESET) {
            this.command = 0; this.ready = true; this.heater = false;
            this.setState({ command: 0, ready: true });
        } else if (cmd === CMD_HEATER_ON || cmd === CMD_HEATER_OFF) {
            this.heater = cmd === CMD_HEATER_ON;
            this.setState({ heater: this.heater });
        } else if (DURATION_US[cmd] !== undefined) {
            // Already measuring this command (started at byte arrival):
            // keep the original start stamp instead of restarting.
            if (!(this.command === cmd && !this.ready)) this.startMeasurement(cmd);
        }
    }

    onI2CReadRequest(_reg: number, count: number): number[] {
        const bytes = this.ready ? this.frame : [0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
        return count >= bytes.length ? [...bytes] : bytes.slice(0, count);
    }

    private updateAlert(): void {
        const next = this.temperature >= this.alertHigh || this.temperature <= this.alertLow;
        if (next === this.alert) return;
        this.alert = next;
        driveLogicPin(this, 'ALERT', !next); // active-low alert output
        this.setState({ alert: next });
    }

    onEvent(event: any): void {
        if (event?.type === 'temperature-change' || event?.temperature !== undefined) {
            this.temperature = Math.max(-40, Math.min(125, numericAttr(event.temperature ?? event.value, this.temperature)));
        }
        if (event?.type === 'humidity-change' || event?.humidity !== undefined) {
            this.humidity = Math.max(0, Math.min(100, numericAttr(event.humidity ?? event.value, this.humidity)));
        }
        if (this.ready) this.frame = this.measurementFrame();
        this.setState({ temperature: this.temperature, humidity: this.humidity });
        this.updateAlert();
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        const i2cAddress = this.getI2CAddress();
        super.reset();
        this.temperature = numericAttr(this.manifest?.attrs?.temperature, 24.5);
        this.humidity = numericAttr(this.manifest?.attrs?.humidity, 48);
        this.alertHigh = numericAttr(this.manifest?.attrs?.alertHigh, 60);
        this.alertLow = numericAttr(this.manifest?.attrs?.alertLow, 20);
        this.command = 0;
        this.ready = false; // field init false at construction (state.ready stays true, as in ctor)
        this.heater = false;
        this.alert = false;
        this.startCycles = 0;
        this.lastCycles = 0;
        this.cmdBytes = [];
        this.frame = this.measurementFrame();
        this.state = {
            i2cAddress, i2cRxBytes: 0, i2cTxBytes: 0, lastRegister: null, lastWriteData: [], lastReadData: [],
            temperature: this.temperature, humidity: this.humidity, command: 0, ready: true, alert: false,
        };
    }

    update(cpuCyclesOrCtx: number | StepContext, legacyWires?: any[], legacyInstances?: any): void {
        const cpuCycles = cpuCyclesOrCtx && typeof cpuCyclesOrCtx === 'object' ? (cpuCyclesOrCtx as StepContext).cycles : (cpuCyclesOrCtx as number);
        void legacyWires; void legacyInstances;
        this.lastCycles = cpuCycles;
        if (!this.ready && this.command) {
            const duration = DURATION_US[this.command] ?? 15000;
            if (cyclesToUs(this as any, cpuCycles - this.startCycles) >= duration) {
                this.ready = true;
                this.frame = this.measurementFrame();
                this.setState({ ready: true });
            }
        }
    }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            temperature: Number(this.temperature.toFixed(2)),
            humidity: Number(this.humidity.toFixed(2)),
            command: `0x${this.command.toString(16).padStart(4, '0')}`,
            ready: this.ready,
        });
    }

    uiState() {
        return {
            f: { temperature: this.temperature, humidity: this.humidity },
            i: { ready: this.ready ? 1 : 0, alert: this.alert ? 1 : 0 },
        };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'SCL', 'SDA']);
        if (missing.length) return issue('sht31-wiring', `⚠️ [SHT31 ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire power and I2C bus.');
        return null;
    }
}
