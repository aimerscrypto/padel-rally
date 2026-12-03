import { COURT, sideOfZ } from '../physics/court.js';
import { predictTrajectory } from '../physics/ballPhysics.js';
import { solveBallisticShot, solveBackWallBoast, solvePorTresSmash } from '../physics/trajectory.js';
import { POINT_PHASE } from '../rules/rulesEngine.js';

export const DIFFICULTY_PRESETS = {
  easy: {
    label: 'Easy',
    moveSpeed: 4.5,
    reactionDelay: 0.24,
    errorSigma: 0.85,
    unforcedErrorRate: 0.055,
    lobChance: 0.30,
    smashChance: 0.38,
    porTresChance: 0.06,
    netSpeedBias: 0.88,
    perfectWindow: 0.075
  },
  normal: {
    label: 'Normal',
    moveSpeed: 5.8,
    reactionDelay: 0.14,
    errorSigma: 0.48,
    unforcedErrorRate: 0.032,
    lobChance: 0.42,
    smashChance: 0.56,
    porTresChance: 0.16,
    netSpeedBias: 0.98,
    perfectWindow: 0.055
  },
  hard: {
    label: 'Hard',
    moveSpeed: 7.0,
    reactionDelay: 0.07,
    errorSigma: 0.24,
    unforcedErrorRate: 0.015,
    lobChance: 0.48,
    smashChance: 0.74,
    porTresChance: 0.28,
    netSpeedBias: 1.08,
    perfectWindow: 0.045
  }
};

/**
 * Create the 4 court players:
 * 0: Human Player (Team 0, +Z, right/deuce home)
 * 1: AI Partner (Team 0, +Z, left/ad home)
 * 2: AI Opponent 1 (Team 1, -Z, left side from viewer = opp right)
 * 3: AI Opponent 2 (Team 1, -Z, right side from viewer = opp left)
 */
export function createPlayers() {
  return [
    makePlayer(0, 0, true, 2.35, 7.6),
    makePlayer(1, 0, false, -2.35, 7.6),
    makePlayer(2, 1, false, -2.35, -7.6),
    makePlayer(3, 1, false, 2.35, -7.6)
  ];
}

function makePlayer(id, team, isHuman, x, z) {
  return {
    id,
    team,
    isHuman,
    pos: { x, y: 0, z },
    vel: { x: 0, z: 0 },
    targetPos: { x, z },
    facingZ: team === 0 ? -1 : 1,
    animState: 'ready', // ready, run, forehand, backhand, serve, lob, smash, celebrate, disappointed
    animTimer: 0,
    swingCooldown: 0,
    reactionTimer: 0,
    assignedBall: false
  };
}

/**
 * Compute optimal intercept plan on `team` side given ball trajectory prediction.
 * Returns { x, y, z, time, isGlassRebound, isVolley, isHighOverhead } or null.
 */
