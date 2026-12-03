import { COURT, SURFACE, sideOfZ } from '../physics/court.js';
import { createRng } from '../physics/rng.js';
import {
  FIXED_DT,
  cloneBallState,
  createBallState,
  predictTrajectory,
  stepBall
} from '../physics/ballPhysics.js';
import {
  solveBallisticShot,
  solveBackWallBoast,
  solvePorTresSmash
} from '../physics/trajectory.js';
import { MATCH_MODES, POINT_PHASE, createRulesEngine } from '../rules/rulesEngine.js';
import {
  DIFFICULTY_PRESETS,
  buildAIServeShot,
  createPlayers,
  findBestIntercept,
  snapPlayersToServe,
  updateDoublesAI
} from '../ai/padelAI.js';

const BEST_RALLY_KEY = 'padel_rally_best_v1';

export function createGameController({ sound, onHudUpdate, onCallout, onEffect }) {
  const rng = createRng(20260405);
  const ball = createBallState();
  const players = createPlayers();

  let appState = 'TITLE'; // TITLE | PLAYING | PAUSED | MATCH_OVER
  let mode = MATCH_MODES.QUICK;
  let difficulty = 'normal';
  let demoAutopilot = true; // AI plays background rally on Title screen
  let timingRingEnabled = true;

  let hitStopTimer = 0;
  let slowMoTimer = 0;
  let pointResetTimer = 0;
  let aiServeTimer = 0;
  let serveBounceSubTimer = 0;
  let pendingServeStrike = false;
  let physicsAccum = 0;
  let predCache = null;
  let predTimer = 0;

  let stats = createEmptyStats();

  const rules = createRulesEngine({
    mode,
    onEvent: handleRuleEvent
  });

  // Restore saved Rally Challenge best score safely
  let savedBestRally = loadBestRally();

  function loadBestRally() {
    try {
      const v = Number(localStorage.getItem(BEST_RALLY_KEY) || 0);
      return Number.isFinite(v) ? v : 0;
    } catch {
      return 0;
    }
  }

  function saveBestRally(val) {
    try {
      localStorage.setItem(BEST_RALLY_KEY, String(val));
    } catch {
      // Ignore in sandboxed iframe
    }
  }

  function createEmptyStats() {
    return {
      winners: 0,
      perfectHits: 0,
      glassRebounds: 0,
      lobs: 0,
      smashes: 0,
      porTres: 0,
      boasts: 0,
      longestRally: 0
    };
  }

  function handleRuleEvent(ev) {
    const snap = ev.snapshot;
    if (ev.rallyShots && ev.rallyShots > stats.longestRally) {
      stats.longestRally = ev.rallyShots;
    }
    if (snap.bestRally > savedBestRally) {
      savedBestRally = snap.bestRally;
      saveBestRally(savedBestRally);
    }

    switch (ev.type) {
      case 'POINT_READY':
        resetBallForServe(snap);
        aiServeTimer = 0;
        serveBounceSubTimer = 0;
        pendingServeStrike = false;
        predCache = null;
        for (const p of players) {
          if (p.animState === 'celebrate' || p.animState === 'disappointed') {
            p.animState = 'ready';
            p.animTimer = 0;
          }
        }
        break;

      case 'GOLDEN_POINT':
        sound?.playGoldenPointSting();
        slowMoTimer = 0.45;
        break;

      case 'NET_CLIP':
        sound?.playNetClip();
        onEffect?.('NET_CLIP', ev);
        break;

      case 'GLASS_REBOUND':
        stats.glassRebounds++;
        if (!ev.fromServe) {
          onCallout?.('OFF THE GLASS!', 'glass', 1.0);
        }
        break;

      case 'OWN_GLASS_BOAST':
        stats.boasts++;
        sound?.playGlassHit(7);
        onCallout?.('BACK-WALL BOAST!', 'perfect', 1.45);
        slowMoTimer = 0.35;
        break;

      case 'SERVE_LET':
        sound?.playNetClip();
        onCallout?.('LET — REPLAY SERVE', 'info', 1.4);
        pointResetTimer = 1.05;
        break;

      case 'SERVE_FAULT':
        sound?.playFaultTone();
        if (ev.reason === 'SERVE_MESH_FAULT') {
          onCallout?.(ev.doubleFault ? 'DOUBLE FAULT — HIT MESH!' : 'FAULT — HIT MESH!', 'fault', 1.5);
        } else if (ev.reason === 'SERVE_NET') {
          onCallout?.(ev.doubleFault ? 'DOUBLE FAULT — NET!' : 'FAULT — NET', 'fault', 1.3);
        } else {
          onCallout?.(ev.doubleFault ? 'DOUBLE FAULT!' : 'FAULT — OUT', 'fault', 1.3);
        }
        if (!ev.doubleFault) {
          pointResetTimer = 1.15;
        }
        break;

      case 'POINT_WON': {
        const wonByPlayer = ev.winnerTeam === 0;
        if (wonByPlayer) stats.winners++;
        if (ev.reason === 'POR_TRES') {
          stats.porTres++;
          sound?.playPorTresFanfare();
          onCallout?.('POR TRES!! OUT OF COURT!', 'gold', 2.1);
          slowMoTimer = 0.65;
        } else if (ev.reason === 'POR_CUATRO') {
          sound?.playPorTresFanfare();
          onCallout?.('POR CUATRO!!', 'gold', 2.0);
          slowMoTimer = 0.60;
        } else {
          sound?.playPointChime(wonByPlayer);
          const msg = formatPointReason(ev.reason, wonByPlayer);
          if (msg) onCallout?.(msg, wonByPlayer ? 'good' : 'fault', 1.5);
          if (snap.isGoldenPoint) {
            slowMoTimer = 0.50;
          }
        }

        // Player celebration / disappointment
        for (const p of players) {
          p.animState = p.team === ev.winnerTeam ? 'celebrate' : 'disappointed';
          p.animTimer = 1.45;
        }

        if (!ev.matchOver) {
          pointResetTimer = 1.65;
        }
        break;
      }

      case 'MATCH_OVER':
        if (appState === 'TITLE') {
          // Loop background attract match seamlessly
          pointResetTimer = 1.8;
        } else {
          appState = 'MATCH_OVER';
        }
        break;
    }

    pushHud();
  }

  function formatPointReason(reason, wonByPlayer) {
    switch (reason) {
      case 'WALL_BEFORE_BOUNCE':
        return wonByPlayer ? 'OPPONENT OUT — WALL FIRST!' : 'OUT — WALL BEFORE BOUNCE!';
      case 'OUT_DIRECT':
        return wonByPlayer ? 'OPPONENT OUT!' : 'OUT!';
      case 'ILLEGAL_SERVE_VOLLEY':
        return 'FAULT — NO VOLLEY ON SERVE RETURN!';
      case 'DOUBLE_BOUNCE':
        return wonByPlayer ? 'WINNER — DOUBLE BOUNCE!' : 'DOUBLE BOUNCE';
      case 'OWN_MESH_FAULT':
        return 'FAULT — OWN MESH!';
      case 'NET_FAULT':
        return wonByPlayer ? 'OPPONENT IN NET!' : 'NET!';
      case 'ACE':
        return wonByPlayer ? 'ACE!' : 'ACE';
      case 'DOUBLE_FAULT':
        return 'DOUBLE FAULT!';
      default:
        return wonByPlayer ? 'POINT!' : null;
    }
  }

  function resetBallForServe(snap) {
    snapPlayersToServe(players, snap);
    const { serverSide, serverPlayerIndex } = snap;
    const server = players[serverPlayerIndex];
    const sx = server.pos.x;
    const sz = server.pos.z;

    ball.active = false;
    ball.outsideCourt = false;
    ball.pos.x = sx + (serverSide === 0 ? -0.18 : 0.18);
    ball.pos.y = 1.02;
    ball.pos.z = sz + (serverSide === 0 ? -0.35 : 0.35);
    ball.vel.x = 0;
    ball.vel.y = 0;
    ball.vel.z = 0;
    ball.spin.x = 0;
    ball.spin.y = 0;
    ball.spin.z = 0;
    ball.topspinFactor = 0;
    ball.age = 0;
  }

  function startMatch(selectedMode = mode, selectedDiff = difficulty) {
    mode = selectedMode;
    difficulty = selectedDiff;
    demoAutopilot = false;
    appState = 'PLAYING';
    stats = createEmptyStats();
    hitStopTimer = 0;
    slowMoTimer = 0;
    pointResetTimer = 0;
    rules.resetMatch(mode);
    pushHud();
  }

  function startAttractMode() {
    appState = 'TITLE';
    demoAutopilot = true;
    rules.resetMatch(MATCH_MODES.QUICK);
    pushHud();
  }

  function setDifficulty(newDiff) {
    if (DIFFICULTY_PRESETS[newDiff]) {
      difficulty = newDiff;
      pushHud();
    }
  }

  function togglePause() {
    if (appState === 'PLAYING') {
      appState = 'PAUSED';
      pushHud();
    } else if (appState === 'PAUSED') {
      appState = 'PLAYING';
      pushHud();
    }
  }

  function setPaused(val) {
    if (val && appState === 'PLAYING') {
      appState = 'PAUSED';
      pushHud();
    } else if (!val && appState === 'PAUSED') {
      appState = 'PLAYING';
      pushHud();
    }
  }

  function setTimingRingEnabled(val) {
    timingRingEnabled = Boolean(val);
    pushHud();
  }

  function isHumanServeTurn(snap) {
    return (
      !demoAutopilot &&
      snap.serverTeam === 0 &&
      snap.serverPlayerIndex === 0 &&
      (snap.phase === POINT_PHASE.SERVE_READY || snap.phase === POINT_PHASE.SERVE_BOUNCED)
    );
  }

  /**
   * Tap / Click / Space input
   */
  function handlePrimaryAction() {
    sound?.unlock();
    if (appState !== 'PLAYING' || demoAutopilot) return;
    const snap = rules.getSnapshot();

    if (isHumanServeTurn(snap)) {
      handleHumanServeInput(snap);
      return;
    }

    handleHumanRallyInput(snap, 'PRIMARY');
  }

  /**
   * Hold / Right-click / Shift / Secondary button input (Lob or Overhead Smash)
   */
  function handleSecondaryAction() {
    sound?.unlock();
    if (appState !== 'PLAYING' || demoAutopilot) return;
    const snap = rules.getSnapshot();

    if (isHumanServeTurn(snap)) {
      handleHumanServeInput(snap);
      return;
    }

    handleHumanRallyInput(snap, 'SECONDARY');
  }

  function handleHumanServeInput(snap) {
    const p0 = players[0];
    if (snap.phase === POINT_PHASE.SERVE_READY) {
      rules.notifyServeBounce();
      ball.active = true;
      ball.outsideCourt = false;
      ball.pos.x = p0.pos.x - 0.16;
      ball.pos.y = 0.96;
      ball.pos.z = p0.pos.z - 0.32;
      ball.vel.x = 0;
      ball.vel.y = -1.75;
      ball.vel.z = 0;
      serveBounceSubTimer = 0;
      pendingServeStrike = false;
      pushHud();
      return;
    }

    if (snap.phase === POINT_PHASE.SERVE_BOUNCED) {
      // If ball hasn't bounced off floor yet, buffer strike cleanly right after bounce
      if (serveBounceSubTimer < 0.25 && ball.vel.y < 0 && ball.pos.y > 0.14) {
        pendingServeStrike = true;
        return;
      }
      executeHumanServeStrike(snap);
    }
  }

  function executeHumanServeStrike(snap) {
    const p0 = players[0];
    pendingServeStrike = false;
    const strikePos = {
      x: ball.pos.x,
      y: Math.min(1.02, Math.max(0.45, ball.pos.y)),
      z: Math.max(COURT.SERVICE_Z + 0.15, p0.pos.z - 0.25)
    };
    const res = rules.notifyServeHit(0, strikePos);
    if (!res.ok) return;

    const { targetXSign, serveNumber } = snap;
    // Slight angle variation based on ball height at strike
    const heightNorm = Math.max(-1, Math.min(1, (ball.pos.y - 0.72) / 0.28));
    const tx = targetXSign * (2.55 + heightNorm * 0.95);
    const tz = -(5.35 + (serveNumber === 1 ? 0.65 : -0.25));
    const solved = solveBallisticShot(strikePos, { x: tx, y: 0.04, z: tz }, {
      flightTime: serveNumber === 1 ? 0.72 : 0.84,
      topspin: -0.22,
      sidespin: 0.25,
      minNetClearance: serveNumber === 1 ? 0.16 : 0.26
    });

    ball.pos.x = strikePos.x;
    ball.pos.y = strikePos.y;
    ball.pos.z = strikePos.z;
    ball.vel = solved.vel;
    ball.spin = solved.spin;
    ball.topspinFactor = solved.topspinFactor;
    ball.active = true;
    ball.outsideCourt = false;
    predCache = null;

    p0.animState = 'serve';
    p0.animTimer = 0.36;
    p0.swingCooldown = 0.4;
    sound?.playHit('DRIVE', false);
    onEffect?.('HIT', { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z, isPerfect: false });
  }

  function computeHumanTimingInfo(snap) {
    const p0 = players[0];
    if (!ball.active || (snap.phase !== POINT_PHASE.RALLY && snap.phase !== POINT_PHASE.SERVE_FLIGHT)) {
      return { visible: false, progress: 0, inSweetSpot: false, canSmash: false, timeToHit: 99 };
    }
    const isIncoming =
      (snap.phase === POINT_PHASE.SERVE_FLIGHT && snap.targetSide === 0) ||
      (snap.phase === POINT_PHASE.RALLY && snap.lastHitterTeam === 1);

    if (!isIncoming) {
      return { visible: false, progress: 0, inSweetSpot: false, canSmash: false, timeToHit: 99 };
    }

    // Cannot volley serve return
    if (snap.phase === POINT_PHASE.SERVE_FLIGHT && snap.bouncesOnOppSide === 0) {
      return { visible: false, progress: 0, inSweetSpot: false, canSmash: false, timeToHit: 99 };
    }

    const dx = p0.pos.x - ball.pos.x;
    const dz = p0.pos.z - ball.pos.z;
    const dist2D = Math.hypot(dx, dz);
    const vHoriz2 = ball.vel.x * ball.vel.x + ball.vel.z * ball.vel.z;
    let timeToHit = 99;
    if (vHoriz2 > 0.25) {
      // Signed time until ball reaches closest approach to P0
      timeToHit = (dx * ball.vel.x + dz * ball.vel.z) / vHoriz2;
    }

    // Fallback to intercept prediction when ball is far
    if (!predCache) {
      predCache = predictTrajectory(ball, 2.2, 1 / 45);
    }
    const intercept = findBestIntercept(ball, predCache, 0, snap);
    const predTime = intercept ? intercept.time : 99;
    if (dist2D > 2.4 && predTime < 90) {
      timeToHit = predTime;
    }

    const preset = DIFFICULTY_PRESETS[difficulty] || DIFFICULTY_PRESETS.normal;
    const visible = timingRingEnabled && timeToHit > -0.15 && timeToHit <= 0.72 && (p0.assignedBall || dist2D < 2.2);
    const progress = Math.max(0, Math.min(1, 1 - timeToHit / 0.65));
    const inSweetSpot = Math.abs(timeToHit) <= preset.perfectWindow * 1.2;
    const canSmash = ball.pos.y >= 1.72 && p0.pos.z <= 5.3;

    return { visible, progress, inSweetSpot, canSmash, timeToHit, dist2D };
  }

  function handleHumanRallyInput(snap, inputKind) {
    const p0 = players[0];
    if (p0.swingCooldown > 0) return;

    const timing = computeHumanTimingInfo(snap);
    const dist2D = Math.hypot(p0.pos.x - ball.pos.x, p0.pos.z - ball.pos.z);

    // Check legal serve return
    if (snap.phase === POINT_PHASE.SERVE_FLIGHT && snap.bouncesOnOppSide === 0) {
      if (dist2D <= 1.7 && sideOfZ(ball.pos.z) === 0) {
        // Trigger illegal serve volley rule cleanly if player recklessly swings before bounce
        p0.animState = 'forehand';
        p0.animTimer = 0.3;
        p0.swingCooldown = 0.35;
        rules.notifyPlayerHit(0, 'VOLLEY');
      }
      return;
    }

    const onPlayerSide = sideOfZ(ball.pos.z) === 0 && ball.pos.z >= 0.45;
    const canReach = onPlayerSide && ball.pos.y <= 2.75 && (dist2D <= 1.75 || (timing.timeToHit >= -0.22 && timing.timeToHit <= 0.16 && dist2D <= 2.35));

    if (!canReach) {
      // Whiff animation + brief cooldown prevents tap spam
      p0.animState = inputKind === 'SECONDARY' ? 'lob' : 'forehand';
      p0.animTimer = 0.25;
      p0.swingCooldown = 0.30;
      return;
    }

    const preset = DIFFICULTY_PRESETS[difficulty] || DIFFICULTY_PRESETS.normal;
    const dtErr = -timing.timeToHit; // negative = early, positive = late
    const isPerfect = Math.abs(dtErr) <= preset.perfectWindow;

    let shotType = 'DRIVE';
    let solved = null;

    if (inputKind === 'SECONDARY') {
      if (ball.pos.y >= 1.72 && p0.pos.z <= 5.3) {
        shotType = 'SMASH';
        stats.smashes++;
        if (isPerfect) {
          // Rare celebrated "Por Tres" smash out of the court!
          const wallSign = p0.pos.x >= 0 ? -1 : 1;
          solved = solvePorTresSmash(
            { x: ball.pos.x, y: Math.max(1.95, ball.pos.y), z: ball.pos.z },
            wallSign,
            -1
          );
        } else {
          const tx = p0.pos.x >= 0 ? -2.8 : 2.8;
          solved = solveBallisticShot(ball.pos, { x: tx, y: 0.08, z: -5.8 }, {
            flightTime: 0.44,
            topspin: 0.7,
            minNetClearance: 0.2
          });
        }
      } else {
        shotType = 'LOB';
        stats.lobs++;
        const tx = dtErr < 0 ? -2.8 : 2.8;
        const tz = isPerfect ? -8.45 : -7.55;
        solved = solveBallisticShot(ball.pos, { x: tx, y: 0.12, z: tz }, {
          flightTime: isPerfect ? 1.82 : 1.72,
          topspin: -0.15,
          minNetClearance: 3.35
        });
      }
    } else {
      // Primary Tap/Click/Space: timing sets cross-court vs down-the-line (or back-wall boast!)
      const isLateBoast = dtErr > preset.perfectWindow && p0.pos.z > 8.45 && ball.pos.z > 8.65 && ball.vel.z > 0.35;
      if (isLateBoast) {
        shotType = 'BOAST';
        solved = solveBackWallBoast(
          ball.pos,
          { x: p0.pos.x >= 0 ? -2.2 : 2.2, y: 0.35, z: -6.8 },
          COURT.HALF_L - COURT.BALL_R,
          { flightTime: 1.45 }
        );
      } else {
        const isVolley = snap.bouncesOnOppSide === 0 && p0.pos.z <= 4.6;
        shotType = isVolley ? 'VOLLEY' : 'DRIVE';

        // Early -> cross-court (-X when on +X); Late -> down the line (+X when on +X)
        const onRight = p0.pos.x >= 0;
        let tx;
        if (isPerfect) {
          // Sharp winner away from opponents
          tx = onRight ? -3.45 : 3.45;
        } else if (dtErr < 0) {
          // Early = cross-court
          tx = onRight ? -3.1 : 3.1;
        } else {
          // Late = down the line
          tx = onRight ? 3.25 : -3.25;
        }
        const tz = isPerfect ? -8.35 : isVolley ? -7.2 : -6.6;
        const fTime = isPerfect ? 0.64 : isVolley ? 0.74 : 0.88;
        solved = solveBallisticShot(ball.pos, { x: tx, y: 0.08, z: tz }, {
          flightTime: fTime,
          topspin: isVolley ? -0.65 : isPerfect ? 0.45 : 0.15,
          sidespin: dtErr < 0 ? -0.25 : 0.25,
          minNetClearance: isPerfect ? 0.10 : 0.18
        });
      }
    }

    const hitRes = rules.notifyPlayerHit(0, shotType);
    if (!hitRes.ok) return;

    ball.vel = solved.vel;
    ball.spin = solved.spin;
    ball.topspinFactor = solved.topspinFactor;
    ball.outsideCourt = false;
    predCache = null;

    if (isPerfect) {
      stats.perfectHits++;
      hitStopTimer = 0.048;
      onCallout?.(shotType === 'SMASH' ? 'PERFECT SMASH!' : 'PERFECT!', 'perfect', 0.95);
    } else if (shotType === 'SMASH') {
      hitStopTimer = 0.035;
    }

    // Determine forehand vs backhand visual swing
    const isForehand = ball.pos.x >= p0.pos.x;
    p0.animState =
      shotType === 'SMASH'
        ? 'smash'
        : shotType === 'LOB'
        ? 'lob'
        : isForehand
        ? 'forehand'
        : 'backhand';
    p0.animTimer = 0.36;
    p0.swingCooldown = 0.36;

    sound?.playHit(shotType, isPerfect);
    onEffect?.('HIT', { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z, isPerfect, shotType });
    pushHud();
  }

  function applyAIShot(shot) {
    const p = players[shot.playerId];
    const hitRes = rules.notifyPlayerHit(shot.team, shot.shotType);
    if (!hitRes.ok) return;

    ball.vel = shot.vel;
    ball.spin = shot.spin;
    ball.topspinFactor = shot.topspinFactor;
    ball.outsideCourt = false;
    predCache = null;

    const isForehand = shot.team === 0 ? ball.pos.x >= p.pos.x : ball.pos.x <= p.pos.x;
    p.animState =
      shot.shotType === 'SMASH' || shot.shotType === 'BANDEJA'
        ? 'smash'
        : shot.shotType === 'LOB'
        ? 'lob'
        : isForehand
        ? 'forehand'
        : 'backhand';
    p.animTimer = 0.36;

    if (shot.shotType === 'SMASH') {
      hitStopTimer = 0.036;
    }
    sound?.playHit(shot.shotType, shot.isPorTres);
    onEffect?.('HIT', {
      x: ball.pos.x,
      y: ball.pos.y,
      z: ball.pos.z,
      isPerfect: shot.isPorTres,
      shotType: shot.shotType
    });
  }

  function update(rawDt) {
    if (appState === 'PAUSED') return;

    const frameDt = Math.min(0.05, Math.max(0, rawDt));

    if (hitStopTimer > 0) {
      hitStopTimer = Math.max(0, hitStopTimer - frameDt);
      return;
    }

    let timeScale = 1.0;
    if (slowMoTimer > 0) {
      slowMoTimer = Math.max(0, slowMoTimer - frameDt);
      timeScale = 0.38;
    }

    const dt = frameDt * timeScale;
    const snap = rules.getSnapshot();

    // Handle point reset countdown
    if (snap.phase === POINT_PHASE.POINT_OVER || (snap.phase === POINT_PHASE.MATCH_OVER && appState === 'TITLE')) {
      pointResetTimer -= frameDt;
      if (pointResetTimer <= 0) {
        if (snap.matchOver && appState === 'TITLE') {
          rules.resetMatch(MATCH_MODES.QUICK);
        } else {
          rules.advanceAfterPoint();
        }
      }
    }

    // Handle AI serving or human serve bounce progression
    if (snap.phase === POINT_PHASE.SERVE_READY) {
      if (demoAutopilot || snap.serverPlayerIndex !== 0) {
        aiServeTimer += dt;
        if (aiServeTimer >= 0.55) {
          rules.notifyServeBounce();
          const s = players[snap.serverPlayerIndex];
          ball.active = true;
          ball.pos.x = s.pos.x;
          ball.pos.y = 0.98;
          ball.pos.z = s.pos.z + (snap.serverSide === 0 ? -0.32 : 0.32);
          ball.vel.x = 0;
          ball.vel.y = -1.7;
          ball.vel.z = 0;
          serveBounceSubTimer = 0;
        }
      }
    } else if (snap.phase === POINT_PHASE.SERVE_BOUNCED) {
      serveBounceSubTimer += dt;
      // Gently simulate the vertical drop bounce
      physicsAccum += dt;
      while (physicsAccum >= FIXED_DT) {
        physicsAccum -= FIXED_DT;
        const evs = stepBall(ball, FIXED_DT, rng);
        for (const ev of evs) {
          if (ev.type === SURFACE.FLOOR) {
            sound?.playFloorBounce(ev.impactSpeed);
            onEffect?.('FLOOR', ev);
          }
        }
      }
      if (pendingServeStrike && ball.vel.y > 0 && ball.pos.y >= 0.52) {
        executeHumanServeStrike(snap);
      } else if ((demoAutopilot || snap.serverPlayerIndex !== 0) && serveBounceSubTimer >= 0.44) {
        const s = players[snap.serverPlayerIndex];
        const serveShot = buildAIServeShot(snap, difficulty, rng);
        const res = rules.notifyServeHit(snap.serverTeam, serveShot.from);
        if (res.ok) {
          ball.pos = { ...serveShot.from };
          ball.vel = serveShot.vel;
          ball.spin = serveShot.spin;
          ball.topspinFactor = serveShot.topspinFactor;
          ball.active = true;
          ball.outsideCourt = false;
          s.animState = 'serve';
          s.animTimer = 0.36;
          sound?.playHit('DRIVE', false);
          onEffect?.('HIT', { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z, isPerfect: false });
        }
      } else if (serveBounceSubTimer >= 1.95 && !demoAutopilot && snap.serverPlayerIndex === 0) {
        // Player let the serve toss die -> cleanly reset toss without penalty
        rules.startPoint(true);
        onCallout?.('TAP TO BOUNCE & SERVE', 'info', 1.2);
      }
    }

    // Active ball flight physics
    if (
      snap.phase === POINT_PHASE.SERVE_FLIGHT ||
      snap.phase === POINT_PHASE.RALLY ||
      snap.phase === POINT_PHASE.POINT_OVER
    ) {
      physicsAccum += dt;
      while (physicsAccum >= FIXED_DT) {
        physicsAccum -= FIXED_DT;
        const evs = stepBall(ball, FIXED_DT, rng);
        for (const ev of evs) {
          if (ev.type === SURFACE.FLOOR) {
            sound?.playFloorBounce(ev.impactSpeed);
            onEffect?.('FLOOR', ev);
          } else if (ev.type === SURFACE.GLASS) {
            sound?.playGlassHit(ev.impactSpeed);
            onEffect?.('GLASS', ev);
          } else if (ev.type === SURFACE.MESH) {
            sound?.playMeshHit(ev.impactSpeed);
            onEffect?.('MESH', ev);
          }
        }
        rules.processBallEvents(evs, ball.pos.z);
        rules.tick(FIXED_DT);
      }
    }

    // Refresh trajectory prediction cache
    predTimer += dt;
    if (!predCache || predTimer >= 0.06) {
      predTimer = 0;
      predCache = ball.active ? predictTrajectory(ball, 2.3, 1 / 45) : null;
    }

    // Update 2v2 AI positioning & shots
    const liveSnap = rules.getSnapshot();
    const aiShot = updateDoublesAI({
      players,
      ball,
      pred: predCache,
      rulesSnap: liveSnap,
      difficultyKey: difficulty,
      dt,
      rng,
      demoAutopilot
    });
    if (aiShot) {
      applyAIShot(aiShot);
    }

    pushHud();
  }

  function pushHud() {
    if (!onHudUpdate) return;
    const snap = rules.getSnapshot();
    onHudUpdate({
      appState,
      mode,
      difficulty,
      timingRingEnabled,
      demoAutopilot,
      snap,
      bestRally: Math.max(savedBestRally, snap.bestRally),
      stats,
      timing: computeHumanTimingInfo(snap)
    });
  }

  /**
   * Test / verification helper to jump directly to representative padel scenarios
   * (used by Playwright screenshot & video scripts).
   */
  function triggerScenario(name) {
    sound?.setMuted(true);
    if (name === 'serve') {
      startMatch(MATCH_MODES.QUICK, 'normal');
      return;
    }
    if (name === 'glass_rebound') {
      startMatch(MATCH_MODES.QUICK, 'normal');
      demoAutopilot = true;
      rules.notifyServeBounce();
      rules.notifyServeHit(0, { x: 2.15, y: 0.78, z: 7.45 });
      rules.processBallEvents([{ type: SURFACE.FLOOR, side: 1, x: -2.2, y: 0, z: -5.5, impactSpeed: 4 }], -5.5);
      rules.notifyPlayerHit(1, 'DRIVE');
      // Place ball cleanly rebounding off far back glass with active ripple
      ball.pos = { x: 1.65, y: 1.48, z: -9.25 };
      ball.vel = { x: -0.4, y: 1.9, z: 3.4 };
      ball.active = true;
      ball.outsideCourt = false;
      rules.processBallEvents([
        { type: SURFACE.FLOOR, side: 1, x: 1.75, y: 0, z: -7.6, impactSpeed: 5 },
        { type: SURFACE.GLASS, side: 1, wallName: 'BACK_NEG', x: 1.70, y: 1.35, z: -9.96, impactSpeed: 7 }
      ], -9.25);
      players[2].pos = { x: -2.1, y: 0, z: -7.8 };
      players[3].pos = { x: 1.85, y: 0, z: -7.4 };
      onEffect?.('GLASS', { wallName: 'BACK_NEG', x: 1.70, y: 1.35, z: -9.96 });
      onCallout?.('OFF THE GLASS!', 'glass', 1.4);
      pushHud();
      return;
    }
    if (name === 'smash_por_tres') {
      startMatch(MATCH_MODES.QUICK, 'normal');
      demoAutopilot = true;
      rules.notifyServeBounce();
      rules.notifyServeHit(0, { x: 2.15, y: 0.78, z: 7.45 });
      rules.processBallEvents([{ type: SURFACE.FLOOR, side: 1, x: -2.2, y: 0, z: -5.5, impactSpeed: 4 }], -5.5);
      rules.notifyPlayerHit(1, 'LOB');
      players[0].pos = { x: 1.35, y: 0, z: 3.0 };
      players[1].pos = { x: -2.2, y: 0, z: 3.0 };
      ball.pos = { x: 1.25, y: 2.35, z: 2.65 };
      ball.active = true;
      ball.outsideCourt = false;
      const porTres = solvePorTresSmash(ball.pos, -1, -1);
      rules.notifyPlayerHit(0, 'SMASH');
      ball.vel = { x: porTres.vel.x * 0.45, y: porTres.vel.y * 0.45, z: porTres.vel.z * 0.45 };
      ball.spin = porTres.spin;
      ball.topspinFactor = porTres.topspinFactor;
      players[0].animState = 'smash';
      players[0].animTimer = 0.45;
      onEffect?.('HIT', { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z, isPerfect: true, shotType: 'SMASH' });
      onCallout?.('PERFECT SMASH!', 'perfect', 1.2);
      pushHud();
      return;
    }
    if (name === 'golden_point') {
      startMatch(MATCH_MODES.QUICK, 'normal');
      // Advance cleanly to 40-40 (3-3)
      for (const w of [0, 1, 0, 1, 0, 1]) {
        rules.notifyServeBounce();
        rules.notifyServeHit(0, { x: 2.15, y: 0.78, z: 7.45 });
        rules.awardPoint(w, 'DOUBLE_BOUNCE');
        rules.advanceAfterPoint();
      }
      pushHud();
    }
  }

  // Start in attract mode right away
  startAttractMode();

  return {
    ball,
    players,
    update,
    startMatch,
    startAttractMode,
    setDifficulty,
    togglePause,
    setPaused,
    setTimingRingEnabled,
    handlePrimaryAction,
    handleSecondaryAction,
    triggerScenario,
    setDemoAutopilot(val) {
      demoAutopilot = Boolean(val);
    },
    getState() {
      return {
        appState,
        mode,
        difficulty,
        timingRingEnabled,
        demoAutopilot,
        ball: cloneBallState(ball),
        players: players.map((p) => ({ ...p, pos: { ...p.pos }, targetPos: { ...p.targetPos } })),
        rules: rules.getSnapshot(),
        stats: { ...stats }
      };
    }
  };
}
