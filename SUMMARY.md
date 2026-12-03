# Padel Rally 3D — Delivery Summary

## Live Demo & Repository
- **Live Playable Link (GitHub Pages, verified HTTP 200):** https://aimerscrypto.github.io/padel-rally/
- **Public GitHub Repo:** https://github.com/aimerscrypto/padel-rally
- **Static Embed Folder (`dist/`):** **571,313 bytes (~557.9 KB total, ~150.6 KB gzipped)** — well under the 3 MB budget (`index.html` 962 B, CSS 7.40 kB, JS 562.96 kB, `.nojekyll` 0 B).
- **Gameplay Showcase Video (`gameplay.mp4`):** 22.0 s, 1280×720 H.264 @ 30 fps (**12,373,547 bytes / ~11.8 MB**).

---

## What Was Built
- **Official FIP 20 × 10 m Panoramic Padel Court (`src/physics/court.js`, `src/render/courtMesh.js`)**:
  - Exact dimensions: `20 m × 10 m` court, `6.95 m` service lines + `20 cm` center-line extension, catenary net (`0.88 m` center to `0.92 m` posts), panoramic `3 m` back glass + `1 m` wire mesh above (`4 m` total), and stepped side walls (`3 m` glass for `2 m`, `2 m` glass + `1 m` mesh for `2 m`, and `3 m` welded wire mesh across the middle `12 m`).
  - Sunlit club terrace surround with architectural perimeter walls, hedges, side-mounted floodlights, and crisp `"YOUR LOGO"` branding on the far back glass, net tape band, and title card.
- **Custom Deterministic 120 Hz Ball Physics (`src/physics/ballPhysics.js`, `src/physics/trajectory.js`, `src/physics/rng.js`)**:
  - Gravity, quadratic air drag, and 3D Magnus spin (topspin dips and kicks forward; slice floats and skids low).
  - Authentic **Glass (`e ≈ 0.74`) vs. Wire Mesh (`e ≈ 0.22`)** collision physics: glass produces clean predictable rebounds that stay in play; wire mesh produces low dead bounces with deterministic randomised deflection angles.
  - Analytical + iterative ballistic solver supporting groundstrokes, defensive lobs, underarm serves, own-glass **back-wall boasts**, and **Por Tres** side-wall smashes.
- **Pure Unit-Tested Rules Engine (`src/rules/rulesEngine.js`)**:
  - Enforces 2-tap underarm diagonal serve behind the service line, 2 serves per point, serve glass = live vs. serve mesh = fault, net-clip lets, wall-before-bounce = OUT, own-glass boasts, double bounce, no serve-return volleys, **Golden Point** at 40–40, Tie-Break to 7 (win by 2 with 4-player serve rotation), and Rally Challenge.
- **2v2 Doubles AI & Beginner-Friendly Controls (`src/ai/padelAI.js`, `src/game/gameController.js`, `src/input/inputManager.js`)**:
  - Plays as **2v2 doubles** (You + AI Partner vs. 2 AI Opponents) with synchronized pair movement (net attack vs. deep defense), lobs, volleys angled into *la reja*, and glass-rebound pocket waiting.
  - Assisted movement lets beginners play in 5 seconds: **Tap / Click / Space** to time swings (early = cross-court, late = down the line / back-wall boast, perfect = winner + hit-stop), **Hold / Right-Click / Shift** for **Lob** or overhead **Smash** (with **Por Tres** out-of-court celebration on perfect timing).
  - Toggleable 3D timing ring around the ball + 3-second first-play hint (`localStorage` wrapped in `try/catch` for sandboxed iframes).
- **Single-File Re-Branding (`src/brand.js`)**:
  - Swap `BRAND` colors, court turf color, team names, and `logoPath` in one file; CSS variables and 3D court decals update automatically.
