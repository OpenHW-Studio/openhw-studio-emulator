import { I2CProtocol } from '../../protocol-handlers/i2c-device';
import { cyclesToUs, disconnectedPins, issue, numericAttr } from '../bridge-drive';

// BQ27220 — battery fuel gauge on I2C (ESP-Mosaico), modelled after the
// esp-emulator example part at register level (SBS command set):
//   * Address 0x55 (attrs.address overrides). A write's first byte is the
//     command; reads return the 16-bit LE value at that command.
//     06h temperature (0.1 K), 08h voltage mV, 0Ah battery status
//     (bit0 discharging, bit9 full), 0Ch current mA (signed, negative
//     discharging), 10h/12h remaining/full capacity mAh (design
//     2000 mAh), 2Ch SOC %, 2Eh SOH %, 3Ah operation status (security
//     mode bits1-2, INITCOMP bit5, CFGUPDATE bit10), 3Ch design cap.
//   * Control() 00h subcommands echoed at 3Eh, answer at 40h:
//     0001h device number 0220h, 0002h FW 0190h, 0003h HW 00A8h;
//     unseal keys 0414h/3672h in order, FFFFh twice for full access,
//     0030h seal, 0090h enter / 0091h/0092h leave CONFIG UPDATE.
//     Data memory 9000h-93FFh blocks stage at 40h and commit when the
//     length byte (61h) is written with a correct checksum — while in
//     CONFIG UPDATE only (upstream semantics).
//   * Battery model (FE addition beyond upstream, which holds charge
//     fixed): SOC integrates current over component uptime (2000 mAh
//     design capacity); voltage stays at the modelled terminal voltage
//     (attrs.voltage, default 3900 mV). Starts sealed, 80 %, 3900 mV,
//     0 mA, 25 °C. Set via attrs, SET_ATTR, {type:'battery-set', ...}
//     events, or upstream strings {type:'input', value:'set:charge=15'}.

const CONTROL = 0x00;
const TEMPERATURE = 0x06;
const VOLTAGE = 0x08;
const BATTERY_STATUS = 0x0a;
const CURRENT = 0x0c;
const REMAINING_CAPACITY = 0x10;
const FULL_CHARGE_CAPACITY = 0x12;
const STATE_OF_CHARGE = 0x2c;
const STATE_OF_HEALTH = 0x2e;
const OPERATION_STATUS = 0x3a;
const DESIGN_CAPACITY = 0x3c;
const MAC = 0x3e;
const MAC_DATA = 0x40;
const MAC_DATA_SUM = 0x60;
const MAC_DATA_LEN = 0x61;

const STATUS_DSG = 1 << 0;
const STATUS_FC = 1 << 9;
const OP_INITCOMP = 1 << 5;
const OP_CFGUPDATE = 1 << 10;
const SEC_SEALED = 3;
const SEC_UNSEALED = 2;
const SEC_FULL = 1;
const CAPACITY_MAH = 2000;
const DATA_MEM_SIZE = 0x400;

