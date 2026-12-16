import { BaseComponent } from '../BaseComponent';

export class Wokwi7SegmentLogic extends BaseComponent {
    private numDigits: number;
    private isAnode: boolean;
    private segmentsList = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP'];

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.numDigits = parseInt(manifest.attrs?.digits || '1', 10);
        this.isAnode = manifest.attrs?.common === 'anode';
        
        this.state = this.getEmptyState();
    }

    private getEmptyState() {
        return {
            digitSegments: Array(this.numDigits).fill(null).map(() => ({
                A: false, B: false, C: false, D: false, E: false, F: false, G: false, DP: false
            })),
            colon: false
        };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    // Segment accumulation back to the constructor empty state.
    reset(): void {
        super.reset();
        this.state = this.getEmptyState();
    }

    private isPinActive(voltage: number) {
        return this.isAnode ? voltage > 2.5 : voltage < 2.5;
    }

    private isSegmentActive(voltage: number) {
        return this.isAnode ? voltage < 2.5 : voltage > 2.5;
    }

    private evaluateCurrentState() {
        for (let i = 0; i < this.numDigits; i++) {
            let digActive = false;
            if (this.numDigits === 1) {
                // For 1-digit, check COM.1 or COM.2
                const com1 = this.getPinVoltage('COM.1');
                const com2 = this.getPinVoltage('COM.2');
                const dig1 = this.getPinVoltage('DIG1'); // Fallback
                digActive = this.isPinActive(com1) || this.isPinActive(com2) || this.isPinActive(dig1);
            } else {
                const digPin = `DIG${i + 1}`;
                digActive = this.isPinActive(this.getPinVoltage(digPin));
            }

            if (digActive) {
                const digit = this.state.digitSegments[i];
                for (let s = 0; s < this.segmentsList.length; s++) {
                    const seg = this.segmentsList[s];
                    if (this.isSegmentActive(this.getPinVoltage(seg))) digit[seg] = true;
                }
            }
        }

        const colonVoltage = this.getPinVoltage('COLON');
        if (this.isSegmentActive(colonVoltage)) {
            this.state.colon = true;
        }
    }

    onPinStateChange(pinId: string, isHigh: boolean, cpuCycles: number) {
        // Accumulate segment states over the 16.6ms simulation frame
        this.evaluateCurrentState();
        this.stateChanged = true;
    }

    getSyncState() {
        // 1. Evaluate current state one last time before syncing (crucial for static states)
        this.evaluateCurrentState();
        
        // 2. Clone the accumulated state for the UI. The JSON round-trip used
        // here was the hottest allocation in this component (one parse +
        // one stringify per frame); the state shape is fixed and shallow, so
        // an explicit copy produces the same object graph without either.
        const digits = this.state.digitSegments;
        const clonedDigits = new Array(digits.length);
        for (let i = 0; i < digits.length; i++) {
            const d = digits[i];
            clonedDigits[i] = {
                A: d.A, B: d.B, C: d.C, D: d.D,
                E: d.E, F: d.F, G: d.G, DP: d.DP,
            };
        }
        const syncData = { digitSegments: clonedDigits, colon: this.state.colon };

        // Debug log to see if any digit is active
        const isAnyDigitOn = syncData.digitSegments && syncData.digitSegments.some((d: any) => Object.values(d).some(v => v === true));
        if (isAnyDigitOn) {
            console.log('[7SEG DEBUG] SyncData has active segments:', syncData.digitSegments);
        }

        // 3. Clear state for the next frame to prevent digits staying "stuck" on
        this.state = this.getEmptyState();
        
        return syncData;
    }

    onCustomTelemetry() {
        let activatedSegments = 0;
        let displayedDigits = 0;
        
        // Count active segments across all digits
        for (let i = 0; i < this.numDigits; i++) {
            const digit = this.state.digitSegments[i];
            let digitActive = false;
            for (const seg of this.segmentsList) {
                if (digit && digit[seg]) {
                    activatedSegments++;
                    digitActive = true;
                }
            }
            if (digitActive) displayedDigits++;
        }
        
        this.setCustomTelemetry({
            displayType: `${this.numDigits}-digit 7-segment ${this.isAnode ? 'common-anode' : 'common-cathode'}`,
            activeSegments: activatedSegments,
            displayedDigits: displayedDigits,
            colonActive: this.state.colon,
            totalDigits: this.numDigits,
        });
    }

    // 12.4 v2: numeric UI state for SAB slot { i0: colon }.
    uiState() {
        return {
            f: {},
            i: { colon: this.state?.colon ? 1 : 0 },
        };
    }

    validate(component: any, graph: Map<string, string[]>, validator?: any) {
        const numDigits = parseInt(component.attrs?.digits || '1', 10);
        const issues = [];

        // The manifest defines common pins as COM.1, COM.2, ... (not DIG1, DIG2)
        let anyComConnected = false;
        for (let i = 1; i <= numDigits; i++) {
            const node = `${component.id}.COM.${i}`;
            const edges = graph.get(node);
            const count = edges && edges.length > 0 ? edges.length
                : (validator?.getNeighbors ? validator.getNeighbors(node).length : 0);
            if (count > 0) {
                anyComConnected = true;
                break;
            }
        }

        if (!anyComConnected) {
            issues.push({
                ruleId: '7segment-common-and-segment-check',
                severity: 'warn',
                message: `[7-Segment ${component.id}] Common pin(s) (COM.1${numDigits > 1 ? '-COM.' + numDigits : ''}) are not connected. The display will not light up.\nConnect COM.1 (and COM.2) to Arduino GND for common-cathode mode.`,
                compIds: [component.id],
                remediation: 'Connect COM.1 and COM.2 to Arduino GND (common cathode) or 5V (common anode).',
                autoFix: true,
            });
        }

        return issues.length > 0 ? issues : null;
    }
}
