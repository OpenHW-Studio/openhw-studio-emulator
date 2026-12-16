import { BaseComponent } from '../BaseComponent';
import { createValidationIssue } from '../component-schema.js';

export class HC165Logic extends BaseComponent {
    private cpLast = false;
    private plLast = false;
    private lastEdgeCycle = -1;
    private lastUpdateCycle = 0;

    /** Runner fine-slicing gate: true shortly after CP/PL edges so Q7
     *  drives land inside fast guest clock windows (µs-scale shifts). */
    public isTransactionActive(): boolean {
        return this.lastEdgeCycle >= 0 && this.lastUpdateCycle - this.lastEdgeCycle < 20_000_000;
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.cpLast = false;
        this.plLast = false;
        this.lastEdgeCycle = -1;
        this.lastUpdateCycle = 0;
        this.state = { shiftReg: 0 };
        try { this.updateOutputs(); } catch { /* pins may init later */ }
    }

    update(cycles: number): void {
        this.lastUpdateCycle = Number(cycles) || 0;
        // Level-sensitive parallel load (real 74HC165: while PL is LOW
        // the shift register asynchronously follows the inputs). Edge
        // dispatch alone misses loads where PL is already LOW at
        // pinMode time (no fall ever publishes — pinMode drives the
        // reset-ODR 0 level), so re-latch by level every tick.
        try {
            if (this.getPinVoltage('pl') < 0.5) {
                let val = 0;
                for (let i = 0; i < 8; i++) {
                    if (this.getPinVoltage(`d${i}`) > 0.5) val |= (1 << i);
                }
                if (val !== this.state.shiftReg) {
                    this.state.shiftReg = val;
                    this.updateOutputs();
                    this.stateChanged = true;
                }
            }
        } catch { /* level latch never breaks sim */ }
    }

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = {
            shiftReg: 0,
        };
        try { this.updateOutputs(); } catch { /* pins may init later */ }
    }

    update(): void {
        // Level-sensitive parallel load (datasheet): while PL is held low
        // the register continuously follows the parallel inputs. The
        // edge-driven path in onPinStateChange misses the case where PL
        // simply starts (or stays) low from pinMode with no transition.
        if (this.getPinVoltage('pl') <= 0.5) {
            let val = 0;
            for (let i = 0; i < 8; i++) {
                if (this.getPinVoltage(`d${i}`) > 0.5) val |= (1 << i);
            }
            if (val !== this.state.shiftReg) {
                this.state.shiftReg = val;
                this.updateOutputs();
                this.stateChanged = true;
            }
        }
    }

    onPinStateChange(pinId: string, isHigh: boolean, _cpuCycles: number): void {
        const pin = pinId.toLowerCase();
        if (pin === 'cp' || pin === 'pl') this.lastEdgeCycle = Number(_cpuCycles) || 0;

        if (pin === 'pl') {
            this.plLast = isHigh;
            if (!isHigh) {
                // Sampling (PL low)
                let val = 0;
                for (let i = 0; i < 8; i++) {
                    const dHigh = this.getPinVoltage(`d${i}`) > 0.5;
                    if (dHigh) val |= (1 << i);
                }
                this.state.shiftReg = val;
                this.updateOutputs();
                this.stateChanged = true;
            }
        } else if (pin === 'cp') {
            const rising = isHigh && !this.cpLast;
            this.cpLast = isHigh;

            if (rising) {
                const plHigh = this.getPinVoltage('pl') > 0.5;
                const ceLow = this.getPinVoltage('ce') < 0.5;

                if (plHigh && ceLow) {
                    // Shifting
                    const dsBit = this.getPinVoltage('ds') > 0.5 ? 1 : 0;
                    this.state.shiftReg = ((this.state.shiftReg << 1) | dsBit) & 0xFF;
                    this.updateOutputs();
                    this.stateChanged = true;
                }
            }
        } else if (pin === 'ce') {
            // Clock enable is active low, its level is checked during CP rising edge
        } else if (pin.startsWith('d') && pin.length === 2) {
            const plHigh = this.getPinVoltage('pl') > 0.5;
            if (!plHigh) {
                // If PL is low, input changes immediately affect the register
                let val = 0;
                for (let i = 0; i < 8; i++) {
                    const dHigh = this.getPinVoltage(`d${i}`) > 0.5;
                    if (dHigh) val |= (1 << i);
                }
                this.state.shiftReg = val;
                this.updateOutputs();
                this.stateChanged = true;
            }
        }
    }

    private updateOutputs(): void {
        const q7 = (this.state.shiftReg >> 7) & 0x01;
        this.setPin('q7', q7 ? 5.0 : 0.0);
        this.setPin('q7n', q7 ? 0.0 : 5.0);
        // Drive the wired board pins (runner bus service, same contract
        // as HX711 DT): setPinVoltage alone never reaches the MCU's
        // input latch on ARM runners (board nets are engine-owned), so
        // Q7 read back as a permanent 0 on STM32F1.
        try {
            (this as any)._drivingBus = true;
            (this as any)._lastDrivenVoltage = q7 ? 5.0 : 0.0;
            const pairs: Array<[string, boolean]> = [['q7', q7 === 1], ['q7n', q7 !== 1]];
            for (const [pinName, high] of pairs) {
                const bp = (this as any)._boardPinFor?.(pinName) ?? (this as any)._boardNetOf?.(pinName);
                if (bp && typeof (this as any)._driveBoardPin === 'function') {
                    (this as any)._driveBoardPin(bp, high);
                }
            }
            try { (this as any)._simUpdatePhysics?.(); } catch { /* ignore */ }
        } catch { /* drive never breaks sim */ }
    }

    getSyncState() {
        return { ...this.state };
    }

    // 12.4 v2: numeric UI state for SAB slot {i0: loaded} (via getSyncState snapshot).
    uiState() {
        const s: any = (typeof (this as any).getSyncState === 'function')
            ? ((this as any).getSyncState() || {}) : ((this as any).state || {});
        return {
            f: {},
            i: {loaded: (s.loaded ? 1 : 0)},
        };
    }
    validate(component: any, graph: Map<string, string[]>, validator?: any) {
        {
const ceConnected = graph.get(`${component.id}.ce`);
        if (!ceConnected || ceConnected.length === 0) {
            return createValidationIssue({
                ruleId: 'hc165-floating-ce',
                severity: 'warn',
                message: `⚠️ [Shift Register ${component.id}] Warning: Clock Enable (CE) pin is floating. It should be tied to GND to enable shifting, or driven by the MCU.`,
                compIds: [component.id],
                remediation: 'Tie CE to GND or drive it from a control pin.',
                autoFix: true,
            });
        }
        return null;
        }

        /* --- next rule --- */
        {
const plConnected = graph.get(`${component.id}.pl`);
        if (!plConnected || plConnected.length === 0) {
            return createValidationIssue({
                ruleId: 'hc165-floating-pl',
                severity: 'warn',
                message: `⚠️ [Shift Register ${component.id}] Warning: Parallel Load (PL) pin is floating. It should be driven by the MCU to control when data is latched.`,
                compIds: [component.id],
                remediation: 'Drive PL from a control pin (pulse LOW to load).',
                autoFix: false,
            });
        }
        return null;
        }
}
}
