import { I2CProtocol } from '../../protocol-handlers/i2c-device';
import type { StepContext } from '../../core/types';
import { cyclesToUs, disconnectedPins, issue, numericAttr } from '../bridge-drive';

// BH1750 — I2C digital ambient-light sensor (lux, 16-bit result).
// Commands: 0x00 power down, 0x01 power on, 0x10/0x11/0x13 continuous
// (H-res / H-res2 / L-res), 0x20 one-shot H-res. MTreg (default 69) scales
// both sensitivity and conversion time.

const FACTOR: Record<number, number> = { 0x10: 1 / 1.2, 0x11: 2, 0x13: 0.25, 0x20: 1 / 1.2 };
const BASE_DURATION_US: Record<number, number> = { 0x10: 120000, 0x11: 120000, 0x13: 16000, 0x20: 120000 };

export class BH1750Logic extends I2CProtocol {
    // Pointer-less: write bytes are commands, reads stream the result.
    override i2cMirrorMode = 'noreg' as const;
    private lux: number;
    private mtreg = 69;
    private mode = 0x10;
    private powered = true;
    private ready = true;
    private startCycles = 0;
    private lastCycles = 0;
    private raw = 0;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.lux = numericAttr(manifest?.attrs?.lux, 320);
        this.mtreg = Math.max(31, Math.min(254, numericAttr(manifest?.attrs?.mtreg, 69)));
        this.mode = numericAttr(manifest?.attrs?.mode, 0x10);
        this.raw = this.toRaw();
        this.state = { ...this.state, lux: this.lux, raw: this.raw, mode: this.mode, mtreg: this.mtreg, ready: true };
    }

    private get factor(): number { return FACTOR[this.mode] ?? FACTOR[0x10]; }

    private toRaw(): number {
        const value = Math.round(this.lux * this.factor * (this.mtreg / 69));
        return Math.max(0, Math.min(0xffff, value));
    }

    private durationUs(): number {
        return (BASE_DURATION_US[this.mode] ?? 120000) * (this.mtreg / 69);
    }

    onI2CWriteRegister(reg: number, data: number[]): void {
        const cmd = reg & 0xff;
        if (cmd === 0x00) {
            this.powered = false; this.ready = false;
            this.setState({ ready: false });
        } else if (cmd === 0x01) {
            this.powered = true;
        } else if ((cmd & 0xe0) === 0x40 && data.length > 0) {
            this.mtreg = Math.max(31, Math.min(254, ((cmd & 0x1f) << 3) | (data[0] & 0x07)));
            this.setState({ mtreg: this.mtreg });
        } else if ((cmd & 0xe0) === 0x60 && data.length > 0) {
            this.mtreg = Math.max(31, Math.min(254, ((cmd & 0x1f) << 3) | (data[0] & 0x07)));
            this.setState({ mtreg: this.mtreg });
        } else if (FACTOR[cmd] !== undefined) {
            this.mode = cmd;
            this.powered = true;
            this.ready = false;
            this.startCycles = this.lastCycles;
            this.setState({ mode: cmd, ready: false });
        }
    }

    onI2CReadRequest(_reg: number, count: number): number[] {
        const hi = (this.raw >> 8) & 0xff;
        const lo = this.raw & 0xff;
        return count >= 2 ? [hi, lo] : [hi];
    }

    onEvent(event: any): void {
        if (event?.type === 'lux-change' || event?.lux !== undefined) {
            this.lux = Math.max(0, numericAttr(event.lux ?? event.value, this.lux));
            this.raw = this.toRaw();
            this.setState({ lux: this.lux, raw: this.raw });
        }
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        const i2cAddress = this.getI2CAddress();
        super.reset();
        this.lux = numericAttr(this.manifest?.attrs?.lux, 320);
        this.mtreg = Math.max(31, Math.min(254, numericAttr(this.manifest?.attrs?.mtreg, 69)));
        this.mode = numericAttr(this.manifest?.attrs?.mode, 0x10);
        this.powered = true;
        this.ready = true;
        this.startCycles = 0;
        this.lastCycles = 0;
        this.raw = this.toRaw();
        this.state = {
            i2cAddress, i2cRxBytes: 0, i2cTxBytes: 0, lastRegister: null, lastWriteData: [], lastReadData: [],
            lux: this.lux, raw: this.raw, mode: this.mode, mtreg: this.mtreg, ready: true,
        };
    }

    update(cpuCyclesOrCtx: number | StepContext, legacyWires?: any[], legacyInstances?: any): void {
        const cpuCycles = cpuCyclesOrCtx && typeof cpuCyclesOrCtx === 'object' ? (cpuCyclesOrCtx as StepContext).cycles : (cpuCyclesOrCtx as number);
        void legacyWires; void legacyInstances;
        this.lastCycles = cpuCycles;
        if (this.powered && !this.ready && cyclesToUs(this as any, cpuCycles - this.startCycles) >= this.durationUs()) {
            this.ready = true;
            this.raw = this.toRaw();
            this.setState({ ready: true, raw: this.raw });
        }
    }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            lux: Number(this.lux.toFixed(2)), raw: this.raw,
            mode: `0x${this.mode.toString(16).padStart(2, '0')}`, mtreg: this.mtreg,
        });
    }

    uiState() {
        return { f: { lux: this.lux, raw: this.raw }, i: { ready: this.ready ? 1 : 0 } };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'SCL', 'SDA']);
        if (missing.length) return issue('bh1750-wiring', `⚠️ [BH1750 ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire power and I2C bus.');
        return null;
    }
}
