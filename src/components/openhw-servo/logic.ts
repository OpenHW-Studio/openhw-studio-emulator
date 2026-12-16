import { BaseComponent } from '../BaseComponent';
import { PWMProtocol } from '../../protocol-handlers/index';
import type { PhysicsDevice, PhysicsElectrical, PhysicsTorqueInfo } from '../../core/extensions';
import type { StepContext } from '../../core/types';

// SG90 slew rate: TowerPro SG90 specifies 0.12 sec/60 deg at 4.8 V
// (Handson Technology SG90 datasheet, SKU EMH-1140:
// https://www.handsontec.com/dataspecs/SG90-Servo.pdf — "Speed: @ 4.8V:
// 0.12 sec/60°"), i.e. 60 / 0.12 = 500 deg/s. Modelled at the 4.8 V figure.
export const SERVO_SLEW_DEG_PER_SEC = 500;

// Servo motor driven by standard RC PWM signal
//   Pulse width 544µs  → 0°
//   Pulse width 2400µs → 180°
//   Frequency: typically 50Hz (20ms period)
//
// The PWMProtocol base class handles:
//   - Debouncing / jitter filtering over a 4-sample rolling window
//   - Calling onPWMSignal() once a stable signal is detected

export class ServoLogic extends PWMProtocol implements PhysicsDevice {
    private targetAngle = -1;
    private lastUpdateCycle = 0;
    private lastBoardMs = -1;

