import { BaseComponent } from '../BaseComponent';

export class StepperMotorLogic extends BaseComponent {
    private angle = 0;
    private stepAngle = 1.8;
    private currentPhase = -1;
    private stepCount = 0;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        if (manifest.attrs && manifest.attrs.step_angle) {
            this.stepAngle = parseFloat(manifest.attrs.step_angle);
        }
        this.state = { angle: this.angle };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.angle = 0;
        this.currentPhase = -1;
        this.stepCount = 0;
        this.state = { angle: this.angle };
    }

    onPinStateChange(pinId: string, isHigh: boolean, cpuCycles: number) {
        const aPlus = this.getPin('A+') > 2.5;
        const aMinus = this.getPin('A-') > 2.5;
        const bPlus = this.getPin('B+') > 2.5;
        const bMinus = this.getPin('B-') > 2.5;

        let phaseA = 0;
        if (aPlus && !aMinus) phaseA = 1;
        else if (!aPlus && aMinus) phaseA = -1;

        let phaseB = 0;
        if (bPlus && !bMinus) phaseB = 1;
        else if (!bPlus && bMinus) phaseB = -1;

        let newPhase = -1;
        if (phaseA === 1 && phaseB === 1) newPhase = 0;
        else if (phaseA === -1 && phaseB === 1) newPhase = 1;
        else if (phaseA === -1 && phaseB === -1) newPhase = 2;
        else if (phaseA === 1 && phaseB === -1) newPhase = 3;

        if (newPhase !== -1) {
            if (this.currentPhase === -1) {
                this.currentPhase = newPhase;
            } else if (newPhase !== this.currentPhase) {
                const diff = (newPhase - this.currentPhase + 4) % 4;
                if (diff === 1) {
                    this.angle += this.stepAngle;
                    this.stepCount++;
                } else if (diff === 3) {
                    this.angle -= this.stepAngle;
                    this.stepCount--;
                }
                this.currentPhase = newPhase;
                this.state.angle = this.angle;
                this.stateChanged = true;
            }
        } else if (phaseA === 0 && phaseB === 0) {
            // Truly unpowered or freewheeling phase (both coils off)
            this.currentPhase = -1;
        }
    }

    onCustomTelemetry() {
        const revolutionCount = this.stepCount * this.stepAngle / 360;
        this.setCustomTelemetry({
            angle: Number(this.angle.toFixed(1)),
            stepCount: this.stepCount,
            stepsPerRevolution: Number((360 / this.stepAngle).toFixed(0)),
            revolutions: Number(revolutionCount.toFixed(2)),
            currentPhase: this.currentPhase,
        });
    }

    // 12.4 v2: numeric UI state for SAB slot { f0: angle }.
    uiState() {
        return {
            f: { angle: Number(this.state?.angle || 0) },
            i: {},
        };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const requiredPins = ['A+', 'A-', 'B+', 'B-'];
        const missingPins = requiredPins.filter((pin) => {
            const edges = graph.get(`${component.id}.${pin}`);
            return !edges || edges.length === 0;
        });

        if (missingPins.length > 0) {
            return {
                ruleId: 'stepper-coil-connection-check',
                severity: 'warn',
                message: `[Stepper ${component.id}] Coil Warning: The following pins are not connected: ${missingPins.join(', ')}. Stepper motor requires both coils (A and B) to be fully wired.`,
                compIds: [component.id],
                remediation: 'Connect all stepper coil pins.',
                autoFix: true,
            };
        }

        return null;
    }
}
