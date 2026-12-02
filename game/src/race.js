// Race state: grid, countdown, laps, positions, collisions and the finish.
//
// The race runs on a fixed 1/60 s step. Every car is located on the spline each step; progress
// is lap length times completed laps plus arc length, guarded by checkpoints so cutting across
// the infield cannot fake a lap. Positions sort by progress, finished cars by finish time.
// The finish line means something here: crossing it on the last lap ends that car's race, and
// the results table is built from real crossing times.

import { buildClosedSpline, locateOnTrack, pointAtDistance } from './tracks.js';
import { CAR_CLASSES, createCar, resetCarToTrack, stepCarPhysics } from './cars.js';
import { AI_DRIVERS, aiSteeringInput } from './ai.js';

export const STEP = 1 / 60;
export const TOTAL_LAPS = 3;
export const PLAYER_COLOR = '#ff6b4a';

export const RACE_EVENTS = {
  COUNTDOWN_TICK: 1,
  GO: 2,
  LAP_DONE: 4,
  FINAL_LAP: 8,
  PLAYER_FINISHED: 16,
  RACE_OVER: 32,
  BARRIER_HIT: 64,
};

/** Deterministic random source so screenshot scenes and tests replay identically. */
export function createSeededRandom(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** Place the six cars on the starting grid behind the line, two abreast. */
function placeOnGrid(race) {
  race.cars.forEach((car, i) => {
    const row = Math.floor(i / 2);
    const col = i % 2 === 0 ? -34 : 34;
    const s = race.track.length - 90 - row * 62;
    const p = pointAtDistance(race.track, s);
    car.x = p.x + p.nx * col;
    car.y = p.y + p.ny * col;
    car.heading = Math.atan2(p.ty, p.tx);
    car.vx = 0; car.vy = 0;
    car.trackIndex = p.index;
    car.s = s;
    car.lateral = col;
    car.lap = 1;
    car.checkpointsHit = 0;
    car.totalProgress = s - race.track.length;
    car.startProgress = car.totalProgress;
    car.lapStartTime = 0;
    car.lastLapTime = null;
    car.bestLapTime = null;
    car.finished = false;
    car.finishTime = null;
    car.finishOrder = 0;
    car.ghostTime = 0;
  });
}

/**
 * A fresh race on `trackDef` with the player in `playerClassIndex`. Grid order puts the player
 * fourth, so the start is a fight, not a parade.
 */
export function createRace(trackDef, playerClassIndex, seed) {
  const track = buildClosedSpline(trackDef);
  const cars = [];
  const player = createCar(CAR_CLASSES[playerClassIndex], 'You', PLAYER_COLOR, true);
  const grid = [AI_DRIVERS[0], AI_DRIVERS[2], AI_DRIVERS[4], null, AI_DRIVERS[1], AI_DRIVERS[3]];
  for (const slot of grid) {
    if (slot === null) cars.push(player);
    else cars.push(createCar(CAR_CLASSES[slot.carClass], slot.name, slot.color, false));
  }
  const drivers = new Map();
  cars.forEach((car) => {
    if (!car.isPlayer) drivers.set(car, AI_DRIVERS.find((d) => d.name === car.driverName));
  });
  const race = {
    track,
    cars,
    player,
    drivers,
    random: createSeededRandom(seed),
    phase: 'countdown',
    countdownTime: 0,
    countdownStage: 0,
    time: 0,
    goFlashTime: 0,
    bannerText: '',
    bannerTime: 0,
    results: null,
    resultsAt: 0,
    playerPosition: 4,
    shake: 0,
    skidMarks: [],
    particles: [],
    events: 0,
    finishCount: 0,
  };
  placeOnGrid(race);
  updatePositions(race);
  return race;
}

/** Push two overlapping cars apart and trade a little speed, so contact reads as a nudge. */
function resolveCarContact(a, b) {
  if (a.ghostTime > 0 || b.ghostTime > 0) return;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const minDist = 30;
  if (dist === 0 || dist >= minDist) return;
  const push = (minDist - dist) / 2;
  const ux = dx / dist;
  const uy = dy / dist;
  a.x -= ux * push; a.y -= uy * push;
  b.x += ux * push; b.y += uy * push;
  const rel = (b.vx - a.vx) * ux + (b.vy - a.vy) * uy;
  if (rel < 0) {
    a.vx += ux * rel * 0.4; a.vy += uy * rel * 0.4;
    b.vx -= ux * rel * 0.4; b.vy -= uy * rel * 0.4;
  }
}

/**
 * Keep a car inside the barrier line: clamp its lateral offset, reflect the outward part of
 * its velocity with loss, and report the hit so the renderer can spark and shake.
 */
function applyBarrier(race, car) {
  const limit = race.track.halfWidth + 30;
  if (Math.abs(car.lateral) <= limit) return false;
  const p = pointAtDistance(race.track, car.s);
  const side = Math.sign(car.lateral);
  car.x = p.x + p.nx * side * limit;
  car.y = p.y + p.ny * side * limit;
  const outward = (car.vx * p.nx + car.vy * p.ny) * side;
  if (outward > 0) {
    car.vx -= p.nx * side * outward * 1.35;
    car.vy -= p.ny * side * outward * 1.35;
  }
  car.lateral = side * limit;
  return true;
}

/** Spawn one particle. Kinds: dust (grass), smoke (drift), spark (barrier scrape). */
export function spawnParticle(race, kind, x, y, vx, vy, life, size) {
  if (race.particles.length > 420) race.particles.shift();
  race.particles.push({ kind, x, y, vx, vy, life, maxLife: life, size });
}

/** Leave a skid segment under a drifting car's rear wheels; marks fade over ~18 seconds. */
function recordSkidMarks(race, car, dt) {
  if (!car.drifting && !(car.offTrack && Math.abs(car.vx) + Math.abs(car.vy) > 200)) return;
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  const rx = -fy;
  const ry = fx;
  for (const side of [-1, 1]) {
    const wx = car.x - fx * car.spec.length * 0.32 + rx * side * car.spec.width * 0.42;
    const wy = car.y - fy * car.spec.length * 0.32 + ry * side * car.spec.width * 0.42;
    race.skidMarks.push({ x: wx, y: wy, age: 0, grass: car.offTrack });
  }
  if (race.skidMarks.length > 2600) race.skidMarks.splice(0, race.skidMarks.length - 2600);
}

/** Emit dust or smoke from a car's wheels according to what the surface is doing to it. */
function emitWheelParticles(race, car, dt) {
  const speed = Math.hypot(car.vx, car.vy);
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  const bx = car.x - fx * car.spec.length * 0.4;
  const by = car.y - fy * car.spec.length * 0.4;
  if (car.drifting && race.random() < 0.95) {
    spawnParticle(race, 'smoke', bx, by, -car.vx * 0.12 + (race.random() - 0.5) * 30, -car.vy * 0.12 + (race.random() - 0.5) * 30, 0.5 + race.random() * 0.4, 5 + race.random() * 6);
  } else if (car.offTrack && speed > 90 && race.random() < 0.85) {
    spawnParticle(race, 'dust', bx, by, -car.vx * 0.18 + (race.random() - 0.5) * 40, -car.vy * 0.18 + (race.random() - 0.5) * 40, 0.5 + race.random() * 0.4, 5 + race.random() * 6);
  }
}

/** Sort cars into race order: finished by finish time, the rest by total progress. */
export function updatePositions(race) {
  const ordered = [...race.cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalProgress - a.totalProgress;
  });
  ordered.forEach((car, i) => { car.position = i + 1; });
  race.playerPosition = race.player.position;
  return ordered;
}

