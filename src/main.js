import './ui/styles.css';
import { applyBrandCssVars, loadExternalBrandLogo } from './brand.js';
import { createSoundEngine } from './audio/soundEngine.js';
import { createGameController } from './game/gameController.js';
import { createSceneManager } from './render/sceneManager.js';
import { createHud } from './ui/hud.js';
import { createInputManager } from './input/inputManager.js';

async function boot() {
  applyBrandCssVars();

  const canvas = document.getElementById('game-canvas');
  const hudRoot = document.getElementById('hud-root');

  const sound = createSoundEngine();
  const externalLogoImg = await loadExternalBrandLogo();
  const captureMode = new URLSearchParams(window.location.search).get('capture') === '1';

  const scene = createSceneManager({
    canvas,
    externalLogoImg,
    preserveDrawingBuffer: captureMode
  });

  let hud = null;
  let lastTiming = null;

  const controller = createGameController({
    sound,
    onHudUpdate: (data) => {
      lastTiming = data.timing;
      hud?.update(data);
    },
    onCallout: (text, kind, dur) => {
      hud?.showCallout(text, kind, dur);
    },
    onEffect: (type, payload) => {
      scene.triggerEffect(type, payload);
      if (type === 'HIT' && (payload.isPerfect || payload.shotType === 'SMASH')) {
        scene.triggerCameraPunch(payload.shotType === 'SMASH' ? 0.35 : 0.18);
      }
    }
  });

  hud = createHud({ root: hudRoot, sound, controller });
  // Push initial state immediately so UI renders cleanly on frame 1
  controller.startAttractMode();

  createInputManager({
    canvas,
    onPrimary: () => controller.handlePrimaryAction(),
    onSecondary: () => controller.handleSecondaryAction(),
    onPauseToggle: () => controller.togglePause()
  });

  // Pause automatically on tab switch
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      controller.setPaused(true);
    }
  });

  let manualClock = false;

  // Expose controlled inspection / Playwright verification API
  window.__PADEL__ = {
    getState: () => controller.getState(),
    startMode: (mode, diff) => controller.startMatch(mode, diff),
    setDemoAutopilot: (val) => controller.setDemoAutopilot(val),
    triggerScenario: (name) => controller.triggerScenario(name),
    setManualClock: (val) => {
      manualClock = Boolean(val);
    },
    stepFrame: (dt = 1 / 30) => {
      controller.update(dt);
      const snap = controller.getState();
      scene.renderFrame({
        ball: controller.ball,
        players: controller.players,
        appState: snap.appState,
        timingInfo: lastTiming,
        dt
      });
    }
  };

  let lastTime = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    if (!manualClock) {
      controller.update(dt);
      const snap = controller.getState();
      scene.renderFrame({
        ball: controller.ball,
        players: controller.players,
        appState: snap.appState,
        timingInfo: lastTiming,
        dt
      });
    }

    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

boot();
