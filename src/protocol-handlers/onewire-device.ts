import { BaseComponent } from '../components/BaseComponent';

export class OneWireProtocol extends BaseComponent {
    protected scratchpad: number[] = [];
    private activeReadBuffer: number[] = [];
    protected readBitIndex = 0;
    protected sendingBit = false;
    private romMatchCount = 0;
    private romMatchValid = true;
    private searchBitIndex = 0;
    private searchSlotStep = 0;
    protected ignoreNextSlot = false;

    /** Runner fine-slicing gate (STM32F1): true while a 1-Wire
     *  transaction is in flight (reset/presence/search/data slots have
     *  µs windows coarse tick batches quantize away). */
    public isTransactionActive(): boolean {
        return this.state.ow_state !== undefined && this.state.ow_state !== 'IDLE';
    }

    // Guard: true while DS18B20 actively drives DQ — prevents re-entrant onPinStateChange.
    private _drivingBus: boolean = false;
    private _lastDrivenVoltage: number = 5.0;

    // Injected by avr-runner / execute.ts (same mechanism as DHT22)
    private _simCpu?: any;
    private _simUpdatePhysics?: () => void;
    // Direct AVR port register writer — bypasses full repropagateAllVoltages cascade.
    private _setAvrPinDirect?: (boardPin: string, isHigh: boolean) => void;
    // Which board pin the DQ line is wired to (cached on first use)
    private _boardPin?: string | null;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        
        this.state = {
            ...this.state,
            ow_state: 'IDLE',
            ow_romCmd: null,
            ow_funcCmd: null,
            ow_byteBuffer: [],
        };
    }

    // Runner-agnostic clock domain: `_boardCyclesPerUs` (injected by ARM
    // runners) gives cycles/µs in the board's cycle domain; AVR falls back
    // to its 16 MHz legacy. Presence/slot holds are expressed in µs, so the
    // model behaves identically on Pico (150/200 cyc/µs) as on Uno (16).
    private owCpus(): number {
        try {
            const f = (this as any)._boardCyclesPerUs;
            if (typeof f === 'function') return Number(f()) || 16;
        } catch { /* fall through */ }
        return 16;
    }

    isBusy(): boolean {
        return this.sendingBit || this._drivingBus;
    }

    getROMAddress(): number[] {
        return [0x28, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0xFF]; // Default DS18B20 style ROM
    }

    onConvertTemperature(): void {
        // To be overridden by subclass
    }

    onReadScratchpad(): number[] {
        // To be overridden by subclass
        return this.scratchpad;
    }

    setScratchpad(data: number[]): void {
        this.scratchpad = [...data];
    }

    // ── Board pin discovery (same approach as DHT22) ─────────────────────
    private getBoardPin(): string | null {
        if (this._boardPin !== undefined && this._boardPin !== null) return this._boardPin;

        // Full-netlist pin lookup first (see DHT22): _boardNetOf misses
        // active nets, which left presence/slot drives unrouted.
        try {
            const pinOf = (this as any)._boardPinOf;
            if (typeof pinOf === 'function') {
                for (const pn of ['DQ', 'DATA']) {
                    const pin = pinOf(pn);
                    if (pin) { this._boardPin = pin; return pin; }
                }
            }
        } catch { /* fall through */ }
        // Runner-agnostic net query next (plan §5.3); legacy scan below.
        try {
            const netOf = (this as any)._boardNetOf;
            if (typeof netOf === 'function') {
                for (const pn of ['DQ', 'DATA']) {
                    const pin = netOf(pn);
                    if (pin) { this._boardPin = pin; return pin; }
                }
            }
        } catch { /* fall through to legacy scan */ }

        const cpu = this._simCpu as any;
        if (cpu?._avrRunner) {
            const runner = cpu._avrRunner;
            // Try all known DQ pin names
            const pinNames = ['DQ', 'dq', 'DATA', 'data'];
            let myNet: number | undefined;
            for (const pn of pinNames) {
                myNet = runner.pinToNet?.get(`${this.id}:${pn}`);
                if (myNet !== undefined) break;
            }
            
            if (myNet !== undefined) {
                for (const [node, netId] of runner.pinToNet.entries()) {
                    if (netId === myNet && node.startsWith(runner.boardId + ':')) {
                        let pinStr = node.split(':')[1];
                        if (/^D\d+$/i.test(pinStr)) pinStr = pinStr.substring(1);
                        this._boardPin = pinStr;
                        break;
                    }
                }
            }
        }
        return this._boardPin ?? null;
    }

    // ── Drive DQ line (same pattern as DHT22.driveData) ──────────────────
    private driveDQ(pinId: string, voltage: number) {
        this._pulseGen++;
        this._drivingBus = true;
        this._lastDrivenVoltage = voltage;
        this.setPinVoltage(pinId, voltage);
        const isHigh = voltage > 1.8;
        // Board drive via the bus service when available (plan §5.3);
        // legacy AVR-only path otherwise.
        if (this._driveBoardPin) {
            const boardPin = this.getBoardPin();
            if (boardPin) {
                this._driveBoardPin(boardPin, isHigh);
            } else {
                if (this._simUpdatePhysics) this._simUpdatePhysics();
            }
        } else if (this._setAvrPinDirect) {
            const boardPin = this.getBoardPin();
            if (boardPin) {
                this._setAvrPinDirect(boardPin, isHigh);
            } else {
                if (this._simUpdatePhysics) this._simUpdatePhysics();
            }
        } else {
            if (this._simUpdatePhysics) this._simUpdatePhysics();
        }
    }

    // Own-release echo swallow counter: runners that replay model-driven
    // DQ edges back through dispatchOptionalOneWire (STM32F1 poll/hook
    // path) would otherwise count our own presence/read-slot release as
    // a guest slot, shifting every following byte by one bit (0xCC read
    // as 0x66). releaseDQ arms 2 (WriteBit + Slot dispatches for the
    // same edge); each handler swallows one. AVR's synchronous echo
    // consumes both inside the drive call below.
    private ownReleaseEchoCount = 0;

    // Pulse generation for timed-backstop invalidation: every drive
    // starts a new generation; a backstop captured for generation N
    // must not release/arm credits during generation N+2's slot.
    private _pulseGen = 0;

    private ownReleaseEchoArmedCycle = -1;

    /** Runner cooperation: returns true (and consumes one echo credit)
     *  when an edge on this pin is the echo of our own releaseDQ drive,
     *  so the runner can skip it entirely — including its slot-timing
     *  state, which otherwise clobbers the guest fall stamp and
     *  re-fires bogus resets measured from presence edges. Credits
     *  expire after 30µs of sim time: if the guest takes over the line
     *  before the echo is ever published (write slots end driving
     *  HIGH), a stale credit would otherwise swallow the next real
     *  guest slot and desync search triplets. */
    public consumeOwnReleaseEcho(): boolean {
        return this.takeOwnReleaseEchoCredit();
    }

    // Shared expiry-aware credit take for handlers + runner cooperation.
    // Handlers MUST use this (not the raw counter): on runners without
    // echo replay (AVR) no echo ever arrives to consume the credits,
    // and the first real guest slot after presence (~400us later)
    // would otherwise be swallowed -> every byte shifted by one bit
    // (0xCC read as 0x66). Credits expire 30us after arming; genuine
    // guest slots are >=60us apart, so expiry never eats a real slot.
    private takeOwnReleaseEchoCredit(): boolean {
        if (this.ownReleaseEchoCount <= 0) return false;
        try {
            const now = Number((this as any)._boardCyclesNow?.());
            if (Number.isFinite(now) && this.ownReleaseEchoArmedCycle >= 0) {
                const delta = now - this.ownReleaseEchoArmedCycle;
                // Same-cycle guard: credits armed by THIS dispatch's own
                // slot-entry release (WriteBit releases, then the paired
                // Slot handler runs at the identical cpu cycle) must not
                // be consumable by the paired handler — that ate every
                // serve following a served-0 bit (scratchpad 0x90 read
                // back 0xAA). Genuine runner echoes arrive later cycles.
                if (delta <= 0) return false;
                if (delta > 30 * this.owCpus()) {
                    this.ownReleaseEchoCount = 0;
                    return false;
                }
            }
        } catch { /* fall through to consume */ }
        this.ownReleaseEchoCount--;
        return true;
    }

    private releaseDQ(pinId: string) {
        // Arm echo credits ONLY on an actual driving->released edge.
        // The timed backstop release fires after slot-entry already
        // released the same pulse; re-arming there lands a fresh
        // credit <30us before the next real guest slot and eats it.
        const wasDriving = this._drivingBus || this.sendingBit;
        if (wasDriving) this._pulseGen++;
        this._lastDrivenVoltage = 5.0;
        this._drivingBus = false;
        if (wasDriving) {
            this.ownReleaseEchoCount = 2;
            try { this.ownReleaseEchoArmedCycle = Number((this as any)._boardCyclesNow?.()) || 0; } catch { this.ownReleaseEchoArmedCycle = -1; }
        }
        // Release always ends our low pulse — clear the slot flag too.
        // ARM runners inject model-driven DQ into the engine IN latch
        // directly (no edge replay comes back through dispatchOptionalOneWire),
        // so without this the model's own release never cleared
        // `sendingBit` and the guest's first slot after a presence pulse
        // was silently swallowed (DS18B20: 0xCC read as 0x66, scratchpad
        // garbage). AVR clears it via the slot echo; ARM never saw the echo.
        this.sendingBit = false;
        this.setPinVoltage(pinId, 5.0);
        // Restore bus to HIGH and notify runner (bus service first).
        if (this._driveBoardPin) {
            const boardPin = this.getBoardPin();
            if (boardPin) this._driveBoardPin(boardPin, true);
        } else if (this._setAvrPinDirect) {
            const boardPin = this.getBoardPin();
            if (boardPin) this._setAvrPinDirect(boardPin, true);
        }
        if (this._simUpdatePhysics) this._simUpdatePhysics();
    }

    // Schedule at an absolute edge-stamp + offset (board cycles). Delivery
    // latency (slice granularity) must not shift slot responses: the guest
    // samples read slots ~15us after the slot edge, so a response computed
    // from delivery time lands after the sample point. Falls back to a
    // relative delay when no stamp/service is available.
    private scheduleAt(stampCycles: any, offsetUs: number, cb: () => void) {
        const cpu = this.owCpus();
        const stamp = Number(stampCycles);
        const nowFn = (this as any)._boardCyclesNow;
        if (Number.isFinite(stamp) && typeof nowFn === 'function') {
            try {
                const delay = Math.max(0, Math.floor(stamp + offsetUs * cpu - Number(nowFn())));
                this.schedule(cb, delay);
                return;
            } catch { /* fall through */ }
        }
        this.schedule(cb, Math.floor(offsetUs * cpu));
    }

    private schedule(cb: () => void, delayCycles: number) {
        // Runner-agnostic clock service first (plan §5.3); legacy AVR clock
        // fallback. Identical timing either way on AVR.
        try {
            const sched = (this as any)._scheduleBoardCycles;
            if (typeof sched === 'function') { sched(cb, delayCycles); return; }
        } catch { /* fall through */ }
        const simCpu = (this as any)._simCpu;
        if (simCpu && typeof simCpu.addClockEvent === 'function') {
            simCpu.addClockEvent(cb, delayCycles);
        }
    }

    onOneWireReset(pinId: string, meta: any): void {
        this.ownReleaseEchoCount = 0;
        if (this.sendingBit || this._drivingBus) this.releaseDQ(pinId);
        this.state.ow_state = 'RESET';
        this.state.ow_byteBuffer = [];
        this.activeReadBuffer = [];
        this.readBitIndex = 0;
        this.sendingBit = false;
        this._drivingBus = false;
        this.romMatchCount = 0;
        this.romMatchValid = true;
        this.searchBitIndex = 0;
        this.searchSlotStep = 0;
        this.ignoreNextSlot = false;
        this.stateChanged = true;

        // Schedule Presence Pulse: wait ~30 µs, pull DQ low for ~120 µs,
        // anchored to the release edge stamp (meta.cycles), not delivery.
        this.scheduleAt((meta as any)?.cycles, 30, () => {
            this.sendingBit = true;
            this.driveDQ(pinId, 0.0);
        });
        this.scheduleAt((meta as any)?.cycles, 150, () => {
            this.releaseDQ(pinId);
        });
    }

    onOneWireWriteBit(pinId: string, bit: number, meta: any): void {
        if (this.takeOwnReleaseEchoCredit()) return;
        if (this.state.ow_state === 'IDLE') return;

        // A new slot dispatch always ends our previous slot's low
        // pulse: release it first, then process the master's bit.
        // The runner dispatches WriteBit BEFORE Slot, so guarding on
        // _drivingBus here swallowed master direction bits whenever
        // the previous read slot served a 0 (model still holding DQ
        // low for the guest's sample window): SEARCH_ROM desynced at
        // the first romBit=1 position (0x28 family read back corrupt).
        // No echo risk on either runner: AVR model drives are external
        // setPin (no port-listener echo), ARM injects into the IN
        // latch directly (see releaseDQ).
        if (this.sendingBit || this._drivingBus) {
            this.releaseDQ(pinId);
        }

        // If in SEARCH_ROM and master is sending direction bit
        if (this.state.ow_state === 'SEARCH_ROM') {
            if (this.searchSlotStep !== 2) return;
            const romAddr = this.getROMAddress();
            const romBit = (romAddr[Math.floor(this.searchBitIndex / 8)] >> (this.searchBitIndex % 8)) & 1;
            if (bit === romBit) {
                this.searchBitIndex++;
                this.searchSlotStep = 3;
                if (this.searchBitIndex >= 64) {
                    this.state.ow_state = 'IDLE';
                }
            } else {
                this.state.ow_state = 'IDLE'; // Mismatch, drop out of search
            }
            return;
        }

        // If we are in DATA state, master is reading, do not accumulate bits
        if (this.state.ow_state === 'DATA') {
            return;
        }

        this.state.ow_byteBuffer.push(bit);
        
        if (this.state.ow_byteBuffer.length === 8) {
            const byte = this.state.ow_byteBuffer.reduce((acc: number, b: number, i: number) => acc | (b << i), 0);
            this.state.ow_byteBuffer = [];
            this.ignoreNextSlot = true;

            if (this.state.ow_state === 'RESET') {
                this.state.ow_romCmd = byte;
                if (byte === 0xCC) { // SKIP ROM
                    this.state.ow_state = 'FUNCTION_CMD';
                } else if (byte === 0x33) { // READ ROM
                    this.state.ow_state = 'DATA';
                    this.activeReadBuffer = [...this.getROMAddress()];
                    this.readBitIndex = 0;
                } else if (byte === 0x55) { // MATCH ROM
                    this.state.ow_state = 'ROM_MATCH';
                    this.romMatchCount = 0;
                    this.romMatchValid = true;
                } else if (byte === 0xF0) { // SEARCH ROM
                    this.state.ow_state = 'SEARCH_ROM';
                    this.searchBitIndex = 0;
                    this.searchSlotStep = 0;
                } else {
                    this.state.ow_state = 'ROM_CMD';
                }
            } else if (this.state.ow_state === 'ROM_MATCH') {
                const expectedByte = this.getROMAddress()[this.romMatchCount] ?? 0;
                if (byte !== expectedByte) {
                    this.romMatchValid = false;
                }
                this.romMatchCount++;
                if (this.romMatchCount >= 8) {
                    if (this.romMatchValid) {
                        this.state.ow_state = 'FUNCTION_CMD';
                    } else {
                        this.state.ow_state = 'IDLE';
                    }
                }
            } else if (this.state.ow_state === 'FUNCTION_CMD') {
                this.state.ow_funcCmd = byte;
                
                if (byte === 0x44) { // Convert T
                    this.onConvertTemperature();
                    this.state.ow_state = 'DATA';
                    this.activeReadBuffer = [0xFF]; // 0xFF = conversion complete
                    this.readBitIndex = 0;
                } else if (byte === 0xBE) { // Read Scratchpad
                    this.setScratchpad(this.onReadScratchpad());
                    this.state.ow_state = 'DATA';
                    this.activeReadBuffer = [...this.scratchpad];
                    this.readBitIndex = 0;
                } else {
                    this.state.ow_state = 'DATA';
                    this.activeReadBuffer = [...this.scratchpad];
                    this.readBitIndex = 0;
                }
            }
            this.stateChanged = true;
        }
    }

    onOneWireSlot(pinId: string, meta: any): void {
        if (this.takeOwnReleaseEchoCredit()) return;
        // Release the previous slot's low pulse first, then serve this
        // slot. The timed release alone straddled the next dispatch at
        // library 66us timing (release scheduled +63us vs dispatch at
        // +69us — any scheduling jitter tripped the old guard-return and
        // desynced every following bit). Releasing on slot entry makes
        // the handshake self-synchronizing at any slot period.
        if (this.sendingBit || this._drivingBus) {
            this.releaseDQ(pinId);
        }

        if (this.ignoreNextSlot) {
            this.ignoreNextSlot = false;
            return;
        }

        if (this.state.ow_state === 'SEARCH_ROM') {
            if (this.searchSlotStep === 3) {
                this.searchSlotStep = 0;
                return;
            }
            const romAddr = this.getROMAddress();
            const romBit = (romAddr[Math.floor(this.searchBitIndex / 8)] >> (this.searchBitIndex % 8)) & 1;
            let outBit = 1;
            if (this.searchSlotStep === 0) {
                outBit = romBit;
                this.searchSlotStep = 1;
            } else if (this.searchSlotStep === 1) {
                outBit = romBit ? 0 : 1;
                this.searchSlotStep = 2;
            } else {
                return;
            }

            if (outBit === 0) {
                this.triggerLowPulse(pinId);
            } else {
                // Drive HIGH actively: the runner's repropagate writes
                // the guest's driven LOW level into the external pin
                // latch during the master's slot pulse, clobbering the
                // timed-release HIGH — a served-1 bit then reads LOW.
                this.releaseDQ(pinId);
            }
            return;
        }

        if (this.state.ow_state === 'DATA') {
            const buffer = (this.activeReadBuffer && this.activeReadBuffer.length > 0) ? this.activeReadBuffer : this.scratchpad;
            const byteIndex = Math.floor(this.readBitIndex / 8);
            const bitOffset = this.readBitIndex % 8;
            
            if (byteIndex < buffer.length) {
                const byte = buffer[byteIndex];
                const outBit = (byte >> bitOffset) & 1;
                if (outBit === 0) {
                    this.triggerLowPulse(pinId);
                } else {
                    // See SEARCH_ROM serve: actively drive HIGH so a
                    // served-1 bit survives the runner's external-pin
                    // latch clobber during the master's low pulse.
                    this.releaseDQ(pinId);
                }
            }
            this.readBitIndex++;
        }
    }

    private triggerLowPulse(pinId: string, stampCycles?: any): void {
        this.sendingBit = true;
        this.driveDQ(pinId, 0.0);
        const gen = this._pulseGen;

        // Primary release is on the NEXT slot entry (see onOneWireSlot);
        // this 120us timer is only a backstop for idle gaps between
        // transactions so DQ never sticks low with no following slot.
        // Generation-guarded: if a later slot already drove/released,
        // this stale backstop must not release the CURRENT pulse or
        // re-arm echo credits mid-slot (ate real guest slots).
        this.schedule(() => {
            if (gen === this._pulseGen) this.releaseDQ(pinId);
        }, Math.floor(120 * this.owCpus()));
    }
}

