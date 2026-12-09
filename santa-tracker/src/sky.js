// Star field (NASA Deep Star Maps 2020, celestial coordinates), the Moon at
// its true position and the Sun's disc. The sky turns with sidereal time.
import * as THREE from 'three';
import { gmst, moonRaDec, raDecToEcef, sunRaDec } from './astro.js';

const MOON_R = 1737.4 / 6371;

function glowTexture(stops) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  for (const [o, col] of stops) grd.addColorStop(o, col);
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createSky({ tex }) {
  const group = new THREE.Group();

  // stars: inside of a big sphere, u mirrored so RA increases eastward on the sky
  const sg = new THREE.SphereGeometry(400, 96, 48);
  const uv = sg.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
  const starMat = new THREE.MeshBasicMaterial({
    map: tex.stars,
    side: THREE.BackSide,
    depthWrite: false,
    color: new THREE.Color(0.85, 0.85, 0.85),
  });
  const stars = new THREE.Mesh(sg, starMat);
  stars.renderOrder = -10;
  stars.frustumCulled = false;
  group.add(stars);

  // Moon (LRO colour + LOLA normal map), lit by the scene's sun light
  const moonMat = new THREE.MeshStandardMaterial({
    map: tex.moon,
    normalMap: tex.moonNormal,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughness: 1,
    metalness: 0,
  });
  const moon = new THREE.Mesh(new THREE.SphereGeometry(MOON_R, 96, 48), moonMat);
  group.add(moon);

  // Sun: a small hot core and a soft glow, depth tested against the Earth
  const sunCore = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture([[0, 'rgba(255,255,255,1)'], [0.18, 'rgba(255,250,235,1)'], [0.32, 'rgba(255,230,190,0.35)'], [1, 'rgba(255,200,150,0)']]),
    color: new THREE.Color(40, 38, 34),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
  }));
  sunCore.scale.setScalar(9);
  const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture([[0, 'rgba(255,240,220,0.55)'], [0.25, 'rgba(255,214,170,0.16)'], [1, 'rgba(255,190,140,0)']]),
    color: new THREE.Color(2.2, 2.0, 1.8),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
  }));
  sunGlow.scale.setScalar(70);
  const sun = new THREE.Group();
  sun.add(sunGlow, sunCore);
  group.add(sun);

  const sunDir = new THREE.Vector3();
  const moonDir = new THREE.Vector3();
  let moonDistKm = 384400;

  function update(ms) {
    const g = gmst(ms);
    stars.rotation.y = -g;
    const s = sunRaDec(ms);
    sunDir.fromArray(raDecToEcef(s.ra, s.dec, ms)).normalize();
    const m = moonRaDec(ms);
    moonDir.fromArray(raDecToEcef(m.ra, m.dec, ms)).normalize();
    moonDistKm = m.dist;
    moon.position.copy(moonDir).multiplyScalar(m.dist / 6371);
    // keep the Moon's near side facing Earth (tidal lock, libration ignored)
    moon.lookAt(0, 0, 0);
    moon.rotateY(-Math.PI / 2);
    sun.position.copy(sunDir).multiplyScalar(300);
  }

  return {
    group, stars, moon, sun, sunDir, moonDir, update,
    get moonDistKm() { return moonDistKm; },
    setStars(t) { starMat.map = t; starMat.needsUpdate = true; },
  };
}