/** Crossings, checkpoints and lap timing for one car after it moved. */
function updateLapProgress(race, car, prevS) {
  const len = race.track.length;
  const crossedLine = prevS > len * 0.9 && car.s < len * 0.1;
  for (let c = car.checkpointsHit; c < race.track.checkpointS.length; c++) {
    if (car.s >= race.track.checkpointS[c] && prevS < race.track.checkpointS[c]) car.checkpointsHit = c + 1;
  }
  if (!crossedLine || car.checkpointsHit < race.track.checkpointS.length) return;
  car.checkpointsHit = 0;
  if (car.lap >= TOTAL_LAPS) {
    car.finished = true;
    car.finishTime = race.time;
    race.finishCount++;
    car.finishOrder = race.finishCount;
    if (car.isPlayer) race.events |= RACE_EVENTS.PLAYER_FINISHED;
    return;
  }
  const lapTime = race.time - car.lapStartTime;
  car.lastLapTime = lapTime;
  if (car.bestLapTime === null || lapTime < car.bestLapTime) car.bestLapTime = lapTime;
  car.lapStartTime = race.time;
  car.lap++;
  if (car.isPlayer) {
    race.events |= RACE_EVENTS.LAP_DONE;
    if (car.lap === TOTAL_LAPS) {
      race.events |= RACE_EVENTS.FINAL_LAP;
      race.bannerText = 'FINAL LAP';
      race.bannerTime = 2.2;
    } else {
      race.bannerText = `LAP ${car.lap}`;
      race.bannerTime = 1.8;
    }
  }
}

/** Build the results table once every car has a finish time (real or projected). */
function buildResults(race) {
  const ordered = updatePositions(race);
  race.results = ordered.map((car) => ({
    position: car.position,
    driverName: car.driverName,
    carName: car.spec.name,
    color: car.color,
    isPlayer: car.isPlayer,
    totalTime: car.finishTime,
    bestLapTime: car.bestLapTime,
    gapToWinner: car.finishTime - ordered[0].finishTime,
  }));
  race.phase = 'results';
  race.resultsAt = race.time;
  race.events |= RACE_EVENTS.RACE_OVER;
}

/**
 * Fast-forward the remaining AI cars after the player finishes, so the results table shows
 * honest times instead of guesses. Runs the same step function, just without rendering.
 */
