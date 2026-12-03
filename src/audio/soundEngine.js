const MUTE_KEY = 'padel_rally_muted_v1';

/**
 * Procedural WebAudio SFX synthesizer (zero external audio files).
 * Quiet, crisp, satisfying padel acoustics with safe localStorage mute persistence.
 */
export function createSoundEngine() {
  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let unlocked = false;
  let muted = loadMuteState();

  function loadMuteState() {
    try {
      return localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      return false;
    }
  }

  function saveMuteState(val) {
    try {
      localStorage.setItem(MUTE_KEY, val ? '1' : '0');
    } catch {
      // Ignore in restricted iframe contexts
    }
  }

  function ensureContext(fromUserGesture = false) {
    if (muted || typeof window === 'undefined') return null;
    if (!unlocked && !fromUserGesture) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      if (!ctx) {
        ctx = new AudioCtx();
        master = ctx.createGain();
        master.gain.value = 0.42;
        master.connect(ctx.destination);
        noiseBuf = buildNoiseBuffer(ctx);
      }
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      unlocked = true;
      return ctx;
    } catch {
      unlocked = false;
      ctx = null;
      return null;
    }
  }

  function buildNoiseBuffer(audioCtx) {
    const len = audioCtx.sampleRate * 0.5;
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  function playTone(freqStart, freqEnd, dur, type = 'sine', gainPeak = 0.25, delay = 0) {
    const c = ensureContext();
    if (!c) return;
    const t = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + dur);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainPeak, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.01);
  }

  function playFilteredNoise(filterFreq, q, dur, gainPeak = 0.22, filterType = 'bandpass', delay = 0) {
    const c = ensureContext();
    if (!c || !noiseBuf) return;
    const t = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = noiseBuf;
    const filter = c.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, t);
    filter.Q.setValueAtTime(q, t);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainPeak, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(t);
    src.stop(t + dur + 0.01);
  }

  return {
    unlock() {
      ensureContext(true);
    },

    isMuted() {
      return muted;
    },

    setMuted(val) {
      muted = Boolean(val);
      saveMuteState(muted);
      if (master && ctx) {
        master.gain.setTargetAtTime(muted ? 0 : 0.42, ctx.currentTime, 0.02);
      }
      return muted;
    },

    toggleMute() {
      return this.setMuted(!muted);
    },

    /** Hollow EVA-foam padel racket "pock" */
    playHit(shotType = 'DRIVE', isPerfect = false) {
      if (muted) return;
      if (shotType === 'SMASH') {
        playTone(230, 72, 0.13, 'triangle', 0.42);
        playFilteredNoise(1400, 1.4, 0.09, 0.34);
      } else if (shotType === 'LOB') {
        playTone(320, 145, 0.09, 'sine', 0.24);
        playFilteredNoise(950, 2.0, 0.05, 0.14);
      } else if (shotType === 'BOAST') {
        playTone(270, 115, 0.10, 'triangle', 0.32);
        playFilteredNoise(1200, 1.8, 0.06, 0.20);
      } else {
        playTone(260, 105, 0.085, 'triangle', 0.30);
        playFilteredNoise(1150, 1.8, 0.055, 0.20);
      }
      if (isPerfect) {
        // Subtle crisp sparkle overtone
        playTone(1046, 1568, 0.14, 'sine', 0.14, 0.015);
        playTone(1318, 1975, 0.16, 'sine', 0.10, 0.045);
      }
    },

    playFloorBounce(speed = 5) {
      if (muted) return;
      const amp = Math.min(0.24, 0.06 + speed * 0.016);
      playTone(135, 58, 0.06, 'sine', amp);
      playFilteredNoise(550, 1.2, 0.035, amp * 0.65, 'lowpass');
    },

    /** Resonant tempered glass "thunk" */
    playGlassHit(speed = 6) {
      if (muted) return;
      const amp = Math.min(0.32, 0.08 + speed * 0.018);
      playTone(195, 92, 0.13, 'sine', amp);
      playTone(460, 340, 0.08, 'triangle', amp * 0.35);
    },

    /** Metallic wire mesh rattle */
    playMeshHit(speed = 6) {
      if (muted) return;
      const amp = Math.min(0.28, 0.09 + speed * 0.015);
      playFilteredNoise(2400, 5.5, 0.16, amp, 'bandpass');
      playFilteredNoise(4100, 6.0, 0.11, amp * 0.7, 'highpass', 0.02);
    },

    playNetClip() {
      if (muted) return;
      playFilteredNoise(1800, 3.2, 0.06, 0.16, 'bandpass');
      playTone(420, 260, 0.045, 'sine', 0.10);
    },

    playPointChime(playerWon) {
      if (muted) return;
      if (playerWon) {
        playTone(523.25, 523.25, 0.14, 'triangle', 0.18, 0);
        playTone(659.25, 659.25, 0.16, 'triangle', 0.18, 0.08);
        playTone(783.99, 783.99, 0.24, 'triangle', 0.20, 0.16);
      } else {
        playTone(392.0, 349.23, 0.16, 'sine', 0.14, 0);
        playTone(293.66, 261.63, 0.22, 'sine', 0.14, 0.11);
      }
    },

    playGoldenPointSting() {
      if (muted) return;
      playTone(440, 440, 0.14, 'triangle', 0.18, 0);
      playTone(554.37, 554.37, 0.14, 'triangle', 0.18, 0.09);
      playTone(659.25, 659.25, 0.14, 'triangle', 0.20, 0.18);
      playTone(880, 880, 0.34, 'triangle', 0.24, 0.27);
    },

    playPorTresFanfare() {
      if (muted) return;
      playTone(587.33, 587.33, 0.12, 'triangle', 0.20, 0);
      playTone(739.99, 739.99, 0.12, 'triangle', 0.20, 0.07);
      playTone(880.0, 880.0, 0.14, 'triangle', 0.22, 0.14);
      playTone(1174.66, 1174.66, 0.32, 'triangle', 0.24, 0.21);
    },

    playFaultTone() {
      if (muted) return;
      playTone(240, 175, 0.16, 'sawtooth', 0.09);
    }
  };
}
