/**
 * Official FIP padel court geometry & surface classification.
 * Coordinate system (metres, Y-up):
 * - Origin (0, 0, 0) at center of court on the floor directly beneath the net.
 * - X in [-5, +5] (width = 10 m)
 * - Z in [-10, +10] (length = 20 m)
 * - Team 0 (Player + AI partner) occupies Z in [0, +10]
 * - Team 1 (AI opponents) occupies Z in [-10, 0]
 */
export const COURT = {
  HALF_W: 5.0,
  HALF_L: 10.0,
  SERVICE_Z: 6.95,
  CENTER_EXT: 0.20,
  LINE_W: 0.05,
  BALL_R: 0.0335,
  NET_CENTER_H: 0.88,
  NET_POST_H: 0.92,
  NET_TAPE_H: 0.06,
  BACK_GLASS_H: 3.0,
  BACK_TOTAL_H: 4.0,
  SIDE_GLASS_TALL_LEN: 2.0, // 0..2 m from back wall: 3 m glass
  SIDE_GLASS_TOTAL_LEN: 4.0, // 2..4 m from back wall: 2 m glass + 1 m mesh
  SIDE_GLASS_STEP_H: 2.0,
  SIDE_TOTAL_H: 3.0
};

export const SURFACE = {
  FLOOR: 'FLOOR',
  GLASS: 'GLASS',
  MESH: 'MESH',
  NET_TAPE: 'NET_TAPE',
  NET_BODY: 'NET_BODY',
  OPEN: 'OPEN'
};

/**
 * Net height at lateral coordinate x (0.88 m at center, 0.92 m at posts).
 * @param {number} x
 * @returns {number}
 */
export function getNetHeight(x) {
  const ratio = Math.min(Math.abs(x), COURT.HALF_W) / COURT.HALF_W;
  return COURT.NET_CENTER_H + (COURT.NET_POST_H - COURT.NET_CENTER_H) * (ratio * ratio);
}

/**
 * Returns which team side (0 for +Z, 1 for -Z) a z coordinate is on.
 * @param {number} z
 * @returns {0 | 1}
 */
export function sideOfZ(z) {
  return z >= 0 ? 0 : 1;
}

/**
 * Classify a wall contact at (x, y, z) on one of the 4 enclosure walls.
 * @param {'BACK_POS'|'BACK_NEG'|'SIDE_POS'|'SIDE_NEG'} wall
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @returns {'GLASS'|'MESH'|'OPEN'}
 */
export function classifyWallHit(wall, x, y, z) {
  if (y < 0) return SURFACE.GLASS;

  if (wall === 'BACK_POS' || wall === 'BACK_NEG') {
    if (y <= COURT.BACK_GLASS_H) return SURFACE.GLASS;
    if (y <= COURT.BACK_TOTAL_H) return SURFACE.MESH;
    return SURFACE.OPEN;
  }

  // Side wall: measure distance d from the nearest back wall (0..10 m)
  const d = COURT.HALF_L - Math.min(COURT.HALF_L, Math.abs(z));
  if (d <= COURT.SIDE_GLASS_TALL_LEN) {
    return y <= COURT.BACK_GLASS_H ? SURFACE.GLASS : SURFACE.OPEN;
  }
  if (d <= COURT.SIDE_GLASS_TOTAL_LEN) {
    if (y <= COURT.SIDE_GLASS_STEP_H) return SURFACE.GLASS;
    if (y <= COURT.SIDE_TOTAL_H) return SURFACE.MESH;
    return SURFACE.OPEN;
  }
  // Middle 12 m of side wall (d > 4 m): all wire mesh up to 3 m
  return y <= COURT.SIDE_TOTAL_H ? SURFACE.MESH : SURFACE.OPEN;
}

/**
 * Check if a floor bounce at (x, z) lands in the required diagonal service box.
 * Lines count as IN (generous by half-ball + line tolerance ~0.04 m).
 * @param {number} x
 * @param {number} z
 * @param {0|1} targetSide 0 = +Z half, 1 = -Z half
 * @param {-1|1} targetXSign -1 = left (-X), +1 = right (+X)
 * @returns {boolean}
 */
export function isInServiceBox(x, z, targetSide, targetXSign) {
  const tol = 0.04;
  if (Math.abs(x) > COURT.HALF_W + tol) return false;
  if (targetSide === 0) {
    if (z < -tol || z > COURT.SERVICE_Z + tol) return false;
  } else {
    if (z > tol || z < -COURT.SERVICE_Z - tol) return false;
  }
  return x * targetXSign >= -tol;
}
