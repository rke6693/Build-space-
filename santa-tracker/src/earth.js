// Earth surface, cloud deck and atmosphere. Units: 1 = Earth radius (6371 km).
// Frame: Earth-fixed, y = north pole. All shaders output linear HDR radiance;
// tone mapping happens in the OutputPass.
import * as THREE from 'three';

export const CLOUD_R = 1 + 11 / 6371;
export const ATMO_R = 1 + 100 / 6371;
export const SUN_I = 2.7; // surface irradiance scale (pre tone map)

const common = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec2 vUv;
varying vec3 vPos;
uniform vec3 sunDir;
uniform vec3 moonDir;
uniform float moonLight;

// Colour of direct sunlight after crossing the atmosphere at cos(zenith) mu.
// Kasten-Young air mass with Rayleigh + aerosol optical depths per channel.
// Texture coordinates computed per pixel from the surface direction, so the
// polar triangle fans of the sphere mesh cannot pinch the maps. Derivatives use
// Tarini's trick so the wrap at the antimeridian keeps the right mip level.
vec2 sphereUv(vec3 n, out vec4 grad) {
  float u = atan(-n.z, n.x) / (2.0 * PI) + 0.5;
  float v = asin(clamp(n.y, -1.0, 1.0)) / PI + 0.5;
  float u2 = fract(u + 0.5) - 0.5;
  vec2 dx = vec2(dFdx(u), dFdx(v));
  vec2 dy = vec2(dFdy(u), dFdy(v));
  float dx2 = dFdx(u2);
  float dy2 = dFdy(u2);
  if (abs(dx2) < abs(dx.x)) dx.x = dx2;
  if (abs(dy2) < abs(dy.x)) dy.x = dy2;
  grad = vec4(dx, dy);
  return vec2(u, v);
}
// b widens the filter along longitude only: near the poles the maps carry
// per-column structure (polar-night fills) that would fan out into rays
#define TEX(m, p, b) textureGrad(m, p, vec2(gr.x * exp2(b), gr.y), vec2(gr.z * exp2(b), gr.w))
float poleBlur(vec3 n) { float k = smoothstep(0.93, 1.0, abs(n.y)); return 8.0 * k * k; }

vec3 sunTransmit(float mu) {
  float z = degrees(acos(clamp(mu, -1.0, 1.0)));
  float m = 1.0 / max(mu + 0.50572 * pow(max(96.07995 - z, 0.5), -1.6364), 0.03);
  return exp(-vec3(0.065, 0.135, 0.30) * min(m, 38.0));
}
`;

const vert = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec2 vUv;
varying vec3 vPos;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
  #include <logdepthbuf_vertex>
}
`;

