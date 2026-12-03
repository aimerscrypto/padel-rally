import { COURT, SURFACE, classifyWallHit, getNetHeight, sideOfZ } from './court.js';

export const FIXED_DT = 1 / 120;
export const GRAVITY = -9.81;
export const AIR_DRAG = 0.018;
export const MAGNUS_COEFF = 0.00055;
export const MAX_MAGNUS_ACC = 4.8;
export const SPIN_AIR_DECAY = 0.14;

export const FLOOR_RESTITUTION = 0.75;
export const GLASS_RESTITUTION = 0.74;
export const GLASS_TANGENTIAL = 0.88;
export const MESH_RESTITUTION = 0.22;
export const MESH_TANGENTIAL = 0.45;

/**
 * Create a mutable ball state object.
 */
export function createBallState() {
  return {
    pos: { x: 0, y: 1.0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    spin: { x: 0, y: 0, z: 0 }, // rad/s around x,y,z
    topspinFactor: 0, // normalized [-1..+1] hint for bounce feel
    active: false,
    outsideCourt: false,
    age: 0,
    lastStepDt: FIXED_DT
  };
}

/**
 * Clone a ball state (for trajectory prediction).
 */
export function cloneBallState(ball) {
  return {
    pos: { x: ball.pos.x, y: ball.pos.y, z: ball.pos.z },
    vel: { x: ball.vel.x, y: ball.vel.y, z: ball.vel.z },
    spin: { x: ball.spin.x, y: ball.spin.y, z: ball.spin.z },
    topspinFactor: ball.topspinFactor,
    active: ball.active,
    outsideCourt: ball.outsideCourt,
    age: ball.age,
    lastStepDt: ball.lastStepDt
  };
}

/**
 * Compute 3D spin vector given shot velocity, normalized topspin (-1 slice .. +1 topspin), and sidespin.
 * @param {{x:number,y:number,z:number}} vel
 * @param {number} topspinAmt in [-1.2, 1.2], positive = topspin, negative = slice
 * @param {number} sidespinAmt in [-1, 1]
 * @returns {{spin:{x:number,y:number,z:number}, topspinFactor:number}}
 */
export function computeShotSpin(vel, topspinAmt = 0, sidespinAmt = 0) {
  const horizLen = Math.hypot(vel.x, vel.z);
  const spinRate = topspinAmt * 55; // up to ~55 rad/s (~525 rpm)
  let sx = 0;
  let sz = 0;
  if (horizLen > 0.05) {
    // cross(UP, velHoriz) = (vel.z, 0, -vel.x) / horizLen
    const ax = vel.z / horizLen;
    const az = -vel.x / horizLen;
    sx = ax * spinRate;
    sz = az * spinRate;
  }
  const sy = sidespinAmt * 28;
  return {
    spin: { x: sx, y: sy, z: sz },
    topspinFactor: Math.max(-1, Math.min(1, topspinAmt))
  };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Advance ball physics by dt (typically FIXED_DT = 1/120).
 * @param {ReturnType<createBallState>} ball
 * @param {number} dt
 * @param {{range:(a:number,b:number)=>number, next:()=>number}} rng
 * @returns {Array<object>} collision / surface events generated during this step
 */
export function stepBall(ball, dt, rng) {
  const events = [];
  if (!ball.active) return events;

  ball.age += dt;
  ball.lastStepDt = dt;

  const px0 = ball.pos.x;
  const py0 = ball.pos.y;
  const pz0 = ball.pos.z;

  const vx0 = ball.vel.x;
  const vy0 = ball.vel.y;
  const vz0 = ball.vel.z;

  const speed = Math.hypot(vx0, vy0, vz0);

  // Air drag: -k * |v| * v
  const dragScale = -AIR_DRAG * speed;
  let ax = dragScale * vx0;
  let ay = GRAVITY + dragScale * vy0;
  let az = dragScale * vz0;

  // Magnus force: k * cross(spin, vel)
  const mx = ball.spin.y * vz0 - ball.spin.z * vy0;
  const my = ball.spin.z * vx0 - ball.spin.x * vz0;
  const mz = ball.spin.x * vy0 - ball.spin.y * vx0;
  let max = MAGNUS_COEFF * mx;
  let may = MAGNUS_COEFF * my;
  let maz = MAGNUS_COEFF * mz;
  const mMag = Math.hypot(max, may, maz);
  if (mMag > MAX_MAGNUS_ACC) {
    const s = MAX_MAGNUS_ACC / mMag;
    max *= s;
    may *= s;
    maz *= s;
  }
  ax += max;
  ay += may;
  az += maz;

  // Semi-implicit Euler integration
  ball.vel.x += ax * dt;
  ball.vel.y += ay * dt;
  ball.vel.z += az * dt;

  ball.pos.x += ball.vel.x * dt;
  ball.pos.y += ball.vel.y * dt;
  ball.pos.z += ball.vel.z * dt;

  // Spin decays gently in air
  const spinDecay = Math.max(0, 1 - SPIN_AIR_DECAY * dt);
  ball.spin.x *= spinDecay;
  ball.spin.y *= spinDecay;
  ball.spin.z *= spinDecay;

  const R = COURT.BALL_R;

  // 1. Net crossing check (z = 0 plane) when inside court footprint
  if (!ball.outsideCourt && ((pz0 > 0 && ball.pos.z <= 0) || (pz0 < 0 && ball.pos.z >= 0))) {
    const denom = ball.pos.z - pz0;
    const t = Math.abs(denom) > 1e-6 ? clamp(-pz0 / denom, 0, 1) : 0.5;
    const nx = px0 + (ball.pos.x - px0) * t;
    const ny = py0 + (ball.pos.y - py0) * t;
    if (Math.abs(nx) <= COURT.HALF_W + 0.08) {
      const hNet = getNetHeight(nx);
      if (ny <= hNet + R * 0.85) {
        const tapeBottom = hNet - COURT.NET_TAPE_H;
        if (ny >= tapeBottom - R * 0.4) {
          // Net tape clip! Can trickle over or drop back depending on forward speed & height
          const fwdSpeed = Math.abs(ball.vel.z);
          const heightRatio = (ny - (tapeBottom - R * 0.4)) / (hNet + R * 0.85 - (tapeBottom - R * 0.4));
          const goesOver = fwdSpeed * 0.06 + heightRatio * 0.72 + (rng ? rng.range(-0.1, 0.14) : 0) > 0.56;
          if (goesOver) {
            ball.pos.z = Math.sign(ball.vel.z) * (R + 0.02);
            ball.pos.y = hNet + R + 0.03;
            ball.vel.z *= 0.44;
            ball.vel.x *= 0.65;
            ball.vel.y = Math.max(1.3, Math.abs(ball.vel.y) * 0.45 + 1.15);
            ball.spin.x *= 0.2;
            ball.spin.z *= 0.2;
          } else {
            // Drops back onto hitter's side
            ball.pos.z = Math.sign(pz0 || 1) * (R + 0.03);
            ball.pos.y = Math.max(R + 0.05, ny);
            ball.vel.z = -ball.vel.z * 0.22;
            ball.vel.x *= 0.4;
            ball.vel.y = 0.55;
            ball.spin.x *= 0.2;
            ball.spin.z *= 0.2;
          }
          events.push({
            type: SURFACE.NET_TAPE,
            x: nx,
            y: hNet,
            z: 0,
            wentOver: goesOver,
            speed
          });
        } else {
          // Hit mesh body of net: dead drop on hitter's side
          ball.pos.z = Math.sign(pz0 || 1) * (R + 0.04);
          ball.pos.y = Math.max(R + 0.05, ny);
          ball.vel.z = -ball.vel.z * 0.12;
          ball.vel.x *= 0.25;
          ball.vel.y = -0.35;
          ball.spin.x *= 0.1;
          ball.spin.z *= 0.1;
          events.push({
            type: SURFACE.NET_BODY,
            x: nx,
            y: ny,
            z: 0,
            speed
          });
        }
      }
    }
  }

  // 2. Enclosure wall checks (only while inside the cage)
  if (!ball.outsideCourt) {
    // Check back walls (z = +-10)
    const backLimit = COURT.HALF_L - R;
    if (ball.pos.z > backLimit && ball.vel.z > 0) {
      handleWallCross(ball, 'BACK_POS', backLimit, 'z', -1, pz0, px0, py0, events, rng);
    } else if (ball.pos.z < -backLimit && ball.vel.z < 0) {
      handleWallCross(ball, 'BACK_NEG', -backLimit, 'z', 1, pz0, px0, py0, events, rng);
    }

    // Check side walls (x = +-5) if still inside
    if (!ball.outsideCourt) {
      const sideLimit = COURT.HALF_W - R;
      if (ball.pos.x > sideLimit && ball.vel.x > 0) {
        handleWallCross(ball, 'SIDE_POS', sideLimit, 'x', -1, px0, pz0, py0, events, rng);
      } else if (ball.pos.x < -sideLimit && ball.vel.x < 0) {
        handleWallCross(ball, 'SIDE_NEG', -sideLimit, 'x', 1, px0, pz0, py0, events, rng);
      }
    }
  }

  // 3. Floor bounce (y = R)
  if (ball.pos.y <= R && ball.vel.y < 0) {
    const t = Math.abs(ball.pos.y - py0) > 1e-6 ? clamp((R - py0) / (ball.pos.y - py0), 0, 1) : 1;
    const bx = px0 + (ball.pos.x - px0) * t;
    const bz = pz0 + (ball.pos.z - pz0) * t;

    ball.pos.x = bx;
    ball.pos.y = R;
    ball.pos.z = bz;

    // Spin modulates restitution & tangential kick/skid
    const topspin = ball.topspinFactor;
    const eFloor = clamp(FLOOR_RESTITUTION + topspin * 0.045, 0.67, 0.81);
    const impactVy = Math.abs(ball.vel.y);

    // Surface velocity at bottom contact (r = (0, -R, 0)): v_surf = v_horiz + cross(spin, (0,-R,0))
    // cross(spin, (0,-R,0)) = (spin.z * R, 0, -spin.x * R)
    const surfVx = ball.vel.x + ball.spin.z * R;
    const surfVz = ball.vel.z - ball.spin.x * R;
    const mu = 0.24;
    ball.vel.x -= mu * surfVx;
    ball.vel.z -= mu * surfVz;

    // Topspin kicks forward slightly on bounce; slice stays noticeably lower
    if (topspin < -0.15) {
      ball.vel.y = impactVy * eFloor * 0.86;
    } else if (topspin > 0.15) {
      ball.vel.y = impactVy * eFloor * 1.04;
    } else {
      ball.vel.y = impactVy * eFloor;
    }

    // Dissipate spin partially into linear momentum
    ball.spin.x *= 0.45;
    ball.spin.z *= 0.45;
    ball.spin.y *= 0.6;
    ball.topspinFactor *= 0.4;

    if (!ball.outsideCourt) {
      events.push({
        type: SURFACE.FLOOR,
        x: bx,
        y: 0,
        z: bz,
        side: sideOfZ(bz),
        impactSpeed: impactVy
      });
    } else {
      events.push({
        type: 'OUTSIDE_FLOOR',
        x: bx,
        y: 0,
        z: bz,
        side: sideOfZ(bz),
        impactSpeed: impactVy
      });
    }
  }

  // Terminate very far out-of-court balls cleanly
  if (ball.outsideCourt && (Math.abs(ball.pos.x) > 22 || Math.abs(ball.pos.z) > 26 || ball.pos.y < -2)) {
    ball.active = false;
  }

  return events;
}

function handleWallCross(ball, wallName, limitCoord, axis, normalSign, prevAxisVal, prevOtherVal, prevY, events, rng) {
  const curAxisVal = ball.pos[axis];
  const denom = curAxisVal - prevAxisVal;
  const t = Math.abs(denom) > 1e-6 ? clamp((limitCoord - prevAxisVal) / denom, 0, 1) : 0.5;
  const hitY = prevY + (ball.pos.y - prevY) * t;
  const hitOther = prevOtherVal + ((axis === 'z' ? ball.pos.x : ball.pos.z) - prevOtherVal) * t;
  const hitX = axis === 'z' ? hitOther : limitCoord + normalSign * COURT.BALL_R * -1;
  const hitZ = axis === 'z' ? limitCoord + normalSign * COURT.BALL_R * -1 : hitOther;

  const surface = classifyWallHit(wallName, hitX, hitY, hitZ);
  const side = wallName.includes('POS') ? 0 : 1; // for back wall: +Z is 0, -Z is 1
  const wallSide = sideOfZ(hitZ);

  if (surface === SURFACE.OPEN) {
    // Ball clears the wall out of the court!
    ball.outsideCourt = true;
    events.push({
      type: 'OUT_OF_COURT',
      wall: wallName.startsWith('BACK') ? 'BACK' : 'SIDE',
      wallName,
      side: wallSide,
      x: hitX,
      y: hitY,
      z: hitZ
    });
    return;
  }

  // Clamp position inside wall
  ball.pos[axis] = limitCoord;
  const impactSpeed = Math.abs(axis === 'z' ? ball.vel.z : ball.vel.x);

  if (surface === SURFACE.GLASS) {
    if (axis === 'z') {
      ball.vel.z = normalSign * Math.abs(ball.vel.z) * GLASS_RESTITUTION;
      ball.vel.x *= GLASS_TANGENTIAL;
    } else {
      ball.vel.x = normalSign * Math.abs(ball.vel.x) * GLASS_RESTITUTION;
      ball.vel.z *= GLASS_TANGENTIAL;
    }
    // Slice drops downward slightly off glass; topspin climbs slightly
    ball.vel.y = ball.vel.y * 0.88 + ball.topspinFactor * 0.55;
    ball.spin.x *= 0.5;
    ball.spin.y *= 0.5;
    ball.spin.z *= 0.5;
    ball.topspinFactor *= 0.5;

    events.push({
      type: SURFACE.GLASS,
      wallName,
      side: wallSide,
      x: hitX,
      y: hitY,
      z: hitZ,
      impactSpeed
    });
  } else {
    // WIRE MESH: low restitution + deterministic randomised deflection angle ("dies" / unpredictable)
    const speedMag = Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z);
    const yaw = rng ? rng.range(-0.38, 0.38) : 0; // +-22 deg
    const pitch = rng ? rng.range(-0.26, 0.22) : 0; // +-15 deg

    if (axis === 'z') {
      const vn = normalSign * Math.abs(ball.vel.z) * MESH_RESTITUTION;
      const vt = ball.vel.x * MESH_TANGENTIAL;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      ball.vel.z = vn * cosY - vt * sinY;
      ball.vel.x = vn * sinY + vt * cosY;
    } else {
      const vn = normalSign * Math.abs(ball.vel.x) * MESH_RESTITUTION;
      const vt = ball.vel.z * MESH_TANGENTIAL;
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      ball.vel.x = vn * cosY - vt * sinY;
      ball.vel.z = vn * sinY + vt * cosY;
    }
    ball.vel.y = ball.vel.y * 0.35 + pitch * Math.min(speedMag, 10) * 0.25 - 0.45;
    ball.spin.x *= 0.15;
    ball.spin.y *= 0.15;
    ball.spin.z *= 0.15;
    ball.topspinFactor = 0;

    events.push({
      type: SURFACE.MESH,
      wallName,
      side: wallSide,
      x: hitX,
      y: hitY,
      z: hitZ,
      impactSpeed
    });
  }
}

/**
 * Predict future trajectory of the active ball for AI & assisted player movement.
 * Does not mutate the live ball state.
 * @param {ReturnType<createBallState>} ball
 * @param {number} maxTime
 * @param {number} stepDt
 */
export function predictTrajectory(ball, maxTime = 2.6, stepDt = 1 / 60) {
  const sim = cloneBallState(ball);
  const samples = [];
  const events = [];
  let t = 0;
  let bouncesOn0 = 0;
  let bouncesOn1 = 0;
  let firstBounce = null;
  let secondBounceTime = null;
  let glassHit = null;

  // Deterministic neutral rng for rollout
  const neutralRng = { range: () => 0, next: () => 0.5 };
  const subSteps = Math.max(1, Math.round(stepDt / FIXED_DT));
  const subDt = stepDt / subSteps;

  while (t < maxTime && sim.active) {
    for (let s = 0; s < subSteps; s++) {
      const evs = stepBall(sim, subDt, neutralRng);
      for (const ev of evs) {
        const stamped = { ...ev, time: t };
        events.push(stamped);
        if (ev.type === SURFACE.FLOOR) {
          if (ev.side === 0) bouncesOn0++;
          else bouncesOn1++;
          if (!firstBounce) firstBounce = stamped;
          if ((bouncesOn0 >= 2 || bouncesOn1 >= 2) && secondBounceTime === null) {
            secondBounceTime = t;
          }
        } else if (ev.type === SURFACE.GLASS && !glassHit) {
          glassHit = stamped;
        }
      }
    }
    t += stepDt;
    samples.push({
      t,
      x: sim.pos.x,
      y: sim.pos.y,
      z: sim.pos.z,
      vx: sim.vel.x,
      vy: sim.vel.y,
      vz: sim.vel.z
    });
    if (secondBounceTime !== null && t > secondBounceTime + 0.1) break;
  }

  return {
    samples,
    events,
    firstBounce,
    glassHit,
    secondBounceTime
  };
}