export function findBestIntercept(ball, pred, team, rulesSnap) {
  if (!ball.active || !pred || !pred.samples.length) return null;

  const isServeFlight = rulesSnap.phase === POINT_PHASE.SERVE_FLIGHT;
  if (isServeFlight && team !== rulesSnap.targetSide) return null;
  if (!isServeFlight && rulesSnap.lastHitterTeam === team) return null;

  // Determine first bounce time on target team side
  let firstBounceTime = null;
  let secondBounceTime = null;
  let bounceCount = 0;
  for (const ev of pred.events) {
    if (ev.type === 'FLOOR' && ev.side === team) {
      bounceCount++;
      if (bounceCount === 1) firstBounceTime = ev.time;
      if (bounceCount === 2) {
        secondBounceTime = ev.time;
        break;
      }
    }
  }

  // If serve hasn't bounced in box yet, we must wait until after firstBounceTime!
  const minTime = isServeFlight ? (firstBounceTime !== null ? firstBounceTime + 0.06 : 99) : 0.05;
  const maxTime = secondBounceTime !== null ? secondBounceTime - 0.05 : 2.5;
  if (minTime >= maxTime) {
    // Ball might double-bounce fast or already bounced once live
    if (rulesSnap.bouncesOnOppSide === 1 && sideOfZ(ball.pos.z) === team) {
      return {
        x: ball.pos.x,
        y: ball.pos.y,
        z: ball.pos.z,
        time: 0.04,
        isGlassRebound: false,
        isVolley: false,
        isHighOverhead: ball.pos.y >= 1.75
      };
    }
    return null;
  }

  // Check if ball hits glass cleanly after bouncing (classic "let it come off the glass" shot)
  let glassEvent = null;
  for (const ev of pred.events) {
    if (ev.type === 'GLASS' && ev.side === team && ev.time <= maxTime) {
      if (firstBounceTime !== null && ev.time >= firstBounceTime) {
        glassEvent = ev;
        break;
      }
    }
  }

  let best = null;
  let bestScore = -1e9;

  for (const s of pred.samples) {
    if (s.t < minTime || s.t > maxTime) continue;
    if (sideOfZ(s.z) !== team) continue;
    if (Math.abs(s.z) < 0.75) continue; // Don't smash into the net itself
    if (Math.abs(s.x) > COURT.HALF_W - 0.35 || Math.abs(s.z) > COURT.HALF_L - 0.42) continue;
    if (s.y < 0.24 || s.y > 2.55) continue;

    let score = 0;
    const afterBounce = firstBounceTime !== null && s.t >= firstBounceTime + 0.04;
    const afterGlass = glassEvent !== null && s.t >= glassEvent.time + 0.05;

    // Comfortable waist-to-chest hitting height ~0.95 m
    const heightComfort = 1.0 - Math.min(1, Math.abs(s.y - 0.95) / 1.1);
    score += heightComfort * 3.0;

    // Avoid crowding right up against the back glass before it bounces off
    const distFromBack = COURT.HALF_L - Math.abs(s.z);
    if (distFromBack < 1.15 && !afterGlass) {
      score -= 4.5;
    }
    if (afterGlass) {
      // Reward stepping forward to hit cleanly off the glass!
      score += 4.2;
      if (distFromBack >= 1.0 && distFromBack <= 3.2) score += 2.0;
    }

    // Volley & overhead smash bonuses in front half of court
    const isVolley = !isServeFlight && !afterBounce && rulesSnap.bouncesOnOppSide === 0;
    if (isVolley) {
      if (s.y >= 1.75 && s.y <= 2.48 && Math.abs(s.z) <= 5.4) {
        score += 3.6;
      } else if (Math.abs(s.z) <= 4.4 && s.y >= 0.85 && s.y <= 2.15) {
        score += 3.2;
      } else if (Math.abs(s.z) > 6.2) {
        score -= 2.5; // Prefer letting deep balls bounce/hit glass
      }
    }

    // Prefer giving player slightly more time to arrive cleanly
    score -= Math.abs(s.t - 0.55) * 0.35;

    if (score > bestScore) {
      bestScore = score;
      best = {
        x: s.x,
        y: s.y,
        z: s.z,
        time: s.t,
        isGlassRebound: afterGlass,
        isVolley,
        isHighOverhead: s.y >= 1.75 && Math.abs(s.z) <= 5.5
      };
    }
  }

  return best;
}

/**
 * Update AI movement targets (including assisted target for P0 human player)
 * and return an AI shot command if an AI player is ready to strike the ball.
 *
 * @returns {null | { playerId:number, team:number, shotType:string, vel:{x:number,y:number,z:number}, spin:{x:number,y:number,z:number}, topspinFactor:number, isPorTres:boolean, isOwnGlassBoast:boolean }}
 */
