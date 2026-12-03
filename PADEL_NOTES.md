# Padel Authenticity Notes

This mini-game was engineered from the ground up around official **FIP padel rules and court physics**, rather than reskinning tennis.

---

## 1. Official 20 × 10 m Panoramic Cage Geometry
- **Playing area**: Exactly `20 m × 10 m` with service lines `6.95 m` from the net and the authentic `20 cm` center-line extension past the service lines.
- **Catenary net**: `0.88 m` high at the center rising smoothly to `0.92 m` at the steel posts.
- **Stepped glass & wire-mesh walls**:
  - **Back walls**: `3.0 m` tempered panoramic glass across the full `10 m` width, topped by `1.0 m` welded wire mesh up to `4.0 m`.
  - **Side walls**: `3.0 m` glass for the first `2.0 m` from each back wall, stepping down to `2.0 m` glass + `1.0 m` mesh for the next `2.0 m`, and `3.0 m` full wire mesh along the middle `12 m`.

## 2. Glass vs. Wire Mesh Physics (*Cristal vs. La Reja*)
- **Custom 120 Hz fixed-timestep ball physics** with gravity, quadratic air drag, and 3D Magnus spin (topspin dips and kicks forward off the turf; slice floats and skids low).
- **Tempered glass (`restitution ≈ 0.74`)**: Predictable, clean rebound with slight tangential speed loss. Balls that bounce on the floor first and hit the glass **stay in play**, enabling the signature *"let it come off the back glass"* defensive counter and even a legal **back-wall boast** (*bajada / contrapared*) off your own glass.
- **Welded wire mesh (`restitution ≈ 0.22`)**: Low bounce with a deterministic randomised deflection angle (`±22°` yaw, `±15°` pitch) and metallic rattle — attacking volleys into *la reja* die unpredictably, just like real padel.

## 3. Underarm Serve & Rules Engine
- **Underarm serve**: Server drops/bounces the ball first behind the service line (`6.95 m`) and strikes at or below waist height diagonally into the opposite service box, with **two serves per point**.
- **Serve glass vs. mesh**: After landing inside the service box, a ball rebounding off the **glass stays live**; if it touches the **wire mesh** before the second bounce, it is called a **Fault** immediately.
- **Net-clip Lets**: A serve that clips the net tape and lands cleanly in the diagonal box without hitting the mesh replays the same serve (`LET`); if it clips the net and hits the mesh, it remains a **Fault**.
- **No serve-return volleys**: Returning a serve before it bounces awards the point to the serving team.
- **Wall-before-bounce = OUT**: Any groundstroke or volley touching the opponent's glass or mesh before bouncing on their floor is immediately **OUT**.
- **Golden Point & Por Tres**: Standard games (`0–15–30–40`) resolve **40–40** via a **Golden Point** decider, and overhead smashes kicked out over the `3.0 m` side wall after bouncing are celebrated as **Por Tres** winners.

## 4. 2v2 Doubles Pair AI
- Played as authentic **2v2 doubles** (You + AI Partner vs. 2 AI Opponents) with assisted positioning so beginners can play in 5 seconds using just timing (`Tap / Space` to swing, `Hold / Shift` to lob or smash).
- Both AI pairs shift laterally together, push up to the net in tandem after deep lobs, retreat together when lobbed, angle slice volleys toward the wire mesh, and wait inside the back-glass pocket to play balls off the rebound.