/**
 * OneWireBusFramer — composition helper for WASM-heavy components (§12.4).
 * Pure ROM/state machine for the DS18B20-style flow (no _simCpu/_runner
 * knowledge — bus driving stays in the component). Feed reset/writeBit/
 * slot events; the framer returns response bits for DATA/SEARCH_ROM reads
 * via onReadBit. A WASM-heavy 1-Wire component extends WasmComponent
 * DIRECTLY, owns a OneWireBusFramer, and routes via
 * routeOneWire(0|1|2, pinId, arg) — kind 2 returns the response bit.
 */
export interface OneWireFrameEvents {
    onConvertTemperature?(): void;
    onReadScratchpad?(): number[];
    getROMAddress?(): number[];
}

export class OneWireBusFramer {
    private owState: 'IDLE' | 'RESET' | 'ROM_MATCH' | 'SEARCH_ROM' | 'FUNCTION_CMD' | 'DATA' | 'ROM_CMD' = 'IDLE';
    private byteBuffer: number[] = [];
    private readBuffer: number[] = [];
    private readBitIndex = 0;
    private romMatchCount = 0;
    private romMatchValid = true;
    private searchBitIndex = 0;
    private searchSlotStep = 0;
    private ignoreNextSlot = false;
    private scratchpad: number[] = [];
    constructor(private readonly events: OneWireFrameEvents) {}

