import { I2CProtocol } from '../../protocol-handlers/i2c-device';
import { disconnectedPins, driveLogicPin, issue, numericAttr } from '../bridge-drive';

// MCP23017 — 16-bit I2C GPIO expander with interrupt-on-change.
// Register map follows the datasheet: IODIR/IPOL/GPINTEN/DEFVAL/INTCON/
// IOCON/GPPU/INTF/INTCAP/GPIO/OLAT for ports A and B (even = A, odd = B).

export class MCP23017Logic extends I2CProtocol {
    private iodir = [0xff, 0xff];   // 1 = input at power-on
    private ipol = [0x00, 0x00];
    private gpinten = [0x00, 0x00];
    private defval = [0x00, 0x00];
    private intcon = [0x00, 0x00];  // 0 = compare to previous, 1 = compare DEFVAL
    private gppu = [0x00, 0x00];
    private intf = [0x00, 0x00];
    private intcap = [0x00, 0x00];
    private gpio = [0x00, 0x00];
    private olat = [0x00, 0x00];
    private addrPins = [false, false, false];
    private interrupt = [false, false];

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = {
            ...this.state,
            iodira: 0xff, iodirb: 0xff, gpioA: 0, gpioB: 0, interrupt: false,
        };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.iodir = [0xff, 0xff];
        this.ipol = [0x00, 0x00];
        this.gpinten = [0x00, 0x00];
        this.defval = [0x00, 0x00];
        this.intcon = [0x00, 0x00];
        this.gppu = [0x00, 0x00];
        this.intf = [0x00, 0x00];
        this.intcap = [0x00, 0x00];
        this.gpio = [0x00, 0x00];
        this.olat = [0x00, 0x00];
        this.addrPins = [false, false, false];
        this.interrupt = [false, false];
        this.state = {
            ...this.state,
            iodira: 0xff, iodirb: 0xff, gpioA: 0, gpioB: 0, interrupt: false,
        };
    }

    getI2CAddress(): number {
        let addr = numericAttr(this.manifest?.attrs?.address, 0x20) & 0x7f;
        // Live strap read OR edge cache (rail straps produce no guest edge;
        // see PCF8574 getI2CAddress).
        const hi = (p: string, cached: boolean) => {
            try { return this.getPin(p) > 2.5 || cached; } catch { return cached; }
        };
        if (addr === 0x20) addr |= (hi('A2', this.addrPins[2]) ? 4 : 0) | (hi('A1', this.addrPins[1]) ? 2 : 0) | (hi('A0', this.addrPins[0]) ? 1 : 0);
        return addr;
    }

    onPinStateChange(pinId: string, isHigh: boolean): void {
        const name = pinId.toUpperCase();
        const addrIndex = ['A0', 'A1', 'A2'].indexOf(name);
        if (addrIndex >= 0) { this.addrPins[addrIndex] = isHigh; return; }

        const match = /^GPIO([AB])(\d)$/.exec(name);
        if (!match) return;
        const port = match[1] === 'A' ? 0 : 1;
        const bit = Number(match[2]);
        const mask = 1 << bit;
        const prev = this.gpio[port];
        const level = isHigh ? mask : 0;
        this.gpio[port] = (prev & ~mask) | level;

        if ((this.iodir[port] & mask) && (this.gpinten[port] & mask)) {
            const previousHigh = (this.intcon[port] & mask) !== 0
                ? (this.defval[port] & mask) !== 0
                : (prev & mask) !== 0;
            if (previousHigh !== isHigh) {
                this.intf[port] |= mask;
                this.intcap[port] = this.gpio[port];
                this.setInterrupt(port, true);
            }
        }
        this.publish(port);
    }

    private setInterrupt(port: number, active: boolean): void {
        if (this.interrupt[port] === active) return;
        this.interrupt[port] = active;
        const line = port === 0 ? 'INTA' : 'INTB';
        if (this.pins[line]) driveLogicPin(this, line, !active); // active low
        this.setState({ interrupt: this.interrupt[0] || this.interrupt[1] });
    }

    private publish(port: number): void {
        if (port === 0) this.setState({ gpioA: this.gpio[0], iodira: this.iodir[0] });
        else this.setState({ gpioB: this.gpio[1], iodirb: this.iodir[1] });
    }

    private getRegister(reg: number): number {
        const port = reg & 1;
        switch (reg) {
            case 0x00: case 0x01: return this.iodir[port];
            case 0x02: case 0x03: return this.ipol[port];
            case 0x04: case 0x05: return this.gpinten[port];
            case 0x06: case 0x07: return this.defval[port];
            case 0x08: case 0x09: return this.intcon[port];
            case 0x0a: case 0x0b: return 0x00; // IOCON (BANK=0, sequential)
            case 0x0c: case 0x0d: return this.gppu[port];
            // Datasheet BANK=0 sequential map: INTF 0x0E/0x0F, INTCAP 0x10/0x11,
            // GPIO 0x12/0x13, OLAT 0x14/0x15. (Previously shifted +2, so a
            // datasheet GPIO read returned INTCAP and OLAT reads returned GPIO.)
            case 0x0e: case 0x0f: return this.intf[port];
            case 0x10: case 0x11: return this.intcap[port];
            case 0x12: case 0x13: return this.gpio[port];
            case 0x14: case 0x15: return this.olat[port];
            default: return 0xff;
        }
    }

    /** Register index for the auto-incrementing 0x00..0x17 address space.
     *  (Was `reg & 0x17`, which aliases 0x0C GPPU onto 0x04 GPINTEN.) */
    private normalise(reg: number): number { return (reg & 0xff) % 0x18; }

    onI2CWriteRegister(reg: number, data: number[]): void {
        const start = this.normalise(reg);
        for (let i = 0; i < data.length; i++) {
            const r = (start + i) % 0x18;
            const port = r & 1;
            const value = data[i] & 0xff;
            switch (r) {
                case 0x00: case 0x01: this.iodir[port] = value; break;
                case 0x02: case 0x03: this.ipol[port] = value; break;
                case 0x04: case 0x05: this.gpinten[port] = value; break;
                case 0x06: case 0x07: this.defval[port] = value; break;
                case 0x08: case 0x09: this.intcon[port] = value; break;
                case 0x0c: case 0x0d: this.gppu[port] = value; break;
                // OLAT (0x14/0x15) and GPIO (0x12/0x13) writes both drive the
                // output latch on hardware.
                case 0x12: case 0x13:
                case 0x14: case 0x15:
                case 0x16: case 0x17: {
                    this.olat[port] = value;
                    this.gpio[port] = value;
                    for (let bit = 0; bit < 8; bit++) {
                        const mask = 1 << bit;
                        if (this.iodir[port] & mask) continue;
                        const pin = `GPIO${port === 0 ? 'A' : 'B'}${bit}`;
                        if (this.pins[pin]) driveLogicPin(this, pin, (value & mask) !== 0);
                    }
                    break;
                }
                default: break;
            }
            this.publish(port);
        }
    }

    onI2CReadRequest(reg: number, count: number): number[] {
        const out: number[] = [];
        for (let i = 0; i < count; i++) {
            const r = (this.normalise(reg) + i) % 0x18;
            out.push(this.getRegister(r));
            // Datasheet: reading INTCAP (0x10/0x11) or GPIO (0x12/0x13) clears
            // the interrupt flags for that port.
            if (r === 0x10 || r === 0x11 || r === 0x12 || r === 0x13) {
                const port = r & 1;
                this.intf[port] = 0;
                this.setInterrupt(port, false);
            }
        }
        return out;
    }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            address: `0x${this.getI2CAddress().toString(16).padStart(2, '0')}`,
            gpioA: this.gpio[0], gpioB: this.gpio[1],
            interrupt: this.interrupt[0] || this.interrupt[1],
        });
    }

    uiState() {
        return { f: { gpioA: this.gpio[0], gpioB: this.gpio[1] }, i: { interrupt: this.interrupt[0] || this.interrupt[1] ? 1 : 0 } };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'SCL', 'SDA']);
        if (missing.length) return issue('mcp23017-wiring', `⚠️ [MCP23017 ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire power and I2C bus.');
        return null;
    }
}
