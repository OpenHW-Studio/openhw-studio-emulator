import { I2CProtocol } from '../../protocol-handlers/i2c-device';
import { cyclesToUs, disconnectedPins, issue, numericAttr } from '../bridge-drive';

// BMI270 — 6-axis IMU on I2C (ESP-Mosaico at 0x69, SDO high), modelled
// after the esp-emulator example part at register level:
//   * Chip ID reg 00h = 24h; STATUS 03h data-ready bits always set
//     (C0h); DATA 0Ch..17h accel+gyro LE16 scaled to the firmware-chosen
//     ranges (ACC_RANGE 41h: 2<<n g; GYR_RANGE 43h: 2000>>n dps);
//     SENSORTIME 18h 24-bit ticks (39.062 us); INTERNAL_STATUS 21h = 1
//     once the config file upload completes (INIT_CTRL 59h bit0 set).
//   * Soft reset: CMD 7Eh = B6h restores power-on defaults
//     (ACC_CONF A8h, ACC_RANGE 02h = ±8 g, GYR_CONF A9h, PWR_CONF 03h).
//   * Config-file bursts to INIT_DATA 5Eh are swallowed in place (the
//     register pointer does not advance past 5Eh, bytes are not kept).
//   * Other registers read back what was written.
// Motion injection mirrors upstream on_input: {type:'tilt', x, y}
// (degrees; tilt:180 flat face-down), {type:'flat'}, {type:'shake'}
// (0.5 s, 2.5 g at 10 Hz mostly on X), {type:'imu-set', ax..gz};
// upstream strings accepted via {type:'input', value:'tilt:60,0'} etc.
// FIFO/feature registers are not modelled (upstream boundary too).

const CHIP_ID = 0x00;
const STATUS = 0x03;
const DATA = 0x0c;
const SENSORTIME = 0x18;
const INTERNAL_STATUS = 0x21;
const ACC_CONF = 0x40;
const ACC_RANGE = 0x41;
const GYR_CONF = 0x42;
const GYR_RANGE = 0x43;
const INIT_CTRL = 0x59;
const INIT_DATA = 0x5e;
const PWR_CONF = 0x7c;
const CMD = 0x7e;

