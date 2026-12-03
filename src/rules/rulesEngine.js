import { COURT, SURFACE, isInServiceBox, sideOfZ } from '../physics/court.js';

export const SCORE_LABELS = ['0', '15', '30', '40'];

export const MATCH_MODES = {
  QUICK: 'quick',
  TIEBREAK: 'tiebreak',
  RALLY: 'rally'
};

export const POINT_PHASE = {
  SERVE_READY: 'SERVE_READY',
  SERVE_BOUNCED: 'SERVE_BOUNCED',
  SERVE_FLIGHT: 'SERVE_FLIGHT',
  RALLY: 'RALLY',
  POINT_OVER: 'POINT_OVER',
  MATCH_OVER: 'MATCH_OVER'
};

/**
 * Pure, framework-free Padel Rules Engine.
 * Enforces FIP padel rules: underarm diagonal serve, 2 serves per point,
 * serve let vs serve mesh fault, glass vs mesh after bounce, wall-before-bounce out,
 * own-glass back-wall boast, double bounce, no serve-return volley,
 * Golden Point at 40-40, Tie-Break to 7 (win by 2), and Por Tres / Por Cuatro.
 */
export function createRulesEngine(options = {}) {
  let mode = options.mode || MATCH_MODES.QUICK;
  const onEvent = options.onEvent || (() => {});

  const state = {
    mode,
    points: [0, 0], // game/tiebreak points
    totalPointsPlayed: 0,
    serveNumber: 1, // 1 or 2
    serverTeam: 0, // 0 = player team, 1 = AI team
    serverPlayerIndex: 0, // 0,1 (team 0) or 2,3 (team 1)
    phase: POINT_PHASE.SERVE_READY,
    isGoldenPoint: false,
    winnerTeam: null,
    rallyShots: 0,
    bestRally: 0,
    matchOver: false,

    // Active ball-in-flight tracking
    lastHitterTeam: 0,
    bouncesOnOppSide: 0,
    waitingForNetCross: true,
    hitOwnGlass: false,
    clippedNet: false,
    serveLandedInBox: false,
    pendingServeLet: false,
    serveLetTimer: 0,
    lastPointReason: null
  };

  function emit(type, payload = {}) {
    onEvent({ ...payload, type, snapshot: getSnapshot() });
  }

  function getTargetSideAndXSign() {
    if (mode === MATCH_MODES.RALLY) {
      return {
        serverSide: 0,
        targetSide: 1,
        serverXSign: 1,
        targetXSign: -1
      };
    }
    const isEven = (state.points[0] + state.points[1]) % 2 === 0;
    const serverSide = state.serverTeam;
    const targetSide = 1 - serverSide;
    // Deuce (even): server stands on their right (+X for Team 0, -X for Team 1)
    const serverXSign = serverSide === 0 ? (isEven ? 1 : -1) : (isEven ? -1 : 1);
    const targetXSign = -serverXSign;
    return { serverSide, targetSide, serverXSign, targetXSign };
  }

  function updateServerForCurrentPoint() {
    if (mode === MATCH_MODES.QUICK) {
      state.serverTeam = 0;
      state.serverPlayerIndex = 0;
      return;
    }
    if (mode === MATCH_MODES.RALLY) {
      state.serverTeam = 0;
      state.serverPlayerIndex = 0;
      return;
    }
    // Tie-break rotation: point 0 served by P0 (1 pt), then pairs of 2: P2, P1, P3, P0...
    const total = state.points[0] + state.points[1];
    if (total === 0) {
      state.serverTeam = 0;
      state.serverPlayerIndex = 0;
    } else {
      const slot = Math.floor((total - 1) / 2) % 4;
      const order = [2, 1, 3, 0];
      state.serverPlayerIndex = order[slot];
      state.serverTeam = state.serverPlayerIndex < 2 ? 0 : 1;
    }
  }

  function resetFlightState() {
    state.bouncesOnOppSide = 0;
    state.waitingForNetCross = true;
    state.hitOwnGlass = false;
    state.clippedNet = false;
    state.serveLandedInBox = false;
    state.pendingServeLet = false;
    state.serveLetTimer = 0;
  }

  function startPoint(keepServeNumber = false) {
    if (state.matchOver) return;
    if (!keepServeNumber) {
      state.serveNumber = 1;
      state.rallyShots = 0;
    }
    updateServerForCurrentPoint();
    resetFlightState();
    state.lastHitterTeam = state.serverTeam;
    state.phase = POINT_PHASE.SERVE_READY;
    state.lastPointReason = null;

    const goldenNow = mode === MATCH_MODES.QUICK && state.points[0] === 3 && state.points[1] === 3;
    if (goldenNow && !state.isGoldenPoint) {
      state.isGoldenPoint = true;
      emit('GOLDEN_POINT');
    } else {
      state.isGoldenPoint = goldenNow;
    }

    emit('POINT_READY', {
      serveNumber: state.serveNumber,
      serverTeam: state.serverTeam,
      serverPlayerIndex: state.serverPlayerIndex,
      ...getTargetSideAndXSign()
    });
  }

  function resetMatch(newMode = mode) {
    mode = newMode;
    state.mode = newMode;
    state.points = [0, 0];
    state.totalPointsPlayed = 0;
    state.serveNumber = 1;
    state.serverTeam = 0;
    state.serverPlayerIndex = 0;
    state.isGoldenPoint = false;
    state.winnerTeam = null;
    state.rallyShots = 0;
    state.matchOver = false;
    startPoint(false);
  }

  function awardPoint(winnerTeam, reason) {
    if (state.phase === POINT_PHASE.POINT_OVER || state.phase === POINT_PHASE.MATCH_OVER) {
      return;
    }
    state.lastPointReason = reason;

    if (mode === MATCH_MODES.RALLY) {
      if (state.rallyShots > state.bestRally) {
        state.bestRally = state.rallyShots;
      }
      state.phase = POINT_PHASE.POINT_OVER;
      emit('POINT_WON', { winnerTeam, reason, rallyShots: state.rallyShots });
      return;
    }

    state.points[winnerTeam]++;
    state.totalPointsPlayed++;

    let wonMatch = false;
    if (mode === MATCH_MODES.QUICK) {
      // Standard game with Golden Point at 40-40 (3-3 -> 4 wins immediately)
      if (state.points[winnerTeam] >= 4) {
        wonMatch = true;
      }
    } else if (mode === MATCH_MODES.TIEBREAK) {
      const a = state.points[winnerTeam];
      const b = state.points[1 - winnerTeam];
      if (a >= 7 && a - b >= 2) {
        wonMatch = true;
      }
    }

    if (wonMatch) {
      state.matchOver = true;
      state.winnerTeam = winnerTeam;
      state.phase = POINT_PHASE.MATCH_OVER;
      emit('POINT_WON', { winnerTeam, reason, matchOver: true });
      emit('MATCH_OVER', { winnerTeam, reason });
    } else {
      state.phase = POINT_PHASE.POINT_OVER;
      emit('POINT_WON', { winnerTeam, reason, matchOver: false });
    }
  }

  function triggerServeFault(reason) {
    if (state.phase !== POINT_PHASE.SERVE_FLIGHT) return;
    if (mode === MATCH_MODES.RALLY) {
      // In Rally Challenge, faults softly restart the serve without ending the match
      state.phase = POINT_PHASE.POINT_OVER;
      state.lastPointReason = reason;
      emit('SERVE_FAULT', { reason, doubleFault: false, rallyRestart: true });
      return;
    }
    if (state.serveNumber === 1) {
      state.serveNumber = 2;
      state.phase = POINT_PHASE.POINT_OVER;
      state.lastPointReason = reason;
      emit('SERVE_FAULT', { reason, doubleFault: false });
    } else {
      emit('SERVE_FAULT', { reason, doubleFault: true });
      awardPoint(1 - state.serverTeam, 'DOUBLE_FAULT');
    }
  }

  function triggerServeLet() {
    if (state.phase !== POINT_PHASE.SERVE_FLIGHT) return;
    state.pendingServeLet = false;
    state.phase = POINT_PHASE.POINT_OVER;
    state.lastPointReason = 'SERVE_LET';
    emit('SERVE_LET', { serveNumber: state.serveNumber });
  }

  /**
   * Called when the server drops/bounces the ball before hitting underarm.
   */
  function notifyServeBounce() {
    if (state.phase !== POINT_PHASE.SERVE_READY) return false;
    state.phase = POINT_PHASE.SERVE_BOUNCED;
    emit('SERVE_BOUNCED');
    return true;
  }

  /**
   * Validate and start an underarm serve.
   * @param {number} hitterTeam
   * @param {{x:number,y:number,z:number}} pos
   */
  function notifyServeHit(hitterTeam, pos) {
    if (state.phase !== POINT_PHASE.SERVE_BOUNCED && state.phase !== POINT_PHASE.SERVE_READY) {
      return { ok: false, reason: 'WRONG_PHASE' };
    }
    if (hitterTeam !== state.serverTeam) {
      return { ok: false, reason: 'WRONG_SERVER' };
    }
    resetFlightState();
    state.lastHitterTeam = hitterTeam;
    state.phase = POINT_PHASE.SERVE_FLIGHT;

    // Validate underarm waist height (<= 1.10 m) & behind service line (|z| >= 6.90 m on server side)
    const onOwnSide = sideOfZ(pos.z) === hitterTeam;
    const behindServiceLine = Math.abs(pos.z) >= COURT.SERVICE_Z - 0.08;
    const underarmHeight = pos.y <= 1.12;
    if (!onOwnSide || !behindServiceLine || !underarmHeight) {
      triggerServeFault('SERVE_ILLEGAL_CONTACT');
      return { ok: false, reason: 'SERVE_ILLEGAL_CONTACT' };
    }

    emit('SERVE_STRUCK', { hitterTeam, serveNumber: state.serveNumber });
    return { ok: true };
  }

  /**
   * Called when a player strikes the ball during serve-return or rally.
   * @param {number} hitterTeam 0 or 1
   * @param {string} shotType
   */
  function notifyPlayerHit(hitterTeam, shotType = 'DRIVE') {
    if (state.phase === POINT_PHASE.SERVE_FLIGHT) {
      if (hitterTeam === state.serverTeam) {
        awardPoint(1 - hitterTeam, 'DOUBLE_HIT');
        return { ok: false, reason: 'DOUBLE_HIT' };
      }
      // Cannot volley the serve return!
      if (state.bouncesOnOppSide === 0) {
        awardPoint(state.serverTeam, 'ILLEGAL_SERVE_VOLLEY');
        return { ok: false, reason: 'ILLEGAL_SERVE_VOLLEY' };
      }
      if (state.pendingServeLet) {
        triggerServeLet();
        return { ok: false, reason: 'SERVE_LET' };
      }
      // Valid serve return -> rally begins
      state.phase = POINT_PHASE.RALLY;
    } else if (state.phase !== POINT_PHASE.RALLY) {
      return { ok: false, reason: 'WRONG_PHASE' };
    }

    if (state.rallyShots > 0 && hitterTeam === state.lastHitterTeam) {
      awardPoint(1 - hitterTeam, 'DOUBLE_HIT');
      return { ok: false, reason: 'DOUBLE_HIT' };
    }

    state.lastHitterTeam = hitterTeam;
    state.bouncesOnOppSide = 0;
    state.waitingForNetCross = true;
    state.hitOwnGlass = false;
    state.rallyShots++;
    if (mode === MATCH_MODES.RALLY && state.rallyShots > state.bestRally) {
      state.bestRally = state.rallyShots;
    }

    emit('RALLY_HIT', {
      hitterTeam,
      shotType,
      rallyShots: state.rallyShots
    });
    return { ok: true };
  }

  /**
   * Process collision events produced by ballPhysics.stepBall().
   * @param {Array<object>} events
   * @param {number} ballZ current ball Z coordinate
   */
  function processBallEvents(events, ballZ = 0) {
    if (state.phase !== POINT_PHASE.SERVE_FLIGHT && state.phase !== POINT_PHASE.RALLY) {
      return;
    }

    const oppTeam = 1 - state.lastHitterTeam;
    // Update net-cross state from ball position when inside rally
    if (state.phase === POINT_PHASE.RALLY && state.waitingForNetCross) {
      if (sideOfZ(ballZ) === oppTeam && Math.abs(ballZ) > 0.05) {
        state.waitingForNetCross = false;
      }
    }

    for (const ev of events) {
      if (state.phase === POINT_PHASE.POINT_OVER || state.phase === POINT_PHASE.MATCH_OVER) {
        break;
      }

      if (state.phase === POINT_PHASE.SERVE_FLIGHT) {
        handleServeEvent(ev);
      } else if (state.phase === POINT_PHASE.RALLY) {
        handleRallyEvent(ev, oppTeam);
      }
    }
  }

  function handleServeEvent(ev) {
    const { serverSide, targetSide, targetXSign } = getTargetSideAndXSign();

    if (ev.type === SURFACE.NET_TAPE) {
      state.clippedNet = true;
      emit('NET_CLIP', ev);
      if (!ev.wentOver) {
        triggerServeFault('SERVE_NET');
      }
      return;
    }

    if (ev.type === SURFACE.NET_BODY) {
      triggerServeFault('SERVE_NET');
      return;
    }

    if (ev.type === 'OUT_OF_COURT') {
      if (!state.serveLandedInBox) {
        triggerServeFault('SERVE_OUT');
      } else {
        // Bounced in box then flew out of court before 2nd bounce (rare monster kick)
        if (state.pendingServeLet) {
          triggerServeLet();
        } else {
          awardPoint(state.serverTeam, ev.wall === 'SIDE' ? 'POR_TRES' : 'POR_CUATRO');
        }
      }
      return;
    }

    if (ev.type === SURFACE.FLOOR) {
      if (ev.side === serverSide) {
        triggerServeFault('SERVE_NET');
        return;
      }
      // Floor bounce on receiver's side
      if (state.bouncesOnOppSide === 0) {
        state.bouncesOnOppSide = 1;
        state.waitingForNetCross = false;
        const inBox = isInServiceBox(ev.x, ev.z, targetSide, targetXSign);
        if (!inBox) {
          triggerServeFault('SERVE_OUT');
          return;
        }
        state.serveLandedInBox = true;
        if (state.clippedNet) {
          state.pendingServeLet = true;
          state.serveLetTimer = 0;
        }
        emit('SERVE_IN_BOX', ev);
      } else {
        // Second bounce on receiver's side
        state.bouncesOnOppSide++;
        if (state.pendingServeLet) {
          triggerServeLet();
        } else {
          awardPoint(state.serverTeam, 'ACE');
        }
      }
      return;
    }

    if (ev.type === SURFACE.GLASS || ev.type === SURFACE.MESH) {
      if (!state.serveLandedInBox) {
        // Hit wall before bouncing in the box
        triggerServeFault('SERVE_OUT');
        return;
      }
      if (ev.type === SURFACE.MESH) {
        // After bouncing in box, hitting the MESH on serve is always a FAULT
        triggerServeFault('SERVE_MESH_FAULT');
        return;
      }
      // Hit GLASS after bouncing in box
      if (state.pendingServeLet) {
        triggerServeLet();
        return;
      }
      // Valid serve off glass -> rally is live!
      state.phase = POINT_PHASE.RALLY;
      emit('GLASS_REBOUND', { ...ev, fromServe: true });
    }
  }

  function handleRallyEvent(ev, oppTeam) {
    const hitterTeam = state.lastHitterTeam;

    if (ev.type === SURFACE.NET_TAPE) {
      emit('NET_CLIP', ev);
      if (ev.wentOver) {
        state.waitingForNetCross = false;
      }
      return;
    }

    if (ev.type === SURFACE.NET_BODY) {
      awardPoint(oppTeam, 'NET_FAULT');
      return;
    }

    if (ev.type === 'OUT_OF_COURT') {
      if (state.bouncesOnOppSide >= 1) {
        awardPoint(hitterTeam, ev.wall === 'SIDE' ? 'POR_TRES' : 'POR_CUATRO');
      } else {
        awardPoint(oppTeam, 'OUT_DIRECT');
      }
      return;
    }

    if (ev.type === SURFACE.FLOOR) {
      if (ev.side === hitterTeam) {
        if (state.waitingForNetCross) {
          awardPoint(oppTeam, 'OWN_FLOOR_FAULT');
        } else if (state.bouncesOnOppSide >= 1) {
          // Ball bounced on opp side and spun back over the net untouched
          awardPoint(hitterTeam, 'SPIN_BACK_WINNER');
        } else {
          awardPoint(oppTeam, 'NET_FAULT');
        }
        return;
      }

      // Opponent side floor bounce
      state.waitingForNetCross = false;
      state.bouncesOnOppSide++;
      if (state.bouncesOnOppSide === 1) {
        emit('GOOD_BOUNCE', ev);
      } else if (state.bouncesOnOppSide >= 2) {
        awardPoint(hitterTeam, 'DOUBLE_BOUNCE');
      }
      return;
    }

    if (ev.type === SURFACE.GLASS || ev.type === SURFACE.MESH) {
      if (ev.side === hitterTeam && state.waitingForNetCross) {
        if (ev.type === SURFACE.GLASS) {
          // Legal back-wall boast / own-glass play!
          state.hitOwnGlass = true;
          emit('OWN_GLASS_BOAST', ev);
        } else {
          // Own mesh before crossing net = fault
          awardPoint(oppTeam, 'OWN_MESH_FAULT');
        }
        return;
      }

      // Opponent side wall contact
      state.waitingForNetCross = false;
      if (state.bouncesOnOppSide === 0) {
        // Hit opponent glass or mesh BEFORE bouncing on floor -> OUT
        awardPoint(oppTeam, 'WALL_BEFORE_BOUNCE');
      } else {
        emit(ev.type === SURFACE.GLASS ? 'GLASS_REBOUND' : 'MESH_REBOUND', ev);
      }
    }
  }

  /**
   * Advance time-based rules (such as resolving a pending serve let once clear of mesh).
   * @param {number} dt
   */
  function tick(dt) {
    if (state.phase === POINT_PHASE.SERVE_FLIGHT && state.pendingServeLet) {
      state.serveLetTimer += dt;
      if (state.serveLetTimer >= 0.32) {
        triggerServeLet();
      }
    }
  }

  /**
   * Force point continuation (e.g., after brief celebration pause).
   */
  function advanceAfterPoint() {
    if (state.matchOver) return;
    if (state.lastPointReason === 'SERVE_LET') {
      startPoint(true);
    } else if (state.phase === POINT_PHASE.POINT_OVER && state.serveNumber === 2 && state.lastPointReason?.startsWith('SERVE_')) {
      startPoint(true);
    } else {
      startPoint(false);
    }
  }

  function getScoreDisplay() {
    if (mode === MATCH_MODES.RALLY) {
      return {
        p0: String(state.rallyShots),
        p1: String(state.bestRally),
        label0: 'RALLY',
        label1: 'BEST'
      };
    }
    if (mode === MATCH_MODES.TIEBREAK) {
      return {
        p0: String(state.points[0]),
        p1: String(state.points[1])
      };
    }
    return {
      p0: SCORE_LABELS[Math.min(3, state.points[0])],
      p1: SCORE_LABELS[Math.min(3, state.points[1])]
    };
  }

  function getSnapshot() {
    const box = getTargetSideAndXSign();
    return {
      mode: state.mode,
      points: [state.points[0], state.points[1]],
      scoreDisplay: getScoreDisplay(),
      serveNumber: state.serveNumber,
      serverTeam: state.serverTeam,
      serverPlayerIndex: state.serverPlayerIndex,
      phase: state.phase,
      isGoldenPoint: state.isGoldenPoint,
      winnerTeam: state.winnerTeam,
      matchOver: state.matchOver,
      rallyShots: state.rallyShots,
      bestRally: state.bestRally,
      lastHitterTeam: state.lastHitterTeam,
      bouncesOnOppSide: state.bouncesOnOppSide,
      waitingForNetCross: state.waitingForNetCross,
      hitOwnGlass: state.hitOwnGlass,
      serveLandedInBox: state.serveLandedInBox,
      pendingServeLet: state.pendingServeLet,
      lastPointReason: state.lastPointReason,
      ...box
    };
  }

  return {
    resetMatch,
    startPoint,
    advanceAfterPoint,
    notifyServeBounce,
    notifyServeHit,
    notifyPlayerHit,
    processBallEvents,
    tick,
    awardPoint,
    getSnapshot,
    getTargetSideAndXSign
  };
}
