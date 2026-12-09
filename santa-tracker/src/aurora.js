// Aurora borealis and australis: luminous curtains standing 100-320 km above
// the auroral ovals. The ovals are centred on the geomagnetic poles (IGRF-14,
// epoch 2025), sit nearer the pole on the day side and further out toward
// magnetic midnight, and only glow where the ground beneath is in darkness.
// Oxygen green at the base, a faint red-violet fringe at the top, fine vertical
// rays that drift, and slow folds along each arc.
import * as THREE from 'three';
import { latLonToVec } from './astro.js';

const SEG = 900;
const BANDS = 3;

const vert = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute float az;      // 0..1 around the oval
attribute float vz;      // 0 bottom, 1 top
attribute float band;
attribute float hemi;    // +1 north, -1 south
uniform vec3 poleN, n1, n2, poleS, s1, s2;
uniform vec3 sunDir;
uniform float time;
varying float vAz, vV, vNight, vMid, vBand, vHemi;
void main() {
  float a = az * 6.2831853;
  vec3 pole = hemi > 0.0 ? poleN : poleS;
  vec3 b1 = hemi > 0.0 ? n1 : s1;
  vec3 b2 = hemi > 0.0 ? n2 : s2;
  vec3 radial = cos(a) * b1 + sin(a) * b2;
  vec3 sunP = sunDir - pole * dot(sunDir, pole);
  sunP = length(sunP) > 1e-4 ? normalize(sunP) : b1;
  float mid = -dot(radial, sunP);            // 1 at magnetic midnight
  float seed = band * 17.13 + hemi * 3.7;
  float wob = sin(a * 3.0 + seed + time * 0.021) * 0.9
            + sin(a * 7.0 - seed * 1.7 - time * 0.037) * 0.45
            + sin(a * 19.0 + seed * 0.6 + time * 0.083) * 0.18;
  float theta = radians(19.2 + 3.6 * mid - band * 1.25 + wob);
#ifdef FLAT
  // the diffuse glow that fills the oval, seen best from orbit
  theta += radians((vz - 0.5) * (2.4 + 1.2 * max(mid, 0.0)));
  float h = 108.0 / 6371.0;
#else
  float topKm = 250.0 + 70.0 * sin(a * 5.0 + seed + time * 0.05);
  float h = mix(100.0, topKm, vz) / 6371.0;
#endif
  vec3 dir = cos(theta) * pole + sin(theta) * radial;
  vec3 p = dir * (1.0 + h);
  vAz = az; vV = vz; vMid = mid; vBand = band; vHemi = hemi;
  vNight = smoothstep(0.08, -0.16, dot(dir, sunDir));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  #include <logdepthbuf_vertex>
}
`;

const frag = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform float time;
uniform float gain;
varying float vAz, vV, vNight, vMid, vBand, vHemi;
float hash(float n) { return fract(sin(n) * 43758.5453); }
float vnoise(float x) {
  float i = floor(x);
  float f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(hash(i), hash(i + 1.0), f);
}
// noise along the arc, faded to its mean where it would alias (seen from afar)
float rayNoise(float freq, float drift, float seed) {
  float x = vAz * freq;
  float w = fwidth(x);
  return mix(vnoise(x + drift + seed), 0.5, smoothstep(0.35, 1.0, w));
}
void main() {
  #include <logdepthbuf_fragment>
  if (vNight <= 0.001) discard;
  float seed = vBand * 11.0 + vHemi * 5.0;
  // where along the oval it is active right now (slow surges)
  float act = vnoise(vAz * 14.0 + seed + time * 0.03) * 0.7 + vnoise(vAz * 46.0 - time * 0.06 + seed) * 0.3;
  act = smoothstep(0.22, 0.85, act) * (0.3 + 0.7 * smoothstep(-0.4, 0.9, vMid));
  float k = vBand < 0.5 ? 1.0 : vBand < 1.5 ? 0.55 : 0.35;
#ifdef FLAT
  float across = vV * 2.0 - 1.0;
  float prof = exp(-across * across * 4.0) * (1.0 - smoothstep(0.85, 1.0, abs(across)));
  float soft = 0.75 + 0.5 * rayNoise(120.0, time * 0.1, seed);
  vec3 col = vec3(0.14, 0.95, 0.42) * prof * soft * 0.32;
  gl_FragColor = vec4(col * act * vNight * gain * k, 1.0);
#else
  // rays: fine streaks grouped into bundles, softened so the curtain stays a veil
  float r1 = rayNoise(2400.0, time * 0.9, seed);
  float r2 = rayNoise(620.0, -time * 0.35, seed);
  float r3 = rayNoise(150.0, time * 0.12, seed);
  float rays = 0.3 * r1 + 0.35 * r2 + 0.35 * r3;
  rays = 0.25 + 1.25 * pow(rays, 1.8);
  // each ray reaches its own height
  float v = vV;
  float top = 0.38 + 0.5 * r3 + 0.12 * r2;
  float lower = smoothstep(0.0, 0.06, v);
  float green = lower * exp(-v * 3.2) * (1.0 - smoothstep(top - 0.25, top, v));
  float crown = smoothstep(0.35, 0.75, v) * (1.0 - smoothstep(0.82, 1.0, v)) * (0.4 + 0.6 * r3);
  vec3 col = vec3(0.16, 1.0, 0.46) * green + vec3(0.7, 0.18, 0.45) * crown * 0.1;
  col += vec3(0.85, 0.3, 0.55) * smoothstep(0.0, 0.025, v) * (1.0 - smoothstep(0.025, 0.07, v)) * 0.12; // faint pink lower fringe
  gl_FragColor = vec4(col * rays * act * vNight * gain * k, 1.0);
#endif
}
`;

