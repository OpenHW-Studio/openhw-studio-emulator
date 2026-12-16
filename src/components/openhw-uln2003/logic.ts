import { BaseComponent } from '../BaseComponent';
import { disconnectedPins, issue, numericAttr } from '../bridge-drive';

// ULN2003 / 28BYJ-48 stepper driver module.
// The four IN lines are sampled on every edge. A change to a valid phase
// pattern advances one microstep; the sequence order determines direction.
// No wall-clock time is involved: steps and shaft angle are pure functions
// of the guest's pin transitions.

const HALF_STEP = [0x01, 0x03, 0x02, 0x06, 0x04, 0x0c, 0x08, 0x09];
const FULL_STEP = [0x03, 0x06, 0x0c, 0x09];

export class ULN2003Logic extends BaseComponent {
    private sequence: number[];
    private phaseIndex = -1;
    private steps = 0;
    private direction = 0;
    private angle = 0;
    private stepsPerRev: number;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        const mode = String(manifest?.attrs?.stepMode ?? 'half').toLowerCase();
        this.sequence = mode === 'full' ? FULL_STEP : HALF_STEP;
        this.stepsPerRev = Math.max(1, numericAttr(manifest?.attrs?.stepsPerRev, mode === 'full' ? 2048 : 4096));
        this.state = { ...this.state, phase: 0, phaseIndex: -1, steps: 0, direction: 0, angle: 0, enabled: false };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.phaseIndex = -1;
        this.steps = 0;
        this.direction = 0;
        this.angle = 0;
        this.state = { ...this.state, phase: 0, phaseIndex: -1, steps: 0, direction: 0, angle: 0, enabled: false };
    }

    onPinStateChange(pinId: string): void {
        if (!/^IN[1-4]$/.test(pinId)) return;
        let pattern = 0;
        for (let i = 0; i < 4; i++) pattern |= (this.getPin(`IN${i + 1}`) > 2.5 ? 1 : 0) << i;
        const index = this.sequence.indexOf(pattern);
        if (index < 0) return; // coils off or illegal pattern: no step
        if (this.phaseIndex < 0) {
            this.phaseIndex = index;
            this.setState({ phase: pattern, phaseIndex: index, enabled: true });
            return;
        }
        if (index === this.phaseIndex) return;
        const n = this.sequence.length;
        const delta = (index - this.phaseIndex + n) % n;
        const dir = delta === 1 ? 1 : delta === n - 1 ? -1 : 0;
        this.phaseIndex = index;
        if (dir !== 0) {
            this.steps += dir;
            this.direction = dir;
            this.angle = ((this.angle + dir * (360 / this.stepsPerRev)) % 360 + 360) % 360;
        }
        this.setState({
            phase: pattern, phaseIndex: index, steps: this.steps,
            direction: this.direction, angle: Number(this.angle.toFixed(5)), enabled: true,
        });
    }

    getSteps(): number { return this.steps; }
    getAngle(): number { return this.angle; }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            phase: `0x${(this.sequence[this.phaseIndex] ?? 0).toString(2).padStart(4, '0')}`,
            steps: this.steps, direction: this.direction > 0 ? 'CW' : this.direction < 0 ? 'CCW' : '—',
            angle: Number(this.angle.toFixed(3)),
        });
    }

    uiState() {
        return { f: { angle: this.angle, steps: this.steps }, i: { direction: this.direction } };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'COM', 'IN1', 'IN2', 'IN3', 'IN4']);
        if (missing.length) return issue('uln2003-wiring', `⚠️ [ULN2003 ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire four IN lines, COM and ground.');
        return null;
    }
}