    // Min/max pulse widths for SG90 / standard servos
    private static readonly MIN_US = 544;
    private static readonly MAX_US = 2400;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = { ...this.state, angle: 0 };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.targetAngle = -1;
        this.lastUpdateCycle = 0;
        this.lastBoardMs = -1;
        this.state = { ...this.state, angle: 0 };
    }

    // Override: tell PWMProtocol which pins to monitor
    getPWMPinNames(): string[] {
        return ['PWM', 'SIG', 'SIGNAL', 'IN', 'S'];
    }

    // Called by PWMProtocol when a stable, debounced PWM signal is measured
    onPWMSignal(pinId: string, frequencyHz: number, dutyCycle: number, pulseUs: number): void {
        // A runner that cannot resolve the duty resolution (ESP32 LEDC
        // reports raw counts only) cannot know the pulse width: ignore the
        // sample instead of snapping to a bogus angle.
        if ((this.state as any)?.pwmWidthExact === false) return;
        let angle = (pulseUs - ServoLogic.MIN_US) * 180 / (ServoLogic.MAX_US - ServoLogic.MIN_US);
        angle = Math.max(0, Math.min(180, angle));
        this.targetAngle = angle;
    }

    // PhysicsDevice seam (additive): advance the shaft toward the PWM
    // target angle at SERVO_SLEW_DEG_PER_SEC, integrating against the
    // supplied dtUs. The target is the debounced pulse-width target
    // captured by onPWMSignal() above — instantaneous pin voltage alone
    // cannot encode a pulse width, so `electrical` is read-back only and
    // no power gating is added (update() likewise moves regardless of
    // V+). update() is NOT delegated to step(): its dt prefers the
    // runner's _boardTimeMs clock over cycles/16e6 when available, so the
    // two paths are not provably identical; both apply the same
    // 500 deg/s clamp and 0.1° deadband to the same state.
    step(dtUs: number, electrical: PhysicsElectrical): void {
        void electrical;
        if (!Number.isFinite(dtUs) || dtUs <= 0) return;
        if (this.targetAngle < 0) this.targetAngle = this.state.angle || 0;
        if (Math.abs(this.state.angle - this.targetAngle) <= 0.1) return;
        const maxMovement = SERVO_SLEW_DEG_PER_SEC * (dtUs / 1_000_000);
        if (this.state.angle < this.targetAngle) {
            this.state.angle = Math.min(this.targetAngle, this.state.angle + maxMovement);
        } else {
            this.state.angle = Math.max(this.targetAngle, this.state.angle - maxMovement);
        }
        this.stateChanged = true;
    }

    torqueInfo(): PhysicsTorqueInfo {
        const target = this.targetAngle >= 0 ? this.targetAngle : this.state.angle;
        const diff = target - this.state.angle;
        return {
            // No load/torque model exists in ServoLogic (the battery
            // model estimates servo current draw, not shaft torque), so
            // torqueNm is honestly 0; speed is the slew-limited shaft
            // speed (0 when settled within the 0.1° deadband).
            torqueNm: 0,
            speedRadS: Math.abs(diff) > 0.1
                ? Math.sign(diff) * SERVO_SLEW_DEG_PER_SEC * Math.PI / 180
                : 0,
        };
    }

    onCustomTelemetry() {
        const target = this.targetAngle >= 0 ? this.targetAngle : this.state.angle;
        this.setCustomTelemetry({
            pulseWidthUs: this.state.pwmPulseUs,
            frequencyHz: Number((this.state.pwmFrequencyHz || 0).toFixed(3)),
            targetAngle: Number(target.toFixed(2)),
            distanceToTarget: Number(Math.abs(this.state.angle - target).toFixed(2)),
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
        const pwmPin = graph.get(`${component.id}.PWM`);
        const vccPin = graph.get(`${component.id}.V+`);
        const gndPin = graph.get(`${component.id}.GND`);
        const issues = [];

        if (!pwmPin || pwmPin.length === 0) {
            issues.push({
                ruleId: 'servo-power-and-signal-check',
                severity: 'warn',
                message: `[Servo ${component.id}] Warning: PWM Signal pin is floating.`,
                compIds: [component.id],
                remediation: 'Connect the PWM control pin.',
                autoFix: true,
            });
        }
        if (!vccPin || vccPin.length === 0) {
            issues.push({
                ruleId: 'servo-power-and-signal-check',
                severity: 'warn',
                message: `[Servo ${component.id}] Warning: V+ Power is not connected.`,
                compIds: [component.id],
                remediation: 'Connect the servo power pin.',
                autoFix: true,
            });
        }
        if (!gndPin || gndPin.length === 0) {
            issues.push({
                ruleId: 'servo-power-and-signal-check',
                severity: 'warn',
                message: `[Servo ${component.id}] Warning: Ground is not connected.`,
                compIds: [component.id],
                remediation: 'Connect the servo ground pin.',
                autoFix: true,
            });
        }

        return issues.length > 0 ? issues : null;
    }

    update(timeOrCtx: number | StepContext, legacyWires?: any[], legacyInstances?: any) {
        const ctx = timeOrCtx && typeof timeOrCtx === 'object' ? timeOrCtx as StepContext : null;
        const cpuCycles = ctx ? ctx.cycles : (timeOrCtx as number);
        let wires: any[] = legacyWires ?? [];
        if (ctx && Array.isArray((ctx as any).wires)) wires = (ctx as any).wires;
        else if (ctx && (ctx as any).wires instanceof Map) {
            wires = [];
            for (const endpoints of (ctx as any).wires.values()) {
                const list = [...endpoints];
                for (let i = 1; i < list.length; i++) wires.push({ from: list[0], to: list[i] });
            }
        }
        const instances: any = ctx ? (ctx.peers ?? legacyInstances ?? []) : (legacyInstances ?? []);
        super.update(cpuCycles, wires, instances);

        if (this.lastUpdateCycle === 0) {
            this.lastUpdateCycle = cpuCycles;
            if (this.targetAngle === -1) this.targetAngle = this.state.angle || 0;
            return;
        }

        const elapsedCycles = cpuCycles - this.lastUpdateCycle;
        this.lastUpdateCycle = cpuCycles;

        if (Math.abs(this.state.angle - this.targetAngle) > 0.1) {
            // Servo slew: SERVO_SLEW_DEG_PER_SEC (SG90 0.12 s/60° at 4.8 V,
            // see the citation above). Travel is an animation, so
            // prefer the runner's board clock (simulated ms) over cycles:
            // only AVR advances 16M steps per second (ESP32 executes far
            // fewer steps per emulated microsecond, so the cycle formula
            // crawled there — 2° in 40 s instead of reaching the target).
            // Without the service, keep the AVR-exact cycle formula.
            let dtSec = elapsedCycles / 16_000_000;
            const clock = (this as any)._boardTimeMs;
            if (typeof clock === 'function') {
                try {
                    const nowMs = Number(clock());
                    if (Number.isFinite(nowMs) && nowMs >= 0) {
                        if (this.lastBoardMs < 0) this.lastBoardMs = nowMs;
                        else { dtSec = Math.max(0, (nowMs - this.lastBoardMs) / 1000); this.lastBoardMs = nowMs; }
                    }
                } catch { /* keep the cycle formula */ }
            }
            const maxMovement = SERVO_SLEW_DEG_PER_SEC * dtSec;

            if (this.state.angle < this.targetAngle) {
                this.state.angle = Math.min(this.targetAngle, this.state.angle + maxMovement);
            } else {
                this.state.angle = Math.max(this.targetAngle, this.state.angle - maxMovement);
            }
            this.stateChanged = true;
        }
    }
}
