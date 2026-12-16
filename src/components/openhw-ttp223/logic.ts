import { BaseComponent } from '../BaseComponent';
import { disconnectedPins, driveLogicPin, issue, numericAttr } from '../bridge-drive';
import type { StepContext } from '../../core/types';

// TTP223 — capacitive touch switch with latched output.
// A touch asserts OUT; a release keeps it asserted for a configurable hold
// window measured in ENGINE CYCLES, then drops it. No wall-clock timer.

export class TTP223Logic extends BaseComponent {
    private touched = false;
    private releaseCycles = -1;
    private output = false;
    private holdCycles: number;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.holdCycles = Math.max(0, numericAttr(manifest?.attrs?.holdCycles, 160000));
        driveLogicPin(this, 'OUT', false);
        this.state = { ...this.state, touched: false, output: false, hold: this.holdCycles };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.touched = false;
        this.releaseCycles = -1;
        this.output = false;
        driveLogicPin(this, 'OUT', false);
        this.state = { ...this.state, touched: false, output: false, hold: this.holdCycles };
    }

    onEvent(event: any): void {
        const type = String(event?.type ?? '').toLowerCase();
        if (type === 'touch' || type === 'touch-start' || event?.touched === true) {
            this.touched = true;
            this.releaseCycles = -1;
            this.setOutput(true);
        } else if (type === 'release' || type === 'touch-end' || event?.touched === false) {
            this.touched = false;
            this.releaseCycles = Number(event?.cycles ?? -1);
            if (this.releaseCycles < 0) this.setOutput(false);
        }
        this.setState({ touched: this.touched, hold: this.holdCycles });
    }

    private setOutput(high: boolean): void {
        if (this.output === high) return;
        this.output = high;
        driveLogicPin(this, 'OUT', high);
        this.setState({ output: high });
    }

    update(timeOrCtx: number | StepContext): void {
        const cpuCycles = timeOrCtx && typeof timeOrCtx === 'object' ? (timeOrCtx as StepContext).cycles : (timeOrCtx as number);
        if (this.touched || !this.output || this.releaseCycles < 0) return;
        if (cpuCycles - this.releaseCycles >= this.holdCycles) {
            this.releaseCycles = -1;
            this.setOutput(false);
        }
    }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({ touched: this.touched, output: this.output, holdCycles: this.holdCycles });
    }

    uiState() {
        return { f: { output: this.output ? 1 : 0 }, i: { touched: this.touched ? 1 : 0 } };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'OUT']);
        if (missing.length) return issue('ttp223-wiring', `⚠️ [TTP223 ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire power and the OUT line.');
        return null;
    }
}
