// Synthesised sleigh bells and wind (Web Audio, no samples). Starts only from
// a user gesture; volume follows the sleigh's speed.
export class SleighAudio {
  constructor() {
    this.ctx = null;
    this.on = false;
    this.nextJingle = 0;
    this.speed = 0;
  }

  async start() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error('Web Audio unavailable');
      this.ctx = new AC();
      const c = this.ctx;
      this.master = c.createGain();
      this.master.gain.value = 0;
      this.master.connect(c.destination);
      // wind: looping filtered noise
      const len = c.sampleRate * 3;
      const buf = c.createBuffer(1, len, c.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        last = 0.985 * last + 0.015 * (Math.random() * 2 - 1);
        d[i] = last * 6;
      }
      this.wind = c.createBufferSource();
      this.wind.buffer = buf;
      this.wind.loop = true;
      this.windFilter = c.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 500;
      this.windFilter.Q.value = 0.7;
      this.windGain = c.createGain();
      this.windGain.gain.value = 0.15;
      this.wind.connect(this.windFilter).connect(this.windGain).connect(this.master);
      this.wind.start();
      this.bellBus = c.createGain();
      this.bellBus.gain.value = 0.5;
      const verb = c.createConvolver();
      verb.buffer = this.impulse(1.6);
      const wet = c.createGain();
      wet.gain.value = 0.35;
      this.bellBus.connect(this.master);
      this.bellBus.connect(verb).connect(wet).connect(this.master);
    }
    await this.ctx.resume();
    this.on = true;
    this.master.gain.setTargetAtTime(0.8, this.ctx.currentTime, 0.3);
  }

  stop() {
    if (!this.ctx) return;
    this.on = false;
    this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
  }

  impulse(sec) {
    const c = this.ctx;
    const len = Math.floor(c.sampleRate * sec);
    const b = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    return b;
  }

  bell(t, base, amp) {
    const c = this.ctx;
    // inharmonic partials of a small cast-brass bell
    const partials = [1, 2.32, 4.25, 6.63, 9.38];
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.9);
    g.connect(this.bellBus);
    partials.forEach((p, i) => {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.value = base * p * (1 + (Math.random() - 0.5) * 0.004);
      const pg = c.createGain();
      pg.gain.value = 1 / (i + 1.4);
      o.connect(pg).connect(g);
      o.start(t);
      o.stop(t + 1);
    });
  }

  /** call every frame with real dt and the sleigh's speed (km/h) */
  update(speedKmh) {
    if (!this.on || !this.ctx) return;
    const c = this.ctx;
    const moving = Math.min(1, speedKmh / 40000);
    this.windGain.gain.setTargetAtTime(0.05 + 0.25 * moving, c.currentTime, 0.5);
    this.windFilter.frequency.setTargetAtTime(350 + 900 * moving, c.currentTime, 0.5);
    if (moving < 0.05) return;
    const now = c.currentTime;
    if (now >= this.nextJingle) {
      // a gallop: two quick shakes, a short gap
      const start = now + 0.03;
      for (let k = 0; k < 7; k++) {
        const tt = start + k * 0.055 + (k > 3 ? 0.09 : 0) + Math.random() * 0.012;
        this.bell(tt, 2400 + Math.random() * 1100, 0.05 + Math.random() * 0.05);
      }
      this.nextJingle = start + 0.62 + Math.random() * 0.1;
    }
  }
}
