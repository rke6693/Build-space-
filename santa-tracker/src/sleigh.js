// Procedural sleigh, Santa and a nine-reindeer team, modelled in metres with
// physically based materials. +x is the direction of travel, +y up, +z right.
import * as THREE from 'three';

const M = {
  lacquer: new THREE.MeshPhysicalMaterial({ color: 0x8e0f16, roughness: 0.32, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.08 }),
  gold: new THREE.MeshStandardMaterial({ color: 0xffc56b, roughness: 0.22, metalness: 1 }),
  brass: new THREE.MeshStandardMaterial({ color: 0xd8a24a, roughness: 0.3, metalness: 1 }),
  velvet: new THREE.MeshPhysicalMaterial({ color: 0x0f3b26, roughness: 0.9, sheen: 1, sheenColor: new THREE.Color(0x3b8f62), sheenRoughness: 0.5 }),
  suit: new THREE.MeshPhysicalMaterial({ color: 0xb3121b, roughness: 0.85, sheen: 1, sheenColor: new THREE.Color(0xff5a5a), sheenRoughness: 0.45 }),
  fur: new THREE.MeshPhysicalMaterial({ color: 0xf6f3ec, roughness: 1, sheen: 1, sheenColor: new THREE.Color(0xffffff), sheenRoughness: 0.8 }),
  skin: new THREE.MeshPhysicalMaterial({ color: 0xe9b394, roughness: 0.6, sheen: 0.3 }),
  black: new THREE.MeshStandardMaterial({ color: 0x14110f, roughness: 0.45, metalness: 0.2 }),
  burlap: new THREE.MeshStandardMaterial({ color: 0x8a6a45, roughness: 0.95 }),
  hide: new THREE.MeshPhysicalMaterial({ color: 0x6f4a2e, roughness: 0.8, sheen: 0.6, sheenColor: new THREE.Color(0xb08a62) }),
  hideLight: new THREE.MeshPhysicalMaterial({ color: 0xcdb48d, roughness: 0.9, sheen: 0.8, sheenColor: new THREE.Color(0xfff1d8) }),
  hideDark: new THREE.MeshStandardMaterial({ color: 0x3b2718, roughness: 0.75 }),
  antler: new THREE.MeshStandardMaterial({ color: 0xd9c7a3, roughness: 0.55 }),
  harness: new THREE.MeshPhysicalMaterial({ color: 0x9b1119, roughness: 0.5, clearcoat: 0.6 }),
  noseRed: new THREE.MeshStandardMaterial({ color: 0xff2a1a, emissive: 0xff2010, emissiveIntensity: 9, roughness: 0.3 }),
  nose: new THREE.MeshStandardMaterial({ color: 0x1c1410, roughness: 0.35 }),
  lamp: new THREE.MeshStandardMaterial({ color: 0xffd8a0, emissive: 0xffc070, emissiveIntensity: 14 }),
  giftRed: new THREE.MeshPhysicalMaterial({ color: 0xc8202a, roughness: 0.35, clearcoat: 0.5 }),
  giftGreen: new THREE.MeshPhysicalMaterial({ color: 0x1d6b44, roughness: 0.35, clearcoat: 0.5 }),
  giftWhite: new THREE.MeshPhysicalMaterial({ color: 0xf2efe8, roughness: 0.4, clearcoat: 0.5 }),
};

function tube(points, r, mat, closed = false, seg = 64) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed, 'centripetal');
  return new THREE.Mesh(new THREE.TubeGeometry(curve, seg, r, 10, closed), mat);
}

function capsule(r, len, mat) {
  return new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 8, 16), mat);
}

function ball(r, mat, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 20), mat);
  m.scale.set(sx, sy, sz);
  return m;
}

/** Point the +y axis of `obj` from a to b and stretch it to fit */
function between(obj, a, b) {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  obj.position.copy(va).add(vb).multiplyScalar(0.5);
  obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
  return obj;
}

