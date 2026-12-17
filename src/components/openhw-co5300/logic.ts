import { SPIProtocol } from '../../protocol-handlers/spi-device';
import { cyclesToUs, disconnectedPins, issue, numericAttr } from '../bridge-drive';

// CO5300 — 480x480 AMOLED panel on QSPI (ESP-Mosaico display), modelled
// after the esp-emulator example part (examples/parts/co5300) at the
// fidelity the FE buses need:
//   * Each bus frame opens with a 4-byte opcode word on one data line:
//     [0x02|0x32|0x03, 0x00, command, 0x00]. Parameters/pixels follow in
//     the same or later transfers while CS stays asserted.
//   * Commands: 01h SWRESET, 10h/11h sleep, 28h/29h display off/on,
//     2Ah/2Bh CASET/RASET, 2Ch RAMWR (+3Ch RAMWRC continuation),
//     3Ah COLMOD (RGB565 vs 3-byte), 34h/35h TE off/on, 51h brightness.
//     Params are capped at 4 bytes and applied when the next command
//     opens or CS rises (upstream `finish()`), so a CASET issued in its
//     own CS frame lands before the RAMWR that follows it.
//   * Pixels land in a 0x00RRGGBB framebuffer inside the window, wrapping
//     to the window origin; a pixel cut across transfers is held.
//   * While asleep or display-off the panel is dark (renderRows blacks
//     out) but frame memory keeps taking writes (upstream behaviour).
//   * TE: when TEON and awake, TE pulses high 1 ms per 16.667 ms refresh.
// Reads answer 0x00 (upstream: "Reads are answered with zeros").
// Not modelled (documented boundary): rotation/mirroring (36h), partial
// or idle modes, scrolling, reset-pin timing beyond a plain reset, and
// esp_lcd QSPI quad-line delivery itself — the FE SPI bridge carries one
// MOSI byte stream, so guest QSPI pixel data on D0-D3 needs an engine
// export (see openhw-co5300 manifest note); byte-serial equivalents of
// the upstream frames (onSPIByteReceived / onQspiTransfer) work today.

const OP_WRITE = 0x02;
const OP_WRITE_QUAD = 0x32;
const OP_WRITE_QUAD_ADDR = 0x38;
const OP_READ = 0x03;

const SWRESET = 0x01;
const SLPIN = 0x10;
const SLPOUT = 0x11;
const DISPOFF = 0x28;
const DISPON = 0x29;
const CASET = 0x2a;
const RASET = 0x2b;
const RAMWR = 0x2c;
const TEOFF = 0x34;
const TEON = 0x35;
const COLMOD = 0x3a;
const RAMWRC = 0x3c;
const WRDISBV = 0x51;

const TE_PERIOD_US = 16667;
const TE_HIGH_US = 1000;

