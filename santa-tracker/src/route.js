// Santa's route: parsing, flight calendar and position at any instant.
import { latLonToVec } from './astro.js';

const R_KM = 6371.0;
const HOUR = 3600e3;

export class Route {
  constructor(json) {
    const [head, ...rows] = json;
    this.head = head;
    this.n = rows.length;
    this.name = rows.map((r) => r[0]);
    this.region = rows.map((r) => r[1]);
    this.country = rows.map((r) => r[2]);
    this.iso2 = rows.map((r) => r[3]);
    this.lat = Float32Array.from(rows, (r) => r[4]);
    this.lon = Float32Array.from(rows, (r) => r[5]);
    this.t = Float64Array.from(rows, (r) => r[6]); // s after Dec 24 00:00 UTC
    this.gifts = Float64Array.from(rows, (r) => r[7]);
    this.pop = Float64Array.from(rows, (r) => r[8]);
    this.off = Int16Array.from(rows, (r) => r[9]);
    this.cap = Uint8Array.from(rows, (r) => r[10]);
    this.takeoff = head.takeoff;
    this.landing = head.landing;
    this.totalGifts = head.gifts;

    // unit vectors and cumulative great-circle distance (from the North Pole)
    this.vec = new Float32Array(this.n * 3);
    this.cumKm = new Float64Array(this.n);
    let prev = [0, 1, 0];
    let acc = 0;
    for (let i = 0; i < this.n; i++) {
      const v = latLonToVec(this.lat[i], this.lon[i]);
      this.vec.set(v, i * 3);
      acc += angle(prev, v) * R_KM;
      this.cumKm[i] = acc;
      prev = v;
    }
    this.totalKm = acc + angle(prev, [0, 1, 0]) * R_KM;

    // journey bookkeeping: distinct countries reached by each stop, and the
    // stop that most recently brought in a new one
    const seen = new Set();
    this.countriesCum = new Uint16Array(this.n);
    this.lastNewCountry = new Int32Array(this.n);
    let lastNew = -1;
    for (let i = 0; i < this.n; i++) {
      if (!seen.has(this.country[i])) { seen.add(this.country[i]); lastNew = i; }
      this.countriesCum[i] = seen.size;
      this.lastNewCountry[i] = lastNew;
    }
    this.nCountries = seen.size;

    // search index: folded names, ranked by population
    this.fold = this.name.map(foldText);
    this.rank = [...this.name.keys()].sort((a, b) => this.pop[b] - this.pop[a]);
  }

  /** Dec 24 00:00 UTC (ms) of the Christmas Eve that `now` belongs to */
  static flightDay0(now) {
    const y = new Date(now).getUTCFullYear();
    const thisYear = Date.UTC(y, 11, 24);
    // Keep showing this year's flight until Dec 27, then roll to next year
    return now < Date.UTC(y, 11, 27) ? thisYear : Date.UTC(y + 1, 11, 24);
  }

  stopTime(i, day0) {
    return day0 + this.t[i] * 1000;
  }

