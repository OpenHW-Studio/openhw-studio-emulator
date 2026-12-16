import { I2CProtocol } from '../../protocol-handlers/i2c-device';
import { disconnectedPins, issue, numericAttr } from '../bridge-drive';

// INA219 — I2C bidirectional current / power monitor with a shunt resistor.
// A0/A1 pin levels select one of 16 addresses in the 0x40..0x4F range.
// Register map: 0x00 config, 0x01 shunt voltage (40 µV/LSB), 0x02 bus
// voltage (4 mV/LSB, value << 3), 0x03 power, 0x04 current, 0x05 calibration.

const REG_CONFIG = 0x00;
const REG_SHUNT = 0x01;
const REG_BUS = 0x02;
const REG_POWER = 0x03;
const REG_CURRENT = 0x04;
const REG_CALIBRATION = 0x05;

export class INA219Logic extends I2CProtocol {
    // 16-bit registers: mirror must address by register, not byte stream.
    override i2cMirrorMode = 'reg' as const;
    override i2cRegStride = 2;
    private busVoltage: number;
    private shuntVoltage: number;
    private shuntOhms: number;
    private config = 0x399f;
    private calibration = 4096;
    private a0 = false;
    private a1 = false;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.busVoltage = numericAttr(manifest?.attrs?.busVoltage, 5);
        this.shuntVoltage = numericAttr(manifest?.attrs?.shuntVoltage, 12.5);
        this.shuntOhms = Math.max(0.001, numericAttr(manifest?.attrs?.shuntOhms, 0.1));
        this.calibration = Math.max(1, numericAttr(manifest?.attrs?.calibration, 4096));
        this.state = {
            ...this.state,
            busVoltage: this.busVoltage, shuntVoltage: this.shuntVoltage,
            current: this.current, power: this.power,
        };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        const i2cAddress = this.getI2CAddress();
        super.reset();
        this.busVoltage = numericAttr(this.manifest?.attrs?.busVoltage, 5);
        this.shuntVoltage = numericAttr(this.manifest?.attrs?.shuntVoltage, 12.5);
        this.shuntOhms = Math.max(0.001, numericAttr(this.manifest?.attrs?.shuntOhms, 0.1));
        this.calibration = Math.max(1, numericAttr(this.manifest?.attrs?.calibration, 4096));
        this.config = 0x399f;
        this.a0 = false;
        this.a1 = false;
        this.state = {
            i2cAddress, i2cRxBytes: 0, i2cTxBytes: 0, lastRegister: null, lastWriteData: [], lastReadData: [],
            busVoltage: this.busVoltage, shuntVoltage: this.shuntVoltage,
            current: this.current, power: this.power,
        };
    }

    getI2CAddress(): number {
        // Live strap read OR edge cache (rail straps produce no guest edge;
        // see PCF8574 getI2CAddress).
        const hi = (p: string, cached: boolean) => {
            try { return this.getPinVoltage(p) > 2.5 || cached; } catch { return cached; }
        };
        return (numericAttr(this.manifest?.attrs?.address, 0x40) & 0x7f) | (hi('A1', this.a1) ? 2 : 0) | (hi('A0', this.a0) ? 1 : 0);
    }

    onPinStateChange(pinId: string, isHigh: boolean): void {
        if (pinId === 'A0') this.a0 = isHigh;
        if (pinId === 'A1') this.a1 = isHigh;
    }

    private get currentLsb(): number {
        return 0.04096 / (this.calibration * this.shuntOhms);
    }
    private get powerLsb(): number { return 20 * this.currentLsb; }
    private get current(): number { return this.shuntVoltage / this.shuntOhms; }
    private get power(): number { return this.busVoltage * this.current; }

    private register(reg: number): number {
        switch (reg) {
            case REG_CONFIG: return this.config;
            case REG_SHUNT: return Math.round(this.shuntVoltage / 0.00004) & 0xffff;
            case REG_BUS: return (Math.round(this.busVoltage / 0.004) << 3) & 0xffff;
            case REG_CURRENT: return Math.round(this.current / this.currentLsb) & 0xffff;
            case REG_POWER: return Math.round(this.power / this.powerLsb) & 0xffff;
            case REG_CALIBRATION: return this.calibration;
            default: return 0;
        }
    }

    onI2CWriteRegister(reg: number, data: number[]): void {
        if (data.length < 2) return;
        const value = ((data[0] & 0xff) << 8) | (data[1] & 0xff);
        if (reg === REG_CONFIG) this.config = value;
        else if (reg === REG_CALIBRATION) this.calibration = Math.max(1, value);
        this.setState({ config: this.config, calibration: this.calibration });
    }

    onI2CReadRequest(reg: number, count: number): number[] {
        const out: number[] = [];
        for (let addr = reg & 0xff; out.length < count; addr++) {
            const value = this.register(addr);
            out.push((value >> 8) & 0xff, value & 0xff);
        }
        return out.slice(0, count);
    }

    onEvent(event: any): void {
        if (event?.busVoltage !== undefined) this.busVoltage = numericAttr(event.busVoltage, this.busVoltage);
        if (event?.shuntVoltage !== undefined) this.shuntVoltage = numericAttr(event.shuntVoltage, this.shuntVoltage);
        if (event?.current !== undefined) this.shuntVoltage = numericAttr(event.current, this.current) * this.shuntOhms;
        this.setState({
            busVoltage: this.busVoltage, shuntVoltage: this.shuntVoltage,
            current: this.current, power: this.power,
        });
    }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            busVoltage: Number(this.busVoltage.toFixed(3)),
            shuntVoltage: Number(this.shuntVoltage.toFixed(3)),
            current: Number((this.current * 1000).toFixed(2)),
            power: Number((this.power * 1000).toFixed(2)),
            address: `0x${this.getI2CAddress().toString(16).padStart(2, '0')}`,
        });
    }

    uiState() {
        return { f: { busVoltage: this.busVoltage, current: this.current }, i: {} };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'SCL', 'SDA']);
        if (missing.length) return issue('ina219-wiring', `⚠️ [INA219 ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire power and I2C bus.');
        return null;
    }
}
