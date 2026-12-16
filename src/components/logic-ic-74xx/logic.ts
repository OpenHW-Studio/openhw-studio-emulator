import { BaseComponent } from '../BaseComponent';
import type { StepContext } from '../../core/types';
import { createValidationIssue } from '../component-schema.js';

// ── IC Definitions ──────────────────────────────────────────────────
// Each IC type defines its internal gate connections.
// For 2-input gates (AND, OR, etc.) the standard 74xx quad-gate DIP-14 pinout is:
//   Gate 1: inputs p1,p2  output p3
//   Gate 2: inputs p4,p5  output p6
//   Gate 3: inputs p10,p9 output p8
//   Gate 4: inputs p13,p12 output p11
// Pin 7 = GND, Pin 14 = VCC
//
// 7402 (NOR) has INVERTED pinout (output first):
//   Gate 1: output p1, inputs p2,p3
//   Gate 2: output p4, inputs p5,p6
//   Gate 3: output p10, inputs p8,p9
//   Gate 4: output p13, inputs p11,p12
//
// 7404 (NOT / Hex Inverter) has 6 single-input gates:
//   1A→1Y: p1→p2, 2A→2Y: p3→p4, 3A→3Y: p5→p6,
//   4A→4Y: p9→p8, 5A→5Y: p11→p10, 6A→6Y: p13→p12
//
// 7407 (Hex Buffer, open-collector) same pinout as 7404 but non-inverting.

interface GateDef {
    inputs: string[];
    output: string;
}

interface ICDef {
    label: string;
    gates: GateDef[];
    fn: (...args: boolean[]) => boolean;
}

const IC_DEFINITIONS: Record<string, ICDef> = {
    '7400': {
        label: '74LS00 (NAND)',
        gates: [
            { inputs: ['p1', 'p2'], output: 'p3' },
            { inputs: ['p4', 'p5'], output: 'p6' },
            { inputs: ['p10', 'p9'], output: 'p8' },
            { inputs: ['p13', 'p12'], output: 'p11' },
        ],
        fn: (a: boolean, b: boolean) => !(a && b),
    },
    '7402': {
        label: '74LS02 (NOR)',
        gates: [
            { inputs: ['p2', 'p3'], output: 'p1' },
            { inputs: ['p5', 'p6'], output: 'p4' },
            { inputs: ['p8', 'p9'], output: 'p10' },
            { inputs: ['p11', 'p12'], output: 'p13' },
        ],
        fn: (a: boolean, b: boolean) => !(a || b),
    },
    '7404': {
        label: '74LS04 (NOT)',
        gates: [
            { inputs: ['p1'], output: 'p2' },
            { inputs: ['p3'], output: 'p4' },
            { inputs: ['p5'], output: 'p6' },
            { inputs: ['p9'], output: 'p8' },
            { inputs: ['p11'], output: 'p10' },
            { inputs: ['p13'], output: 'p12' },
        ],
        fn: (a: boolean) => !a,
    },
    '7407': {
        label: '74LS07 (Buffer)',
        gates: [
            { inputs: ['p1'], output: 'p2' },
            { inputs: ['p3'], output: 'p4' },
            { inputs: ['p5'], output: 'p6' },
            { inputs: ['p9'], output: 'p8' },
            { inputs: ['p11'], output: 'p10' },
            { inputs: ['p13'], output: 'p12' },
        ],
        fn: (a: boolean) => a,
    },
    '7408': {
        label: '74LS08 (AND)',
        gates: [
            { inputs: ['p1', 'p2'], output: 'p3' },
            { inputs: ['p4', 'p5'], output: 'p6' },
            { inputs: ['p10', 'p9'], output: 'p8' },
            { inputs: ['p13', 'p12'], output: 'p11' },
        ],
        fn: (a: boolean, b: boolean) => a && b,
    },
    '7432': {
        label: '74LS32 (OR)',
        gates: [
            { inputs: ['p1', 'p2'], output: 'p3' },
            { inputs: ['p4', 'p5'], output: 'p6' },
            { inputs: ['p10', 'p9'], output: 'p8' },
            { inputs: ['p13', 'p12'], output: 'p11' },
        ],
        fn: (a: boolean, b: boolean) => a || b,
    },
    '7486': {
        label: '74LS86 (XOR)',
        gates: [
            { inputs: ['p1', 'p2'], output: 'p3' },
            { inputs: ['p4', 'p5'], output: 'p6' },
            { inputs: ['p10', 'p9'], output: 'p8' },
            { inputs: ['p13', 'p12'], output: 'p11' },
        ],
        fn: (a: boolean, b: boolean) => a !== b,
    },
    '74266': {
        label: '74LS266 (XNOR)',
        gates: [
            { inputs: ['p1', 'p2'], output: 'p3' },
            { inputs: ['p4', 'p5'], output: 'p6' },
            { inputs: ['p10', 'p9'], output: 'p8' },
            { inputs: ['p13', 'p12'], output: 'p11' },
        ],
        fn: (a: boolean, b: boolean) => a === b,
    },
};

export { IC_DEFINITIONS };

