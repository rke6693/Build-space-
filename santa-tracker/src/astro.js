// Low-precision solar and lunar ephemeris (Astronomical Almanac / Meeus
// approximations): Sun to ~0.01 deg, Moon to ~0.3 deg. Plenty for lighting a
// globe. Everything is returned in the Earth-fixed frame used by the scene:
//   x = (lat 0, lon 0), y = north pole, -z = (lat 0, lon 90E)
const D2R = Math.PI / 180;

export function julianDay(ms) {
  return ms / 86400000 + 2440587.5;
}

/** Greenwich mean sidereal time, radians */
export function gmst(ms) {
  const d = julianDay(ms) - 2451545.0;
  const deg = 280.46061837 + 360.98564736629 * d;
  return (((deg % 360) + 360) % 360) * D2R;
}

function obliquity(d) {
  return (23.439 - 0.00000036 * d) * D2R;
}

/** Equatorial right ascension / declination of the Sun (radians) */
export function sunRaDec(ms) {
  const d = julianDay(ms) - 2451545.0;
  const g = (357.529 + 0.98560028 * d) * D2R;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D2R;
  const e = obliquity(d);
  return {
    ra: Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)),
    dec: Math.asin(Math.sin(e) * Math.sin(L)),
    lambda: L,
  };
}

/** Moon: RA/Dec (radians), distance (km), ecliptic longitude */
export function moonRaDec(ms) {
  const d = julianDay(ms) - 2451545.0;
  const L = 218.316 + 13.176396 * d;
  const M = (134.963 + 13.064993 * d) * D2R;
  const F = (93.272 + 13.22935 * d) * D2R;
  const D = (297.85 + 12.190749 * d) * D2R;
  const lam = (L + 6.289 * Math.sin(M) + 1.274 * Math.sin(2 * D - M) + 0.658 * Math.sin(2 * D)) * D2R;
  const bet = 5.128 * Math.sin(F) * D2R;
  const dist = 385001 - 20905 * Math.cos(M);
  const e = obliquity(d);
  const x = Math.cos(bet) * Math.cos(lam);
  const y = Math.cos(e) * Math.cos(bet) * Math.sin(lam) - Math.sin(e) * Math.sin(bet);
  const z = Math.sin(e) * Math.cos(bet) * Math.sin(lam) + Math.cos(e) * Math.sin(bet);
  return { ra: Math.atan2(y, x), dec: Math.asin(z), dist, lambda: lam };
}

/** Convert RA/Dec at a given instant to an Earth-fixed unit vector [x,y,z] */
export function raDecToEcef(ra, dec, ms) {
  const lon = ra - gmst(ms);
  return latLonRadToVec(dec, lon);
}

export function latLonRadToVec(lat, lon) {
  const c = Math.cos(lat);
  return [c * Math.cos(lon), Math.sin(lat), -c * Math.sin(lon)];
}

export function latLonToVec(latDeg, lonDeg) {
  return latLonRadToVec(latDeg * D2R, lonDeg * D2R);
}

/** Illuminated fraction of the Moon (0..1) and whether it is waxing */
export function moonPhase(ms) {
  const s = sunRaDec(ms);
  const m = moonRaDec(ms);
  let elong = m.lambda - s.lambda;
  elong = ((elong % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return { illum: (1 - Math.cos(elong)) / 2, waxing: elong < Math.PI, elong };
}

/** Sub-solar point (degrees), handy for tests */
export function subSolar(ms) {
  const s = sunRaDec(ms);
  let lon = (s.ra - gmst(ms)) / D2R;
  lon = ((lon + 540) % 360) - 180;
  return { lat: s.dec / D2R, lon };
}