const earthFrag = /* glsl */ `
${common}
uniform sampler2D dayMap;
uniform sampler2D nightMap;
uniform sampler2D normalMap;
uniform sampler2D maskMap;
uniform sampler2D cloudMap;
uniform float cloudShift;
uniform float cloudAmt;
uniform float relief;
uniform float lightsGain;
uniform float sunI;

float ggx(float NH, float a) {
  float a2 = a * a;
  float d = NH * NH * (a2 - 1.0) + 1.0;
  return a2 / (PI * d * d);
}

void main() {
  #include <logdepthbuf_fragment>
  vec3 N0 = normalize(vPos);
  vec4 gr;
  vec2 uv = sphereUv(N0, gr);
  vec3 V = normalize(cameraPosition - vPos);
  vec3 E = vec3(N0.z, 0.0, -N0.x);
  E = length(E) < 1e-4 ? vec3(1.0, 0.0, 0.0) : normalize(E);
  vec3 Nn = cross(N0, E);

  // the equirectangular maps pinch at the poles: blur toward the ring average
  // and flatten the relief there so no radial streaks show from close by
  float pole = smoothstep(0.94, 0.9995, abs(N0.y));
  float pb = poleBlur(N0);
  vec3 nt = TEX(normalMap, uv, pb).xyz * 2.0 - 1.0;
  float rel = relief * (1.0 - pole);
  vec3 N = normalize(E * nt.x * rel + Nn * nt.y * rel + N0 * max(nt.z, 0.2));
  vec3 mask = TEX(maskMap, uv, pb).rgb;
  float water = smoothstep(0.25, 0.75, mask.r);
  vec3 albedo = TEX(dayMap, uv, pb).rgb;

  float mu0 = dot(N0, sunDir);
  float NL = max(dot(N, sunDir), 0.0);
  float day = smoothstep(-0.10, 0.10, mu0);
  vec3 sunCol = sunTransmit(mu0) * sunI;

  // cloud shadows: look up the deck along the sun ray
  vec2 sh = vec2(dot(sunDir, E) / max(length(N0.xz), 0.08) / (2.0 * PI), dot(sunDir, Nn) / PI) * 0.0045;
  float cs = TEX(cloudMap, uv + vec2(cloudShift, 0.0) - sh, pb).r * cloudAmt;
  float shadow = 1.0 - 0.62 * smoothstep(0.1, 0.9, cs) * smoothstep(0.0, 0.15, mu0);

  vec3 col = albedo * sunCol * NL * shadow * (1.0 - 0.35 * water);

  // ocean: GGX sun glint + sky reflection
  float NV = max(dot(N0, V), 1e-3);
  vec3 H = normalize(sunDir + V);
  float F = 0.02 + 0.98 * pow(1.0 - max(dot(H, V), 0.0), 5.0);
  float spec = ggx(max(dot(N0, H), 0.0), 0.16) * F / (4.0 * NV) * max(mu0, 0.0);
  col += water * shadow * sunCol * spec * 0.9;
  float Fv = 0.02 + 0.98 * pow(1.0 - NV, 5.0);
  col += water * Fv * vec3(0.10, 0.22, 0.45) * sunI * 0.22 * day;

  // moonlight (Christmas Eve 2026 is a full moon)
  float cloudHere = TEX(cloudMap, uv + vec2(cloudShift, 0.0), pb).r * cloudAmt;
  float night = 1.0 - day;
  float ML = max(dot(N, moonDir), 0.0);
  vec3 moonCol = vec3(0.55, 0.66, 0.90) * moonLight;
  col += albedo * moonCol * ML * night * (1.0 - 0.55 * cloudHere);
  vec3 Hm = normalize(moonDir + V);
  float specM = ggx(max(dot(N0, Hm), 0.0), 0.12) * (0.02 + 0.98 * pow(1.0 - max(dot(Hm, V), 0.0), 5.0)) / (4.0 * NV);
  col += water * moonCol * specM * max(dot(N0, moonDir), 0.0) * night * 0.6 * (1.0 - cloudHere);

  // city lights, softened where cloud sits over them
  float L = TEX(nightMap, uv, pb).r;
  L *= L;
  float nightL = 1.0 - smoothstep(-0.20, 0.02, mu0);
  vec3 lightCol = mix(vec3(1.0, 0.62, 0.30), vec3(1.0, 0.86, 0.62), smoothstep(0.2, 0.9, L));
  col += lightCol * L * lightsGain * nightL * (1.0 - 0.72 * smoothstep(0.15, 0.9, cloudHere));

  // aerial perspective: blue haze toward the limb on the lit side
  float haze = pow(1.0 - NV, 3.0);
  vec3 hazeCol = vec3(0.26, 0.48, 1.0) * sunI * 0.11 * smoothstep(-0.15, 0.35, mu0) * sunTransmit(max(mu0, 0.05));
  col = mix(col, col * 0.55 + hazeCol, haze * 0.75);

  gl_FragColor = vec4(col, 1.0);
}
`;

