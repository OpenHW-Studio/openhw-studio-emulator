import { BaseComponent } from '../BaseComponent.ts';
import type { ComponentContext, StepContext } from '../../core/types.ts';

/**
 * Dallas DS1990A — 1-Wire iButton key/tag (family 0x01 + 48-bit serial + CRC-8)
 * used on Flipper Zero's pogo-pin iButton interface.
 */
export class IbuttonLogic extends BaseComponent {
    private ready = false;
    private present = false;
    private rom = new Uint8Array(8);

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.setRomId(String(manifest?.attrs?.romId ?? '01-02-03-04-05-06-07'));
        this.present = Boolean(manifest?.attrs?.present ?? false);
        this.syncState();
    }

    static crc8(bytes: Uint8Array | number[]): number {
        let crc = 0;
        for (const raw of bytes) {
            let b = raw & 0xff;
            for (let i = 0; i < 8; i++) {
                const mix = (crc ^ b) & 0x01;
                crc >>= 1;
                if (mix) crc ^= 0x8c;
                b >>= 1;
            }
        }
        return crc & 0xff;
    }

    setRomId(spec: string | number[] | Uint8Array): void {
        let payload: number[];
        if (typeof spec === 'string') {
            payload = spec
                .split(/[\s:-]+/)
                .filter(Boolean)
                .map((h) => parseInt(h, 16) & 0xff);
        } else {
            payload = Array.from(spec, (v) => v & 0xff);
        }
        const body = new Uint8Array(7);
        body[0] = payload.length > 0 ? payload[0] : 0x01;
        for (let i = 1; i < 7; i++) body[i] = payload[i] ?? 0x00;
        this.rom.set(body, 0);
        this.rom[7] = payload.length >= 8 ? payload[7] : IbuttonLogic.crc8(body);
        this.syncState();
    }

    getRomBytes(): Uint8Array {
        return this.rom.slice();
    }

    setPresent(present: boolean): void {
        this.present = Boolean(present);
        this.setPin('SIG', this.present ? 0 : 3.3);
        const net = this.ctxNetOf('SIG');
        if (net) this.ctxDrivePin(net, !this.present);
        this.syncState();
    }

    onEvent(event: any): void {
        if (!event || typeof event !== 'object') return;
        const t = String(event.type || '').toLowerCase();
        if (t === 'touch' || t === 'present' || t === 'down') this.setPresent(true);
        else if (t === 'release' || t === 'absent' || t === 'up') this.setPresent(false);
    }

    private syncState(): void {
        const romHex = Array.from(this.rom, (b) => b.toString(16).toUpperCase().padStart(2, '0')).join(':');
        this.setState({
            ready: this.ready,
            present: this.present,
            romHex,
            familyCode: this.rom[0],
            crcValid: IbuttonLogic.crc8(this.rom.subarray(0, 7)) === this.rom[7],
        });
    }

    override init(ctx: ComponentContext): void {
        super.init(ctx);
        this.ready = true;
        this.setPin('SIG', this.present ? 0 : 3.3);
        this.syncState();
    }

    override reset(): void {
        super.reset();
        this.ready = false;
        this.present = false;
        this.setPin('SIG', 3.3);
        this.syncState();
    }

    override destroy(): void {
        this.ready = false;
        super.destroy();
    }

    override capabilities(): string[] {
        return ['gpio', '1wire'];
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

export { IbuttonLogic as Logic };
