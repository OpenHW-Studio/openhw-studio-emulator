/**
 * host-providers.ts — HostProvider implementations (Unified API v1, §6E /
 * API-CATALOG.md §9.3). Phase 3B seam.
 *
 * Providers are INJECTED by the host (FE browser app, or runners/tests);
 * this module never touches browser globals. `createBrowserProviders`
 * takes every browser API as a parameter (getUserMedia-shaped camera,
 * WebSocket constructor, geolocation-shaped location, AudioContext
 * constructor, navigator.serial-shaped USB, OPFS-shaped files), so the
 * module loads safely headless and `available()` is honest per injection:
 * a capability reports available only when a usable API was actually
 * passed in. `createNullProviders` is the deterministic-offline default
 * (headless/tests): every capability present but unavailable.
 *
 * Every `invoke` is total: it never throws synchronously into the
 * simulation tick. Unavailable or failing operations return `null`.
 * Operations that are inherently async (camera capture, geolocation fix,
 * serial port request, OPFS directory handle) return the underlying
 * promise as `unknown`; the caller owns awaiting it.
 */

import type { HostCapability } from './types';
import type { HostProvider, HostProviders } from './extensions';

export type { HostProvider, HostProviders };

const ALL_CAPABILITIES: readonly HostCapability[] = [
  'camera', 'network', 'location', 'audio', 'usb', 'files',
];

/** getUserMedia-shaped camera API (only the used surface is required). */
export interface CameraApiLike {
  getUserMedia(constraints?: unknown): Promise<unknown>;
}

/** WebSocket-shaped constructor (only `new` is required). */
export type WebSocketCtorLike = new (url: string, protocols?: string | string[]) => unknown;

/** Geolocation-shaped location API. */
export interface GeolocationLike {
  getCurrentPosition(
    success: (position: unknown) => void,
    error?: (err: unknown) => void,
    options?: unknown,
  ): void;
}

/** AudioContext-shaped constructor (see audio-sink.ts for the sink). */
export type AudioContextCtorLike = new () => unknown;

/** navigator.serial-shaped USB API (only the used surface is required). */
export interface SerialLike {
  requestPort?(options?: unknown): Promise<unknown>;
  getPorts?(): Promise<unknown>;
}

/** OPFS-shaped files API (only the used surface is required). */
export interface OpfsLike {
  getDirectory?(options?: unknown): Promise<unknown>;
}

/**
 * Everything a browser host may inject. All fields optional; absence (or
 * a missing method on a present object) means that capability is
 * unavailable. No field is ever read from a global.
 */
export interface BrowserProviderEnv {
  camera?: CameraApiLike | null;
  webSocket?: WebSocketCtorLike | null;
  location?: GeolocationLike | null;
  audioContext?: AudioContextCtorLike | null;
  serial?: SerialLike | null;
  opfs?: OpfsLike | null;
}

function unavailableProvider(capability: HostCapability): HostProvider {
  return {
    capability,
    available: () => false,
    invoke: () => null,
  };
}

/** All capabilities unavailable — deterministic offline (headless/tests). */
export function createNullProviders(): HostProviders {
  const providers: HostProviders = {};
  for (const capability of ALL_CAPABILITIES) {
    providers[capability] = unavailableProvider(capability);
  }
  return providers;
}

/**
 * Wrap a synchronous operation so invoke() can never throw into the
 * tick: any synchronous failure degrades to `null`.
 */
function safeInvoke(op: () => unknown): unknown {
  try {
    return op();
  } catch {
    return null;
  }
}

function cameraProvider(api: CameraApiLike | null | undefined): HostProvider {
  const usable = typeof api?.getUserMedia === 'function';
  return {
    capability: 'camera',
    available: () => usable,
    invoke: (op, args) => {
      if (!usable || !api) return null;
      return safeInvoke(() => {
        if (op === 'getUserMedia' || op === 'capture') {
          return api.getUserMedia(args ?? true);
        }
        return null;
      });
    },
  };
}

function networkProvider(ctor: WebSocketCtorLike | null | undefined): HostProvider {
  const usable = typeof ctor === 'function';
  return {
    capability: 'network',
    available: () => usable,
    invoke: (op, args) => {
      if (!usable || !ctor) return null;
      return safeInvoke(() => {
        if (op === 'connect' && typeof args === 'string') {
          return new ctor(args);
        }
        if (op === 'connect' && args !== null && typeof args === 'object') {
          const url = (args as { url?: unknown }).url;
          const protocols = (args as { protocols?: unknown }).protocols;
          if (typeof url !== 'string') return null;
          return typeof protocols === 'string' || Array.isArray(protocols)
            ? new ctor(url, protocols as string | string[])
            : new ctor(url);
        }
        return null;
      });
    },
  };
}

function locationProvider(api: GeolocationLike | null | undefined): HostProvider {
  const usable = typeof api?.getCurrentPosition === 'function';
  return {
    capability: 'location',
    available: () => usable,
    invoke: (op, args) => {
      if (!usable || !api) return null;
      return safeInvoke(() => {
        if (op !== 'getCurrentPosition' && op !== 'getFix') return null;
        // Promise wrapper around the callback API; resolves null on error
        // so a denied permission degrades deterministically, never throws.
        return new Promise<unknown>((resolve) => {
          try {
            api.getCurrentPosition(
              (position) => resolve(position),
              () => resolve(null),
              args,
            );
          } catch {
            resolve(null);
          }
        });
      });
    },
  };
}

function audioProvider(ctor: AudioContextCtorLike | null | undefined): HostProvider {
  const usable = typeof ctor === 'function';
  return {
    capability: 'audio',
    available: () => usable,
    invoke: (op) => {
      if (!usable || !ctor) return null;
      return safeInvoke(() => (op === 'createContext' ? new ctor() : null));
    },
  };
}

function usbProvider(api: SerialLike | null | undefined): HostProvider {
  const usable = typeof api?.requestPort === 'function' || typeof api?.getPorts === 'function';
  return {
    capability: 'usb',
    available: () => usable,
    invoke: (op, args) => {
      if (!usable || !api) return null;
      return safeInvoke(() => {
        if (op === 'requestPort') return api.requestPort ? api.requestPort(args) : null;
        if (op === 'getPorts') return api.getPorts ? api.getPorts() : null;
        return null;
      });
    },
  };
}

function filesProvider(api: OpfsLike | null | undefined): HostProvider {
  const usable = typeof api?.getDirectory === 'function';
  return {
    capability: 'files',
    available: () => usable,
    invoke: (op, args) => {
      if (!usable || !api) return null;
      return safeInvoke(() => (op === 'getDirectory' && api.getDirectory ? api.getDirectory(args) : null));
    },
  };
}

/**
 * Build browser-backed providers from injected APIs. Every capability
 * key is always present; un-injected capabilities are the null
 * (unavailable) provider, exactly as in `createNullProviders()`.
 */
export function createBrowserProviders(env: BrowserProviderEnv = {}): HostProviders {
  return {
    camera: cameraProvider(env.camera),
    network: networkProvider(env.webSocket),
    location: locationProvider(env.location),
    audio: audioProvider(env.audioContext),
    usb: usbProvider(env.serial),
    files: filesProvider(env.opfs),
  };
}
