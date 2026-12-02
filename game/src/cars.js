// Car classes and the arcade physics step.
//
// Three cars that drive differently and read differently from above: the Kestrel F open-wheeler
// (light, high grip, modest top speed), the Vantara GT coupe (balanced, fastest in a straight
// line) and the Bromo Hatch rally car (quick off the line, happy to slide). Physics splits the
// velocity into forward and lateral parts; grip bleeds the lateral part away, the handbrake
// drops grip so the car drifts, and grass or barriers answer through the race module.

export const CAR_CLASSES = [
  {
    id: 'kestrel-f',
    name: 'Kestrel F',
    kind: 'Open-wheel formula',
    blurb: 'Light and grippy. Corners like it is on rails, gives a little back on the straights.',
    topSpeed: 628,
    acceleration: 318,
    brakePower: 560,
    grip: 9.6,
    driftGrip: 3.4,
    turnRate: 2.75,
    length: 46,
    width: 24,
  },
  {
    id: 'vantara-gt',
    name: 'Vantara GT',
    kind: 'GT coupe',
    blurb: 'The all-rounder. Highest top speed of the three, calm under braking.',
    topSpeed: 684,
    acceleration: 272,
    brakePower: 600,
    grip: 8.1,
    driftGrip: 2.9,
    turnRate: 2.38,
    length: 44,
    width: 23,
  },
  {
    id: 'bromo-hatch',
    name: 'Bromo Hatch',
    kind: 'Rally hatch',
    blurb: 'Fastest launch, loosest rear end. Made for handbrake turns at the hairpin.',
    topSpeed: 604,
    acceleration: 352,
    brakePower: 540,
    grip: 6.9,
    driftGrip: 2.1,
    turnRate: 2.95,
    length: 40,
    width: 22,
  },
];

/** Display speed in km/h for a world-units-per-second velocity. */
export function speedKmh(unitsPerSecond) {
  return Math.round(Math.abs(unitsPerSecond) * 0.42);
}

/** Fresh car state on the grid. `spec` is one of CAR_CLASSES. */
export function createCar(spec, driverName, color, isPlayer) {
  return {
    spec,
    driverName,
    color,
    isPlayer,
    x: 0, y: 0,
    heading: 0,
    vx: 0, vy: 0,
    steerVisual: 0,
    slip: 0,
    drifting: false,
    offTrack: false,
    trackIndex: 0,
    s: 0,
    lateral: 0,
    lap: 1,
    checkpointsHit: 0,
    totalProgress: 0,
    lapStartTime: 0,
    lastLapTime: null,
    bestLapTime: null,
    finished: false,
    finishTime: null,
    finishOrder: 0,
    ghostTime: 0,
    wheelSpin: 0,
  };
}

/** Forward speed component along the car's heading (negative when reversing). */
export function forwardSpeed(car) {
  return car.vx * Math.cos(car.heading) + car.vy * Math.sin(car.heading);
}

/** Speed magnitude regardless of direction. */
export function carSpeed(car) {
  return Math.hypot(car.vx, car.vy);
}

/**
 * Advance one car by dt under `input` ({ throttle -1..1, steer -1..1, handbrake }).
 * `surface` carries the race module's verdict for this step: on grass the car drags and its
 * top speed drops, which is what makes cutting a corner a bad trade.
 */
export function stepCarPhysics(car, input, dt, surface) {
  const spec = car.spec;
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  const rx = -fy;
  const ry = fx;
  let vf = car.vx * fx + car.vy * fy;
  let vl = car.vx * rx + car.vy * ry;

  const topSpeed = surface.offTrack ? spec.topSpeed * 0.42 : spec.topSpeed;
  if (input.throttle > 0) {
    const headroom = Math.max(0, 1 - vf / topSpeed);
    vf += spec.acceleration * input.throttle * (0.35 + 0.65 * headroom) * dt;
  } else if (input.throttle < 0) {
    if (vf > 12) vf -= spec.brakePower * -input.throttle * dt;
    else vf = Math.max(vf + spec.acceleration * 0.55 * input.throttle * dt, -110);
  }
  // Rolling drag plus a soft cap so top speed is a feel, not a wall.
  vf -= vf * (surface.offTrack ? 0.9 : 0.16) * dt;
  if (vf > topSpeed) vf -= (vf - topSpeed) * 2.2 * dt;

  const grip = input.handbrake ? spec.driftGrip : spec.grip;
  const lateralBleed = Math.exp(-grip * dt);
  vl *= lateralBleed;
  if (input.handbrake) vf -= vf * 0.55 * dt;

  car.vx = fx * vf + rx * vl;
  car.vy = fy * vf + ry * vl;

  // Steering bites harder at speed, then fades a little at the very top so straights stay calm.
  const speedFactor = Math.min(1, Math.abs(vf) / 140) * (1 - 0.25 * Math.min(1, Math.abs(vf) / spec.topSpeed));
  const turnBoost = input.handbrake ? 1.45 : 1;
  car.heading += input.steer * spec.turnRate * turnBoost * speedFactor * Math.sign(vf || 1) * dt;
  car.steerVisual += (input.steer - car.steerVisual) * Math.min(1, dt * 14);

  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.wheelSpin += vf * dt * 0.09;

  // Slip angle between heading and travel direction: the drift signal for smoke, sound and HUD.
  const speed = Math.hypot(car.vx, car.vy);
  car.slip = speed > 30 ? Math.abs(Math.atan2(vl, Math.abs(vf) + 1)) : 0;
  car.drifting = car.slip > 0.32 && speed > 150;
  car.offTrack = surface.offTrack;
}

/** Put a car back on the centreline, stopped, facing along the road. Used by the R reset. */
export function resetCarToTrack(car, trackPoint) {
  car.x = trackPoint.x;
  car.y = trackPoint.y;
  car.heading = Math.atan2(trackPoint.ty, trackPoint.tx);
  car.vx = 0;
  car.vy = 0;
  car.slip = 0;
  car.drifting = false;
  car.ghostTime = 1.2;
}
