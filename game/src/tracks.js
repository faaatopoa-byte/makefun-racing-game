// Track definitions and spline geometry for Senja GP.
//
// A track is a closed loop of control points. buildClosedSpline turns them into evenly spaced
// centreline samples with tangents and curvature, so physics, AI braking zones, checkpoints and
// the minimap all read the same measured shape. Two circuits ship with the game: Sunset Coast,
// a fast loop with a tight hairpin and a chicane, and Pine Forest, a tighter run of S-curves.

/** Road half width in world units. Cars are about 44 units long, so the road fits three abreast. */
export const ROAD_HALF_WIDTH = 96;
/** Centreline samples per circuit. 720 keeps nearest-point lookups cheap and curves smooth. */
const SAMPLE_COUNT = 720;
/** Checkpoint fractions of a lap. A lap only counts when every checkpoint was crossed in order. */
export const CHECKPOINT_FRACTIONS = [0.25, 0.5, 0.75];

export const TRACKS = [
  {
    id: 'sunset-coast',
    name: 'Sunset Coast',
    blurb: 'Long south straight, a hairpin at the east end, then a chicane on the run home.',
    ground: '#7fae56',
    groundAlt: '#74a24e',
    apron: '#d9b77c',
    points: [
      [1500, 2260], [2500, 2160], [3180, 1920], [3680, 1520],
      [3860, 1060], [3660, 700], [3320, 452], [2960, 498],
      [2760, 752], [2905, 1010], [2690, 1210], [2340, 1105],
      [1890, 852], [1390, 705], [950, 752], [605, 1005],
      [452, 1452], [425, 1810], [520, 2120],
    ],
  },
  {
    id: 'pine-forest',
    name: 'Pine Forest',
    blurb: 'Tight S-curves through the pines. Braking early wins more here than top speed.',
    ground: '#4e7d46',
    groundAlt: '#45703e',
    apron: '#8a6f4d',
    points: [
      [1320, 2160], [1910, 1860], [1760, 1410], [2160, 1055],
      [2760, 1155], [3110, 1510], [2910, 1960], [3360, 2210],
      [3910, 2060], [4060, 1510], [3710, 1105], [3910, 655],
      [3310, 405], [2610, 555], [2110, 355], [1510, 505],
      [1010, 355], [555, 605], [455, 1105], [705, 1510], [620, 2020],
    ],
  },
];

/** One Catmull-Rom segment point at t in [0,1] through p1..p2 with neighbours p0 and p3. */
function catmullRomPoint(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

/** Dense polyline points along the closed spline, before even resampling. */
function denseSplinePoints(controlPoints) {
  const n = controlPoints.length;
  const dense = [];
  const perSegment = 40;
  for (let i = 0; i < n; i++) {
    const p0 = controlPoints[(i - 1 + n) % n];
    const p1 = controlPoints[i];
    const p2 = controlPoints[(i + 1) % n];
    const p3 = controlPoints[(i + 2) % n];
    for (let j = 0; j < perSegment; j++) dense.push(catmullRomPoint(p0, p1, p2, p3, j / perSegment));
  }
  return dense;
}

/** Resample a closed polyline to `count` points spaced evenly by arc length. */
function resampleEvenly(dense, count) {
  const lengths = [0];
  let total = 0;
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1];
    const b = dense[i % dense.length];
    total += Math.hypot(b[0] - a[0], b[1] - a[1]);
    lengths.push(total);
  }
  const samples = [];
  let seg = 0;
  for (let k = 0; k < count; k++) {
    const target = (k / count) * total;
    while (seg < lengths.length - 2 && lengths[seg + 1] < target) seg++;
    const segLen = lengths[seg + 1] - lengths[seg] || 1;
    const f = (target - lengths[seg]) / segLen;
    const a = dense[seg % dense.length];
    const b = dense[(seg + 1) % dense.length];
    samples.push({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, s: target });
  }
  return { samples, length: total };
}

/**
 * Build the measured circuit: evenly spaced centreline samples, each with a unit tangent,
 * a left normal, signed curvature (1/radius, smoothed), and its arc-length position.
 * The start line sits at sample 0, which is control point 0 of the definition.
 */
