import { BaseComponent } from '../BaseComponent';
import type { StepContext } from '../../core/types';

export class SlidePotLogic extends BaseComponent {
    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = { value: 50 };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.state = { value: 50 };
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
        let val = Number(this.state.value) || 0;
        const vcc = this.getPin('VCC');
        const gnd = this.getPin('GND');

        const sigV = gnd + (vcc - gnd) * (val / 100.0);
        this.setPin('SIG', sigV);
    }

    onCustomTelemetry() {
        const val = Number(this.state.value) || 0;
        const vcc = this.getPinVoltage('VCC');
        const gnd = this.getPinVoltage('GND');
        const sigV = gnd + (vcc - gnd) * (val / 100.0);

        this.setCustomTelemetry({
            resistanceRatio: Number((val / 100).toFixed(4)),
            signalVoltage: Number(sigV.toFixed(4)),
        });
    }

    getSyncState() {
        return { value: this.state.value };
    }

    // 12.4 v2: numeric UI state for SAB slot { f0: value }.
    uiState() {
        return {
            f: { value: Number(this.state?.value || 0) },
            i: {},
        };
    }

    validate(_component: any, _graph: Map<string, string[]>) {
        return null;
    }

    onEvent(event: any) {
        if (event && event.type === 'input' && event.value !== undefined) {
            this.state.value = event.value;
            this.stateChanged = true;
        }
    }
}
