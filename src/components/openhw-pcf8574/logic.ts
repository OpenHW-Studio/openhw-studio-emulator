import { I2CProtocol } from '../../protocol-handlers/i2c-device';
import { disconnectedPins, driveLogicPin, issue, numericAttr } from '../bridge-drive';

// PCF8574 — 8-bit quasi-bidirectional I2C GPIO expander.
// There is one port register: a write latches output levels, a read returns
// the actual line levels (external low overrides a latched high). A low
// transition on any port pin asserts the open-drain INT output.

export class PCF8574Logic extends I2CProtocol {
    private latch = 0xff;
    private external = 0xff;
    private addrPins = [false, false, false];
    private interrupt = false;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.latch = numericAttr(manifest?.attrs?.port, 0xff) & 0xff;
        this.external = this.latch;
        driveLogicPin(this, 'INT', true);
        this.state = { ...this.state, latch: this.latch, port: this.port, direction: 0, interrupt: false };
    }

    getI2CAddress(): number {
        let addr = numericAttr(this.manifest?.attrs?.address, 0x20) & 0x7f;
        if (addr === 0x20) {
            // Address straps are static levels: also read live pin voltages,
            // because rail-seeded strap pins (A0 tied to VCC) may never fire
            // onPinStateChange before the runner resolves the mirror address.
            const strap = (i: number) => this.addrPins[i] || this.getPinVoltage(`A${i}`) > 2.5;
            addr |= (strap(2) ? 4 : 0) | (strap(1) ? 2 : 0) | (strap(0) ? 1 : 0);
        }
        return addr;
    }

    private get port(): number { return this.latch & this.external; }

    onPinStateChange(pinId: string, isHigh: boolean): void {
        const name = pinId.toUpperCase();
        const addrIndex = ['A0', 'A1', 'A2'].indexOf(name);
        if (addrIndex >= 0) { this.addrPins[addrIndex] = isHigh; return; }
        const match = /^P([0-7])$/.exec(name);
        if (!match) return;
        const mask = 1 << Number(match[1]);
        const before = this.port;
        this.external = isHigh ? (this.external | mask) : (this.external & ~mask);
        const after = this.port;
        if (before !== after) {
            if (!isHigh) {
                this.interrupt = true;
                driveLogicPin(this, 'INT', false); // active low
            }
            this.setState({ port: after, interrupt: this.interrupt });
        }
    }

    onI2CWriteRegister(_reg: number, data: number[]): void {
        if (!data.length) return;
        const next = data[0] & 0xff;
        this.latch = next;
        // Quasi-bidirectional outputs: latched lows drive their pins, highs
        // become inputs (released) so an external device can pull them low.
        for (let bit = 0; bit < 8; bit++) {
            const pin = `P${bit}`;
            if (this.pins[pin]) driveLogicPin(this, pin, (next & (1 << bit)) !== 0);
        }
        this.interrupt = false;
        driveLogicPin(this, 'INT', true);
        this.setState({ latch: next, port: this.port, interrupt: false });
    }

    onI2CReadRequest(_reg: number, count: number): number[] {
        return new Array(Math.max(1, count)).fill(this.port);
    }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            latch: this.latch, port: this.port,
            address: `0x${this.getI2CAddress().toString(16).padStart(2, '0')}`,
            interrupt: this.interrupt,
        });
    }

    uiState() {
        return { f: { port: this.port, latch: this.latch }, i: { interrupt: this.interrupt ? 1 : 0 } };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'SCL', 'SDA']);
        if (missing.length) return issue('pcf8574-wiring', `⚠️ [PCF8574 ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire power and I2C bus.');
        return null;
    }
}
