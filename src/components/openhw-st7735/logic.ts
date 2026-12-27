import { SPIProtocol } from '../../protocol-handlers/spi-device';
import { disconnectedPins, issue, numericAttr } from '../bridge-drive';

// ST7735 — 128x160 SPI TFT controller (RGB565 framebuffer).
// DC selects command (low) vs data (high). CASET (0x2A) / RASET (0x2B)
// define the window; RAMWR (0x2C) streams RGB565 pixels into it. The
// framebuffer is allocated once per instance and mutated in place — no
// per-byte allocation on the SPI hot path.

const CMD_NOP = 0x00;
const CMD_SWRESET = 0x01;
const CMD_SLPIN = 0x10;
const CMD_SLPOUT = 0x11;
const CMD_DISPOFF = 0x28;
const CMD_DISPON = 0x29;
const CMD_CASET = 0x2a;
const CMD_RASET = 0x2b;
const CMD_RAMWR = 0x2c;
const CMD_MADCTL = 0x36;
const CMD_COLMOD = 0x3a;

export class ST7735Logic extends SPIProtocol {
    readonly width: number;
    readonly height: number;
    private framebuffer: Uint16Array;
    private dc = false;
    private command = CMD_NOP;
    private paramsNeeded = 0;
    private paramBytes: number[] = [0, 0, 0, 0];
    private paramIndex = 0;
    private x0 = 0;
    private x1 = 0;
    private y0 = 0;
    private y1 = 0;
    private cursorX = 0;
    private cursorY = 0;
    private pixelByte = 0;
    private pixelHigh = 0;
    private written = 0;
    private lastPixel565 = 0;
    private sleeping = true;
    private displayOn = false;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.width = Math.max(1, numericAttr(manifest?.attrs?.width, 128));
        this.height = Math.max(1, numericAttr(manifest?.attrs?.height, 160));
        const bg = numericAttr(manifest?.attrs?.background, 0) & 0xffff;
        this.framebuffer = new Uint16Array(this.width * this.height);
        if (bg) this.framebuffer.fill(bg);
        this.state = {
            ...this.state,
            cursorX: 0, cursorY: 0, written: 0, lastCommand: 0,
            width: this.width, height: this.height, displayOn: false,
        };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    // Framebuffer back to the constructor blank (attrs.background or black);
    // SPIProtocol private frame state has no reset hook — subclass state here.
    reset(): void {
        super.reset();
        const bg = numericAttr(this.manifest?.attrs?.background, 0) & 0xffff;
        this.framebuffer.fill(bg);
        this.dc = false;
        this.command = CMD_NOP;
        this.paramsNeeded = 0;
        this.paramIndex = 0;
        this.x0 = 0;
        this.x1 = 0;
        this.y0 = 0;
        this.y1 = 0;
        this.cursorX = 0;
        this.cursorY = 0;
        this.pixelByte = 0;
        this.pixelHigh = 0;
        this.written = 0;
        this.lastPixel565 = 0;
        this.sleeping = true;
        this.displayOn = false;
        this.state = {
            ...this.state,
            cursorX: 0, cursorY: 0, written: 0, lastCommand: 0,
            width: this.width, height: this.height, displayOn: false,
        };
    }

    getCSPinName(): string { return 'CS'; }

    onPinStateChange(pinId: string, isHigh: boolean, cycles: number): void {
        super.onPinStateChange(pinId, isHigh, cycles);
        if (pinId === 'DC') this.dc = isHigh;
        if (pinId === 'RESET' && !isHigh) {
            this.command = CMD_NOP; this.paramsNeeded = 0; this.paramIndex = 0;
            this.sleeping = true; this.displayOn = false;
            this.setState({ lastCommand: 0, displayOn: false });
        }
    }

    onCSAssert(): void {
        // Real ST7735 command register persists across CS toggles: drivers
        // (Adafruit) send RAMWR in its own CS frame, then stream pixels in
        // the next CS frame. Resetting command here dropped every pixel
        // burst that followed a CS toggle (Pico sweep: written stayed 0
        // despite correct bytes/DC). Only byte-pair alignment resets.
        super.onCSAssert();
        this.pixelByte = 0;
    }

    private setWindow(axis: 'x' | 'y', value: number): void {
        if (axis === 'x') {
            if (this.paramIndex === 0) this.x0 = value;
            else this.x1 = value;
        } else {
            if (this.paramIndex === 0) this.y0 = value;
            else this.y1 = value;
        }
    }