export class LogicIC74xxLogic extends BaseComponent {
    private prevOutputs: Record<string, boolean> = {};

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = { icType: '7408', outputs: {} as Record<string, boolean> };
    }

    private getICType(): string {
        // Read from attrs that may be updated via ContextMenu
        return (this as any).manifest?.attrs?.icType || this.state.icType || '7408';
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.prevOutputs = {};
        this.state = { icType: '7408', outputs: {} as Record<string, boolean> };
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

        const icType = this.getICType();
        const def = IC_DEFINITIONS[icType];
        if (!def) return;

        // Check VCC and GND
        const vcc = this.getPinVoltage('p14');
        const gnd = this.getPinVoltage('p7');

        // IC needs power to work: VCC should be high, GND should be low
        const powered = vcc >= 2.5 && gnd < 2.5;

        const newOutputs: Record<string, boolean> = {};
        let changed = false;

        for (const gate of def.gates) {
            const inputValues = gate.inputs.map(pin => this.getPinVoltage(pin) >= 2.5);
            const result = powered ? def.fn(...inputValues) : false;
            newOutputs[gate.output] = result;

            if (this.prevOutputs[gate.output] !== result) {
                changed = true;
            }

            // Propagate the output voltage
            const outVoltage = result ? 5.0 : 0.0;
            this.propagatePin(gate.output, outVoltage, wires, instances);
        }

        if (changed) {
            this.prevOutputs = { ...newOutputs };
            this.state.outputs = newOutputs;
            this.state.icType = icType;
            this.stateChanged = true;
        }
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
        // If this pin is an output of a gate, return the computed value
        const icType = this.getICType();
        const def = IC_DEFINITIONS[icType];
        if (def) {
            for (const gate of def.gates) {
                if (gate.output === pinId) {
                    return this.prevOutputs[pinId] ? 5.0 : 0.0;
                }
            }
        }
        return super.getPinVoltage(pinId);
    }

    // 12.4 v2: numeric UI state for SAB slot {i0: enabled} (via getSyncState snapshot).
    uiState() {
        const s: any = (typeof (this as any).getSyncState === 'function')
            ? ((this as any).getSyncState() || {}) : ((this as any).state || {});
        return {
            f: {},
            i: {enabled: (s.enabled ? 1 : 0)},
        };
    }
    validate(component: any, graph: Map<string, string[]>, validator?: any) {
        const vcc = `${component.id}.VCC`;
        const gnd = `${component.id}.GND`;

        if (((validator ? validator.getNeighbors(vcc) : (graph.get(vcc) || []))).length === 0) {
            return createValidationIssue({
                ruleId: 'logic-ic-74xx-power-input-check',
                severity: 'warn',
                message: `⚠️ [74xx IC ${component.id}] Power (VCC) is missing. Digital logic requires power.`,
                compIds: [component.id],
                remediation: 'Connect VCC to the logic supply rail.',
                autoFix: true,
            });
        }
        if (!validator.hasResistivePathToSupply(vcc)) {
            return createValidationIssue({
                ruleId: 'logic-ic-74xx-power-input-check',
                severity: 'warn',
                message: `⚠️ [74xx IC ${component.id}] Power (VCC) is connected but does not reach a valid power supply rail.`,
                compIds: [component.id],
                remediation: 'Ensure VCC path connects to a 5V/3.3V power source.',
            });
        }

        if (((validator ? validator.getNeighbors(gnd) : (graph.get(gnd) || []))).length === 0) {
            return createValidationIssue({
                ruleId: 'logic-ic-74xx-power-input-check',
                severity: 'warn',
                message: `⚠️ [74xx IC ${component.id}] Ground (GND) is missing.`,
                compIds: [component.id],
                remediation: 'Connect GND to the common ground rail.',
                autoFix: true,
            });
        }
        const gndSources = validator.collectVoltageSources(gnd);
        if (!gndSources.some((s: any) => s.voltage === 0)) {
            return createValidationIssue({
                ruleId: 'logic-ic-74xx-power-input-check',
                severity: 'warn',
                message: `⚠️ [74xx IC ${component.id}] Ground (GND) is connected but does not reach a valid ground rail (GND).`,
                compIds: [component.id],
                remediation: 'Ensure GND path connects to a valid ground rail.',
            });
        }

        const pins = validator.getComponentPins(component);
        const inputPins = pins.filter((p: string) => p.includes('IN') || /^[ABCD]\d?$/.test(p));
        const floatingInputs = inputPins.filter((p: string) => ((validator ? validator.getNeighbors(`${component.id}.${p}`) : (graph.get(`${component.id}.${p}`) || []))).length === 0);

        if (floatingInputs.length > 0) {
            return createValidationIssue({
                ruleId: 'logic-ic-74xx-power-input-check',
                severity: 'warn',
                message: `⚠️ [74xx IC ${component.id}] Floating Inputs: Pins ${floatingInputs.join(', ')} are not connected. CMOS logic chips can behave unpredictably with floating inputs.`,
                compIds: [component.id],
                remediation: 'Tie unused inputs to a defined logic level through a resistor or direct connection per the datasheet.',
                autoFix: true,
            });
        }

        return null;
    }
}
