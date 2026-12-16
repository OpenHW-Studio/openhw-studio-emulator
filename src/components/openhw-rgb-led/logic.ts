import { BaseComponent } from '../BaseComponent';

export class RGBLEDLogic extends BaseComponent {
    private isAnode = false;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = { r: 0, g: 0, b: 0 };
        this.isAnode = manifest.attrs?.common === 'anode';
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.state = { r: 0, g: 0, b: 0 };
    }

    onPinStateChange() {
        // RGB LED calculates intensity relative to common pin
        const commonIsAnode = this.isAnode;
        const comVolt = this.getPin('COM');

        let vr = this.getPin('R');
        let vg = this.getPin('G');
        let vb = this.getPin('B');

        let r = 0, g = 0, b = 0;

        if (commonIsAnode) { // Common is Anode (5V)
            r = Math.max(0, comVolt - vr);
            g = Math.max(0, comVolt - vg);
            b = Math.max(0, comVolt - vb);
        } else { // Common is Cathode (0V)
            r = Math.max(0, vr - comVolt);
            g = Math.max(0, vg - comVolt);
            b = Math.max(0, vb - comVolt);
        }

        // Map 0-5V to 0-255 RGB space
        this.state.r = Math.min(255, Math.max(0, Math.floor((r / 5.0) * 255)));
        this.state.g = Math.min(255, Math.max(0, Math.floor((g / 5.0) * 255)));
        this.state.b = Math.min(255, Math.max(0, Math.floor((b / 5.0) * 255)));

        this.stateChanged = true;
    }

    onPWMSignal(pinId: string, frequencyHz: number, dutyCycle: number, pulseUs: number) {
        if (typeof dutyCycle !== 'number' || !Number.isFinite(dutyCycle)) return;
        if (pinId === 'R' || pinId === 'G' || pinId === 'B') {
            // dutyCycle is 0.0 to 1.0. Map to 0-255
            const mappedVal = Math.min(255, Math.max(0, Math.floor(dutyCycle * 255)));
            
            // For common anode, the pin sinks current. So a HIGH duty cycle means the LED is OFF!
            const effectiveBrightness = this.isAnode ? (255 - mappedVal) : mappedVal;
            
            if (pinId === 'R') this.state.r = effectiveBrightness;
            if (pinId === 'G') this.state.g = effectiveBrightness;
            if (pinId === 'B') this.state.b = effectiveBrightness;
            
            this.stateChanged = true;
        }
    }

    // 12.4 v2: numeric UI state for SAB slot { f0: r, f1: g, f2: b }.
    uiState() {
        return {
            f: {
                r: Number(this.state?.r || 0),
                g: Number(this.state?.g || 0),
                b: Number(this.state?.b || 0),
            },
            i: {},
        };
    }

    validate(_component: any, _graph: Map<string, string[]>) {
        return null;
    }
}