const ID_BMI270 = 0x24;
const DRDY = 0xc0;
const INIT_OK = 0x01;
const SENSORTIME_NS = 39062;
const SHAKE_US = 500000;
const SHAKE_G = 2.5;
const SHAKE_HZ = 10;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export class BMI270Logic extends I2CProtocol {
    private regs = new Uint8Array(256);
    private accel: [number, number, number] = [0, 0, 1];
    private gyro: [number, number, number] = [0, 0, 0];
    private shakeUntilUs = 0;
    private nowUs = 0;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.accel = [
            numericAttr(manifest?.attrs?.accelX, 0),
            numericAttr(manifest?.attrs?.accelY, 0),
            numericAttr(manifest?.attrs?.accelZ, 1),
        ];
        this.gyro = [
            numericAttr(manifest?.attrs?.gyroX, 0),
            numericAttr(manifest?.attrs?.gyroY, 0),
            numericAttr(manifest?.attrs?.gyroZ, 0),
        ];
        this.powerOn();
        this.state = {
            ...this.state,
            ax: this.accel[0], ay: this.accel[1], az: this.accel[2],
            gx: this.gyro[0], gy: this.gyro[1], gz: this.gyro[2],
            configured: false,
        };
    }

    override getI2CAddress(): number {
        let addr = numericAttr(this.manifest?.attrs?.address, 0x68) & 0x7f;
        try {
            if (this.getPinVoltage('SDO') > 2.5) addr = 0x69;
        } catch { /* pin read never breaks addressing */ }
        return addr;
    }

    private powerOn(): void {
        this.regs.fill(0);
        this.regs[CHIP_ID] = ID_BMI270;
        this.regs[ACC_CONF] = 0xa8;
        this.regs[ACC_RANGE] = 0x02;
        this.regs[GYR_CONF] = 0xa9;
        this.regs[PWR_CONF] = 0x03;
    }

    private writeReg(reg: number, value: number): void {
        const v = value & 0xff;
        if (reg === CMD && v === 0xb6) { this.powerOn(); return; }
        if (reg === CHIP_ID || reg === STATUS || reg === INTERNAL_STATUS || reg === CMD || reg === INIT_DATA) return;
        if (reg === INIT_CTRL) {
            this.regs[INIT_CTRL] = v;
            this.regs[INTERNAL_STATUS] = (v & 1) !== 0 ? INIT_OK : 0;
            this.setState({ configured: this.regs[INTERNAL_STATUS] === INIT_OK });
            return;
        }
        this.regs[reg] = v;
    }

    onI2CWriteRegister(reg: number, data: number[]): void {
        let ptr = reg & 0xff;
        for (const byte of data) {
            this.writeReg(ptr, byte);
            if (ptr !== INIT_DATA) ptr = (ptr + 1) & 0xff;
        }
    }

    private accelNow(): [number, number, number] {
        const a: [number, number, number] = [...this.accel] as any;
        if (this.nowUs < this.shakeUntilUs) {
            const t = (this.shakeUntilUs - this.nowUs) / 1e6;
            const swing = SHAKE_G * Math.sin(2 * Math.PI * SHAKE_HZ * t);
            a[0] += swing;
            a[1] += swing * 0.6;
        }
        return a;
    }

    private measure(): void {
        const gRange = 2 << (this.regs[ACC_RANGE] & 3);
        const dpsRange = 2000 / (1 << Math.min(4, this.regs[GYR_RANGE] & 7));
        const code = (v: number, range: number) => Math.round(clamp((v / range) * 32768, -32768, 32767)) & 0xffff;
        const words = [
            ...this.accelNow().map((g) => code(g, gRange)),
            ...this.gyro.map((d) => code(d, dpsRange)),
        ];
        words.forEach((w, i) => {
            this.regs[DATA + 2 * i] = w & 0xff;
            this.regs[DATA + 2 * i + 1] = (w >> 8) & 0xff;
        });
        const ticks = Math.floor((this.nowUs * 1000) / SENSORTIME_NS) & 0xffffff;
        this.regs[SENSORTIME] = ticks & 0xff;
        this.regs[SENSORTIME + 1] = (ticks >> 8) & 0xff;
        this.regs[SENSORTIME + 2] = (ticks >> 16) & 0xff;
        this.regs[STATUS] = DRDY;
    }

    onI2CReadRequest(reg: number, count: number): number[] {
        this.measure();
        const out: number[] = [];
        for (let i = 0; i < count; i++) out.push(this.regs[(reg + i) & 0xff]);
        return out;
    }

    // ── Motion injection ──────────────────────────────────────────────────

    private setAxis(kind: 'a' | 'g', axis: string, value: number): void {
        const i = axis === 'x' ? 0 : axis === 'y' ? 1 : axis === 'z' ? 2 : -1;
        if (i < 0 || !Number.isFinite(value)) return;
        const r = Math.round(value * 1e4) / 1e4;
        if (kind === 'a') this.accel[i] = clamp(r, -16, 16);
        else this.gyro[i] = clamp(r, -2000, 2000);
        this.measure();
        this.setState({
            ax: this.accel[0], ay: this.accel[1], az: this.accel[2],
            gx: this.gyro[0], gy: this.gyro[1], gz: this.gyro[2],
        });
    }

    tilt(xDeg: number, yDeg: number): void {
        if (!Number.isFinite(xDeg) || !Number.isFinite(yDeg)) return;
        const x = clamp(xDeg, -180, 180) * (Math.PI / 180);
        const y = clamp(yDeg, -90, 90) * (Math.PI / 180);
        this.accel = [Math.sin(x) * Math.cos(y), Math.sin(y), Math.cos(x) * Math.cos(y)];
        this.measure();
        this.setState({ ax: this.accel[0], ay: this.accel[1], az: this.accel[2] });
    }

    onEvent(event: any): void {
        if (!event || typeof event !== 'object') return;
        if (event.type === 'input' && typeof event.value === 'string') {
            const v = event.value.trim();
            if (v === 'flat') { this.accel = [0, 0, 1]; this.measure(); this.setState({ ax: 0, ay: 0, az: 1 }); return; }
            if (v === 'shake') { this.shakeUntilUs = this.nowUs + SHAKE_US; this.measure(); return; }
            const tm = /^tilt:(-?[\d.]+),(-?[\d.]+)$/.exec(v);
            if (tm) { this.tilt(Number(tm[1]), Number(tm[2])); return; }
            const sm = /^set:([ag])([xyz])=(-?[\d.eE+-]+)$/.exec(v);
            if (sm) this.setAxis(sm[1] as 'a' | 'g', sm[2], Number(sm[3]));
            return;
        }
        switch (event.type) {
            case 'tilt':
                this.tilt(Number(event.x) || 0, Number(event.y) || 0);
                break;
            case 'flat':
                this.accel = [0, 0, 1];
                this.measure();
                this.setState({ ax: 0, ay: 0, az: 1 });
                break;
            case 'shake':
                this.shakeUntilUs = this.nowUs + SHAKE_US;
                this.measure();
                break;
            case 'imu-set': {
                const keys: Array<[string, 'a' | 'g', number]> = [
                    ['ax', 'a', 0], ['ay', 'a', 1], ['az', 'a', 2],
                    ['gx', 'g', 0], ['gy', 'g', 1], ['gz', 'g', 2],
                ];
                for (const [k, kind, i] of keys) {
                    if (event[k] !== undefined) this.setAxis(kind, 'xyz'[i], Number(event[k]));
                }
                break;
            }
            case 'accel-change':
                this.setAxis('a', 'x', Number(event.x)); this.setAxis('a', 'y', Number(event.y)); this.setAxis('a', 'z', Number(event.z));
                break;
            case 'gyro-change':
                this.setAxis('g', 'x', Number(event.x)); this.setAxis('g', 'y', Number(event.y)); this.setAxis('g', 'z', Number(event.z));
                break;
            case 'SET_ATTR': {
                const key = String(event.key || '');
                const val = parseFloat(event.value ?? event.val ?? 'NaN');
                const map: Record<string, [string, string]> = {
                    accelX: ['a', 'x'], accelY: ['a', 'y'], accelZ: ['a', 'z'],
                    gyroX: ['g', 'x'], gyroY: ['g', 'y'], gyroZ: ['g', 'z'],
                };
                const m = map[key];
                if (m) this.setAxis(m[0] as 'a' | 'g', m[1], val);
                else if (key === 'tiltX' || key === 'tiltY') {
                    this.tilt(key === 'tiltX' ? val : Number(this.manifest?.attrs?.tiltX ?? 0) || 0,
                              key === 'tiltY' ? val : Number(this.manifest?.attrs?.tiltY ?? 0) || 0);
                }
                break;
            }
            default:
                break;
        }
    }

    update(cpuCycles: number): void {
        // Runner simulated time when present (esp32 cycles are 240 MHz);
        // cyclesToUs fallback (16 MHz) for unit tests on AVR-scale cycles.
        try {
            const ms = Number((this as any)._runner?.getSimulatedTimeMs?.());
            this.nowUs = Number.isFinite(ms) && ms >= 0 ? ms * 1000 : cyclesToUs(this as any, cpuCycles);
        } catch {
            this.nowUs = cyclesToUs(this as any, cpuCycles);
        }
    }

    onCustomTelemetry(): void {
        const a = this.accelNow();
        this.setCustomTelemetry({
            ax: Number(a[0].toFixed(3)), ay: Number(a[1].toFixed(3)), az: Number(a[2].toFixed(3)),
            gx: Number(this.gyro[0].toFixed(1)), gy: Number(this.gyro[1].toFixed(1)), gz: Number(this.gyro[2].toFixed(1)),
            shaking: this.nowUs < this.shakeUntilUs,
            configured: this.regs[INTERNAL_STATUS] === INIT_OK,
        });
    }

    uiState() {
        return {
            f: { ax: this.accel[0], ay: this.accel[1], az: this.accel[2] },
            i: { configured: this.regs[INTERNAL_STATUS] === INIT_OK ? 1 : 0 },
        };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'SCL', 'SDA']);
        if (missing.length) return issue('bmi270-wiring', `⚠️ [BMI270 ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire I2C (SCL 3, SDA 56 on ESP-Mosaico, addr 0x69 with SDO high), power.');
        return null;
    }
}
