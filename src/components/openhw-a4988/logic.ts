import { BaseComponent } from '../BaseComponent';

// Full-step sequence mapping
const PHASE_MAP = [
    { '1A': 1, '1B': 0, '2A': 1, '2B': 0 }, // Step 0
    { '1A': 0, '1B': 1, '2A': 1, '2B': 0 }, // Step 1
    { '1A': 0, '1B': 1, '2A': 0, '2B': 1 }, // Step 2
    { '1A': 1, '1B': 0, '2A': 0, '2B': 1 }  // Step 3
];

export class A4988Logic extends BaseComponent {
    private stepPos = 0;
    private stepCount = 0;
    private stepPinLast = false;
    private isUpdating = false;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = { active: false, stepCount: 0, stepPos: 0 };
        for (const p of ['1A', '1B', '2A', '2B']) {
            if (!this.pins[p]) this.pins[p] = { voltage: 0, mode: 'OUTPUT' };
            else this.pins[p].mode = 'OUTPUT';
        }
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.stepPos = 0;
        this.stepCount = 0;
        this.stepPinLast = false;
        this.isUpdating = false;
        this.state = { active: false, stepCount: 0, stepPos: 0 };
        for (const p of ['1A', '1B', '2A', '2B']) {
            if (!this.pins[p]) this.pins[p] = { voltage: 0, mode: 'OUTPUT' };
            else this.pins[p].mode = 'OUTPUT';
        }
    }

    onPinStateChange(pinId: string, isHigh: boolean, cpuCycles: number) {
        if (this.isUpdating) return;
        if (pinId === 'STEP') {
            const wasHigh = this.stepPinLast;
            this.stepPinLast = isHigh;
            if (isHigh && !wasHigh) { // Rising edge
                // Check Enable (Active LOW)
                const enabled = this.getPin('ENABLE') < 2.5;
                // Sleep & Reset (Active LOW, meaning must be HIGH to operate)
                const asleep = this.getPin('SLEEP') < 2.5;
                const reset = this.getPin('RESET') < 2.5;

                // If not asleep, not reset, and enabled, process step
                if (!asleep && !reset && enabled) {
                    const dir = this.getPin('DIR') > 2.5 ? 1 : -1;
                    this.stepPos = (this.stepPos + dir + 4) % 4;
                    this.stepCount += dir;
                    this.updateOutputs();
                }
            }
        }

        if (pinId === 'ENABLE' || pinId === 'SLEEP' || pinId === 'RESET') {
            this.updateOutputs();
        }
    }

    private updateOutputs() {
        if (this.isUpdating) return;
        this.isUpdating = true;
        try {
            const enabled = this.getPin('ENABLE') < 2.5;
            const asleep = this.getPin('SLEEP') < 2.5;
            const reset = this.getPin('RESET') < 2.5;

            // If disabled, reset, or asleep, coils are off (freewheeling)
            if (asleep || reset || !enabled) {
                this.setPin('1A', 0);
                this.setPin('1B', 0);
                this.setPin('2A', 0);
                this.setPin('2B', 0);
                this.state.active = false;
            } else {
                const phase = PHASE_MAP[this.stepPos];
                this.setPin('1A', phase['1A'] ? 5 : 0);
                this.setPin('1B', phase['1B'] ? 5 : 0);
                this.setPin('2A', phase['2A'] ? 5 : 0);
                this.setPin('2B', phase['2B'] ? 5 : 0);
                this.state.active = true;
            }
            this.state.stepCount = this.stepCount;
            this.state.stepPos = this.stepPos;
            this.stateChanged = true;
            this.propagateOutputsToStepper();
        } finally {
            this.isUpdating = false;
        }
    }

    private propagateOutputsToStepper() {
        const runner = (this as any)._simCpu?._avrRunner;
        if (!runner?.currentWires || !runner?.instances) return;
        const cycles = (this as any)._simCpu?.cycles ?? 0;
        for (const outPin of ['1A', '1B', '2A', '2B']) {
            const v = this.getPin(outPin);
            const srcEndpoint = `${this.id}:${outPin}`;
            for (const w of runner.currentWires) {
                const target = w.from === srcEndpoint ? w.to : (w.to === srcEndpoint ? w.from : null);
                if (!target) continue;
                const [tId, tPin] = target.split(':');
                const tInst = runner.instances.get ? runner.instances.get(tId) : null;
                if (tInst && tId !== this.id) {
                    if (!tInst.pins[tPin]) tInst.pins[tPin] = { voltage: 0, mode: 'INPUT' };
                    if (typeof tInst.setPin === 'function') tInst.setPin(tPin, v);
                    else tInst.setPinVoltage(tPin, v);
                    tInst.onPinStateChange(tPin, v > 1.8, cycles);
                }
            }
        }
    }

    // 12.4 v2: numeric UI state for SAB slot {i0: active} (via getSyncState snapshot).
    uiState() {
        const s: any = (typeof (this as any).getSyncState === 'function')
            ? ((this as any).getSyncState() || {}) : ((this as any).state || {});
        return {
            f: {},
            i: {active: (s.active ? 1 : 0)},
        };
    }
    validate(component: any, graph: Map<string, string[]>, validator?: any) {
        const pins = validator.getComponentPins(component);
        const vcc = pins.find((p:any) => p.includes('VCC') || p.includes('5V') || p.includes('3V3') || p.includes('V+'));
        const gnd = pins.find((p:any) => p.includes('GND'));

        if (vcc) {
            const node = `${component.id}.${vcc}`;
            if (((validator ? validator.getNeighbors(node) : (graph.get(node) || []))).length === 0) {
                return '⚠️ [' + component.type + ' ' + component.id + '] Power is not connected.';
            } else if (!validator.hasResistivePathToSupply(node)) {
                return '⚠️ [' + component.type + ' ' + component.id + '] Power is connected but does not reach a valid power supply rail.';
            }
        }

        if (gnd) {
            const node = `${component.id}.${gnd}`;
            if (((validator ? validator.getNeighbors(node) : (graph.get(node) || []))).length === 0) {
                return '⚠️ [' + component.type + ' ' + component.id + '] Ground is not connected.';
            } else {
                const gndSources = validator.collectVoltageSources(node);
                if (!gndSources.some((s: any) => s.voltage === 0)) {
                    return '⚠️ [' + component.type + ' ' + component.id + '] Ground is connected but does not reach a valid ground rail (GND).';
                }
            }
        }

        return null;
    }
}