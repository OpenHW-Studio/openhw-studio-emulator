import { I2CProtocol } from '../../protocol-handlers/i2c-device';
import { disconnectedPins, issue, numericAttr } from '../bridge-drive';

// SC101IOT — SmartSens DVP camera sensor (ESP-Mosaico camera module),
// modelled after the esp-emulator example part (OV2640-part sibling)
// at the fidelity the FE buses need:
//   * SCCB = I2C at 0x68, 8-bit registers in pages; register F0h picks
//     the page (reads back the page). Full address = page<<8 | reg.
//   * Chip ID page 31h: F7h = DAh, F8h = 4Ah (read-only).
//   * 3100h bit0 = awake/streaming; soft reset 3103h bit0 = 1 clears
//     every register and the page. All other registers store+read back.
//   * Output window page 01h regs 70h-75h (low bytes + high nibbles)
//     inside the 1280x720 array; 79h bit1 = UYVY else YUYV. Window or
//     sleep-invalid => no output mode (format 'none').
//   * Frame delivery boundary (honest split): on the ESP-Mosaico FE
//     board the engine (esp32sim) owns the DVP receiver + synthetic
//     source — camcap2 frames arrive engine-side, not through this
//     component. This model provides the SCCB identity/programming
//     surface the guest driver inits against, the programmed mode, and
//     generateFrame() (eight colour bars in the programmed YUV422
//     order) as the host-side frame source a future DVP bridge would
//     consume. Frames are counted in state (framesSent).
// Reads use the staged ('noreg') mirror: the SCCB pointer+page state
// lives in the write stream, so reads are computed at read time.
// fps is nominal (default 15, settable); register-programmed timing
// is not modelled (upstream part runs the same way).

const PAGE_SEL = 0xf0;
const ARRAY_W = 1280;
const ARRAY_H = 720;
const WIN_X_START = 0x0170;
const WIN_X_END = 0x0171;
const WIN_X_HIGH = 0x0172;
const WIN_Y_START = 0x0173;
const WIN_Y_END = 0x0174;
const WIN_Y_HIGH = 0x0175;
const YUV_ORDER = 0x0179;

// BT.601 limited-range YUV for the eight bars (RGB -> Y,U,V).
const BARS_RGB: Array<[number, number, number]> = [
    [255, 255, 255], [255, 255, 0], [0, 255, 255], [0, 255, 0],
    [255, 0, 255], [255, 0, 0], [0, 0, 255], [0, 0, 0],
];
function rgbToYuv(r: number, g: number, b: number): [number, number, number] {
    const y = 16 + Math.round((65.738 * r + 129.057 * g + 25.064 * b) / 255);
    const u = 128 + Math.round((-37.945 * r - 74.494 * g + 112.439 * b) / 255);
    const v = 128 + Math.round((112.439 * r - 94.154 * g - 18.285 * b) / 255);
    const c = (n: number) => Math.max(0, Math.min(255, n));
    return [c(y), c(u), c(v)];
}

export class SC101IOTLogic extends I2CProtocol {
    override i2cMirrorMode = 'noreg' as const;

