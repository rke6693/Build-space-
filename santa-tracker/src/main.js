// Sleighline: photorealistic Santa tracker. Entry point.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Route } from './route.js';
import { moonPhase, latLonToVec } from './astro.js';
import { createEarth, SUN_I } from './earth.js';
import { createSky } from './sky.js';
import { createTeam } from './sleigh.js';
import { createRouteLine, createStops, createRibbon, createSparkles, createBeacon } from './trail.js';
import { createUI, store } from './ui.js';
import { SleighAudio } from './audio.js';
import { createAurora } from './aurora.js';
import { createMiniMap } from './minimap.js';
import { createWindows } from './windows.js';
import { loadPrefs, savePrefs, createSettings } from './settings.js';

const $ = (id) => document.getElementById(id);
const bootBar = $('boot-bar');
const bootText = $('boot-text');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;
const smallScreen = Math.min(screen.width, screen.height) < 820;
const tier = coarse && smallScreen ? 'low' : 'high';

const ALT = 0.016; // the team rides high so the view down reads like orbit (visual scale)
const TEAM_SCALE = 0.0026; // world units per metre for the team model (exaggerated to be seen)
const CHASE_D = 0.10; // follow-camera distance
const CINE_D = 0.065;

function fail(msg) {
  bootText.textContent = msg;
  bootBar.style.background = '#ff4d4f';
}

// ---------------------------------------------------------------- loading
const ASSETS = {
  route: ['data/route.json', 646e3],
  day: ['tex/earth_day_4k.jpg', 1.11e6],
  night: ['tex/earth_night_4k.jpg', 0.65e6],
  normal: ['tex/earth_normal_4k.jpg', 0.97e6],
  mask: ['tex/earth_mask_4k.jpg', 1.6e6],
  clouds: ['tex/clouds_4k.jpg', 2.45e6],
  stars: ['tex/stars_4k.jpg', 2.49e6],
  moon: ['tex/moon_2k.jpg', 0.46e6],
  moonNormal: ['tex/moon_normal_1k.jpg', 0.34e6],
};
const HD = { day: ['tex/earth_day_8k.jpg', 3.39e6], night: ['tex/earth_night_8k.jpg', 1.9e6], clouds: ['tex/clouds_8k.jpg', 6.5e6] };

async function fetchWithProgress(url, est, onBytes) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const total = +res.headers.get('content-length') || est;
  if (!res.body || !res.body.getReader) {
    const b = await res.blob();
    onBytes(b.size, total);
    return b;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onBytes(got, total);
  }
  return new Blob(chunks, { type: res.headers.get('content-type') || '' });
}

async function blobToTexture(blob, { srgb = false, red = false, maxAniso = 1 } = {}) {
  let tex;
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob, { imageOrientation: 'flipY' });
      tex = new THREE.Texture(bmp);
      tex.flipY = false;
    } catch { tex = null; }
  }
  if (!tex) {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.src = url;
    await img.decode();
    tex = new THREE.Texture(img);
    tex.flipY = true;
  }
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (red) tex.format = THREE.RedFormat;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

async function loadAll(list, onProgress) {
  const keys = Object.keys(list);
  const got = Object.fromEntries(keys.map((k) => [k, 0]));
  const tot = Object.fromEntries(keys.map((k) => [k, list[k][1]]));
  const report = () => {
    const a = keys.reduce((s, k) => s + got[k], 0);
    const b = keys.reduce((s, k) => s + Math.max(tot[k], got[k]), 0);
    onProgress(a, b);
  };
  const out = {};
  await Promise.all(keys.map(async (k) => {
    out[k] = await fetchWithProgress(list[k][0], list[k][1], (g, t) => { got[k] = g; tot[k] = t; report(); });
  }));
  return out;
}

const mb = (b) => (b / 1e6).toFixed(1);

