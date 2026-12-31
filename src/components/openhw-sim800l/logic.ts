import { UARTProtocol } from '../../protocol-handlers/uart-device';
import type { StepContext } from '../../core/types';
import { disconnectedPins, issue, numericAttr } from '../bridge-drive';

// SIM800L GSM/GPRS module (SIMCom SIM800 series AT command set) — UART
// command interface at 9600 baud (factory default). The logic parses AT
// command lines fed byte-wise through onUARTByte() (golden-path subset,
// each response byte-exact against the SIM800 AT manual's framing):
//   AT            → OK
//   ATE0 / ATE1   → echo off/on (+ OK); echo defaults ON at power-up
//   AT+CMGF=0|1   → SMS PDU/text mode select (+ OK)
//   AT+CMGS="n"   → "> " prompt; body bytes until Ctrl-Z (0x1A) →
//                   +CMGS: <ref> (ref counts up from 1) + OK; ESC aborts
//   AT+CSQ        → +CSQ: <rssi>,99 (rssi attr, 0..31; 99 = unknown)
//   AT+CREG?      → +CREG: 0,1 (registered, home network)
//   anything else → ERROR
// Responses are queued on the UARTProtocol TX ring; runners pump
// getNextTXByte() into the guest UART RX. A boot "RDY" unsolicited
// result is emitted once on first update(), as on real hardware.
// Echo is per received byte when enabled (the command line itself is
// echoed before its final result), except inside an SMS body.

const CR = 0x0d;
const LF = 0x0a;
const CTRL_Z = 0x1a;
const ESC = 0x1b;

export class SIM800LLogic extends UARTProtocol {
    private echoOn = true;
    private textMode = false;
    private inBody = false;
    private lineBuf = '';
    private bodyBuf = '';
    private bootEmitted = false;
    private cmgsRef = 0;
    private smsSent = 0;
    private justCR = false;
    private csq: number;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.csq = Math.max(0, Math.min(31, Math.round(numericAttr(manifest?.attrs?.csq, 23))));
        this.state = {
            ...this.state,
            echoOn: true,
            textMode: false,
            smsSent: 0,
            lastSmsBody: '',
            lastCmgsRef: 0,
            csq: this.csq,
            registered: true,
        };
    }

    // Phase 3 v1: power-on reset (base snapshot is pre-subclass; restore own state).
    reset(): void {
        super.reset();
        this.echoOn = true;
        this.textMode = false;
        this.inBody = false;
        this.lineBuf = '';
        this.bodyBuf = '';
        this.bootEmitted = false;
        this.cmgsRef = 0;
        this.smsSent = 0;
        this.justCR = false;
        this.csq = Math.max(0, Math.min(31, Math.round(numericAttr(this.manifest?.attrs?.csq, 23))));
        this.txQueue = [];
        this.state = {
            ...this.state,
            echoOn: true,
            textMode: false,
            smsSent: 0,
            lastSmsBody: '',
            lastCmgsRef: 0,
            csq: this.csq,
            registered: true,
        };
    }

    private queueText(text: string): void {
        for (let i = 0; i < text.length; i++) this.txQueue.push(text.charCodeAt(i) & 0xff);
    }

    private queueResult(lines: string[]): void {
        if (lines.length === 0) {
            this.queueText('\r\nOK\r\n');
        } else {
            this.queueText(`\r\n${lines.join('\r\n')}\r\n\r\nOK\r\n`);
        }
    }

    private queueError(): void {
        this.queueText('\r\nERROR\r\n');
    }

    override onUARTByte(byte: number): void {
        const b = byte & 0xff;
        if (this.inBody) {
            if (b === CTRL_Z) {
                this.inBody = false;
                this.cmgsRef++;
                this.smsSent++;
                const body = this.bodyBuf;
                this.bodyBuf = '';
                this.setState({
                    smsSent: this.smsSent,
                    lastSmsBody: body,
                    lastCmgsRef: this.cmgsRef,
                });
                this.queueResult([`+CMGS: ${this.cmgsRef}`]);
            } else if (b === ESC) {
                this.inBody = false;
                this.bodyBuf = '';
                this.queueText('\r\nOK\r\n');
            } else if (b !== CR && b !== LF) {
                this.bodyBuf += String.fromCharCode(b);
            }
            return;
        }

        // Echo verbatim, except the LF half of a CRLF pair (the CR already
        // terminated the line; on hardware its echo races the response,
        // and the deterministic choice here is: CRLF counts once).
        if (b === LF && this.justCR) {
            this.justCR = false;
            return;
        }
        this.justCR = b === CR;
        if (this.echoOn) this.txQueue.push(b);

        if (b === CR || b === LF) {
            // CR or LF terminates the line (CRLF hosts: the LF after a
            // CR-flushed line sees an empty buffer and is ignored).
            const line = this.lineBuf;
            this.lineBuf = '';
            if (line.length > 0) this.handleCommand(line);
            return;
        }
        this.lineBuf += String.fromCharCode(b);
    }

    private handleCommand(rawLine: string): void {
        const line = rawLine.trim().toUpperCase();
        if (!line.startsWith('AT')) {
            this.queueError();
            return;
        }
        if (line === 'AT') {
            this.queueResult([]);
            return;
        }
        if (line === 'ATE0') {
            this.echoOn = false;
            this.setState({ echoOn: false });
            this.queueResult([]);
            return;
        }
        if (line === 'ATE1') {
            this.echoOn = true;
            this.setState({ echoOn: true });
            this.queueResult([]);
            return;
        }
        if (line === 'AT+CMGF=1' || line === 'AT+CMGF=0') {
            this.textMode = line.endsWith('=1');
            this.setState({ textMode: this.textMode });
            this.queueResult([]);
            return;
        }
        if (line.startsWith('AT+CMGS=')) {
            this.inBody = true;
            this.bodyBuf = '';
            this.queueText('\r\n> ');
            return;
        }
        if (line === 'AT+CSQ') {
            this.queueResult([`+CSQ: ${this.csq},99`]);
            return;
        }
        if (line === 'AT+CREG?') {
            this.queueResult(['+CREG: 0,1']);
            return;
        }
        this.queueError();
    }

    update(_cpuCyclesOrCtx?: number | StepContext): void {
        if (!this.bootEmitted) {
            this.bootEmitted = true;
            this.queueText('RDY\r\n');
        }
    }

    onCustomTelemetry(): void {
        this.setCustomTelemetry({
            echoOn: this.echoOn ? 1 : 0,
            textMode: this.textMode ? 1 : 0,
            smsSent: this.smsSent,
            lastSmsBody: this.bodyBuf || String(this.state.lastSmsBody || ''),
            csq: this.csq,
        });
    }

    uiState() {
        return {
            f: { csq: this.csq },
            i: { enabled: this.smsSent > 0 ? 1 : 0 },
        };
    }

    validate(component: any, graph: Map<string, string[]>) {
        const missing = disconnectedPins(component, graph, ['VCC', 'GND', 'RXD', 'TXD']);
        if (missing.length) return issue('sim800l-wiring', `⚠️ [SIM800L ${component.id}] Disconnected pins: ${missing.join(', ')}.`, component.id, 'Wire VCC, GND, RXD and TXD to the board UART pins.');
        return null;
    }
}
