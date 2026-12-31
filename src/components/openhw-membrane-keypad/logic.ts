import { BaseComponent } from '../BaseComponent';
import { createValidationIssue } from '../component-schema.js';

// 4x4 Keypad matrix mapping (key → [rowPin, colPin]).
export const KEY_MATRIX: Record<string, [string, string]> = {
    '1': ['R1', 'C1'], '2': ['R1', 'C2'], '3': ['R1', 'C3'], 'A': ['R1', 'C4'],
    '4': ['R2', 'C1'], '5': ['R2', 'C2'], '6': ['R2', 'C3'], 'B': ['R2', 'C4'],
    '7': ['R3', 'C1'], '8': ['R3', 'C2'], '9': ['R3', 'C3'], 'C': ['R3', 'C4'],
    '*': ['R4', 'C1'], '0': ['R4', 'C2'], '#': ['R4', 'C3'], 'D': ['R4', 'C4'],
};

export class KeypadLogic extends BaseComponent {
    private pressCount = 0;
    private lastPressedKey: string | null = null;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = { pressedKey: null };
        // Programmatic placement: attrs.pressedKey holds the key down
        // from t=0 (same contact the UI 'press:<key>' event creates).
        const pk = String(manifest?.attrs?.pressedKey || '');
        if (KEY_MATRIX[pk]) {
            this.state = { pressedKey: pk, connectedPair: KEY_MATRIX[pk] };
            this.pressCount = 1;
            this.lastPressedKey = pk;
        }
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.pressCount = 0;
        this.lastPressedKey = null;
        this.state = { pressedKey: null };
        const pk = String(this.manifest?.attrs?.pressedKey || '');
        if (KEY_MATRIX[pk]) {
            this.state = { pressedKey: pk, connectedPair: KEY_MATRIX[pk] };
            this.pressCount = 1;
            this.lastPressedKey = pk;
        }
    }

    /** Matrix contacts as a conductance network: rows and columns are the
     * same pins the manifest exposes. Runners with a DC solve read this to
     * collapse the column pull-up while the firmware scans the pressed
     * row (the model itself stores no voltages). */
    getMnaPins() { return ['R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3', 'C4']; }

    /** The contact pair is DERIVED from pressedKey, never trusted from
     *  stored state: runners apply instance attrs into state AFTER
     *  construction (attrs.pressedKey arrives as a plain state field),
     *  which drops constructor-computed fields like connectedPair. */
    private derivedPair(): [string, string] | null {
        const pkState = (this.state as any)?.pressedKey;
        if (pkState !== undefined) {
            const pk = String(pkState || '');
            return KEY_MATRIX[pk] || null;
        }
        const pair = (this.state as any)?.connectedPair;
        return Array.isArray(pair) && pair.length === 2 ? pair : null;
    }

    getMnaStamps() {
        const pair = this.derivedPair();
        if (!pair) return [];
        // A pressed key is a mechanical contact: ~1k, like the pushbutton's
        // closed switch. Open keys contribute nothing.
        return [{ pins: [pair[0], pair[1]], g: 1000 }];
    }

    onEvent(event: string) {
        if (event.startsWith('press:')) {
            const key = event.split(':')[1];
            this.setState({ pressedKey: key, connectedPair: KEY_MATRIX[key] || null });
            if (key !== this.lastPressedKey) {
                this.pressCount++;
                this.lastPressedKey = key;
                this.stateChanged = true;
            }
        } else if (event === 'release') {
            this.setState({ pressedKey: null, connectedPair: null });
            this.lastPressedKey = null;
            this.stateChanged = true;
        }
    }

    update(): void {
        // Keep the derived pair visible in state/telemetry even when
        // pressedKey arrived via post-construction attrs application.
        const pair = this.derivedPair();
        if (pair && (this.state as any)?.connectedPair !== pair) {
            this.setState({ connectedPair: pair });
        }
    }

    onCustomTelemetry() {
        this.setCustomTelemetry({
            pressedKey: this.state.pressedKey || 'none',
            connectedPair: this.derivedPair(),
            totalKeyPresses: this.pressCount,
            matrixType: '4x4',
            keys: ['1', '2', '3', 'A', '4', '5', '6', 'B', '7', '8', '9', 'C', '*', '0', '#', 'D'],
        });
    }

    // 12.4 v2: numeric UI state for SAB slot {i0: keyAvailable} (via getSyncState snapshot).
    uiState() {
        const s: any = (typeof (this as any).getSyncState === 'function')
            ? ((this as any).getSyncState() || {}) : ((this as any).state || {});
        return {
            f: {},
            i: {keyAvailable: (s.keyAvailable ? 1 : 0)},
        };
    }
    validate(component: any, graph: Map<string, string[]>, validator?: any) {
        const pins = (component.pins || []).map((p: any) => p.id);
        const connectedCount = pins.filter((p: string) => ((validator ? validator.getNeighbors(`${component.id}.${p}`) : (graph.get(`${component.id}.${p}`) || []))).length > 0).length;

        if (connectedCount > 0 && connectedCount < pins.length) {
            return createValidationIssue({
                ruleId: 'membrane-keypad-connection-check',
                severity: 'warn',
                message: `⚠️ [Keypad ${component.id}] Partial Connection: Only ${connectedCount} out of ${pins.length} pins are wired. Keypads usually require all row and column pins to be connected.`,
                compIds: [component.id],
                remediation: 'Connect all keypad row and column pins.',
                autoFix: true,
            });
        }

        return null;
    }
}
