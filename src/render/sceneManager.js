import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  PCFSoftShadowMap,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer
} from 'three';
import { createCourtMesh } from './courtMesh.js';
import { createPlayerRig } from './playerMesh.js';
import { createEffectsSystem } from './effects.js';
import { createCameraRig } from './cameraRig.js';
import { createPerfMonitor } from './perfMonitor.js';

/**
 * Owns the Three.js WebGLRenderer, scene lighting (1 shadow-casting sun + hemi light),
 * court mesh, 4 low-poly players, ball/VFX, camera rig, and resize/orientation handling.
 */
export function createSceneManager({ canvas, externalLogoImg = null, preserveDrawingBuffer = false }) {
  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer
  });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;

  const scene = new Scene();
  scene.background = new Color(0xdbeafe);
  scene.fog = new Fog(0xdbeafe, 32, 78);

  const camera = new PerspectiveCamera(45, 16 / 9, 0.2, 130);

  // Bright, sunny broadcast lighting (only 1 cheap shadow-casting directional light)
  const hemi = new HemisphereLight(0xffffff, 0x3b6fa0, 0.82);
  scene.add(hemi);

  const sun = new DirectionalLight(0xfffbeb, 1.35);
  sun.position.set(11, 18, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 48;
  sun.shadow.camera.left = -12;
  sun.shadow.camera.right = 12;
  sun.shadow.camera.top = 14;
  sun.shadow.camera.bottom = -14;
  sun.shadow.bias = -0.0008;
  scene.add(sun);

  const courtGroup = createCourtMesh(externalLogoImg);
  scene.add(courtGroup);

  const playerRigs = [
    createPlayerRig(0, 0, true),
    createPlayerRig(1, 0, false),
    createPlayerRig(2, 1, false),
    createPlayerRig(3, 1, false)
  ];
  for (const rig of playerRigs) {
    scene.add(rig.root);
  }

  const effects = createEffectsSystem(scene);
  const cameraRig = createCameraRig(camera);
  const perfMonitor = createPerfMonitor(renderer);

  let aspect = 16 / 9;

  function resize() {
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    aspect = w / Math.max(1, h);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', resize);

  function renderFrame({ ball, players, appState, timingInfo, dt }) {
    perfMonitor.recordFrame(dt);
    for (let i = 0; i < playerRigs.length; i++) {
      playerRigs[i].update(players[i], dt);
    }
    cameraRig.update(ball, appState, aspect, dt);
    effects.update(ball, timingInfo, camera, dt);
    renderer.render(scene, camera);
  }

  return {
    renderFrame,
    triggerEffect: effects.triggerEffect,
    triggerCameraPunch: cameraRig.triggerPunch,
    resize,
    destroy() {
      window.removeEventListener('resize', resize);
      window.removeEventListener('orientationchange', resize);
      renderer.dispose();
    }
  };
}
