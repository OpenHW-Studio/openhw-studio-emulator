import { BaseComponent } from '../BaseComponent';
import { disconnectedPins, driveLogicPin, issue } from '../bridge-drive';

// 74HC138 — 3-line to 8-line inverting decoder/demultiplexer.
// G1 must be high and both G2A/G2B low; then exactly one Yn is LOW.
// The model keeps the previously selected line so each guest edge only
// drives the two outputs that actually changed.

export class HC138Logic extends BaseComponent {
    private selected = -1;
    private enabled = false;
    private decoded = 0xff;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        for (let i = 0; i < 8; i++) driveLogicPin(this, `Y${i}`, true);
        this.state = { ...this.state, selected: -1, enabled: false, decoded: 0xff };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.selected = -1;
        this.enabled = false;
        this.decoded = 0xff;
        this.state = { ...this.state, selected: -1, enabled: false, decoded: 0xff };
        for (let i = 0; i < 8; i++) driveLogicPin(this, `Y${i}`, true);
    }

    onPinStateChange(pinId: string): void {
        if (!['A', 'B', 'C', 'G1', 'G2A', 'G2B'].includes(pinId)) return;
        const high = (id: string) => this.getPinVoltage(id) > 2.5;
        const enabled = high('G1') && !high('G2A') && !high('G2B');
        const address = (high('C') ? 4 : 0) | (high('B') ? 2 : 0) | (high('A') ? 1 : 0);
        const next = enabled ? address : -1;
        if (next === this.selected && enabled === this.enabled) return;

        if (this.selected >= 0) driveLogicPin(this, `Y${this.selected}`, true);
        this.selected = next;
        this.enabled = enabled;
        if (next >= 0) driveLogicPin(this, `Y${next}`, false);
        this.decoded = next >= 0 ? ~(1 << next) & 0xff : 0xff;
        this.setState({ selected: next, enabled, decoded: this.decoded });
    }

    getSelected(): number { return this.selected; }
    getDecoded(): number { return this.decoded; }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            selected: this.selected, enabled: this.enabled,
            decoded: `0x${this.decoded.toString(16).padStart(2, '0')}`,
        });
    }

    uiState() {
        return { f: { selected: this.selected, decoded: this.decoded }, i: { enabled: this.enabled ? 1 : 0 } };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'A', 'B', 'C', 'G1', 'G2A', 'G2B']);
        if (missing.length) return issue('hc138-wiring', `⚠️ [74HC138 ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire address, enable and power pins.');
        return null;
    }
}
