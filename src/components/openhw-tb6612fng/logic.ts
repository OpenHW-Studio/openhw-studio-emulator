import { PWMProtocol } from '../../protocol-handlers/pwm-device';
import { disconnectedPins, driveLogicPin, issue } from '../bridge-drive';

// TB6612FNG — dual H-bridge DC motor driver.
// Each channel takes a PWM speed input plus two direction pins and drives a
// motor pair (AO1/AO2, BO1/BO2). STBY low puts both bridges in coast mode.
// Truth table: IN1=1,IN2=0 forward; 0,1 reverse; 0,0 coast; 1,1 brake.

export class TB6612FNGLogic extends PWMProtocol {
    private in1 = [false, false];
    private in2 = [false, false];
    private standby = true;
    private speed = [0, 0];

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = {
            ...this.state,
            standby: true, speedA: 0, speedB: 0, dirA: 'coast', dirB: 'coast',
        };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.in1 = [false, false];
        this.in2 = [false, false];
        this.standby = true;
        this.speed = [0, 0];
        this.lastDriven = [undefined, undefined];
        this.state = {
            ...this.state,
            standby: true, speedA: 0, speedB: 0, dirA: 'coast', dirB: 'coast',
        };
    }

    getPWMPinNames(): string[] { return ['PWMA', 'PWMB']; }

    onPWMSignal(pinId: string, frequencyHz: number, dutyCycle: number): void {
        const channel = pinId.toUpperCase() === 'PWMB' ? 1 : 0;
        this.speed[channel] = Math.max(0, Math.min(1, dutyCycle));
        this.apply(channel, frequencyHz);
    }

    onPinStateChange(pinId: string, isHigh: boolean): void {
        const name = pinId.toUpperCase();
        if (name === 'STBY') this.standby = isHigh;
        else if (name === 'AIN1') this.in1[0] = isHigh;
        else if (name === 'AIN2') this.in2[0] = isHigh;
        else if (name === 'BIN1') this.in1[1] = isHigh;
        else if (name === 'BIN2') this.in2[1] = isHigh;
        else return;
        this.apply(0);
        this.apply(1);
    }

    private directionName(channel: number): string {
        if (!this.standby) return 'standby';
        if (this.in1[channel] && !this.in2[channel]) return 'forward';
        if (!this.in1[channel] && this.in2[channel]) return 'reverse';
        if (this.in1[channel] && this.in2[channel]) return 'brake';
        return 'coast';
    }

    private lastDriven: Array<[boolean, boolean] | undefined> = [undefined, undefined];

    private apply(channel: number, _frequencyHz?: number): void {
        const dir = this.directionName(channel);
        const prefix = channel === 0 ? 'AO' : 'BO';
        const active = this.speed[channel] > 0 && (dir === 'forward' || dir === 'reverse');
        const out1 = dir === 'brake' || (active && dir === 'forward');
        const out2 = dir === 'brake' || (active && dir === 'reverse');
        // Skip redundant drives: runners re-enter apply() from nested
        // repropagates triggered by driveLogicPin itself, so unconditional
        // re-driving recursed the AVR worker stack to death on Uno.
        const last = this.lastDriven[channel];
        if (last && last[0] === out1 && last[1] === out2) return;
        this.lastDriven[channel] = [out1, out2];
        driveLogicPin(this, `${prefix}1`, out1);
        driveLogicPin(this, `${prefix}2`, out2);
        this.setState({
            standby: this.standby,
            speedA: dir === 'forward' || dir === 'reverse' ? this.speed[0] : 0,
            speedB: dir === 'forward' || dir === 'reverse' ? this.speed[1] : 0,
            dirA: this.directionName(0), dirB: this.directionName(1),
        });
    }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            standby: this.standby, dirA: this.directionName(0), dirB: this.directionName(1),
            speedA: Number(this.speed[0].toFixed(3)), speedB: Number(this.speed[1].toFixed(3)),
        });
    }

    uiState() {
        return {
            f: { speedA: Number(this.state.speedA || 0), speedB: Number(this.state.speedB || 0) },
            i: { standby: this.standby ? 1 : 0 },
        };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VM', 'VCC', 'GND', 'STBY', 'PWMA', 'AIN1', 'AIN2']);
        if (missing.length) return issue('tb6612-wiring', `⚠️ [TB6612FNG ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire motor supply, logic power and control pins.');
        return null;
    }
}
