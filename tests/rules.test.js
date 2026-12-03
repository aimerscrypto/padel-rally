import test from 'node:test';
import assert from 'node:assert/strict';
import { COURT, SURFACE, classifyWallHit, getNetHeight, isInServiceBox } from '../src/physics/court.js';
import { MATCH_MODES, POINT_PHASE, createRulesEngine } from '../src/rules/rulesEngine.js';

function setupServe(engine, pos = { x: 2.0, y: 0.8, z: 7.4 }) {
  engine.notifyServeBounce();
  return engine.notifyServeHit(0, pos);
}

test('court geometry: net catenary and glass/mesh wall classification match FIP specs', () => {
  assert.equal(getNetHeight(0), 0.88);
  assert.equal(getNetHeight(5.0), 0.92);

  // Back walls: 0..3m glass, 3..4m mesh, >4m open
  assert.equal(classifyWallHit('BACK_NEG', 0, 2.9, -10), SURFACE.GLASS);
  assert.equal(classifyWallHit('BACK_NEG', 0, 3.5, -10), SURFACE.MESH);
  assert.equal(classifyWallHit('BACK_NEG', 0, 4.2, -10), SURFACE.OPEN);

  // Side walls: 0..2m from back = 3m glass; 2..4m = 2m glass + 1m mesh; >4m = 3m mesh
  assert.equal(classifyWallHit('SIDE_POS', 5, 2.8, -9.0), SURFACE.GLASS);
  assert.equal(classifyWallHit('SIDE_POS', 5, 1.8, -7.0), SURFACE.GLASS);
  assert.equal(classifyWallHit('SIDE_POS', 5, 2.5, -7.0), SURFACE.MESH);
  assert.equal(classifyWallHit('SIDE_POS', 5, 3.3, -7.0), SURFACE.OPEN);
  assert.equal(classifyWallHit('SIDE_POS', 5, 1.2, -2.0), SURFACE.MESH);
  assert.equal(classifyWallHit('SIDE_POS', 5, 3.2, -2.0), SURFACE.OPEN);

  // Diagonal service box
  assert.equal(isInServiceBox(-2.5, -5.0, 1, -1), true);
  assert.equal(isInServiceBox(2.5, -5.0, 1, -1), false);
  assert.equal(isInServiceBox(-2.5, -7.5, 1, -1), false);
});

test('serve rules: underarm validation and double fault awards point', () => {
  const events = [];
  const engine = createRulesEngine({ mode: MATCH_MODES.QUICK, onEvent: (e) => events.push(e) });
  engine.resetMatch(MATCH_MODES.QUICK);

  // 1st serve struck too high (> waist) -> fault, advances to 2nd serve
  const r1 = setupServe(engine, { x: 2.0, y: 1.5, z: 7.4 });
  assert.equal(r1.ok, false);
  assert.equal(engine.getSnapshot().serveNumber, 2);
  engine.advanceAfterPoint();

  // 2nd serve lands long past service line (-8.0) -> double fault -> opponent 15
  const r2 = setupServe(engine);
  assert.equal(r2.ok, true);
  engine.processBallEvents([{ type: SURFACE.FLOOR, side: 1, x: -2.0, y: 0, z: -8.0, impactSpeed: 4 }], -8.0);
  const snap = engine.getSnapshot();
  assert.deepEqual(snap.points, [0, 1]);
  assert.equal(snap.scoreDisplay.p1, '15');
});

test('serve glass vs mesh after bounce in box: glass stays in play, mesh is fault', () => {
  const events = [];
  const engine = createRulesEngine({ mode: MATCH_MODES.QUICK, onEvent: (e) => events.push(e) });
  engine.resetMatch(MATCH_MODES.QUICK);

  // Serve lands in diagonal box (-X, -Z) then hits GLASS -> transitions to RALLY (live!)
  setupServe(engine);
  engine.processBallEvents([
    { type: SURFACE.FLOOR, side: 1, x: -3.2, y: 0, z: -6.2, impactSpeed: 4 },
    { type: SURFACE.GLASS, side: 1, wallName: 'SIDE_NEG', x: -5.0, y: 1.2, z: -8.5, impactSpeed: 5 }
  ], -8.5);
  assert.equal(engine.getSnapshot().phase, POINT_PHASE.RALLY);
  assert.equal(engine.getSnapshot().serveNumber, 1);
  assert.ok(events.some((e) => e.type === 'GLASS_REBOUND'));

  // Now test serve bouncing in box then hitting side MESH -> FAULT!
  engine.resetMatch(MATCH_MODES.QUICK);
  setupServe(engine);
  engine.processBallEvents([
    { type: SURFACE.FLOOR, side: 1, x: -3.5, y: 0, z: -5.2, impactSpeed: 4 },
    { type: SURFACE.MESH, side: 1, wallName: 'SIDE_NEG', x: -5.0, y: 1.1, z: -5.8, impactSpeed: 5 }
  ], -5.8);
  assert.equal(engine.getSnapshot().phase, POINT_PHASE.POINT_OVER);
  assert.equal(engine.getSnapshot().serveNumber, 2);
  assert.equal(engine.getSnapshot().lastPointReason, 'SERVE_MESH_FAULT');
});

