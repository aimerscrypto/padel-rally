/**
 * Unified input manager for desktop (mouse + keyboard) and mobile touch.
 * - Short tap / left-click / Space -> primary swing (or serve bounce/hit)
 * - Hold (>= 180 ms) / right-click / Shift -> lob / overhead smash
 * - Dedicated HUD buttons fire immediately on pointerdown without hold delay.
 */
export function createInputManager({ canvas, onPrimary, onSecondary, onPauseToggle }) {
  let pointerDownTime = 0;
  let activePointerId = null;
  let holdTimer = null;
  let holdFired = false;

  const HOLD_THRESHOLD_MS = 180;

  function clearHold() {
    if (holdTimer !== null) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
  }

  function isHudControl(target) {
    return Boolean(target && target.closest && target.closest('[data-hud-interactive="true"]'));
  }

  function handlePointerDown(e) {
    if (isHudControl(e.target)) return;
    if (e.button === 2) {
      e.preventDefault();
      onSecondary();
      return;
    }
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    activePointerId = e.pointerId;
    pointerDownTime = performance.now();
    holdFired = false;
    clearHold();

    holdTimer = setTimeout(() => {
      holdFired = true;
      onSecondary();
    }, HOLD_THRESHOLD_MS);
  }

  function handlePointerUp(e) {
    if (e.pointerId !== activePointerId) return;
    activePointerId = null;
    clearHold();
    if (!holdFired && !isHudControl(e.target)) {
      const elapsed = performance.now() - pointerDownTime;
      if (elapsed < HOLD_THRESHOLD_MS) {
        onPrimary();
      }
    }
    holdFired = false;
  }

  function handlePointerCancel(e) {
    if (e.pointerId !== activePointerId) return;
    activePointerId = null;
    clearHold();
    holdFired = false;
  }

  function handleContextMenu(e) {
    if (!isHudControl(e.target)) {
      e.preventDefault();
    }
  }

  function handleKeyDown(e) {
    if (e.repeat) return;
    if (e.code === 'Space') {
      e.preventDefault();
      onPrimary();
    } else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyL') {
      e.preventDefault();
      onSecondary();
    } else if (e.code === 'Escape' || e.code === 'KeyP') {
      onPauseToggle();
    }
  }

  const targetEl = canvas.parentElement || canvas;
  targetEl.addEventListener('pointerdown', handlePointerDown);
  window.addEventListener('pointerup', handlePointerUp);
  window.addEventListener('pointercancel', handlePointerCancel);
  targetEl.addEventListener('contextmenu', handleContextMenu);
  window.addEventListener('keydown', handleKeyDown);

  return {
    destroy() {
      clearHold();
      targetEl.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      targetEl.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('keydown', handleKeyDown);
    }
  };
}