- **Zero-Asset WebAudio SFX (`src/audio/soundEngine.js`) & Dynamic Resolution Scaling (`src/render/perfMonitor.js`)**:
  - Synthesised padel pala "pock", glass "thunk", mesh rattle, net clip, point chimes, and Golden Point sting with user-gesture unlock and persisted mute toggle.
  - Automatic pixel-ratio scaling targeting 60 fps on low-to-mid-range mobile devices, plus auto-pause on tab switch.

---

## Verification & Quality Checks
- **Unit Tests (`npm.cmd test` -> `tests/rules.test.js`):** **8/8 passing** (court geometry & FIP glass/mesh zones, underarm serve & double faults, serve glass vs. mesh after bounce, serve lets vs. net+mesh faults, illegal serve-return volley, wall-before-bounce OUT / own-glass boast / double bounce, Golden Point & Por Tres, Tie-Break win-by-2 & 4-player serve rotation).
- **Headless 2v2 AI Self-Play (`npm.cmd run selfplay` -> `tests/selfplay.mjs`):** **PASSED** across 354 points (Quick Match & Tie-Break on Easy, Normal, Hard):
  - `totalRallyShots`: 1,451 (avg `4.10`, max `53`), `glassRebounds`: 730, `meshHits`: 5, `lobs`: 286, `smashes`: 3, `boasts`: 39, `faults`: 6.
  - Zero court escapes, zero stuck balls, zero infinite rallies, zero invalid scores.
- **Playwright Visual Verification (`node scripts/verify-visuals.mjs`):** **0 console errors, 0 page errors**, verified across desktop (`1280×720`), mobile portrait (`390×844`), and mobile landscape (`844×390`).
- **Advisor Visual Review Fixes Applied:**
  - Switched back glass to panoramic corner-column design so `"YOUR LOGO"` is 100% unobstructed; made foreground top mesh subtle; moved floodlights to authentic side-wall positions; eliminated dark-blue void horizon with sunlit club terrace, greenery, and curved sky dome; consolidated 30 wire-mesh texture clones into 3 shared anti-moiré materials; upgraded players to smooth `CapsuleGeometry` silhouettes; tightened mobile/landscape HUD buttons and removed duplicate Golden Point banner.

---

## Key Decisions & Known Limits
- **Doubles (`2v2`) delivered cleanly:** Assisted positioning keeps your player focused on shot timing while your AI partner covers wide balls on the left lane cleanly.
- **Procedural 3D & WebAudio only:** Keeping all geometry, turf/mesh textures, and SFX procedural kept the entire production build at **557.8 KB** (~150 KB gzipped) with zero external network requests.
- **Known limits:**
  - In `2v2`, human lateral positioning is assisted rather than manual joystick steering so desktop and mobile one-thumb players can play immediately; adding an optional manual-movement toggle later is straightforward in `src/game/gameController.js`.
  - When `BRAND.logoPath` is set to an external image URL, it should be hosted on the same origin or serve CORS headers (`Access-Control-Allow-Origin: *`) for WebGL texture binding.

---

## Proposal Blurb (Ready to Paste on Upwork)
> Most browser "padel" demos are just reskinned tennis — I built a true 2v2 glass-cage padel mini-game with official 20 × 10 m FIP dimensions, underarm diagonal serves, Golden Point scoring, and custom 120 Hz physics that model the difference between predictable tempered glass (where balls stay alive for classic off-the-glass counters and back-wall boasts) and the welded wire mesh (*la reja*, where balls rattle and die unpredictably). It loads in under 560 KB with zero downloads, runs smoothly on mobile touch and desktop browsers, and is completely re-brandable from a single config file (`src/brand.js`) for effortless iframe embedding.

---

## Anything You Should Check
1. Open the live demo on both desktop and your phone to verify touch responsiveness and feel: **https://aimerscrypto.github.io/padel-rally/**
2. Preview **`gameplay.mp4`** in the project root before attaching it to your Upwork proposal.
3. Share **`EMBED.md`** and **`PADEL_NOTES.md`** with the client once hired if they want to self-host `dist/` or swap `src/brand.js` with their real logo and brand hex colors.
