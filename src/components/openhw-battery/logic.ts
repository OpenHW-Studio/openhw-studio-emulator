import { BaseComponent } from '../BaseComponent';
import { createValidationIssue } from '../component-schema.js';
import type { AnalogDevice, AnalogSolverLike } from '../../core/extensions';

// Solver-path series resistance (Ω): the legacy update() model has no
// internal resistance — this ESR only exists so the V stamp is not an
// ideal short across the load. Not used by update().
const BATTERY_SERIES_OHMS = 0.1;

export class BatteryLogic extends BaseComponent implements AnalogDevice {
    private _analogSolver: AnalogSolverLike | null = null;
    private _analogSourceElement: string | null = null;
    // Sim-time discharge: dt derives from cpuCycles (16M cycles = 1 sim-s).
    lastUpdate = Date.now(); // legacy wall seed (pre-first-tick only)
    private lastUpdateCycles: number | null = null;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        const capacity = parseFloat(manifest.attrs?.capacityMah || '2000');
        const charge = parseFloat(manifest.attrs?.currentChargeMah || '2000');
        const voltage = parseFloat(manifest.attrs?.nominalVoltage || '3.7');
        this.state = {
            capacity,
            charge,
            voltage,
            isDead: false
        };
        if (this.pins['VCC']) {
            this.pins['VCC'].voltage = voltage;
            this.pins['VCC'].mode = 'OUTPUT';
        }
        if (this.pins['GND']) {
            this.pins['GND'].voltage = 0.0;
            this.pins['GND'].mode = 'OUTPUT';
        }
    }

    update(cpuCycles: number, currentWires: any[], allComponents: BaseComponent[], totalCurrentDraw: number = 0) {
        // Cycle-based dt (deterministic, pause-safe); wall fallback pre-first-tick.
        let dtHours: number;
        if (this.lastUpdateCycles === null) {
            const now = Date.now();
            dtHours = (now - this.lastUpdate) / (1000 * 60 * 60);
            this.lastUpdate = now;
            this.lastUpdateCycles = cpuCycles;
        } else {
            dtHours = Math.max(0, cpuCycles - this.lastUpdateCycles) / 16000000 / 3600;
            this.lastUpdateCycles = cpuCycles;
        }

        if (this.state.isDead) {
            this.setPinVoltage('VCC', 0.0);
            this.setPinVoltage('GND', 0.0);
            return;
        }

        // Calculate load current dynamically if telemetry is enabled
        let currentDrawA = 0.0;
        if (this.telemetryEnabled) {
            const targetPin = `${this.id}:VCC`;
            const visitedPins = new Set<string>();
            const queue = [targetPin];
            visitedPins.add(targetPin);

            while (queue.length > 0) {
                const currentPin = queue.shift()!;
                for (const wire of currentWires) {
                    if (wire.from === currentPin || wire.to === currentPin) {
                        const nextPin = wire.from === currentPin ? wire.to : wire.from;
                        const normNext = nextPin.trim();
                        if (!visitedPins.has(normNext)) {
                            visitedPins.add(normNext);
                            queue.push(normNext);
                        }
                    }
                }
            }

            const visitedComps = new Set<string>();
            for (const pin of visitedPins) {
                const parts = pin.split(':');
                if (parts.length < 2) continue;
                const compId = parts[0];
                const pinName = parts.slice(1).join(':');

                if (compId === this.id || visitedComps.has(compId)) continue;

                const inst = this.findInstance(allComponents, compId);
                if (!inst) continue;

                visitedComps.add(compId);

                if (inst.type.includes('led')) {
                    if (pinName === 'A' && typeof inst.state.current === 'number') {
                        currentDrawA += inst.state.current;
                    }
                } else if (inst.type.includes('resistor')) {
                    if (typeof inst.state.current === 'number') {
                        const otherPin = pinName === 'p1' ? 'p2' : 'p1';
                        if (!visitedPins.has(`${compId}:${otherPin}`)) {
                            currentDrawA += inst.state.current;
                        }
                    }
                } else if (inst.type.includes('a4988')) {
                    if (pinName === 'VMOT') {
                        currentDrawA += inst.state.active ? 1.0 : 0.05;
                    }
                } else if (inst.type.includes('servo')) {
                    if (pinName === 'V+' || pinName === 'VCC') {
                        if (inst.state.angle !== undefined && (inst as any).targetAngle !== undefined) {
                            const isMoving = Math.abs(inst.state.angle - ((inst as any).targetAngle ?? inst.state.angle)) > 0.1;
                            currentDrawA += isMoving ? 0.5 : 0.01;
                        } else {
                            currentDrawA += 0.01;
                        }
                    }
                } else if (inst.type.includes('motor-driver') || inst.type.includes('l293d')) {
                    if (pinName === '12V' || pinName === 'VCC' || pinName === '5V') {
                        currentDrawA += inst.state.active ? 0.8 : 0.01;
                    }
                }
            }
        }

        // Discharge based on total current draw
        const currentDrawMA = currentDrawA * 1000;
        const consumption = currentDrawMA * dtHours; 
        let newCharge = this.state.charge - consumption;

        let currentVoltage = this.state.voltage;
        if (newCharge <= 0) {
            newCharge = 0;
            currentVoltage = 0.0;
            this.setState({ charge: 0, isDead: true, voltage: 0 });
        } else {
            // Basic discharge curve simulation
            const percentage = newCharge / this.state.capacity;
            currentVoltage = 3.2 + (percentage * 1.0); // 3.2V to 4.2V range
            this.setState({ charge: newCharge, voltage: currentVoltage });
        }

        this.setPinVoltage('VCC', currentVoltage);
        this.setPinVoltage('GND', 0.0);
    }

    // Solver stamp (additive; update() above is unchanged): ideal V
    // source from the internal `${id}:__src` node to the GND pin node,
    // in series with BATTERY_SERIES_OHMS between the VCC pin node and
    // __src. Source value is state.voltage (nominalVoltage attr at
    // construction, then update()'s discharge-curve value).
    stamp(solver: AnalogSolverLike): void {
        this._analogSolver = solver;
        const volts = Number(this.state.voltage);
        this._analogSourceElement = solver.add(
            'V', `${this.id}_V`, `${this.id}:__src`, `${this.id}:GND`,
            Number.isFinite(volts) ? volts : 3.7);
        solver.add('R', `${this.id}_R_SERIES`, `${this.id}:VCC`, `${this.id}:__src`,
            BATTERY_SERIES_OHMS);
    }

    onParamsChanged(params: Readonly<Record<string, number>>): void {
        let volts: number | undefined;
        if (params.voltage !== undefined && Number.isFinite(params.voltage)) {
            volts = params.voltage;
        } else if (params.chargeMah !== undefined && Number.isFinite(params.chargeMah)) {
            // Existing discharge curve from update(): 3.2 V + 1.0·(charge/capacity).
            const capacity = Number(this.state.capacity);
            volts = params.chargeMah <= 0 || !(capacity > 0)
                ? 0
                : 3.2 + (params.chargeMah / capacity) * 1.0;
        }
        if (volts === undefined) return;
        this.state.voltage = volts;
        if (this._analogSolver && this._analogSourceElement) {
            this._analogSolver.set(this._analogSourceElement, volts);
        }
    }

    onCustomTelemetry() {
        this.setCustomTelemetry({
            percentage: Math.round((this.state.charge / this.state.capacity) * 100),
            voltage: this.state.voltage.toFixed(2) + 'V',
            status: this.state.isDead ? 'Empty' : 'Discharging'
        });
    }

    // 12.4 v2: numeric UI state for SAB slot {f0: voltage, f1: charge} (via getSyncState snapshot).
    uiState() {
        const s: any = (typeof (this as any).getSyncState === 'function')
            ? ((this as any).getSyncState() || {}) : ((this as any).state || {});
        return {
            f: {voltage: Number(s.voltage ?? 0), charge: Number(s.charge ?? 0)},
            i: {},
        };
    }
    validate(component: any, graph: Map<string, string[]>, validator?: any) {
        const vccNode = `${component.id}.VCC`;
        const gndNode = `${component.id}.GND`;
        if (validator.findResistanceBetween(vccNode, gndNode) < 1.0) {
            return createValidationIssue({
                ruleId: 'battery-short-circuit-check',
                severity: 'error',
                message: `🔥 [Battery ${component.id}] Dead short detected! Battery will overheat and catch fire.`,
                compIds: [component.id],
                remediation: 'Remove the short or add a proper load path.',
                autoFix: false,
            });
        }
        return null;
    }
}