const cloudFrag = /* glsl */ `
${common}
uniform sampler2D cloudMap;
uniform sampler2D nightMap;
uniform float cloudShift;
uniform float lightsGain;
uniform float sunI;
void main() {
  #include <logdepthbuf_fragment>
  vec3 N0 = normalize(vPos);
  vec4 gr;
  vec2 uv = sphereUv(N0, gr);
  vec3 V = normalize(cameraPosition - vPos);
  float pb = poleBlur(N0);
  float c = TEX(cloudMap, uv + vec2(cloudShift, 0.0), pb).r;
  float a = smoothstep(0.06, 0.9, c);
  float mu0 = dot(N0, sunDir);
  float day = smoothstep(-0.12, 0.12, mu0);
  // wrap lighting with a silver lining toward the terminator
  float wrap = clamp((mu0 + 0.25) / 1.25, 0.0, 1.0);
  vec3 col = vec3(0.92, 0.94, 0.97) * sunTransmit(mu0) * sunI * 0.8 * wrap * (0.6 + 0.4 * c);
  float night = 1.0 - day;
  col += vec3(0.62, 0.72, 0.95) * moonLight * max(dot(N0, moonDir), 0.0) * night * 0.95;
  float L = TEX(nightMap, uv, pb).r;
  col += vec3(1.0, 0.66, 0.36) * L * L * lightsGain * 0.30 * night;
  // thin clouds fade at grazing angles so the limb stays crisp
  a *= mix(0.55, 1.0, smoothstep(0.0, 0.35, dot(N0, V)));
  gl_FragColor = vec4(col * a, a);
}
`;

const atmoFrag = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vPos;
uniform vec3 sunDir;
uniform float atmoI;
uniform float airglowI;
const float RP = 1.0;
const float RA = ${ATMO_R.toFixed(7)};
const float HR = 8.0 / 6371.0;
const float HM = 1.2 / 6371.0;
const vec3 BR = vec3(5.802e-6, 13.558e-6, 33.1e-6) * 6371e3;
const float BM = 3.996e-6 * 6371e3;
const float BME = BM * 1.11;

vec2 hitSphere(vec3 ro, vec3 rd, float r) {
  float b = dot(ro, rd);
  float c = dot(ro, ro) - r * r;
  float d = b * b - c;
  if (d < 0.0) return vec2(1e9, -1e9);
  d = sqrt(d);
  return vec2(-b - d, -b + d);
}

