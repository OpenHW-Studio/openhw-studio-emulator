import { BaseComponent } from '../BaseComponent';
import { createValidationIssue } from '../component-schema.js';

export class HC595Logic extends BaseComponent {
    private srclkLast = false;
    private rclkLast  = false;
    private oeLast    = false;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = {
            shiftReg:    0,
            storageReg:  0,
            outputs:     0,
        };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.srclkLast = false;
        this.rclkLast = false;
        this.oeLast = false;
        this.state = { shiftReg: 0, storageReg: 0, outputs: 0 };
    }

    onPinStateChange(pinId: string, isHigh: boolean, _cpuCycles: number): void {
        const pin = pinId.toLowerCase();

        switch (pin) {
            case 'srclr':
                if (!isHigh) {
                    this.state.shiftReg = 0;
                    this.setPin('q7s', 0);
                    this.stateChanged = true;
                }
                break;
            case 'oe':
                if (this.oeLast !== isHigh) {
                    this.oeLast = isHigh;
                    this.updateOutputPins();
                }
                break;
            case 'srclk': {
                const rising = isHigh && !this.srclkLast;
                this.srclkLast = isHigh;
                if (rising) {
                    const serBit = this.getPinVoltage('ser') > 0.5 ? 1 : 0;
                    const q7out  = (this.state.shiftReg >> 7) & 0x01;
                    this.state.shiftReg = ((this.state.shiftReg << 1) | serBit) & 0xFF;
                    this.setPin('q7s', q7out ? 5.0 : 0.0);
                    this.stateChanged = true;
                }
                break;
            }
            case 'rclk': {
                const rising = isHigh && !this.rclkLast;
                this.rclkLast = isHigh;
                if (rising) {
                    this.state.storageReg = this.state.shiftReg;
                    this.updateOutputPins();
                }
                break;
            }
        }
    }

    onSPIByte(data: number): number {
        const q7sByte = this.state.shiftReg & 0xFF;
        this.state.shiftReg = data & 0xFF;
        this.setPin('q7s', (q7sByte >> 7) & 0x01 ? 5.0 : 0.0);
        this.stateChanged = true;
        return q7sByte;
    }

    private updateOutputPins(): void {
        const oeEnabled = this.getPinVoltage('oe') < 0.5;
        const sr = oeEnabled ? this.state.storageReg : 0;
        this.state.outputs = sr;

        for (let i = 0; i < 8; i++) {
            this.setPin(`q${i}`, (sr >> i) & 0x01 ? 5.0 : 0.0);
        }
        this.stateChanged = true;
    }

    getSyncState() {
        return { ...this.state };
    }

    // 12.4 v2: numeric UI state for SAB slot {i0: latched} (via getSyncState snapshot).
    uiState() {
        const s: any = (typeof (this as any).getSyncState === 'function')
            ? ((this as any).getSyncState() || {}) : ((this as any).state || {});
        return {
            f: {},
            i: {latched: (s.latched ? 1 : 0)},
        };
    }
    validate(component: any, graph: Map<string, string[]>, validator?: any) {
        {
const oeConnected = graph.get(`${component.id}.oe`);
        if (!oeConnected || oeConnected.length === 0) {
            return createValidationIssue({
                ruleId: 'shift-register-floating-oe',
                severity: 'warn',
                message: `⚠️ [Shift Register ${component.id}] Warning: Output Enable (OE) pin is floating. It should be tied to GND to enable outputs, or driven by the MCU.`,
                compIds: [component.id],
                remediation: 'Tie OE to GND or drive it from a control pin.',
                autoFix: true,
            });
        }
        return null;
        }

        /* --- next rule --- */
        {
const clearConnected = graph.get(`${component.id}.srclr`);
        if (!clearConnected || clearConnected.length === 0) {
            return createValidationIssue({
                ruleId: 'shift-register-floating-srclr',
                severity: 'warn',
                message: `⚠️ [Shift Register ${component.id}] Warning: Clear (SRCLR) pin is floating. It should be tied to VCC to prevent random resets.`,
                compIds: [component.id],
                remediation: 'Tie SRCLR to VCC or drive it from a control pin.',
                autoFix: true,
            });
        }
        return null;
        }
}
}