function makeSleigh() {
  const g = new THREE.Group();
  // body: classic swan-neck profile, extruded across the width
  const s = new THREE.Shape();
  s.moveTo(-1.35, 0.32);
  s.lineTo(0.75, 0.32);
  s.bezierCurveTo(1.15, 0.34, 1.32, 0.62, 1.3, 0.92);
  s.bezierCurveTo(1.28, 1.2, 1.05, 1.32, 0.92, 1.18);
  s.bezierCurveTo(0.82, 1.06, 0.95, 0.98, 1.02, 1.02);
  s.bezierCurveTo(0.9, 0.88, 0.62, 0.86, 0.35, 0.92);
  s.lineTo(-0.55, 0.95);
  s.bezierCurveTo(-0.9, 0.96, -1.05, 1.2, -1.15, 1.48);
  s.bezierCurveTo(-1.22, 1.66, -1.5, 1.7, -1.6, 1.55);
  s.bezierCurveTo(-1.68, 1.42, -1.55, 1.3, -1.48, 1.36);
  s.bezierCurveTo(-1.5, 1.0, -1.45, 0.6, -1.35, 0.32);
  const W = 1.25;
  const body = new THREE.Mesh(new THREE.ExtrudeGeometry(s, {
    depth: W, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 4, curveSegments: 48,
  }), M.lacquer);
  body.position.z = -W / 2;
  g.add(body);

  // gold scroll trim following the upper edge, both sides
  const edge = s.getSpacedPoints(160).filter((p) => p.y > 0.6 || p.x > 0.9 || p.x < -1.3);
  for (const z of [-W / 2 - 0.07, W / 2 + 0.07]) {
    const pts = edge.filter((_, i) => i % 3 === 0).map((p) => [p.x, p.y, z]);
    g.add(tube(pts, 0.028, M.gold, false, 220));
    g.add(tube([[-1.2, 0.5, z], [-0.3, 0.46, z], [0.5, 0.5, z], [0.95, 0.62, z]], 0.02, M.gold));
  }

  // runners with a front curl, and struts
  for (const z of [-0.55, 0.55]) {
    g.add(tube([[-1.75, 0.02, z], [-1.2, -0.02, z], [0.4, -0.02, z], [1.25, 0.05, z], [1.62, 0.32, z],
      [1.7, 0.66, z], [1.5, 0.84, z], [1.32, 0.7, z], [1.42, 0.55, z]], 0.045, M.brass, false, 120));
    for (const x of [-1.1, -0.2, 0.7]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1, 10), M.brass);
      g.add(between(strut, [x, 0, z], [x * 0.95, 0.34, z * 0.92]));
    }
  }

  // seat
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.16, W * 0.92), M.velvet);
  seat.position.set(-0.55, 1.0, 0);
  g.add(seat);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.5, W * 0.9), M.velvet);
  back.position.set(-0.98, 1.25, 0);
  back.rotation.z = 0.25;
  g.add(back);

  // sack of gifts behind the seat
  const sackGeo = new THREE.SphereGeometry(0.62, 48, 32);
  const pos = sackGeo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const k = 1 + 0.07 * Math.sin(v.x * 9) * Math.sin(v.y * 7 + 1) + 0.05 * Math.sin(v.z * 11);
    v.multiplyScalar(k);
    if (v.y < -0.2) v.y = -0.2 + (v.y + 0.2) * 0.35;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  sackGeo.computeVertexNormals();
  const sack = new THREE.Mesh(sackGeo, M.burlap);
  sack.scale.set(0.95, 1.05, 1.05);
  sack.position.set(-1.25, 1.52, 0);
  g.add(sack);
  const tie = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.035, 10, 32), M.gold);
  tie.rotation.x = Math.PI / 2;
  tie.position.set(-1.25, 2.12, 0);
  g.add(tie);
  const gifts = [[M.giftRed, -1.18, 2.22, -0.12, 0.3], [M.giftGreen, -1.36, 2.18, 0.16, 0.26], [M.giftWhite, -1.05, 2.12, 0.22, 0.22]];
  for (const [mat, x, y, z, sz] of gifts) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(sz, sz, sz), mat);
    b.position.set(x, y, z);
    b.rotation.set(0.3 * x, 0.6 * z, 0.2);
    const rib1 = new THREE.Mesh(new THREE.BoxGeometry(sz * 1.02, sz * 1.02, sz * 0.18), M.gold);
    const rib2 = new THREE.Mesh(new THREE.BoxGeometry(sz * 0.18, sz * 1.02, sz * 1.02), M.gold);
    b.add(rib1, rib2);
    g.add(b);
  }

  // lantern on the front scroll
  const lantern = new THREE.Group();
  const cage = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.24, 8, 1, true), M.brass);
  cage.material = M.brass;
  const bulb = ball(0.065, M.lamp);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.1, 8), M.brass);
  cap.position.y = 0.17;
  lantern.add(cage, bulb, cap);
  lantern.position.set(1.28, 1.42, 0);
  g.add(lantern);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.32, 8), M.brass);
  post.position.set(1.22, 1.22, 0);
  g.add(post);

  g.add(makeSanta());
  return { group: g, lanternPos: lantern.position.clone() };
}

