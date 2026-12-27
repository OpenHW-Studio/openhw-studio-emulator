import { I2CProtocol } from '../../protocol-handlers/i2c-device';
import { cyclesToUs, disconnectedPins, issue, numericAttr } from '../bridge-drive';

// CST9220 — capacitive touch controller on I2C (ESP-Mosaico panel),
// modelled after the esp-emulator example part at register level:
//   * 7-bit address 0x5A (attrs.address overrides).
//   * 16-bit register addressing: a write starts [regHi, regLo, ...];
//     reads return the addressed register's bytes, zero-padded.
//     D000h touch report (1 finger, 12-bit coords, ACK byte 0xAB):
//       down:    [06, x>>4, y>>4, (x&F)<<4|(y&F), 10, 01, AB]
//       release: [00, 00, 00, 00, 00, 01, AB]  (reported once; the
//                driver acknowledges by writing ABh after the address)
//       idle:    all zero
//     D1F8h resolution 480x480 LE16, D1FCh check code 12 34 56 78,
//     D204h project/chip IDs 6854h/9220h LE16 (+[1,0],[0,0]).
//   * INT pin: low pulse 2 ms per new report, repeated every 16 ms
//     while a finger stays down (upstream poll behaviour).
//   * Presses last at least 50 ms of component time; a tap holds 120 ms.
// Touch injection mirrors the ili9341-touch sibling: onEvent
// {type:'touch-down'|'touch', x, y}, {type:'touch-move', x, y},
// {type:'touch-up'}, {type:'tap', x, y}; upstream control strings
// ("down:X,Y", "tap:X,Y", "move:X,Y", "up") also accepted via
// {type:'input', value}. setTouchPoint(x, y, down) is the direct API.
// Reads use the staged ('noreg') mirror: 16-bit registers cannot be a
// byte regfile (pointer is the high byte), so reads are computed from
// the last addressed register at read time.

const REG_REPORT = 0xd000;
const REG_RESOLUTION = 0xd1f8;
const REG_CHECKCODE = 0xd1fc;
const REG_PROJECT = 0xd204;
const ACK = 0xab;
const INT_LOW_US = 2000;
const REPORT_US = 16000;
const TAP_US = 120000;
const MIN_PRESS_US = 50000;

export class CST9220Logic extends I2CProtocol {
    override i2cMirrorMode = 'noreg' as const;