export class CO5300Logic extends SPIProtocol {
    readonly width: number;
    readonly height: number;
    private fb: Uint32Array; // 0x00RRGGBB per pixel
    private head: number[] = [];
    private cmd: number | null = null;
    private args: number[] = [];
    private col0 = 0;
    private col1: number;
    private row0 = 0;
    private row1: number;
    private x = 0;
    private y = 0;
    private bpp = 2; // COLMOD: 2 = RGB565, 3 = RGB666/RGB888 bytes
    private part: number[] = [];
    private on = false;
    private asleep = true;
    private brightness = 0xff;
    private teOn = false;
    private teHigh = false;
    private written = 0;
    private lastPixel = 0; // 0x00RRGGBB of the last pixel written
    private lastCommand = 0;
    private dirtyFirst: number | null = null;
    private dirtyLast: number | null = null;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.width = Math.max(1, Math.min(480, Math.round(numericAttr(manifest?.attrs?.width, 480))));
        this.height = Math.max(1, Math.min(480, Math.round(numericAttr(manifest?.attrs?.height, 480))));
        this.col1 = this.width - 1;
        this.row1 = this.height - 1;
        this.fb = new Uint32Array(this.width * this.height);
        // Upstream: the first render draws the whole dark panel.
        this.dirtyFirst = 0;
        this.dirtyLast = this.height - 1;
        this.state = {
            ...this.state,
            width: this.width, height: this.height,
            written: 0, lastCommand: 0, lastPixel565: 0,
            displayOn: false, asleep: true, brightness: this.brightness,
            cursorX: 0, cursorY: 0,
        };
    }

    getCSPinName(): string { return 'CS'; }

    private lit(): boolean { return this.on && !this.asleep; }

    private resetPanel(): void {
        this.fb.fill(0);
        this.head = []; this.cmd = null; this.args = []; this.part = [];
        this.col0 = 0; this.col1 = this.width - 1;
        this.row0 = 0; this.row1 = this.height - 1;
        this.x = 0; this.y = 0; this.bpp = 2;
        this.on = false; this.asleep = true; this.brightness = 0xff; this.teOn = false;
        this.written = 0; this.lastPixel = 0;
        this.dirtyFirst = 0; this.dirtyLast = this.height - 1;
        this.setState({ displayOn: false, asleep: true, brightness: 0xff, written: 0 });
    }

    override onPinStateChange(pinId: string, isHigh: boolean, cycles: number): void {
        super.onPinStateChange(pinId, isHigh, cycles);
        if (pinId === 'RESET' && !isHigh) this.resetPanel();
    }

    override onCSDeassert(_meta: any): void {
        this.endFrame();
        this.setState({
            cursorX: this.x, cursorY: this.y, written: this.written,
            lastPixel: this.lastPixel, lastCommand: this.lastCommand,
            displayOn: this.lit(), asleep: this.asleep, brightness: this.brightness,
        });
    }

    // ── Upstream transfer surface: one QSPI/SPI transfer while CS held ──
    /** Feed one transfer exactly as the upstream part's on_bus sees it. */
    onQspiTransfer(tx: number[], keepActive: boolean): void {
        for (const b of tx) this.feedByte(b & 0xff);
        if (!keepActive) this.endFrame();
    }

    onSPIByteReceived(byte: number): void {
        this.feedByte(byte & 0xff);
    }

    private feedByte(b: number): void {
        if (this.head.length < 4) {
            this.head.push(b);
            if (this.head.length === 4 && (this.head[0] === OP_WRITE || this.head[0] === OP_WRITE_QUAD || this.head[0] === OP_WRITE_QUAD_ADDR || this.head[0] === OP_READ)) {
                this.command(this.head[2]);
            }
            return;
        }
        this.dataByte(b);
    }

    private command(c: number): void {
        this.finish();
        this.cmd = c;
        this.lastCommand = c;
        switch (c) {
            case SWRESET: this.resetPanel(); break;
            case SLPIN: this.asleep = true; break;
            case SLPOUT: this.asleep = false; break;
            case DISPOFF: this.on = false; break;
            case DISPON: this.on = true; break;
            case TEOFF: this.teOn = false; break;
            case TEON: this.teOn = true; break;
            case RAMWR:
                this.x = this.col0; this.y = this.row0; this.part = [];
                break;
            default: break;
        }
        this.setState({ lastCommand: c, displayOn: this.lit(), asleep: this.asleep, brightness: this.brightness });
    }

    private finish(): void {
        const a = this.args;
        this.args = [];
        if (a.length >= 4) {
            const v0 = (a[0] << 8) | a[1];
            const v1 = (a[2] << 8) | a[3];
            if (this.cmd === CASET) { this.col0 = v0; this.col1 = v1; }
            else if (this.cmd === RASET) { this.row0 = v0; this.row1 = v1; }
        }
        if (this.cmd === COLMOD && a.length >= 1) this.bpp = (a[0] & 7) === 5 ? 2 : 3;
        if (this.cmd === WRDISBV && a.length >= 1) this.brightness = a[0] & 0xff;
    }

    private endFrame(): void {
        this.head = [];
        this.finish();
        this.cmd = null;
        this.part = [];
        this.setState({ displayOn: this.lit(), asleep: this.asleep, brightness: this.brightness });
    }

    private dataByte(b: number): void {
        if (this.cmd === RAMWR || this.cmd === RAMWRC) {
            this.part.push(b);
            if (this.part.length >= this.bpp) {
                const p = this.part;
                this.part = [];
                this.pixel(p);
            }
        } else if (this.cmd !== null && this.args.length < 4) {
            this.args.push(b);
        }
    }

    private pixel(p: number[]): void {
        let rgb: number;
        if (this.bpp === 2) {
            const v = ((p[0] & 0xff) << 8) | (p[1] & 0xff);
            const r = (v >> 11) & 0x1f;
            const g = (v >> 5) & 0x3f;
            const bl = v & 0x1f;
            rgb = (((r << 3) | (r >> 2)) << 16) | (((g << 2) | (g >> 4)) << 8) | ((bl << 3) | (bl >> 2));
        } else {
            rgb = (((p[0] ?? 0) & 0xff) << 16) | (((p[1] ?? 0) & 0xff) << 8) | (p[2] ?? 0);
        }
        const x = this.x;
        const y = this.y;
        if (x >= 0 && x < this.width && y >= 0 && y < this.height) {
            const at = y * this.width + x;
            if (this.fb[at] !== rgb) {
                this.fb[at] = rgb;
                this.dirtyFirst = this.dirtyFirst === null ? y : Math.min(this.dirtyFirst, y);
                this.dirtyLast = this.dirtyLast === null ? y : Math.max(this.dirtyLast, y);
            }
            this.lastPixel = rgb;
            this.written++;
        }
        this.x++;
        if (this.x > this.col1) {
            this.x = this.col0;
            this.y = this.y >= this.row1 ? this.row0 : this.y + 1;
        }
        if ((this.written & 511) === 0) {
            this.setState({ cursorX: this.x, cursorY: this.y, written: this.written, lastPixel: this.lastPixel });
        }
    }

    // ── Host surfaces (render/telemetry, mirrors upstream render/state) ──

    getWritten(): number { return this.written; }

    getPixel(x: number, y: number): number {
        if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
        return this.fb[y * this.width + x];
    }

    /** Live 0x00RRGGBB framebuffer (do not mutate). */
    framebufferView(): Uint32Array { return this.fb; }

    /**
     * Upstream `render`: rows changed since the last call as RGBA (dark
     * while asleep/off), or null when nothing changed.
     */
    renderRows(): { firstRow: number; rowCount: number; width: number; height: number; data: Uint8Array } | null {
        if (this.dirtyFirst === null || this.dirtyLast === null) return null;
        const first = this.dirtyFirst;
        const last = this.dirtyLast;
        this.dirtyFirst = null;
        this.dirtyLast = null;
        const lit = this.lit();
        const data = new Uint8Array((last - first + 1) * this.width * 4);
        let o = 0;
        for (let y = first; y <= last; y++) {
            for (let x = 0; x < this.width; x++) {
                const v = lit ? this.fb[y * this.width + x] : 0;
                data[o++] = (v >> 16) & 0xff;
                data[o++] = (v >> 8) & 0xff;
                data[o++] = v & 0xff;
                data[o++] = 0xff;
            }
        }
        return { firstRow: first, rowCount: last - first + 1, width: this.width, height: this.height, data };
    }

    override update(cpuCycles: number): void {
        // TE pin: 1 ms high at the start of each 60 Hz refresh while on.
        const want = this.teOn && !this.asleep && (cyclesToUs(this as any, cpuCycles) % TE_PERIOD_US) < TE_HIGH_US;
        if (want !== this.teHigh) {
            this.teHigh = want;
            try { this.setPinVoltage('TE', want ? 3.3 : 0); } catch { /* pin read never breaks tick */ }
        }
    }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            written: this.written,
            lastCommand: `0x${this.lastCommand.toString(16).padStart(2, '0')}`,
            lastPixel: `0x${this.lastPixel.toString(16).padStart(6, '0')}`,
            displayOn: this.lit(),
            asleep: this.asleep,
            brightness: this.brightness,
            te: this.teOn,
            dirtyRows: this.dirtyFirst === null ? 0 : (this.dirtyLast ?? 0) - this.dirtyFirst + 1,
            resolution: `${this.width}x${this.height}`,
        });
    }

    uiState() {
        return {
            f: { written: this.written, lastCommand: this.lastCommand, brightness: this.brightness },
            i: { displayOn: this.lit() ? 1 : 0, asleep: this.asleep ? 1 : 0 },
        };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'CS', 'SCK', 'D0']);
        if (missing.length) return issue('co5300-wiring', `⚠️ [CO5300 ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire QSPI (CS/SCK/D0-D3), TE, power. On ESP-Mosaico: CS 50, SCK 42, D0-D3 36/51/35/9, TE 43.');
        return null;
    }
}
