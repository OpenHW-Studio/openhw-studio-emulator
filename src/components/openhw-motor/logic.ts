import { BaseComponent } from '../BaseComponent';
import type { PhysicsDevice, PhysicsElectrical, PhysicsTorqueInfo } from '../../core/extensions';
import type { StepContext } from '../../core/types';

// PhysicsDevice normalizations (telemetry scale only — dynamics stay in
// the legacy normalized-speed units, see step()): normalized speed 1.0
// is taken as a typical small DC motor's 6000 rpm no-load speed, and
// the stall-region drive error (target − actual, ≤ ~1) is scaled by a
// 50 mN·m stall-torque figure. Neither constant feeds back into the
// integration, which is purely in normalized units as before.
const MOTOR_FULL_SPEED_RAD_S = 2 * Math.PI * 6000 / 60;
const MOTOR_STALL_TORQUE_NM = 0.05;
// Back-EMF constant in the normalized model: speed 1.0 ↔ back-EMF equal
// to the 5 V full-scale voltage update() assumes (duty·5.0, target =
// (v1−v2)/5). So ke·speed with ke = 5 V per unit speed.
const MOTOR_KE_V_PER_UNIT_SPEED = 5.0;

export class MotorLogic extends BaseComponent implements PhysicsDevice {
    private pinData: Record<string, { lastState: boolean, lastCycle: number, highCycles: number }> = {};
    private lastUpdateCycle = 0;

