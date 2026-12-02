// World rendering: ground, road, kerbs, cars, particles and the camera.
//
// Everything is drawn with canvas paths, no image files. The camera follows the player with a
// velocity lookahead and zooms out slightly at speed, so the corner ahead stays readable.
// Cars are told apart by silhouette: open wheels and wings for the formula car, a long coupe
// cabin for the GT, a boxy hatch with a roof scoop for the rally car. Speed you can see comes
// from skid marks, tyre smoke, dust on the grass and streaks at the screen edge.

import { isKerbedCorner, pointAtDistance } from './tracks.js';
import { carSpeed } from './cars.js';
import { createSeededRandom } from './race.js';

export const VIEW_WIDTH = 1280;
export const VIEW_HEIGHT = 720;

export const PALETTE = {
  ink: '#14202b',
  panel: 'rgba(16, 28, 40, 0.86)',
  panelEdge: 'rgba(255, 246, 232, 0.16)',
  cream: '#fff6e8',
  creamDim: '#d8cbb4',
  coral: '#ff6b4a',
  amber: '#ffb703',
  asphalt: '#3c4148',
  asphaltEdge: '#f4f1e6',
  kerbRed: '#d64541',
  kerbWhite: '#f7f3e8',
  shadow: 'rgba(10, 18, 24, 0.35)',
};

/** Scenery (trees, tyre stacks) placed once per track, seeded so every visit looks the same. */
const sceneryCache = new Map();
function sceneryFor(track) {
  if (sceneryCache.has(track.def.id)) return sceneryCache.get(track.def.id);
  const random = createSeededRandom(track.def.id === 'sunset-coast' ? 1234567 : 7654321);
  const { minX, minY, maxX, maxY } = track.bounds;
  const trees = [];
  let guard = 0;
  while (trees.length < 240 && guard < 6000) {
    guard++;
    const x = minX - 500 + random() * (maxX - minX + 1000);
    const y = minY - 500 + random() * (maxY - minY + 1000);
    let clear = true;
    for (let i = 0; i < track.samples.length; i += 6) {
      const p = track.samples[i];
      const dx = x - p.x;
      const dy = y - p.y;
      if (dx * dx + dy * dy < 210 * 210) { clear = false; break; }
    }
    if (clear) trees.push({ x, y, r: 16 + random() * 26, tone: random() });
  }
  const tyres = [];
  for (let i = 0; i < track.samples.length; i += 9) {
    if (!isKerbedCorner(track, i)) continue;
    const p = track.samples[i];
    const side = p.curvature > 0 ? -1 : 1;
    tyres.push({ x: p.x + p.nx * side * (track.halfWidth + 52), y: p.y + p.ny * side * (track.halfWidth + 52) });
  }
  const scenery = { trees, tyres };
  sceneryCache.set(track.def.id, scenery);
  return scenery;
}

/** Camera state: world centre, zoom (screen px per world unit) and shake offsets. */
export function createCamera() {
  return { x: 0, y: 0, zoom: 1, shakeX: 0, shakeY: 0, time: 0 };
}

/** Follow the player with lookahead; pull back as speed rises so braking zones stay visible. */
export function updateCamera(camera, race, dt) {
  const player = race.player;
  camera.time += dt;
  const lookX = player.x + player.vx * 0.32;
  const lookY = player.y + player.vy * 0.32;
  const ease = Math.min(1, dt * 5.5);
  camera.x += (lookX - camera.x) * ease;
  camera.y += (lookY - camera.y) * ease;
  const speedRatio = Math.min(1, carSpeed(player) / player.spec.topSpeed);
  const viewWidth = 1140 + speedRatio * 300;
  camera.zoom += (VIEW_WIDTH / viewWidth - camera.zoom) * Math.min(1, dt * 2.5);
  const shake = race.shake;
  camera.shakeX = shake * 9 * Math.sin(camera.time * 71);
  camera.shakeY = shake * 7 * Math.cos(camera.time * 83);
}

/** Snap the camera onto the player (race start, resets, screenshot staging). */
export function snapCamera(camera, race) {
  camera.x = race.player.x + race.player.vx * 0.32;
  camera.y = race.player.y + race.player.vy * 0.32;
  const speedRatio = Math.min(1, carSpeed(race.player) / race.player.spec.topSpeed);
  camera.zoom = VIEW_WIDTH / (1140 + speedRatio * 300);
  camera.shakeX = 0;
  camera.shakeY = 0;
}

