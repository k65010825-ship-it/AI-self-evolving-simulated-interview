export type HitSfxKind = 'critical' | 'weakness' | 'graze' | 'breach' | 'assisted' | 'guard';

class AbyssSfxSynth {
  private ctx: AudioContext | null = null;
  private enabled = true;
  private suppressed = false;

  setEnabled(next: boolean): void {
    this.enabled = next;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setSuppressed(next: boolean): void {
    this.suppressed = next;
  }

  private ensureContext(): AudioContext | null {
    if (!this.enabled || this.suppressed) return null;
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    durationSec: number,
    type: OscillatorType = 'triangle',
    gainPeak = 0.045,
    delaySec = 0,
    endFreq?: number,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const start = ctx.currentTime + delaySec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      if (endFreq !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), start + durationSec);
      }
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + durationSec + 0.02);
    } catch {
      // Audio playback must never break UI flow.
    }
  }

  tick(): void {
    this.tone(760, 0.045, 'triangle', 0.026, 0, 920);
  }

  confirm(): void {
    this.tone(520, 0.07, 'triangle', 0.045, 0, 780);
    this.tone(1040, 0.09, 'sine', 0.035, 0.045);
  }

  wipe(): void {
    this.tone(360, 0.14, 'sawtooth', 0.022, 0, 920);
  }

  typePulse(): void {
    this.tone(980, 0.022, 'square', 0.012);
  }

  hit(kind: HitSfxKind): void {
    if (kind === 'critical') {
      this.tone(587.33, 0.08, 'triangle', 0.055, 0);
      this.tone(880, 0.1, 'triangle', 0.055, 0.05);
      this.tone(1174.66, 0.16, 'sine', 0.05, 0.1);
    } else if (kind === 'weakness') {
      this.tone(523.25, 0.08, 'triangle', 0.045, 0);
      this.tone(783.99, 0.12, 'sine', 0.045, 0.06);
    } else if (kind === 'graze') {
      this.tone(440, 0.09, 'triangle', 0.035, 0, 520);
    } else if (kind === 'breach') {
      this.tone(240, 0.14, 'sawtooth', 0.032, 0, 160);
    } else if (kind === 'assisted') {
      this.tone(660, 0.08, 'sine', 0.035, 0);
      this.tone(880, 0.1, 'sine', 0.032, 0.06);
    } else {
      this.tone(392, 0.12, 'sine', 0.035, 0, 523.25);
    }
  }

  hint(): void {
    this.tone(659.25, 0.08, 'sine', 0.04, 0);
    this.tone(987.77, 0.12, 'sine', 0.035, 0.06);
  }

  clarify(): void {
    this.tone(493.88, 0.09, 'triangle', 0.04, 0);
    this.tone(587.33, 0.11, 'triangle', 0.04, 0.07);
  }

  victory(): void {
    this.tone(523.25, 0.1, 'triangle', 0.045, 0);
    this.tone(659.25, 0.1, 'triangle', 0.045, 0.08);
    this.tone(783.99, 0.11, 'triangle', 0.045, 0.16);
    this.tone(1046.5, 0.24, 'sine', 0.055, 0.24);
  }

  trophy(): void {
    this.tone(659.25, 0.08, 'sine', 0.045, 0);
    this.tone(783.99, 0.08, 'sine', 0.045, 0.07);
    this.tone(1318.51, 0.22, 'triangle', 0.05, 0.14);
  }

  coin(): void {
    this.tone(987.77, 0.06, 'sine', 0.04, 0);
    this.tone(1318.51, 0.14, 'sine', 0.045, 0.055);
  }

  error(): void {
    this.tone(220, 0.12, 'sawtooth', 0.03, 0, 150);
  }
}

export const sfx = new AbyssSfxSynth();
