// Keyboard and mouse input.
//
// WASD or arrow keys drive, Space or Shift is the handbrake, R resets the car to the track,
// P or Escape pauses. Holding the mouse button steers toward the pointer and holds the
// throttle open, so the game is fully playable with the mouse alone. Menu clicks are reported
// as discrete actions with canvas coordinates.

export const ACTION = {
  CONFIRM: 1,
  PAUSE: 2,
  RESET: 4,
  BACK: 8,
  LEFT: 16,
  RIGHT: 32,
  UP: 64,
  DOWN: 128,
};

const KEY_ACTIONS = {
  Enter: ACTION.CONFIRM,
  Space: ACTION.CONFIRM,
  KeyP: ACTION.PAUSE,
  Escape: ACTION.PAUSE | ACTION.BACK,
  KeyR: ACTION.RESET,
  ArrowLeft: ACTION.LEFT,
  KeyA: ACTION.LEFT,
  ArrowRight: ACTION.RIGHT,
  KeyD: ACTION.RIGHT,
  ArrowUp: ACTION.UP,
  KeyW: ACTION.UP,
  ArrowDown: ACTION.DOWN,
  KeyS: ACTION.DOWN,
};

/** Create the input reader bound to the game canvas. Coordinates are in canvas pixels. */
export function createInput(canvas) {
  const keys = new Set();
  let pendingActions = 0;
  let mouseDown = false;
  let mouseX = 0;
  let mouseY = 0;
  let click = null;

  const toCanvas = (event) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  window.addEventListener('keydown', (event) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) event.preventDefault();
    if (!keys.has(event.code)) pendingActions |= KEY_ACTIONS[event.code] ?? 0;
    keys.add(event.code);
  });
  window.addEventListener('keyup', (event) => keys.delete(event.code));
  window.addEventListener('blur', () => keys.clear());

  canvas.addEventListener('pointerdown', (event) => {
    const p = toCanvas(event);
    mouseDown = true;
    mouseX = p.x;
    mouseY = p.y;
    click = p;
    pendingActions |= ACTION.CONFIRM;
  });
  canvas.addEventListener('pointermove', (event) => {
    const p = toCanvas(event);
    mouseX = p.x;
    mouseY = p.y;
  });
  window.addEventListener('pointerup', () => { mouseDown = false; });

  const held = (...codes) => codes.some((c) => keys.has(c));

  return {
    /** Driving input for this step, from keys or from a held mouse button. */
    drivingInput(car, camera) {
      let throttle = 0;
      let steer = 0;
      if (held('KeyW', 'ArrowUp')) throttle = 1;
      if (held('KeyS', 'ArrowDown')) throttle = -1;
      if (held('KeyA', 'ArrowLeft')) steer = -1;
      if (held('KeyD', 'ArrowRight')) steer = 1;
      const handbrake = held('Space', 'ShiftLeft', 'ShiftRight');
      if (mouseDown && car && camera) {
        const worldX = camera.x + (mouseX - canvas.width / 2) / camera.zoom;
        const worldY = camera.y + (mouseY - canvas.height / 2) / camera.zoom;
        const desired = Math.atan2(worldY - car.y, worldX - car.x);
        let diff = desired - car.heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        steer = Math.max(-1, Math.min(1, diff * 2.2));
        throttle = Math.abs(diff) > 2.4 ? -0.6 : 1;
      }
      return { throttle, steer, handbrake };
    },
    /** Discrete actions pressed since the last call (menu navigation, pause, reset). */
    takeActions() {
      const a = pendingActions;
      pendingActions = 0;
      return a;
    },
    /** The latest canvas click, consumed once. Menu buttons test against it. */
    takeClick() {
      const c = click;
      click = null;
      return c;
    },
    mousePosition() {
      return { x: mouseX, y: mouseY, down: mouseDown };
    },
  };
}

/** True when a click point falls inside a {x, y, w, h} button rectangle. */
export function clickHits(click, rect) {
  return click !== null && click.x >= rect.x && click.x <= rect.x + rect.w && click.y >= rect.y && click.y <= rect.y + rect.h;
}
