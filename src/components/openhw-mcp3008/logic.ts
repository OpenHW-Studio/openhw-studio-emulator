import { SPIProtocol } from '../../protocol-handlers/spi-device';
import { disconnectedPins, issue, numericAttr } from '../bridge-drive';

// MCP3008 — 8-channel, 10-bit SAR ADC on SPI.
// A transaction is [control byte, dummy byte, dummy byte]:
//   control = 1 (start) | (SGL/DIFF << 4) | (channel << 3) | MSB-first bit.
// The converter replies with 0, result[9:2], then result[1:0] << 6.

export class MCP3008Logic extends SPIProtocol {
    private channel = 0;
    private differential = false;
    private code = 0;
    private resultReady = false;

    onCSAssert(): void {
        this.resultReady = false;
    }

    onSPIByteExchange(_byte: number, byteIndex: number): number {
        if (byteIndex === 0) return 0x00; // control byte: sample the channel
        if (byteIndex === 1) return (this.code >> 2) & 0xff;
        if (byteIndex === 2) return (this.code & 0x03) << 6;
        return 0x00;
    }

    onSPIByteReceived(byte: number, byteIndex: number): void {
        if (byteIndex !== 0) return;
        this.differential = (byte & 0x08) === 0; // SGL/DIFF bit: 1 = single-ended
        this.channel = (byte >> 4) & 0x07;
        const vref = this.getPinVoltage('VREF') > 0.01 ? this.getPinVoltage('VREF') : numericAttr(this.manifest?.attrs?.vref, 5);
        const positive = this.inputVoltage(this.channel);
        const negative = this.differential ? this.inputVoltage(this.channel ^ 1) : 0;
        const raw = Math.round(((positive - negative) / Math.max(0.001, vref)) * 1023);
        this.code = Math.max(0, Math.min(1023, raw));
        this.resultReady = true;
        this.setState({ channel: this.channel, code: this.code, voltage: positive - negative });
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
