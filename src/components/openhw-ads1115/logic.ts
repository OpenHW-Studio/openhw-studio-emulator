import { I2CProtocol } from '../../protocol-handlers/i2c-device';
import type { StepContext } from '../../core/types';
import { cyclesToUs, disconnectedPins, driveLogicPin, issue, numericAttr } from '../bridge-drive';

// ADS1115 — 16-bit, 4-channel delta-sigma ADC on I2C.
// Registers: 0x00 conversion, 0x01 config, 0x02 lo_thresh, 0x03 hi_thresh.
// A write to config with OS=1 starts a single-shot conversion; the result is
// produced from the simulated AIN pin voltages after the selected data-rate
// delay, measured in engine cycles (so it behaves the same on every board).

const REG_CONVERSION = 0x00;
const REG_CONFIG = 0x01;
const REG_LO = 0x02;
const REG_HI = 0x03;

const RATE_SPS = [8, 16, 32, 64, 128, 250, 475, 860];
const FSR = [6.144, 4.096, 2.048, 1.024, 0.512, 0.256, 0.256, 0.256];
const MUX_SINGLE = [0x4000, 0x5000, 0x6000, 0x7000];
const MUX_DIFF = [0x0000, 0x1000, 0x2000, 0x3000];

export class ADS1115Logic extends I2CProtocol {
    // 16-bit registers: mirror must address by register, not byte stream.
    override i2cMirrorMode = 'reg' as const;
    override i2cRegStride = 2;
    private config = 0x8583; // OS=1, MUX AIN0/AIN1, PGA ±2.048V, 128 SPS, continuous-off
    private loThresh = 0x8000;
    private hiThresh = 0x7fff;
    private result = 0;
    private voltage = 0;
    private converting = false;
    private convertStartCycles = 0;
    private lastCycles = 0;
    private alert = false;
    private ain: number[];

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.ain = [0, 1, 2, 3].map((i) => numericAttr(manifest?.attrs?.[`ain${i}`], 0));
        this.config = (this.config & ~(0x7 << 9)) | ((numericAttr(manifest?.attrs?.gain, 2) & 7) << 9);
        const rate = RATE_SPS.indexOf(numericAttr(manifest?.attrs?.dataRate, 128));
        if (rate >= 0) this.config = (this.config & ~(7 << 5)) | (rate << 5);
        this.state = {
            ...this.state,
            channel: 'AIN0-AIN1', code: 0, voltage: 0, converting: false, alert: false,
        };
    }

    private get rate(): number { return RATE_SPS[(this.config >> 5) & 7]; }
    private get gain(): number { return (this.config >> 9) & 7; }
    private get continuous(): boolean { return ((this.config >> 4) & 1) === 0; }

    private channelLabel(): string {
        const mux = this.config & 0x7000;
        const single = MUX_SINGLE.indexOf(mux);
        if (single >= 0) return `AIN${single}-GND`;
        const diff = MUX_DIFF.indexOf(mux);
        if (diff === 0) return 'AIN0-AIN1';
        if (diff === 1) return 'AIN0-AIN3';
        if (diff === 2) return 'AIN1-AIN3';
        if (diff === 3) return 'AIN2-AIN3';
        return 'AIN0-AIN1';
    }

    private inputVoltage(): number {
        const mux = this.config & 0x7000;
        const single = MUX_SINGLE.indexOf(mux);
        if (single >= 0) return this.ain[single];
        switch (mux) {
            case MUX_DIFF[0]: return this.ain[0] - this.ain[1];
            case MUX_DIFF[1]: return this.ain[0] - this.ain[3];
            case MUX_DIFF[2]: return this.ain[1] - this.ain[3];
            case MUX_DIFF[3]: return this.ain[2] - this.ain[3];
            default: return 0;
        }
    }

    private startConversion(cycles: number): void {
        this.converting = true;
        this.convertStartCycles = cycles;
        this.setState({ converting: true });
    }

    private finishConversion(): void {
        const fullScale = FSR[this.gain];
        const raw = Math.round((this.voltage / fullScale) * 32767);
        this.result = Math.max(-32768, Math.min(32767, raw)) & 0xffff;
        this.config &= 0x7fff; // OS clears when the conversion completes
        this.converting = false;
        const comparatorEnabled = (this.config & 0x0003) !== 0x03;
        this.alert = comparatorEnabled && (this.result > this.hiThresh || this.result < this.loThresh);
        driveLogicPin(this, 'ALERT', !this.alert); // active-low ALERT/RDY
        this.setState({
            code: this.result, voltage: this.voltage, channel: this.channelLabel(),
            converting: false, alert: this.alert,
        });
    }

    onI2CWriteRegister(reg: number, data: number[]): void {
        if (reg === REG_CONFIG && data.length >= 2) {
            const next = ((data[0] & 0xff) << 8) | (data[1] & 0xff);
            const singleShot = (next & 0x8000) !== 0;
            this.config = next;
            this.setState({ channel: this.channelLabel() });
            if (singleShot) this.startConversion(this.lastCycles);
        } else if (reg === REG_LO && data.length >= 2) {
            this.loThresh = ((data[0] & 0xff) << 8) | (data[1] & 0xff);
        } else if (reg === REG_HI && data.length >= 2) {
            this.hiThresh = ((data[0] & 0xff) << 8) | (data[1] & 0xff);
        }
    }

    onI2CReadRequest(reg: number, count: number): number[] {
        const out: number[] = [];
        for (let addr = reg & 0xff; out.length < count; addr = (addr + 1) & 0xff) {
            let value = 0xff;
            if (addr === REG_CONVERSION) value = this.result;
            else if (addr === REG_CONFIG) value = this.config;
            else if (addr === REG_LO) value = this.loThresh;
            else if (addr === REG_HI) value = this.hiThresh;
            out.push((value >> 8) & 0xff, value & 0xff);
        }
        return out.slice(0, count);
    }

    onEvent(event: any): void {
        const channel = Number(event?.channel ?? event?.ain ?? -1);
        if (channel >= 0 && channel < 4 && event?.voltage !== undefined) {
            this.ain[channel] = numericAttr(event.voltage, this.ain[channel]);
            if (this.continuous) this.startConversion(this.lastCycles);
        }
        if (event?.type === 'voltage-change') this.onEvent({ ...event, channel: event.pin ? Number(String(event.pin).replace(/\D/g, '')) : event.channel });
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        const i2cAddress = this.getI2CAddress();
        super.reset();
        this.ain = [0, 1, 2, 3].map((i) => numericAttr(this.manifest?.attrs?.[`ain${i}`], 0));
        this.config = (0x8583 & ~(0x7 << 9)) | ((numericAttr(this.manifest?.attrs?.gain, 2) & 7) << 9);
        const rate = RATE_SPS.indexOf(numericAttr(this.manifest?.attrs?.dataRate, 128));
        if (rate >= 0) this.config = (this.config & ~(7 << 5)) | (rate << 5);
        this.loThresh = 0x8000;
        this.hiThresh = 0x7fff;
        this.result = 0;
        this.voltage = 0;
        this.converting = false;
        this.convertStartCycles = 0;
        this.lastCycles = 0;
        this.alert = false;
        this.state = {
            i2cAddress, i2cRxBytes: 0, i2cTxBytes: 0, lastRegister: null, lastWriteData: [], lastReadData: [],
            channel: 'AIN0-AIN1', code: 0, voltage: 0, converting: false, alert: false,
        };
    }

    update(cpuCyclesOrCtx: number | StepContext, legacyWires?: any[], legacyInstances?: any): void {
        const cpuCycles = cpuCyclesOrCtx && typeof cpuCyclesOrCtx === 'object' ? (cpuCyclesOrCtx as StepContext).cycles : (cpuCyclesOrCtx as number);
        void legacyWires; void legacyInstances;
        this.lastCycles = cpuCycles;
        this.voltage = this.inputVoltage();
        if (!this.converting) return;
        if (cyclesToUs(this as any, cpuCycles - this.convertStartCycles) >= (1e6 / this.rate) + 2) {
            this.finishConversion();
        }
    }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            channel: this.channelLabel(),
            code: this.result,
            voltage: Number(this.voltage.toFixed(4)),
            rate: this.rate,
        });
    }

    uiState() {
        return { f: { voltage: this.voltage, code: this.result }, i: { alert: this.alert ? 1 : 0 } };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'SCL', 'SDA']);
        if (missing.length) return issue('ads1115-wiring', `⚠️ [ADS1115 ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire power and I2C bus.');
        return null;
    }
}