  /** index of the last stop with t <= s (or -1) */
  lastIndex(s) {
    let lo = 0;
    let hi = this.n - 1;
    if (s < this.t[0]) return -1;
    if (s >= this.t[hi]) return hi;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.t[mid] <= s) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  /**
   * Santa's state at seconds-after-day0 `s`.
   * Returns {phase, i, frac, pos[3], dir[3], speedKmh, km, gifts, from, to}
   */
  state(s, out = {}) {
    const NP = [0, 1, 0];
    const tk = this.takeoff;
    const ld = this.landing;
    const i = this.lastIndex(s);
    let a;
    let b;
    let t0;
    let t1;
    out.i = i;
    if (s < tk) {
      out.phase = 'prep';
      a = NP;
      b = this.v(0);
      t0 = tk - 1;
      t1 = tk;
      s = t0;
    } else if (i < 0) {
      out.phase = 'outbound';
      a = NP;
      b = this.v(0);
      t0 = tk;
      t1 = this.t[0];
    } else if (i >= this.n - 1) {
      if (s >= ld) {
        out.phase = 'home';
        a = this.v(this.n - 1);
        b = NP;
        t0 = ld - 1;
        t1 = ld;
        s = t1;
      } else {
        out.phase = 'return';
        a = this.v(this.n - 1);
        b = NP;
        t0 = this.t[this.n - 1];
        t1 = ld;
      }
    } else {
      out.phase = 'flying';
      a = this.v(i);
      b = this.v(i + 1);
      t0 = this.t[i];
      t1 = this.t[i + 1];
    }
    const f = Math.min(1, Math.max(0, (s - t0) / Math.max(1e-6, t1 - t0)));
    out.frac = f;
    const ang = angle(a, b);
    out.pos = slerp(a, b, f, ang, out.pos || [0, 0, 0]);
    // heading: derivative of the slerp, i.e. tangent toward b
    out.dir = tangent(out.pos, b, a, out.dir || [0, 0, 0]);
    const legKm = ang * R_KM;
    out.speedKmh = out.phase === 'prep' || out.phase === 'home' ? 0 : legKm / Math.max(1, t1 - t0) * 3600;
    if (out.phase === 'prep') {
      out.km = 0;
      out.gifts = 0;
    } else if (out.phase === 'outbound') {
      out.km = this.cumKm[0] * f;
      out.gifts = 0;
    } else if (out.phase === 'flying') {
      out.km = this.cumKm[i] + (this.cumKm[i + 1] - this.cumKm[i]) * f;
      out.gifts = this.gifts[i] + (this.gifts[i + 1] - this.gifts[i]) * f;
    } else {
      out.km = this.cumKm[this.n - 1] + (this.totalKm - this.cumKm[this.n - 1]) * f;
      out.gifts = this.totalGifts;
    }
    out.visited = Math.max(0, i + 1);
    return out;
  }

  v(i) {
    return [this.vec[i * 3], this.vec[i * 3 + 1], this.vec[i * 3 + 2]];
  }

  /** flag emoji for a stop's country, or '' when the code is not a plain ISO pair */
  flag(i) {
    const c = this.iso2[i];
    if (!/^[A-Z]{2}$/.test(c || '')) return '';
    return String.fromCodePoint(...[...c].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
  }

  label(i) {
    const r = this.region[i];
    const c = this.country[i];
    if (!r || r === this.name[i] || /aggregation|remainder/i.test(r)) return c;
    return `${r}, ${c}`;
  }

  search(q, limit = 7) {
    const f = foldText(q.trim());
    if (f.length < 2) return [];
    const starts = [];
    const words = [];
    for (const i of this.rank) {
      const name = this.fold[i];
      if (name.startsWith(f)) starts.push(i);
      else if (name.includes(' ' + f) || name.includes('-' + f)) words.push(i);
      if (starts.length >= limit) break;
    }
    return starts.concat(words).slice(0, limit);
  }

  /** Guess the viewer's stop from their IANA timezone city, e.g. America/New_York */
  guessFromTimezone(tz) {
    if (!tz || !tz.includes('/')) return -1;
    const city = foldText(tz.split('/').pop().replace(/_/g, ' '));
    let best = -1;
    for (const i of this.rank) {
      if (this.fold[i] === city || this.fold[i] === city + ' city') {
        best = i;
        break;
      }
    }
    return best;
  }
}

export function foldText(s) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’']/g, '');
}

export function angle(a, b) {
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return Math.acos(Math.min(1, Math.max(-1, d)));
}

function slerp(a, b, f, ang, out) {
  if (ang < 1e-7) {
    out[0] = a[0];
    out[1] = a[1];
    out[2] = a[2];
    return out;
  }
  const s = Math.sin(ang);
  const wa = Math.sin((1 - f) * ang) / s;
  const wb = Math.sin(f * ang) / s;
  out[0] = a[0] * wa + b[0] * wb;
  out[1] = a[1] * wa + b[1] * wb;
  out[2] = a[2] * wa + b[2] * wb;
  return out;
}

function tangent(p, b, a, out) {
  // component of (b - p) orthogonal to p; fall back to (p - a) if at b
  let x = b[0] - p[0];
  let y = b[1] - p[1];
  let z = b[2] - p[2];
  if (x * x + y * y + z * z < 1e-12) {
    x = p[0] - a[0];
    y = p[1] - a[1];
    z = p[2] - a[2];
  }
  const d = x * p[0] + y * p[1] + z * p[2];
  x -= d * p[0];
  y -= d * p[1];
  z -= d * p[2];
  const l = Math.hypot(x, y, z) || 1;
  out[0] = x / l;
  out[1] = y / l;
  out[2] = z / l;
  return out;
}

export { HOUR, R_KM };
