// Synthesised sound (Web Audio, no samples): sleigh bells and wind that follow
// the sleigh's speed, a music box playing public-domain carols, and a chime for
// alerts. Nothing starts until a user gesture calls ensure().

// Melodies as [note, beats]. All three carols are long in the public domain:
// Jingle Bells (J. L. Pierpont, 1857), Deck the Halls (Welsh, 18th c.),
// We Wish You a Merry Christmas (English West Country, traditional).
const SONGS = [
  {
    title: 'Jingle Bells', bpm: 132,
    melody: `E5 1 E5 1 E5 2 | E5 1 E5 1 E5 2 | E5 1 G5 1 C5 1.5 D5 .5 | E5 4 |
      F5 1 F5 1 F5 1.5 F5 .5 | F5 1 E5 1 E5 1 E5 .5 E5 .5 | E5 1 D5 1 D5 1 E5 1 | D5 2 G5 2 |
      E5 1 E5 1 E5 2 | E5 1 E5 1 E5 2 | E5 1 G5 1 C5 1.5 D5 .5 | E5 4 |
      F5 1 F5 1 F5 1 F5 1 | F5 1 E5 1 E5 1 E5 .5 E5 .5 | G5 1 G5 1 F5 1 D5 1 | C5 4`,
    bass: 'C4 C4 C4 C4 F3 C4 D4 G3 C4 C4 C4 C4 F3 C4 G3 C4', beatsPerBar: 4,
  },
  {
    title: 'Deck the Halls', bpm: 116,
    melody: `G5 1.5 F5 .5 E5 1 D5 1 | C5 1 D5 1 E5 1 C5 1 | D5 .5 E5 .5 F5 .5 D5 .5 E5 1.5 D5 .5 | C5 1 B4 1 C5 2 |
      G5 1.5 F5 .5 E5 1 D5 1 | C5 1 D5 1 E5 1 C5 1 | D5 .5 E5 .5 F5 .5 D5 .5 E5 1.5 D5 .5 | C5 1 B4 1 C5 2 |
      D5 1.5 E5 .5 F5 1 D5 1 | E5 1.5 F5 .5 G5 1 D5 1 | E5 .5 F#5 .5 G5 1 A5 .5 B5 .5 C6 1 | B5 1 A5 1 G5 2 |
      G5 1.5 F5 .5 E5 1 D5 1 | C5 1 D5 1 E5 1 C5 1 | A5 .5 A5 .5 A5 .5 A5 .5 G5 1.5 F5 .5 | E5 1 D5 1 C5 2`,
    bass: 'C4 C4 G3 C4 C4 C4 G3 C4 G3 C4 D4 G3 C4 C4 F3 C4', beatsPerBar: 4,
  },
  {
    title: 'We Wish You a Merry Christmas', bpm: 150,
    melody: `R 2 D5 1 | G5 1 G5 .5 A5 .5 G5 .5 F#5 .5 | E5 1 E5 1 E5 1 | A5 1 A5 .5 B5 .5 A5 .5 G5 .5 | F#5 1 D5 1 D5 1 |
      B5 1 B5 .5 C6 .5 B5 .5 A5 .5 | G5 1 E5 1 D5 .5 D5 .5 | E5 1 A5 1 F#5 1 | G5 3`,
    bass: '- G3 C4 D4 G3 C4 G3 D4 G3', beatsPerBar: 3,
  },
];