    private rom(): number[] {
        return this.events.getROMAddress?.() ?? [0x28, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0xFF];
    }

    /** Master reset pulse: returns to RESET, clears buffers. */
    reset(): void {
        this.owState = 'RESET';
        this.byteBuffer = [];
        this.readBuffer = [];
        this.readBitIndex = 0;
        this.romMatchCount = 0;
        this.romMatchValid = true;
        this.searchBitIndex = 0;
        this.searchSlotStep = 0;
        this.ignoreNextSlot = false;
    }

    /** Master write bit (ignored while self-driving — caller guards). */
    writeBit(bit: number): void {
        if (this.owState === 'IDLE') return;
        if (this.owState === 'SEARCH_ROM') {
            if (this.searchSlotStep !== 2) return;
            const romAddr = this.rom();
            const romBit = (romAddr[Math.floor(this.searchBitIndex / 8)] >> (this.searchBitIndex % 8)) & 1;
            if (bit === romBit) {
                this.searchBitIndex++;
                this.searchSlotStep = 3;
                if (this.searchBitIndex >= 64) this.owState = 'IDLE';
            } else {
                this.owState = 'IDLE';
            }
            return;
        }
        if (this.owState === 'DATA') return; // master is reading
        this.byteBuffer.push(bit & 1);
        if (this.byteBuffer.length < 8) return;
        const byte = this.byteBuffer.reduce((acc, b, i) => acc | (b << i), 0);
        this.byteBuffer = [];
        this.ignoreNextSlot = true;
        this.decodeCommand(byte);
    }