test('serve let: net tape clip + lands in box without mesh replays same serve; net clip + mesh = fault', () => {
  const events = [];
  const engine = createRulesEngine({ mode: MATCH_MODES.QUICK, onEvent: (e) => events.push(e) });
  engine.resetMatch(MATCH_MODES.QUICK);

  setupServe(engine);
  engine.processBallEvents([
    { type: SURFACE.NET_TAPE, x: -0.5, y: 0.89, z: 0, wentOver: true, speed: 8 },
    { type: SURFACE.FLOOR, side: 1, x: -2.0, y: 0, z: -5.0, impactSpeed: 4 }
  ], -5.0);
  engine.tick(0.35);
  assert.equal(engine.getSnapshot().lastPointReason, 'SERVE_LET');
  assert.equal(engine.getSnapshot().serveNumber, 1);

  // Replay serve: net clip + in box + hits MESH -> FAULT (advances to 2nd serve)
  engine.advanceAfterPoint();
  setupServe(engine);
  engine.processBallEvents([
    { type: SURFACE.NET_TAPE, x: -0.5, y: 0.89, z: 0, wentOver: true, speed: 8 },
    { type: SURFACE.FLOOR, side: 1, x: -3.5, y: 0, z: -4.8, impactSpeed: 4 },
    { type: SURFACE.MESH, side: 1, wallName: 'SIDE_NEG', x: -5.0, y: 1.0, z: -5.4, impactSpeed: 4 }
  ], -5.4);
  assert.equal(engine.getSnapshot().lastPointReason, 'SERVE_MESH_FAULT');
  assert.equal(engine.getSnapshot().serveNumber, 2);
});

test('serve return volley is forbidden', () => {
  const engine = createRulesEngine({ mode: MATCH_MODES.QUICK });
  engine.resetMatch(MATCH_MODES.QUICK);

  setupServe(engine);
  // Receiver hits serve before it bounces on receiver's side
  const res = engine.notifyPlayerHit(1, 'VOLLEY');
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'ILLEGAL_SERVE_VOLLEY');
  assert.deepEqual(engine.getSnapshot().points, [1, 0]);
});

test('rally rules: wall-before-bounce is OUT, double bounce loses point, own-glass boast is LEGAL', () => {
  const engine = createRulesEngine({ mode: MATCH_MODES.QUICK });
  engine.resetMatch(MATCH_MODES.QUICK);

  // Get into live rally
  setupServe(engine);
  engine.processBallEvents([{ type: SURFACE.FLOOR, side: 1, x: -2.0, y: 0, z: -5.0, impactSpeed: 4 }], -5.0);
  engine.notifyPlayerHit(1, 'DRIVE');

  // Opponent hits ball straight into Team 0 back glass before bouncing -> OUT -> point to Team 0
  engine.processBallEvents([
    { type: SURFACE.GLASS, side: 0, wallName: 'BACK_POS', x: 1.0, y: 1.5, z: 10.0, impactSpeed: 8 }
  ], 9.95);
  assert.equal(engine.getSnapshot().lastPointReason, 'WALL_BEFORE_BOUNCE');
  assert.deepEqual(engine.getSnapshot().points, [1, 0]);

  // Own-glass boast + opponent double bounce
  engine.advanceAfterPoint();
  setupServe(engine);
  engine.processBallEvents([{ type: SURFACE.FLOOR, side: 1, x: 2.0, y: 0, z: -5.0, impactSpeed: 4 }], -5.0);
  engine.notifyPlayerHit(1, 'DRIVE');
  engine.processBallEvents([{ type: SURFACE.FLOOR, side: 0, x: 2.0, y: 0, z: 7.0, impactSpeed: 4 }], 7.0);
  engine.notifyPlayerHit(0, 'BOAST');

  // Hits Team 0's own back glass BEFORE crossing net -> LEGAL!
  engine.processBallEvents([
    { type: SURFACE.GLASS, side: 0, wallName: 'BACK_POS', x: 1.8, y: 1.6, z: 10.0, impactSpeed: 7 }
  ], 9.9);
  assert.equal(engine.getSnapshot().phase, POINT_PHASE.RALLY);
  assert.equal(engine.getSnapshot().hitOwnGlass, true);

  // Travels over net and bounces twice on Team 1 side -> Team 0 wins point!
  engine.processBallEvents([
    { type: SURFACE.FLOOR, side: 1, x: -1.5, y: 0, z: -6.5, impactSpeed: 5 },
    { type: SURFACE.FLOOR, side: 1, x: -1.5, y: 0, z: -8.2, impactSpeed: 3 }
  ], -8.2);
  assert.equal(engine.getSnapshot().lastPointReason, 'DOUBLE_BOUNCE');
  assert.deepEqual(engine.getSnapshot().points, [2, 0]);
});