    private writePixel(low: number): void {
        if (this.cursorY >= this.height || this.cursorX >= this.width) return;
        const index = this.cursorY * this.width + this.cursorX;
        this.framebuffer[index] = (this.pixelHigh << 8) | low;
        this.lastPixel565 = this.framebuffer[index];
        this.written++;
        this.cursorX++;
        if (this.cursorX > this.x1 || this.cursorX >= this.width) {
            this.cursorX = this.x0;
            this.cursorY++;
        }
        if (this.cursorY > this.y1) this.cursorY = this.y0;
        if ((this.written & 511) === 0) this.setState({ cursorX: this.cursorX, cursorY: this.cursorY, written: this.written, lastPixel565: this.lastPixel565 });
    }

    onSPIByteReceived(byte: number): void {
        const b = byte & 0xff;
        // Live DC pin read (ILI9341 pattern): the event-set `dc` field lags
        // tick-drained SPI bytes on Pico (edges replay after the drain in
        // the same tick), which parsed pixel bursts as commands
        // (written stayed 0, lastCommand=0xF8). Pin voltage is published by
        // the same fan-out before the callback, so it is never staler.
        if (this.getPinVoltage('DC') <= 2.5) {
            this.command = b;
            this.paramIndex = 0;
            this.pixelByte = 0;
            switch (b) {
                case CMD_CASET: case CMD_RASET: this.paramsNeeded = 4; break;
                case CMD_MADCTL: case CMD_COLMOD: case CMD_SLPIN: case CMD_SWRESET: this.paramsNeeded = 1; break;
                case CMD_RAMWR:
                    this.paramsNeeded = 0;
                    this.cursorX = this.x0; this.cursorY = this.y0;
                    break;
                default: this.paramsNeeded = 0; break;
            }
            if (b === CMD_SWRESET) { this.sleeping = true; this.displayOn = false; }
            if (b === CMD_SLPOUT) this.sleeping = false;
            if (b === CMD_DISPON) this.displayOn = true;
            if (b === CMD_DISPOFF) this.displayOn = false;
            this.setState({ lastCommand: b, displayOn: this.displayOn });
            return;
        }

        // Data phase: two bytes per RGB565 pixel for RAMWR.
        if (this.command === CMD_RAMWR && !this.sleeping) {
            if (this.pixelByte === 0) this.pixelHigh = b;
            else this.writePixel(b);
            this.pixelByte ^= 1;
            return;
        }
        if (this.paramsNeeded > 0) {
            const idx = this.paramIndex;
            this.paramBytes[idx & 3] = b;
            if (this.command === CMD_CASET) {
                if (idx === 0) this.x0 = b;
                else if (idx === 1) this.x0 = (this.x0 << 8) | b;
                else if (idx === 2) this.x1 = b;
                else if (idx === 3) this.x1 = (this.x1 << 8) | b;
            } else if (this.command === CMD_RASET) {
                if (idx === 0) this.y0 = b;
                else if (idx === 1) this.y0 = (this.y0 << 8) | b;
                else if (idx === 2) this.y1 = b;
                else if (idx === 3) this.y1 = (this.y1 << 8) | b;
            }
            this.paramIndex++;
            if (this.paramIndex >= this.paramsNeeded) {
                this.x0 = Math.min(this.x0, this.width - 1);
                this.x1 = Math.max(this.x0, Math.min(this.x1, this.width - 1));
                this.y0 = Math.min(this.y0, this.height - 1);
                this.y1 = Math.max(this.y0, Math.min(this.y1, this.height - 1));
                this.paramsNeeded = 0;
            }
        }
    }

    onCSDeassert(meta: any): void {
        super.onCSDeassert(meta);
        // Flush the throttled cursor/pixel counters once per transaction.
        this.setState({ cursorX: this.cursorX, cursorY: this.cursorY, written: this.written, lastPixel565: this.lastPixel565 });
    }

    getWritten(): number { return this.written; }
    getCursor(): [number, number] { return [this.cursorX, this.cursorY]; }

    getPixel(x: number, y: number): number {
        if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
        return this.framebuffer[y * this.width + x];
    }

    /** Read-only view of the live framebuffer (do not retain across frames). */
    framebufferView(): Uint16Array { return this.framebuffer; }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            cursorX: this.cursorX, cursorY: this.cursorY, written: this.written,
            lastPixel565: this.lastPixel565,
            lastCommand: `0x${this.command.toString(16).padStart(2, '0')}`,
            displayOn: this.displayOn,
        });
    }

    uiState() {
        return { f: { written: this.written, lastCommand: this.command }, i: { displayOn: this.displayOn ? 1 : 0 } };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'CS', 'DC', 'MOSI', 'SCK']);
        if (missing.length) return issue('st7735-wiring', `⚠️ [ST7735 ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire SPI bus, DC, CS and power.');
        return null;
    }
}
