/**
 * audio-sink.ts — AudioSink implementations (Unified API v1, §6F /
 * API-CATALOG.md §9.10). Phase 3B seam.
 *
 * `NullAudioSink` is the headless/test default (total no-op).
 * `WebAudioSink` wraps an injected AudioContext-shaped object — the
 * host (FE) owns the real AudioContext; this module reads no globals.
 * Playback is deliberately simple and resample-free: each push() is
 * written into an AudioBuffer at the caller's rateHz and scheduled
 * back-to-back after the previous chunk. push()/setGain() never throw:
 * an absent, suspended, or half-shaped context degrades to silence.
 */

import type { AudioSink } from './extensions';

export type { AudioSink };

/** AudioBuffer-shaped surface WebAudioSink writes into. */
export interface AudioBufferLike {
  getChannelData(channel: number): Float32Array;
}

/** AudioBufferSource-shaped surface WebAudioSink schedules. */
export interface AudioBufferSourceLike {
  buffer: unknown;
  connect(destination: unknown): void;
  start(when?: number): void;
}

/** GainNode-shaped surface WebAudioSink drives. */
export interface GainNodeLike {
  gain: { value: number };
  connect(destination: unknown): void;
}

/** Minimal AudioContext-shaped object a host may inject. */
export interface AudioContextLike {
  readonly sampleRate: number;
  readonly currentTime: number;
  readonly state?: string;
  readonly destination: unknown;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike;
  createBufferSource(): AudioBufferSourceLike;
  createGain(): GainNodeLike;
  resume?(): unknown;
}

/** Headless/test sink: accepts everything, plays nothing, never throws. */
export class NullAudioSink implements AudioSink {
  push(_samples: Int16Array, _rateHz: number): void {
    // Intentionally empty — deterministic silence.
  }

  setGain(_v: number): void {
    // Intentionally empty — deterministic silence.
  }
}

/**
 * AudioContext-backed sink. The context is injected (may be null/absent
 * or suspended; all such cases degrade to silence without throwing).
 * Chunks play back-to-back at their own rateHz with no resampling:
 * the host AudioContext resamples the buffer to device rate itself.
 */
export class WebAudioSink implements AudioSink {
  private _gain: GainNodeLike | null = null;
  private _gainValue = 1;
  private _nextStartTime = 0;

  constructor(private readonly ctx: AudioContextLike | null | undefined) {
    if (this.ctx && typeof this.ctx.createGain === 'function') {
      try {
        this._gain = this.ctx.createGain();
        this._gain.gain.value = this._gainValue;
        this._gain.connect(this.ctx.destination);
      } catch {
        this._gain = null;
      }
    }
  }

  setGain(v: number): void {
    if (!Number.isFinite(v)) return;
    this._gainValue = Math.max(0, Math.min(1, v));
    try {
      if (this._gain) this._gain.gain.value = this._gainValue;
    } catch {
      // A half-shaped context must never throw into the tick.
    }
  }

  push(samples: Int16Array, rateHz: number): void {
    const ctx = this.ctx;
    if (!ctx || !samples || samples.length === 0) return;
    if (!Number.isFinite(rateHz) || rateHz <= 0) return;
    if (typeof ctx.createBuffer !== 'function' || typeof ctx.createBufferSource !== 'function') return;
    try {
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        // Fire-and-forget: playback below still schedules; a browser may
        // keep the context suspended until a user gesture resumes it.
        const pending = ctx.resume() as unknown;
        if (pending && typeof (pending as { catch?: unknown }).catch === 'function') {
          (pending as { catch: (onRejected: () => void) => void }).catch(() => undefined);
        }
      }
      const buffer = ctx.createBuffer(1, samples.length, rateHz);
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) {
        channel[i] = samples[i] / 32768;
      }
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this._gain ?? ctx.destination);
      const now = ctx.currentTime;
      const when = Math.max(now, this._nextStartTime);
      source.start(when);
      this._nextStartTime = when + samples.length / rateHz;
    } catch {
      // Absent/suspended/broken context ⇒ silence, never a throw.
    }
  }
}
