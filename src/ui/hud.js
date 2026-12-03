import { BRAND, createBrandLogoCanvas } from '../brand.js';
import { MATCH_MODES, POINT_PHASE } from '../rules/rulesEngine.js';

const HINT_SEEN_KEY = 'padel_rally_hint_seen_v1';

/**
 * Broadcast HUD, Start/Mode menu, Pause & Summary modals, and responsive mobile controls.
 */
export function createHud({ root, sound, controller }) {
  let selectedMode = MATCH_MODES.QUICK;
  let selectedDiff = 'normal';
  let calloutTimer = null;
  let hintTimeout = null;

  root.innerHTML = `
    <div class="hud-top">
      <div class="scoreboard" id="scoreboard">
        <div class="score-team">
          <span class="team-dot p0"></span>
          <span class="team-name" id="lbl-team0">${escapeHtml(BRAND.teamPlayerName)}</span>
          <span class="serve-pip hidden" id="pip-team0"></span>
          <span class="team-pts" id="pts-team0">0</span>
        </div>
        <div class="score-team">
          <span class="team-dot p1"></span>
          <span class="team-name" id="lbl-team1">${escapeHtml(BRAND.teamOpponentName)}</span>
          <span class="serve-pip hidden" id="pip-team1"></span>
          <span class="team-pts" id="pts-team1">0</span>
        </div>
        <div class="serve-badge" id="serve-badge">1ST</div>
      </div>

      <div class="top-controls hud-interactive" data-hud-interactive="true">
        <button class="icon-btn" id="btn-diff" title="Difficulty">Normal</button>
        <button class="icon-btn active" id="btn-ring" title="Toggle timing ring">Ring</button>
        <button class="icon-btn" id="btn-mute" title="Toggle sound">🔊</button>
        <button class="icon-btn" id="btn-restart" title="Restart">↻</button>
        <button class="icon-btn" id="btn-pause" title="Pause">❚❚</button>
      </div>
    </div>

    <div class="hud-center">
      <div class="golden-banner hidden" id="golden-banner">⚡ GOLDEN POINT ⚡</div>
      <div class="callout-banner" id="callout-banner"></div>
      <div class="hint-toast hidden" id="hint-toast">Tap to swing • Hold to lob</div>
    </div>

    <div class="hud-bottom" id="hud-bottom">
      <div class="action-row hud-interactive" data-hud-interactive="true">
        <button class="action-btn primary" id="btn-swing">SWING</button>
        <button class="action-btn secondary" id="btn-lob">LOB</button>
      </div>
    </div>

    <div class="modal-backdrop" id="modal-title" data-hud-interactive="true">
      <div class="modal-card">
        <div class="brand-header">
          <canvas class="brand-logo-preview" id="title-logo-canvas" width="440" height="140"></canvas>
          <h1 class="modal-title">PADEL RALLY 3D</h1>
          <p class="modal-sub">Authentic 2v2 glass-cage padel in your browser</p>
        </div>

        <div class="seg-group-label">Mode</div>
        <div class="seg-row" id="mode-tabs">
          <button class="seg-btn selected" data-mode="quick">Quick Match</button>
          <button class="seg-btn" data-mode="tiebreak">Tie-Break</button>
          <button class="seg-btn" data-mode="rally">Rally Challenge</button>
        </div>

        <div class="seg-group-label">AI Difficulty</div>
        <div class="seg-row" id="diff-tabs">
          <button class="seg-btn" data-diff="easy">Easy</button>
          <button class="seg-btn selected" data-diff="normal">Normal</button>
          <button class="seg-btn" data-diff="hard">Hard</button>
        </div>

        <button class="cta-btn" id="btn-play">PLAY NOW</button>
        <div class="controls-mini">
          <strong>Tap / Click / Space</strong> to swing • <strong>Hold / Right-Click / Shift</strong> to Lob or Smash
        </div>
      </div>
    </div>

    <div class="modal-backdrop hidden" id="modal-pause" data-hud-interactive="true">
      <div class="modal-card">
        <h2 class="modal-title">PAUSED</h2>
        <p class="modal-sub">Take a breather between points</p>
        <button class="cta-btn" id="btn-resume">RESUME</button>
        <button class="cta-btn secondary-cta" id="btn-pause-restart">RESTART MATCH</button>
        <button class="cta-btn secondary-cta" id="btn-pause-menu">MAIN MENU</button>
      </div>
    </div>

    <div class="modal-backdrop hidden" id="modal-over" data-hud-interactive="true">
      <div class="modal-card">
        <h2 class="modal-title" id="over-title">YOU WIN!</h2>
        <p class="modal-sub" id="over-sub">Great padel off the glass</p>
        <div class="stats-grid" id="over-stats"></div>
        <button class="cta-btn" id="btn-play-again">PLAY AGAIN</button>
        <button class="cta-btn secondary-cta" id="btn-over-menu">CHANGE MODE</button>
      </div>
    </div>
  `;

  // Render brand badge onto title canvas
  const titleLogo = root.querySelector('#title-logo-canvas');
  const logoBadge = createBrandLogoCanvas(440, 140, 'badge');
  titleLogo.getContext('2d').drawImage(logoBadge, 0, 0);

  const elScoreTeam0 = root.querySelector('#lbl-team0');
  const elScoreTeam1 = root.querySelector('#lbl-team1');
  const elPts0 = root.querySelector('#pts-team0');
  const elPts1 = root.querySelector('#pts-team1');
  const elPip0 = root.querySelector('#pip-team0');
  const elPip1 = root.querySelector('#pip-team1');
  const elServeBadge = root.querySelector('#serve-badge');
  const elGolden = root.querySelector('#golden-banner');
  const elCallout = root.querySelector('#callout-banner');
  const elHint = root.querySelector('#hint-toast');
  const elBottom = root.querySelector('#hud-bottom');
  const elBtnSwing = root.querySelector('#btn-swing');
  const elBtnLob = root.querySelector('#btn-lob');
  const elBtnDiff = root.querySelector('#btn-diff');
  const elBtnRing = root.querySelector('#btn-ring');
  const elBtnMute = root.querySelector('#btn-mute');

  const modalTitle = root.querySelector('#modal-title');
  const modalPause = root.querySelector('#modal-pause');
  const modalOver = root.querySelector('#modal-over');
  const overTitle = root.querySelector('#over-title');
  const overSub = root.querySelector('#over-sub');
  const overStats = root.querySelector('#over-stats');

  // Wire Mode & Difficulty selectors
  root.querySelectorAll('#mode-tabs .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedMode = btn.dataset.mode;
      root.querySelectorAll('#mode-tabs .seg-btn').forEach((b) => b.classList.toggle('selected', b === btn));
    });
  });

  root.querySelectorAll('#diff-tabs .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedDiff = btn.dataset.diff;
      root.querySelectorAll('#diff-tabs .seg-btn').forEach((b) => b.classList.toggle('selected', b === btn));
      controller.setDifficulty(selectedDiff);
    });
  });

  root.querySelector('#btn-play').addEventListener('click', () => {
    sound?.unlock();
    controller.startMatch(selectedMode, selectedDiff);
    maybeShowFirstPlayHint();
  });

  root.querySelector('#btn-resume').addEventListener('click', () => controller.setPaused(false));
  root.querySelector('#btn-pause-restart').addEventListener('click', () => {
    controller.startMatch(selectedMode, selectedDiff);
  });
  root.querySelector('#btn-pause-menu').addEventListener('click', () => controller.startAttractMode());
  root.querySelector('#btn-play-again').addEventListener('click', () => {
    controller.startMatch(selectedMode, selectedDiff);
  });
  root.querySelector('#btn-over-menu').addEventListener('click', () => controller.startAttractMode());

  // Top utility controls
  elBtnMute.addEventListener('click', () => {
    sound?.toggleMute();
    updateMuteIcon();
  });

  elBtnRing.addEventListener('click', () => {
    const next = !elBtnRing.classList.contains('active');
    controller.setTimingRingEnabled(next);
  });

  elBtnDiff.addEventListener('click', () => {
    const order = ['easy', 'normal', 'hard'];
    const idx = (order.indexOf(selectedDiff) + 1) % order.length;
    selectedDiff = order[idx];
    controller.setDifficulty(selectedDiff);
    root.querySelectorAll('#diff-tabs .seg-btn').forEach((b) =>
      b.classList.toggle('selected', b.dataset.diff === selectedDiff)
    );
  });

  root.querySelector('#btn-restart').addEventListener('click', () => {
    controller.startMatch(selectedMode, selectedDiff);
  });
  root.querySelector('#btn-pause').addEventListener('click', () => controller.togglePause());

  // Instant thumb buttons on pointerdown (no hold delay!)
  elBtnSwing.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    controller.handlePrimaryAction();
  });
  elBtnLob.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    controller.handleSecondaryAction();
  });

  function updateMuteIcon() {
    const muted = sound?.isMuted();
    elBtnMute.textContent = muted ? '🔇' : '🔊';
    elBtnMute.classList.toggle('active', !muted);
  }
  updateMuteIcon();

  function maybeShowFirstPlayHint() {
    let seen = false;
    try {
      seen = localStorage.getItem(HINT_SEEN_KEY) === '1';
      if (!seen) {
        localStorage.setItem(HINT_SEEN_KEY, '1');
      }
    } catch {
      seen = false;
    }
    if (seen) return;

    elHint.classList.remove('hidden');
    clearTimeout(hintTimeout);
    hintTimeout = setTimeout(() => {
      elHint.classList.add('hidden');
    }, 3200);
  }

  function showCallout(text, kind = 'info', durationSec = 1.3) {
    elCallout.textContent = text;
    elCallout.className = `callout-banner ${kind} show`;
    clearTimeout(calloutTimer);
    calloutTimer = setTimeout(() => {
      elCallout.classList.remove('show');
    }, durationSec * 1000);
  }

  function update(data) {
    const { appState, mode, difficulty, timingRingEnabled, snap, bestRally, stats, timing } = data;

    // Scoreboard labels & values
    if (mode === MATCH_MODES.RALLY) {
      elScoreTeam0.textContent = 'RALLY';
      elScoreTeam1.textContent = 'BEST';
      elPts0.textContent = String(snap.rallyShots);
      elPts1.textContent = String(bestRally);
      elServeBadge.textContent = 'ENDLESS';
    } else {
      elScoreTeam0.textContent = BRAND.teamPlayerName;
      elScoreTeam1.textContent = BRAND.teamOpponentName;
      elPts0.textContent = snap.scoreDisplay.p0;
      elPts1.textContent = snap.scoreDisplay.p1;
      elServeBadge.textContent = snap.serveNumber === 1 ? '1ST SERVE' : '2ND SERVE';
    }

    elPip0.classList.toggle('hidden', snap.serverTeam !== 0 || mode === MATCH_MODES.RALLY);
    elPip1.classList.toggle('hidden', snap.serverTeam !== 1 || mode === MATCH_MODES.RALLY);

    elGolden.classList.toggle('hidden', !snap.isGoldenPoint || appState === 'TITLE');

    elBtnDiff.textContent = difficulty.charAt(0).toUpperCase() + difficulty.slice(1);
    elBtnRing.classList.toggle('active', timingRingEnabled);

    // Modals
    modalTitle.classList.toggle('hidden', appState !== 'TITLE');
    modalPause.classList.toggle('hidden', appState !== 'PAUSED');
    modalOver.classList.toggle('hidden', appState !== 'MATCH_OVER');

    if (appState === 'MATCH_OVER') {
      const won = snap.winnerTeam === 0;
      overTitle.textContent = won ? 'VICTORY!' : 'MATCH OVER';
      overSub.textContent = won
        ? 'Clinical padel off the glass!'
        : 'Opponents edged this one — rematch?';
      overStats.innerHTML = `
        <div class="stat-box"><div class="stat-val">${stats.perfectHits}</div><div class="stat-lbl">Perfect Hits</div></div>
        <div class="stat-box"><div class="stat-val">${stats.glassRebounds}</div><div class="stat-lbl">Glass Rebounds</div></div>
        <div class="stat-box"><div class="stat-val">${stats.smashes}</div><div class="stat-lbl">Smashes</div></div>
        <div class="stat-box"><div class="stat-val">${stats.longestRally}</div><div class="stat-lbl">Longest Rally</div></div>
      `;
    }

    // Bottom action controls visibility & context
    const showControls = appState === 'PLAYING';
    elBottom.classList.toggle('hidden', !showControls);

    const isServeReady = snap.serverTeam === 0 && snap.serverPlayerIndex === 0 && snap.phase === POINT_PHASE.SERVE_READY;
    const isServeBounced = snap.serverTeam === 0 && snap.serverPlayerIndex === 0 && snap.phase === POINT_PHASE.SERVE_BOUNCED;
    elBtnSwing.classList.toggle('serve-cue', isServeReady || isServeBounced);
    if (isServeReady) {
      elBtnSwing.textContent = 'TAP TO BOUNCE';
    } else if (isServeBounced) {
      elBtnSwing.textContent = 'TAP TO SERVE';
    } else {
      elBtnSwing.textContent = 'SWING';
    }

    const canSmash = Boolean(timing?.canSmash);
    elBtnLob.textContent = canSmash ? 'SMASH!' : 'LOB';
    elBtnLob.classList.toggle('smash-ready', canSmash);
  }

  return { update, showCallout };
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}
