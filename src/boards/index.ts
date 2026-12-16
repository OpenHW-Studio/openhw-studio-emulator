/**
 * @openhw/emulator/boards — Board shell definitions, pin-map helpers, and
 * family metadata (Unified API v1, §4).
 *
 * Zero React/DOM imports: safe for runners, workers, Node CLI, and tests.
 * Reuses existing board manifest schemas behind `EngineAdapter` (ADR-0001 §7).
 */

import type { ComponentManifest, PinDef } from '../core/types';

export type BoardFamily =
    | 'avr'
    | 'esp32'
    | 'pico'
    | 'stm32'
    | 'uno-r4'
    | 'microbit'
    | 'sbc'
    | 'cpu';

export interface BoardPinDef {
    readonly id: string;
    readonly type?: PinDef['type'];
    readonly description?: string;
    readonly x?: number;
    readonly y?: number;
}

export interface BoardShellDefinition {
    readonly type: string;
    readonly label: string;
    readonly family: BoardFamily;
    readonly w: number;
    readonly h: number;
    readonly capabilities: readonly string[];
    readonly pins: readonly BoardPinDef[];
}

export interface BoardProfileSummary {
    readonly type: string;
    readonly family: BoardFamily;
    readonly clockHz: number;
    readonly capabilities: readonly string[];
}

export const BOARD_PROFILES: Readonly<Record<string, BoardProfileSummary>> = {
    'openhw-arduino-uno': { type: 'openhw-arduino-uno', family: 'avr', clockHz: 16_000_000, capabilities: ['gpio', 'pwm', 'analog', 'i2c', 'spi', 'uart'] },
    'openhw-arduino-mega': { type: 'openhw-arduino-mega', family: 'avr', clockHz: 16_000_000, capabilities: ['gpio', 'pwm', 'analog', 'i2c', 'spi', 'uart'] },
    'openhw-arduino-nano': { type: 'openhw-arduino-nano', family: 'avr', clockHz: 16_000_000, capabilities: ['gpio', 'pwm', 'analog', 'i2c', 'spi', 'uart'] },
    'openhw-attiny85': { type: 'openhw-attiny85', family: 'avr', clockHz: 8_000_000, capabilities: ['gpio', 'pwm', 'analog'] },
    'openhw-uno-r4-minima': { type: 'openhw-uno-r4-minima', family: 'uno-r4', clockHz: 48_000_000, capabilities: ['gpio', 'pwm', 'analog', 'i2c', 'spi', 'uart', 'quantum-sync'] },
    'openhw-uno-r4-wifi': { type: 'openhw-uno-r4-wifi', family: 'uno-r4', clockHz: 48_000_000, capabilities: ['gpio', 'pwm', 'analog', 'i2c', 'spi', 'uart', 'quantum-sync'] },
    'openhw-pico': { type: 'openhw-pico', family: 'pico', clockHz: 125_000_000, capabilities: ['gpio', 'pwm', 'analog', 'i2c', 'spi', 'uart'] },
    'openhw-pico-2': { type: 'openhw-pico-2', family: 'pico', clockHz: 150_000_000, capabilities: ['gpio', 'pwm', 'analog', 'i2c', 'spi', 'uart'] },
    'ESP32': { type: 'ESP32', family: 'esp32', clockHz: 240_000_000, capabilities: ['gpio', 'pwm', 'analog', 'i2c', 'spi', 'uart', 'i2s'] },
    'ESP32S3': { type: 'ESP32S3', family: 'esp32', clockHz: 240_000_000, capabilities: ['gpio', 'pwm', 'analog', 'i2c', 'spi', 'uart', 'i2s'] },
    'openhw-stm32-bluepill': { type: 'openhw-stm32-bluepill', family: 'stm32', clockHz: 72_000_000, capabilities: ['gpio', 'pwm', 'analog', 'i2c', 'spi', 'uart'] },
    'openhw-microbit-v2': { type: 'openhw-microbit-v2', family: 'microbit', clockHz: 64_000_000, capabilities: ['gpio', 'pwm', 'i2c', 'spi', 'uart', 'quantum-sync'] },
    'PI4': { type: 'PI4', family: 'sbc', clockHz: 1_500_000_000, capabilities: ['gpio', 'i2c', 'spi', 'uart'] },
    'RP4A': { type: 'RP4A', family: 'sbc', clockHz: 1_500_000_000, capabilities: ['gpio', 'i2c', 'spi', 'uart'] },
    'RP4B': { type: 'RP4B', family: 'sbc', clockHz: 1_500_000_000, capabilities: ['gpio', 'i2c', 'spi', 'uart'] },
};

export function inferBoardFamily(type: string): BoardFamily {
    const t = String(type || '').toLowerCase();
    if (t.includes('uno-r4')) return 'uno-r4';
    if (t.includes('pico')) return 'pico';
    if (t.includes('esp32')) return 'esp32';
    if (t.includes('stm32')) return 'stm32';
    if (t.includes('microbit')) return 'microbit';
    if (t.startsWith('pi') || t.startsWith('rp4')) return 'sbc';
    if (/6502|8051|8085|8086|8088|z80|rv32/.test(t)) return 'cpu';
    return 'avr';
}

export function toBoardShell(manifest: ComponentManifest): BoardShellDefinition {
    const type = String(manifest.type || '');
    const pins: BoardPinDef[] = Array.isArray(manifest.pins)
        ? manifest.pins.map((p) => ({
            id: String(p.id),
            type: p.type,
            description: p.description,
            x: p.x,
            y: p.y,
        }))
        : [];
    const rawBounds = manifest.bounds as { w?: number; h?: number } | undefined;
    return {
        type,
        label: String(manifest.label || type),
        family: inferBoardFamily(type),
        w: Number(manifest.w ?? rawBounds?.w ?? 200),
        h: Number(manifest.h ?? rawBounds?.h ?? 150),
        capabilities: Array.isArray(manifest.capabilities) ? [...manifest.capabilities] : ['gpio'],
        pins,
    };
}

export function getBoardPinIds(board: BoardShellDefinition): string[] {
    return board.pins.map((p) => p.id);
}

export function findBoardPin(board: BoardShellDefinition, pinId: string): BoardPinDef | undefined {
    const target = String(pinId || '').toUpperCase();
    return board.pins.find((p) => p.id.toUpperCase() === target);
}

export function createBoardShellMap(
    manifests: readonly ComponentManifest[],
): Record<string, BoardShellDefinition> {
    const out: Record<string, BoardShellDefinition> = {};
    for (const m of manifests) {
        if (m && typeof m.type === 'string' && m.type) {
            out[m.type] = toBoardShell(m);
        }
    }
    return out;
}
