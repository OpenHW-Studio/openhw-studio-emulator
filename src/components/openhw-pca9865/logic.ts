import { BaseComponent } from '../BaseComponent';
import { I2CProtocol } from '../../protocol-handlers/index';

export class PCA9865Logic extends I2CProtocol {
    private pwmRegs = new Uint8Array(256);
    private i2cAddress = 0x40;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.state = {};
        const addrAttr = manifest.attrs?.i2cAddress || manifest.attrs?.i2c_address;
        if (addrAttr) {
            this.i2cAddress = (typeof addrAttr === 'number') ? addrAttr : parseInt(addrAttr, 16);
        }
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.pwmRegs.fill(0);
        const addrAttr = this.manifest?.attrs?.i2cAddress || this.manifest?.attrs?.i2c_address;
        this.i2cAddress = addrAttr
            ? ((typeof addrAttr === 'number') ? addrAttr : parseInt(addrAttr, 16))
            : 0x40;
        this.state = {};
    }

    // Keep the runner-visible address (getI2CAddress, used to attach the
    // engine-side device that ACKs) in sync with the address onI2CStart
    // claims (see PCA9685Logic).
    getI2CAddress(): number {
        return this.i2cAddress;
    }

    onI2CStart(address: number, read: boolean): boolean {
        const addr7 = (address > 0x7F) ? (address >> 1) : address;
        return addr7 === this.i2cAddress;
    }

    onI2CWriteRegister(reg: number, data: number[]): void {
        for (let i = 0; i < data.length; i++) {
            this.pwmRegs[(reg + i) & 0xFF] = data[i];
        }
        this.updatePWMOutputs();
    }

    onI2CReadRequest(reg: number, count: number): number[] {
        const result: number[] = [];
        for (let i = 0; i < count; i++) {
            result.push(this.pwmRegs[(reg + i) & 0xFF]);
        }
        return result;
    }

    private updatePWMOutputs() {
        for (let ch = 0; ch < 16; ch++) {
            const base = 0x06 + 4 * ch;
            const onVal = this.pwmRegs[base] | ((this.pwmRegs[base + 1] & 0x0F) << 8);
            const offVal = this.pwmRegs[base + 2] | ((this.pwmRegs[base + 3] & 0x0F) << 8);

            let duty = (offVal - onVal) / 4096.0;
            if (duty < 0) duty += 1.0;

            // Full ON and Full OFF logic bit 4
            if (this.pwmRegs[base + 1] & 0x10) duty = 1.0;
            else if (this.pwmRegs[base + 3] & 0x10) duty = 0.0;

            this.setPinVoltage(`S${ch}`, 5.0 * duty);
        }
    }

    onCustomTelemetry() {
        const dutyCycles: Record<number, number> = {};
        let activePWMChannels = 0;

        for (let ch = 0; ch < 16; ch++) {
            const base = 0x06 + 4 * ch;
            const onVal = this.pwmRegs[base] | ((this.pwmRegs[base + 1] & 0x0F) << 8);
            const offVal = this.pwmRegs[base + 2] | ((this.pwmRegs[base + 3] & 0x0F) << 8);

            let duty = (offVal - onVal) / 4096.0;
            if (duty < 0) duty += 1.0;
            if (this.pwmRegs[base + 1] & 0x10) duty = 1.0;
            else if (this.pwmRegs[base + 3] & 0x10) duty = 0.0;

            dutyCycles[ch] = Number((duty * 100).toFixed(1));
            if (duty > 0.01 && duty < 0.99) activePWMChannels++;
        }

        this.setCustomTelemetry({
            i2cAddress: `0x${this.i2cAddress.toString(16).padStart(2, '0')}`,
            activePWMChannels: activePWMChannels,
            dutyCycles: dutyCycles,
            resolution: '8-bit GPIO expander',
        });
    }

    // 12.4 v2: numeric UI state for SAB slot {i0: enabled} (via getSyncState snapshot).
    uiState() {
        const s: any = (typeof (this as any).getSyncState === 'function')
            ? ((this as any).getSyncState() || {}) : ((this as any).state || {});
        return {
            f: {},
            i: {enabled: (s.enabled ? 1 : 0)},
        };
    }
    validate(component: any, graph: Map<string, string[]>, validator?: any) {
        const pins = validator.getComponentPins(component);
        const vcc = pins.find((p:any) => p.includes('VCC') || p.includes('5V') || p.includes('3V3') || p.includes('V+'));
        const gnd = pins.find((p:any) => p.includes('GND'));

        if (vcc) {
            const node = `${component.id}.${vcc}`;
            if (((validator ? validator.getNeighbors(node) : (graph.get(node) || []))).length === 0) {
                return '⚠️ [' + component.type + ' ' + component.id + '] Power is not connected.';
            } else if (!validator.hasResistivePathToSupply(node)) {
                return '⚠️ [' + component.type + ' ' + component.id + '] Power is connected but does not reach a valid power supply rail.';
            }
        }

        if (gnd) {
            const node = `${component.id}.${gnd}`;
            if (((validator ? validator.getNeighbors(node) : (graph.get(node) || []))).length === 0) {
                return '⚠️ [' + component.type + ' ' + component.id + '] Ground is not connected.';
            } else {
                const gndSources = validator.collectVoltageSources(node);
                if (!gndSources.some((s: any) => s.voltage === 0)) {
                    return '⚠️ [' + component.type + ' ' + component.id + '] Ground is connected but does not reach a valid ground rail (GND).';
                }
            }
        }

        return null;
    }
}