function finishRemainingCars(race) {
  let guard = 0;
  while (race.cars.some((c) => !c.finished) && guard < 60 * 120) {
    stepRace(race, null, true);
    guard++;
  }
  for (const car of race.cars) {
    if (!car.finished) {
      car.finished = true;
      car.finishTime = race.time + Math.max(0, (TOTAL_LAPS * race.track.length + car.startProgress - car.totalProgress) / 320);
    }
  }
}

/**
 * Advance the race one fixed step. `playerInput` is null when the player car should be driven
 * by the autopilot (screenshot scenes, tests, and the victory lap after finishing).
 */
export function stepRace(race, playerInput, fastForward = false) {
  race.events = 0;
  if (race.phase === 'countdown') {
    race.countdownTime += STEP;
    const stage = Math.min(3, Math.floor(race.countdownTime / 0.85));
    if (stage !== race.countdownStage) {
      race.countdownStage = stage;
      race.events |= RACE_EVENTS.COUNTDOWN_TICK;
    }
    if (race.countdownTime >= 3.4) {
      race.phase = 'racing';
      race.time = 0;
      race.goFlashTime = 1.1;
      race.bannerText = 'GO!';
      race.bannerTime = 1.1;
      race.events |= RACE_EVENTS.GO;
      for (const car of race.cars) car.lapStartTime = 0;
    }
    return race.events;
  }
  if (race.phase === 'results') return race.events;

  race.time += STEP;
  if (race.goFlashTime > 0) race.goFlashTime -= STEP;
  if (race.bannerTime > 0) race.bannerTime -= STEP;
  if (race.shake > 0) race.shake = Math.max(0, race.shake - STEP * 2.4);

  for (const car of race.cars) {
    if (car.ghostTime > 0) car.ghostTime -= STEP;
    let input;
    if (car.isPlayer && playerInput !== null && !car.finished) input = playerInput;
    else {
      const driver = car.isPlayer
        ? { pace: 0.975, aggression: 0.65 }
        : race.drivers.get(car);
      input = aiSteeringInput(car, driver, race.track, race.cars, race.player);
    }
    if (car.finished) input = { throttle: 0.3, steer: input.steer, handbrake: false };
    const surface = { offTrack: Math.abs(car.lateral) > race.track.halfWidth };
    stepCarPhysics(car, input, STEP, surface);
    const prevS = car.s;
    const loc = locateOnTrack(race.track, car.x, car.y, car.trackIndex);
    car.trackIndex = loc.index;
    car.s = loc.s;
    car.lateral = loc.lateral;
    if (applyBarrier(race, car)) {
      if (car.isPlayer) {
        race.events |= RACE_EVENTS.BARRIER_HIT;
        race.shake = Math.min(1, race.shake + 0.55);
      }
      for (let k = 0; k < 4; k++) {
        spawnParticle(race, 'spark', car.x, car.y, (race.random() - 0.5) * 260, (race.random() - 0.5) * 260, 0.25 + race.random() * 0.2, 2.5);
      }
      const reloc = locateOnTrack(race.track, car.x, car.y, car.trackIndex);
      car.s = reloc.s;
      car.lateral = reloc.lateral;
    }
    // Progress accumulates wrapped arc-length deltas, so it stays continuous across the
    // start line (where s itself wraps from lap length back to zero).
    let deltaS = car.s - prevS;
    const lapLength = race.track.length;
    if (deltaS > lapLength / 2) deltaS -= lapLength;
    else if (deltaS < -lapLength / 2) deltaS += lapLength;
    car.totalProgress += deltaS;
    if (!car.finished) updateLapProgress(race, car, prevS);
    recordSkidMarks(race, car, STEP);
    emitWheelParticles(race, car, STEP);
  }

  for (let i = 0; i < race.cars.length; i++) {
    for (let j = i + 1; j < race.cars.length; j++) resolveCarContact(race.cars[i], race.cars[j]);
  }

  for (const mark of race.skidMarks) mark.age += STEP;
  race.skidMarks = race.skidMarks.filter((m) => m.age < 18);
  for (const p of race.particles) {
    p.life -= STEP;
    p.x += p.vx * STEP;
    p.y += p.vy * STEP;
    p.vx *= 0.96;
    p.vy *= 0.96;
  }
  race.particles = race.particles.filter((p) => p.life > 0);

  updatePositions(race);

  if (!fastForward && race.player.finished && race.phase === 'racing') {
    finishRemainingCars(race);
    buildResults(race);
  } else if (race.cars.every((c) => c.finished) && race.phase === 'racing') {
    buildResults(race);
  }
  return race.events;
}

/** Reset the player car to the centreline (R key). Costs time, saves a stuck race. */
export function resetPlayerToTrack(race) {
  const p = pointAtDistance(race.track, race.player.s);
  resetCarToTrack(race.player, p);
}

/** Format seconds as m:ss.mmm for timers and results. */
export function formatRaceTime(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}
