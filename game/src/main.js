// Senja GP: boot, screens and the fixed-step loop.
//
// Screens: menu (pick a circuit and a car), race (countdown, three laps, results), paused.
// The simulation advances in fixed 1/60 s steps whatever the display refresh rate, and the
// renderer paints the state after each batch of steps. Two headless modes ride along for
// verification: ?shot=cover|drift|overtake|finish stages a deterministic screenshot scene,
// and ?test=1 runs a full autopilot race and reports laps, finish and errors on the window.

import { TRACKS, locateOnTrack } from './tracks.js';
import { RACE_EVENTS, STEP, createRace, resetPlayerToTrack, stepRace } from './race.js';
import { ACTION, clickHits, createInput } from './input.js';
import { createCamera, drawTrackOverview, drawWorld, snapCamera, updateCamera } from './render.js';
import { drawCountdownOverlay, drawHud, drawMenu, drawPause, drawResults, menuButtons, pauseButtons, resultsButtons } from './hud.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';
import { carSpeed } from './cars.js';

const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const testMode = params.get('test') === '1';
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const status = document.getElementById('status');
const audio = createAudio();

function announce(message) {
  if (status) status.textContent = message;
}

function drawRaceFrame(race, camera, screen) {
  drawWorld(ctx, race, camera);
  drawHud(ctx, race);
  drawCountdownOverlay(ctx, race);
  if (screen === 'results') drawResults(ctx, race);
  if (screen === 'paused') drawPause(ctx);
}

function runShot(name) {
  const scene = stageShot(name);
  const camera = createCamera();
  snapCamera(camera, scene.race);
  let painted = 0;
  function paint() {
    drawRaceFrame(scene.race, camera, scene.screen);
    painted++;
    if (painted < 2) requestAnimationFrame(paint);
    else {
      window.__shotReady = true;
      document.title = 'SHOT-READY';
    }
  }
  requestAnimationFrame(paint);
}

/** Full autopilot race with a report: the headless proof that laps count and the finish lands. */
function runTest() {
  const log = { phases: [], lapEvents: [], positionSamples: [], resetCheck: null, finished: false, results: null, errors: [] };
  window.addEventListener('error', (e) => log.errors.push(String(e.message)));
  try {
    const race = createRace(TRACKS[0], 1, 424242);
    log.phases.push(race.phase);
    let guard = 0;
    let resetDone = false;
    let lastLap = race.player.lap;
    while (race.phase !== 'results' && guard < 60 * 420) {
      const events = stepRace(race, null);
      guard++;
      if (race.phase === 'racing' && log.phases[log.phases.length - 1] !== 'racing') log.phases.push('racing');
      if (race.player.lap !== lastLap) {
        lastLap = race.player.lap;
        log.lapEvents.push({ lap: lastLap, at: Number(race.time.toFixed(2)), lastLapTime: race.player.lastLapTime });
      }
      if (guard % 600 === 0) log.positionSamples.push({ t: Number(race.time.toFixed(1)), position: race.playerPosition, lap: race.player.lap });
      if (!resetDone && race.time > 20) {
        resetPlayerToTrack(race);
        const loc = locateOnTrack(race.track, race.player.x, race.player.y, race.player.trackIndex);
        log.resetCheck = { speedAfter: carSpeed(race.player), lateralAfter: Math.abs(loc.lateral) };
        resetDone = true;
      }
      if (events & RACE_EVENTS.PLAYER_FINISHED) log.playerFinishedAt = Number(race.time.toFixed(2));
    }
    log.phases.push(race.phase);
    log.finished = race.phase === 'results';
    log.results = race.results;
    log.playerBestLap = race.player.bestLapTime;
    const camera = createCamera();
    snapCamera(camera, race);
    drawRaceFrame(race, camera, 'results');
  } catch (err) {
    log.errors.push(String(err && err.stack ? err.stack : err));
  }
  window.__testLog = log;
  window.__testDone = true;
  document.title = log.finished ? 'TEST-DONE' : 'TEST-FAILED';
  if (status) status.textContent = JSON.stringify(log);
}