function makeSanta() {
  const s = new THREE.Group();
  s.position.set(-0.45, 1.05, 0);
  const torso = capsule(0.34, 0.32, M.suit);
  torso.position.set(0, 0.42, 0);
  torso.scale.set(1, 1, 1.12);
  s.add(torso);
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.355, 0.355, 0.1, 32), M.black);
  belt.position.set(0, 0.32, 0);
  belt.scale.z = 1.12;
  s.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.12, 0.14), M.gold);
  buckle.position.set(0.36, 0.32, 0);
  s.add(buckle);
  const hem = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.06, 12, 32), M.fur);
  hem.rotation.x = Math.PI / 2;
  hem.scale.set(1, 1.12, 1);
  hem.position.y = 0.12;
  s.add(hem);
  const placket = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.5, 0.12), M.fur);
  placket.position.set(0.33, 0.55, 0);
  s.add(placket);
  // legs, seated
  for (const z of [-0.17, 0.17]) {
    const thigh = capsule(0.13, 0.42, M.suit);
    s.add(between(thigh, [0.0, 0.1, z], [0.5, 0.06, z]));
    const shin = capsule(0.11, 0.3, M.suit);
    s.add(between(shin, [0.55, 0.06, z], [0.72, -0.35, z]));
    const boot = ball(0.13, M.black, 1.6, 0.9, 1);
    boot.position.set(0.8, -0.45, z);
    s.add(boot);
  }
  // arms reaching for the reins
  for (const z of [-0.36, 0.36]) {
    const up = capsule(0.1, 0.3, M.suit);
    s.add(between(up, [0.02, 0.68, z], [0.3, 0.42, z * 1.05]));
    const fore = capsule(0.09, 0.28, M.suit);
    s.add(between(fore, [0.3, 0.42, z * 1.05], [0.65, 0.5, z * 0.8]));
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.035, 8, 20), M.fur);
    s.add(between(cuff, [0.62, 0.49, z * 0.82], [0.66, 0.5, z * 0.8]));
    cuff.rotateX(Math.PI / 2);
    const mitt = ball(0.085, M.black);
    mitt.position.set(0.72, 0.51, z * 0.78);
    s.add(mitt);
  }
  // head
  const head = ball(0.19, M.skin);
  head.position.set(0.05, 0.98, 0);
  s.add(head);
  const beard = ball(0.2, M.fur, 0.85, 1.05, 1.0);
  beard.position.set(0.12, 0.84, 0);
  s.add(beard);
  for (const z of [-0.07, 0.07]) {
    const mo = ball(0.07, M.fur, 1, 0.6, 1.4);
    mo.position.set(0.22, 0.93, z);
    mo.rotation.x = z * 4;
    s.add(mo);
  }
  const nose = ball(0.045, new THREE.MeshPhysicalMaterial({ color: 0xe48a78, roughness: 0.5 }));
  nose.position.set(0.24, 0.99, 0);
  s.add(nose);
  for (const z of [-0.065, 0.065]) {
    const eye = ball(0.022, M.black);
    eye.position.set(0.21, 1.04, z);
    s.add(eye);
  }
  const brim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.06, 12, 32), M.fur);
  brim.rotation.x = Math.PI / 2;
  brim.position.set(0.03, 1.12, 0);
  s.add(brim);
  const hat = tube([[0.03, 1.12, 0], [0.0, 1.32, 0], [-0.12, 1.45, 0.02], [-0.3, 1.42, 0.05], [-0.38, 1.3, 0.06]], 0.1, M.suit, false, 32);
  hat.geometry = taperTube(hat.geometry, 0.18, 0.04);
  s.add(hat);
  const pom = ball(0.075, M.fur);
  pom.position.set(-0.4, 1.27, 0.06);
  s.add(pom);
  return s;
}