function worldToScreen(camera, x, y) {
  return {
    x: (x - camera.x) * camera.zoom + VIEW_WIDTH / 2 + camera.shakeX,
    y: (y - camera.y) * camera.zoom + VIEW_HEIGHT / 2 + camera.shakeY,
  };
}

function applyCamera(ctx, camera) {
  ctx.translate(VIEW_WIDTH / 2 + camera.shakeX, VIEW_HEIGHT / 2 + camera.shakeY);
  ctx.scale(camera.zoom, camera.zoom);
  ctx.translate(-camera.x, -camera.y);
}

function drawGround(ctx, race, camera) {
  const { def } = race.track;
  ctx.fillStyle = def.ground;
  ctx.fillRect(camera.x - VIEW_WIDTH, camera.y - VIEW_HEIGHT, VIEW_WIDTH * 2, VIEW_HEIGHT * 2);
  // Mowing stripes, aligned to the world so they slide past and sell the speed.
  ctx.fillStyle = def.groundAlt;
  const stripe = 260;
  const x0 = Math.floor((camera.x - VIEW_WIDTH / camera.zoom) / stripe) * stripe;
  const x1 = camera.x + VIEW_WIDTH / camera.zoom;
  for (let x = x0; x < x1; x += stripe * 2) {
    ctx.fillRect(x, camera.y - VIEW_HEIGHT / camera.zoom, stripe, (VIEW_HEIGHT * 2) / camera.zoom);
  }
}

function roadPath(ctx, track, offset) {
  ctx.beginPath();
  const n = track.samples.length;
  for (let i = 0; i <= n; i++) {
    const p = track.samples[i % n];
    const x = p.x + p.nx * offset;
    const y = p.y + p.ny * offset;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawRoad(ctx, race) {
  const track = race.track;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // Run-off apron, then asphalt, then edge lines and a dashed centreline.
  ctx.strokeStyle = track.def.apron;
  ctx.lineWidth = (track.halfWidth + 30) * 2;
  roadPath(ctx, track, 0);
  ctx.stroke();
  ctx.strokeStyle = PALETTE.asphalt;
  ctx.lineWidth = track.halfWidth * 2;
  roadPath(ctx, track, 0);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.lineWidth = track.halfWidth * 2 - 26;
  roadPath(ctx, track, 0);
  ctx.stroke();
  ctx.strokeStyle = PALETTE.asphalt;
  ctx.lineWidth = track.halfWidth * 2 - 34;
  roadPath(ctx, track, 0);
  ctx.stroke();
  for (const side of [-1, 1]) {
    ctx.strokeStyle = PALETTE.asphaltEdge;
    ctx.lineWidth = 5;
    roadPath(ctx, track, side * (track.halfWidth - 7));
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(244,241,230,0.5)';
  ctx.lineWidth = 4;
  ctx.setLineDash([26, 34]);
  roadPath(ctx, track, 0);
  ctx.stroke();
  ctx.setLineDash([]);
  drawKerbs(ctx, race);
  drawStartLine(ctx, race);
}

function drawKerbs(ctx, race) {
  const track = race.track;
  const n = track.samples.length;
  for (const side of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      if (!isKerbedCorner(track, i)) continue;
      const p = track.samples[i];
      const q = track.samples[(i + 1) % n];
      const inside = Math.sign(p.curvature) === side;
      if (!inside && Math.abs(p.curvature) < 0.0032) continue;
      ctx.strokeStyle = Math.floor(i / 3) % 2 === 0 ? PALETTE.kerbRed : PALETTE.kerbWhite;
      ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.moveTo(p.x + p.nx * side * (track.halfWidth + 4), p.y + p.ny * side * (track.halfWidth + 4));
      ctx.lineTo(q.x + q.nx * side * (track.halfWidth + 4), q.y + q.ny * side * (track.halfWidth + 4));
      ctx.stroke();
    }
  }
}

function drawStartLine(ctx, race) {
  const p = pointAtDistance(race.track, 0);
  const half = race.track.halfWidth;
  const cols = 8;
  const rows = 2;
  const cellW = (half * 2) / cols;
  const cellH = 13;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#15181d' : '#f7f3e8';
      const along = (r - 0.5) * cellH;
      const across = -half + c * cellW;
      const x = p.x + p.tx * along + p.nx * across;
      const y = p.y + p.ty * along + p.ny * across;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(p.ty, p.tx));
      ctx.fillRect(0, 0, cellH, cellW);
      ctx.restore();
    }
  }
}