function runGame() {
  const input = createInput(canvas);
  const menu = { trackIndex: 0, carIndex: 1 };
  let menuRace = createRace(TRACKS[menu.trackIndex], menu.carIndex, seed);
  let race = null;
  let camera = createCamera();
  let screen = 'menu';
  let accumulator = 0;
  let last = performance.now();

  window.addEventListener('keydown', (event) => {
    audio.unlock();
    if (event.code === 'KeyM') audio.setMuted(!audio.isMuted());
  });
  canvas.addEventListener('pointerdown', () => audio.unlock());

  function refreshMenuRace() {
    menuRace = createRace(TRACKS[menu.trackIndex], menu.carIndex, seed);
  }

  function startRace() {
    race = createRace(TRACKS[menu.trackIndex], menu.carIndex, seed);
    camera = createCamera();
    snapCamera(camera, race);
    accumulator = 0;
    screen = 'race';
    announce(`Race starting on ${TRACKS[menu.trackIndex].name}. Three laps. Get ready.`);
  }

  function backToMenu() {
    screen = 'menu';
    refreshMenuRace();
    announce('Senja GP menu. Pick a circuit and a car, then start the race.');
  }

  function handleMenuInput(actions, click) {
    const buttons = menuButtons();
    let changed = false;
    if (actions & ACTION.LEFT) { menu.carIndex = (menu.carIndex + 2) % 3; changed = true; }
    if (actions & ACTION.RIGHT) { menu.carIndex = (menu.carIndex + 1) % 3; changed = true; }
    if (actions & ACTION.UP || actions & ACTION.DOWN) { menu.trackIndex = (menu.trackIndex + 1) % TRACKS.length; changed = true; }
    buttons.trackCards.forEach((rect, i) => {
      if (clickHits(click, rect) && menu.trackIndex !== i) { menu.trackIndex = i; changed = true; }
    });
    buttons.carCards.forEach((rect, i) => {
      if (clickHits(click, rect) && menu.carIndex !== i) { menu.carIndex = i; changed = true; }
    });
    if (changed) {
      refreshMenuRace();
      audio.uiClick();
    }
    if (clickHits(click, buttons.start) || (actions & ACTION.CONFIRM && !click)) startRace();
  }

  function handleResultsInput(actions, click) {
    const buttons = resultsButtons();
    if (clickHits(click, buttons.again) || (actions & ACTION.CONFIRM && !click)) startRace();
    else if (clickHits(click, buttons.menu) || actions & ACTION.BACK) backToMenu();
  }

  function handlePauseInput(actions, click) {
    const buttons = pauseButtons();
    if (clickHits(click, buttons.quit)) backToMenu();
    else if (clickHits(click, buttons.resume) || actions & (ACTION.PAUSE | ACTION.CONFIRM)) {
      screen = 'race';
      announce('Racing.');
    }
  }

  function reactToEvents(events) {
    if (events & RACE_EVENTS.COUNTDOWN_TICK) audio.countdownBeep(false);
    if (events & RACE_EVENTS.GO) {
      audio.countdownBeep(true);
      announce('Go. Lap 1 of 3.');
    }
    if (events & RACE_EVENTS.LAP_DONE) {
      audio.lapChime();
      announce(`Lap ${race.player.lap} of 3. Position ${race.playerPosition}.`);
    }
    if (events & RACE_EVENTS.FINAL_LAP) audio.finalLapChime();
    if (events & RACE_EVENTS.BARRIER_HIT) audio.barrierThud();
    if (events & RACE_EVENTS.PLAYER_FINISHED) {
      race.bannerText = 'FINISH!';
      race.bannerTime = 2.4;
      audio.finishJingle();
      announce(`Finished in position ${race.playerPosition}.`);
    }
    if (events & RACE_EVENTS.RACE_OVER) screen = 'results';
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    const actions = input.takeActions();
    const click = input.takeClick();

    if (screen === 'menu') {
      handleMenuInput(actions, click);
      drawTrackOverview(ctx, menuRace);
      drawMenu(ctx, menu);
      audio.updateEngine(0, 0, false);
      return;
    }
    if (screen === 'paused') {
      handlePauseInput(actions, click);
      drawRaceFrame(race, camera, 'paused');
      audio.updateEngine(0, 0, false);
      return;
    }
    if (screen === 'results') {
      handleResultsInput(actions, click);
      if (screen === 'results') drawRaceFrame(race, camera, 'results');
      audio.updateEngine(0, 0, false);
      return;
    }

    // Racing (countdown included).
    if (actions & ACTION.PAUSE) {
      screen = 'paused';
      announce('Paused.');
      drawRaceFrame(race, camera, 'paused');
      return;
    }
    if (actions & ACTION.RESET && race.phase === 'racing') resetPlayerToTrack(race);
    while (accumulator >= STEP && screen === 'race') {
      const driving = input.drivingInput(race.player, camera);
      const events = stepRace(race, driving);
      reactToEvents(events);
      accumulator -= STEP;
    }
    updateCamera(camera, race, STEP * 2);
    drawRaceFrame(race, camera, screen === 'results' ? 'results' : 'race');
    const rev = Math.min(1, carSpeed(race.player) / race.player.spec.topSpeed + (input.drivingInput(race.player, camera).throttle > 0 ? 0.12 : 0));
    audio.updateEngine(rev, race.player.slip, race.phase === 'racing');
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === 'race') {
      screen = 'paused';
      announce('Paused.');
    }
  });

  announce('Senja GP. Pick a circuit and a car, then start the race.');
  requestAnimationFrame(frame);
}

if (shotName) runShot(shotName);
else if (testMode) runTest();
else runGame();
