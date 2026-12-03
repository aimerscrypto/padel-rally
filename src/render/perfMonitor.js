/**
 * Rolling frame-time monitor with dynamic resolution scaling
 * targeting locked 60 fps on mid-range and low-end mobile GPUs (Poco C75 class).
 */
export function createPerfMonitor(renderer) {
  const maxDpr = Math.min(window.devicePixelRatio || 1, 2);
  let currentScale = maxDpr;
  let accumMs = 0;
  let frames = 0;

  renderer.setPixelRatio(currentScale);

  return {
    recordFrame(dtSeconds) {
      accumMs += dtSeconds * 1000;
      frames++;
      if (frames >= 30) {
        const avgMs = accumMs / frames;
        accumMs = 0;
        frames = 0;

        if (avgMs > 20.5 && currentScale > 0.85) {
          currentScale = Math.max(0.85, currentScale - 0.15);
          renderer.setPixelRatio(currentScale);
        } else if (avgMs < 13.5 && currentScale < maxDpr) {
          currentScale = Math.min(maxDpr, currentScale + 0.1);
          renderer.setPixelRatio(currentScale);
        }
      }
    },
    getScale() {
      return currentScale;
    }
  };
}