/** The start gantry: posts, banner and the countdown lights, drawn over the cars passing under. */
function drawGantry(ctx, race) {
  const p = pointAtDistance(race.track, 6);
  const half = race.track.halfWidth + 26;
  const angle = Math.atan2(p.ty, p.tx);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(angle);
  ctx.fillStyle = '#232a33';
  ctx.fillRect(-7, -half - 14, 14, 26);
  ctx.fillRect(-7, half - 12, 14, 26);
  ctx.fillStyle = 'rgba(20, 32, 43, 0.94)';
  ctx.fillRect(-16, -half, 32, half * 2);
  ctx.strokeStyle = PALETTE.coral;
  ctx.lineWidth = 3;
  ctx.strokeRect(-16, -half, 32, half * 2);
  ctx.save();
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = PALETTE.cream;
  ctx.font = '700 21px "Trebuchet MS", "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SENJA GP', 0, 1);
  ctx.restore();
  // Start lights: reds fill during the countdown, green on GO.
  for (let i = 0; i < 3; i++) {
    const y = -44 + i * 44;
    let color = '#3a434e';
    if (race.phase === 'countdown' && race.countdownStage > i) color = '#e4572e';
    if (race.goFlashTime > 0) color = '#57cc5e';
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(24, y, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,246,232,0.5)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();
}