    private decodeCommand(byte: number): void {
        if (this.owState === 'RESET') {
            if (byte === 0xCC) this.owState = 'FUNCTION_CMD';
            else if (byte === 0x33) { this.owState = 'DATA'; this.readBuffer = [...this.rom()]; this.readBitIndex = 0; }
            else if (byte === 0x55) { this.owState = 'ROM_MATCH'; this.romMatchCount = 0; this.romMatchValid = true; }
            else if (byte === 0xF0) { this.owState = 'SEARCH_ROM'; this.searchBitIndex = 0; this.searchSlotStep = 0; }
            else this.owState = 'ROM_CMD';
        } else if (this.owState === 'ROM_MATCH') {
            if (byte !== (this.rom()[this.romMatchCount] ?? 0)) this.romMatchValid = false;
            this.romMatchCount++;
            if (this.romMatchCount >= 8) this.owState = this.romMatchValid ? 'FUNCTION_CMD' : 'IDLE';
        } else if (this.owState === 'FUNCTION_CMD') {
            if (byte === 0x44) {
                this.events.onConvertTemperature?.();
                this.owState = 'DATA';
                this.readBuffer = [0xFF];
                this.readBitIndex = 0;
            } else if (byte === 0xBE) {
                this.scratchpad = [...(this.events.onReadScratchpad?.() ?? [])];
                this.owState = 'DATA';
                this.readBuffer = [...this.scratchpad];
                this.readBitIndex = 0;
            } else {
                this.owState = 'DATA';
                this.readBuffer = [...this.scratchpad];
                this.readBitIndex = 0;
            }
        }
    }