    private reg16 = REG_REPORT;
    private point: { x: number; y: number } | null = null;
    private released = false;
    private releaseRead = false;
    private notify = false;
    private downAtUs: number | null = null;
    private holdUs: number | null = null;
    private lastIntUs = 0;
    private intLowUntilUs: number | null = null;
    private reports = 0;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = {
            ...this.state,
            touched: false, touchX: 0, touchY: 0, reports: 0,
        };
    }

    override getI2CAddress(): number {
        return numericAttr(this.manifest?.attrs?.address, 0x5a) & 0x7f;
    }

    // ── Touch injection (page/UI + e2e interact surface) ──────────────────

    setTouchPoint(x: number, y: number, down: boolean): void {
        if (down) this.fingerDown(x, y, null);
        else this.liftSoon();
        this.syncState();
    }

    private fingerDown(x: number, y: number, holdUs: number | null): void {
        const nx = Math.max(0, Math.min(479, Math.round(Number(x) || 0)));
        const ny = Math.max(0, Math.min(479, Math.round(Number(y) || 0)));
        this.point = { x: nx, y: ny };
        this.downAtUs = null;
        this.holdUs = holdUs;
        this.notify = true;
    }

    private liftSoon(): void {
        // Upstream: `poll` lets go, no sooner than the shortest press.
        if (this.point) this.holdUs = this.holdUs === null ? MIN_PRESS_US : Math.min(this.holdUs, MIN_PRESS_US);
    }

    private lift(): void {
        this.point = null;
        this.holdUs = null;
        this.downAtUs = null;
        this.released = true;
        this.notify = true;
    }

    private reportBytes(): number[] {
        if (this.point) {
            const { x, y } = this.point;
            return [0x06, (x >> 4) & 0xff, (y >> 4) & 0xff, (((x & 0xf) << 4) | (y & 0xf)) & 0xff, 0x10, 0x01, ACK];
        }
        if (this.released) return [0, 0, 0, 0, 0, 1, ACK];
        return [];
    }

    private readReg(reg: number): number[] {
        switch (reg) {
            case REG_REPORT: return this.reportBytes();
            case REG_RESOLUTION: return [0xe0, 0x01, 0xe0, 0x01]; // 480, 480 LE16
            case REG_CHECKCODE: return [0x12, 0x34, 0x56, 0x78];
            case REG_PROJECT: return [0x54, 0x68, 0x20, 0x92, 0x01, 0x00, 0x00, 0x00];
            default: return [];
        }
    }

    // ── I2CProtocol hooks ─────────────────────────────────────────────────

    onI2CWriteRegister(reg: number, data: number[]): void {
        // First byte is the high address byte, second the low byte; any
        // third byte after D000h is the report acknowledge (ABh).
        if (data.length < 1) { this.reg16 = (reg << 8) | (this.reg16 & 0xff); return; }
        this.reg16 = ((reg & 0xff) << 8) | (data[0] & 0xff);
        if (this.reg16 === REG_REPORT && data[1] === ACK && this.releaseRead) {
            this.released = false;
            this.releaseRead = false;
        }
        this.syncState();
    }

    onI2CReadRequest(_reg: number, count: number): number[] {
        const data = this.readReg(this.reg16).slice();
        if (this.reg16 === REG_REPORT && this.released && !this.point) this.releaseRead = true;
        if (data.length >= count) return data.slice(0, count);
        while (data.length < count) data.push(0);
        return data;
    }

    private syncState(): void {
        this.setState({
            touched: !!this.point,
            touchX: this.point ? this.point.x : 0,
            touchY: this.point ? this.point.y : 0,
        });
    }

    // ── Lifecycle / events ────────────────────────────────────────────────

    onEvent(event: any): void {
        if (!event || typeof event !== 'object') return;
        const parseXY = (s: string) => {
            const m = /(-?\d+)\s*,\s*(-?\d+)/.exec(s);
            return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
        };
        if (event.type === 'input' && typeof event.value === 'string') {
            const v = event.value.trim();
            const [kind, at] = v.split(':', 2);
            const p = at ? parseXY(at) : null;
            if ((kind === 'down' || kind === 'tap') && p) {
                this.fingerDown(p.x, p.y, kind === 'tap' ? TAP_US : null);
            } else if (kind === 'move' && p && this.point) {
                this.point = { x: Math.max(0, Math.min(479, p.x)), y: Math.max(0, Math.min(479, p.y)) };
                this.notify = true;
            } else if (kind === 'up') {
                this.liftSoon();
            }
            this.syncState();
            return;
        }
        switch (event.type) {
            case 'touch-down': case 'touch': case 'down':
                this.fingerDown(Number(event.x) || 0, Number(event.y) || 0, null);
                break;
            case 'tap':
                this.fingerDown(Number(event.x) || 0, Number(event.y) || 0, TAP_US);
                break;
            case 'touch-move': case 'move':
                if (this.point) {
                    this.point = {
                        x: Math.max(0, Math.min(479, Math.round(Number(event.x) || 0))),
                        y: Math.max(0, Math.min(479, Math.round(Number(event.y) || 0))),
                    };
                    this.notify = true;
                }
                break;
            case 'touch-up': case 'touch_release': case 'touch-release': case 'up':
                this.liftSoon();
                break;
            default:
                return;
        }
        this.syncState();
    }

    /** Runner simulated time when present (esp32 cycles are 240 MHz, not
     *  the 16 MHz cyclesToUs default); cycles fallback for unit tests. */
    private nowUs(cpuCycles: number): number {
        try {
            const ms = Number((this as any)._runner?.getSimulatedTimeMs?.());
            if (Number.isFinite(ms) && ms >= 0) return ms * 1000;
        } catch { /* fall through */ }
        return cyclesToUs(this as any, cpuCycles);
    }

    update(cpuCycles: number): void {
        const nowUs = this.nowUs(cpuCycles);
        if (this.point) {
            if (this.downAtUs === null) this.downAtUs = nowUs;
            if (this.holdUs !== null && nowUs - this.downAtUs >= this.holdUs) {
                this.lift();
                this.syncState();
            }
        }
        // INT: pulse low 2 ms per report; repeat while held.
        if (this.intLowUntilUs !== null && nowUs >= this.intLowUntilUs) {
            this.intLowUntilUs = null;
            try { this.setPinVoltage('INT', 3.3); } catch { /* ignore */ }
        }
        const held = !!this.point && nowUs >= this.lastIntUs + REPORT_US;
        if ((this.notify || held) && this.intLowUntilUs === null) {
            this.notify = false;
            this.lastIntUs = nowUs;
            this.intLowUntilUs = nowUs + INT_LOW_US;
            this.reports++;
            try { this.setPinVoltage('INT', 0); } catch { /* ignore */ }
            this.setState({ reports: this.reports });
        }
    }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            touched: !!this.point,
            x: this.point ? this.point.x : 0,
            y: this.point ? this.point.y : 0,
            released: this.released,
            reports: this.reports,
            register: `0x${this.reg16.toString(16).padStart(4, '0')}`,
        });
    }

    uiState() {
        return {
            f: { x: this.point ? this.point.x : 0, y: this.point ? this.point.y : 0 },
            i: { touched: this.point ? 1 : 0 },
        };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'SCL', 'SDA']);
        if (missing.length) return issue('cst9220-wiring', `⚠️ [CST9220 ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire I2C (SCL 3, SDA 56 on ESP-Mosaico), INT 6, power.');
        return null;
    }
}
