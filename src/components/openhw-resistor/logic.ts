import { BaseComponent } from '../BaseComponent';
import type { AnalogDevice, AnalogSolverLike } from '../../core/extensions';

export class ResistorLogic extends BaseComponent implements AnalogDevice {
    private _analogSolver: AnalogSolverLike | null = null;
    private _analogElement: string | null = null;
    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = {
            current: 0,
            voltageDrop: 0,
            power: 0,
            glow: false,
            vHistory: []
        };
    }

    getConductance() {
        const resistance = parseFloat(this.state.value || this.state.resistance || 1000);
        return resistance > 0 ? 1 / resistance : 1000; // Cap at 1mOhm
    }

    // Ω value for the solver stamp. Same precedence as getConductance()
    // (state.value → state.resistance), then attrs (manifest `value`,
    // default '220'), then the legacy 1000 Ω fallback. The solver path is
    // additive only: update()/getConductance() math above is unchanged.
    private analogResistance(): number {
        const raw = this.state.value || this.state.resistance
            || this.attrs?.value || this.attrs?.resistance || 1000;
        const r = parseFloat(raw);
        return Number.isFinite(r) && r > 0 ? r : 1000;
    }

    stamp(solver: AnalogSolverLike): void {
        this._analogSolver = solver;
        this._analogElement = solver.add(
            'R', `${this.id}_R`, `${this.id}:p1`, `${this.id}:p2`, this.analogResistance());
    }

    onParamsChanged(params: Readonly<Record<string, number>>): void {
        const r = params.resistance ?? params.value;
        if (r === undefined || !Number.isFinite(r) || r <= 0) return;
        this.state.value = r;
        if (this._analogSolver && this._analogElement) {
            this._analogSolver.set(this._analogElement, r);
        }
    }

    update() {
        const v1 = this.getPinVoltage('p1');
        const v2 = this.getPinVoltage('p2');
        const resistance = parseFloat(this.state.value || this.state.resistance || 1000);
        
        const vDiff = Math.abs(v1 - v2);
        const current = resistance > 0 ? vDiff / resistance : 0;

        const power = current * vDiff;
        const vHistory = [...(this.state.vHistory || []).slice(-19), vDiff];

        this.setState({
            voltageDrop: vDiff,
            current: current,
            power: power,
            glow: power > 0.2, // Glow if > 200mW
            vHistory
        });
    }

    onCustomTelemetry() {
        this.setCustomTelemetry({
            voltageDrop: this.state.voltageDrop.toFixed(2) + ' V',
            current: (this.state.current * 1000).toFixed(2) + ' mA',
            power: (this.state.power * 1000).toFixed(2) + ' mW'
        });
    }

    // 12.4 v2: numeric UI state for SAB slot { f0: voltageDrop, f1: current, i0: glow }.
    uiState() {
        return {
            f: {
                voltageDrop: Number(this.state?.voltageDrop || 0),
                current: Number(this.state?.current || 0),
            },
            i: { glow: this.state?.glow ? 1 : 0 },
        };
    }

    validate(_component: any, _graph: Map<string, string[]>) {
        return null;
    }
}