// ---------------------------------------------------------------- boot
async function boot() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { antialias: false, powerPreference: 'high-performance' });
  if (!gl) {
    fail('This tracker needs WebGL 2, which this browser or device does not offer.');
    return;
  }
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, logarithmicDepthBuffer: true });
  const maxPR = tier === 'low' ? 1.5 : 2;
  let pixelRatio = Math.min(devicePixelRatio || 1, maxPR);
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  $('stage').append(renderer.domElement);
  const aniso = renderer.capabilities.getMaxAnisotropy();

  let blobs;
  try {
    blobs = await loadAll(ASSETS, (a, b) => {
      bootBar.style.width = `${Math.max(2, (a / b) * 100).toFixed(1)}%`;
      bootText.textContent = `Loading NASA imagery · ${mb(a)} of ${mb(b)} MB`;
    });
  } catch (e) {
    fail(`Could not load the imagery (${e.message}). Check your connection and reload.`);
    return;
  }
  bootText.textContent = 'Building the globe…';
  const route = new Route(JSON.parse(await blobs.route.text()));
  const [day, night, normal, mask, clouds, stars, moon, moonNormal] = await Promise.all([
    blobToTexture(blobs.day, { srgb: true, maxAniso: aniso }),
    blobToTexture(blobs.night, { red: true, maxAniso: aniso }),
    blobToTexture(blobs.normal, { maxAniso: aniso }),
    blobToTexture(blobs.mask, { maxAniso: aniso }),
    blobToTexture(blobs.clouds, { red: true, maxAniso: aniso }),
    blobToTexture(blobs.stars, { srgb: true }),
    blobToTexture(blobs.moon, { srgb: true }),
    blobToTexture(blobs.moonNormal),
  ]);
  const tex = { day, night, normal, mask, clouds, stars, moon, moonNormal };
  start({ renderer, route, tex, aniso, pixelRatio });
}

