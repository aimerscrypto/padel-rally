import { COURT, getNetHeight } from './court.js';
import {
  FIXED_DT,
  GRAVITY,
  GLASS_RESTITUTION,
  GLASS_TANGENTIAL,
  computeShotSpin,
  createBallState,
  stepBall
} from './ballPhysics.js';

/**
 * Solve initial velocity + spin so a shot starting at `from` reaches `target`
 * with exact drag + Magnus compensation, ensuring clean net clearance.
 *
 * @param {{x:number,y:number,z:number}} from
 * @param {{x:number,y:number,z:number}} target
 * @param {object} [opts]
 * @param {number} [opts.flightTime] desired time of flight to target
 * @param {number} [opts.topspin] [-1..+1]
 * @param {number} [opts.sidespin] [-1..+1]
 * @param {number} [opts.minNetClearance] extra clearance above net tape in metres
 * @returns {{vel:{x:number,y:number,z:number}, spin:{x:number,y:number,z:number}, topspinFactor:number, flightTime:number}}
 */
export function solveBallisticShot(from, target, opts = {}) {
  const topspin = opts.topspin ?? 0;
  const sidespin = opts.sidespin ?? 0;
  const minNetClearance = opts.minNetClearance ?? 0.18;
  const dx = target.x - from.x;
  const dy = target.y - from.y;
  const dz = target.z - from.z;
  const dist = Math.hypot(dx, dz);

  let T = opts.flightTime ?? Math.max(0.42, Math.min(2.3, dist / 14.5));

  // If crossing the net (z=0), ensure flight time is large enough to clear the net
  const crossesNet = (from.z > 0 && target.z < 0) || (from.z < 0 && target.z > 0);
  if (crossesNet && Math.abs(dz) > 0.05) {
    const frac = Math.abs(from.z) / Math.abs(dz);
    const netX = from.x + dx * frac;
    const requiredNetY = getNetHeight(netX) + COURT.BALL_R + minNetClearance;
    // Check ballistic y at t = frac * T: y(t) = from.y + vy*t + 0.5*G*t^2
    // With vy = dy/T - 0.5*G*T: y(frac*T) = from.y + frac*dy - 0.5*G*T^2*frac*(1-frac)
    const linearYAtNet = from.y + frac * dy;
    const archCoeff = 0.5 * (-GRAVITY) * frac * (1 - frac);
    if (archCoeff > 0.01 && linearYAtNet + archCoeff * T * T < requiredNetY) {
      const neededT = Math.sqrt((requiredNetY - linearYAtNet) / archCoeff);
      T = Math.max(T, neededT);
    }
  }

  // Analytical guess
  let vx = dx / T;
  let vz = dz / T;
  let vy = dy / T - 0.5 * GRAVITY * T;

  const neutralRng = { range: () => 0, next: () => 0.5 };

  // 3-iteration closed-loop correction against real drag + Magnus integrator
  for (let iter = 0; iter < 3; iter++) {
    const sim = createBallState();
    sim.pos.x = from.x;
    sim.pos.y = from.y;
    sim.pos.z = from.z;
    sim.vel.x = vx;
    sim.vel.y = vy;
    sim.vel.z = vz;
    const spinData = computeShotSpin(sim.vel, topspin, sidespin);
    sim.spin = spinData.spin;
    sim.topspinFactor = spinData.topspinFactor;
    sim.active = true;

    const steps = Math.max(1, Math.round(T / FIXED_DT));
    const dt = T / steps;
    for (let s = 0; s < steps; s++) {
      stepBall(sim, dt, neutralRng);
      // Stop error accumulation if it bounced early
      if (sim.pos.y <= COURT.BALL_R + 0.005 && s < steps - 2) {
        break;
      }
    }

    const errX = target.x - sim.pos.x;
    const errY = target.y - sim.pos.y;
    const errZ = target.z - sim.pos.z;
    vx += (errX / T) * 0.85;
    vy += (errY / T) * 0.85;
    vz += (errZ / T) * 0.85;
  }

  const finalVel = { x: vx, y: vy, z: vz };
  const spinData = computeShotSpin(finalVel, topspin, sidespin);
  return {
    vel: finalVel,
    spin: spinData.spin,
    topspinFactor: spinData.topspinFactor,
    flightTime: T
  };
}

/**
 * Compute an authentic "back-wall boast" (bajada / contrapared):
 * the player hits the ball into their OWN back glass so it rebounds cleanly
 * over the net onto the opponent's side.
 *
 * @param {{x:number,y:number,z:number}} from
 * @param {{x:number,y:number,z:number}} targetOnOpp
 * @param {number} ownBackZ +9.9665 or -9.9665
 * @param {object} [opts]
 */
export function solveBackWallBoast(from, targetOnOpp, ownBackZ, opts = {}) {
  // Mirror target across own back glass, accounting for GLASS_RESTITUTION in Z
  const dFromWall = Math.abs(ownBackZ - from.z);
  const dTargetFromWall = Math.abs(ownBackZ - targetOnOpp.z);
  const effDistZ = dFromWall + dTargetFromWall / GLASS_RESTITUTION;

  const totalT = opts.flightTime ?? 1.45;
  const dirZ = Math.sign(ownBackZ - from.z) || 1;
  const vz = dirZ * (effDistZ / totalT);
  const vx = (targetOnOpp.x - from.x) / (totalT * GLASS_TANGENTIAL);

  // Height on wall stays safely below 3.0 m glass limit
  const wallT = dFromWall / Math.max(2, Math.abs(vz));
  const vy = (targetOnOpp.y - from.y - 0.5 * GRAVITY * totalT * totalT) / totalT;
  const predictedWallY = from.y + vy * wallT + 0.5 * GRAVITY * wallT * wallT;
  const clampedVy = predictedWallY > 2.65 ? vy - (predictedWallY - 2.45) / Math.max(0.15, wallT) : vy;

  const vel = { x: vx, y: clampedVy, z: vz };
  const spinData = computeShotSpin(vel, 0.1, 0);
  return {
    vel,
    spin: spinData.spin,
    topspinFactor: spinData.topspinFactor,
    flightTime: totalT
  };
}

/**
 * Compute an authentic "por tres" smash: steep downward strike that bounces
 * near the opponent's service line and kicks high (>3.0 m) out over the side wall.
 *
 * @param {{x:number,y:number,z:number}} from
 * @param {-1|1} targetWallXSign -1 or +1 side wall to exit over
 * @param {-1|1} oppZSign -1 (Team 1) or +1 (Team 0)
 */
export function solvePorTresSmash(from, targetWallXSign, oppZSign) {
  const wallSign = targetWallXSign || (from.x >= 0 ? -1 : 1);
  const bounceX = wallSign * 2.1;
  const bounceZ = oppZSign * 4.4;
  const T = 0.22;
  // Ensure ball travels laterally toward wallSign * 5.0 at ~5.5-7.5 m/s after bounce
  const rawVx = (bounceX - from.x) / T;
  const vx = rawVx * wallSign >= 4.8 && Math.abs(rawVx) <= 9.0 ? rawVx : wallSign * 6.5;
  const vz = (bounceZ - from.z) / T;
  const vy = (COURT.BALL_R - from.y) / T - 0.5 * GRAVITY * T - 0.55;
  const vel = { x: vx, y: vy, z: vz };
  const spinData = computeShotSpin(vel, 1.0, 0);
  return {
    vel,
    spin: spinData.spin,
    topspinFactor: spinData.topspinFactor,
    flightTime: T
  };
}
