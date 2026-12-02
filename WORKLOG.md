# Worklog — Senja GP (best-racing-game-20261202-2000)

Built 2026-12-03 (WIB) for the make.fun best racing game bounty.

## What was built

- Top-down 2D circuit racer on canvas, own engine, no libraries. Two spline circuits
  (Sunset Coast, Pine Forest), three car classes with distinct silhouettes and handling,
  five AI rivals with racing line, braking zones, overtaking and a rubber band.
- Full race loop: menu, countdown with gantry lights, three laps with checkpoints,
  live positions, lap and best-lap timing, finish line, results table, race again.
- Feel: drift with skid marks and tyre smoke, grass drag with dust, barrier sparks and
  camera shake, speed streaks at top speed, wrong-way warning, car reset.
- Sound: WebAudio engine hum tied to revs, skid noise tied to slip, countdown, lap and
  finish chimes. No audio files.
- Screenshots staged by `game/src/shots.js`: the real simulation runs forward with an
  autopilot from a fixed seed until each moment (launch, hairpin drift, straight-line
  pack, results) is on screen.

## Verification

- `main.ts` run twice, outputs byte-identical, dossier written.
- Headless playtest (`?test=1`): countdown, lap counter increments, position changes,
  reset returns the car to the track stopped, finish produces the results table, no JS errors.
- Four screenshots inspected frame by frame against the defect checklist (motion, contact,
  HUD clearance, text overlap) before pushing.