    private actualSpeed = 0;
    private physicsDriveError = 0;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = { speed: 0 };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.pinData = {};
        this.lastUpdateCycle = 0;
        this.actualSpeed = 0;
        this.physicsDriveError = 0;
        this.state = { speed: 0 };
    }

    onPinStateChange(pinId: string, isHigh: boolean, cpuCycles: number) {
        if (!this.pinData[pinId]) {
            this.pinData[pinId] = { lastState: false, lastCycle: cpuCycles, highCycles: 0 };
        }
        const data = this.pinData[pinId];
        if (data.lastState) {
            data.highCycles += (cpuCycles - data.lastCycle);
        }
        data.lastState = isHigh;
        data.lastCycle = cpuCycles;
    }

    private getAverageVoltage(pinId: string, currentCycles: number, elapsedCycles: number): number {
        const data = this.pinData[pinId];
        if (!data) return this.getPin(pinId);

        let highCyclesToCount = data.highCycles;
        if (data.lastState) {
            highCyclesToCount += (currentCycles - data.lastCycle);
        }

        data.highCycles = 0;
        data.lastCycle = currentCycles;

        if (elapsedCycles <= 0) return this.getPin(pinId);

        let dutyCycle = highCyclesToCount / elapsedCycles;
        dutyCycle = Math.max(0, Math.min(1, dutyCycle));

        return dutyCycle * 5.0; // Assume 5V
    }

    private getConnectedVoltage(pinId: string, currentWires: any[], instances: BaseComponent[], fallback: number): number {
        let maxV = fallback;
        const myPinStr = `${this.id}:${pinId}`;
        for (const w of currentWires) {
            if (w.from === myPinStr) {
                const [targetComp, targetPin] = w.to.split(':');
                const inst = this.findInstance(instances, targetComp);
                if (inst && inst.pins[targetPin]) maxV = Math.max(maxV, inst.pins[targetPin].voltage || 0);
            } else if (w.to === myPinStr) {
                const [targetComp, targetPin] = w.from.split(':');
                const inst = this.findInstance(instances, targetComp);
                if (inst && inst.pins[targetPin]) maxV = Math.max(maxV, inst.pins[targetPin].voltage || 0);
            }
        }
        return maxV;
    }

    // PhysicsDevice seam (additive): back-EMF + inertia integration
    // driven by instantaneous pin voltages. update() is NOT delegated
    // to step(): it reconstructs average voltage from pin-edge duty
    // accumulation (onPinStateChange/getAverageVoltage) across wired
    // neighbours, which instantaneous electrical.voltage() samples
    // cannot reproduce. The integration below is algebraically the
    // same error term update() low-passes: with back-EMF
    // Vb = ke·actualSpeed (ke = 5 V/unit, above), the unclamped drive
    // (vApp − Vb)/5 ≡ targetSpeed − actualSpeed, so steady state
    // (actualSpeed → clamp(vApp/5, ±1), deadband |vApp| ≤ 0.5 → 0) and
    // the 0.05·dtMs time constant are preserved; only the saturated
    // transient (|vApp| > 5 V) differs — speed is clamped to ±1 after
    // integrating instead of clamping the target — which is the
    // back-EMF behaviour (drive falls as speed rises toward stall EMF).
    step(dtUs: number, electrical: PhysicsElectrical): void {
        if (!Number.isFinite(dtUs) || dtUs <= 0) return;
        const v1 = electrical.voltage('1');
        const v2 = electrical.voltage('2');
        const vApp = (Number.isFinite(v1) ? v1 : 0) - (Number.isFinite(v2) ? v2 : 0);
        const backEmfV = MOTOR_KE_V_PER_UNIT_SPEED * this.actualSpeed;
        const effectiveV = Math.abs(vApp) > 0.5 ? vApp : 0;
        const driveError = (effectiveV - backEmfV) / 5.0;
        this.physicsDriveError = driveError;
        const dtMs = dtUs / 1000;
        const factor = Math.min(1.0, 0.05 * dtMs);
        this.actualSpeed = this.actualSpeed + driveError * factor;
        this.actualSpeed = Math.max(-1, Math.min(1, this.actualSpeed));
        if (Math.abs(this.actualSpeed) < 0.01) this.actualSpeed = 0;
        if (Math.abs(this.state.speed - this.actualSpeed) > 0.05) {
            this.state.speed = this.actualSpeed;
            this.stateChanged = true;
        }
    }

    torqueInfo(): PhysicsTorqueInfo {
        return {
            torqueNm: this.physicsDriveError * MOTOR_STALL_TORQUE_NM,
            speedRadS: this.actualSpeed * MOTOR_FULL_SPEED_RAD_S,
        };
    }

    update(timeOrCtx: number | StepContext, legacyWires?: any[], legacyInstances?: any) {
        const ctx = timeOrCtx && typeof timeOrCtx === 'object' ? timeOrCtx as StepContext : null;
        const time = ctx ? ctx.cycles : (timeOrCtx as number);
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
        super.update(time, wires, instances);

        const elapsedCycles = time - this.lastUpdateCycle;
        this.lastUpdateCycle = time;

        let v1 = this.getAverageVoltage('1', time, elapsedCycles);
        v1 = this.getConnectedVoltage('1', wires, instances, v1);

        let v2 = this.getAverageVoltage('2', time, elapsedCycles);
        v2 = this.getConnectedVoltage('2', wires, instances, v2);

        let targetSpeed = 0;
        if (v1 > v2 + 0.5) {
            targetSpeed = (v1 - v2) / 5.0;
        } else if (v2 > v1 + 0.5) {
            targetSpeed = -(v2 - v1) / 5.0;
        }

        targetSpeed = Math.max(-1, Math.min(1, targetSpeed));

        // Low-pass filter for realistic motor inertia
        // Smoothing factor (0.0 to 1.0) - smaller is more inertia
        const dt = elapsedCycles / 16000; // time in milliseconds at 16MHz
        const factor = Math.min(1.0, 0.05 * dt);
        this.actualSpeed = this.actualSpeed + (targetSpeed - this.actualSpeed) * factor;

        // Snap to exactly zero if practically zero
        if (Math.abs(this.actualSpeed) < 0.01) this.actualSpeed = 0;

        if (Math.abs(this.state.speed - this.actualSpeed) > 0.05) {
            this.state.speed = this.actualSpeed; // Export filtered speed to UI
            this.stateChanged = true;
        }
    }

    onCustomTelemetry() {
        this.setCustomTelemetry({
            speed: Number(this.actualSpeed.toFixed(3)),
            speedPercent: Number((Math.abs(this.actualSpeed) * 100).toFixed(1)),
            direction: this.actualSpeed > 0 ? 'forward' : this.actualSpeed < 0 ? 'reverse' : 'stopped',
            stateChange: this.stateChanged,
        });
    }

    // 12.4 v2: numeric UI state for SAB slot { f0: speed }.
    uiState() {
        return {
            f: { speed: Number(this.state?.speed || 0) },
            i: {},
        };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const pin1Neighbors = graph.get(`${component.id}.1`) || [];
        const pin2Neighbors = graph.get(`${component.id}.2`) || [];

        if (pin1Neighbors.length === 0 && pin2Neighbors.length === 0) {
            return {
                ruleId: 'motor-flyback-diode-check',
                severity: 'warn',
                message: `[Motor ${component.id}] Motor is completely disconnected.`,
                compIds: [component.id],
                remediation: 'Wire the motor terminals into the circuit (ideally via a motor driver).',
                autoFix: true,
            };
        }

        return null;
    }
}
