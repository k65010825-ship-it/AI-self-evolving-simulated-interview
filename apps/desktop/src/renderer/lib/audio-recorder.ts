import { encodeMono16kWav } from './wav-encoder.ts';

export interface ActiveRecorder {
  stop(): Promise<{ wavBase64: string; byteLength: number; durationMs: number }>;
  cancel(): void;
}

export async function startMicRecorder(
  onElapsed?: (seconds: number) => void,
  onLevel?: (level01: number) => void,
): Promise<ActiveRecorder> {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    throw new Error('当前环境不支持麦克风录音采集。');
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const AudioCtx = window.AudioContext;
  if (!AudioCtx) {
    for (const track of stream.getTracks()) track.stop();
    throw new Error('当前环境不支持 AudioContext。');
  }
  const ctx = new AudioCtx();
  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const silentGain = ctx.createGain();
  silentGain.gain.value = 0;

  const chunks: Float32Array[] = [];
  let totalSamples = 0;
  let cleaned = false;
  const startedAt = Date.now();
  const timer = window.setInterval(() => {
    onElapsed?.(Math.min(120, Math.floor((Date.now() - startedAt) / 1000)));
  }, 300);

  processor.onaudioprocess = (event) => {
    const channel = event.inputBuffer.getChannelData(0);
    const copy = new Float32Array(channel.length);
    copy.set(channel);
    chunks.push(copy);
    totalSamples += copy.length;
    if (onLevel) {
      let sum = 0;
      for (let i = 0; i < copy.length; i += 4) {
        const s = copy[i] ?? 0;
        sum += s * s;
      }
      const rms = Math.sqrt(sum / Math.max(1, Math.ceil(copy.length / 4)));
      onLevel(Math.min(1, rms * 5.2));
    }
  };

  source.connect(processor);
  processor.connect(silentGain);
  silentGain.connect(ctx.destination);

  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    window.clearInterval(timer);
    onLevel?.(0);
    processor.disconnect();
    source.disconnect();
    silentGain.disconnect();
    for (const track of stream.getTracks()) track.stop();
    await ctx.close().catch(() => undefined);
  };

  return {
    async stop() {
      const sampleRate = ctx.sampleRate;
      await cleanup();
      const merged = new Float32Array(totalSamples);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.length;
      }
      return encodeMono16kWav(merged, sampleRate);
    },
    cancel() {
      void cleanup();
    },
  };
}
