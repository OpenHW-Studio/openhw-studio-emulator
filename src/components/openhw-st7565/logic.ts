import { BaseComponent } from '../BaseComponent';
import { SPIProtocol } from '../../protocol-handlers/spi-device';
import type { ComponentContext, StepContext } from '../../core/types';
import { disconnectedPins, issue } from '../bridge-drive';

const WIDTH = 128;
const HEIGHT = 64;
const PAGES = 8;
const VRAM_BYTES = WIDTH * PAGES; // 1024

export class St7565Logic extends SPIProtocol {
    private vram = new Uint8Array(VRAM_BYTES);
    private page = 0;
    private col = 0;
    private startLine = 0;
    private displayOn = false;
    private inverted = false;
    private allPixelsOn = false;
    private dcHigh = false;
    private backlight = true;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = {
            ...this.state,
            width: WIDTH,
            height: HEIGHT,
            displayOn: false,
            inverted: false,
            allPixelsOn: false,
            startLine: 0,
            backlight: true,
            vramFillPercent: 0,
            vram: Array.from(this.vram),
        };
    }

    override init(ctx: ComponentContext): void {
        super.init(ctx);
    }

    override reset(): void {
        super.reset();
        this.vram.fill(0);
        this.page = 0;
        this.col = 0;
        this.startLine = 0;
        this.displayOn = false;
        this.inverted = false;
        this.allPixelsOn = false;
        this.dcHigh = false;
        this.backlight = true;
        this.clearMISOQueue();
        this.state = {
            ...this.state,
            width: WIDTH,
            height: HEIGHT,
            displayOn: false,
            inverted: false,
            allPixelsOn: false,
            startLine: 0,
            backlight: true,
            vramFillPercent: 0,
            vram: Array.from(this.vram),
        };
    }

    override destroy(): void {
        this.vram.fill(0);
        super.destroy();
    }

    override capabilities(): string[] {
        return ['spi', 'display'];
    }

    override update(ctxOrCycles: number | StepContext, _wires?: any[], _instances?: BaseComponent[]): void {
        void ctxOrCycles;
    }

    getCSPinName(): string {
        return 'CS';
    }

    private isDataMode(): boolean {
        try {
            if (this.getPin('DC') > 2.5) return true;
        } catch { /* ignore */ }
        return this.dcHigh;
    }

    override onPinStateChange(pinId: string, isHigh: boolean, cpuCycles: number): void {
        const pin = pinId.toUpperCase();
        if (pin === 'DC' || pin === 'A0') {
            this.dcHigh = isHigh;
            return;
        }
        if (pin === 'BL') {
            this.backlight = isHigh;
            this.setState({ backlight: isHigh });
            return;
        }
        if (pin === 'RST' && !isHigh) {
            this.vram.fill(0);
            this.page = 0;
            this.col = 0;
            this.startLine = 0;
            this.displayOn = false;
            this.inverted = false;
            this.allPixelsOn = false;
            this.syncDisplayState();
            return;
        }
        super.onPinStateChange(pinId, isHigh, cpuCycles);
    }

    override onSPIByteReceived(byte: number, _byteIndex: number): void {
        const b = byte & 0xff;
        if (this.isDataMode()) {
            if (this.page < PAGES && this.col < WIDTH) {
                this.vram[this.page * WIDTH + this.col] = b;
                this.col = Math.min(WIDTH - 1, this.col + 1);
                this.syncDisplayState();
            }
            return;
        }

        if (b === 0xae) {
            this.displayOn = false;
            this.syncDisplayState();
        } else if (b === 0xaf) {
            this.displayOn = true;
            this.syncDisplayState();
        } else if (b === 0xa6) {
            this.inverted = false;
            this.syncDisplayState();
        } else if (b === 0xa7) {
            this.inverted = true;
            this.syncDisplayState();
        } else if (b === 0xa4) {
            this.allPixelsOn = false;
            this.syncDisplayState();
        } else if (b === 0xa5) {
            this.allPixelsOn = true;
            this.syncDisplayState();
        } else if (b >= 0xb0 && b <= 0xb7) {
            this.page = b & 0x07;
        } else if (b >= 0x10 && b <= 0x1f) {
            this.col = ((b & 0x0f) << 4) | (this.col & 0x0f);
            if (this.col >= WIDTH) this.col = WIDTH - 1;
        } else if (b >= 0x00 && b <= 0x0f) {
            this.col = (this.col & 0xf0) | (b & 0x0f);
            if (this.col >= WIDTH) this.col = WIDTH - 1;
        } else if (b >= 0x40 && b <= 0x7f) {
            this.startLine = b & 0x3f;
        }
    }

    private computeFillPercent(): number {
        let lit = 0;
        for (let i = 0; i < VRAM_BYTES; i++) {
            let v = this.vram[i];
            while (v) {
                lit += v & 1;
                v >>= 1;
            }
        }
        return Number(((lit / (WIDTH * HEIGHT)) * 100).toFixed(2));
    }

    private syncDisplayState(): void {
        const vramFillPercent = this.computeFillPercent();
        this.setState({
            width: WIDTH,
            height: HEIGHT,
            displayOn: this.displayOn,
            inverted: this.inverted,
            allPixelsOn: this.allPixelsOn,
            startLine: this.startLine,
            backlight: this.backlight,
            vramFillPercent,
            vram: Array.from(this.vram),
        });
    }

    getSyncState() {
        return {
            vram: Array.from(this.vram),
            vramFillPercent: this.computeFillPercent(),
            displayOn: this.displayOn,
            inverted: this.inverted,
            allPixelsOn: this.allPixelsOn,
            startLine: this.startLine,
            backlight: this.backlight,
            width: WIDTH,
            height: HEIGHT,
        };
    }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            resolution: '128x64 mono',
            displayOn: this.displayOn,
            vramFillPercent: this.computeFillPercent(),
        });
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'SCK', 'MOSI', 'CS', 'DC']);
        if (missing.length) {
            return issue(
                'st7565-wiring',
                `⚠️ [ST7565 ${component.id}] Disconnected pins: ${missing.join(', ')}.`,
                component.id,
                'Wire VCC, GND, SCK, MOSI, CS, and DC.',
            );
        }
        return null;
    }
}

export { St7565Logic as Logic };

