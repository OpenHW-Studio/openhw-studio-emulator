import { BaseComponent } from '../BaseComponent.ts';
import { SPIProtocol } from '../../protocol-handlers/spi-device.ts';
import type { ComponentContext, StepContext } from '../../core/types.ts';

/**
 * STMicroelectronics ST25R3916 — NFC / RFID Reader Frontend (SPI).
 * Implements Space A/B register read/write, direct commands (0xC0..0xFF),
 * IC identity register (0x3F = 0x2A: chip type 5, rev 2), and clear-on-read IRQs.
 */
export class St25r3916Logic extends SPIProtocol {
    static readonly IC_IDENTITY_REG = 0x3f;
    static readonly IC_IDENTITY_VAL = 0x2a; // type 0b00101 (ST25R3916) << 3 | rev 0b010
    static readonly REG_OP_CTRL = 0x02;
    static readonly REG_MODE = 0x03;
    static readonly REG_IRQ_MAIN = 0x1a;

    readonly regsA = new Uint8Array(64);
    readonly regsB = new Uint8Array(64);
    private spaceB = false;
    private mode: 'cmd' | 'read' | 'write' = 'cmd';
    private regAddr = 0;
    private ready = false;
    private lastDirectCmd = 0;
    private spiRxBytes = 0;
    private spiTxBytes = 0;
    private tagPresent = false;
    private tagUid: Uint8Array = new Uint8Array([0x04, 0xaa, 0xbb, 0xcc]);

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.initDefaults();
    }

    private initDefaults(): void {
        this.regsA.fill(0);
        this.regsB.fill(0);
        this.regsA[St25r3916Logic.IC_IDENTITY_REG] = St25r3916Logic.IC_IDENTITY_VAL;
        this.regsA[St25r3916Logic.REG_MODE] = 0x08;
        this.spaceB = false;
        this.mode = 'cmd';
        this.regAddr = 0;
        this.lastDirectCmd = 0;
        this.spiRxBytes = 0;
        this.spiTxBytes = 0;
        this.syncState();
    }

    private syncState(): void {
        this.setState({
            ready: this.ready,
            icIdentity: `0x${this.regsA[St25r3916Logic.IC_IDENTITY_REG].toString(16).toUpperCase().padStart(2, '0')}`,
            opCtrl: this.regsA[St25r3916Logic.REG_OP_CTRL],
            lastDirectCmd: this.lastDirectCmd,
            tagPresent: this.tagPresent,
            spiRxBytes: this.spiRxBytes,
            spiTxBytes: this.spiTxBytes,
        });
    }

    setTag(uid: number[] | Uint8Array | null): void {
        if (!uid) {
            this.tagPresent = false;
        } else {
            this.tagUid = Uint8Array.from(uid);
            this.tagPresent = true;
            this.regsA[St25r3916Logic.REG_IRQ_MAIN] |= 0x08; // I_rx_end / tag activity
        }
        this.syncState();
    }

    getTagUid(): Uint8Array {
        return this.tagUid.slice();
    }

    onSelect(selected: boolean): void {
        if (!selected) {
            this.mode = 'cmd';
            this.spaceB = false;
        }
    }

    onSPIByte(txByte: number): number {
        const b = txByte & 0xff;
        this.spiRxBytes++;
        const bank = this.spaceB ? this.regsB : this.regsA;

        if (this.mode === 'cmd') {
            if (b === 0xfb) {
                this.spaceB = true;
                this.spiTxBytes++;
                return 0x00;
            }
            if ((b & 0xc0) === 0xc0) {
                // Direct command
                this.lastDirectCmd = b;
                if (b === 0xc1) this.initDefaults(); // SET_DEFAULT
                if (b === 0xc2) this.regsA[St25r3916Logic.REG_IRQ_MAIN] = 0; // STOP_ALL
                this.spaceB = false;
                this.syncState();
                this.spiTxBytes++;
                return 0x00;
            }
            this.regAddr = b & 0x3f;
            if ((b & 0x40) !== 0) {
                this.mode = 'read';
                const val = bank[this.regAddr];
                if (!this.spaceB && this.regAddr >= 0x1a && this.regAddr <= 0x1d) {
                    bank[this.regAddr] = 0; // clear-on-read IRQ
                }
                this.regAddr = (this.regAddr + 1) & 0x3f;
                this.spiTxBytes++;
                this.syncState();
                return val;
            }
            this.mode = 'write';
            this.spiTxBytes++;
            return 0x00;
        }

        if (this.mode === 'read') {
            const val = bank[this.regAddr];
            if (!this.spaceB && this.regAddr >= 0x1a && this.regAddr <= 0x1d) {
                bank[this.regAddr] = 0;
            }
            this.regAddr = (this.regAddr + 1) & 0x3f;
            this.spiTxBytes++;
            this.syncState();
            return val;
        }

        // Write mode (IC Identity register is read-only)
        if (!this.spaceB && this.regAddr !== St25r3916Logic.IC_IDENTITY_REG) {
            bank[this.regAddr] = b;
        } else if (this.spaceB) {
            bank[this.regAddr] = b;
        }
        this.regAddr = (this.regAddr + 1) & 0x3f;
        this.spiTxBytes++;
        this.syncState();
        return 0x00;
    }

    override init(ctx: ComponentContext): void {
        super.init(ctx);
        this.ready = true;
        this.syncState();
    }

    override reset(): void {
        super.reset();
        this.ready = false;
        this.tagPresent = false;
        this.initDefaults();
    }

    override destroy(): void {
        this.ready = false;
        super.destroy();
    }

    override capabilities(): string[] {
        return ['spi'];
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

export { St25r3916Logic as Logic };
