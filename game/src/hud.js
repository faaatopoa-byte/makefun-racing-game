// Screen-space interface: HUD panels, speedometer, minimap, menu, pause and results.
//
// The interface stays off the road: four panels hug the corners, the player car rides at screen
// centre, and the nearest panel edge is hundreds of pixels from the car at all times. Panels
// are translucent so a rival passing underneath is dimmed, never hidden. Type hierarchy comes
// from size and weight alone: one big number per panel, small labels above it.

import { PALETTE, VIEW_HEIGHT, VIEW_WIDTH, drawCarSilhouette } from './render.js';
import { CAR_CLASSES, speedKmh } from './cars.js';
import { TRACKS, buildClosedSpline } from './tracks.js';
import { TOTAL_LAPS, formatRaceTime } from './race.js';

const FONT = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';

export const HUD_LAYOUT = {
  lapPanel: { x: 16, y: 16, w: 252, h: 120 },
  minimapPanel: { x: VIEW_WIDTH - 16 - 248, y: 16, w: 248, h: 198 },
  positionPanel: { x: 16, y: VIEW_HEIGHT - 16 - 106, w: 196, h: 106 },
  speedPanel: { x: VIEW_WIDTH - 16 - 212, y: VIEW_HEIGHT - 16 - 172, w: 212, h: 172 },
};

function panel(ctx, rect) {
  ctx.save();
  ctx.fillStyle = PALETTE.panel;
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(rect.x, rect.y, rect.w, rect.h, 14);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function label(ctx, text, x, y, size = 13, color = PALETTE.creamDim, align = 'left') {
  ctx.fillStyle = color;
  ctx.font = `600 ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, x, y);
}

function bigText(ctx, text, x, y, size, color = PALETTE.cream, align = 'left') {
  ctx.fillStyle = color;
  ctx.font = `800 ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, x, y);
}

function drawLapPanel(ctx, race) {
  const r = HUD_LAYOUT.lapPanel;
  panel(ctx, r);
  const player = race.player;
  label(ctx, 'LAP', r.x + 18, r.y + 30);
  bigText(ctx, `${Math.min(player.lap, TOTAL_LAPS)} / ${TOTAL_LAPS}`, r.x + 18, r.y + 70, 38);
  label(ctx, 'TIME', r.x + 140, r.y + 30);
  bigText(ctx, formatRaceTime(race.time), r.x + 140, r.y + 56, 19);
  label(ctx, 'BEST', r.x + 140, r.y + 82);
  bigText(ctx, formatRaceTime(player.bestLapTime), r.x + 140, r.y + 104, 17, PALETTE.amber);
  label(ctx, 'LAST', r.x + 18, r.y + 92);
  bigText(ctx, formatRaceTime(player.lastLapTime), r.x + 18, r.y + 112, 15, PALETTE.creamDim);
}

function drawPositionPanel(ctx, race) {
  const r = HUD_LAYOUT.positionPanel;
  panel(ctx, r);
  const ordered = [...race.cars].sort((a, b) => a.position - b.position);
  const leader = ordered[0];
  label(ctx, 'POSITION', r.x + 18, r.y + 30);
  bigText(ctx, `P${race.playerPosition}`, r.x + 18, r.y + 82, 52, PALETTE.coral);
  bigText(ctx, `/ ${race.cars.length}`, r.x + 108, r.y + 82, 22, PALETTE.creamDim);
  const gap = leader === race.player ? 'Leading the race' : `Gap +${((leader.totalProgress - race.player.totalProgress) / 380).toFixed(1)}s`;
  label(ctx, gap, r.x + 18, r.y + 100, 13, PALETTE.cream);
}

