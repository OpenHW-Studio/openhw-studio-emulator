import { BaseComponent } from '../BaseComponent';
import type { StepContext } from '../../core/types';

export class ILI9341TouchLogic extends BaseComponent {
    private dcHigh = false;
    private csHigh = true;
    private currentCommand = 0;

    // Windowing 
    private colStart = 0;
    private colEnd = 239;
    private rowStart = 0;
    private rowEnd = 319;
    private currentX = 0;
    private currentY = 0;

    // Private parameter buffering
    private params: number[] = [];

    // 16-bit color buffering
    private secondByte = false;
    private firstByteValue = 0;

    // FULL VRAM BUFFER (240 * 320 * 3 bytes for RGB)
    private vram = new Uint8Array(typeof SharedArrayBuffer !== 'undefined' ? new SharedArrayBuffer(240 * 320 * 3) : 240 * 320 * 3);
    private vramDirty = false;
    private lastSync = 0;
    private lastSyncCycles = 0; // cycle-based throttle (no Date.now in tick)
    private powerOn = true;
    private writeCount = 0;
    private madctl = 0x48;

    // FT6206 Touch State (I2C Address 0x38)
    private isTouched = false;
    private touchX = 0;
    private touchY = 0;
    private i2cAddress = 0x38;
    private isAddressed = false;
    private i2cRegister = 0;
    private awaitingRegister = true;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = { buffer: this.vram, powerOn: true, t: 0 };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    // VRAM cleared to blank off-state (constructor) + vramDirty queued so the
    // next update() sync emits the blank frame; touch state back to no-touch.
    reset(): void {
        super.reset();
        this.dcHigh = false;
        this.csHigh = true;
        this.currentCommand = 0;
        this.colStart = 0;
        this.colEnd = 239;
        this.rowStart = 0;
        this.rowEnd = 319;
        this.currentX = 0;
        this.currentY = 0;
        this.params = [];
        this.secondByte = false;
        this.firstByteValue = 0;
        this.vram.fill(0);
        this.vramDirty = true;
        this.lastSync = 0;
        this.lastSyncCycles = 0;
        this.powerOn = true;
        this.writeCount = 0;
        this.madctl = 0x48;
        this.isTouched = false;
        this.touchX = 0;
        this.touchY = 0;
        this.isAddressed = false;
        this.i2cRegister = 0;
        this.awaitingRegister = true;
        this.state = { buffer: this.vram, powerOn: true, t: 0 };
    }

    // Touch interaction from UI
    public setTouchPoint(x: number, y: number, isDown: boolean) {
        this.touchX = Math.floor(x);
        this.touchY = Math.floor(y);
        this.isTouched = isDown;
    }

    /** Runner I2C-mirror address resolver contract. */
    getI2CAddress(): number {
        return this.i2cAddress;
    }

    /** Live touch state for runner mirrors (FT5336 regfile push). */
    public getTouchState(): { down: boolean; x: number; y: number } {
        return { down: this.isTouched, x: this.touchX, y: this.touchY };
    }

    // FT5336 register image (FocalTech FT5336 public register map; the
    // DISCO-F429ZI panel controller — 7-bit I2C addr 0x38, 8-bit 0x70/0x71):
    //   0x02 TD_STATUS   bits[3:0] = number of touch points (0 = none)
    //   0x03 TOUCH1_XH   bits[7:6] = event flag, bits[3:0] = X[11:8]
    //   0x04 TOUCH1_XL   X[7:0]
    //   0x05 TOUCH1_YH   bits[3:0] = Y[11:8]
    //   0x06 TOUCH1_YL   Y[7:0]
    // Differs from the FT6206 image above (ft6206Register): TD_STATUS is a
    // count (not just bit0) and TOUCH1_XH carries no 0x80 touch-present bit
    // (event flag 0b00 = press). Single-point model: one finger only.
    public ft5336Register(reg: number): number {
        switch (reg & 0xFF) {
            case 0x02: return this.isTouched ? 1 : 0;
            case 0x03: return (this.touchX >> 8) & 0x0F;
            case 0x04: return this.touchX & 0xFF;
            case 0x05: return (this.touchY >> 8) & 0x0F;
            case 0x06: return this.touchY & 0xFF;
            default: return 0x00;
        }
    }