    private page = 0;
    private pointer = 0;
    private regs = new Uint8Array(1 << 16);
    private fps = 15;
    private framesSent = 0;
    private shownBytes = 0;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.fps = Math.max(1, Math.min(60, Math.round(numericAttr(manifest?.attrs?.fps, 15))));
        this.state = {
            ...this.state,
            awake: false, format: 'none', width: 0, height: 0,
            fps: this.fps, frames: 0, shown: 0, chipId: 'DA4A',
        };
    }

    override getI2CAddress(): number {
        return numericAttr(this.manifest?.attrs?.address, 0x68) & 0x7f;
    }

    private at(reg: number): number { return ((this.page & 0xff) << 8) | (reg & 0xff); }

    private readReg(reg: number): number {
        if (reg === PAGE_SEL) return this.page;
        const a = this.at(reg);
        if (a === 0x31f7) return 0xda;
        if (a === 0x31f8) return 0x4a;
        return this.regs[a];
    }

    private writeReg(reg: number, value: number): void {
        const v = value & 0xff;
        if (reg === PAGE_SEL) { this.page = v; return; }
        const a = this.at(reg);
        if (a === 0x3103 && (v & 1) !== 0) {
            this.regs.fill(0);
            this.page = 0;
            this.syncState();
            return;
        }
        this.regs[a] = v;
    }

    onI2CWriteRegister(reg: number, data: number[]): void {
        this.pointer = reg & 0xff;
        for (const byte of data) {
            this.writeReg(this.pointer, byte);
            this.pointer = (this.pointer + 1) & 0xff;
        }
        this.syncState();
    }

    onI2CReadRequest(_reg: number, count: number): number[] {
        const out: number[] = [];
        for (let i = 0; i < count; i++) out.push(this.readReg((this.pointer + i) & 0xff));
        return out;
    }

    // ── Programmed output mode (upstream `mode()`) ────────────────────────

    private regAt(full: number): number { return this.regs[full & 0xffff]; }

    mode(): { width: number; height: number; format: string } | null {
        if ((this.regAt(0x3100) & 1) === 0) return null;
        const span = (start: number, end: number, high: number) => {
            const h = this.regAt(high);
            const s = ((h & 0x0f) << 8) | this.regAt(start);
            const e = ((h >> 4) << 8) | this.regAt(end);
            return Math.max(0, e - s);
        };
        const width = span(WIN_X_START, WIN_X_END, WIN_X_HIGH);
        const height = span(WIN_Y_START, WIN_Y_END, WIN_Y_HIGH);
        if (width === 0 || height === 0 || width > ARRAY_W || height > ARRAY_H) return null;
        const format = (this.regAt(YUV_ORDER) & 0x02) !== 0 ? 'UYVY' : 'YUYV';
        return { width, height, format };
    }

    /**
     * One synthetic frame (colour bars) in the programmed YUV422 order,
     * or null while asleep/unprogrammed. Counted in state.frames.
     */
    generateFrame(): Uint8Array | null {
        const m = this.mode();
        if (!m) return null;
        const out = new Uint8Array(m.width * m.height * 2);
        let o = 0;
        for (let y = 0; y < m.height; y++) {
            for (let x = 0; x < m.width; x += 2) {
                const bar = Math.min(7, Math.floor((x / m.width) * 8));
                const bar2 = Math.min(7, Math.floor(((x + 1) / m.width) * 8));
                const [y0, u0, v0] = rgbToYuv(...BARS_RGB[bar]);
                const [y1, u1, v1] = rgbToYuv(...BARS_RGB[bar2]);
                const u = Math.round((u0 + u1) / 2);
                const v = Math.round((v0 + v1) / 2);
                if (m.format === 'UYVY') { out[o++] = u; out[o++] = y0; out[o++] = v; out[o++] = y1; }
                else { out[o++] = y0; out[o++] = u; out[o++] = y1; out[o++] = v; }
            }
        }
        this.framesSent++;
        this.setState({ frames: this.framesSent });
        return out;
    }

    private syncState(): void {
        const m = this.mode();
        this.setState({
            awake: (this.regAt(0x3100) & 1) !== 0,
            format: m ? m.format : 'none',
            width: m ? m.width : 0,
            height: m ? m.height : 0,
            fps: this.fps,
            frames: this.framesSent,
            shown: this.shownBytes,
        });
    }

    onEvent(event: any): void {
        if (!event || typeof event !== 'object') return;
        if (event.type === 'input' && typeof event.value === 'string') {
            const m = /set:fps=(-?[\d.]+)/.exec(event.value);
            if (m) this.fps = Math.max(1, Math.min(60, Math.round(Number(m[1]) || 15)));
            this.syncState();
            return;
        }
        if (event.type === 'set-fps' || event.type === 'SET_ATTR') {
            const v = event.type === 'set-fps' ? event.fps : event.value;
            if (event.type === 'SET_ATTR' && String(event.key || '') !== 'fps') return;
            this.fps = Math.max(1, Math.min(60, Math.round(numericAttr(v, this.fps))));
            this.syncState();
        }
    }

    onCustomTelemetry(): void {
        const m = this.mode();
        this.setCustomTelemetry({
            format: m ? m.format : 'none',
            width: m ? m.width : 0,
            height: m ? m.height : 0,
            fps: this.fps,
            frames: this.framesSent,
            awake: (this.regAt(0x3100) & 1) !== 0,
            page: `0x${this.page.toString(16).padStart(2, '0')}`,
        });
    }

    uiState() {
        const m = this.mode();
        return {
            f: { width: m ? m.width : 0, height: m ? m.height : 0, fps: this.fps, frames: this.framesSent },
            i: { awake: (this.regAt(0x3100) & 1) !== 0 ? 1 : 0 },
        };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'SIOC', 'SIOD']);
        if (missing.length) return issue('sc101iot-wiring', `⚠️ [SC101IOT ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire SCCB (SIOC 1, SIOD 0 on the Mosaico camera slot), DVP PCLK/VSYNC/D0-D7, power.');
        return null;
    }
}