export function updateDoublesAI({
  players,
  ball,
  pred,
  rulesSnap,
  difficultyKey = 'normal',
  dt,
  rng,
  demoAutopilot = false
}) {
  const preset = DIFFICULTY_PRESETS[difficultyKey] || DIFFICULTY_PRESETS.normal;
  let aiShot = null;

  for (const p of players) {
    p.assignedBall = false;
    if (p.swingCooldown > 0) p.swingCooldown = Math.max(0, p.swingCooldown - dt);
    if (p.animTimer > 0) {
      p.animTimer = Math.max(0, p.animTimer - dt);
      if (p.animTimer === 0 && p.animState !== 'celebrate' && p.animState !== 'disappointed') {
        p.animState = 'ready';
      }
    }
  }

  const phase = rulesSnap.phase;

  // 1. Pre-point / serve positioning
  if (phase === POINT_PHASE.SERVE_READY || phase === POINT_PHASE.SERVE_BOUNCED) {
    positionForServe(players, rulesSnap);
    movePlayersSmooth(players, preset, dt);
    return null;
  }

  if (phase === POINT_PHASE.POINT_OVER || phase === POINT_PHASE.MATCH_OVER) {
    movePlayersSmooth(players, preset, dt);
    return null;
  }

  // 2. Active Serve Flight or Rally positioning
  const activeTeam = phase === POINT_PHASE.SERVE_FLIGHT ? rulesSnap.targetSide : 1 - rulesSnap.lastHitterTeam;
  const intercept = findBestIntercept(ball, pred, activeTeam, rulesSnap);

  // Team formations (pair advances to net or retreats together)
  updateTeamFormations(players, ball, intercept, activeTeam, rulesSnap);

  // Assign covering player on activeTeam
  let hitter = null;
  if (intercept) {
    const pair = activeTeam === 0 ? [players[0], players[1]] : [players[2], players[3]];
    if (activeTeam === 0) {
      // Favor human player P0 generously so gameplay stays engaging
      const d0 = Math.hypot(pair[0].pos.x - intercept.x, pair[0].pos.z - intercept.z);
      const d1 = Math.hypot(pair[1].pos.x - intercept.x, pair[1].pos.z - intercept.z);
      if (intercept.x > -1.35 || d0 <= d1 + 1.35) {
        hitter = pair[0];
      } else {
        hitter = pair[1];
      }
    } else {
      const d2 = Math.hypot(pair[0].pos.x - intercept.x, pair[0].pos.z - intercept.z);
      const d3 = Math.hypot(pair[1].pos.x - intercept.x, pair[1].pos.z - intercept.z);
      hitter = d2 <= d3 ? pair[0] : pair[1];
    }

    if (hitter) {
      hitter.assignedBall = true;
      // Place player slightly behind/beside strike point
      const sideSign = hitter.team === 0 ? 1 : -1;
      const offsetX = intercept.x >= hitter.pos.x ? -0.45 : 0.45;
      hitter.targetPos.x = clamp(intercept.x + offsetX, -COURT.HALF_W + 0.55, COURT.HALF_W - 0.55);
      hitter.targetPos.z = clamp(
        intercept.z + sideSign * 0.42,
        hitter.team === 0 ? 1.15 : -COURT.HALF_L + 0.65,
        hitter.team === 0 ? COURT.HALF_L - 0.65 : -1.15
      );
    }
  }

  movePlayersSmooth(players, preset, dt);

  // 3. Check if an AI player (or human in demoAutopilot) should strike the ball right now
  if (hitter && (!hitter.isHuman || demoAutopilot) && hitter.swingCooldown <= 0 && ball.active) {
    const dist = Math.hypot(hitter.pos.x - ball.pos.x, hitter.pos.z - ball.pos.z);
    const inHeight = ball.pos.y >= 0.18 && ball.pos.y <= 2.7;
    const onHitterSide = sideOfZ(ball.pos.z) === hitter.team && Math.abs(ball.pos.z) >= 0.45;

    // Can't volley serve return!
    const legalServeReturn =
      phase !== POINT_PHASE.SERVE_FLIGHT || rulesSnap.bouncesOnOppSide >= 1;

    // Wait if ball is about to bounce and rebound off glass cleanly
    const waitForGlass =
      intercept &&
      intercept.isGlassRebound &&
      intercept.time > 0.08;

    // Track reaction readiness while ball is approaching this team (not only at the last 0.1s!)
    hitter.reactionTimer += dt;
    const effectiveReach = preset === DIFFICULTY_PRESETS.easy ? 1.24 : 1.42;

    if (
      legalServeReturn &&
      onHitterSide &&
      inHeight &&
      !waitForGlass &&
      dist <= effectiveReach &&
      hitter.reactionTimer >= preset.reactionDelay
    ) {
      aiShot = buildAIShot(hitter, players, ball, rulesSnap, preset, rng);
      hitter.swingCooldown = 0.42;
      hitter.reactionTimer = 0;
    }
  }

  return aiShot;
}

