/* tslint:disable */
/* eslint-disable */

/**
 * wasm-bindgen init hook (same shape as grading engine / MAX30102 core).
 */
export function _wasm_init_hook(): void;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly _wasm_init_hook: () => void;
    readonly ssd1306_create: () => number;
    readonly ssd1306_destroy: (a: number) => void;
    readonly ssd1306_mark_dirty: (a: number, b: number) => void;
    readonly ssd1306_on_i2c: (a: number, b: number, c: number) => number;
    readonly ssd1306_state_len: () => number;
    readonly ssd1306_state_ptr: (a: number) => number;
    readonly ssd1306_update: (a: number, b: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
