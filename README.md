[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/faaatopoa-byte/makefun-racing-game/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/faaatopoa-byte/makefun-racing-game/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

# Senja GP: Sunset Grand Prix

A top-down circuit racer for the browser. Six cars, three laps, one hairpin that punishes anyone who brakes late. You start fourth on the grid, so the first corner is a fight, not a parade.

Two circuits ship with the game. Sunset Coast runs a long south straight into a tight hairpin at the east end, then a chicane on the way home. Pine Forest is tighter: S-curves through the trees where braking early beats top speed. Both are built from control points through a closed spline, and the same measured centreline drives the physics, the AI braking zones, the checkpoints and the minimap.

Three cars, three tempers. The Kestrel F open-wheeler corners like it is on rails and gives a little back on the straights. The Vantara GT coupe is the calm all-rounder with the highest top speed. The Bromo Hatch rally car launches hardest and slides if you look at it wrong, which makes it the hairpin specialist. Five AI rivals follow a racing line, brake for corners, move over to pass, and get a small rubber-band nudge so the field stays close for the whole race.

The race itself is complete: a countdown with start lights on the gantry, lap timing with best-lap tracking, live positions from spline progress guarded by checkpoints, a checkered finish line, and a results table with total times and gaps when you cross it for the last time. Drift with the handbrake and you leave skid marks and tyre smoke. Run wide onto the grass and the car drags and throws dust. Scrape a barrier and you get sparks, a thud and a camera shake. Engine sound, tyre squeal, countdown beeps and finish chimes are all synthesized with WebAudio. No audio files, no images, no libraries: the whole game is canvas paths and arithmetic.

## Controls

- WASD or arrow keys: drive
- Space or Shift: handbrake (drift)
- R: reset the car to the track
- P or Escape: pause
- M: sound on or off
- Mouse: click the menus, or hold the button during a race to steer toward the pointer

## Run it

Open `game/index.html` in a desktop browser, or serve the folder:

```
node serve.ts
```

then visit http://localhost:8080. Everything runs offline from the files in `game/`.

## Layout

- `game/src/tracks.js` circuit definitions, spline building, curvature and checkpoints
- `game/src/cars.js` the three car classes and the arcade physics step
- `game/src/ai.js` racing line, braking zones, overtaking and the rubber band
- `game/src/race.js` grid, countdown, laps, positions, collisions, finish and results
- `game/src/render.js` road, kerbs, gantry, car silhouettes, particles and the camera
- `game/src/hud.js` lap panel, speedometer dial, minimap, menu and results screens
- `game/src/input.js` keyboard and mouse
- `game/src/audio.js` generated engine, skid and chime sounds
- `game/src/shots.js` the deterministic scenes behind the screenshots
- `main.ts` hands the game in: copies `game/` and `screenshots/` out and writes the dossier

Built for the make.fun best racing game bounty. MIT licensed.