export class BQ27220Logic extends I2CProtocol {
    private regs = new Uint8Array(256);
    private memory = new Uint8Array(DATA_MEM_SIZE);
    private security = SEC_SEALED;
    private lastSub = 0;
    private cfgUpdate = false;
    private socFloat: number;
    private millivolts: number;
    private milliamps: number;
    private celsius: number;
    private lastUs = 0;
    private lastSocInt: number;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.socFloat = Math.max(0, Math.min(100, numericAttr(manifest?.attrs?.charge, 80)));
        this.millivolts = Math.max(0, Math.min(5000, Math.round(numericAttr(manifest?.attrs?.voltage, 3900))));
        this.milliamps = Math.max(-5000, Math.min(5000, Math.round(numericAttr(manifest?.attrs?.current, 0))));
        this.celsius = Math.max(-40, Math.min(85, numericAttr(manifest?.attrs?.temperature, 25)));
        this.lastSocInt = Math.round(this.socFloat);
        this.put(STATE_OF_HEALTH, 100);
        this.put(DESIGN_CAPACITY, CAPACITY_MAH);
        this.put(FULL_CHARGE_CAPACITY, CAPACITY_MAH);
        this.status();
        this.measure();
        this.state = {
            ...this.state,
            charge: this.lastSocInt, voltage: this.millivolts,
            current: this.milliamps, temperature: this.celsius,
        };
    }

    override getI2CAddress(): number {
        return numericAttr(this.manifest?.attrs?.address, 0x55) & 0x7f;
    }

    private put(cmd: number, value: number): void {
        const v = value & 0xffff;
        this.regs[cmd] = v & 0xff;
        this.regs[(cmd + 1) & 0xff] = (v >> 8) & 0xff;
    }

    private measure(): void {
        this.put(TEMPERATURE, Math.round((this.celsius + 273.15) * 10));
        this.put(VOLTAGE, this.millivolts);
        this.put(CURRENT, this.milliamps);
        this.put(STATE_OF_CHARGE, Math.round(this.socFloat));
        this.put(REMAINING_CAPACITY, Math.round((CAPACITY_MAH * this.socFloat) / 100));
        const dsg = this.milliamps < 0 ? STATUS_DSG : 0;
        const full = this.socFloat >= 100 ? STATUS_FC : 0;
        this.put(BATTERY_STATUS, dsg | full);
    }

    private status(): void {
        this.put(OPERATION_STATUS, (this.security << 1) | OP_INITCOMP | (this.cfgUpdate ? OP_CFGUPDATE : 0));
    }

    private control(sub: number): void {
        const before = this.lastSub;
        this.lastSub = sub;
        this.put(MAC, sub);
        this.regs.fill(0, MAC_DATA, MAC_DATA + 32);
        if (sub === 0x0001) this.put(MAC_DATA, 0x0220);
        else if (sub === 0x0002) this.put(MAC_DATA, 0x0190);
        else if (sub === 0x0003) this.put(MAC_DATA, 0x00a8);
        else if (sub === 0x0030) { this.security = SEC_SEALED; this.cfgUpdate = false; }
        else if (before === 0x0414 && sub === 0x3672 && this.security === SEC_SEALED) this.security = SEC_UNSEALED;
        else if (before === 0xffff && sub === 0xffff && this.security === SEC_UNSEALED) this.security = SEC_FULL;
        else if (sub === 0x0090 && this.security !== SEC_SEALED) this.cfgUpdate = true;
        else if (sub === 0x0091 || sub === 0x0092) this.cfgUpdate = false;
        else if (sub >= 0x9000 && sub < 0x9400 && this.security !== SEC_SEALED) {
            const at = sub - 0x9000;
            const size = Math.min(32, DATA_MEM_SIZE - at);
            this.regs.set(this.memory.subarray(at, at + size), MAC_DATA);
            let sum = 0;
            for (let i = 0; i < 2 + size; i++) sum = (sum + this.regs[(MAC + i) & 0xff]) & 0xff;
            this.regs[MAC_DATA_SUM] = (~sum) & 0xff;
            this.regs[MAC_DATA_LEN] = (size + 4) & 0xff;
        }
        this.status();
    }

    private commit(): void {
        const sum = this.regs[MAC_DATA_SUM];
        const len = this.regs[MAC_DATA_LEN];
        const sub = this.regs[MAC] | (this.regs[MAC + 1] << 8);
        const size = Math.min(32, Math.max(0, len - 4));
        let acc = 0;
        for (let i = 0; i < 2 + size; i++) acc = (acc + this.regs[(MAC + i) & 0xff]) & 0xff;
        if (((~acc) & 0xff) !== sum || !this.cfgUpdate) return;
        if (sub < 0x9000 || sub >= 0x9400) return;
        const at = sub - 0x9000;
        const n = Math.min(size, DATA_MEM_SIZE - at);
        this.memory.set(this.regs.subarray(MAC_DATA, MAC_DATA + n), at);
    }

    onI2CWriteRegister(reg: number, data: number[]): void {
        if (reg === CONTROL && data.length >= 2) {
            this.control((data[0] & 0xff) | ((data[1] & 0xff) << 8));
        } else if (reg === MAC && data.length >= 2) {
            this.control((data[0] & 0xff) | ((data[1] & 0xff) << 8));
            const block = data.slice(2, 2 + 32);
            this.regs.set(block, MAC_DATA);
        } else if (reg >= MAC && reg <= MAC_DATA_LEN) {
            const size = Math.min(data.length, MAC_DATA_LEN + 1 - reg);
            if (size > 0) this.regs.set(data.slice(0, size), reg);
            if (size > 0 && reg + size === MAC_DATA_LEN + 1) this.commit();
        }
        this.measure();
    }

    onI2CReadRequest(reg: number, count: number): number[] {
        this.measure();
        const out: number[] = [];
        for (let i = 0; i < count; i++) out.push(this.regs[(reg + i) & 0xff]);
        return out;
    }

    private applySet(key: string, value: number): void {
        if (!Number.isFinite(value)) return;
        if (key === 'charge') this.socFloat = Math.max(0, Math.min(100, value));
        else if (key === 'voltage') this.millivolts = Math.max(0, Math.min(5000, Math.round(value)));
        else if (key === 'current') this.milliamps = Math.max(-5000, Math.min(5000, Math.round(value)));
        else if (key === 'temperature') this.celsius = Math.max(-40, Math.min(85, value));
        else return;
        this.measure();
        this.lastSocInt = Math.round(this.socFloat);
        this.setState({
            charge: this.lastSocInt, voltage: this.millivolts,
            current: this.milliamps, temperature: this.celsius,
        });
    }

    onEvent(event: any): void {
        if (!event || typeof event !== 'object') return;
        if (event.type === 'input' && typeof event.value === 'string') {
            const m = /set:(charge|voltage|current|temperature)=(-?[\d.]+)/.exec(event.value);
            if (m) this.applySet(m[1], Number(m[2]));
            return;
        }
        if (event.type === 'battery-set' || event.type === 'set-battery') {
            this.applySet('charge', numericAttr(event.charge ?? event.soc, NaN));
            this.applySet('voltage', numericAttr(event.voltage, NaN));
            this.applySet('current', numericAttr(event.current, NaN));
            this.applySet('temperature', numericAttr(event.temperature, NaN));
            return;
        }
        if (event.type === 'SET_ATTR') {
            this.applySet(String(event.key || ''), parseFloat(event.value ?? event.val ?? 'NaN'));
        }
    }

    update(cpuCycles: number): void {
        let nowUs: number;
        try {
            const ms = Number((this as any)._runner?.getSimulatedTimeMs?.());
            nowUs = Number.isFinite(ms) && ms >= 0 ? ms * 1000 : cyclesToUs(this as any, cpuCycles);
        } catch {
            nowUs = cyclesToUs(this as any, cpuCycles);
        }
        const dtUs = nowUs - this.lastUs;
        this.lastUs = nowUs;
        if (dtUs <= 0 || this.milliamps === 0) return;
        // SOC% = mAh / 2000 mAh * 100, mAh = mA * us / 3.6e9, so the
        // divisor is 3.6e9 * 20 = 7.2e10. Negative current (discharging)
        // drains, positive charges.
        this.socFloat = Math.max(0, Math.min(100, this.socFloat - (this.milliamps * dtUs) / 7.2e10));
        const socInt = Math.round(this.socFloat);
        if (socInt !== this.lastSocInt) {
            this.lastSocInt = socInt;
            this.measure();
            this.setState({ charge: socInt });
        }
    }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            charge: Math.round(this.socFloat),
            voltage: this.millivolts,
            current: this.milliamps,
            temperature: this.celsius,
            security: this.security === SEC_SEALED ? 'sealed' : this.security === SEC_UNSEALED ? 'unsealed' : 'full-access',
            cfgUpdate: this.cfgUpdate,
        });
    }

    uiState() {
        return {
            f: { charge: this.socFloat, voltage: this.millivolts, current: this.milliamps },
            i: { sealed: this.security === SEC_SEALED ? 1 : 0 },
        };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'SCL', 'SDA']);
        if (missing.length) return issue('bq27220-wiring', `⚠️ [BQ27220 ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire I2C (SCL 3, SDA 56 on ESP-Mosaico, addr 0x55), power.');
        return null;
    }
}
