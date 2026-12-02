// AI drivers: follow a racing line, brake for corners, overtake, and stay in the fight.
//
// Each AI aims at a point ahead on the centreline, shifted sideways by its racing-line offset.
// The offset swings toward the inside of the next corner, and shifts again to pass a slower car.
// Target speed comes from the sharpest curvature inside the braking zone, so corners reward
// braking early. A gentle rubber band (a few percent of top speed, driven by the gap to the
// player) keeps the field close for the whole race without ever looking scripted.

import { maxCurvatureAhead, pointAtDistance } from './tracks.js';
import { carSpeed, forwardSpeed } from './cars.js';

/** Per-driver character: pace scales corner speed, aggression scales overtaking offset. */
export const AI_DRIVERS = [
  { name: 'Rani', pace: 0.978, aggression: 0.8, color: '#3a86ff', carClass: 1 },
  { name: 'Dimas', pace: 0.958, aggression: 0.55, color: '#8338ec', carClass: 0 },
  { name: 'Sari', pace: 0.968, aggression: 0.95, color: '#06d6a0', carClass: 2 },
  { name: 'Bima', pace: 0.944, aggression: 0.4, color: '#ffbe0b', carClass: 1 },
  { name: 'Laras', pace: 0.982, aggression: 0.7, color: '#ef476f', carClass: 0 },
];

/** Wrap an angle to [-PI, PI]. */
export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Corner speed for a curvature: the speed where lateral grip runs out, with the driver's pace
 * folded in. Straights (curvature near zero) return the car's top speed.
 */
export function brakingSpeedForCurvature(car, curvature, pace) {
  const gripBudget = 1350 * pace;
  if (curvature < 0.0004) return car.spec.topSpeed;
  return Math.min(car.spec.topSpeed, Math.sqrt(gripBudget / curvature));
}

/**
 * Racing-line lateral offset at arc length s: hug the inside of the corner being approached.
 * Curvature sign tells which side is inside (positive curvature turns left, inside is left).
 */
function racingLineOffset(track, s) {
  const ahead = pointAtDistance(track, s + 160);
  const inside = Math.sign(ahead.curvature) * Math.min(46, Math.abs(ahead.curvature) * 16000);
  return inside;
}

/** Sideways shift to pass the nearest slower car ahead, or 0 when the road is clear. */
function overtakingOffset(car, allCars, aggression) {
  let best = null;
  for (const other of allCars) {
    if (other === car || other.finished) continue;
    const gap = other.totalProgress - car.totalProgress;
    if (gap > 6 && gap < 150) {
      if (best === null || gap < best.gap) best = { gap, other };
    }
  }
  if (best === null) return 0;
  const side = best.other.lateral >= car.lateral ? -1 : 1;
  return side * (44 + 30 * aggression);
}

/** Rubber-band factor from the progress gap to the player, clamped to a subtle ±6 percent. */
export function rubberBandFactor(car, player) {
  if (!player || car === player) return 1;
  const gap = player.totalProgress - car.totalProgress;
  return Math.max(0.94, Math.min(1.06, 1 + (gap / 4200) * 0.06));
}

/**
 * One step of AI input for `car`. `driver` is its AI_DRIVERS entry (or a stand-in with the same
 * fields for the screenshot autopilot). Returns the same input shape the player produces.
 */
export function aiSteeringInput(car, driver, track, allCars, player) {
  const speed = carSpeed(car);
  const lookahead = 120 + speed * 0.55;
  const offset = Math.max(-58, Math.min(58,
    racingLineOffset(track, car.s) + overtakingOffset(car, allCars, driver.aggression)));
  const aimBase = pointAtDistance(track, car.s + lookahead);
  const aimX = aimBase.x + aimBase.nx * offset;
  const aimY = aimBase.y + aimBase.ny * offset;
  const desired = Math.atan2(aimY - car.y, aimX - car.x);
  const steer = Math.max(-1, Math.min(1, wrapAngle(desired - car.heading) * 2.1));

  const brakeZone = 260 + speed * 0.85;
  const worst = maxCurvatureAhead(track, car.s + 30, brakeZone);
  let targetSpeed = brakingSpeedForCurvature(car, worst, driver.pace) * rubberBandFactor(car, player);
  targetSpeed *= 1 - Math.abs(steer) * 0.12;

  const vf = forwardSpeed(car);
  let throttle;
  if (vf < targetSpeed - 6) throttle = 1;
  else if (vf > targetSpeed + 26) throttle = -1;
  else throttle = 0.25;

  // The rally car in AI hands uses the handbrake at the tightest corners, like a player would.
  const handbrake = car.spec.id === 'bromo-hatch' && worst > 0.0042 && speed > 260 && Math.abs(steer) > 0.55;
  return { throttle, steer, handbrake };
}
