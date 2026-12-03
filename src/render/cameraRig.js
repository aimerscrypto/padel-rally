import { Vector3 } from 'three';

/**
 * Elevated broadcast camera behind Team 0 (+Z) clearing the near back-wall frame,
 * with responsive portrait/landscape framing and gentle ball follow.
 */
export function createCameraRig(camera) {
  const currentPos = new Vector3(0, 8.4, 14.8);
  const currentLook = new Vector3(0, 0.72, -1.6);
  const targetPos = new Vector3();
  const targetLook = new Vector3();

  let punchTimer = 0;
  let shakeAmp = 0;

  function triggerPunch(strength = 0.25) {
    punchTimer = 0.25;
    shakeAmp = strength;
  }

  function update(ballState, appState, aspect, dt) {
    const isPortrait = aspect < 0.95;

    const baseY = isPortrait ? 10.6 : 8.4;
    const baseZ = isPortrait ? 17.6 : 14.8;
    const baseFov = isPortrait ? 50 : 44;

    if (Math.abs(camera.fov - baseFov) > 0.2) {
      camera.fov += (baseFov - camera.fov) * Math.min(1, dt * 6);
      camera.updateProjectionMatrix();
    }

    const followX = ballState.pos.x * (isPortrait ? 0.16 : 0.24);
    const followZ = Math.max(-2.0, Math.min(1.5, ballState.pos.z * 0.10));

    if (appState === 'TITLE') {
      const t = performance.now() * 0.00035;
      targetPos.set(Math.sin(t) * 1.4, baseY + 0.3, baseZ + 0.4);
      targetLook.set(0, 0.8, -1.4);
    } else if (isPortrait) {
      targetPos.set(followX, baseY, baseZ + followZ);
      targetLook.set(ballState.pos.x * 0.16, 0.65, -0.8 + ballState.pos.z * 0.10);
    } else {
      targetPos.set(followX, baseY, baseZ + followZ);
      targetLook.set(ballState.pos.x * 0.24, 0.72, -1.6 + ballState.pos.z * 0.12);
    }

    const lerp = Math.min(1, dt * 4.5);
    currentPos.lerp(targetPos, lerp);
    currentLook.lerp(targetLook, lerp);

    camera.position.copy(currentPos);
    if (punchTimer > 0) {
      punchTimer = Math.max(0, punchTimer - dt);
      const decay = punchTimer / 0.25;
      camera.position.x += (Math.random() - 0.5) * shakeAmp * decay;
      camera.position.y += (Math.random() - 0.5) * shakeAmp * decay;
    }

    camera.lookAt(currentLook);
  }

  return { update, triggerPunch };
}
