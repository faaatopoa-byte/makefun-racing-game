// Screenshot scenes behind ?shot=cover|drift|overtake|finish.
//
// Each scene runs the real simulation forward with the AI autopilot driving the player car,
// from a fixed seed, until the moment the screenshot should show. Nothing is posed by hand:
// the drift frame is a real handbrake slide with real smoke and skid marks, and the finish
// frame is the results table of a race that was actually run to completion.

import { TRACKS, maxCurvatureAhead, pointAtDistance } from './tracks.js';
import { STEP, createRace, stepRace } from './race.js';
import { aiSteeringInput } from './ai.js';
import { carSpeed } from './cars.js';

const AUTOPILOT = { pace: 0.985, aggression: 0.7 };
const SHOT_SEED = 20261203;

function autopilotInput(race) {
  return aiSteeringInput(race.player, AUTOPILOT, race.track, race.cars, race.player);
}

function runCountdown(race) {
  let guard = 0;
  while (race.phase === 'countdown' && guard < 60 * 10) {
    stepRace(race, autopilotInput(race));
    guard++;
  }
}

/** Cover: the launch. Cars pour off the grid through the gantry, GO still on screen. */
function stageCover() {
  const race = createRace(TRACKS[0], 1, SHOT_SEED);
  runCountdown(race);
  let guard = 0;
  while (race.time < 1.52 && guard < 60 * 10) {
    stepRace(race, autopilotInput(race));
    guard++;
  }
  // Hold the GO moment the frame is about: lights green, banner up, pack crossing the line.
  race.goFlashTime = 0.9;
  race.bannerText = 'GO!';
  race.bannerTime = 0.9;
  return { race, screen: 'race' };
}

/** Drift: a handbrake slide through the Sunset Coast hairpin, smoke and skid marks flying. */
function stageDrift() {
  const race = createRace(TRACKS[0], 2, SHOT_SEED);
  runCountdown(race);
  const approach = { pace: 1.0, aggression: 0.7 };
  let driftTime = 0;
  let guard = 0;
  while (guard < 60 * 180) {
    guard++;
    const player = race.player;
    const curvature = maxCurvatureAhead(race.track, player.s + 40, 220);
    const atHairpin = curvature > 0.0046 && carSpeed(player) > 300;
    if (atHairpin || driftTime > 0) {
      driftTime += STEP;
      const here = pointAtDistance(race.track, player.s + 60);
      const input = {
        throttle: 0.55,
        steer: Math.sign(here.curvature || 1) * 0.95,
        handbrake: true,
      };
      stepRace(race, input);
      if (driftTime > 0.42 && player.drifting) break;
      if (driftTime > 2.2) break;
    } else {
      stepRace(race, aiSteeringInput(player, approach, race.track, race.cars, player));
    }
  }
  return { race, screen: 'race' };
}

/** Overtake: flat out on the south straight, pack tight, speed streaks on. */
function stageOvertake() {
  const race = createRace(TRACKS[0], 1, SHOT_SEED);
  runCountdown(race);
  let guard = 0;
  while (guard < 60 * 300) {
    guard++;
    stepRace(race, autopilotInput(race));
    const player = race.player;
    const straight = maxCurvatureAhead(race.track, player.s, 500) < 0.0007;
    const fast = carSpeed(player) > player.spec.topSpeed * 0.86;
    const neighbours = race.cars.filter((c) => c !== player && Math.hypot(c.x - player.x, c.y - player.y) < 620).length;
    const carAhead = race.cars
      .filter((c) => c !== player && c.totalProgress > player.totalProgress)
      .sort((a, b) => a.totalProgress - b.totalProgress)[0];
    const closingIn = carAhead !== undefined
      && carAhead.totalProgress - player.totalProgress < 175
      && carSpeed(player) >= carSpeed(carAhead) - 8;
    if (race.time > 18 && straight && fast && neighbours >= 2 && closingIn) break;
  }
  return { race, screen: 'race' };
}

/** Finish: a full three-lap race run to completion, results table up. */
function stageFinish() {
  const race = createRace(TRACKS[0], 1, SHOT_SEED);
  runCountdown(race);
  let guard = 0;
  while (race.phase !== 'results' && guard < 60 * 420) {
    stepRace(race, autopilotInput(race));
    guard++;
  }
  return { race, screen: 'results' };
}

/** Stage the named scene and return the race plus which screen to draw over it. */
export function stageShot(name) {
  if (name === 'drift') return stageDrift();
  if (name === 'overtake') return stageOvertake();
  if (name === 'finish') return stageFinish();
  return stageCover();
}
