import {
  CircleGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RingGeometry,
  SphereGeometry
} from 'three';
import { COURT } from '../physics/court.js';

/**
 * Ball mesh, dynamic ground shadow, speed trail, 3D timing ring,
 * and pooled surface-impact VFX (floor dust, glass ripple, mesh shimmer, hit burst).
 */
export function createEffectsSystem(scene) {
  const group = new Group();
  scene.add(group);

  // Optic-yellow padel ball (visual radius ~0.062 m for clear mobile readability)
  const ballVisualR = Math.max(COURT.BALL_R, 0.062);
  const ballMesh = new Mesh(
    new SphereGeometry(ballVisualR, 14, 12),
    new MeshStandardMaterial({
      color: 0xe6ff2b,
      emissive: 0x3b4800,
      emissiveIntensity: 0.35,
      roughness: 0.42
    })
  );
  ballMesh.castShadow = true;
  group.add(ballMesh);

  // Dynamic ground contact shadow directly under ball
  const ballShadow = new Mesh(
    new CircleGeometry(0.11, 14),
    new MeshBasicMaterial({ color: 0x061020, transparent: true, opacity: 0.38 })
  );
  ballShadow.rotation.x = -Math.PI / 2;
  ballShadow.position.y = 0.012;
  group.add(ballShadow);

  // Timing ring billboard around ball (shows swing sweet spot)
  const timingGroup = new Group();
  const innerTargetRing = new Mesh(
    new RingGeometry(0.17, 0.21, 28),
    new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, side: DoubleSide, depthTest: false })
  );
  const outerShrinkRing = new Mesh(
    new RingGeometry(0.20, 0.24, 28),
    new MeshBasicMaterial({ color: 0xffe14d, transparent: true, opacity: 0.9, side: DoubleSide, depthTest: false })
  );
  timingGroup.add(innerTargetRing);
  timingGroup.add(outerShrinkRing);
  timingGroup.visible = false;
  group.add(timingGroup);

  // Ball trail (pooled fading spheres)
  const trailCount = 12;
  const trailSpheres = [];
  const trailHistory = [];
  const trailGeo = new SphereGeometry(ballVisualR * 0.72, 8, 6);
  for (let i = 0; i < trailCount; i++) {
    const m = new Mesh(
      trailGeo,
      new MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0, depthWrite: false })
    );
    m.visible = false;
    group.add(m);
    trailSpheres.push(m);
  }

  // Pooled impact bursts (dust puffs, glass ripples, mesh rattle sparks)
  const burstPool = [];
  const ringGeo = new RingGeometry(0.14, 0.22, 20);
  const puffGeo = new SphereGeometry(0.08, 8, 6);
  for (let i = 0; i < 24; i++) {
    const isRing = i < 12;
    const m = new Mesh(
      isRing ? ringGeo : puffGeo,
      new MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        side: DoubleSide,
        depthWrite: false
      })
    );
    m.visible = false;
    group.add(m);
    burstPool.push({ mesh: m, isRing, life: 0, maxLife: 0.35, vx: 0, vy: 0, vz: 0, scaleSpeed: 2.2 });
  }

  function spawnBurst({ x, y, z, color, isRing, maxLife = 0.36, scaleSpeed = 3.2, rotX = 0, rotY = 0, vx = 0, vy = 0, vz = 0 }) {
    for (const item of burstPool) {
      if (item.life <= 0 && item.isRing === isRing) {
        item.life = maxLife;
        item.maxLife = maxLife;
        item.scaleSpeed = scaleSpeed;
        item.vx = vx;
        item.vy = vy;
        item.vz = vz;
        item.mesh.position.set(x, y, z);
        item.mesh.rotation.set(rotX, rotY, 0);
        item.mesh.scale.set(0.5, 0.5, 0.5);
        item.mesh.material.color.setHex(color);
        item.mesh.material.opacity = 0.9;
        item.mesh.visible = true;
        return;
      }
    }
  }

  function triggerEffect(type, payload = {}) {
    if (type === 'FLOOR') {
      // Subtle floor dust puffs
      for (let i = 0; i < 3; i++) {
        const ang = (i / 3) * Math.PI * 2 + Math.random();
        spawnBurst({
          x: payload.x,
          y: 0.04,
          z: payload.z,
          color: 0xe2e8f0,
          isRing: false,
          maxLife: 0.28,
          scaleSpeed: 1.5,
          vx: Math.cos(ang) * 0.9,
          vy: 0.6 + Math.random() * 0.4,
          vz: Math.sin(ang) * 0.9
        });
      }
    } else if (type === 'GLASS') {
      const isSide = payload.wallName && payload.wallName.startsWith('SIDE');
      spawnBurst({
        x: payload.x + (isSide ? Math.sign(-payload.x) * 0.03 : 0),
        y: payload.y,
        z: payload.z + (!isSide ? Math.sign(-payload.z) * 0.03 : 0),
        color: 0x7dd3fc,
        isRing: true,
        maxLife: 0.42,
        scaleSpeed: 3.6,
        rotX: 0,
        rotY: isSide ? Math.PI / 2 : 0
      });
    } else if (type === 'MESH') {
      const isSide = payload.wallName && payload.wallName.startsWith('SIDE');
      spawnBurst({
        x: payload.x + (isSide ? Math.sign(-payload.x) * 0.03 : 0),
        y: payload.y,
        z: payload.z + (!isSide ? Math.sign(-payload.z) * 0.03 : 0),
        color: 0xfb923c,
        isRing: true,
        maxLife: 0.34,
        scaleSpeed: 2.8,
        rotX: 0,
        rotY: isSide ? Math.PI / 2 : 0
      });
      for (let i = 0; i < 3; i++) {
        spawnBurst({
          x: payload.x,
          y: payload.y,
          z: payload.z,
          color: 0xfdba74,
          isRing: false,
          maxLife: 0.25,
          scaleSpeed: 0.8,
          vx: (Math.random() - 0.5) * 2.2,
          vy: (Math.random() - 0.3) * 1.8,
          vz: (Math.random() - 0.5) * 2.2
        });
      }
    } else if (type === 'HIT') {
      spawnBurst({
        x: payload.x,
        y: payload.y,
        z: payload.z,
        color: payload.isPerfect ? 0xfacc15 : 0xffffff,
        isRing: true,
        maxLife: payload.isPerfect ? 0.38 : 0.22,
        scaleSpeed: payload.isPerfect ? 4.5 : 2.6,
        rotX: Math.PI / 2
      });
    } else if (type === 'NET_CLIP') {
      spawnBurst({
        x: payload.x,
        y: payload.y,
        z: 0,
        color: 0xfef08a,
        isRing: true,
        maxLife: 0.3,
        scaleSpeed: 2.5
      });
    }
  }

  function update(ballState, timingInfo, camera, dt) {
    ballMesh.position.set(ballState.pos.x, Math.max(ballVisualR, ballState.pos.y), ballState.pos.z);

    // Shadow stays inside/around ground level and fades slightly with height
    ballShadow.position.set(ballState.pos.x, 0.012, ballState.pos.z);
    const hFade = Math.max(0.25, 1 - ballState.pos.y / 5.5);
    ballShadow.scale.setScalar(0.8 + (1 - hFade) * 0.7);
    ballShadow.material.opacity = 0.38 * hFade;

    // Speed trail
    const speed = Math.hypot(ballState.vel.x, ballState.vel.y, ballState.vel.z);
    if (ballState.active && speed > 7.5) {
      trailHistory.unshift({ x: ballMesh.position.x, y: ballMesh.position.y, z: ballMesh.position.z });
      if (trailHistory.length > trailCount) trailHistory.pop();
    } else if (trailHistory.length > 0) {
      trailHistory.pop();
    }

    for (let i = 0; i < trailCount; i++) {
      const s = trailSpheres[i];
      if (i < trailHistory.length) {
        const pt = trailHistory[i];
        const frac = 1 - i / trailCount;
        s.position.set(pt.x, pt.y, pt.z);
        s.scale.setScalar(0.45 + frac * 0.55);
        s.material.opacity = frac * Math.min(0.48, (speed - 7) * 0.04);
        s.visible = true;
      } else {
        s.visible = false;
      }
    }

    // 3D timing ring billboard around ball
    if (timingInfo && timingInfo.visible) {
      timingGroup.visible = true;
      timingGroup.position.copy(ballMesh.position);
      timingGroup.quaternion.copy(camera.quaternion);
      const shrinkScale = 2.6 - timingInfo.progress * 1.6;
      outerShrinkRing.scale.setScalar(Math.max(0.85, shrinkScale));
      if (timingInfo.inSweetSpot) {
        innerTargetRing.material.color.setHex(0x4ade80);
        outerShrinkRing.material.color.setHex(0x4ade80);
      } else {
        innerTargetRing.material.color.setHex(0xffffff);
        outerShrinkRing.material.color.setHex(0xffe14d);
      }
    } else {
      timingGroup.visible = false;
    }

    // Pooled burst particles
    for (const item of burstPool) {
      if (item.life > 0) {
        item.life -= dt;
        if (item.life <= 0) {
          item.mesh.visible = false;
          continue;
        }
        const age = 1 - item.life / item.maxLife;
        item.mesh.position.x += item.vx * dt;
        item.mesh.position.y += item.vy * dt;
        item.mesh.position.z += item.vz * dt;
        const sc = 0.55 + age * item.scaleSpeed;
        item.mesh.scale.setScalar(sc);
        item.mesh.material.opacity = (1 - age) * 0.85;
      }
    }
  }

  return { triggerEffect, update };
}
