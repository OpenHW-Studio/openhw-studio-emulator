import { I2CProtocol } from '../../protocol-handlers/i2c-device';
import { disconnectedPins, driveLogicPin, issue, numericAttr } from '../bridge-drive';

// PCF8574 — 8-bit quasi-bidirectional I2C GPIO expander.
// There is one port register: a write latches output levels, a read returns
// the actual line levels (external low overrides a latched high). A low
// transition on any port pin asserts the open-drain INT output.

export class PCF8574Logic extends I2CProtocol {
    // Register-less port expander: reads return the port stream.
    override i2cMirrorMode = 'noreg' as const;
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

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.latch = numericAttr(this.manifest?.attrs?.port, 0xff) & 0xff;
        this.external = this.latch;
        this.addrPins = [false, false, false];
        this.interrupt = false;
        driveLogicPin(this, 'INT', true);
        this.state = { ...this.state, latch: this.latch, port: this.port, direction: 0, interrupt: false };
    }

    getI2CAddress(): number {
        let addr = numericAttr(this.manifest?.attrs?.address, 0x20) & 0x7f;
        // Live strap read OR edge cache: rail-strapped A pins never produce a
        // guest edge, so the cache alone stayed 0x20 while A0 was wired to
        // 3V3 (Pico sweep: PCF8574 at 0x21 NACKed every write).
        const hi = (p: string, cached: boolean) => {
            try { return this.getPin(p) > 2.5 || cached; } catch { return cached; }
        };
        if (addr === 0x20) addr |= (hi('A2', this.addrPins[2]) ? 4 : 0) | (hi('A1', this.addrPins[1]) ? 2 : 0) | (hi('A0', this.addrPins[0]) ? 1 : 0);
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

    // Register-less part: the single write byte IS the port value. The shared
    // I2CProtocol framing (byte0 = register) would discard every real guest
    // write (data=[] after the "register"), so commit the buffer on STOP.
    // (Merge of the F1 and Pico fixes: the onI2CStop commit and the
    // reg-as-value acceptance in onI2CWriteRegister are complementary and
    // idempotent — both latch the same byte.)
    onI2CStop(): void {
        const buf: number[] = this.state?._currentWriteBuffer || [];
        this.state._currentWriteBuffer = [];
        if (buf.length > 0) this.onI2CWriteRegister(0, [buf[0] & 0xff]);
    }

    onI2CWriteRegister(reg: number, data: number[]): void {
        // Accept the register byte as the value when no data follows it
        // (bus layer delivers a real single-byte write as reg=<byte>, data=[]).
        const next = (data.length ? data[0] : reg) & 0xff;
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