// ---------------------------------------------------------------- app
function start({ renderer, route, tex, aniso, pixelRatio: pr0 }) {
  let pixelRatio = pr0;
  const maxPR = tier === 'low' ? 1.5 : 2;
  const prefs = loadPrefs();
  const save = () => savePrefs(prefs);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 1e-5, 3000);
  camera.position.set(0, 1.5, 3.2);

  // ---- state
  const now0 = Date.now();
  const S = {
    day0: Route.flightDay0(now0),
    mode: 'preview',
    simMs: 0,
    speed: 10,
    playing: true,
    cam: 'follow',
    units: 'metric',
    mine: -1,
  };
  const inLiveWindow = (ms) => ms >= S.day0 + (route.takeoff - 3600) * 1000 && ms <= S.day0 + (route.landing + 6 * 3600) * 1000;
  const tokyo = route.name.findIndex((n) => n === 'Tokyo');
  const previewStart = () => S.day0 + (route.t[tokyo >= 0 ? tokyo : 400] - 150) * 1000;
  if (inLiveWindow(now0)) { S.mode = 'live'; S.simMs = now0; S.speed = 1; }
  else S.simMs = previewStart();

  // ---- world
  const sky = createSky({ tex });
  scene.add(sky.group);
  sky.moon.material.envMapIntensity = 0;
  const earth = createEarth({ tex, quality: tier });
  scene.add(earth.group);
  const routeLine = createRouteLine(route);
  scene.add(routeLine.object);
  const stops = createStops(route);
  scene.add(stops.object);
  const ribbon = createRibbon();
  scene.add(ribbon.object);
  const sparkles = createSparkles(tier === 'low' ? 300 : 700);
  scene.add(sparkles.object);
  const beacon = createBeacon();
  scene.add(beacon);
  const aurora = createAurora();
  scene.add(aurora.object);

  const team = createTeam();
  const santa = new THREE.Group();
  team.group.scale.setScalar(TEAM_SCALE);
  team.group.position.x = -5 * TEAM_SCALE; // centre the team on Santa's position
  santa.add(team.group);
  scene.add(santa);
  // the team is modelled in metres; light falloff is in world units, so rescale its lamps
  team.group.traverse((o) => {
    if (o.isPointLight) {
      o.distance *= TEAM_SCALE;
      o.intensity *= TEAM_SCALE ** o.decay;
    }
  });

  // lights for the PBR team and the Moon
  const sunLight = new THREE.DirectionalLight(0xffffff, SUN_I);
  const moonLight = new THREE.DirectionalLight(0x9fb4e6, 0.5);
  const hemi = new THREE.HemisphereLight(0x223355, 0x4a3018, 0.35);
  scene.add(sunLight, sunLight.target, moonLight, moonLight.target, hemi);
  // soft environment for gold and lacquer reflections: night sky above, warm town glow below
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(5, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vD; void main(){ float y = normalize(vD).y;
      vec3 top = vec3(0.05,0.08,0.18), hor = vec3(0.16,0.17,0.22), bot = vec3(0.42,0.27,0.13);
      vec3 c = y > 0.0 ? mix(hor, top, pow(y, 0.5)) : mix(hor, bot, pow(-y, 0.6));
      c += vec3(1.6,1.7,2.0) * pow(max(dot(normalize(vD), normalize(vec3(0.4,0.8,0.3))),0.0), 90.0);
      gl_FragColor = vec4(c, 1.0); }`,
  })));
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.9;

  // ---- post
  const size = new THREE.Vector2();
  renderer.getDrawingBufferSize(size);
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: tier === 'low' ? 0 : 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.6, 0.4, 2.0);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // ---- controls
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.rotateSpeed = 0.6;
  controls.zoomSpeed = 0.9;

  // ---- audio
  const audio = new SleighAudio();
  audio.setVolume(prefs.volume / 100);

  // ---- windows: minimise, dock, consolidated layout, immersive view
  const windows = createWindows({ prefs, save, onLayout: () => applyViewOffset() });

  // In the single-column layout the open window sits over the middle of the
  // screen: slide the view down so Santa lands in the clear space beneath it.
  const deckEl = $('deck');
  const footEl = $('foot');
  const topEl = document.querySelector('#hud .top');
  const cdEl = $('countdown');
  let viewShift = 0;
  function applyViewOffset(snap = false) {
    let want = 0;
    if (!windows.immersive && innerWidth <= 860) {
      let top = topEl.getBoundingClientRect().bottom;
      const card = deckEl.classList.contains('min') ? null : deckEl.querySelector('.card.show');
      if (card) top = Math.max(top, card.getBoundingClientRect().bottom);
      if (cdEl.classList.contains('on')) top = Math.max(top, cdEl.getBoundingClientRect().bottom);
      const bottom = footEl.getBoundingClientRect().top;
      if (bottom - top > 80) want = Math.max(0, Math.min(innerHeight * 0.3, (top + bottom) / 2 - innerHeight / 2));
    }
    viewShift = snap ? want : viewShift + (want - viewShift) * 0.25;
    if (Math.abs(viewShift) < 0.5) camera.clearViewOffset();
    else camera.setViewOffset(innerWidth, innerHeight, 0, -viewShift, innerWidth, innerHeight);
    camera.updateProjectionMatrix();
  }

  // ---- layers, picture quality
  const L = prefs.layers;
  function applyLayers() {
    earth.clouds.visible = L.clouds;
    earth.uniforms.cloudAmt.value = L.clouds ? 1 : 0;
    earth.atmoUniforms.airglowI.value = L.airglow ? 1 : 0;
    routeLine.object.visible = L.route;
    stops.object.visible = L.stops;
    sparkles.object.visible = L.trail;
    aurora.object.visible = L.aurora;
  }
  function applyQuality() {
    bloom.enabled = prefs.quality !== 'saver';
    if (prefs.quality === 'saver') setPR(Math.min(devicePixelRatio || 1, 1));
    else if (prefs.quality === 'high') setPR(Math.min(devicePixelRatio || 1, maxPR));
  }

  // ---- UI
  let idleT = 0; // director mode: seconds since the viewer last steered
  const actions = {
    setMode(m) {
      if (m === 'live') {
        S.mode = 'live';
        S.speed = 1;
        S.playing = true;
        ribbon.reset();
      }
      ui.paintTransport();
    },
    setSpeed(x) {
      if (S.mode === 'live') S.mode = 'preview';
      S.speed = x;
      S.playing = true;
      ui.paintTransport();
    },
    togglePlay() {
      if (S.mode === 'live') { S.mode = 'preview'; S.playing = false; }
      else S.playing = !S.playing;
      ui.paintTransport();
    },
    scrubTo(sec) {
      S.mode = 'preview';
      S.simMs = S.day0 + sec * 1000;
      ribbon.reset();
    },
    setCam(c) { idleT = 0; setCam(c); ui.paintTransport(); },
    flyToStop(i) {
      S.mode = 'preview';
      S.simMs = route.stopTime(i, S.day0) - 45e3;
      S.speed = 1;
      S.playing = true;
      ribbon.reset();
      if (S.cam === 'globe') setCam('follow');
      ui.paintTransport();
    },
    toggleSound() { return actions.setBells(!audio.on); },
    async setBells(on) {
      try {
        if (on) await audio.start();
        else audio.stop();
      } catch { /* audio unavailable */ }
      ui.el.snd.setAttribute('aria-pressed', String(audio.on));
      if (settings.open) settings.sync();
      return audio.on;
    },
    async setMusic(on) {
      try { await audio.setMusic(on); } catch { /* audio unavailable */ }
      if (settings.open) settings.sync();
      if (!audio.musicOn) settings.setSong('');
      return audio.musicOn;
    },
    audioState: () => ({ bells: audio.on, music: audio.musicOn }),
    chime: (k) => audio.chime(k),
    applyPrefs(path) {
      if (path.startsWith('layers.')) applyLayers();
      else if (path === 'quality') applyQuality();
      else if (path === 'volume') audio.setVolume(prefs.volume / 100);
      else if (path === 'caption') document.body.classList.toggle('cap', prefs.caption);
      else if (path === 'director') idleT = 0;
    },
    setLayout: (l) => windows.setLayout(l),
    minimizeAll: () => windows.minimizeAll(),
    restoreAll: () => windows.restoreAll(),
    toggleImmersive: () => windows.toggleImmersive(),
    setUnits: (u) => ui.setUnits(u),
    showAbout: (on) => ui.about(on),
    tabChanged: () => applyViewOffset(),
  };
  const ui = createUI({ route, S, prefs, actions, setChip: (id, t) => windows.setChip(id, t) });
  const settings = createSettings({ prefs, save, S, actions });
  audio.onSong = (title) => settings.setSong(title);
  const minimap = createMiniMap({
    canvas: $('map'),
    route,
    tex,
    onPick(lat, lon) {
      idleT = 0;
      setCam('globe', new THREE.Vector3(...latLonToVec(lat, lon)));
      ui.paintTransport();
    },
  });
  $('map').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { idleT = 0; setCam('globe', santaPos.clone()); ui.paintTransport(); }
  });
  controls.addEventListener('start', () => { idleT = 0; });

  // ---- keyboard
  const typing = (t) => t && ((t.tagName === 'INPUT' && !['range', 'checkbox', 'button'].includes(t.type)) || t.tagName === 'TEXTAREA' || t.isContentEditable);
  addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (typing(t)) return;
    const k = e.key;
    if (k === 'Escape') {
      if (settings.keysOpen) settings.showKeys(false);
      else if (ui.aboutOpen) ui.about(false);
      else if (settings.open) settings.setOpen(false);
      else if (windows.immersive) windows.setImmersive(false);
      return;
    }
    if (settings.keysOpen || ui.aboutOpen) return;
    if (t?.tagName === 'INPUT' && t.type === 'range' && k.startsWith('Arrow')) return;
    const onButton = t?.tagName === 'BUTTON';
    switch (k) {
      case ' ':
        if (onButton) return;
        actions.togglePlay();
        break;
      case 'ArrowLeft':
      case 'ArrowRight':
        actions.scrubTo((S.simMs - S.day0) / 1000 + (e.shiftKey ? 3600 : 300) * (k === 'ArrowLeft' ? -1 : 1));
        ui.paintTransport();
        break;
      case '1': actions.setCam('follow'); break;
      case '2': actions.setCam('cinematic'); break;
      case '3': actions.setCam('globe'); break;
      case 'l': case 'L': actions.setMode('live'); break;
      case 'i': case 'I': windows.toggleImmersive(); break;
      case 'm': case 'M': windows.toggleAll(); break;
      case 'c': case 'C':
        if (innerWidth > 860) windows.setLayout(prefs.layout === 'stack' ? 'spread' : 'stack');
        break;
      case 'b': case 'B': actions.toggleSound(); break;
      case 'j': case 'J': actions.setMusic(!audio.musicOn); break;
      case 'f': case 'F': ui.toggleFullscreen(); break;
      case 's': case 'S': settings.toggle(); break;
      case '?': settings.showKeys(true); break;
      default: return;
    }
    e.preventDefault();
  });

  // ---- camera modes
  const tmpM = new THREE.Matrix4();
  const qPrev = new THREE.Quaternion();
  const qNow = new THREE.Quaternion();
  const prevTarget = new THREE.Vector3();
  let tween = null;
  let haveFrame = false;

  function frameQuat(pos, fwd, out) {
    const up = pos.clone().normalize();
    const f = fwd.clone().addScaledVector(up, -fwd.dot(up)).normalize();
    const r = new THREE.Vector3().crossVectors(f, up);
    tmpM.makeBasis(f, up, r);
    return out.setFromRotationMatrix(tmpM);
  }

  function chaseOffset(dist, fwd, up, right, k = 1) {
    return new THREE.Vector3()
      .addScaledVector(fwd, -0.78 * dist)
      .addScaledVector(up, 0.36 * dist)
      .addScaledVector(right, 0.5 * dist * k);
  }

  // pull back on tall screens so the whole team fits the narrower field of view
  const portraitK = () => Math.min(1.7, Math.max(1, (innerHeight / innerWidth) ** 0.6));

  function setCam(c, lookAt = null) {
    const was = S.cam;
    S.cam = c;
    store.set('cam', c);
    controls.autoRotate = c === 'cinematic' && !reduceMotion;
    controls.autoRotateSpeed = 0.35;
    const p = santaPos.clone();
    const up = p.clone().normalize();
    const right = new THREE.Vector3().crossVectors(santaFwd, up);
    let toPos;
    let toTarget;
    if (c === 'globe') {
      controls.minDistance = 1.08;
      controls.maxDistance = 14;
      toTarget = new THREE.Vector3();
      if (lookAt) {
        const r = was === 'globe' && !tween ? Math.min(6, Math.max(1.8, camera.position.length())) : 2.6;
        toPos = lookAt.clone().normalize().multiplyScalar(r);
      } else toPos = p.clone().normalize().multiplyScalar(3.1).addScaledVector(right, 0.6);
    } else {
      controls.minDistance = 0.016;
      controls.maxDistance = 1.5;
      toTarget = p;
      const d = (c === 'cinematic' ? CINE_D : CHASE_D) * portraitK();
      toPos = p.clone().add(chaseOffset(d, santaFwd, up, right, c === 'cinematic' ? -0.6 : 1));
    }
    if (reduceMotion || (was === c && !lookAt)) {
      camera.position.copy(toPos);
      controls.target.copy(toTarget);
      tween = null;
    } else {
      tween = { t: 0, fromPos: camera.position.clone(), fromTarget: controls.target.clone(), toPos, toTarget, mode: c };
    }
    camera.up.copy(c === 'globe' ? new THREE.Vector3(0, 1, 0) : up);
  }

  // ---- per-frame helpers
  const santaPos = new THREE.Vector3(0, 1 + ALT, 0);
  const santaFwd = new THREE.Vector3(1, 0, 0);
  const st = {};
  const stA = {};
  const stB = {};
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const proj = new THREE.Vector3();

  function headingAt(s, out) {
    // direction from a little behind to a little ahead: smooth through stops
    const d = Math.max(20, Math.min(1800, S.speed * 2.5));
    route.state(s - d, stA);
    route.state(s + d, stB);
    v1.fromArray(stA.pos);
    v2.fromArray(stB.pos);
    out.subVectors(v2, v1);
    if (out.lengthSq() < 1e-14) out.fromArray(route.state(s, stA).dir);
    return out.normalize();
  }

  function screenOf(p) {
    const n = p.clone().normalize();
    const toCam = camera.position.clone().sub(p);
    if (n.dot(toCam.normalize()) < 0.02) return null;
    proj.copy(p).project(camera);
    if (proj.z > 1 || Math.abs(proj.x) > 1.05 || Math.abs(proj.y) > 1.05) return null;
    return [(proj.x * 0.5 + 0.5) * innerWidth, (-proj.y * 0.5 + 0.5) * innerHeight];
  }

  // ---- loop
  const timer = new THREE.Timer();
  let tUI = 0;
  let realT = 0;
  let frames = 0;
  let frameAcc = 0;
  let firstFrame = true;
  let hdRequested = false;
  const fwdTarget = new THREE.Vector3();
  const prevSanta = new THREE.Vector3();

  setCam(store.get('cam', 'follow') === 'globe' ? 'globe' : 'follow');

  let skipAcc = 0;
  const NEXT_CAM = { follow: 'cinematic', cinematic: 'globe', globe: 'follow' };
  const tele = { heading: 0, sunAlt: 0, rate: 0, lat: 90, lon: 0 };
  const east = new THREE.Vector3();
  const north = new THREE.Vector3();

  function frame(ts) {
    timer.update(ts);
    let raw = timer.getDelta();
    if (prefs.quality === 'saver') {
      // battery saver: about 30 frames a second
      skipAcc += raw;
      if (skipAcc < 1 / 32) return;
      raw = skipAcc;
    }
    skipAcc = 0;
    const dt = Math.min(raw, 0.1);
    realT += dt;
    const nowMs = Date.now();
    if (S.mode === 'live') S.simMs = nowMs;
    else if (S.playing) S.simMs += dt * 1000 * S.speed;
    // clamp preview to the flight span
    const sMin = route.takeoff - 3600;
    const sMax = route.landing + 1800;
    let s = (S.simMs - S.day0) / 1000;
    if (S.mode === 'preview' && s > sMax) { S.simMs = S.day0 + sMax * 1000; s = sMax; S.playing = false; ui.paintTransport(); }
    if (S.mode === 'preview' && s < sMin) { S.simMs = S.day0 + sMin * 1000; s = sMin; }

    // sky, sun and moon for this instant
    sky.update(S.simMs);
    const mp = moonPhase(S.simMs);
    earth.uniforms.sunDir.value.copy(sky.sunDir);
    earth.uniforms.moonDir.value.copy(sky.moonDir);
    earth.uniforms.moonLight.value = 0.07 * mp.illum ** 1.5 + 0.003;
    earth.uniforms.cloudShift.value = (s / 86400) * 0.004; // slow eastward drift
    sunLight.position.copy(sky.sunDir).multiplyScalar(10);
    moonLight.position.copy(sky.moonDir).multiplyScalar(10);
    aurora.uniforms.sunDir.value.copy(sky.sunDir);
    aurora.uniforms.time.value = realT;

    // Santa
    route.state(s, st);
    prevSanta.copy(santaPos);
    const hover = st.phase === 'prep' || st.phase === 'home' ? 0.002 * Math.sin(realT * 1.3) : 0;
    santaPos.fromArray(st.pos).multiplyScalar(1 + ALT + hover);
    headingAt(s, fwdTarget);
    if (st.phase === 'prep' || st.phase === 'home') fwdTarget.set(Math.cos(realT * 0.15), 0, Math.sin(realT * 0.15));
    const up = santaPos.clone().normalize();
    fwdTarget.addScaledVector(up, -fwdTarget.dot(up)).normalize();
    santaFwd.addScaledVector(up, -santaFwd.dot(up));
    if (santaFwd.lengthSq() < 1e-8) santaFwd.copy(fwdTarget);
    santaFwd.normalize().lerp(fwdTarget, 1 - Math.exp(-dt * 2.5)).normalize();
    frameQuat(santaPos, santaFwd, qNow);
    santa.position.copy(santaPos);
    santa.quaternion.copy(qNow);
    const moving = st.speedKmh > 1 ? 1 : 0.25;
    team.animate(dt, moving);

    // lighting colour at Santa: sunlight reddens near the terminator
    const mu = up.dot(sky.sunDir);
    const day = THREE.MathUtils.smoothstep(mu, -0.1, 0.12);
    sunLight.intensity = SUN_I * day;
    sunLight.color.setRGB(1, 0.75 + 0.25 * day, 0.55 + 0.45 * day);
    moonLight.intensity = (1 - day) * 1.4 * mp.illum;
    hemi.intensity = 0.25 + 0.3 * day;
    scene.environmentRotation.setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(0, 1, 0)));

    // trail, sparkles, stops, route
    const camDist = camera.position.distanceTo(santaPos);
    const jump = prevSanta.distanceTo(santaPos) > 0.05;
    if (jump) ribbon.reset();
    const tail = santaPos.clone().addScaledVector(santaFwd, -6.6 * TEAM_SCALE).addScaledVector(up, 0.9 * TEAM_SCALE);
    ribbon.push(tail, Math.max(0.00004, camDist * 0.0025), Math.max(0.03, camDist * 0.6));
    ribbon.uniforms.time.value = realT;
    ribbon.uniforms.width.value = 0.009;
    ribbon.object.visible = L.trail && st.phase !== 'prep' && st.phase !== 'home';
    if (!jump) sparkles.shift(new THREE.Vector3().subVectors(santaPos, prevSanta).multiplyScalar(0.92));
    if (st.speedKmh > 1 && !reduceMotion) {
      const n = Math.min(12, Math.ceil(dt * 160));
      sparkles.emit(tail, santaFwd.clone().negate(), up, 2.2 * TEAM_SCALE, n, realT);
    }
    sparkles.step(dt);
    sparkles.uniforms.time.value = realT;
    sparkles.uniforms.pixelRatio.value = pixelRatio;
    sparkles.uniforms.scale.value = CHASE_D;
    stops.uniforms.now.value = s;
    stops.uniforms.pixelRatio.value = pixelRatio;
    routeLine.uniforms.now.value = s;

    // beacon: visible from afar, fades as the camera closes in
    beacon.position.copy(santaPos);
    const bFade = THREE.MathUtils.smoothstep(camDist, 0.05, 0.4);
    beacon.material.opacity = bFade;
    beacon.visible = bFade > 0.01;
    beacon.scale.setScalar(0.035 + 0.01 * Math.sin(realT * 3));

    // director mode: cut to the next camera after a spell without input
    if (prefs.director && !tween) {
      idleT += dt;
      if (idleT > 22) {
        idleT = 0;
        setCam(NEXT_CAM[S.cam] || 'follow');
        ui.paintTransport();
      }
    }

    // camera
    if (tween) {
      tween.t = Math.min(1, tween.t + dt / 1.6);
      const e = tween.t < 0.5 ? 4 * tween.t ** 3 : 1 - (-2 * tween.t + 2) ** 3 / 2;
      if (tween.mode !== 'globe') {
        // keep chasing the moving sleigh while we fly in
        tween.toTarget = santaPos.clone();
        const r = new THREE.Vector3().crossVectors(santaFwd, up);
        tween.toPos = santaPos.clone().add(chaseOffset((tween.mode === 'cinematic' ? CINE_D : CHASE_D) * portraitK(), santaFwd, up, r, tween.mode === 'cinematic' ? -0.6 : 1));
      }
      if (tween.mode === 'globe') {
        // swing around the planet, never through it
        const fl = tween.fromPos.length();
        const tl = tween.toPos.length();
        const fd = tween.fromPos.clone().normalize();
        const qa = new THREE.Quaternion().setFromUnitVectors(fd, tween.toPos.clone().normalize());
        camera.position.copy(fd.applyQuaternion(new THREE.Quaternion().slerp(qa, e))).multiplyScalar(fl + (tl - fl) * e);
      } else {
        const midLift = Math.sin(Math.PI * e) * 0.6;
        camera.position.lerpVectors(tween.fromPos, tween.toPos, e).addScaledVector(camera.position.clone().normalize(), midLift * 0.3);
      }
      controls.target.lerpVectors(tween.fromTarget, tween.toTarget, e);
      if (tween.t >= 1) tween = null;
      haveFrame = false;
    } else if (S.cam !== 'globe') {
      // carry the camera with Santa, in his local frame (heading + up)
      if (haveFrame && !jump) {
        const rel = new THREE.Quaternion().copy(qNow).multiply(qPrev.clone().invert());
        const off = camera.position.clone().sub(prevTarget).applyQuaternion(rel);
        camera.position.copy(santaPos).add(off);
      } else if (jump) {
        const r = new THREE.Vector3().crossVectors(santaFwd, up);
        camera.position.copy(santaPos).add(chaseOffset(CHASE_D * portraitK(), santaFwd, up, r));
      }
      controls.target.copy(santaPos);
      camera.up.copy(up);
      haveFrame = true;
    }
    qPrev.copy(qNow);
    prevTarget.copy(santaPos);
    if (S.cam === 'globe' && !tween) camera.up.set(0, 1, 0);
    controls.update(dt);
    // never dip under the cloud tops
    const cr = camera.position.length();
    if (cr < 1.0025) camera.position.multiplyScalar(1.0025 / cr);

    // render
    composer.render(dt);

    // HUD
    ui.updateGifts(st.gifts);
    tUI += dt;
    if (tUI > 0.12) {
      tUI = 0;
      applyViewOffset();
      // telemetry for the journey window
      const lonR = Math.atan2(-up.z, up.x);
      east.set(-Math.sin(lonR), 0, -Math.cos(lonR));
      north.crossVectors(up, east);
      tele.heading = THREE.MathUtils.radToDeg(Math.atan2(santaFwd.dot(east), santaFwd.dot(north)));
      tele.sunAlt = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(up.dot(sky.sunDir), -1, 1)));
      tele.lat = THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(up.y, -1, 1)));
      tele.lon = THREE.MathUtils.radToDeg(lonR);
      tele.rate = (route.state(s + 300, stB).gifts - route.state(s - 300, stA).gifts) / 600;
      ui.update({ s, st, now: nowMs, moon: mp, tele });
      minimap.draw({ sunDir: sky.sunDir, moonDir: sky.moonDir, santa: st.pos, i: st.i, phase: st.phase, mine: S.mine, s, t: realT });
      // floating labels for the next stop and the viewer's stop
      const nxt = st.phase === 'prep' || st.phase === 'outbound' ? 0 : st.i + 1;
      if (!L.labels) {
        ui.placeLabel(ui.el['lbl-next'], '', null);
        ui.placeLabel(ui.el['lbl-mine'], '', null);
      } else if (nxt < route.n && st.phase !== 'home' && st.phase !== 'return') {
        const p = new THREE.Vector3().fromArray(route.v(nxt)).multiplyScalar(1.001);
        const near = camera.position.distanceTo(p) < 0.35 || S.cam === 'globe';
        ui.placeLabel(ui.el['lbl-next'], route.name[nxt], near ? screenOf(p) : null);
      } else ui.placeLabel(ui.el['lbl-next'], '', null);
      if (!L.labels) { /* hidden */ } else if (S.mine >= 0) {
        const p = new THREE.Vector3().fromArray(route.v(S.mine)).multiplyScalar(1.001);
        ui.placeLabel(ui.el['lbl-mine'], `${route.name[S.mine]} · you`, camera.position.distanceTo(p) < 2.6 ? screenOf(p) : null);
      } else ui.placeLabel(ui.el['lbl-mine'], '', null);
    }
    audio.update(st.speedKmh);

    // adaptive resolution
    frames++;
    frameAcc += dt;
    if (frameAcc > 2.5) {
      const avg = frameAcc / frames;
      if (prefs.quality !== 'auto') { /* fixed resolution */ }
      else if (avg > 0.034 && pixelRatio > 0.75) setPR(Math.max(0.75, pixelRatio - 0.25));
      else if (avg < 0.017 && pixelRatio < Math.min(devicePixelRatio || 1, maxPR) - 0.01) setPR(Math.min(devicePixelRatio || 1, pixelRatio + 0.25));
      frames = 0;
      frameAcc = 0;
    }

    if (firstFrame) {
      firstFrame = false;
      $('boot').classList.add('gone');
      setTimeout(() => $('boot').remove(), 1200);
    }
    if (!hdRequested && realT > 3 && tier === 'high' && prefs.quality !== 'saver' && renderer.capabilities.maxTextureSize >= 8192) {
      hdRequested = true;
      loadHD();
    }
  }

  function setPR(pr) {
    pixelRatio = pr;
    renderer.setPixelRatio(pr);
    composer.setPixelRatio(pr);
  }

  async function loadHD() {
    try {
      const blobs = await loadAll(HD, () => {});
      const [d, n, c] = await Promise.all([
        blobToTexture(blobs.day, { srgb: true, maxAniso: aniso }),
        blobToTexture(blobs.night, { red: true, maxAniso: aniso }),
        blobToTexture(blobs.clouds, { red: true, maxAniso: aniso }),
      ]);
      const old = [tex.day, tex.night, tex.clouds];
      earth.setTextures({ day: d, night: n, clouds: c });
      Object.assign(tex, { day: d, night: n, clouds: c });
      minimap.setDay(d);
      setTimeout(() => old.forEach((t) => t.dispose()), 2000);
    } catch { /* stay on 4K */ }
  }

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    renderer.setSize(innerWidth, innerHeight);
    composer.setSize(innerWidth, innerHeight);
    applyViewOffset(true);
  });

  windows.apply();
  applyLayers();
  applyQuality();
  document.body.classList.toggle('cap', prefs.caption);
  applyViewOffset(true);

  renderer.setAnimationLoop(frame);
  window.__sleighline = { S, camera, controls, setCam, route, scene, renderer, tex, sky, earth, bloom, composer, aurora, prefs, windows, settings, ui, minimap, actions };
}

boot().catch((e) => fail(`Something went wrong starting the tracker: ${e.message}`));
