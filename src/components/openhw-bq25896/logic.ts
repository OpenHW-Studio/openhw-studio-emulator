import { BaseComponent } from '../BaseComponent.ts';
import { I2CProtocol } from '../../protocol-handlers/i2c-device.ts';
import type { ComponentContext, StepContext } from '../../core/types.ts';

/**
 * TI BQ25896 — I2C single-cell Li-Ion switch-mode battery charger (0x6A).
 * Matches Flipper Zero's charger register interface (REG00..REG14, 32-byte backing).
 */
export class Bq25896Logic extends I2CProtocol {
    static readonly DEFAULT_ADDRESS = 0x6a;
    static readonly REG_SIZE = 32;

    readonly regs = new Uint8Array(Bq25896Logic.REG_SIZE);
    private regPtr = 0;
    private txn: number[] | null = null;
    private writes = 0;
    private reads = 0;
    private ready = false;
    private vbusPresent = true;
    private batteryMv = 3840;
    private chrgStat = 2; // 0=not charging, 1=pre-charge, 2=fast charge, 3=done

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.initDefaults();
    }

    private initDefaults(): void {
        this.regs.fill(0);
        // REG00: IINLIM=1.5A (0x1C), REG02: ADC config, REG03: SYS_MIN=3.5V + CHG_CONFIG=1
        this.regs[0x00] = 0x1c;
        this.regs[0x03] = 0x1a;
        // REG04: ICHG=1.024A (0x10), REG06: VREG=4.208V (0x5E)
        this.regs[0x04] = 0x10;
        this.regs[0x06] = 0x5e;
        // REG0B: VBUS_STAT=USB (0x20) | CHRG_STAT (bits 4:3) | PG_STAT (0x04)
        this.updateStatusReg();
        // REG0E: BATV = 2.304V + code * 20mV (default 3840mV)
        this.setBatteryVoltage(this.batteryMv);
        // REG11: VBUSV = 2.6V + code * 100mV (default 5.0V when present)
        this.regs[0x11] = this.vbusPresent ? 0x18 : 0x00;
        // REG14: PN=0b011 (BQ25896) << 3 | DEV_REV=0b01 => 0x19
        this.regs[0x14] = 0x19;
        this.regPtr = 0;
        this.txn = null;
        this.writes = 0;
        this.reads = 0;
        this.syncState();
    }

    private updateStatusReg(): void {
        const vbusBits = this.vbusPresent ? 0x24 : 0x00; // USB SDP + PG_STAT
        const chrgBits = this.vbusPresent ? ((this.chrgStat & 0x03) << 3) : 0x00;
        this.regs[0x0b] = vbusBits | chrgBits;
    }

    private syncState(): void {
        this.setState({
            ready: this.ready,
            address: Bq25896Logic.DEFAULT_ADDRESS,
            vbusPresent: this.vbusPresent,
            batteryMv: this.batteryMv,
            chrgStat: this.chrgStat,
            writes: this.writes,
            reads: this.reads,
        });
    }

    setBatteryVoltage(mv: number): void {
        const clamped = Math.max(2304, Math.min(4844, Math.round(mv)));
        this.batteryMv = clamped;
        this.regs[0x0e] = Math.min(0x7f, Math.round((clamped - 2304) / 20));
        this.syncState();
    }

    setVbusPresent(present: boolean): void {
        this.vbusPresent = Boolean(present);
        this.regs[0x11] = this.vbusPresent ? 0x18 : 0x00;
        this.updateStatusReg();
        this.syncState();
    }

    setChargeStatus(stat: number): void {
        this.chrgStat = Math.max(0, Math.min(3, Math.floor(stat)));
        this.updateStatusReg();
        this.syncState();
    }

    writeRegister(reg: number, value: number): void {
        const r = reg & 0x1f;
        this.regs[r] = value & 0xff;
        this.writes++;
        this.syncState();
    }

    readRegister(reg: number): number {
        this.reads++;
        return this.regs[reg & 0x1f];
    }

    /**
     * Direct I2C event stream handler compatible with stm32f4-emu's I2C1 extDevice ABI.
     */
    handleI2CEvents(events: Iterable<number>, pushRx: (out: number[], addr: number) => void): void {
        for (const ev of events) {
            if ((ev & 0x80000000) && (ev & 0x40000000)) {
                this.txn = [];
                continue;
            }
            if (ev & 0x80000000) {
                if (this.txn && this.txn.length) {
                    this.regPtr = this.txn[0] & 0x1f;
                    for (let i = 1; i < this.txn.length; i++) {
                        this.regs[(this.regPtr + i - 1) & 0x1f] = this.txn[i] & 0xff;
                    }
                    if (this.txn.length > 1) {
                        this.writes += this.txn.length - 1;
                        this.syncState();
                    }
                }
                this.txn = null;
                continue;
            }
            if (ev & 0x40000000) {
                this.reads++;
                const out = Array.from({ length: Bq25896Logic.REG_SIZE }, (_, i) =>
                    this.regs[(this.regPtr + i) & 0x1f]
                );
                pushRx(out, Bq25896Logic.DEFAULT_ADDRESS);
                this.syncState();
                continue;
            }
            if (this.txn) this.txn.push(ev & 0xff);
        }
    }

    override init(ctx: ComponentContext): void {
        super.init(ctx);
        this.ready = true;
        this.syncState();
    }

    override reset(): void {
        super.reset();
        this.ready = false;
        this.vbusPresent = true;
        this.batteryMv = 3840;
        this.chrgStat = 2;
        this.initDefaults();
    }

    override destroy(): void {
        this.ready = false;
        super.destroy();
    }

    override capabilities(): string[] {
        return ['i2c'];
    }

    override update(ctxOrCycles: number | StepContext, _wires?: any[], _instances?: BaseComponent[]): void {
        const cycles = typeof ctxOrCycles === 'object' && ctxOrCycles !== null
            ? ctxOrCycles.cycles
            : Number(ctxOrCycles ?? 0);
        void cycles;
    }

    validate(_component: any, _graph: Map<string, string[]>) {
        return null;
    }
}

export { Bq25896Logic as Logic };