export function buildClosedSpline(trackDef) {
  const { samples, length } = resampleEvenly(denseSplinePoints(trackDef.points), SAMPLE_COUNT);
  const n = samples.length;
  for (let i = 0; i < n; i++) {
    const prev = samples[(i - 1 + n) % n];
    const next = samples[(i + 1) % n];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const m = Math.hypot(dx, dy) || 1;
    samples[i].tx = dx / m;
    samples[i].ty = dy / m;
    samples[i].nx = -samples[i].ty;
    samples[i].ny = samples[i].tx;
  }
  // Curvature from the turn between neighbouring tangents, smoothed over a short window so
  // braking zones and kerbs follow the corner, not sample noise.
  const raw = samples.map((p, i) => {
    const prev = samples[(i - 1 + n) % n];
    const next = samples[(i + 1) % n];
    const cross = prev.tx * next.ty - prev.ty * next.tx;
    const dot = prev.tx * next.tx + prev.ty * next.ty;
    return Math.atan2(cross, dot) / ((length / n) * 2);
  });
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = -4; k <= 4; k++) sum += raw[(i + k + n) % n];
    samples[i].curvature = sum / 9;
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of samples) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  return {
    def: trackDef,
    samples,
    length,
    halfWidth: ROAD_HALF_WIDTH,
    bounds: { minX, minY, maxX, maxY },
    checkpointS: CHECKPOINT_FRACTIONS.map((f) => f * length),
  };
}

/** Sample at arc length s (wraps), interpolated between the two nearest samples. */
export function pointAtDistance(track, s) {
  const n = track.samples.length;
  const wrapped = ((s % track.length) + track.length) % track.length;
  const f = (wrapped / track.length) * n;
  const i = Math.floor(f) % n;
  const j = (i + 1) % n;
  const t = f - Math.floor(f);
  const a = track.samples[i];
  const b = track.samples[j];
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    tx: a.tx + (b.tx - a.tx) * t,
    ty: a.ty + (b.ty - a.ty) * t,
    nx: a.nx + (b.nx - a.nx) * t,
    ny: a.ny + (b.ny - a.ny) * t,
    curvature: a.curvature + (b.curvature - a.curvature) * t,
    index: i,
  };
}

/**
 * Locate a world position on the circuit: nearest sample index (searched in a window around
 * `hintIndex` so cars never snap across the infield), signed lateral offset from the centreline
 * (positive = left of travel), and arc length s. Falls back to a full scan when the window
 * result looks wrong, which keeps resets and teleports honest.
 */
export function locateOnTrack(track, x, y, hintIndex) {
  const samples = track.samples;
  const n = samples.length;
  const scan = (centre, radius) => {
    let best = centre;
    let bestD = Infinity;
    for (let k = -radius; k <= radius; k++) {
      const i = ((centre + k) % n + n) % n;
      const dx = x - samples[i].x;
      const dy = y - samples[i].y;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
    return { index: best, distSq: bestD };
  };
  let found = scan(hintIndex ?? 0, 40);
  if (found.distSq > 400 * 400) found = scan(0, n);
  const p = samples[found.index];
  const dx = x - p.x;
  const dy = y - p.y;
  const lateral = dx * p.nx + dy * p.ny;
  const along = dx * p.tx + dy * p.ty;
  return { index: found.index, s: p.s + along, lateral, distance: Math.abs(lateral) };
}

/** Sharpest curvature magnitude within the next `lookahead` world units from s. Drives AI braking. */
export function maxCurvatureAhead(track, s, lookahead) {
  const n = track.samples.length;
  const step = track.length / n;
  const start = Math.floor(((((s % track.length) + track.length) % track.length) / track.length) * n);
  const count = Math.max(1, Math.round(lookahead / step));
  let worst = 0;
  for (let k = 0; k <= count; k++) {
    const c = Math.abs(track.samples[(start + k) % n].curvature);
    if (c > worst) worst = c;
  }
  return worst;
}

/** True when the road bends hard enough at sample i to deserve red and white kerbs. */
export function isKerbedCorner(track, i) {
  return Math.abs(track.samples[i].curvature) > 0.0016;
}