export function snapPlayersToServe(players, rulesSnap) {
  positionForServe(players, rulesSnap);
  for (const p of players) {
    p.pos.x = p.targetPos.x;
    p.pos.z = p.targetPos.z;
    p.vel.x = 0;
    p.vel.z = 0;
    p.animState = 'ready';
    p.animTimer = 0;
    p.swingCooldown = 0;
    p.reactionTimer = 0;
  }
}

function positionForServe(players, rulesSnap) {
  const { serverSide, serverXSign, targetSide, targetXSign, serverPlayerIndex } = rulesSnap;
  const sZ = serverSide === 0 ? 7.45 : -7.45;
  const sNetZ = serverSide === 0 ? 3.1 : -3.1;
  const rZ = targetSide === 0 ? 8.15 : -8.15;
  const rMidZ = targetSide === 0 ? 5.6 : -5.6;

  const sTeam = serverSide === 0 ? [players[0], players[1]] : [players[2], players[3]];
  const rTeam = targetSide === 0 ? [players[0], players[1]] : [players[2], players[3]];

  const server = players[serverPlayerIndex];
  const serverPartner = sTeam[0].id === server.id ? sTeam[1] : sTeam[0];

  server.targetPos.x = serverXSign * 2.15;
  server.targetPos.z = sZ;
  serverPartner.targetPos.x = -serverXSign * 2.25;
  serverPartner.targetPos.z = sNetZ;

  // Receiver stands diagonally opposite
  const rec = rTeam[0].team === 0 && rTeam[0].id === 0 && targetXSign > 0 ? rTeam[0] : rTeam[0].id === 0 ? rTeam[0] : rTeam[0];
  // Assign receiver cleanly: on Team 0 let P0 receive if targetXSign > 0 or P0 is primary
  let receiver = rTeam[0];
  let recPartner = rTeam[1];
  if (targetSide === 1) {
    // Opponent receiving: pick whichever opp is closer to targetXSign
    receiver = targetXSign < 0 ? players[2] : players[3];
    recPartner = receiver.id === 2 ? players[3] : players[2];
  } else {
    // Player team receiving: let P0 receive on deuce (+X), P1 on ad (-X) — or let P0 receive both?
    // Wait: letting P0 receive on deuce and P1 on ad is authentic 2v2! Let's check:
    // Actually if P0 receives deuce and P1 receives ad, P0 gets half the returns. That feels super authentic!
    receiver = targetXSign > 0 ? players[0] : players[1];
    recPartner = receiver.id === 0 ? players[1] : players[0];
  }

  receiver.targetPos.x = targetXSign * 2.65;
  receiver.targetPos.z = rZ;
  recPartner.targetPos.x = -targetXSign * 2.3;
  recPartner.targetPos.z = rMidZ;
}

