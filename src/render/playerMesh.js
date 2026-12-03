import {
  BoxGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  RingGeometry,
  SphereGeometry,
  SRGBColorSpace
} from 'three';
import { BRAND } from '../brand.js';

/**
 * Create a stylized modern arcade padel player with smooth CapsuleGeometry limbs,
 * authentic solid perforated padel pala, and procedural swing/locomotion animations.
 */
export function createPlayerRig(playerIndex, team, isHuman) {
  const root = new Group();

  const jerseyHex = team === 0 ? BRAND.primaryColor : BRAND.secondaryColor;
  const shortsHex = team === 0 ? '#0f172a' : '#1e293b';
  const skinHex = playerIndex % 2 === 0 ? '#f1c27d' : '#e0ac69';

  const jerseyMat = new MeshLambertMaterial({ color: jerseyHex });
  const accentMat = new MeshLambertMaterial({ color: BRAND.accentColor });
  const shortsMat = new MeshLambertMaterial({ color: shortsHex });
  const skinMat = new MeshLambertMaterial({ color: skinHex });
  const shoeMat = new MeshLambertMaterial({ color: '#ffffff' });
  const hairMat = new MeshLambertMaterial({ color: playerIndex === 1 ? '#78350f' : '#1e293b' });

  // Ground shadow blob + highlight ring for human player P0
  const shadow = new Mesh(
    new RingGeometry(0.01, 0.36, 16),
    new MeshBasicMaterial({ color: 0x09111e, transparent: true, opacity: 0.28 })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.008;
  root.add(shadow);

  if (isHuman) {
    const ring = new Mesh(
      new RingGeometry(0.42, 0.50, 24),
      new MeshBasicMaterial({ color: BRAND.accentColor, transparent: true, opacity: 0.88 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.011;
    root.add(ring);
  }

  const bodyGroup = new Group();
  root.add(bodyGroup);

  // Smooth CapsuleGeometry legs
  const legGeo = new CapsuleGeometry(0.072, 0.30, 4, 8);
  const leftLeg = new Mesh(legGeo, shortsMat);
  leftLeg.position.set(-0.11, 0.42, 0);
  leftLeg.castShadow = true;
  bodyGroup.add(leftLeg);

  const rightLeg = new Mesh(legGeo, shortsMat);
  rightLeg.position.set(0.11, 0.42, 0);
  rightLeg.castShadow = true;
  bodyGroup.add(rightLeg);

  // Athletic shoes
  const shoeGeo = new CapsuleGeometry(0.065, 0.11, 4, 8);
  const leftShoe = new Mesh(shoeGeo, shoeMat);
  leftShoe.rotation.x = Math.PI / 2;
  leftShoe.position.set(0, -0.22, 0.04);
  leftLeg.add(leftShoe);

  const rightShoe = new Mesh(shoeGeo, shoeMat);
  rightShoe.rotation.x = Math.PI / 2;
  rightShoe.position.set(0, -0.22, 0.04);
  rightLeg.add(rightShoe);

  // Smooth torso + jersey shoulder accent band
  const torso = new Mesh(new CapsuleGeometry(0.185, 0.28, 6, 10), jerseyMat);
  torso.scale.set(1.08, 1.0, 0.72);
  torso.position.set(0, 0.88, 0);
  torso.castShadow = true;
  bodyGroup.add(torso);

  const collarBand = new Mesh(new CylinderGeometry(0.12, 0.13, 0.045, 10), accentMat);
  collarBand.position.set(0, 1.13, 0);
  bodyGroup.add(collarBand);

  // Head + athletic cap & visor
  const head = new Mesh(new SphereGeometry(0.155, 12, 10), skinMat);
  head.position.set(0, 1.32, 0);
  head.castShadow = true;
  bodyGroup.add(head);

  const capCrown = new Mesh(new SphereGeometry(0.16, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), jerseyMat);
  capCrown.position.set(0, 0.02, 0);
  head.add(capCrown);

  const visor = new Mesh(new BoxGeometry(0.24, 0.028, 0.15), accentMat);
  visor.position.set(0, 0.04, 0.14);
  head.add(visor);

  const hair = new Mesh(new SphereGeometry(0.14, 10, 8), hairMat);
  hair.position.set(0, -0.01, -0.05);
  head.add(hair);

  // Left arm (CapsuleGeometry)
  const leftArmPivot = new Group();
  leftArmPivot.position.set(-0.26, 1.07, 0);
  bodyGroup.add(leftArmPivot);
  const leftArm = new Mesh(new CapsuleGeometry(0.052, 0.28, 4, 8), skinMat);
  leftArm.position.set(0, -0.17, 0.07);
  leftArm.rotation.x = -0.35;
  leftArmPivot.add(leftArm);

  // Right racket arm + perforated padel pala
  const rightArmPivot = new Group();
  rightArmPivot.position.set(0.26, 1.07, 0);
  bodyGroup.add(rightArmPivot);

  const rightArm = new Mesh(new CapsuleGeometry(0.052, 0.28, 4, 8), skinMat);
  rightArm.position.set(0, -0.15, 0.11);
  rightArm.rotation.x = -0.6;
  rightArm.castShadow = true;
  rightArmPivot.add(rightArm);

  const pala = buildPadelPala(team);
  pala.position.set(0, -0.34, 0.25);
  pala.rotation.x = Math.PI * 0.42;
  rightArmPivot.add(pala);

  root.rotation.y = team === 0 ? Math.PI : 0;
  let runPhase = playerIndex * 1.4;

  function update(playerState, dt) {
    root.position.set(playerState.pos.x, 0, playerState.pos.z);
    const speed = Math.hypot(playerState.vel.x, playerState.vel.z);

    root.rotation.y = playerState.team === 0 ? Math.PI : 0;

    bodyGroup.position.y = 0;
    bodyGroup.rotation.set(0, 0, 0);
    rightArmPivot.rotation.set(0, 0, 0);
    leftArmPivot.rotation.set(0, 0, 0);
    leftLeg.rotation.x = 0;
    rightLeg.rotation.x = 0;

    const st = playerState.animState;
    const p = 1 - Math.min(1, playerState.animTimer / 0.36);

    if (st === 'run' || speed > 0.6) {
      runPhase += dt * Math.max(7, speed * 2.4);
      const stride = Math.sin(runPhase) * 0.55;
      leftLeg.rotation.x = stride;
      rightLeg.rotation.x = -stride;
      bodyGroup.position.y = Math.abs(Math.cos(runPhase)) * 0.05;
      rightArmPivot.rotation.x = -0.25 + stride * 0.2;
      leftArmPivot.rotation.x = -stride * 0.3;
    } else if (st === 'forehand') {
      const swing = Math.sin(p * Math.PI);
      bodyGroup.rotation.y = -0.45 + swing * 0.95;
      rightArmPivot.rotation.set(-0.6 - swing * 0.9, -0.4 + swing * 1.35, -0.4);
    } else if (st === 'backhand') {
      const swing = Math.sin(p * Math.PI);
      bodyGroup.rotation.y = 0.55 - swing * 1.05;
      rightArmPivot.rotation.set(-0.5 - swing * 0.8, 0.85 - swing * 1.4, 0.35);
    } else if (st === 'serve') {
      const swing = Math.sin(p * Math.PI);
      bodyGroup.rotation.x = 0.14;
      rightArmPivot.rotation.set(0.45 - swing * 1.55, 0, -0.15);
    } else if (st === 'lob') {
      const swing = Math.sin(p * Math.PI);
      rightArmPivot.rotation.set(0.5 - swing * 1.9, 0.15, -0.2);
      bodyGroup.position.y = swing * 0.06;
    } else if (st === 'smash') {
      const swing = Math.sin(p * Math.PI);
      bodyGroup.position.y = swing * 0.28;
      rightArmPivot.rotation.set(-2.5 + swing * 2.2, 0.15, 0.1);
    } else if (st === 'celebrate') {
      runPhase += dt * 11;
      bodyGroup.position.y = Math.abs(Math.sin(runPhase)) * 0.22;
      rightArmPivot.rotation.set(-2.6, 0, -0.35);
      leftArmPivot.rotation.set(-2.6, 0, 0.35);
    } else if (st === 'disappointed') {
      bodyGroup.rotation.x = 0.24;
      rightArmPivot.rotation.x = 0.2;
      leftArmPivot.rotation.x = 0.2;
    } else {
      runPhase += dt * 3.0;
      bodyGroup.position.y = Math.sin(runPhase) * 0.015;
      bodyGroup.rotation.x = 0.08;
      rightArmPivot.rotation.set(-0.45, 0.3, -0.15);
    }
  }

  return { root, update };
}

function buildPadelPala(team) {
  const g = new Group();
  const handleMat = new MeshLambertMaterial({ color: '#111827' });
  const palaTex = createPalaFaceTexture(team === 0 ? BRAND.primaryColor : BRAND.secondaryColor);
  const faceMat = new MeshLambertMaterial({ map: palaTex });

  const handle = new Mesh(new CylinderGeometry(0.02, 0.022, 0.16, 8), handleMat);
  handle.position.y = 0.08;
  g.add(handle);

  const head = new Mesh(new CylinderGeometry(0.145, 0.145, 0.032, 16), faceMat);
  head.rotation.x = Math.PI / 2;
  head.scale.set(0.92, 1, 1.15);
  head.position.y = 0.29;
  head.castShadow = true;
  g.add(head);

  return g;
}

function createPalaFaceTexture(accentHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 128, 128);

  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 48, 128, 32);

  ctx.fillStyle = '#e2e8f0';
  for (let gx = 28; gx <= 100; gx += 18) {
    for (let gy = 28; gy <= 100; gy += 18) {
      if (Math.hypot(gx - 64, gy - 64) < 48) {
        ctx.beginPath();
        ctx.arc(gx, gy, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}
