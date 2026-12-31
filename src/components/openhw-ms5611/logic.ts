import { I2CProtocol } from '../../protocol-handlers/i2c-device';
import { disconnectedPins, issue, numericAttr } from '../bridge-drive';

// MS5611 — I2C/SPI barometric pressure + temperature sensor (TE Connectivity
// MEAS MS5611-01BA datasheet). I2C address 0x77 (CSB low) / 0x76 (CSB high).
//
// Command protocol (single-byte commands, no register map):
//   0x1E RESET
//   0x40|(OSR<<1) start D1 (pressure) conversion, OSR 0..3 (256..4096)
//   0x50|(OSR<<1) start D2 (temperature) conversion
//   0x00 ADC read (3 bytes, big-endian) of the last conversion
//   0xA0..0xAE PROM words 0..7 (2 bytes, big-endian): word0 = address/
//        factory, words1..6 = C1..C6 calibration, word7 = CRC (0 here)
//
// Compensation (datasheet float form):
//   dT = D2 - C5*256;  TEMP = 2000 + dT*C6/2^23
//   OFF = C2*2^16 + C6*dT/2^7;  SENS = C1*2^15 + C3*dT/2^8
//   (second-order terms apply only below 20.00 °C; TEMP=2000 exactly at
//   dT=0, so they vanish for the modelled default state)
//   P = ((D1*SENS/2^21) - OFF) / 2^15   [Pa]
//
// Synthetic PROM trims (same precedent as BMP180 magic calibration):
// C1=32768, C2=40000, C3=10000, C4=0, C5=30000, C6=20000. The modelled
// state (pressure attr Pa, temperature fixed at the dT=0 point by
// construction: D2 = C5*256) inverts the float form to synthesize D1:
//   D1 = round((P*2^15 + OFF) * 2^21 / SENS)
// Default P=100000 Pa lands on the exact integer D1=11520000; temperature
// reads back 2000 (20.00 °C) exactly. Quantization: 1 LSB of D1 ≈ 0.014 Pa.

const CMD_RESET = 0x1e;
const CMD_ADC = 0x00;

const C1 = 32768;
const C2 = 40000;
const C3 = 10000;
const C4 = 0;
const C5 = 30000;
const C6 = 20000;
const PROM = [0x0000, C1, C2, C3, C4, C5, C6, 0x0000];

export class MS5611Logic extends I2CProtocol {
    private pressure: number; // Pa
    private lastChannel: 'D1' | 'D2' = 'D1';
    private converted = false;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.pressure = numericAttr(manifest?.attrs?.pressure, 100000);
        this.state = {
            ...this.state,
            pressure: this.pressure,
            temperature: 20.0,
            lastChannel: 'D1',
        };
    }

    override getI2CAddress(): number {
        // CSB high selects 0x76; CSB low (or floating) selects 0x77.
        try {
            if (this.getPinVoltage('CSB') > 2.5) return 0x76;
        } catch { /* pin read never breaks addressing */ }
        return numericAttr(this.manifest?.attrs?.address, 0x77) & 0x7f;
    }

    private adcD1(): number {
        const sens = C1 * 32768; // dT = 0
        const off = C2 * 65536;
        const d1 = Math.round(((this.pressure * 32768 + off) * 2097152) / sens);
        return Math.max(0, Math.min(0xffffff, d1));
    }

    private adcD2(): number {
        return C5 * 256; // dT = 0 → TEMP = 2000 (20.00 °C)
    }

    /** Datasheet float compensation from raw ADC words (exported for tests). */
    static compensate(d1: number, d2: number) {
        const dT = d2 - C5 * 256;
        let temp = 2000 + (dT * C6) / 8388608;
        let off = C2 * 65536 + (C6 * dT) / 128;
        let sens = C1 * 32768 + (C3 * dT) / 256;
        if (temp < 2000) {
            const t2 = (dT * dT) / 2147483648;
            const off2 = (5 * (temp - 2000) * (temp - 2000)) / 2;
            const sens2 = (5 * (temp - 2000) * (temp - 2000)) / 4;
            temp -= t2;
            off -= off2;
            sens -= sens2;
        }
        const pressure = ((d1 * sens / 2097152) - off) / 32768;
        return { temperatureC: temp / 100, pressurePa: pressure, dT };
    }

    onI2CWriteRegister(reg: number, data: number[]): void {
        if (data.length > 0) return; // command protocol: single byte only
        const cmd = reg & 0xff;
        if (cmd === CMD_RESET) {
            this.lastChannel = 'D1';
            this.converted = false;
            this.setState({ lastChannel: 'D1' });
        } else if ((cmd & 0xf8) === 0x40 || (cmd & 0xf8) === 0x48) {
            this.lastChannel = 'D1';
            this.converted = true;
            this.setState({ lastChannel: 'D1' });
        } else if ((cmd & 0xf8) === 0x50 || (cmd & 0xf8) === 0x58) {
            this.lastChannel = 'D2';
            this.converted = true;
            this.setState({ lastChannel: 'D2' });
        } else if (cmd === CMD_ADC) {
            // Pointer write for the ADC read that follows; handled in reads.
        }
        // PROM addresses (0xA0..0xAE) are read pointers: nothing to commit.
    }

    onI2CReadRequest(reg: number, count: number): number[] {
        const out: number[] = [];
        if (reg >= 0xa0 && reg <= 0xae) {
            // PROM word read: 2 bytes big-endian from the addressed word.
            const wordIdx = Math.min(7, Math.floor((reg - 0xa0) / 2));
            const word = PROM[wordIdx] & 0xffff;
            const bytes = [(word >> 8) & 0xff, word & 0xff];
            for (let i = 0; i < count; i++) out.push(bytes[i] ?? 0x00);
            return out;
        }
        // ADC read of the last conversion (reg 0 from the 0x00 pointer).
        const adc = this.lastChannel === 'D1' ? this.adcD1() : this.adcD2();
        const bytes = [(adc >> 16) & 0xff, (adc >> 8) & 0xff, adc & 0xff];
        for (let i = 0; i < count; i++) out.push(bytes[i] ?? 0x00);
        return out;
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        const i2cAddress = this.getI2CAddress();
        super.reset();
        this.pressure = numericAttr(this.manifest?.attrs?.pressure, 100000);
        this.lastChannel = 'D1';
        this.converted = false;
        this.state = {
            i2cAddress, i2cRxBytes: 0, i2cTxBytes: 0, lastRegister: null, lastWriteData: [], lastReadData: [],
            pressure: this.pressure, temperature: 20.0, lastChannel: 'D1',
        };
    }

    onEvent(event: any): void {
        if (event?.type === 'pressure-change' || event?.pressure !== undefined) {
            this.pressure = Math.max(30000, Math.min(120000, numericAttr(event.pressure ?? event.value, this.pressure)));
            this.setState({ pressure: this.pressure });
        }
    }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            pressure: Number(this.pressure.toFixed(2)),
            temperature: 20.0,
            lastChannel: this.lastChannel,
        });
    }

    uiState() {
        return {
            f: { pressure: this.pressure, temperature: 20.0 },
            i: { converted: this.converted ? 1 : 0 },
        };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'SCL', 'SDA']);
        if (missing.length) return issue('ms5611-wiring', `⚠️ [MS5611 ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire power and I2C bus.');
        return null;
    }
}