function drawSpeedometer(ctx, race) {
  const r = HUD_LAYOUT.speedPanel;
  panel(ctx, r);
  const cx = r.x + r.w / 2;
  const cy = r.y + 88;
  const radius = 62;
  const kmh = speedKmh(Math.hypot(race.player.vx, race.player.vy));
  const maxKmh = 300;
  const startAngle = Math.PI * 0.75;
  const sweep = Math.PI * 1.5;
  ctx.save();
  ctx.strokeStyle = 'rgba(255,246,232,0.22)';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, startAngle, startAngle + sweep);
  ctx.stroke();
  ctx.strokeStyle = PALETTE.coral;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, startAngle, startAngle + sweep * Math.min(1, kmh / maxKmh));
  ctx.stroke();
  ctx.fillStyle = PALETTE.creamDim;
  ctx.font = `600 11px ${FONT}`;
  ctx.textAlign = 'center';
  for (let v = 0; v <= maxKmh; v += 60) {
    const a = startAngle + sweep * (v / maxKmh);
    ctx.fillText(String(v), cx + Math.cos(a) * (radius - 16), cy + Math.sin(a) * (radius - 16) + 4);
  }
  const needle = startAngle + sweep * Math.min(1, kmh / maxKmh);
  ctx.strokeStyle = PALETTE.cream;
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(needle) * 10, cy - Math.sin(needle) * 10);
  ctx.lineTo(cx + Math.cos(needle) * (radius - 8), cy + Math.sin(needle) * (radius - 8));
  ctx.stroke();
  ctx.fillStyle = PALETTE.cream;
  ctx.beginPath();
  ctx.arc(cx, cy, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  bigText(ctx, String(kmh), cx - 8, r.y + r.h - 14, 30, PALETTE.cream, 'right');
  label(ctx, 'km/h', cx + 2, r.y + r.h - 14, 14);
  label(ctx, 'SPEED', r.x + 16, r.y + 26);
}

/** Fit a track's centreline into a rect; returns the world-to-rect mapping. */
function minimapTransform(track, rect) {
  const pad = 14;
  const { minX, minY, maxX, maxY } = track.bounds;
  const scale = Math.min((rect.w - pad * 2) / (maxX - minX), (rect.h - pad * 2) / (maxY - minY));
  const ox = rect.x + (rect.w - (maxX - minX) * scale) / 2;
  const oy = rect.y + (rect.h - (maxY - minY) * scale) / 2;
  return { x: (wx) => ox + (wx - minX) * scale, y: (wy) => oy + (wy - minY) * scale, scale };
}