/** Rescale a TubeGeometry's radius linearly from r0 to r1 along its length */
function taperTube(geo, r0, r1) {
  const p = geo.parameters;
  const curve = p.path;
  const pos = geo.attributes.position;
  const radial = p.radialSegments + 1;
  const v = new THREE.Vector3();
  for (let i = 0; i <= p.tubularSegments; i++) {
    const t = i / p.tubularSegments;
    const c = curve.getPointAt(t);
    const r = (r0 + (r1 - r0) * t) / p.radius;
    for (let j = 0; j < radial; j++) {
      const k = i * radial + j;
      v.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(k, v.x, v.y, v.z);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

function makeReindeer(leader) {
  const g = new THREE.Group();
  const body = capsule(0.3, 0.85, M.hide);
  body.rotation.z = Math.PI / 2;
  body.scale.set(1, 1, 0.85);
  g.add(body);
  const belly = ball(0.27, M.hideLight, 1.9, 0.6, 0.8);
  belly.position.set(0.05, -0.16, 0);
  g.add(belly);
  const rump = ball(0.3, M.hide, 1, 1, 0.9);
  rump.position.set(-0.5, 0.03, 0);
  g.add(rump);
  const tail = ball(0.08, M.hideLight, 1, 0.7, 0.7);
  tail.position.set(-0.8, 0.18, 0);
  g.add(tail);
  // neck and head
  const neck = capsule(0.16, 0.42, M.hide);
  g.add(between(neck, [0.5, 0.1, 0], [0.82, 0.55, 0]));
  const ruff = ball(0.19, M.hideLight, 1.1, 1.3, 0.9);
  ruff.position.set(0.66, 0.2, 0);
  g.add(ruff);
  const headG = new THREE.Group();
  headG.position.set(0.86, 0.64, 0);
  g.add(headG);
  const skull = ball(0.13, M.hide, 1.25, 0.95, 0.85);
  headG.add(skull);
  const snout = capsule(0.075, 0.16, M.hide);
  headG.add(between(snout, [0.08, -0.03, 0], [0.3, -0.1, 0]));
  const muzzle = ball(0.075, M.hideLight, 1.2, 0.8, 1);
  muzzle.position.set(0.3, -0.12, 0);
  headG.add(muzzle);
  const nose = ball(leader ? 0.065 : 0.045, leader ? M.noseRed : M.nose);
  nose.position.set(0.39, -0.1, 0);
  headG.add(nose);
  for (const z of [-1, 1]) {
    const eye = ball(0.022, M.black);
    eye.position.set(0.1, 0.03, z * 0.09);
    headG.add(eye);
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.14, 8), M.hide);
    ear.position.set(-0.04, 0.08, z * 0.11);
    ear.rotation.set(z * 1.0, 0, -0.6);
    headG.add(ear);
    // antlers: a main beam sweeping back and out with three tines
    const sx = z;
    const beam = [[0.0, 0.1, sx * 0.05], [-0.02, 0.28, sx * 0.14], [-0.12, 0.45, sx * 0.24], [-0.26, 0.56, sx * 0.3], [-0.38, 0.6, sx * 0.3]];
    headG.add(tube(beam, 0.022, M.antler, false, 24));
    headG.add(tube([[-0.03, 0.3, sx * 0.15], [0.08, 0.42, sx * 0.17], [0.13, 0.5, sx * 0.17]], 0.016, M.antler, false, 12));
    headG.add(tube([[-0.12, 0.45, sx * 0.24], [-0.06, 0.6, sx * 0.27], [-0.05, 0.7, sx * 0.27]], 0.015, M.antler, false, 12));
    headG.add(tube([[-0.26, 0.56, sx * 0.3], [-0.24, 0.7, sx * 0.34], [-0.26, 0.78, sx * 0.35]], 0.014, M.antler, false, 12));
  }
  // harness and bells
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.035, 10, 36), M.harness);
  band.rotation.y = Math.PI / 2;
  band.scale.set(0.9, 1, 1);
  band.position.set(0.38, 0, 0);
  g.add(band);
  for (let k = -1; k <= 1; k++) {
    const bell = ball(0.045, M.gold);
    bell.position.set(0.4, -0.27 + Math.abs(k) * 0.05, k * 0.12);
    g.add(bell);
  }
  // legs: hip/shoulder pivot -> upper -> knee pivot -> lower + hoof
  const legs = [];
  for (const [x, z, front] of [[0.42, 0.15, 1], [0.42, -0.15, 1], [-0.48, 0.15, 0], [-0.48, -0.15, 0]]) {
    const hip = new THREE.Group();
    hip.position.set(x, -0.12, z);
    const up = capsule(front ? 0.06 : 0.08, 0.3, M.hide);
    up.position.y = -0.2;
    hip.add(up);
    const knee = new THREE.Group();
    knee.position.y = -0.4;
    hip.add(knee);
    const low = capsule(0.04, 0.32, M.hideDark);
    low.position.y = -0.2;
    knee.add(low);
    const hoof = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.07, 10), M.black);
    hoof.position.y = -0.4;
    knee.add(hoof);
    g.add(hip);
    legs.push({ hip, knee, front, phase: (front ? 0 : Math.PI) + (z > 0 ? 0.35 : 0) });
  }
  return { group: g, legs, head: headG, leader };
}