const NOTE = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };
function freq(n) {
  const m = /^([A-G])(#|b)?(\d)$/.exec(n);
  if (!m) return 0;
  const semi = NOTE[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (+m[3] - 4) * 12;
  return 440 * 2 ** (semi / 12);
}
function parseSong(song) {
  const notes = [];
  const tok = song.melody.replace(/\|/g, ' ').trim().split(/\s+/);
  let beat = 0;
  for (let k = 0; k < tok.length; k += 2) {
    const n = tok[k];
    const d = +tok[k + 1];
    if (n !== 'R') notes.push({ beat, f: freq(n), d, amp: 0.16 });
    beat += d;
  }
  song.bass.split(/\s+/).forEach((n, bar) => {
    if (n === '-') return;
    notes.push({ beat: bar * song.beatsPerBar, f: freq(n), d: 2, amp: 0.07 });
  });
  notes.sort((a, b) => a.beat - b.beat);
  return { title: song.title, spb: 60 / song.bpm, notes, beats: beat };
}
const PLAYLIST = SONGS.map(parseSong);

export class SleighAudio {
  constructor() {
    this.ctx = null;
    this.on = false; // bells + wind
    this.musicOn = false;
    this.volume = 0.8;
    this.nextJingle = 0;
    this.song = -1;
    this.songStart = 0;
    this.noteIdx = 0;
    this.onSong = null;
  }

  /** create / resume the audio graph; call from a click or key handler */
  async ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error('Web Audio unavailable');
      this.ctx = new AC();
      const c = this.ctx;
      this.master = c.createGain();
      this.master.gain.value = 0;
      this.master.connect(c.destination);
      const verb = c.createConvolver();
      verb.buffer = this.impulse(1.8);
      this.wet = c.createGain();
      this.wet.gain.value = 0.32;
      verb.connect(this.wet).connect(this.master);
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
      this.windGain.gain.value = 0;
      this.wind.connect(this.windFilter).connect(this.windGain).connect(this.master);
      this.wind.start();
      this.bellBus = c.createGain();
      this.bellBus.gain.value = 0;
      this.bellBus.connect(this.master);
      this.bellBus.connect(verb);
      this.musicBus = c.createGain();
      this.musicBus.gain.value = 0;
      this.musicBus.connect(this.master);
      this.musicBus.connect(verb);
      this.fxBus = c.createGain();
      this.fxBus.gain.value = 0.9;
      this.fxBus.connect(this.master);
      this.fxBus.connect(verb);
      this.master.gain.value = this.volume;
    }
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  async start() {
    await this.ensure();
    this.on = true;
    this.bellBus.gain.setTargetAtTime(0.5, this.ctx.currentTime, 0.2);
  }

  stop() {
    if (!this.ctx) return;
    this.on = false;
    this.bellBus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15);
    this.windGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3);
  }

  async setMusic(on) {
    if (on) await this.ensure();
    this.musicOn = on;
    if (!this.ctx) return;
    this.musicBus.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, on ? 0.05 : 0.25);
    if (on) this.startSong((this.song + 1) % PLAYLIST.length, this.ctx.currentTime + 0.2);
  }

  setVolume(v) {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  /** a soft two-note chime for alerts; silent until audio has been unlocked */
  chime(kind = 'soft') {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime + 0.02;
    const seq = kind === 'arrive' ? [[1568, 0], [2093, 0.16], [2637, 0.32]] : [[1319, 0], [1760, 0.18]];
    for (const [f, dt] of seq) this.pluck(t + dt, f, 0.22, this.fxBus, 1.6);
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

  /** music-box tine: bright attack, a slightly sharp upper partial, long decay */
  pluck(t, f, amp, bus, len = 1.4) {
    const c = this.ctx;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0006, t + len);
    g.connect(bus);
    for (const [mul, a, decay] of [[1, 1, len], [2.0, 0.28, len * 0.6], [5.43, 0.12, 0.18], [8.9, 0.05, 0.08]]) {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.value = f * mul;
      const pg = c.createGain();
      pg.gain.setValueAtTime(a, t);
      pg.gain.exponentialRampToValueAtTime(0.001, t + decay);
      o.connect(pg).connect(g);
      o.start(t);
      o.stop(t + len + 0.05);
    }
  }

  startSong(k, at) {
    this.song = k;
    this.songStart = at;
    this.noteIdx = 0;
    this.onSong?.(PLAYLIST[k].title);
  }

  get songTitle() {
    return this.song >= 0 ? PLAYLIST[this.song].title : '';
  }

  scheduleMusic() {
    const c = this.ctx;
    const song = PLAYLIST[this.song];
    const horizon = c.currentTime + 0.35;
    while (this.noteIdx < song.notes.length) {
      const n = song.notes[this.noteIdx];
      const t = this.songStart + n.beat * song.spb;
      if (t > horizon) return;
      if (t >= c.currentTime - 0.02) this.pluck(Math.max(t, c.currentTime), n.f, n.amp * (0.9 + Math.random() * 0.15), this.musicBus, n.amp > 0.1 ? 1.5 : 2.2);
      this.noteIdx++;
    }
    // song finished: a breath, then the next carol
    const end = this.songStart + song.beats * song.spb;
    if (c.currentTime > end + 2.2) this.startSong((this.song + 1) % PLAYLIST.length, c.currentTime + 0.1);
  }

  /** call every frame with the sleigh's speed (km/h) */
  update(speedKmh) {
    if (!this.ctx) return;
    if (this.musicOn && this.song >= 0) this.scheduleMusic();
    if (!this.on) return;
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