function poleFrame(latDeg, lonDeg) {
  const p = new THREE.Vector3(...latLonToVec(latDeg, lonDeg));
  const helper = Math.abs(p.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const a = new THREE.Vector3().crossVectors(helper, p).normalize();
  const b = new THREE.Vector3().crossVectors(p, a).normalize();
  return [p, a, b];
}

export function createAurora() {
  const per = (SEG + 1) * 2;
  const count = per * BANDS * 2;
  const az = new Float32Array(count);
  const vz = new Float32Array(count);
  const band = new Float32Array(count);
  const hemi = new Float32Array(count);
  const idx = [];
  let o = 0;
  for (const h of [1, -1]) {
    for (let b = 0; b < BANDS; b++) {
      const base = o;
      for (let i = 0; i <= SEG; i++) {
        for (let r = 0; r < 2; r++) {
          az[o] = i / SEG;
          vz[o] = r;
          band[o] = b;
          hemi[o] = h;
          o++;
        }
      }
      for (let i = 0; i < SEG; i++) {
        const k = base + i * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('az', new THREE.BufferAttribute(az, 1));
  geo.setAttribute('vz', new THREE.BufferAttribute(vz, 1));
  geo.setAttribute('band', new THREE.BufferAttribute(band, 1));
  geo.setAttribute('hemi', new THREE.BufferAttribute(hemi, 1));
  geo.setIndex(idx);
  const [pn, n1, n2] = poleFrame(80.8, -72.6);
  const [ps, s1, s2] = poleFrame(-80.8, 107.4);
  const uniforms = {
    poleN: { value: pn }, n1: { value: n1 }, n2: { value: n2 },
    poleS: { value: ps }, s1: { value: s1 }, s2: { value: s2 },
    sunDir: { value: new THREE.Vector3(1, 0, 0) },
    time: { value: 0 },
    gain: { value: 0.6 },
  };
  const make = (defines) => new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms, // shared by both layers
    defines,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const group = new THREE.Group();
  const glow = new THREE.Mesh(geo, make({ FLAT: 1 }));
  const curtains = new THREE.Mesh(geo, make({}));
  for (const m of [glow, curtains]) {
    m.frustumCulled = false;
    m.renderOrder = 1;
    group.add(m);
  }
  return { object: group, uniforms };
}
