/**
 * Shared host-bridge helpers for deterministic peripheral models.
 *
 * Components never reach into a runner's internals: they drive one of their
 * own manifest pins through this helper, which resolves the board-side net
 * (when the runner exposes it) and calls the runner-agnostic drive service.
 * All fallbacks are no-ops outside a running simulation, so the same model
 * is safe to instantiate in unit tests and in the UI.
 */

export type DriveCapable = {
    pins?: Record<string, { voltage?: number }>;
    setPinVoltage(pinId: string, voltage: number): void;
    _componentContext?: {
        engine?: {
            drivePin?: (boardPin: string, high: boolean) => void;
            nowCycles?: () => number;
            nowUs?: () => number;
        };
        netOf?: (pinId: string) => string | null;
    } | null;
    _driveBoardPin?: ((boardPin: string, isHigh: boolean) => void) | null;
    _setAvrPinDirect?: ((boardPin: string, isHigh: boolean) => void) | null;
    _simUpdatePhysics?: (() => void) | null;
    _boardNetOf?: ((componentPin: string) => string | null) | null;
};

/** Set a component pin to a logic level and notify the host bridge. */
export function driveLogicPin(component: DriveCapable, pinId: string, isHigh: boolean): void {
    const level = isHigh ? 5 : 0;
    component.setPinVoltage(pinId, level);

    let boardPin: string | null = null;
    try {
        if (typeof component._componentContext?.netOf === 'function') {
            boardPin = component._componentContext.netOf(pinId) ?? null;
        } else if (typeof component._boardNetOf === 'function') {
            boardPin = component._boardNetOf(pinId) ?? null;
        }
    } catch {
        boardPin = null;
    }

    const ctxDrive = component._componentContext?.engine?.drivePin;
    if (typeof ctxDrive === 'function' && boardPin) {
        try { ctxDrive(boardPin, isHigh); return; } catch { /* fall through */ }
    }
    const driver = component._driveBoardPin ?? component._setAvrPinDirect ?? null;
    if (driver && boardPin) {
        try { driver(boardPin, isHigh); return; } catch { /* fall through */ }
    }
    try { component._simUpdatePhysics?.(); } catch { /* no runner attached */ }
}

/** Resolve a hex/decimal attribute or register value without throwing. */
export function numericAttr(value: unknown, fallback: number): number {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string') {
        const s = value.trim();
        const n = /^0x[0-9a-f]+$/i.test(s) ? parseInt(s.slice(2), 16) : Number(s);
        if (Number.isFinite(n)) return n;
    }
    return fallback;
}

/**
 * Convert engine cycles to simulated microseconds. ARM runners inject their
 * own cycles-per-µs scale; the AVR legacy default is 16 MHz.
 */
export function cyclesToUs(
    component: {
        _componentContext?: { engine?: { nowCycles?: () => number; nowUs?: () => number } } | null;
        _boardCyclesPerUs?: (() => number) | null;
    },
    cpuCycles: number,
): number {
    let perUs = 16;
    try {
        const eng = component._componentContext?.engine;
        if (eng && typeof eng.nowCycles === 'function' && typeof eng.nowUs === 'function') {
            const c = Number(eng.nowCycles());
            const u = Number(eng.nowUs());
            if (Number.isFinite(c) && Number.isFinite(u) && c > 0 && u > 0) {
                perUs = c / u;
            }
        } else if (typeof component._boardCyclesPerUs === 'function') {
            const v = Number(component._boardCyclesPerUs());
            if (Number.isFinite(v) && v > 0) perUs = v;
        }
    } catch { /* keep AVR default */ }
    return cpuCycles / perUs;
}

/** Shared connectivity validator used by the new peripheral models. */
export function disconnectedPins(
    component: { id?: string; manifest?: { pins?: Array<{ id: string }> } },
    graph: Map<string, string[]>,
    ids: string[],
): string[] {
    const id = component.id ?? '';
    return ids.filter((pin) => !(graph.get(`${id}.${pin}`) || []).length);
}

export function issue(ruleId: string, message: string, componentId: string, remediation?: string) {
    return { ruleId, severity: 'warn', message, compIds: [componentId], remediation, autoFix: true };
}
