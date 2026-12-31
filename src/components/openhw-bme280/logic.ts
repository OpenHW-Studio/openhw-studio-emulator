import { I2CProtocol } from '../../protocol-handlers/i2c-device';
import type { StepContext } from '../../core/types';
import { cyclesToUs, disconnectedPins, issue, numericAttr } from '../bridge-drive';
import type { FaultDescriptor } from '../../core/extensions';

// BME280 — I2C barometric pressure + temperature + humidity sensor
// (Bosch BME280 datasheet register map).
// I2C address: 0x76 (SDO low) or 0x77 (SDO high).
//
// Registers:
//   0xD0 chip ID → 0x60            0xE0 reset (write 0xB6)
//   0xF2 ctrl_hum (osrs_h[2:0]; effective after the next ctrl_meas write)
//   0xF3 status (bit3 = measuring)
//   0xF4 ctrl_meas (osrs_t[7:5], osrs_p[4:2], mode[1:0]: 00 sleep,
//        01/10 forced, 11 normal; forced mode falls back to sleep)
//   0xF5 config (standby/filter)
//   0xF7..0xF9 pressure ADC (20-bit, msb/lsb/xlsb[7:4])
//   0xFA..0xFC temperature ADC (20-bit, same packing)
//   0xFD..0xFE humidity ADC (16-bit BE)
//   0x88..0x9F dig_P1..P9, dig_T1..T3 (LSB,MSB pairs), 0xA1 dig_H1,
//   0xE1..0xE7 dig_H2..H6 (H4/H5 are 12-bit, packed with 0xE7).
//
// Compensation uses the datasheet floating-point forms (§4.2). The factory
// trims below are a synthetic set (same precedent as BMP180's magic
// calibration): dig_T1=0, dig_T2=8192, dig_T3=0, dig_P1=32768,
// dig_P2..P9=0, dig_H1=0, dig_H2=8192, dig_H3..H6=0. With those trims the
// float forms collapse to T = adc_T/10240 °C,
// P = (1048576-adc_P)*6250/32768 Pa, H = adc_H*(8192/65536)/100 %RH, and
// the logic inverts exactly those equations to synthesize the ADC words
// from the modelled state, so a guest implementing the datasheet float
// compensation from the *read-back* trims recovers the modelled values
// (quantization: 1 LSB ≈ 0.0001 °C / 0.19 Pa / 0.00125 %RH).
// Default attrs (25.0 °C, 100000 Pa, 45.0 %RH) land on exact integer ADC
// words (256000, 524288, 36000), so the default cell is bit-exact.

const REG_CHIP_ID = 0xd0;
const REG_RESET = 0xe0;
const REG_CTRL_HUM = 0xf2;
const REG_STATUS = 0xf3;
const REG_CTRL_MEAS = 0xf4;
const REG_CONFIG = 0xf5;
const REG_PRESS = 0xf7;
const REG_TEMP = 0xfa;
const REG_HUM = 0xfd;

const DIG_T1 = 0;
const DIG_T2 = 8192;
const DIG_T3 = 0;
const DIG_P1 = 32768;
const DIG_H2 = 8192;

const MEASURE_US = 10000; // forced conversion ~10 ms at x1 oversampling

