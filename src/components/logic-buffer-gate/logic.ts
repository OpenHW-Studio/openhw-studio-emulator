import { BaseComponent } from '../BaseComponent';
import type { StepContext } from '../../core/types';

export class BufferGateLogic extends BaseComponent {
    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = { inputHigh: false, outputHigh: false };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.state = { inputHigh: false, outputHigh: false };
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

        const inputHigh = this.getPinVoltage('IN') >= 2.5;
        const outputHigh = inputHigh;

        if (this.state.inputHigh !== inputHigh || this.state.outputHigh !== outputHigh) {
            this.state.inputHigh = inputHigh;
            this.state.outputHigh = outputHigh;
            this.stateChanged = true;
        }

        const outVoltage = outputHigh ? 5.0 : 0.0;
        // Mirror AndGateLogic: runners sync board pins from pins['OUT'].voltage;
        // without this the buffer output read back as a permanent LOW.
        if (!this.pins['OUT']) this.pins['OUT'] = { voltage: 0, mode: 'OUTPUT' };
        this.setPin('OUT', outVoltage);
        const outPinKey = `${this.id}:OUT`;
        const visited = new Set<string>();
        visited.add(outPinKey);

        const propagate = (pinKey: string, voltage: number) => {
            for (const w of wires) {
                const match = w.from === pinKey || w.to === pinKey;
                if (!match) continue;
                const otherKey = w.from === pinKey ? w.to : w.from;
                if (visited.has(otherKey)) continue;
                visited.add(otherKey);

                const [compId, compPin] = otherKey.split(':');
                const inst = this.findInstance(instances, compId);
                if (!inst) continue;

                if (!inst.pins[compPin]) inst.pins[compPin] = { voltage: 0, mode: 'INPUT' };
                inst.setPinVoltage(compPin, voltage);

                if (inst.type === 'wokwi-resistor') {
                    const otherPin = compPin === 'p1' ? 'p2' : 'p1';
                    inst.setPinVoltage(otherPin, voltage);
                    const forwardKey = `${compId}:${otherPin}`;
                    if (!visited.has(forwardKey)) {
                        visited.add(forwardKey);
                        propagate(forwardKey, voltage);
                    }
                }
            }
        };

        propagate(outPinKey, outVoltage);
    }

    getPinVoltage(pinId: string): number {
        if (pinId === 'OUT') {
            return this.state.outputHigh ? 5.0 : 0.0;
        }
        return super.getPinVoltage(pinId);
    }

    // 12.4 v2: numeric UI state for SAB slot {i0: outputHigh} (via getSyncState snapshot).
    uiState() {
        const s: any = (typeof (this as any).getSyncState === 'function')
            ? ((this as any).getSyncState() || {}) : ((this as any).state || {});
        return {
            f: {},
            i: {outputHigh: (s.outputHigh ? 1 : 0)},
        };
    }
    validate(component: any, graph: Map<string, string[]>, validator?: any) {
        const pinIn = graph.get(`${component.id}.IN`);
        const pinOut = graph.get(`${component.id}.OUT`);

        if ((!pinIn || pinIn.length === 0) && (!pinOut || pinOut.length === 0)) {
            return `⚠️ [Buffer Gate ${component.id}] Warning: No pins are connected.`;
        }
        return null;
    }
}
