import { BaseComponent } from '../BaseComponent';
import { SPIProtocol } from '../../protocol-handlers/index';

// MAX7219 — 8×8 LED Matrix / 7-Segment Driver (SPI, active-LOW CS / LOAD)
//
// SPI framing:
//   16-bit per frame: [ADDR 8-bit] [DATA 8-bit]
//   CS (LOAD) is normally active-LOW, data latches on CS rising edge.
//   Supports daisy-chaining (DOUT = MISO passthrough).
//
// Key registers:
//   0x01–0x08: Row data
//   0x09: Decode mode
//   0x0A: Intensity
//   0x0B: Scan limit
//   0x0C: Shutdown (0=off, 1=normal)
//   0x0F: Display test

export class MAX7219Logic extends SPIProtocol {
    private matrixData: number[] = new Array(8).fill(0);
    private shutdown = true;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = { 
            ...this.state, 
            matrix: [...this.matrixData], 
            active: false,
            intensity: 8,
            shutdown: true,
            decodeMode: 0
        };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    // Matrix/shutdown/bit-bang state back to constructor defaults (blank, shutdown).
    reset(): void {
        super.reset();
        this.matrixData = new Array(8).fill(0);
        this.shutdown = true;
        this.clkLast = false;
        this.currentByte = 0;
        this.bitsReceived = 0;
        this.state = {
            ...this.state,
            matrix: [...this.matrixData],
            active: false,
            intensity: 8,
            shutdown: true,
            decodeMode: 0
        };
    }

    // MAX7219 uses CS/LOAD active-LOW, latches on CS rising edge (deassert)
    onCSDeassert(meta: any): void {
        const frame = meta.frame;
        if (frame.length < 2) return;

        // MAX7219 is 16-bit per command (address + data)
        for (let i = 0; i + 1 < frame.length; i += 2) {
            const address = frame[i] & 0x0F;
            const value   = frame[i + 1] & 0xFF;
            this._execute(address, value);
        }

        // Daisy-chain passthrough
        this.setPin('DOUT', 0.0);
    }

    private _execute(address: number, value: number) {
        if (address >= 0x01 && address <= 0x08) {
            this.matrixData[address - 1] = value;
        } else if (address === 0x09) {
            this.state.decodeMode = value;
        } else if (address === 0x0A) {
            this.state.intensity = value;
        } else if (address === 0x0B) {
            this.state.scanLimit = value;
        } else if (address === 0x0C) {
            this.shutdown = (value === 0);
            this.state.shutdown = this.shutdown;
        } else if (address === 0x0F) {
            this.matrixData.fill(value ? 0xFF : 0);
        }
        this.setState({ 
            matrix: [...this.matrixData], 
            active: !this.shutdown,
            intensity: this.state.intensity ?? 0,
            decodeMode: this.state.decodeMode ?? 0,
            shutdown: this.shutdown
        });
    }

    // Bit-banging state for LedControl
    private clkLast = false;
    private currentByte = 0;
    private bitsReceived = 0;

    // Passthrough clock & CS to daisy-chain output and decode bit-banging
    onPinStateChange(pinId: string, isHigh: boolean, cpuCycles: number) {
        super.onPinStateChange(pinId, isHigh, cpuCycles);
        const v = isHigh ? 5.0 : 0.0;
        
        if (pinId === 'CS')  this.setPin('CS_OUT', v);
        if (pinId === 'CLK') this.setPin('CLK_OUT', v);

        // Bit-banging decode (LedControl uses MSB first, latch on rising edge)
        if (pinId === 'CLK') {
            const rising = isHigh && !this.clkLast;
            this.clkLast = isHigh;

            if (rising && this.csActive) {
                const dinBit = this.getPinVoltage('DIN') > 0.5 ? 1 : 0;
                this.currentByte = ((this.currentByte << 1) | dinBit) & 0xFF;
                this.bitsReceived++;

                if (this.bitsReceived === 8) {
                    this.onSPIByte(this.currentByte);
                    this.bitsReceived = 0;
                    this.currentByte = 0;
                }
            }
        }

        if (pinId === 'CS' && !isHigh) {
            // Reset bit-banging state when CS goes active (LOW)
            this.bitsReceived = 0;
            this.currentByte = 0;
        }
    }

    getSyncState() { return { ...this.state }; }

    // 12.4 v2: numeric UI state for SAB slot {i0: shutdown} (via getSyncState snapshot).
    uiState() {
        const s: any = (typeof (this as any).getSyncState === 'function')
            ? ((this as any).getSyncState() || {}) : ((this as any).state || {});
        return {
            f: {},
            i: {shutdown: (s.shutdown ? 1 : 0)},
        };
    }
    validate(component: any, graph: Map<string, string[]>, validator?: any) {
        const vccVolts = validator?.calculateVoltageAtNode(`${component.id}.VCC`);

        if (vccVolts !== undefined && vccVolts < 4.5) {
            return { severity: 'warn', message: 'MAX7219 requires 5V on VCC' };
        }
        return null;
    }
}