    /** E2E/UI event surface: {type:'touch', x, y} press/move,
     *  {type:'touch-release'} release. UI pointer handlers call
     *  setTouchPoint directly; this is the harness/simulation-event path. */
    onEvent(event: any): void {
        try {
            if (!event || typeof event !== 'object') return;
            if (event.type === 'touch') {
                this.setTouchPoint(Number(event.x) || 0, Number(event.y) || 0, true);
            } else if (event.type === 'touch-release' || event.type === 'touch_release') {
                this.setTouchPoint(0, 0, false);
            }
        } catch { /* event never breaks sim */ }
    }

    update(cpuCyclesOrCtx: number | StepContext) {
        const cpuCycles = cpuCyclesOrCtx && typeof cpuCyclesOrCtx === 'object' ? (cpuCyclesOrCtx as StepContext).cycles : (cpuCyclesOrCtx as number);
        const nowMs = Math.floor(cpuCycles / 16000); // 16MHz: cycles->ms, no wall clock
        const vcc = this.getPinVoltage('VCC');
        const newPower = vcc > 2.0;

        if (newPower !== this.powerOn) {
            this.powerOn = newPower;
            this.stateChanged = true;
            if (!this.powerOn) {
                this.vram.fill(0);
                this.vramDirty = true;
            }
        }

        if (this.vramDirty || (nowMs - this.lastSync > 100)) {
            this.lastSync = nowMs;
            this.lastSyncCycles = cpuCycles;
            this.vramDirty = false;
            this.stateChanged = true;
        }
    }

    // SPI logic
    onPinStateChange(pinId: string, isHigh: boolean) {
        if (pinId === 'DC') this.dcHigh = isHigh;
        else if (pinId === 'CS') {
            this.csHigh = isHigh;
            if (isHigh) {
                this.params = [];
                this.secondByte = false;
            }
        }
        else if (pinId === 'RESET' && !isHigh) {
            this.vram.fill(0);
            this.vramDirty = true;
        }
    }

    onSPIByte(data: number) {
        if (this.csHigh || !this.powerOn) return 0xFF;

        if (!this.dcHigh) {
            this.currentCommand = data;
            this.params = [];
            this.secondByte = false;
            if (data === 0x2C) { // RAMWR
                this.currentX = this.colStart;
                this.currentY = this.rowStart;
            }
        } else {
            this.handleDataByte(data);
        }
        return 0x00;
    }

    private handleDataByte(data: number) {
        switch (this.currentCommand) {
            case 0x2A: // CASET
                this.params.push(data);
                if (this.params.length === 4) {
                    this.colStart = (this.params[0] << 8) | this.params[1];
                    this.colEnd = (this.params[2] << 8) | this.params[3];
                    this.currentX = this.colStart;
                }
                break;
            case 0x2B: // PASET
                this.params.push(data);
                if (this.params.length === 4) {
                    this.rowStart = (this.params[0] << 8) | this.params[1];
                    this.rowEnd = (this.params[2] << 8) | this.params[3];
                    this.currentY = this.rowStart;
                }
                break;
            case 0x36: // MADCTL
                this.params.push(data);
                if (this.params.length === 1) {
                    this.madctl = this.params[0] & 0xff;
                }
                break;
            case 0x2C: // RAMWR - RGB565
                if (!this.secondByte) {
                    this.firstByteValue = data;
                    this.secondByte = true;
                } else {
                    const full = (this.firstByteValue << 8) | data;
                    this.secondByte = false;

                    const r = ((full >> 11) & 0x1f) << 3;
                    const g = ((full >> 5) & 0x3f) << 2;
                    const b = (full & 0x1f) << 3;

                    if (this.currentX >= 0 && this.currentX < 240 && this.currentY >= 0 && this.currentY < 320) {
                        const idx = (this.currentY * 240 + this.currentX) * 3;
                        this.vram[idx] = r;
                        this.vram[idx + 1] = g;
                        this.vram[idx + 2] = b;
                        this.vramDirty = true;
                        this.writeCount += 1;
                    }

                    this.currentX++;
                    if (this.currentX > this.colEnd) {
                        this.currentX = this.colStart;
                        this.currentY++;
                        if (this.currentY > this.rowEnd) {
                            this.currentY = this.rowStart;
                        }
                    }
                }
                break;
        }
    }