export function createTeam() {
  const root = new THREE.Group();
  const { group: sleigh, lanternPos } = makeSleigh();
  root.add(sleigh);
  const deer = [];
  const slots = [[3.2, -0.5], [3.2, 0.5], [5.2, -0.5], [5.2, 0.5], [7.2, -0.5], [7.2, 0.5], [9.2, -0.5], [9.2, 0.5], [11.3, 0]];
  slots.forEach(([x, z], i) => {
    const d = makeReindeer(i === slots.length - 1);
    d.base = new THREE.Vector3(x, 1.0 + x * 0.09, z);
    d.group.position.copy(d.base);
    d.offset = i * 0.9;
    root.add(d.group);
    deer.push(d);
  });
  // reins and traces
  const reinMat = new THREE.LineBasicMaterial({ color: 0x5a1a12 });
  const reinGeo = new THREE.BufferGeometry();
  const reinPos = new Float32Array(slots.length * 2 * 3 + 6 * 3);
  reinGeo.setAttribute('position', new THREE.BufferAttribute(reinPos, 3));
  const reins = new THREE.LineSegments(reinGeo, reinMat);
  reins.frustumCulled = false;
  root.add(reins);

  // light sources travelling with the team
  const lantern = new THREE.PointLight(0xffc27a, 14, 9, 1.6);
  lantern.position.copy(lanternPos);
  root.add(lantern);
  const noseLight = new THREE.PointLight(0xff3020, 6, 4, 1.8);
  root.add(noseLight);

  let phase = 0;
  function animate(dt, gallop = 1) {
    phase += dt * 7.5 * gallop;
    let k = 0;
    const lead = deer[deer.length - 1];
    for (const d of deer) {
      const p = phase + d.offset;
      d.group.position.set(d.base.x, d.base.y + Math.sin(p * 2) * 0.07 * gallop, d.base.z);
      d.group.rotation.z = Math.sin(p * 2 + 0.6) * 0.05 * gallop;
      d.head.rotation.z = Math.sin(p * 2 + 1.2) * 0.08;
      for (const L of d.legs) {
        const s = Math.sin(p + L.phase);
        L.hip.rotation.z = (L.front ? 0.55 : -0.45) * s * gallop + (L.front ? 0.35 : -0.3) * gallop;
        L.knee.rotation.z = (L.front ? -1 : 1) * Math.max(0, Math.sin(p + L.phase + 1.4)) * 1.1 * gallop;
      }
      // trace from the harness back to the sleigh / pair in front
      const hx = d.group.position.x + 0.36;
      const hy = d.group.position.y;
      reinPos.set([hx, hy, d.base.z, 1.25, 1.0, d.base.z * 0.3], k);
      k += 6;
    }
    // Santa's reins to his mittens
    reinPos.set([0.3, 1.56, -0.28, 3.55, deer[0].group.position.y + 0.05, -0.5], k);
    reinPos.set([0.3, 1.56, 0.28, 3.55, deer[1].group.position.y + 0.05, 0.5], k + 6);
    reinPos.set([3.55, deer[0].group.position.y, 0, lead.group.position.x, lead.group.position.y, 0], k + 12);
    reinGeo.attributes.position.needsUpdate = true;
    noseLight.position.set(lead.group.position.x + 1.25, lead.group.position.y + 0.55, 0);
  }

  return { group: root, animate, lantern, materials: M };
}
