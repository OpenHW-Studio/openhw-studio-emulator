import { SPIProtocol } from '../../protocol-handlers/spi-device';
import { disconnectedPins, issue, numericAttr } from '../bridge-drive';
import type { FaultDescriptor } from '../../core/extensions';

// MCP3008 — 8-channel, 10-bit SAR ADC on SPI.
// Standard framing (what real libraries send):
//   byte0 = 0x01 (start bit in the LSB), byte1 = SGL/DIFF(bit7) |
//   channel(bits6-4) | MSBF(bit3), byte2 = dummy.
// The converter replies with 0, result[9:2], then result[1:0] << 6.
// The model's legacy direct framing (control byte first, as in the unit
// test: onSPIByte(0x80 | channel<<4)) is still accepted when byte0 is not
// the 0x01 start byte.

export class MCP3008Logic extends SPIProtocol {
    private channel = 0;
    private differential = false;
    private code = 0;
    private resultReady = false;
    private legacyFraming = false;
    // Phase 3C fault gate state (see nextFaultRoll below): LCG seeded from the
    // active fault descriptor, event counter for durationCycles expiry.
    private _faultGateSeed: number | null = null;
    private _faultLcgState = 0;
    private _faultEventCounter = 0;

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.channel = 0;
        this.differential = false;
        this.code = 0;
        this.resultReady = false;
        this.legacyFraming = false;
        this._faultGateSeed = null;
        this._faultLcgState = 0;
        this._faultEventCounter = 0;
        this.clearMISOQueue();
        this.state = {
            spiRxBytes: 0, spiTxBytes: 0, csActive: false,
            lastCommand: null, lastFrame: [], lastResponse: [],
        };
    }

    onCSAssert(): void {
        this.resultReady = false;
        this.legacyFraming = false;
    }

    private convert(channel: number, differential: boolean): void {
        this.channel = channel;
        this.differential = differential;
        const vref = this.getPinVoltage('VREF') > 0.01 ? this.getPinVoltage('VREF') : numericAttr(this.manifest?.attrs?.vref, 5);
        const positive = this.inputVoltage(this.channel);
        const negative = this.differential ? this.inputVoltage(this.channel ^ 1) : 0;
        const raw = Math.round(((positive - negative) / Math.max(0.001, vref)) * 1023);
        this.code = Math.max(0, Math.min(1023, raw));
        this.resultReady = true;
        this.setState({ channel: this.channel, code: this.code, voltage: positive - negative });
    }

    // ── FaultModel reference: corrupt-byte (Phase 3C, catalog §9.8) ────────
    // When a 'corrupt-byte' fault is active, result-bearing MISO bytes
    // (byteIndex 1/2) flip exactly one bit with probability `fault.rate`
    // (absent = 1); the flipped bit position is taken from the same roll.
    // The roll comes from a Numerical Recipes LCG seeded ONLY from the
    // descriptor (FNV-1a over kind|pin|rate, mirrored from
    // core/fault-model.ts `faultSeed`/`lcgNext`/`corruptByte` — inlined per
    // the BaseComponent import note): no ctx.rng(), no Math.random(), so
    // the same descriptor + transfer sequence replays bit-exact.
    // Corruption is wire-only: `code`/state always hold the true conversion,
    // so getSyncState() is unaffected by this fault (the master simply
    // receives a wrong byte). `durationCycles` counts result bytes as
    // events; runners wanting engine-cycle expiry call clearFault()
    // themselves. Known limit: clear+reinject of the IDENTICAL descriptor
    // with no intervening result byte continues the LCG stream (seed
    // compares equal) — still fully deterministic.
    private faultSeedFor(fault: FaultDescriptor): number {
        const text = `${fault.kind}|${fault.pin ?? ''}|${fault.rate ?? ''}`;
        let hash = 0x811c9dc5 >>> 0;
        for (let i = 0; i < text.length; i++) {
            hash ^= text.charCodeAt(i);
            hash = Math.imul(hash, 0x01000193) >>> 0;
        }
        return hash >>> 0;
    }

    /** Advance the fault LCG for one result byte; null = fault expired (and cleared). */
    private nextFaultRoll(fault: FaultDescriptor): number | null {
        const seed = this.faultSeedFor(fault);
        if (seed !== this._faultGateSeed) {
            this._faultGateSeed = seed;
            this._faultLcgState = seed;
            this._faultEventCounter = 0;
        }
        this._faultEventCounter += 1;
        if (fault.durationCycles !== undefined && this._faultEventCounter > fault.durationCycles) {
            this.clearFault();
            this._faultGateSeed = null;
            this._faultEventCounter = 0;
            return null;
        }
        this._faultLcgState = (Math.imul(this._faultLcgState, 1664525) + 1013904223) >>> 0;
        return this._faultLcgState / 4294967296;
    }

    onSPIByteExchange(_byte: number, byteIndex: number): number {
        let result = 0x00;
        if (byteIndex === 1) result = (this.code >> 2) & 0xff;
        else if (byteIndex === 2) result = (this.code & 0x03) << 6;
        if (byteIndex === 1 || byteIndex === 2) {
            const fault = this._activeFault;
            if (!fault) {
                this._faultGateSeed = null;
                this._faultEventCounter = 0;
            } else if (fault.kind === 'corrupt-byte') {
                const roll = this.nextFaultRoll(fault);
                if (roll !== null && roll < (fault.rate ?? 1)) {
                    result = (result ^ (1 << (Math.floor(roll * 8) & 7))) & 0xff;
                }
            }
        }
        return result;
    }

    onSPIByteReceived(byte: number, byteIndex: number): void {
        if (byteIndex === 0) {
            if ((byte & 0xff) === 0x01) {
                // Standard framing: start bit straddles into byte1.
                this.legacyFraming = false;
                return;
            }
            // Legacy direct framing (unit-test style): control in byte0.
            this.legacyFraming = true;
            this.differential = (byte & 0x08) === 0; // SGL/DIFF bit: 1 = single-ended
            this.convert((byte >> 4) & 0x07, this.differential);
            return;
        }
        if (byteIndex === 1 && !this.legacyFraming) {
            // Standard framing byte1: bit7=SGL/DIFF, bits6-4=channel.
            const singleEnded = (byte & 0x80) !== 0;
            this.convert((byte >> 4) & 0x07, !singleEnded);
        }
    }

    private inputVoltage(channel: number): number {
        const pin = this.getPinVoltage(`CH${channel}`);
        if (pin > 0.001) return pin;
        return numericAttr(this.manifest?.attrs?.[`ch${channel}`], 0);
    }

    getCode(): number { return this.code; }
    isResultReady(): boolean { return this.resultReady; }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            channel: this.channel, code: this.code,
            voltage: Number(((this.code / 1023) * numericAttr(this.manifest?.attrs?.vref, 5)).toFixed(4)),
        });
    }

    uiState() {
        return { f: { voltage: (this.code / 1023) * numericAttr(this.manifest?.attrs?.vref, 5), code: this.code }, i: {} };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VDD', 'GND', 'CLK', 'DIN', 'DOUT', 'CS']);
        if (missing.length) return issue('mcp3008-wiring', `⚠️ [MCP3008 ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire SPI bus and power.');
        return null;
    }
}
