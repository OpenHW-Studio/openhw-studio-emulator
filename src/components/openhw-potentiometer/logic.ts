import { BaseComponent } from '../BaseComponent';
import type { StepContext } from '../../core/types';

export class PotentiometerLogic extends BaseComponent {
    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = { value: 50 };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.state = { value: 50 };
    }

    getMnaStamps() {
        const val = Number(this.state.value) || 0;
        const totalR = 10000;
        const r1 = Math.max(0.1, totalR * (val / 100.0));
        const r2 = Math.max(0.1, totalR * (1 - val / 100.0));
        return [
            { pins: ['1', 'SIG'], g: 1 / r1 },
            { pins: ['2', 'SIG'], g: 1 / r2 }
        ];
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

        const v1 = this.getPin('VCC') || this.getPin('1');
        const v2 = this.getPin('GND') || this.getPin('2');

        const sigV = v1 + (v2 - v1) * (val / 100.0);
        this.setPin('SIG', sigV);
    }

    onCustomTelemetry() {
        const val = Number(this.state.value) || 0;
        const v1 = this.getPinVoltage('VCC') || this.getPinVoltage('1');
        const v2 = this.getPinVoltage('GND') || this.getPinVoltage('2');
        const sigV = v1 + (v2 - v1) * (val / 100.0);

        this.setCustomTelemetry({
            resistanceRatio: Number((val / 100.0).toFixed(4)),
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

    validate(component: any, graph: Map<string, string[]>) {
        const wiperNode = `${component.id}.SIG`;
        const connections = graph.get(wiperNode) || [];

        if (connections.length === 0) {
            return {
                ruleId: 'potentiometer-floating-wiper',
                severity: 'warn',
                message: `[Potentiometer ${component.id}] Wiper (pin 2) is not connected. It won't provide any signal to your MCU.`,
                compIds: [component.id],
                remediation: 'Connect the wiper to an Analog input pin.',
                autoFix: true,
            };
        }

        return null;
    }

    onEvent(event: any) {
        if (event && event.type === 'input' && event.value !== undefined) {
            this.state.value = event.value;
            this.stateChanged = true;
        }
    }
}
