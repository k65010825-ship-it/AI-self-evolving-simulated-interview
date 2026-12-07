const TARGET_SAMPLE_RATE = 16000;
const MAX_DURATION_SECONDS = 120;
const MAX_WAV_BYTES = 4 * 1024 * 1024;

function clampPcm16(sample: number): number {
  const clamped = Math.max(-1, Math.min(1, sample));
  return clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
}

function resampleToMono16k(samples: Float32Array, sourceRate: number): Int16Array {
  if (!Number.isFinite(sourceRate) || sourceRate < 8000 || sourceRate > 192000) {
    throw new Error('AUDIO_SAMPLE_RATE_UNSUPPORTED');
  }
  if (samples.length === 0) {
    throw new Error('AUDIO_EMPTY');
  }
  const durationSeconds = samples.length / sourceRate;
  if (durationSeconds > MAX_DURATION_SECONDS) {
    throw new Error('AUDIO_DURATION_EXCEEDED');
  }
  if (sourceRate === TARGET_SAMPLE_RATE) {
    const out = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i += 1) {
      out[i] = clampPcm16(samples[i] ?? 0);
    }
    return out;
  }
  const targetLength = Math.max(1, Math.round((samples.length * TARGET_SAMPLE_RATE) / sourceRate));
  const out = new Int16Array(targetLength);
  const ratio = sourceRate / TARGET_SAMPLE_RATE;
  for (let i = 0; i < targetLength; i += 1) {
    const pos = i * ratio;
    const left = Math.min(samples.length - 1, Math.floor(pos));
    const right = Math.min(samples.length - 1, left + 1);
    const frac = pos - left;
    const sample = (samples[left] ?? 0) * (1 - frac) + (samples[right] ?? 0) * frac;
    out[i] = clampPcm16(sample);
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, offset + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Converts float PCM audio samples into a mono 16kHz PCM16 RIFF/WAVE base64 payload
 * within local speech transport bounds (<= 120s, <= 4MiB).
 */
export function encodeMono16kWav(
  samples: Float32Array,
  sourceSampleRate: number,
): { wavBase64: string; byteLength: number; durationMs: number } {
  const pcm = resampleToMono16k(samples, sourceSampleRate);
  const dataByteLength = pcm.length * 2;
  const byteLength = 44 + dataByteLength;
  if (byteLength > MAX_WAV_BYTES) {
    throw new Error('AUDIO_SIZE_EXCEEDED');
  }
  const buffer = new ArrayBuffer(byteLength);
  const view = new DataView(buffer);

  // RIFF header
  view.setUint32(0, 0x52494646, false); // "RIFF"
  view.setUint32(4, 36 + dataByteLength, true);
  view.setUint32(8, 0x57415645, false); // "WAVE"
  // fmt subchunk
  view.setUint32(12, 0x666d7420, false); // "fmt "
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = PCM (1)
  view.setUint16(22, 1, true); // NumChannels = 1
  view.setUint32(24, TARGET_SAMPLE_RATE, true); // SampleRate = 16000
  view.setUint32(28, TARGET_SAMPLE_RATE * 2, true); // ByteRate
  view.setUint16(32, 2, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample = 16
  // data subchunk
  view.setUint32(36, 0x64617461, false); // "data"
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < pcm.length; i += 1) {
    view.setInt16(offset, pcm[i] ?? 0, true);
    offset += 2;
  }

  return {
    wavBase64: bytesToBase64(new Uint8Array(buffer)),
    byteLength,
    durationMs: Math.round((pcm.length / TARGET_SAMPLE_RATE) * 1000),
  };
}