export class BME280Logic extends I2CProtocol {
    private temperature: number;
    private pressure: number; // Pa
    private humidity: number; // %RH
    private ctrlHum = 0;
    private pendingHum: number | null = null;
    private ctrlMeas = 0;
    private config = 0;
    private measuring = false;
    private startCycles = 0;
    private lastCycles = 0;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.temperature = numericAttr(manifest?.attrs?.temperature, 25.0);
        this.pressure = numericAttr(manifest?.attrs?.pressure, 100000);
        this.humidity = numericAttr(manifest?.attrs?.humidity, 45.0);
        this.state = {
            ...this.state,
            temperature: this.temperature,
            pressure: this.pressure,
            humidity: this.humidity,
            ctrlMeas: 0, ctrlHum: 0, config: 0, measuring: false,
        };
    }

    override getI2CAddress(): number {
        let addr = numericAttr(this.manifest?.attrs?.address, 0x76) & 0x7f;
        if (addr === 0x76) {
            try {
                if (this.getPinVoltage('SDO') > 2.5) addr = 0x77;
            } catch { /* pin read never breaks addressing */ }
        }
        return addr;
    }

    // ── Forward compensation (datasheet float forms, synthetic trims) ──────

    private adcTemp(): number {
        return Math.max(0, Math.min(0xfffff, Math.round(this.temperature * 10240)));
    }

    private adcPress(): number {
        return Math.max(0, Math.min(0xfffff, Math.round(1048576 - (this.pressure * DIG_P1) / 6250)));
    }

    private adcHum(): number {
        return Math.max(0, Math.min(0xffff, Math.round((this.humidity * 100 * 65536) / DIG_H2)));
    }

    /** Datasheet float compensation from raw ADC words (exported for tests). */
    static compensate(adcT: number, adcP: number, adcH: number) {
        const var1t = (adcT / 16384.0 - DIG_T1 / 1024.0) * DIG_T2;
        const var2t = ((adcT / 131072.0 - DIG_T1 / 8192.0) ** 2) * DIG_T3;
        const tFine = var1t + var2t;
        const temperature = tFine / 5120.0;

        let v1 = tFine / 2.0 - 64000.0;
        let v2 = (v1 * v1 * 0) / 32768.0; // dig_P6 = 0
        v2 = v2 + v1 * 0 * 2.0;            // dig_P5 = 0
        v2 = v2 / 4.0 + 0 * 65536.0;       // dig_P4 = 0
        v1 = (0 * v1 * v1 / 524288.0 + 0 * v1) / 524288.0; // dig_P3 = dig_P2 = 0
        v1 = (1.0 + v1 / 32768.0) * DIG_P1;
        let pressure = 1048576.0 - adcP;
        pressure = ((pressure - v2 / 4096.0) * 6250.0) / v1;
        pressure = pressure + (0 + 0 + 0) / 16.0; // dig_P9 = dig_P8 = dig_P7 = 0

        let vh = tFine - 76800.0;
        vh = (adcH - (0 * 64.0 + 0 / 16384.0)) *
            ((DIG_H2 / 65536.0) * (1.0 + (0 / 67108864.0) * vh * (1.0 + (0 / 67108864.0) * vh)));
        let humidity = (vh * (1.0 - (0 * vh) / 524288.0)) / 100.0;
        humidity = Math.max(0, Math.min(100, humidity));

        return { temperature, pressure, humidity, tFine };
    }

    // ── Register writes ─────────────────────────────────────────────────────

    private resetDevice(): void {
        this.ctrlHum = 0;
        this.pendingHum = null;
        this.ctrlMeas = 0;
        this.config = 0;
        this.measuring = false;
        this.setState({ ctrlMeas: 0, ctrlHum: 0, config: 0, measuring: false });
    }

    private writeReg(reg: number, value: number): void {
        const v = value & 0xff;
        switch (reg) {
            case REG_RESET:
                if (v === 0xb6) this.resetDevice();
                break;
            case REG_CTRL_HUM:
                // Datasheet: ctrl_hum writes take effect only after the
                // next ctrl_meas write.
                this.pendingHum = v;
                break;
            case REG_CTRL_MEAS: {
                this.ctrlMeas = v;
                if (this.pendingHum !== null) {
                    this.ctrlHum = this.pendingHum;
                    this.pendingHum = null;
                }
                const mode = v & 0x03;
                if (mode === 0x01 || mode === 0x02) {
                    this.measuring = true;
                    this.startCycles = this.lastCycles;
                } else {
                    this.measuring = false;
                }
                this.setState({ ctrlMeas: this.ctrlMeas, ctrlHum: this.ctrlHum, measuring: this.measuring });
                break;
            }
            case REG_CONFIG:
                this.config = v;
                this.setState({ config: v });
                break;
            default:
                break;
        }
    }

    onI2CWriteRegister(reg: number, data: number[]): void {
        for (let i = 0; i < data.length; i++) this.writeReg(reg + i, data[i]);
    }

    // ── Register reads ──────────────────────────────────────────────────────

    private readReg(reg: number): number {
        switch (reg) {
            case REG_CHIP_ID: return 0x60;
            case REG_CTRL_HUM: return this.pendingHum !== null ? this.pendingHum : this.ctrlHum;
            case REG_STATUS: return this.measuring ? 0x08 : 0x00;
            case REG_CTRL_MEAS: return this.ctrlMeas;
            case REG_CONFIG: return this.config;
            case 0x88: return DIG_P1 & 0xff;          // dig_P1 LSB
            case 0x89: return (DIG_P1 >> 8) & 0xff;   // dig_P1 MSB
            case 0x9a: return DIG_T1 & 0xff;          // dig_T1 LSB
            case 0x9b: return (DIG_T1 >> 8) & 0xff;   // dig_T1 MSB
            case 0x9c: return DIG_T2 & 0xff;          // dig_T2 LSB
            case 0x9d: return (DIG_T2 >> 8) & 0xff;   // dig_T2 MSB
            case 0x9e: return DIG_T3 & 0xff;          // dig_T3 LSB
            case 0x9f: return (DIG_T3 >> 8) & 0xff;   // dig_T3 MSB
            case 0xa1: return 0x00;                   // dig_H1
            case 0xe1: return DIG_H2 & 0xff;          // dig_H2 LSB
            case 0xe2: return (DIG_H2 >> 8) & 0xff;   // dig_H2 MSB
            case 0xe3: case 0xe4: case 0xe5: case 0xe6: case 0xe7:
                return 0x00;                          // dig_H3..H6 trims are zero
            default: break;
        }
        if (reg >= REG_PRESS && reg <= REG_PRESS + 2) {
            const adc = this.adcPress();
            if (reg === REG_PRESS) return (adc >> 12) & 0xff;
            if (reg === REG_PRESS + 1) return (adc >> 4) & 0xff;
            return (adc << 4) & 0xff;
        }
        if (reg >= REG_TEMP && reg <= REG_TEMP + 2) {
            const adc = this.adcTemp();
            if (reg === REG_TEMP) return (adc >> 12) & 0xff;
            if (reg === REG_TEMP + 1) return (adc >> 4) & 0xff;
            return (adc << 4) & 0xff;
        }
        if (reg === REG_HUM) return (this.adcHum() >> 8) & 0xff;
        if (reg === REG_HUM + 1) return this.adcHum() & 0xff;
        if (reg >= 0x8a && reg <= 0x99) return 0x00; // dig_P2..P9 trims are zero
        return 0x00;
    }

    onI2CReadRequest(reg: number, count: number): number[] {
        const out: number[] = [];
        for (let i = 0; i < count; i++) out.push(this.readReg((reg + i) & 0xff));
        return out;
    }

    // ── FaultModel reference: nack-storm (Phase 3C, catalog §9.8) ──────────
    // When a 'nack-storm' fault is active, addressed STARTs NACK (return
    // false before any superclass state is touched) with probability
    // `fault.rate` (absent = 1). The roll comes from a Numerical Recipes
    // LCG seeded ONLY from the descriptor (FNV-1a over kind|pin|rate,
    // mirrored from core/fault-model.ts `faultSeed`/`lcgNext` — inlined per
    // the BaseComponent import note): no ctx.rng(), no Math.random(), so
    // the same descriptor + START sequence replays bit-exact, including
    // across fresh instances (see faults-determinism.test.mjs).
    // `durationCycles` counts addressed STARTs as events (expiry checked in
    // nextFaultRoll); runners wanting engine-cycle expiry call
    // clearFault() themselves (core/fault-model.ts runner contract).
    // Known limit: clear+reinject of the IDENTICAL descriptor with no
    // intervening addressed START continues the LCG stream instead of
    // restarting it (seed compares equal) — still fully deterministic.
    private _faultGateSeed: number | null = null;
    private _faultLcgState = 0;
    private _faultEventCounter = 0;

    private faultSeedFor(fault: FaultDescriptor): number {
        const text = `${fault.kind}|${fault.pin ?? ''}|${fault.rate ?? ''}`;
        let hash = 0x811c9dc5 >>> 0;
        for (let i = 0; i < text.length; i++) {
            hash ^= text.charCodeAt(i);
            hash = Math.imul(hash, 0x01000193) >>> 0;
        }
        return hash >>> 0;
    }

    /** Advance the fault LCG for one addressed START; null = fault expired (and cleared). */
    private nextFaultRoll(fault: FaultDescriptor): number | null {
        const seed = this.faultSeedFor(fault);
        if (seed !== this._faultGateSeed) {
            this._faultGateSeed = seed;
            this._faultLcgState = seed;
            this._faultEventCounter = 0;
        }
        this._faultEventCounter += 1;
        if (fault.durationCycles !== undefined && this._faultEventCounter > fault.durationCycles) {
            this.clearFault();
            this._faultGateSeed = null;
            this._faultEventCounter = 0;
            return null;
        }
        this._faultLcgState = (Math.imul(this._faultLcgState, 1664525) + 1013904223) >>> 0;
        return this._faultLcgState / 4294967296;
    }

    override onI2CStart(address: number, read: boolean): boolean {
        const fault = this._activeFault;
        if (!fault) {
            this._faultGateSeed = null;
            this._faultEventCounter = 0;
        } else if (fault.kind === 'nack-storm' && (address & 0x7f) === this.getI2CAddress()) {
            const roll = this.nextFaultRoll(fault);
            if (roll !== null && roll < (fault.rate ?? 1)) return false; // NACK the address phase
        }
        return super.onI2CStart(address, read);
    }

    // ── Lifecycle ───────────────────────────────────────────────────────────

    onEvent(event: any): void {
        if (event?.type === 'temperature-change' || event?.temperature !== undefined) {
            this.temperature = Math.max(-40, Math.min(85, numericAttr(event.temperature ?? event.value, this.temperature)));
        }
        if (event?.type === 'pressure-change' || event?.pressure !== undefined) {
            this.pressure = Math.max(30000, Math.min(110000, numericAttr(event.pressure ?? event.value, this.pressure)));
        }
        if (event?.type === 'humidity-change' || event?.humidity !== undefined) {
            this.humidity = Math.max(0, Math.min(100, numericAttr(event.humidity ?? event.value, this.humidity)));
        }
        this.setState({ temperature: this.temperature, pressure: this.pressure, humidity: this.humidity });
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        const i2cAddress = this.getI2CAddress();
        super.reset();
        this.temperature = numericAttr(this.manifest?.attrs?.temperature, 25.0);
        this.pressure = numericAttr(this.manifest?.attrs?.pressure, 100000);
        this.humidity = numericAttr(this.manifest?.attrs?.humidity, 45.0);
        this.ctrlHum = 0;
        this.pendingHum = null;
        this.ctrlMeas = 0;
        this.config = 0;
        this.measuring = false;
        this.startCycles = 0;
        this.lastCycles = 0;
        this._faultGateSeed = null;
        this._faultLcgState = 0;
        this._faultEventCounter = 0;
        this.state = {
            i2cAddress, i2cRxBytes: 0, i2cTxBytes: 0, lastRegister: null, lastWriteData: [], lastReadData: [],
            temperature: this.temperature, pressure: this.pressure, humidity: this.humidity,
            ctrlMeas: 0, ctrlHum: 0, config: 0, measuring: false,
        };
    }

    update(cpuCyclesOrCtx: number | StepContext, legacyWires?: any[], legacyInstances?: any): void {
        const cpuCycles = cpuCyclesOrCtx && typeof cpuCyclesOrCtx === 'object' ? (cpuCyclesOrCtx as StepContext).cycles : (cpuCyclesOrCtx as number);
        void legacyWires; void legacyInstances;
        this.lastCycles = cpuCycles;
        if (this.measuring && cyclesToUs(this as any, cpuCycles - this.startCycles) >= MEASURE_US) {
            // Forced conversion done: data ready, mode falls back to sleep.
            this.measuring = false;
            this.ctrlMeas &= ~0x03;
            this.setState({ measuring: false, ctrlMeas: this.ctrlMeas });
        }
    }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            temperature: Number(this.temperature.toFixed(2)),
            pressure: Number(this.pressure.toFixed(1)),
            humidity: Number(this.humidity.toFixed(2)),
            measuring: this.measuring,
        });
    }

    uiState() {
        return {
            f: { temperature: this.temperature, pressure: this.pressure, humidity: this.humidity },
            i: { measuring: this.measuring ? 1 : 0 },
        };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'SCL', 'SDA']);
        if (missing.length) return issue('bme280-wiring', `⚠️ [BME280 ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire power and I2C bus.');
        return null;
    }
}
