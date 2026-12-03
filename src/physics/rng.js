/**
 * Deterministic Mulberry32 PRNG for reproducible physics and self-play tests.
 * @param {number} seed
 */
export function createRng(seed = 1337) {
  let state = (seed >>> 0) || 1;
  return {
    /** @returns {number} in [0, 1) */
    next() {
      state = (state + 0x6D2B79F5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    /** @returns {number} in [min, max) */
    range(min, max) {
      return min + (max - min) * this.next();
    },
    /** @returns {boolean} */
    chance(p) {
      return this.next() < p;
    },
    getSeed() {
      return state >>> 0;
    }
  };
}
