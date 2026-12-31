import { BaseComponent } from '../BaseComponent';
import type { StepContext } from '../../core/types';
import { createValidationIssue } from '../component-schema.js';
import { cyclesToUs } from '../bridge-drive';

export class ClockGeneratorLogic extends BaseComponent {
    private lastToggleTime: number = 0;
    private outputState: boolean = false;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = { out: false };
    }

    private getFrequency(): number {
        let p = parseFloat(this.manifest?.attrs?.frequency) || 10;
        let u = this.manifest?.attrs?.units || 'KHz'; // Default to KHz as used mostly
        if (u === 'KHz' || u === 'kHz') p *= 1000;
        if (u === 'MHz') p *= 1000000;
        return p > 0 ? p : 1; // Prevent div by 0
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.lastToggleTime = 0;
        this.outputState = false;
        this.state = { out: false };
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

        // Runners pass CPU CYCLES as `time`, not nanoseconds — comparing
        // cycles against a nanosecond period made the clock run ~16^2x
        // slow on AVR (a 2 Hz clock never toggled within a 2.6 s poll).
        const nowNs = cyclesToUs(this as any, time) * 1000;
        const currentFreqHz = this.getFrequency();
        const periodNs = 1000000000 / currentFreqHz;
        const halfNs = periodNs / 2;

        if (nowNs - this.lastToggleTime >= halfNs) {
            this.outputState = !this.outputState;
            // Catch-up logic to keep it somewhat stable if simulator stutters
            this.lastToggleTime += halfNs;
            if (nowNs - this.lastToggleTime > periodNs * 2) {
                this.lastToggleTime = nowNs; // Resync if fell too far behind
            }

            if (this.state.out !== this.outputState) {
                this.state.out = this.outputState;
                this.stateChanged = true;
            }
        }

        this.propagatePin('OUT', this.outputState ? 5.0 : 0.0, wires, instances);
    }

    protected propagatePin(pinId: string, voltage: number, wires: any[], instances: BaseComponent[]) {
        if (!this.pins[pinId]) this.pins[pinId] = { voltage: 0, mode: 'OUTPUT' };
        this.setPin(pinId, voltage);
        const pinKey = `${this.id}:${pinId}`;
        const visited = new Set<string>();
        visited.add(pinKey);

        const propagate = (key: string, v: number) => {
            for (const w of wires) {
                const match = w.from === key || w.to === key;
                if (!match) continue;
                const otherKey = w.from === key ? w.to : w.from;
                if (visited.has(otherKey)) continue;
                visited.add(otherKey);

                const [compId, compPin] = otherKey.split(':');
                const inst = this.findInstance(instances, compId);
                if (!inst) continue;

                if (!inst.pins[compPin]) inst.pins[compPin] = { voltage: 0, mode: 'INPUT' };
                inst.setPinVoltage(compPin, v);

                if (inst.type === 'openhw-resistor') {
                    const otherPin = compPin === 'p1' ? 'p2' : 'p1';
                    inst.setPinVoltage(otherPin, v);
                    const forwardKey = `${compId}:${otherPin}`;
                    if (!visited.has(forwardKey)) {
                        visited.add(forwardKey);
                        propagate(forwardKey, v);
                    }
                }
            }
        };

        propagate(pinKey, voltage);
    }

    getPinVoltage(pinId: string): number {
        if (pinId === 'OUT') return this.outputState ? 5.0 : 0.0;
        return super.getPinVoltage(pinId);
    }

    // 12.4 v2: numeric UI state for SAB slot {i0: out} (via getSyncState snapshot).
    uiState() {
        const s: any = (typeof (this as any).getSyncState === 'function')
            ? ((this as any).getSyncState() || {}) : ((this as any).state || {});
        return {
            f: {},
            i: {out: (s.out ? 1 : 0)},
        };
    }
    validate(component: any, graph: Map<string, string[]>, validator?: any) {
        const pinOut = graph.get(`${component.id}.OUT`);
        if (!pinOut || pinOut.length === 0) {
            return createValidationIssue({
                ruleId: 'clock-generator-output-check',
                severity: 'warn',
                message: `⚠️ [Clock Generator ${component.id}] Warning: Clock OUT pin is not connected to anything.`,
                compIds: [component.id],
                remediation: 'Connect the clock output to the circuit that consumes it.',
                autoFix: true,
            });
        }
        return null;
    }
}
