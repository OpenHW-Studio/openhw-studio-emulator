import { BaseComponent } from '../BaseComponent';
import { TwoWireProtocol } from '../../protocol-handlers/index';

export class WokwiTM1637Logic extends TwoWireProtocol {
    private stateMachine: 'IDLE' | 'COMMAND' | 'DATA' = 'IDLE';
    private currentAddress: number = 0;
    private writeMode: 'AUTO' | 'FIXED' = 'AUTO';
    private displayOn: boolean = true;
    private brightness: number = 7;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        console.log(`[TM1637] Logic instance created for ${id}`);
        this.state = {
            digits: [0, 0, 0, 0],
            colon: false
        };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    // Digits cleared to the constructor blank; display-on/brightness defaults.
    reset(): void {
        super.reset();
        this.stateMachine = 'IDLE';
        this.currentAddress = 0;
        this.writeMode = 'AUTO';
        this.displayOn = true;
        this.brightness = 7;
        this.state = {
            digits: [0, 0, 0, 0],
            colon: false
        };
    }

    onTwoWireStart(): void {
        console.log('[TM1637] START');
        this.stateMachine = 'COMMAND';
    }

    onTwoWireStop(): void {
        console.log('[TM1637] STOP');
        this.stateMachine = 'IDLE';
    }

    onTwoWireByteReceived(data: number): void {
        console.log(`[TM1637] Received Byte: 0x${data.toString(16).toUpperCase()}`);

        // In DATA state every byte on the wire is display data until STOP.
        // Real TM1637 decodes commands ONLY from the first byte after
        // START: checking top-bits first misreads segment bytes like 0x5B
        // ('2') and 0x4F ('3', top bits 01) as data-commands, eating digits
        // 3-4 (live showed [63,6,0,0] for a 4-digit write).
        if (this.stateMachine === 'DATA') {
            // Incoming data for current address
            if (this.currentAddress < 6) {
                // Address 0-3 are digits 1-4.
                if (this.currentAddress < 4) {
                    this.state.digits[this.currentAddress] = data & 0x7F;
                    if ((data & 0x80) !== 0) {
                        this.state.colon = true;
                    } else if (this.currentAddress === 1) {
                        // some modules use bit 7 of digit 2 for colon
                        this.state.colon = false;
                    }
                    this.stateChanged = true;
                }
            }
            if (this.writeMode === 'AUTO') {
                this.currentAddress++;
            }
            return;
        }

        // TM1637 Commands are distinguished by the top 2 bits
        const cmdType = data & 0xC0;

        if (cmdType === 0x40) {
            // Data command
            this.writeMode = (data & 0x04) ? 'FIXED' : 'AUTO';
            // ignore test mode and read key bits for now
            this.stateMachine = 'COMMAND';
        } else if (cmdType === 0x80) {
            // Display control
            this.displayOn = ((data & 0x08) !== 0);
            this.brightness = data & 0x07;
            this.stateChanged = true;
            this.stateMachine = 'COMMAND';
        } else if (cmdType === 0xC0) {
            // Address command
            this.currentAddress = data & 0x0F;
            this.stateMachine = 'DATA';
        }
    }

    getSyncState() {
        return {
            ...this.state,
            displayOn: this.displayOn,
            brightness: this.brightness
        };
    }

    // 12.4 v2: numeric UI state for SAB slot { i0: colon }.
    uiState() {
        return {
            f: {},
            i: { colon: this.state?.colon ? 1 : 0 },
        };
    }

    validate(_component: any, _graph: Map<string, string[]>) {
        return null;
    }
}
