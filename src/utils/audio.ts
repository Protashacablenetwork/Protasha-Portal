// Web Audio API lightweight sound effects for tactile mobile feedback

class SoundEffects {
  private ctx: AudioContext | null = null;

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  // Soft tactile click
  playTap() {
    try {
      const ctx = this.getContext();
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(600, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(150, ctx.currentTime + 0.05);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.06);
    } catch {
      // ignore audio errors
    }
  }

  // Melodic chime when checking balance
  playBalanceChime() {
    try {
      const ctx = this.getContext();
      if (!ctx) return;
      const notes = [523.25, 659.25, 783.99, 1046.50]; // C5, E5, G5, C6
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        const startTime = ctx.currentTime + idx * 0.06;
        gain.gain.setValueAtTime(0.001, startTime);
        gain.gain.linearRampToValueAtTime(0.15, startTime + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(startTime);
        osc.stop(startTime + 0.36);
      });
    } catch {
      // ignore
    }
  }

  // Success transaction confirmation fanfare
  playSuccess() {
    try {
      const ctx = this.getContext();
      if (!ctx) return;
      const chord = [587.33, 739.99, 880.00]; // D5, F#5, A5
      chord.forEach((freq) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.15, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.46);
      });
    } catch {
      // ignore
    }
  }
  // Alert chime for Sehri/Iftar last-10-min countdown & exact time arrival
  playFastingAlert(kind: 'countdown' | 'time_reached' = 'countdown') {
    try {
      const ctx = this.getContext();
      if (ctx) {
        const pattern =
          kind === 'time_reached'
            ? [
                { freq: 523.25, t: 0, dur: 0.28 }, // C5
                { freq: 659.25, t: 0.22, dur: 0.28 }, // E5
                { freq: 783.99, t: 0.44, dur: 0.35 }, // G5
                { freq: 1046.5, t: 0.72, dur: 0.65 }, // C6
                { freq: 783.99, t: 1.15, dur: 0.45 }, // G5
              ]
            : [
                { freq: 659.25, t: 0, dur: 0.22 }, // E5
                { freq: 880.0, t: 0.18, dur: 0.35 }, // A5
              ];
        pattern.forEach((n) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(n.freq, ctx.currentTime + n.t);
          gain.gain.setValueAtTime(0.001, ctx.currentTime + n.t);
          gain.gain.linearRampToValueAtTime(kind === 'time_reached' ? 0.22 : 0.16, ctx.currentTime + n.t + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + n.t + n.dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(ctx.currentTime + n.t);
          osc.stop(ctx.currentTime + n.t + n.dur + 0.02);
        });
      }
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(kind === 'time_reached' ? [260, 120, 260, 120, 420] : [180, 90, 180]);
      }
    } catch {
      // ignore audio/vibrate errors
    }
  }
}

export const sounds = new SoundEffects();
