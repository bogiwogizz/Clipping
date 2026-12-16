import test from 'node:test';
import assert from 'node:assert/strict';
import {
  encodePcm16Wav,
  parsePcm16WavToMono16k,
  resampleMonoPcm,
  uint8ArrayToBase64,
} from './audioExtractor';

test('resampleMonoPcm downsamples audio cleanly and preserves endpoints', () => {
  const input = new Float32Array([0, 0.25, 0.5, 0.75, 1.0, 0.75, 0.5, 0.25]);
  const resampled = resampleMonoPcm(input, 32000, 16000);
  assert.equal(resampled.length, 4);
  assert.equal(resampled[0], 0);
  assert.equal(resampled[2], 1.0);

  const sameRate = resampleMonoPcm(input, 16000, 16000);
  assert.equal(sameRate.length, input.length);
});

test('encodePcm16Wav writes a valid RIFF WAVE 16-bit mono PCM buffer', () => {
  const samples = new Float32Array([0, 0.5, -0.5, 1.0, -1.0]);
  const wav = encodePcm16Wav(samples, 16000);

  assert.equal(wav.length, 44 + samples.length * 2);
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const riff = String.fromCharCode(wav[0], wav[1], wav[2], wav[3]);
  const wave = String.fromCharCode(wav[8], wav[9], wav[10], wav[11]);
  assert.equal(riff, 'RIFF');
  assert.equal(wave, 'WAVE');
  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 1); // mono
  assert.equal(view.getUint32(24, true), 16000); // sampleRate
  assert.equal(view.getUint16(34, true), 16); // bitsPerSample
  assert.equal(view.getUint32(40, true), samples.length * 2); // data bytes

  const b64 = uint8ArrayToBase64(wav);
  assert.equal(b64.startsWith('UklGR'), true); // "RIFF" in base64
});

test('parsePcm16WavToMono16k resamples to 16kHz mono Float32Array and rejects silent or invalid WAV', () => {
  const wav32k = encodePcm16Wav(new Float32Array([0.2, 0.4, -0.4, -0.2, 0.3, 0.1]), 32000);
  const parsed = parsePcm16WavToMono16k(wav32k);
  assert.equal(parsed.sampleRate, 16000);
  assert.equal(parsed.pcm16k instanceof Float32Array, true);
  assert.equal(parsed.pcm16k.length, 3);

  const silentWav = encodePcm16Wav(new Float32Array(1600), 16000);
  assert.throws(() => parsePcm16WavToMono16k(silentWav), /silence|audible/i);

  assert.throws(() => parsePcm16WavToMono16k(new Uint8Array(12)), /empty|truncated/i);

  const badHeader = new Uint8Array(64);
  badHeader[0] = 65;
  assert.throws(() => parsePcm16WavToMono16k(badHeader), /unrecognized/i);
});