void main() {
  #include <logdepthbuf_fragment>
  vec3 ro = cameraPosition;
  vec3 rd = normalize(vPos - cameraPosition);
  vec2 ta = hitSphere(ro, rd, RA);
  if (ta.x > ta.y || ta.y < 0.0) discard;
  float t0 = max(ta.x, 0.0);
  float t1 = ta.y;
  vec2 tp = hitSphere(ro, rd, RP);
  if (tp.x > 0.0) t1 = min(t1, tp.x);
  float ds = (t1 - t0) / float(STEPS);
  vec3 sumR = vec3(0.0);
  vec3 sumM = vec3(0.0);
  float odR = 0.0;
  float odM = 0.0;
  for (int i = 0; i < STEPS; i++) {
    vec3 p = ro + rd * (t0 + ds * (float(i) + 0.5));
    float h = max(length(p) - RP, 0.0);
    float hr = exp(-h / HR) * ds;
    float hm = exp(-h / HM) * ds;
    odR += hr;
    odM += hm;
    // soft planet shadow (twilight wedge)
    float b = dot(p, sunDir);
    float perp = sqrt(max(dot(p, p) - b * b, 0.0));
    float lit = b > 0.0 ? 1.0 : smoothstep(RP - 0.0015, RP + 0.004, perp);
    if (lit <= 0.0) continue;
    float tl = hitSphere(p, sunDir, RA).y;
    float dl = tl / float(LSTEPS);
    float odRl = 0.0;
    float odMl = 0.0;
    for (int j = 0; j < LSTEPS; j++) {
      vec3 q = p + sunDir * dl * (float(j) + 0.5);
      float hl = max(length(q) - RP, 0.0);
      odRl += exp(-hl / HR) * dl;
      odMl += exp(-hl / HM) * dl;
    }
    vec3 att = exp(-(BR * (odR + odRl) + BME * (odM + odMl))) * lit;
    sumR += att * hr;
    sumM += att * hm;
  }
  float mu = dot(rd, sunDir);
  float phR = 3.0 / (16.0 * PI) * (1.0 + mu * mu);
  const float g = 0.76;
  float phM = 3.0 / (8.0 * PI) * ((1.0 - g * g) * (1.0 + mu * mu)) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
  vec3 col = atmoI * (sumR * BR * phR + sumM * BM * phM);
  // airglow: the faint green oxygen layer near 95 km, seen edge-on as a thin
  // line along the night-side limb in photographs from orbit
  float tEnd = tp.x > 0.0 ? tp.x : 1e9;
  vec2 g2 = hitSphere(ro, rd, RP + 100.0 / 6371.0);
  vec2 g1 = hitSphere(ro, rd, RP + 91.0 / 6371.0);
  float L2 = max(min(g2.y, tEnd) - max(g2.x, 0.0), 0.0);
  float L1 = g1.x < g1.y ? max(min(g1.y, tEnd) - max(g1.x, 0.0), 0.0) : 0.0;
  vec3 pc = ro + rd * max(-dot(ro, rd), 0.0);
  float darkSide = smoothstep(0.05, -0.25, dot(normalize(pc), sunDir));
  col += vec3(0.32, 1.0, 0.45) * max(L2 - L1, 0.0) * 0.22 * darkSide * airglowI;
  gl_FragColor = vec4(col, 1.0);
}
`;

export function createEarth({ tex, quality }) {
  const shared = {
    sunDir: { value: new THREE.Vector3(1, 0, 0) },
    moonDir: { value: new THREE.Vector3(-1, 0, 0) },
    moonLight: { value: 0.18 },
    cloudShift: { value: 0 },
    cloudAmt: { value: 1 },
    lightsGain: { value: 1.9 },
    sunI: { value: SUN_I },
  };
  const seg = quality === 'high' ? 384 : 256;
  const geo = new THREE.SphereGeometry(1, seg, seg / 2);

  const earthMat = new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: earthFrag,
    uniforms: {
      ...shared,
      dayMap: { value: tex.day },
      nightMap: { value: tex.night },
      normalMap: { value: tex.normal },
      maskMap: { value: tex.mask },
      cloudMap: { value: tex.clouds },
      relief: { value: 1.6 },
    },
  });
  const earth = new THREE.Mesh(geo, earthMat);
  earth.name = 'earth';

  const cloudMat = new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: cloudFrag,
    uniforms: { ...shared, cloudMap: { value: tex.clouds }, nightMap: { value: tex.night } },
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const clouds = new THREE.Mesh(new THREE.SphereGeometry(CLOUD_R, seg, seg / 2), cloudMat);
  clouds.renderOrder = 1;

  const steps = quality === 'low' ? [10, 3] : [16, 4];
  const atmoMat = new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: atmoFrag,
    defines: { STEPS: steps[0], LSTEPS: steps[1] },
    uniforms: { sunDir: shared.sunDir, atmoI: { value: 9.0 }, airglowI: { value: 1 } },
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(ATMO_R, 128, 64), atmoMat);
  atmo.renderOrder = 2;

  const group = new THREE.Group();
  group.add(earth, clouds, atmo);

  function setTextures(t) {
    for (const [k, u] of [['day', 'dayMap'], ['night', 'nightMap'], ['normal', 'normalMap'], ['mask', 'maskMap'], ['clouds', 'cloudMap']]) {
      if (t[k]) earthMat.uniforms[u].value = t[k];
    }
    if (t.clouds) cloudMat.uniforms.cloudMap.value = t.clouds;
    if (t.night) cloudMat.uniforms.nightMap.value = t.night;
  }

  return { group, earth, clouds, atmo, uniforms: shared, atmoUniforms: atmoMat.uniforms, setTextures };
}
