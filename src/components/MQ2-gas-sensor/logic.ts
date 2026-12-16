import { BaseComponent } from '../BaseComponent';
import type { StepContext } from '../../core/types';

export class GasSensorLogic extends BaseComponent {
    private lastOutputTime: number = 0;
    private isUpdating: boolean = false;
    private _lastVcc = -1;

    // The constructor's updateVoltages() runs before the VCC rail reaches
    // the pin store (pin voltage 0 -> 5.0V fallback), and not every runner
    // fires onPinStateChange for supply pins. Recompute AO/DO when the
    // actual VCC voltage arrives/changes so a 3.3V rail scales correctly
    // instead of sticking at the 5V-fallback output.
    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.lastOutputTime = 0;
        this.isUpdating = false;
        this._lastVcc = -1;
        const threshold = Number(this.attrs?.threshold ?? 300);
        const gasLevel = Number(this.attrs?.gasLevel ?? 0);
        this.state = { threshold, gasLevel, limitExceeded: gasLevel > threshold };
        this.updateVoltages();
    }

    update(_cpuCyclesOrCtx: number | StepContext, _legacyWires?: any[], _legacyInstances?: any): void {
        try {
            const vcc = this.getPinVoltage('VCC');
            if (vcc > 0.01 && Math.abs(vcc - this._lastVcc) > 0.01) {
                this._lastVcc = vcc;
                this.updateVoltages();
            }
        } catch { /* tick sampling never breaks the model */ }
    }

    constructor(id: string, manifest: any) {
        super(id, manifest);

        // Initialize default state
        const threshold = Number(this.attrs?.threshold ?? this.state?.threshold ?? 300);
        const gasLevel = Number(this.attrs?.gasLevel ?? this.state?.gasLevel ?? 0);

        this.state = {
            ...this.state,
            threshold,
            gasLevel,                           // Analog value 0-1023
            limitExceeded: gasLevel > threshold // Digital value
        };

        this.updateVoltages();
    }

    public getConnectedBoardPin(): string | null {
        if ((this as any)._connectedPin != null) return (this as any)._connectedPin;
        try {
            const netOf = (this as any)._boardNetOf;
            if (typeof netOf === 'function') {
                const pin = netOf('DO');
                if (pin) { (this as any)._connectedPin = pin; return pin; }
            }
        } catch { /* fall through to legacy scan */ }
        const runner = this._simCpu?._avrRunner;
        if (runner?.currentWires) {
            for (const wire of runner.currentWires) {
                const from: string = wire.from || '';
                const to: string = wire.to || '';
                if (from === `${this.id}:DO` || from === `${this.id}.DO`) {
                    const parts = to.split(/[:\.]/);
                    const pin = parts[1] ?? null;
                    if (pin) {
                        (this as any)._connectedPin = pin;
                        return pin;
                    }
                } else if (to === `${this.id}:DO` || to === `${this.id}.DO`) {
                    const parts = from.split(/[:\.]/);
                    const pin = parts[1] ?? null;
                    if (pin) {
                        (this as any)._connectedPin = pin;
                        return pin;
                    }
                }
            }
        }
        return null;
    }

    public getBoardPin(): string | null {
        return this.getConnectedBoardPin();
    }

    onEvent(event: any) {
        if (event.type === 'gas_level' || event.type === 'SET_ATTR') {
            const val = event.value !== undefined ? event.value : (event.key === 'gasLevel' ? event.value : this.state.gasLevel);
            const level = Math.max(0, Math.min(1023, Math.round(Number(val))));
            const threshold = Number(this.attrs?.threshold ?? this.state?.threshold ?? 300);
            const limitExceeded = level > threshold;

            this.setState({
                gasLevel: level,
                threshold,
                limitExceeded
            });

            this.updateVoltages();
        }
    }

    private updateVoltages() {
        if (this.isUpdating) return;
        this.isUpdating = true;
        try {
            const vcc = this.getPinVoltage('VCC') || this.getPinVoltage('5V') || 5.0;
            const gnd = this.getPinVoltage('GND');

            const hasPower = (vcc - gnd) >= 3.0;

            const gasLevel = Number(this.state?.gasLevel ?? 0);
            const threshold = Number(this.attrs?.threshold ?? this.state?.threshold ?? 300);
            const limitExceeded = gasLevel > threshold;

            const analogVoltage = hasPower ? (gasLevel / 1023) * vcc : 0.0;

            // DO outputs LOW (0V) when limit exceeded (Active Low like LM393 comparator on MQ-2 modules)
            // If not powered or gas below threshold, DO is HIGH (5V)
            const digitalVoltage = hasPower ? (limitExceeded ? 0.0 : vcc) : 0.0;

            (this as any)._drivingBus = true;
            (this as any)._lastDrivenVoltage = digitalVoltage;

            this.setPin('AO', analogVoltage);
            this.setPin('DO', digitalVoltage);

            const isHigh = digitalVoltage > 1.8;
            const boardPin = this.getConnectedBoardPin();
            if (boardPin && typeof (this as any)._driveBoardPin === 'function') {
                (this as any)._driveBoardPin(boardPin, isHigh);
            } else if (boardPin && typeof (this as any)._setAvrPinDirect === 'function') {
                (this as any)._setAvrPinDirect(boardPin, isHigh);
            }

            if ((this as any)._simUpdatePhysics) {
                (this as any)._simUpdatePhysics();
            }
        } finally {
            this.isUpdating = false;
        }
    }

    onPinStateChange(pinId: string, isHigh: boolean, cpuCycles: number) {
        if (pinId === 'VCC' || pinId === '5V' || pinId === 'GND') {
            this.updateVoltages();
        }
    }

    // 12.4 v2: numeric UI state for SAB slot {f0: gasLevel, i0: limitExceeded} (via getSyncState snapshot).
    uiState() {
        const s: any = (typeof (this as any).getSyncState === 'function')
            ? ((this as any).getSyncState() || {}) : ((this as any).state || {});
        return {
            f: {gasLevel: Number(s.gasLevel ?? 0)},
            i: {limitExceeded: (s.limitExceeded ? 1 : 0)},
        };
    }
    validate(component: any, graph: Map<string, string[]>, validator?: any) {
        // Original rule used a (comp, wires) signature; wires aren't available
        // here — derive connectivity from graph keys instead (same semantics).
        const connectedPins = [...graph.keys()];
        void validator;
        const hasVCC = connectedPins.includes(`${component.id}:VCC`);
        const hasGND = connectedPins.includes(`${component.id}:GND`);
        const hasOut = connectedPins.includes(`${component.id}:DO`) || connectedPins.includes(`${component.id}:AO`);

        if (!hasVCC || !hasGND) {
            return `Gas Sensor ${component.id} requires VCC and GND connections to function`;
        }
        if (!hasOut) {
            return `Gas Sensor ${component.id} has no output pins (DO or AO) connected`;
        }
        return null;
    }
}