function drawMinimap(ctx, race) {
  const r = HUD_LAYOUT.minimapPanel;
  panel(ctx, r);
  label(ctx, race.track.def.name.toUpperCase(), r.x + 16, r.y + 26, 13, PALETTE.cream);
  const mapRect = { x: r.x + 8, y: r.y + 32, w: r.w - 16, h: r.h - 42 };
  const t = minimapTransform(race.track, mapRect);
  const samples = race.track.samples;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(255,246,232,0.35)';
  ctx.lineWidth = 9;
  ctx.beginPath();
  samples.forEach((p, i) => (i === 0 ? ctx.moveTo(t.x(p.x), t.y(p.y)) : ctx.lineTo(t.x(p.x), t.y(p.y))));
  ctx.closePath();
  ctx.stroke();
  ctx.strokeStyle = '#565d66';
  ctx.lineWidth = 6;
  ctx.beginPath();
  samples.forEach((p, i) => (i === 0 ? ctx.moveTo(t.x(p.x), t.y(p.y)) : ctx.lineTo(t.x(p.x), t.y(p.y))));
  ctx.closePath();
  ctx.stroke();
  // Start tick across the line.
  const s0 = samples[0];
  ctx.strokeStyle = PALETTE.cream;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(t.x(s0.x - s0.nx * 60), t.y(s0.y - s0.ny * 60));
  ctx.lineTo(t.x(s0.x + s0.nx * 60), t.y(s0.y + s0.ny * 60));
  ctx.stroke();
  for (const car of race.cars) {
    ctx.fillStyle = car.color;
    ctx.beginPath();
    ctx.arc(t.x(car.x), t.y(car.y), car.isPlayer ? 5.4 : 4.2, 0, Math.PI * 2);
    ctx.fill();
    if (car.isPlayer) {
      ctx.strokeStyle = PALETTE.cream;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** The four corner panels plus transient banners. Called every racing frame. */
export function drawHud(ctx, race) {
  drawLapPanel(ctx, race);
  drawMinimap(ctx, race);
  drawPositionPanel(ctx, race);
  drawSpeedometer(ctx, race);
  drawBanner(ctx, race);
  drawWrongWayWarning(ctx, race);
  if (race.phase === 'racing' && race.time < 7) {
    label(ctx, 'WASD or arrows to drive · Space handbrake · R reset · P pause', VIEW_WIDTH / 2, VIEW_HEIGHT - 18, 14, 'rgba(255,246,232,0.85)', 'center');
  }
}

/** Centre banner for GO, lap changes and the finish. Fades with bannerTime. */
export function drawBanner(ctx, race) {
  if (race.bannerTime <= 0 || !race.bannerText) return;
  const alpha = Math.min(1, race.bannerTime / 0.4);
  const scale = 1 + Math.max(0, race.bannerTime - 1.9) * 0.4;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(VIEW_WIDTH / 2, 196);
  ctx.scale(scale, scale);
  ctx.font = `900 64px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(16,28,40,0.85)';
  ctx.strokeText(race.bannerText, 0, 0);
  ctx.fillStyle = race.bannerText === 'GO!' ? '#57cc5e' : PALETTE.amber;
  ctx.fillText(race.bannerText, 0, 0);
  ctx.restore();
}

function drawWrongWayWarning(ctx, race) {
  const player = race.player;
  const speed = Math.hypot(player.vx, player.vy);
  if (race.phase !== 'racing' || speed < 60) return;
  const p = race.track.samples[player.trackIndex];
  const facing = (player.vx * p.tx + player.vy * p.ty) / speed;
  if (facing > -0.35) return;
  ctx.save();
  ctx.font = `900 34px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(16,28,40,0.85)';
  ctx.strokeText('WRONG WAY', VIEW_WIDTH / 2, 268);
  ctx.fillStyle = '#e4572e';
  ctx.fillText('WRONG WAY', VIEW_WIDTH / 2, 268);
  ctx.restore();
}

/** Countdown lights and numbers over the grid. The start must feel like a start. */
export function drawCountdownOverlay(ctx, race) {
  if (race.phase !== 'countdown') return;
  const cx = VIEW_WIDTH / 2;
  ctx.save();
  ctx.fillStyle = PALETTE.panel;
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.beginPath();
  ctx.roundRect(cx - 170, 120, 340, 128, 16);
  ctx.fill();
  ctx.stroke();
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = race.countdownStage > i ? '#e4572e' : '#3a434e';
    ctx.beginPath();
    ctx.arc(cx - 70 + i * 70, 168, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,246,232,0.4)';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  const remaining = Math.max(1, 3 - race.countdownStage);
  bigText(ctx, race.countdownStage === 0 ? 'GET READY' : String(remaining), cx, 232, 30, PALETTE.cream, 'center');
  ctx.restore();
}

// ---------------------------------------------------------------- menu

const menuTrackCache = new Map();
function menuTrackSpline(index) {
  if (!menuTrackCache.has(index)) menuTrackCache.set(index, buildClosedSpline(TRACKS[index]));
  return menuTrackCache.get(index);
}

/** Clickable rectangles of the menu, shared by drawing and input. */
export function menuButtons() {
  return {
    trackCards: [
      { x: 150, y: 196, w: 470, h: 196 },
      { x: 660, y: 196, w: 470, h: 196 },
    ],
    carCards: [0, 1, 2].map((i) => ({ x: 150 + i * 340, y: 416, w: 300, h: 168 })),
    start: { x: VIEW_WIDTH / 2 - 150, y: 612, w: 300, h: 62 },
  };
}

function drawTrackCard(ctx, rect, trackIndex, selected) {
  const track = menuTrackSpline(trackIndex);
  ctx.save();
  ctx.fillStyle = selected ? 'rgba(255, 107, 74, 0.16)' : 'rgba(16,28,40,0.78)';
  ctx.strokeStyle = selected ? PALETTE.coral : PALETTE.panelEdge;
  ctx.lineWidth = selected ? 3 : 1.5;
  ctx.beginPath();
  ctx.roundRect(rect.x, rect.y, rect.w, rect.h, 14);
  ctx.fill();
  ctx.stroke();
  const mapRect = { x: rect.x + 16, y: rect.y + 12, w: rect.w - 32, h: rect.h - 74 };
  const t = minimapTransform(track, mapRect);
  ctx.strokeStyle = '#565d66';
  ctx.lineWidth = 7;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  track.samples.forEach((p, i) => (i === 0 ? ctx.moveTo(t.x(p.x), t.y(p.y)) : ctx.lineTo(t.x(p.x), t.y(p.y))));
  ctx.closePath();
  ctx.stroke();
  ctx.strokeStyle = PALETTE.cream;
  ctx.lineWidth = 2.4;
  const s0 = track.samples[0];
  ctx.beginPath();
  ctx.moveTo(t.x(s0.x - s0.nx * 70), t.y(s0.y - s0.ny * 70));
  ctx.lineTo(t.x(s0.x + s0.nx * 70), t.y(s0.y + s0.ny * 70));
  ctx.stroke();
  bigText(ctx, track.def.name, rect.x + 18, rect.y + rect.h - 40, 21, selected ? PALETTE.coral : PALETTE.cream);
  label(ctx, track.def.blurb, rect.x + 18, rect.y + rect.h - 16, 12.5);
  ctx.restore();
}

function statBar(ctx, x, y, labelText, value) {
  label(ctx, labelText, x, y + 4, 11.5);
  ctx.fillStyle = 'rgba(255,246,232,0.16)';
  ctx.beginPath();
  ctx.roundRect(x + 46, y - 6, 78, 9, 4);
  ctx.fill();
  ctx.fillStyle = PALETTE.amber;
  ctx.beginPath();
  ctx.roundRect(x + 46, y - 6, 78 * Math.max(0.06, Math.min(1, value)), 9, 4);
  ctx.fill();
}

function drawCarCard(ctx, rect, carIndex, selected) {
  const spec = CAR_CLASSES[carIndex];
  ctx.save();
  ctx.fillStyle = selected ? 'rgba(255, 107, 74, 0.16)' : 'rgba(16,28,40,0.78)';
  ctx.strokeStyle = selected ? PALETTE.coral : PALETTE.panelEdge;
  ctx.lineWidth = selected ? 3 : 1.5;
  ctx.beginPath();
  ctx.roundRect(rect.x, rect.y, rect.w, rect.h, 14);
  ctx.fill();
  ctx.stroke();
  ctx.save();
  ctx.translate(rect.x + rect.w / 2, rect.y + 52);
  ctx.rotate(-0.32);
  drawCarSilhouette(ctx, { spec, color: ['#ff6b4a', '#2e86ab', '#7fb069'][carIndex], steerVisual: 0.3 }, 1.9);
  ctx.restore();
  bigText(ctx, spec.name, rect.x + 18, rect.y + 112, 20, selected ? PALETTE.coral : PALETTE.cream);
  label(ctx, spec.kind, rect.x + 18, rect.y + 132, 12);
  statBar(ctx, rect.x + 18, rect.y + 144, 'Speed', spec.topSpeed / 700);
  statBar(ctx, rect.x + 158, rect.y + 144, 'Grip', spec.grip / 10);
  statBar(ctx, rect.x + 18, rect.y + 160, 'Launch', spec.acceleration / 360);
  statBar(ctx, rect.x + 158, rect.y + 160, 'Drift', 1 - spec.driftGrip / 4.2);
  ctx.restore();
}

/** Title, track and car pickers, controls and the start button. */
export function drawMenu(ctx, menu) {
  ctx.save();
  ctx.fillStyle = 'rgba(10, 18, 26, 0.45)';
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  bigText(ctx, 'SENJA GP', VIEW_WIDTH / 2, 104, 74, PALETTE.cream, 'center');
  label(ctx, 'Sunset Grand Prix · 3 laps · 6 cars · brake early, win the corner', VIEW_WIDTH / 2, 140, 17, PALETTE.amber, 'center');
  const buttons = menuButtons();
  buttons.trackCards.forEach((rect, i) => drawTrackCard(ctx, rect, i, menu.trackIndex === i));
  buttons.carCards.forEach((rect, i) => drawCarCard(ctx, rect, i, menu.carIndex === i));
  const s = buttons.start;
  ctx.fillStyle = PALETTE.coral;
  ctx.beginPath();
  ctx.roundRect(s.x, s.y, s.w, s.h, 14);
  ctx.fill();
  bigText(ctx, 'START RACE', s.x + s.w / 2, s.y + 41, 25, '#1c1410', 'center');
  label(ctx, 'Arrows or WASD pick · Enter starts · M sound on/off · mouse works too', VIEW_WIDTH / 2, VIEW_HEIGHT - 12, 13, 'rgba(255,246,232,0.8)', 'center');
  ctx.restore();
}

// ---------------------------------------------------------------- pause and results

export function pauseButtons() {
  return {
    resume: { x: VIEW_WIDTH / 2 - 130, y: 356, w: 260, h: 54 },
    quit: { x: VIEW_WIDTH / 2 - 130, y: 426, w: 260, h: 54 },
  };
}

export function drawPause(ctx) {
  ctx.save();
  ctx.fillStyle = 'rgba(10, 18, 26, 0.62)';
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  bigText(ctx, 'PAUSED', VIEW_WIDTH / 2, 320, 54, PALETTE.cream, 'center');
  const b = pauseButtons();
  ctx.fillStyle = PALETTE.coral;
  ctx.beginPath();
  ctx.roundRect(b.resume.x, b.resume.y, b.resume.w, b.resume.h, 12);
  ctx.fill();
  bigText(ctx, 'RESUME', b.resume.x + b.resume.w / 2, b.resume.y + 36, 22, '#1c1410', 'center');
  ctx.fillStyle = 'rgba(16,28,40,0.9)';
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.beginPath();
  ctx.roundRect(b.quit.x, b.quit.y, b.quit.w, b.quit.h, 12);
  ctx.fill();
  ctx.stroke();
  bigText(ctx, 'QUIT TO MENU', b.quit.x + b.quit.w / 2, b.quit.y + 36, 20, PALETTE.cream, 'center');
  ctx.restore();
}

export function resultsButtons() {
  return {
    again: { x: VIEW_WIDTH / 2 - 280, y: 576, w: 264, h: 56 },
    menu: { x: VIEW_WIDTH / 2 + 16, y: 576, w: 264, h: 56 },
  };
}

/** Finish order, total times and best laps: the proof the finish line meant something. */
export function drawResults(ctx, race) {
  ctx.save();
  ctx.fillStyle = 'rgba(10, 18, 26, 0.55)';
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  const box = { x: VIEW_WIDTH / 2 - 360, y: 84, w: 720, h: 468 };
  panel(ctx, box);
  bigText(ctx, 'RACE RESULTS', box.x + 32, box.y + 58, 36, PALETTE.cream);
  label(ctx, `${race.track.def.name} · ${TOTAL_LAPS} laps`, box.x + 32, box.y + 84, 15, PALETTE.amber);
  label(ctx, 'POS', box.x + 32, box.y + 118, 12);
  label(ctx, 'DRIVER', box.x + 96, box.y + 118, 12);
  label(ctx, 'CAR', box.x + 252, box.y + 118, 12);
  label(ctx, 'TOTAL', box.x + 452, box.y + 118, 12);
  label(ctx, 'BEST LAP', box.x + 560, box.y + 118, 12);
  race.results.forEach((row, i) => {
    const y = box.y + 152 + i * 48;
    if (row.isPlayer) {
      ctx.fillStyle = 'rgba(255, 107, 74, 0.18)';
      ctx.beginPath();
      ctx.roundRect(box.x + 16, y - 30, box.w - 32, 42, 9);
      ctx.fill();
    }
    bigText(ctx, `P${row.position}`, box.x + 32, y, 22, row.position === 1 ? PALETTE.amber : PALETTE.cream);
    ctx.fillStyle = row.color;
    ctx.beginPath();
    ctx.roundRect(box.x + 82, y - 16, 12, 18, 3);
    ctx.fill();
    bigText(ctx, row.driverName, box.x + 104, y, 19, row.isPlayer ? PALETTE.coral : PALETTE.cream);
    label(ctx, row.carName, box.x + 252, y, 15, PALETTE.cream);
    bigText(ctx, formatRaceTime(row.totalTime), box.x + 452, y, 17, PALETTE.cream);
    label(ctx, formatRaceTime(row.bestLapTime), box.x + 560, y, 15, PALETTE.amber);
    if (row.position > 1) label(ctx, `+${row.gapToWinner.toFixed(2)}s`, box.x + 452, y + 16, 11.5);
  });
  const b = resultsButtons();
  ctx.fillStyle = PALETTE.coral;
  ctx.beginPath();
  ctx.roundRect(b.again.x, b.again.y, b.again.w, b.again.h, 12);
  ctx.fill();
  bigText(ctx, 'RACE AGAIN', b.again.x + b.again.w / 2, b.again.y + 37, 21, '#1c1410', 'center');
  ctx.fillStyle = 'rgba(16,28,40,0.9)';
  ctx.strokeStyle = PALETTE.panelEdge;
  ctx.beginPath();
  ctx.roundRect(b.menu.x, b.menu.y, b.menu.w, b.menu.h, 12);
  ctx.fill();
  ctx.stroke();
  bigText(ctx, 'CHANGE SETUP', b.menu.x + b.menu.w / 2, b.menu.y + 37, 20, PALETTE.cream, 'center');
  ctx.restore();
}
