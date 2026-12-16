import type { SoundEffectPresetId } from '../types';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (sharedAudioCtx && sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = null;
  }
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new AudioCtx();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const frameCount = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, frameCount, ctx.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < frameCount; i += 1) {
    channel[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

/**
 * Synthesizes crisp, zero-latency sound effects directly in the browser using Web Audio API.
 * Gracefully no-ops in headless or unsupported audio environments.
 */
export function playSoundEffect(
  effectId: SoundEffectPresetId,
  volumePercent = 80
): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const gainLevel = Math.max(0.01, Math.min(1, volumePercent / 100)) * 0.55;
  const now = ctx.currentTime;

  try {
    switch (effectId) {
      case 'punch': {
        // Low-mid kinetic impact body
        const osc = ctx.createOscillator();
        const bodyGain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(195, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.13);
        bodyGain.gain.setValueAtTime(gainLevel * 1.15, now);
        bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.connect(bodyGain);
        bodyGain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.17);

        // Short transient snap
        const noise = ctx.createBufferSource();
        noise.buffer = createNoiseBuffer(ctx, 0.06);
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1250, now);
        filter.Q.setValueAtTime(1.1, now);
        const snapGain = ctx.createGain();
        snapGain.gain.setValueAtTime(gainLevel * 0.65, now);
        snapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
        noise.connect(filter);
        filter.connect(snapGain);
        snapGain.connect(ctx.destination);
        noise.start(now);
        noise.stop(now + 0.06);
        break;
      }

      case 'whoosh': {
        const noise = ctx.createBufferSource();
        noise.buffer = createNoiseBuffer(ctx, 0.34);
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.setValueAtTime(1.8, now);
        filter.frequency.setValueAtTime(220, now);
        filter.frequency.exponentialRampToValueAtTime(2300, now + 0.14);
        filter.frequency.exponentialRampToValueAtTime(340, now + 0.32);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(gainLevel * 0.9, now + 0.12);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.33);

        noise.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        noise.start(now);
        noise.stop(now + 0.34);
        break;
      }

      case 'ding': {
        const partials = [
          { freq: 1567.98, amp: 0.72, decay: 0.46 }, // G6
          { freq: 3135.96, amp: 0.32, decay: 0.32 }, // G7 overtone
          { freq: 2349.32, amp: 0.16, decay: 0.24 }, // D7 shimmer
        ];
        partials.forEach(({ freq, amp, decay }) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now);
          gain.gain.setValueAtTime(0.001, now);
          gain.gain.linearRampToValueAtTime(gainLevel * amp, now + 0.008);
          gain.gain.exponentialRampToValueAtTime(0.0008, now + decay);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + decay + 0.02);
        });
        break;
      }

      case 'pop': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(380, now);
        osc.frequency.exponentialRampToValueAtTime(980, now + 0.055);
        gain.gain.setValueAtTime(gainLevel * 0.95, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.09);
        break;
      }

      case 'riser': {
        const noise = ctx.createBufferSource();
        noise.buffer = createNoiseBuffer(ctx, 0.44);
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.setValueAtTime(2.6, now);
        filter.frequency.setValueAtTime(240, now);
        filter.frequency.exponentialRampToValueAtTime(2800, now + 0.4);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(gainLevel * 0.85, now + 0.37);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.43);
        noise.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        noise.start(now);
        noise.stop(now + 0.44);
        break;
      }

      case 'vine-boom': {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(118, now);
        osc.frequency.exponentialRampToValueAtTime(33, now + 0.42);
        gain.gain.setValueAtTime(gainLevel * 1.25, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.46);
        break;
      }
    }
  } catch {
    // Ignore audio synthesis errors in restricted contexts
  }
}