    /**
     * Timeslot poll: returns the response bit the device should drive
     * (0 = pull LOW, 1 = release). Mirrors OneWireProtocol.onOneWireSlot.
     */
    pollSlot(): 0 | 1 {
        if (this.ignoreNextSlot) { this.ignoreNextSlot = false; return 1; }
        if (this.owState === 'SEARCH_ROM') {
            if (this.searchSlotStep === 3) { this.searchSlotStep = 0; return 1; }
            const romAddr = this.rom();
            const romBit = (romAddr[Math.floor(this.searchBitIndex / 8)] >> (this.searchBitIndex % 8)) & 1;
            let outBit = 1;
            if (this.searchSlotStep === 0) { outBit = romBit; this.searchSlotStep = 1; }
            else if (this.searchSlotStep === 1) { outBit = romBit ? 0 : 1; this.searchSlotStep = 2; }
            else return 1;
            return (outBit === 0 ? 0 : 1) as 0 | 1;
        }
        if (this.owState === 'DATA') {
            const buffer = this.readBuffer.length > 0 ? this.readBuffer : this.scratchpad;
            const byteIndex = Math.floor(this.readBitIndex / 8);
            const bitOffset = this.readBitIndex % 8;
            let outBit = 1;
            if (byteIndex < buffer.length) outBit = (buffer[byteIndex] >> bitOffset) & 1;
            this.readBitIndex++;
            return (outBit === 0 ? 0 : 1) as 0 | 1;
        }
        return 1;
    }

    setScratchpad(data: number[]): void { this.scratchpad = [...data]; }
    get state(): string { return this.owState; }
}
