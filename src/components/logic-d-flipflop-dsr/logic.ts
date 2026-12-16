import { BaseComponent } from '../BaseComponent';
import type { StepContext } from '../../core/types';
import { createValidationIssue } from '../component-schema.js';

export class DFlipFlopDsrLogic extends BaseComponent {
    private prevClk: boolean = false;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = { d: false, clk: false, s: false, r: false, q: false, qbar: true };
    }

    private driveOutputs(q: boolean, qbar: boolean) {
        this.setPin('Q', q ? 5.0 : 0.0);
        this.setPin('Qbar', qbar ? 5.0 : 0.0);
        try {
            const drive = (this as any)._driveBoardPin;
            const pinFor = (this as any)._boardPinFor ?? (this as any)._boardNetOf;
            if (typeof drive === 'function' && typeof pinFor === 'function') {
                const bpQ = pinFor('Q');
                if (bpQ) drive(bpQ, q);
                const bpQb = pinFor('Qbar');
                if (bpQb) drive(bpQb, qbar);
                (this as any)._drivingBus = true;
                (this as any)._lastDrivenVoltage = q ? 5.0 : 0.0;
            }
        } catch { /* drive never breaks sim */ }
    }

    onPinStateChange(pinId: string, isHigh: boolean, _cycles: number): void {
        const pin = String(pinId || '').toUpperCase();
        if (pin !== 'CLK' && pin !== 'D' && pin !== 'R' && pin !== 'S') return;
        const d = this.getPinVoltage('D') >= 2.5;
        const clk = this.getPinVoltage('CLK') >= 2.5;
        const s = this.getPinVoltage('S') >= 2.5;
        const r = this.getPinVoltage('R') >= 2.5;
        let q = this.state.q;
        let qbar = this.state.qbar;
        if (r) { q = false; qbar = true; }
        else if (s) { q = true; qbar = false; }
        else if (clk && !this.prevClk) { q = d; qbar = !d; }
        this.prevClk = clk;
        this.state.d = d; this.state.clk = clk; this.state.s = s; this.state.r = r; this.state.q = q; this.state.qbar = qbar;
        this.stateChanged = true;
        this.driveOutputs(q, qbar);
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.prevClk = false;
        this.state = { d: false, clk: false, s: false, r: false, q: false, qbar: true };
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

        const d = this.getPinVoltage('D') >= 2.5;
        const clk = this.getPinVoltage('CLK') >= 2.5;
        const s = this.getPinVoltage('S') >= 2.5;
        const r = this.getPinVoltage('R') >= 2.5;
        let q = this.state.q;
        let qbar = this.state.qbar;

        // Asynchronous reset/set evaluation
        if (r && s) {
            // Invalid state typically forces both to LOW in commercial ICs, or Reset wins.
            // Let's make Reset win for safety/predictability.
            q = false;
            qbar = true;
        } else if (r) {
            q = false;
            qbar = true;
        } else if (s) {
            q = true;
            qbar = false;
        } else if (clk && !this.prevClk) {
            // Rising edge detection
            q = d;
            qbar = !d;
        }
        this.prevClk = clk;

        if (this.state.d !== d || this.state.clk !== clk || this.state.s !== s || this.state.r !== r || 
            this.state.q !== q || this.state.qbar !== qbar) {
            this.state.d = d;
            this.state.clk = clk;
            this.state.s = s;
            this.state.r = r;
            this.state.q = q;
            this.state.qbar = qbar;
            this.stateChanged = true;
        }

        // Propagate outputs
        this.propagatePin('Q', q ? 5.0 : 0.0, wires, instances);
        this.propagatePin('Qbar', qbar ? 5.0 : 0.0, wires, instances);
        // Drive wired board pins into the engine input latch (ARM
        // runners own board nets there; propagatePin only sets model
        // pin voltages, so guest digitalRead saw a permanent 0).
        try {
            const drive = (this as any)._driveBoardPin;
            const pinFor = (this as any)._boardPinFor ?? (this as any)._boardNetOf;
            if (typeof drive === 'function' && typeof pinFor === 'function') {
                const bpQ = pinFor('Q');
                if (bpQ) drive(bpQ, q);
                const bpQb = pinFor('Qbar');
                if (bpQb) drive(bpQb, qbar);
                (this as any)._drivingBus = true;
                (this as any)._lastDrivenVoltage = q ? 5.0 : 0.0;
            }
        } catch { /* drive never breaks sim */ }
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
        if (pinId === 'Q') return this.state.q ? 5.0 : 0.0;
        if (pinId === 'Qbar') return this.state.qbar ? 5.0 : 0.0;
        return super.getPinVoltage(pinId);
    }

    // 12.4 v2: numeric UI state for SAB slot {i0: q, i1: qbar} (via getSyncState snapshot).
    uiState() {
        const s: any = (typeof (this as any).getSyncState === 'function')
            ? ((this as any).getSyncState() || {}) : ((this as any).state || {});
        return {
            f: {},
            i: {q: (s.q ? 1 : 0), qbar: (s.qbar ? 1 : 0)},
        };
    }
    validate(component: any, graph: Map<string, string[]>, validator?: any) {
        const pinD = graph.get(`${component.id}.D`);
        const pinClk = graph.get(`${component.id}.CLK`);
        const pinS = graph.get(`${component.id}.S`);
        const pinR = graph.get(`${component.id}.R`);
        const pinQ = graph.get(`${component.id}.Q`);

        if ((!pinD || pinD.length === 0) && (!pinClk || pinClk.length === 0) &&
            (!pinQ || pinQ.length === 0) && (!pinR || pinR.length === 0) && (!pinS || pinS.length === 0)) {
            return createValidationIssue({
                ruleId: 'logic-d-flipflop-dsr-connection-check',
                severity: 'warn',
                message: `⚠️ [D Flip-Flop (Set/Reset) ${component.id}] Warning: No pins are connected.`,
                compIds: [component.id],
                remediation: 'Wire the D, CLK, Q, S, and R pins as required by the design.',
                autoFix: true,
            });
        }
        return null;
    }
}
