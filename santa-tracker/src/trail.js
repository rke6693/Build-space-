// Flown route, delivered-city glints, the stardust ribbon behind the sleigh,
// sparkles and the beacon that marks Santa from orbit.
import * as THREE from 'three';

const ROUTE_ALT = 1.0009;

const logVert = /* glsl */ `#include <common>
#include <logdepthbuf_pars_vertex>`;

/** Faint line of everywhere Santa has already been */
export function createRouteLine(route) {
  const pts = [];
  const tt = [];
  const push = (v, t) => {
    pts.push(v[0] * ROUTE_ALT, v[1] * ROUTE_ALT, v[2] * ROUTE_ALT);
    tt.push(t);
  };
  // outbound leg from the Pole, subdivided along the great circle
  const a = new THREE.Vector3(0, 1, 0);
  const b = new THREE.Vector3().fromArray(route.v(0));
  for (let k = 0; k <= 48; k++) {
    const f = k / 48;
    const v = slerpVec(a, b, f);
    push([v.x, v.y, v.z], route.takeoff + (route.t[0] - route.takeoff) * f);
  }
  for (let i = 1; i < route.n; i++) {
    const p = new THREE.Vector3().fromArray(route.v(i - 1));
    const q = new THREE.Vector3().fromArray(route.v(i));
    const ang = p.angleTo(q);
    const sub = Math.max(1, Math.ceil(ang / 0.01));
    for (let k = 1; k <= sub; k++) {
      const f = k / sub;
      const v = slerpVec(p, q, f);
      push([v.x, v.y, v.z], route.t[i - 1] + (route.t[i] - route.t[i - 1]) * f);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  geo.setAttribute('t', new THREE.Float32BufferAttribute(tt, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { now: { value: 0 } },
    vertexShader: `${logVert}
      attribute float t; varying float vT;
      void main(){ vT = t; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
      #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float now; varying float vT;
      void main(){
        #include <logdepthbuf_fragment>
        if (vT > now) discard;
        float age = now - vT;
        float a = 0.10 + 0.45 * exp(-age / 1800.0);
        gl_FragColor = vec4(vec3(1.0, 0.78, 0.48) * a, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const line = new THREE.Line(geo, mat);
  line.frustumCulled = false;
  line.renderOrder = 3;
  return { object: line, uniforms: mat.uniforms };
}

/** One point per stop; lit once delivered, with a flash on delivery */
export function createStops(route) {
  const n = route.n;
  const pos = new Float32Array(n * 3);
  const t = new Float32Array(n);
  const size = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = route.vec[i * 3] * 1.0006;
    pos[i * 3 + 1] = route.vec[i * 3 + 1] * 1.0006;
    pos[i * 3 + 2] = route.vec[i * 3 + 2] * 1.0006;
    t[i] = route.t[i];
    size[i] = 1.2 + Math.min(2.6, Math.log10(Math.max(route.pop[i], 1000)) - 3) * 0.9;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('t', new THREE.BufferAttribute(t, 1));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { now: { value: 0 }, pixelRatio: { value: 1 }, sunDir: { value: new THREE.Vector3() } },
    vertexShader: `${logVert}
      attribute float t; attribute float size;
      uniform float now; uniform float pixelRatio;
      varying float vA; varying float vFlash;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float age = now - t;
        vFlash = age >= 0.0 ? exp(-age / 25.0) : 0.0;
        // hide points on the far side of the globe
        vec3 n = normalize(position);
        vec3 toCam = normalize(cameraPosition - position);
        float facing = smoothstep(-0.02, 0.12, dot(n, toCam));
        vA = (age >= 0.0 ? 1.0 : 0.0) * facing;
        float d = length(mv.xyz);
        gl_PointSize = (size * (1.0 + 5.0 * vFlash)) * pixelRatio * clamp(2.2 / d, 0.55, 2.4);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      varying float vA; varying float vFlash;
      void main(){
        #include <logdepthbuf_fragment>
        if (vA <= 0.001) discard;
        vec2 c = gl_PointCoord - 0.5;
        float r = length(c) * 2.0;
        float core = exp(-r * r * 9.0);
        float halo = exp(-r * r * 2.5) * 0.35;
        vec3 col = mix(vec3(1.0, 0.72, 0.38), vec3(1.0, 0.97, 0.9), vFlash);
        float a = (core + halo) * vA * (0.55 + 2.5 * vFlash);
        gl_FragColor = vec4(col * a, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 4;
  return { object: pts, uniforms: mat.uniforms };
}

/** Glowing ribbon following the sleigh's recent path (positions supplied each frame) */
export function createRibbon(maxPts = 220) {
  const geo = new THREE.BufferGeometry();
  const P = new Float32Array(maxPts * 2 * 3);
  const Nx = new Float32Array(maxPts * 2 * 3);
  const U = new Float32Array(maxPts * 2 * 2);
  const idx = [];
  for (let i = 0; i < maxPts - 1; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geo.setIndex(idx);
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('nextPos', new THREE.BufferAttribute(Nx, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  const mat = new THREE.ShaderMaterial({
    uniforms: { width: { value: 0.012 }, time: { value: 0 } },
    vertexShader: `${logVert}
      attribute vec3 nextPos; uniform float width; varying vec2 vUv;
      void main(){
        vUv = uv;
        vec3 dir = normalize(nextPos - position + 1e-9);
        vec3 toCam = normalize(cameraPosition - position);
        vec3 side = normalize(cross(dir, toCam) + 1e-9);
        float d = distance(cameraPosition, position);
        float w = width * clamp(d, 0.004, 3.0) * (1.0 - uv.x) * (0.35 + 0.65 * (1.0 - uv.x));
        vec3 p = position + side * (uv.y - 0.5) * w;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float time; varying vec2 vUv;
      void main(){
        #include <logdepthbuf_fragment>
        float across = 1.0 - pow(abs(vUv.y - 0.5) * 2.0, 1.6);
        float along = pow(1.0 - vUv.x, 1.4);
        float shimmer = 0.75 + 0.25 * sin(vUv.x * 80.0 - time * 6.0);
        vec3 col = mix(vec3(1.0, 0.62, 0.32), vec3(1.0, 0.95, 0.85), along);
        gl_FragColor = vec4(col * across * along * shimmer * 1.1, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  const hist = [];
  return {
    object: mesh,
    uniforms: mat.uniforms,
    reset() { hist.length = 0; },
    push(v, minStep, maxLen = Infinity) {
      const last = hist[0];
      if (!last || last.distanceToSquared(v) > minStep * minStep) {
        hist.unshift(v.clone());
        if (hist.length > maxPts) hist.pop();
      } else {
        hist[0].copy(v);
      }
      // keep the ribbon from trailing back into a chase camera
      let len = 0;
      for (let i = 1; i < hist.length; i++) {
        len += hist[i].distanceTo(hist[i - 1]);
        if (len > maxLen) { hist.length = i + 1; break; }
      }
      const n = hist.length;
      for (let i = 0; i < maxPts; i++) {
        const h = hist[Math.min(i, n - 1)] || v;
        const nx = hist[Math.min(i + 1, n - 1)] || h;
        const prev = i > 0 ? hist[Math.min(i - 1, n - 1)] : null;
        const f = Math.min(1, i / Math.max(1, n - 1));
        for (let s = 0; s < 2; s++) {
          const k = i * 2 + s;
          P.set([h.x, h.y, h.z], k * 3);
          // direction toward the older point (or away from the newer one at the tail)
          if (nx !== h) Nx.set([nx.x, nx.y, nx.z], k * 3);
          else if (prev) Nx.set([2 * h.x - prev.x, 2 * h.y - prev.y, 2 * h.z - prev.z], k * 3);
          U[k * 2] = n > 1 ? f : 1;
          U[k * 2 + 1] = s;
        }
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.nextPos.needsUpdate = true;
      geo.attributes.uv.needsUpdate = true;
    },
  };
}

/** Twinkling sparkles shed by the sleigh */
export function createSparkles(count = 600) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const vel = new Float32Array(count * 3);
  const born = new Float32Array(count).fill(-1e9);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) seed[i] = Math.random();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('born', new THREE.BufferAttribute(born, 1));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, pixelRatio: { value: 1 }, scale: { value: 1 } },
    vertexShader: `${logVert}
      attribute float born; attribute float seed;
      uniform float time; uniform float pixelRatio; uniform float scale;
      varying float vA; varying float vSeed;
      void main(){
        float age = time - born;
        vA = clamp(1.0 - age / 2.4, 0.0, 1.0);
        vSeed = seed;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.6 + 0.4 * sin(time * (9.0 + seed * 14.0) + seed * 40.0);
        gl_PointSize = pixelRatio * (2.0 + seed * 4.0) * tw * vA * clamp(scale / length(mv.xyz), 0.3, 3.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      varying float vA; varying float vSeed;
      void main(){
        #include <logdepthbuf_fragment>
        vec2 c = gl_PointCoord - 0.5;
        float r = length(c) * 2.0;
        float star = exp(-r * r * 10.0) + 0.5 * exp(-abs(c.x) * 60.0) * exp(-abs(c.y) * 6.0) + 0.5 * exp(-abs(c.y) * 60.0) * exp(-abs(c.x) * 6.0);
        vec3 col = mix(vec3(1.0, 0.8, 0.5), vec3(0.85, 0.92, 1.0), vSeed);
        gl_FragColor = vec4(col * star * vA * 2.0, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 6;
  let head = 0;
  return {
    object: pts,
    uniforms: mat.uniforms,
    emit(origin, back, up, spread, n, time) {
      for (let k = 0; k < n; k++) {
        const i = head;
        head = (head + 1) % count;
        pos[i * 3] = origin.x + (Math.random() - 0.5) * spread;
        pos[i * 3 + 1] = origin.y + (Math.random() - 0.5) * spread;
        pos[i * 3 + 2] = origin.z + (Math.random() - 0.5) * spread;
        const sp = spread * (0.2 + Math.random() * 0.6);
        vel[i * 3] = back.x * sp + up.x * (Math.random() - 0.6) * sp;
        vel[i * 3 + 1] = back.y * sp + up.y * (Math.random() - 0.6) * sp;
        vel[i * 3 + 2] = back.z * sp + up.z * (Math.random() - 0.6) * sp;
        born[i] = time;
      }
    },
    step(dt) {
      for (let i = 0; i < count; i++) {
        pos[i * 3] += vel[i * 3] * dt;
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
        pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.born.needsUpdate = true;
    },
    shift(d) {
      // keep particles riding along with a moving origin (local-frame emitter)
      for (let i = 0; i < count; i++) {
        pos[i * 3] += d.x;
        pos[i * 3 + 1] += d.y;
        pos[i * 3 + 2] += d.z;
      }
    },
  };
}

/** Screen-constant beacon so Santa is findable from far away */
export function createBeacon() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.15, 'rgba(255,236,200,0.95)');
  grd.addColorStop(0.4, 'rgba(255,170,90,0.25)');
  grd.addColorStop(1, 'rgba(255,120,60,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.SpriteMaterial({
    map: tex, color: new THREE.Color(3, 2.6, 2.2), blending: THREE.AdditiveBlending,
    depthWrite: false, depthTest: false, sizeAttenuation: false, transparent: true,
  });
  const s = new THREE.Sprite(mat);
  s.renderOrder = 7;
  s.scale.setScalar(0.05);
  return s;
}

function slerpVec(a, b, f) {
  const ang = a.angleTo(b);
  if (ang < 1e-6) return a.clone();
  const s = Math.sin(ang);
  return a.clone().multiplyScalar(Math.sin((1 - f) * ang) / s).add(b.clone().multiplyScalar(Math.sin(f * ang) / s));
}
