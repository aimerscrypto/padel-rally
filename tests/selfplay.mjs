import assert from 'node:assert/strict';
import { SURFACE } from '../src/physics/court.js';
import { createRng } from '../src/physics/rng.js';
import {
  FIXED_DT,
  createBallState,
  predictTrajectory,
  stepBall
} from '../src/physics/ballPhysics.js';
import { MATCH_MODES, POINT_PHASE, createRulesEngine } from '../src/rules/rulesEngine.js';
import { buildAIServeShot, createPlayers, snapPlayersToServe, updateDoublesAI } from '../src/ai/padelAI.js';

const stats = {
  pointsPlayed: 0,
  totalRallyShots: 0,
  maxRallyShots: 0,
  glassRebounds: 0,
  meshHits: 0,
  lobs: 0,
  smashes: 0,
  porTres: 0,
  boasts: 0,
  lets: 0,
  goldenPoints: 0,
  faults: 0,
  reasons: {}
};

function runHeadlessBatch(mode, difficulty, targetPoints, seed) {
  const rng = createRng(seed);
  const ball = createBallState();
  const players = createPlayers();
  let pred = null;

  const rules = createRulesEngine({
    mode,
    onEvent: (ev) => {
      if (ev.type === 'GLASS_REBOUND') stats.glassRebounds++;
      if (ev.type === 'MESH_REBOUND' || ev.reason === 'SERVE_MESH_FAULT' || ev.reason === 'OWN_MESH_FAULT') stats.meshHits++;
      if (ev.type === 'SERVE_LET') stats.lets++;
      if (ev.type === 'GOLDEN_POINT') stats.goldenPoints++;
      if (ev.type === 'SERVE_FAULT') stats.faults++;
      if (ev.type === 'OWN_GLASS_BOAST') stats.boasts++;
      if (ev.type === 'RALLY_HIT') {
        if (ev.shotType === 'LOB') stats.lobs++;
        if (ev.shotType === 'SMASH') stats.smashes++;
      }
      if (ev.type === 'POINT_WON') {
        stats.pointsPlayed++;
        stats.totalRallyShots += ev.snapshot.rallyShots;
        stats.reasons[ev.reason] = (stats.reasons[ev.reason] || 0) + 1;
        if (ev.snapshot.rallyShots > stats.maxRallyShots) {
          stats.maxRallyShots = ev.snapshot.rallyShots;
        }
        if (ev.reason === 'POR_TRES') stats.porTres++;
      }
    }
  });

  rules.resetMatch(mode);

  let pointsInBatch = 0;
  let pointSimTime = 0;
  let lastEventTime = 0;
  let predCounter = 0;

  while (pointsInBatch < targetPoints) {
    const snap = rules.getSnapshot();

    if (snap.matchOver) {
      rules.resetMatch(mode);
      continue;
    }

    if (snap.phase === POINT_PHASE.POINT_OVER) {
      rules.advanceAfterPoint();
      pointSimTime = 0;
      lastEventTime = 0;
      continue;
    }

    if (snap.phase === POINT_PHASE.SERVE_READY) {
      snapPlayersToServe(players, snap);
      rules.notifyServeBounce();
      const serveShot = buildAIServeShot(rules.getSnapshot(), difficulty, rng);
      const res = rules.notifyServeHit(snap.serverTeam, serveShot.from);
      assert.equal(res.ok, true, `AI serve should be rule-valid, got ${res.reason}`);
      ball.pos = { ...serveShot.from };
      ball.vel = serveShot.vel;
      ball.spin = serveShot.spin;
      ball.topspinFactor = serveShot.topspinFactor;
      ball.active = true;
      ball.outsideCourt = false;
      pred = predictTrajectory(ball, 2.3, 1 / 45);
      pointSimTime = 0;
      lastEventTime = 0;
    }

    const evs = stepBall(ball, FIXED_DT, rng);
    if (evs.length > 0) {
      lastEventTime = pointSimTime;
    }
    rules.processBallEvents(evs, ball.pos.z);
    rules.tick(FIXED_DT);

    // Sanity assertions on ball coordinates inside court
    if (!ball.outsideCourt) {
      assert.ok(
        Math.abs(ball.pos.x) <= 5.05 && Math.abs(ball.pos.z) <= 10.05 && ball.pos.y >= 0,
        `Ball escaped court unexpectedly: ${JSON.stringify(ball.pos)}`
      );
    }

    predCounter++;
    if (predCounter >= 6) {
      predCounter = 0;
      pred = ball.active ? predictTrajectory(ball, 2.3, 1 / 45) : null;
    }

    const liveSnap = rules.getSnapshot();
    const shot = updateDoublesAI({
      players,
      ball,
      pred,
      rulesSnap: liveSnap,
      difficultyKey: difficulty,
      dt: FIXED_DT,
      rng,
      demoAutopilot: true
    });

    if (shot) {
      const hitRes = rules.notifyPlayerHit(shot.team, shot.shotType);
      if (hitRes.ok) {
        ball.vel = shot.vel;
        ball.spin = shot.spin;
        ball.topspinFactor = shot.topspinFactor;
        ball.outsideCourt = false;
        pred = predictTrajectory(ball, 2.3, 1 / 45);
        lastEventTime = pointSimTime;
      }
    }

    pointSimTime += FIXED_DT;

    // Detect stuck ball or infinite rally
    assert.ok(pointSimTime - lastEventTime < 7.5, `Stuck ball detected at t=${pointSimTime.toFixed(2)}`);
    assert.ok(liveSnap.rallyShots <= 85, `Infinite rally detected (${liveSnap.rallyShots} shots)`);

    // Validate score bounds
    assert.ok(liveSnap.points[0] >= 0 && liveSnap.points[1] >= 0, 'Negative score impossible');

    if (rules.getSnapshot().phase === POINT_PHASE.POINT_OVER || rules.getSnapshot().phase === POINT_PHASE.MATCH_OVER) {
      pointsInBatch++;
    }
  }
}

console.log('Running headless 2v2 AI self-play across Quick Match & Tie-Break (Easy / Normal / Hard)...');
runHeadlessBatch(MATCH_MODES.QUICK, 'easy', 120, 101);
runHeadlessBatch(MATCH_MODES.QUICK, 'normal', 120, 202);
runHeadlessBatch(MATCH_MODES.TIEBREAK, 'hard', 120, 303);

const avgRally = (stats.totalRallyShots / Math.max(1, stats.pointsPlayed)).toFixed(2);
console.log('Self-play PASS! Summary:');
console.log(JSON.stringify({ ...stats, avgRallyShots: Number(avgRally) }, null, 2));