test('golden point at 40-40 wins match immediately on next point; por tres awards winner', () => {
  const engine = createRulesEngine({ mode: MATCH_MODES.QUICK });
  engine.resetMatch(MATCH_MODES.QUICK);

  for (const winner of [0, 1, 0, 1, 0, 1]) {
    setupServe(engine);
    engine.awardPoint(winner, 'DOUBLE_BOUNCE');
    engine.advanceAfterPoint();
  }

  const atDeuce = engine.getSnapshot();
  assert.deepEqual(atDeuce.points, [3, 3]);
  assert.equal(atDeuce.isGoldenPoint, true);
  assert.equal(atDeuce.matchOver, false);

  // Smash por tres on Golden Point! (3-3 is even/deuce -> target box is -X)
  setupServe(engine);
  engine.processBallEvents([{ type: SURFACE.FLOOR, side: 1, x: -2.0, y: 0, z: -5.0, impactSpeed: 4 }], -5.0);
  engine.notifyPlayerHit(1, 'LOB');
  engine.processBallEvents([{ type: SURFACE.FLOOR, side: 0, x: 1.5, y: 0, z: 3.5, impactSpeed: 4 }], 3.5);
  engine.notifyPlayerHit(0, 'SMASH');
  engine.processBallEvents([
    { type: SURFACE.FLOOR, side: 1, x: -2.0, y: 0, z: -4.4, impactSpeed: 9 },
    { type: 'OUT_OF_COURT', wall: 'SIDE', side: 1, x: -5.0, y: 3.4, z: -7.1 }
  ], -7.1);

  const finalSnap = engine.getSnapshot();
  assert.equal(finalSnap.lastPointReason, 'POR_TRES');
  assert.equal(finalSnap.matchOver, true);
  assert.equal(finalSnap.winnerTeam, 0);
});

test('tie-break mode: first to 7 win by 2 and 4-player serve rotation', () => {
  const engine = createRulesEngine({ mode: MATCH_MODES.TIEBREAK });
  engine.resetMatch(MATCH_MODES.TIEBREAK);

  const observedServers = [];
  for (let i = 0; i < 6; i++) {
    observedServers.push(engine.getSnapshot().serverPlayerIndex);
    engine.awardPoint(i % 2, 'ACE');
    engine.advanceAfterPoint();
  }
  assert.deepEqual(observedServers, [0, 2, 2, 1, 1, 3]);

  // Reach 6-6, then 7-6 must NOT end match, 8-6 MUST end match
  for (let i = 0; i < 6; i++) {
    engine.awardPoint(i % 2, 'ACE');
    engine.advanceAfterPoint();
  }
  assert.deepEqual(engine.getSnapshot().points, [6, 6]);
  engine.awardPoint(0, 'ACE');
  assert.equal(engine.getSnapshot().matchOver, false);
  engine.advanceAfterPoint();
  engine.awardPoint(0, 'ACE');
  assert.equal(engine.getSnapshot().matchOver, true);
  assert.equal(engine.getSnapshot().winnerTeam, 0);
});
