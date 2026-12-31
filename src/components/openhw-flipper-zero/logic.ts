import { BaseComponent } from '../BaseComponent';
import type { ComponentContext, StepContext } from '../../core/types';
import { St7565Logic } from '../openhw-st7565/logic';
import st7565Manifest from '../openhw-st7565/manifest.json';

export type FlipperButton = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'OK' | 'BACK';

const BUTTON_PIN_MAP: Record<FlipperButton, string> = {
    UP: 'PB10',
    DOWN: 'PC6',
    LEFT: 'PB11',
    RIGHT: 'PB12',
    OK: 'PH3',
    BACK: 'PC13',
};

export class FlipperZeroLogic extends BaseComponent {
    private display: St7565Logic;
    private buttons: Record<FlipperButton, boolean> = {
        UP: false,
        DOWN: false,
        LEFT: false,
        RIGHT: false,
        OK: false,
        BACK: false,
    };
    private lastButton: FlipperButton | 'NONE' = 'NONE';
    private ledRgb: [number, number, number] = [255, 130, 0];
    private buzzerHz = 0;

    constructor(id: string, manifest: any) {
        super(id, manifest);
        this.display = new St7565Logic(`${id}__st7565`, st7565Manifest);
        this.syncCompositeState();
    }

    getDisplay(): St7565Logic {
        return this.display;
    }

    override init(ctx: ComponentContext): void {
        super.init(ctx);
        this.display.init(ctx);
        this.syncCompositeState();
    }

    override reset(): void {
        super.reset();
        this.display.reset();
        this.buttons = { UP: false, DOWN: false, LEFT: false, RIGHT: false, OK: false, BACK: false };
        this.lastButton = 'NONE';
        this.ledRgb = [255, 130, 0];
        this.buzzerHz = 0;
        this.syncCompositeState();
    }

    override destroy(): void {
        this.display.destroy();
        super.destroy();
    }

    override capabilities(): string[] {
        return ['gpio', 'spi', 'display', 'audio', 'pwm'];
    }

    override update(ctxOrCycles: number | StepContext, wires?: any[], instances?: BaseComponent[]): void {
        this.display.update(ctxOrCycles, wires, instances);
    }

    /** Route internal SPI1 display traffic (`PA5`/`PA7`/`PA4`/`PB0`/`PB1`) into ST7565. */
    onSPIByte(byte: number, byteIndex = 0): void {
        this.display.onSPIByteReceived(byte, byteIndex);
        this.syncCompositeState();
    }

    setDisplayDC(isData: boolean, cycles = 0): void {
        this.display.onPinStateChange('DC', isData, cycles);
    }

    setDisplayCS(selected: boolean): void {
        if (selected) this.display.onCSAssert();
        else this.display.onCSDeassert(undefined as any);
    }

    /** Interactive D-pad / Back button press/release (active-low GPIO + state). */
    setButton(btn: FlipperButton, pressed: boolean): void {
        if (!(btn in this.buttons)) return;
        this.buttons[btn] = Boolean(pressed);
        if (pressed) this.lastButton = btn;
        const mappedPin = BUTTON_PIN_MAP[btn];
        if (mappedPin) {
            this.ctxDrivePin(mappedPin, !pressed);
        }
        this.syncCompositeState();
    }

    setLed(r: number, g: number, b: number): void {
        this.ledRgb = [r & 0xff, g & 0xff, b & 0xff];
        this.syncCompositeState();
    }

    onPWMSignal(_pinId: string, frequencyHz: number, dutyCycle: number): void {
        this.buzzerHz = dutyCycle > 0.01 ? Math.round(frequencyHz) : 0;
        this.syncCompositeState();
    }

    override onEvent(event: any): void {
        if (!event || typeof event !== 'object') return;
        if (event.type === 'button' && event.button) {
            this.setButton(String(event.button).toUpperCase() as FlipperButton, Boolean(event.pressed ?? true));
        }
    }

    private syncCompositeState(): void {
        const d = this.display.getSyncState();
        const existingSab = (this.state as any)?.vramSab;
        this.setState({
            width: d.width,
            height: d.height,
            displayOn: d.displayOn,
            inverted: d.inverted,
            allPixelsOn: d.allPixelsOn,
            backlight: d.backlight,
            vramFillPercent: d.vramFillPercent,
            vram: d.vram,
            ...(existingSab ? { vramSab: existingSab } : {}),
            buttons: { ...this.buttons },
            lastButton: this.lastButton,
            ledRgb: [...this.ledRgb],
            buzzerHz: this.buzzerHz,
        });
    }

    getSyncState() {
        const d = this.display.getSyncState();
        return {
            ...d,
            buttons: { ...this.buttons },
            lastButton: this.lastButton,
            ledRgb: [...this.ledRgb],
            buzzerHz: this.buzzerHz,
        };
    }

    onCustomTelemetry(): void {
        const d = this.display.getSyncState();
        this.setCustomTelemetry({
            displayOn: d.displayOn,
            vramFillPercent: d.vramFillPercent,
            lastButton: this.lastButton,
            buzzerHz: this.buzzerHz,
        });
    }

    validate(): null {
        return null;
    }
}

export { FlipperZeroLogic as Logic };