function updateTeamFormations(players, ball, intercept, activeTeam, rulesSnap) {
  const shiftX = clamp(ball.pos.x * 0.34, -1.5, 1.5);

  for (const team of [0, 1]) {
    const [pA, pB] = team === 0 ? [players[0], players[1]] : [players[2], players[3]];
    const [oppA, oppB] = team === 0 ? [players[2], players[3]] : [players[0], players[1]];
    const sign = team === 0 ? 1 : -1;

    // Opponents pushed deep? Take the net!
    const oppDeep = Math.abs(oppA.pos.z) > 5.8 && Math.abs(oppB.pos.z) > 5.8;
    // Ball lobbed high AND deep over our head? Retreat! Short lobs stay smashable!
    const ballHighDeep =
      ball.pos.y > 2.8 && sideOfZ(ball.pos.z) === team && Math.abs(ball.pos.z) > 5.8;

    let baseZ;
    if (rulesSnap.phase === POINT_PHASE.SERVE_FLIGHT && team === rulesSnap.serverTeam) {
      // Serving team rushes the net!
      baseZ = sign * 2.95;
    } else if (ballHighDeep) {
      baseZ = sign * 8.0;
    } else if (oppDeep || (activeTeam !== team && Math.abs(ball.pos.z) > 6.2)) {
      baseZ = sign * 2.85;
    } else {
      baseZ = sign * 7.25;
    }

    // Left / right lane separation (windshield wiper)
    const rightX = team === 0 ? 2.35 : -2.35;
    const leftX = -rightX;
    pA.targetPos.x = clamp(rightX + shiftX, -COURT.HALF_W + 0.7, COURT.HALF_W - 0.7);
    pA.targetPos.z = baseZ;
    pB.targetPos.x = clamp(leftX + shiftX, -COURT.HALF_W + 0.7, COURT.HALF_W - 0.7);
    pB.targetPos.z = baseZ;
  }
}

function movePlayersSmooth(players, preset, dt) {
  for (const p of players) {
    const dx = p.targetPos.x - p.pos.x;
    const dz = p.targetPos.z - p.pos.z;
    const dist = Math.hypot(dx, dz);
    const maxSpeed = p.isHuman ? Math.max(6.4, preset.moveSpeed + 0.6) : preset.moveSpeed;
    const step = maxSpeed * dt;

    if (dist > 0.04) {
      const move = Math.min(dist, step);
      p.vel.x = (dx / dist) * (move / dt);
      p.vel.z = (dz / dist) * (move / dt);
      p.pos.x += (dx / dist) * move;
      p.pos.z += (dz / dist) * move;
      if (p.animTimer <= 0 && Math.hypot(p.vel.x, p.vel.z) > 1.0) {
        p.animState = 'run';
      }
    } else {
      p.vel.x = 0;
      p.vel.z = 0;
      if (p.animTimer <= 0 && p.animState === 'run') {
        p.animState = 'ready';
      }
    }
  }
}