function drawSkidMarks(ctx, race) {
  for (const mark of race.skidMarks) {
    const alpha = Math.max(0, 0.55 * (1 - mark.age / 18));
    ctx.fillStyle = mark.grass ? `rgba(90, 70, 40, ${alpha})` : `rgba(18, 20, 24, ${alpha})`;
    ctx.beginPath();
    ctx.arc(mark.x, mark.y, 5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawParticles(ctx, race, kinds) {
  for (const p of race.particles) {
    if (!kinds.includes(p.kind)) continue;
    const t = p.life / p.maxLife;
    if (p.kind === 'smoke') ctx.fillStyle = `rgba(235, 232, 226, ${0.36 * t})`;
    else if (p.kind === 'dust') ctx.fillStyle = `rgba(196, 164, 106, ${0.45 * t})`;
    else ctx.fillStyle = `rgba(255, 176, 66, ${0.9 * t})`;
    const r = p.kind === 'spark' ? p.size : p.size * (1.35 - t * 0.35);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawTreesAndTyres(ctx, race) {
  const scenery = sceneryFor(race.track);
  for (const tree of scenery.trees) {
    ctx.fillStyle = PALETTE.shadow;
    ctx.beginPath();
    ctx.ellipse(tree.x + 7, tree.y + 9, tree.r, tree.r * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = tree.tone > 0.5 ? '#3f6d35' : '#35602e';
    ctx.beginPath();
    ctx.arc(tree.x, tree.y, tree.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.beginPath();
    ctx.arc(tree.x - tree.r * 0.3, tree.y - tree.r * 0.3, tree.r * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const tyre of scenery.tyres) {
    ctx.fillStyle = '#22262d';
    ctx.beginPath();
    ctx.arc(tyre.x, tyre.y, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e4572e';
    ctx.beginPath();
    ctx.arc(tyre.x, tyre.y, 5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Top-down car silhouettes. The car faces +x in local space; heading rotates it. */
export function drawCarSilhouette(ctx, car, scale = 1) {
  const spec = car.spec;
  const L = spec.length;
  const W = spec.width;
  ctx.save();
  ctx.scale(scale, scale);
  // Contact shadow first: the car must read as sitting on the road, never floating.
  ctx.fillStyle = PALETTE.shadow;
  ctx.beginPath();
  ctx.ellipse(2.5, 3.5, L * 0.54, W * 0.58, 0, 0, Math.PI * 2);
  ctx.fill();

  const wheel = (x, y, w, h, steerAngle) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(steerAngle);
    ctx.fillStyle = '#14171c';
    roundedRect(ctx, -w / 2, -h / 2, w, h, 2);
    ctx.fill();
    ctx.restore();
  };
  const steerAngle = (car.steerVisual ?? 0) * 0.38;

  if (spec.id === 'kestrel-f') {
    wheel(L * 0.34, -W * 0.52, 11, 6, steerAngle);
    wheel(L * 0.34, W * 0.52, 11, 6, steerAngle);
    wheel(-L * 0.36, -W * 0.54, 12, 7, 0);
    wheel(-L * 0.36, W * 0.54, 12, 7, 0);
    ctx.fillStyle = car.color;
    ctx.beginPath();
    ctx.moveTo(L * 0.52, 0);
    ctx.lineTo(L * 0.18, -W * 0.2);
    ctx.lineTo(-L * 0.1, -W * 0.34);
    ctx.lineTo(-L * 0.44, -W * 0.3);
    ctx.lineTo(-L * 0.44, W * 0.3);
    ctx.lineTo(-L * 0.1, W * 0.34);
    ctx.lineTo(L * 0.18, W * 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#1c2733';
    ctx.fillRect(L * 0.44, -W * 0.62, 5, W * 1.24);
    ctx.fillRect(-L * 0.5, -W * 0.58, 6, W * 1.16);
    ctx.fillStyle = '#0f141b';
    ctx.beginPath();
    ctx.ellipse(-L * 0.05, 0, L * 0.16, W * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.cream;
    ctx.fillRect(L * 0.1, -2, L * 0.34, 4);
  } else if (spec.id === 'vantara-gt') {
    wheel(L * 0.32, -W * 0.46, 10, 5, steerAngle);
    wheel(L * 0.32, W * 0.46, 10, 5, steerAngle);
    wheel(-L * 0.34, -W * 0.46, 10, 5, 0);
    wheel(-L * 0.34, W * 0.46, 10, 5, 0);
    ctx.fillStyle = car.color;
    roundedRect(ctx, -L / 2, -W / 2, L, W, 8);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    roundedRect(ctx, -L * 0.28, -W * 0.36, L * 0.52, W * 0.72, 6);
    ctx.fill();
    ctx.fillStyle = '#20303f';
    roundedRect(ctx, -L * 0.18, -W * 0.3, L * 0.34, W * 0.6, 5);
    ctx.fill();
    ctx.fillStyle = '#1c2733';
    ctx.fillRect(-L * 0.52, -W * 0.44, 5, W * 0.88);
    ctx.fillStyle = PALETTE.cream;
    ctx.fillRect(-L * 0.5, -2.2, L, 4.4);
    ctx.fillStyle = '#ffe9a8';
    ctx.fillRect(L * 0.46, -W * 0.34, 3.4, 5);
    ctx.fillRect(L * 0.46, W * 0.34 - 5, 3.4, 5);
  } else {
    wheel(L * 0.32, -W * 0.48, 10, 5.5, steerAngle);
    wheel(L * 0.32, W * 0.48, 10, 5.5, steerAngle);
    wheel(-L * 0.34, -W * 0.48, 10, 5.5, 0);
    wheel(-L * 0.34, W * 0.48, 10, 5.5, 0);
    ctx.fillStyle = car.color;
    roundedRect(ctx, -L / 2, -W / 2, L, W, 5);
    ctx.fill();
    ctx.fillStyle = '#20303f';
    roundedRect(ctx, -L * 0.3, -W * 0.38, L * 0.46, W * 0.76, 4);
    ctx.fill();
    ctx.fillStyle = car.color;
    ctx.fillRect(-L * 0.12, -W * 0.2, L * 0.14, W * 0.4);
    ctx.fillStyle = '#1c2733';
    ctx.fillRect(-L * 0.02, -3, 7, 6);
    ctx.fillStyle = PALETTE.cream;
    ctx.beginPath();
    ctx.arc(L * 0.26, 0, 5.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffe9a8';
    ctx.fillRect(L * 0.46, -W * 0.36, 3.4, 5);
    ctx.fillRect(L * 0.46, W * 0.36 - 5, 3.4, 5);
  }
  ctx.restore();
}

function drawCars(ctx, race) {
  const ordered = [...race.cars].sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
  for (const car of ordered) {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.heading);
    if (car.ghostTime > 0) ctx.globalAlpha = 0.55 + 0.3 * Math.sin(car.ghostTime * 18);
    drawCarSilhouette(ctx, car);
    ctx.restore();
    if (car.isPlayer) {
      // A small marker ring so the player car is findable in a pack at a glance.
      ctx.strokeStyle = 'rgba(255, 246, 232, 0.85)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(car.x, car.y, 34, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}

/** Screen-edge streaks that make top speed visible in a still frame. */
function drawSpeedStreaks(ctx, race, camera) {
  const ratio = Math.min(1, carSpeed(race.player) / race.player.spec.topSpeed);
  if (ratio < 0.62) return;
  const strength = (ratio - 0.62) / 0.38;
  ctx.save();
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  const t = camera.time;
  for (let i = 0; i < 18; i++) {
    const edge = i % 4;
    const phase = ((t * (0.7 + (i % 5) * 0.13) + i * 0.37) % 1);
    const len = 60 + phase * 170;
    ctx.strokeStyle = `rgba(20, 32, 43, ${0.16 + 0.2 * strength})`;
    ctx.beginPath();
    if (edge === 0) { const y = 40 + ((i * 173) % 640); ctx.moveTo(-10, y + 3); ctx.lineTo(len, y + 3); }
    else if (edge === 1) { const y = 40 + ((i * 211) % 640); ctx.moveTo(VIEW_WIDTH + 10, y + 3); ctx.lineTo(VIEW_WIDTH - len, y + 3); }
    else if (edge === 2) { const x = 60 + ((i * 269) % 1160); ctx.moveTo(x + 3, -10); ctx.lineTo(x + 3, len * 0.6); }
    else { const x = 60 + ((i * 307) % 1160); ctx.moveTo(x + 3, VIEW_HEIGHT + 10); ctx.lineTo(x + 3, VIEW_HEIGHT - len * 0.6); }
    ctx.stroke();
    ctx.strokeStyle = `rgba(255, 246, 232, ${0.3 + 0.42 * strength})`;
    ctx.beginPath();
    if (edge === 0) { const y = 40 + ((i * 173) % 640); ctx.moveTo(-10, y); ctx.lineTo(len, y); }
    else if (edge === 1) { const y = 40 + ((i * 211) % 640); ctx.moveTo(VIEW_WIDTH + 10, y); ctx.lineTo(VIEW_WIDTH - len, y); }
    else if (edge === 2) { const x = 60 + ((i * 269) % 1160); ctx.moveTo(x, -10); ctx.lineTo(x, len * 0.6); }
    else { const x = 60 + ((i * 307) % 1160); ctx.moveTo(x, VIEW_HEIGHT + 10); ctx.lineTo(x, VIEW_HEIGHT - len * 0.6); }
    ctx.stroke();
  }
  ctx.restore();
}

/** Draw the racing world for one frame. HUD is drawn separately, in screen space. */
export function drawWorld(ctx, race, camera) {
  ctx.save();
  ctx.fillStyle = race.track.def.ground;
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  applyCamera(ctx, camera);
  drawGround(ctx, race, camera);
  drawRoad(ctx, race);
  drawSkidMarks(ctx, race);
  drawTreesAndTyres(ctx, race);
  drawParticles(ctx, race, ['dust', 'smoke']);
  drawCars(ctx, race);
  drawParticles(ctx, race, ['spark']);
  drawGantry(ctx, race);
  ctx.restore();
  drawSpeedStreaks(ctx, race, camera);
}

/**
 * Whole-circuit view used behind the menu: the full track shape, grid cars and start line,
 * fitted into the frame so the circuit reads at a glance.
 */
export function drawTrackOverview(ctx, race) {
  const { bounds } = race.track;
  const pad = 260;
  const w = bounds.maxX - bounds.minX + pad * 2;
  const h = bounds.maxY - bounds.minY + pad * 2;
  const zoom = Math.min(VIEW_WIDTH / w, VIEW_HEIGHT / h);
  const camera = {
    x: (bounds.minX + bounds.maxX) / 2,
    y: (bounds.minY + bounds.maxY) / 2,
    zoom,
    shakeX: 0,
    shakeY: 0,
    time: 0,
  };
  ctx.save();
  ctx.fillStyle = race.track.def.ground;
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  applyCamera(ctx, camera);
  drawGround(ctx, race, camera);
  drawRoad(ctx, race);
  drawTreesAndTyres(ctx, race);
  drawCars(ctx, race);
  drawGantry(ctx, race);
  ctx.restore();
  return camera;
}

/** Screen position of a world point under a camera (mouse steering and tests). */
export function screenPointOf(camera, x, y) {
  return worldToScreen(camera, x, y);
}