    // I2C logic for FT6206
    onI2CStart(addr: number, read: boolean) {
        if (addr === this.i2cAddress) {
            this.isAddressed = true;
            this.awaitingRegister = !read;
            return true;
        }
        this.isAddressed = false;
        return false;
    }

    onI2CByte(addr: number, data: number) {
        if (!this.isAddressed) return false;
        if (this.awaitingRegister) {
            this.i2cRegister = data;
            this.awaitingRegister = false;
            return true;
        }
        // Write to register not really needed for simple touch simulation
        return true;
    }

    onI2CByteRead(addr: number): number {
        if (!this.isAddressed) return 0xFF;
        const res = this.ft6206Register(this.i2cRegister);
        this.i2cRegister++; // Auto-increment register on read
        return res;
    }

    // Runner bridge contract (bus-bridge read path calls onI2CReadByte);
    // delegate to the register-pointer read above so ESP32/AVR-style
    // bridges deliver FT6206 bytes instead of idle 0xFF.
    onI2CReadByte(_addr?: number): number {
        return this.onI2CByteRead(_addr ?? 0);
    }

    // FT6206 register image for the runner's I2C map push (master reads).
    // Mirrors `onI2CByteRead` but is pure/indexed by register number so the
    // engine's own read pointer can walk it.
    private ft6206Register(reg: number): number {
        switch (reg & 0xFF) {
            case 0x02: return this.isTouched ? 1 : 0; // TD_STATUS
            case 0x03: return ((this.touchX >> 8) & 0x0F) | (this.isTouched ? 0x80 : 0);
            case 0x04: return this.touchX & 0xFF;
            case 0x05: return (this.touchY >> 8) & 0x0F;
            case 0x06: return this.touchY & 0xFF;
            case 0xA8: return 0x11; // FT6206 chip ID
            default: return 0x00;
        }
    }

    onI2CReadRequest(reg: number, count: number): number[] {
        const out: number[] = [];
        for (let i = 0; i < count; i++) out.push(this.ft6206Register(reg + i));
        return out;
    }

    onI2CStop() {
        this.isAddressed = false;
    }

    getSyncState() {
        return {
            buffer: this.vram,
            powerOn: this.powerOn,
            t: 0
        };
    }

    onCustomTelemetry() {
        // Stride-sampled fill estimate (see openhw-ili9341): a full scan
        // per telemetry emit starved the guest on the worker tick path.
        const STRIDE = 27;
        let activeCount = 0;
        let sampled = 0;
        for (let p = 0; p < 240 * 320; p += STRIDE) {
            const i = p * 3;
            if (this.vram[i] > 0 || this.vram[i + 1] > 0 || this.vram[i + 2] > 0) activeCount++;
            sampled++;
        }
        const fillPercent = sampled > 0 ? (activeCount / sampled) * 100 : 0;
        const orientation = (this.madctl & 0x20) !== 0 ? 'landscape' : 'portrait';

        this.setCustomTelemetry({
            powerStatus: this.powerOn ? "On" : "Off",
            resolution: "240x320",
            orientation,
            writeCount: this.writeCount,
            vramFillPercentage: Number(fillPercent.toFixed(1)),
            touchActive: this.isTouched,
            touchX: this.touchX,
            touchY: this.touchY
        });
    }

    // 12.4 v2: numeric UI state for SAB slot {i0: powerOn} (via getSyncState snapshot).
    uiState() {
        const s: any = (typeof (this as any).getSyncState === 'function')
            ? ((this as any).getSyncState() || {}) : ((this as any).state || {});
        return {
            f: {},
            i: {powerOn: (s.powerOn ? 1 : 0)},
        };
    }
    validate(component: any, graph: Map<string, string[]>, validator?: any) {
        const vccPinId = component.pins?.VCC || `${component.id}:VCC`;
        const gndPinId = component.pins?.GND || `${component.id}:GND`;

        const vccVolt = validator.calculateVoltageAtNode(vccPinId);
        const gndVolt = validator.calculateVoltageAtNode(gndPinId);

        if (vccVolt < 3.0) {
            return { type: 'warning', message: `${component.label} requires at least 3.3V on VCC` };
        }
        if (gndVolt > 0.5) {
            return { type: 'error', message: `${component.label} has missing or poor ground connection` };
        }
        return null;
    }
}