function buildAIShot(hitter, players, ball, rulesSnap, preset, rng) {
  const oppTeam = 1 - hitter.team;
  const oppSign = oppTeam === 0 ? 1 : -1;
  const ownSign = hitter.team === 0 ? 1 : -1;
  const oppPlayers = oppTeam === 0 ? [players[0], players[1]] : [players[2], players[3]];
  const oppAtNet = Math.abs(oppPlayers[0].pos.z) < 4.5 || Math.abs(oppPlayers[1].pos.z) < 4.5;

  const isOverhead = ball.pos.y >= 1.65 && Math.abs(hitter.pos.z) <= 6.4;
  const isVolley = rulesSnap.bouncesOnOppSide === 0 && Math.abs(hitter.pos.z) <= 4.6;
  const isDeepDefense = Math.abs(hitter.pos.z) >= 6.4;

  // Rally pressure past 14 shots increases winner aggression & unforced error risk
  const fatigue = Math.max(0, (rulesSnap.rallyShots - 14) * 0.05);
  const errScale = preset.errorSigma * (1 + fatigue * 1.2);
  const speedBoost = 1 + Math.min(0.45, fatigue * 0.35);

  let shotType = 'DRIVE';
  let targetX = rng.range(-4.1, 4.1);
  let targetZ = oppSign * rng.range(6.0, 8.8);
  let flightTime = 0.76 / (preset.netSpeedBias * speedBoost);
  let topspin = 0.25;
  let sidespin = rng.range(-0.25, 0.25);
  let minNetClearance = 0.24;
  let isPorTres = false;

  // 1. High overhead -> SMASH or BANDEJA
  if (isOverhead && rng.chance(preset.smashChance + fatigue * 0.35)) {
    if (rng.chance(preset.porTresChance + fatigue * 0.15) && Math.abs(hitter.pos.z) <= 4.5) {
      // Authentic "por tres" smash! Bounce hard near opp service line and kick out over 3m side wall
      const sideSign = hitter.pos.x >= 0 ? -1 : 1;
      const porTres = solvePorTresSmash(
        { x: ball.pos.x, y: Math.max(1.95, ball.pos.y), z: ball.pos.z },
        sideSign,
        oppSign
      );
      return {
        playerId: hitter.id,
        team: hitter.team,
        shotType: 'SMASH',
        vel: porTres.vel,
        spin: porTres.spin,
        topspinFactor: porTres.topspinFactor,
        isPorTres: true,
        isOwnGlassBoast: false
      };
    } else {
      shotType = 'SMASH';
      const openX = oppPlayers[0].pos.x + oppPlayers[1].pos.x > 0 ? rng.range(-4.3, -2.0) : rng.range(2.0, 4.3);
      targetX = openX;
      targetZ = oppSign * rng.range(4.2, 7.6);
      flightTime = 0.42 / speedBoost;
      topspin = 0.7;
    }
  } else if (isDeepDefense && oppAtNet && rng.chance(preset.lobChance)) {
    // 2. Defensive LOB over net opponents (mix of deep lobs and occasional attackable mid-lobs)
    shotType = 'LOB';
    targetX = rng.range(-3.5, 3.5);
    targetZ = oppSign * rng.range(5.6, 8.8);
    flightTime = rng.range(1.52, 1.85);
    topspin = -0.15;
    minNetClearance = 3.0;
  } else if (
    isDeepDefense &&
    Math.abs(ball.pos.z) > 8.65 &&
    ((hitter.team === 0 && ball.vel.z > 0.8) || (hitter.team === 1 && ball.vel.z < -0.8)) &&
    rng.chance(0.18)
  ) {
    // 3. Rare stylish back-wall boast when pinned deep!
    shotType = 'BOAST';
    targetX = rng.range(-3.2, 3.2);
    targetZ = oppSign * rng.range(5.8, 7.6);
    const solvedBoast = solveBackWallBoast(
      ball.pos,
      { x: targetX, y: 0.4, z: targetZ },
      ownSign * (COURT.HALF_L - COURT.BALL_R),
      { flightTime: 1.45 }
    );
    return {
      playerId: hitter.id,
      team: hitter.team,
      shotType,
      vel: solvedBoast.vel,
      spin: solvedBoast.spin,
      topspinFactor: solvedBoast.topspinFactor,
      isPorTres: false,
      isOwnGlassBoast: true
    };
  } else if (isVolley) {
    // 4. Crisp slice volley / bandeja angled toward side wire mesh ("la reja") or corners
    shotType = ball.pos.y >= 1.45 ? 'BANDEJA' : 'VOLLEY';
    if (rng.chance(0.22)) {
      const sideSign = oppPlayers[0].pos.x + oppPlayers[1].pos.x > 0 ? -1 : 1;
      targetX = sideSign * rng.range(4.55, 4.92);
      targetZ = oppSign * rng.range(3.2, 5.4);
      flightTime = rng.range(0.56, 0.72) / (preset.netSpeedBias * speedBoost);
      topspin = -0.55;
    } else {
      const openX = oppPlayers[0].pos.x + oppPlayers[1].pos.x > 0 ? rng.range(-4.4, -2.1) : rng.range(2.1, 4.4);
      targetX = openX;
      targetZ = oppSign * rng.range(5.4, 8.6);
      flightTime = rng.range(0.62, 0.80) / (preset.netSpeedBias * speedBoost);
      topspin = -0.65; // Classic padel slice!
    }
  } else {
    // 5. Groundstroke / chiquita / deep glass pressure
    shotType = 'DRIVE';
    const openX = oppPlayers[0].pos.x + oppPlayers[1].pos.x > 0 ? rng.range(-4.3, -1.2) : rng.range(1.2, 4.3);
    targetX = openX;
    targetZ = oppSign * rng.range(6.4, 9.1);
    flightTime = rng.range(0.58, 0.76) / (preset.netSpeedBias * speedBoost);
    topspin = rng.range(-0.35, 0.45);
  }

  let targetY = shotType === 'LOB' ? 0.12 : 0.08;
  // Inject human-like inaccuracy & occasional unforced errors (can clip net or go long into glass)
  if (!isPorTres) {
    const isUnforcedErr = rng.chance(preset.unforcedErrorRate + fatigue * 0.08);
    if (isUnforcedErr && shotType !== 'LOB') {
      if (rng.chance(0.5)) {
        // Long direct into back wall (wall before bounce!)
        targetZ = oppSign * rng.range(10.4, 11.4);
      } else {
        // Low ball clips net tape/body
        targetZ = oppSign * 0.55;
        targetY = 0.48;
        flightTime = 0.32;
        minNetClearance = -0.35;
      }
    } else {
      targetX = clamp(targetX + rng.range(-errScale, errScale), -4.92, 4.92);
      targetZ = oppSign * clamp(Math.abs(targetZ) + rng.range(-errScale * 1.1, errScale * 1.1), 2.0, 9.75);
    }
  }

  const solved = solveBallisticShot(
    { x: ball.pos.x, y: Math.max(0.28, ball.pos.y), z: ball.pos.z },
    { x: targetX, y: targetY, z: targetZ },
    {
      flightTime,
      topspin,
      sidespin,
      minNetClearance
    }
  );

  return {
    playerId: hitter.id,
    team: hitter.team,
    shotType,
    vel: solved.vel,
    spin: solved.spin,
    topspinFactor: solved.topspinFactor,
    isPorTres,
    isOwnGlassBoast: false
  };
}

