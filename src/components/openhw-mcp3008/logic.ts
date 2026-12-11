import { SPIProtocol } from '../../protocol-handlers/spi-device';
import { disconnectedPins, issue, numericAttr } from '../bridge-drive';

// MCP3008 — 8-channel, 10-bit SAR ADC on SPI.
// Standard Arduino framing (what real libraries send):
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

    onSPIByteExchange(_byte: number, byteIndex: number): number {
        if (byteIndex === 0) return 0x00; // control byte: sample the channel
        if (byteIndex === 1) return (this.code >> 2) & 0xff;
        if (byteIndex === 2) return (this.code & 0x03) << 6;
        return 0x00;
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
