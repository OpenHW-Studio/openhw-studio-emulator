import { BaseComponent } from '../BaseComponent';
import type { CANFrame, ComponentContext, StepContext } from '../../core/types';
import { CANProtocolShim } from '../../protocol-handlers/shims';

export type CanChannel = 'CAN1' | 'CAN2' | 'TWAI';
export type CanTransceiverVariant = 'TJA1050' | 'SN65HVD230' | 'MCP2551';

const VALID_CHANNELS = new Set<CanChannel>(['CAN1', 'CAN2', 'TWAI']);
const VALID_VARIANTS = new Set<CanTransceiverVariant>(['TJA1050', 'SN65HVD230', 'MCP2551']);

function normalizeChannel(raw: unknown): CanChannel {
    const val = String(raw || 'CAN1').toUpperCase() as CanChannel;
    return VALID_CHANNELS.has(val) ? val : 'CAN1';
}

function normalizeVariant(raw: unknown): CanTransceiverVariant {
    const val = String(raw || 'TJA1050').toUpperCase() as CanTransceiverVariant;
    return VALID_VARIANTS.has(val) ? val : 'TJA1050';
}

export class CanTransceiverLogic extends BaseComponent {
    private ready = false;
    private channel: CanChannel;
    private variant: CanTransceiverVariant;
    private rxFrames: CANFrame[] = [];
    private protocolHandler: CANProtocolShim;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.channel = normalizeChannel(manifest?.attrs?.channel);
        this.variant = normalizeVariant(manifest?.attrs?.variant);
        this.protocolHandler = new CANProtocolShim();
        this.protocolHandler.attach(this);
        this.state = {
            ...this.state,
            ready: false,
            channel: this.channel,
            variant: this.variant,
            rxCount: 0,
            lastCanId: null,
            lastDlc: 0,
        };
    }

    getProtocolHandler(): CANProtocolShim {
        return this.protocolHandler;
    }

    override init(ctx: ComponentContext): void {
        super.init(ctx);
        this.ready = true;
        this.setState({ ready: true });
    }

    override reset(): void {
        super.reset();
        this.ready = false;
        this.channel = normalizeChannel(this.manifest?.attrs?.channel);
        this.variant = normalizeVariant(this.manifest?.attrs?.variant);
        this.rxFrames = [];
        this.state = {
            ...this.state,
            ready: false,
            channel: this.channel,
            variant: this.variant,
            rxCount: 0,
            lastCanId: null,
            lastDlc: 0,
        };
    }

    override destroy(): void {
        this.ready = false;
        this.rxFrames = [];
        super.destroy();
    }

    override capabilities(): string[] {
        return ['can'];
    }

    override update(ctxOrCycles: number | StepContext, _wires?: any[], _instances?: BaseComponent[]): void {
        const cycles = typeof ctxOrCycles === 'object' && ctxOrCycles !== null
            ? ctxOrCycles.cycles
            : Number(ctxOrCycles ?? 0);
        void cycles;
    }

    onCANFrame(frame: CANFrame): CANFrame[] {
        const normalized: CANFrame = {
            id: Number(frame.id) >>> 0,
            data: Array.from(frame.data || []),
            extended: Boolean(frame.extended),
            rtr: Boolean(frame.rtr),
            dlc: frame.dlc ?? (frame.data?.length ?? 0),
        };
        this.rxFrames.push(normalized);
        this.setState({
            lastCanId: normalized.id,
            lastDlc: normalized.dlc ?? normalized.data.length,
            rxCount: this.rxFrames.length,
        });
        return [normalized];
    }

    getRxFrames(): readonly CANFrame[] {
        return this.rxFrames;
    }

    validate(_component: any, _graph: Map<string, string[]>) {
        return null;
    }
}

export { CanTransceiverLogic as Logic };