/**
 * Build a rule-compliant underarm diagonal serve for AI servers (or demo autopilot).
 * Occasionally injects subtle risk on first serve so lets/glass-serves/rare faults occur naturally.
 */
export function buildAIServeShot(rulesSnap, difficultyKey = 'normal', rng) {
  const preset = DIFFICULTY_PRESETS[difficultyKey] || DIFFICULTY_PRESETS.normal;
  const { serverSide, serverXSign, targetSide, targetXSign, serveNumber } = rulesSnap;
  const fromX = serverXSign * 2.15;
  const fromZ = serverSide === 0 ? 7.45 : -7.45;
  const fromY = 0.78;

  const isSecondServe = serveNumber === 2;
  const risk = isSecondServe ? 0.35 : 1.0;
  const err = preset.errorSigma * 0.45 * risk;

  // Target deep inside diagonal service box (with occasional aggressive 1st-serve net/mesh risk)
  const aggressiveFirst = !isSecondServe && rng.chance(0.06);
  const baseTargetX = targetXSign * rng.range(1.65, aggressiveFirst ? 4.35 : 3.85);
  const baseTargetZ = (targetSide === 0 ? 1 : -1) * rng.range(4.9, 6.45);
  const tx = clamp(baseTargetX + rng.range(-err, err), targetXSign > 0 ? 0.25 : -4.92, targetXSign > 0 ? 4.92 : -0.25);
  const tz = (targetSide === 0 ? 1 : -1) * clamp(Math.abs(baseTargetZ) + rng.range(-err, err), 2.5, 6.95);

  const solved = solveBallisticShot(
    { x: fromX, y: fromY, z: fromZ },
    { x: tx, y: 0.04, z: tz },
    {
      flightTime: isSecondServe ? 0.86 : 0.74,
      topspin: -0.25,
      sidespin: serverXSign * 0.25,
      minNetClearance: isSecondServe ? 0.26 : aggressiveFirst ? 0.02 : 0.14
    }
  );

  return {
    from: { x: fromX, y: fromY, z: fromZ },
    vel: solved.vel,
    spin: solved.spin,
    topspinFactor: solved.topspinFactor
  };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
