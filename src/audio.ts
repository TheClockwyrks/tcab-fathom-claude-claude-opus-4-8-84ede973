// Web Audio cues, synthesized (no files). Never throws; stays silent until the
// player interacts (browsers block autoplay) and when muted. specs/flow.md.

export class Audio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  muted = false;

  /** Call from a user gesture to create/resume the context. Safe to call often. */
  unlock() {
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext || (window as any).webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.5;
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === "suspended") void this.ctx.resume();
    } catch {
      /* audio is optional */
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
  }

  private now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  private tone(
    type: OscillatorType,
    f0: number,
    f1: number,
    dur: number,
    gain: number,
    delay = 0
  ) {
    if (!this.ctx || !this.master || this.muted) return;
    try {
      const t = this.now() + delay;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g).connect(this.master);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    } catch {
      /* ignore */
    }
  }

  private noise(dur: number, gain: number, freq: number) {
    if (!this.ctx || !this.master || this.muted) return;
    try {
      const t = this.now();
      const n = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = freq;
      const g = this.ctx.createGain();
      g.gain.value = gain;
      src.connect(bp).connect(g).connect(this.master);
      src.start(t);
    } catch {
      /* ignore */
    }
  }

  eat() {
    this.tone("triangle", 520, 900, 0.08, 0.18);
  }
  bonus() {
    this.tone("triangle", 600, 1200, 0.14, 0.22);
    this.tone("triangle", 900, 1500, 0.14, 0.18, 0.08);
  }
  sonar() {
    this.tone("sine", 900, 300, 0.4, 0.16);
  }
  ink() {
    this.noise(0.35, 0.22, 500);
    this.tone("sine", 220, 90, 0.35, 0.12);
  }
  predatorPing() {
    this.tone("sine", 520, 200, 0.5, 0.1);
  }
  lostYouPing() {
    this.tone("sawtooth", 420, 260, 0.5, 0.1);
  }
  flare() {
    this.tone("sawtooth", 200, 700, 0.5, 0.14);
  }
  alert() {
    this.tone("square", 700, 700, 0.12, 0.14);
    this.tone("square", 500, 500, 0.12, 0.12, 0.1);
  }
  caught() {
    this.tone("sawtooth", 300, 60, 0.7, 0.28);
    this.noise(0.5, 0.2, 300);
  }
  descend() {
    this.tone("sine", 300, 120, 0.5, 0.2);
    this.tone("sine", 200, 80, 0.7, 0.18, 0.12);
  }
  menuMove() {
    this.tone("square", 440, 440, 0.05, 0.08);
  }
  menuConfirm() {
    this.tone("square", 660, 990, 0.1, 0.12);
  }
  countBeep() {
    this.tone("sine", 660, 660, 0.08, 0.12);
  }
}
