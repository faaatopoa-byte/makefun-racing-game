// Generated sound: engine hum, tyre squeal, countdown beeps and finish chimes.
//
// Everything is synthesized with WebAudio, no audio files. The engine is a sawtooth through a
// lowpass filter whose pitch tracks revs; the skid is filtered noise whose gain tracks slip.
// Browsers require a user gesture before audio starts, so the context is created lazily on the
// first interaction and every call is safe before that.

export function createAudio() {
  let ctx = null;
  let engineOsc = null;
  let engineGain = null;
  let engineFilter = null;
  let skidGain = null;
  let muted = false;

  function ensureContext() {
    if (ctx !== null) {
      if (ctx.state === 'suspended') ctx.resume();
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();

    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 700;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(engineFilter).connect(engineGain).connect(ctx.destination);
    engineOsc.start();

    const noiseLength = ctx.sampleRate;
    const noiseBuffer = ctx.createBuffer(1, noiseLength, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < noiseLength; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1400;
    band.Q.value = 1.4;
    skidGain = ctx.createGain();
    skidGain.gain.value = 0;
    noise.connect(band).connect(skidGain).connect(ctx.destination);
    noise.start();
    return true;
  }

  function beep(freq, duration, type = 'square', volume = 0.12, delay = 0) {
    if (!ensureContext() || muted) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  return {
    /** Call from any user gesture (key press, click) so sound is allowed to start. */
    unlock() {
      ensureContext();
    },
    setMuted(value) {
      muted = value;
      if (engineGain) engineGain.gain.value = 0;
      if (skidGain) skidGain.gain.value = 0;
    },
    isMuted() {
      return muted;
    },
    /**
     * Per-frame engine and skid update. `rev` is 0..1 (speed over top speed, plus throttle
     * blip), `slip` is the car's slip angle, `racing` gates the engine to live racing.
     */
    updateEngine(rev, slip, racing) {
      if (ctx === null || muted) return;
      const t = ctx.currentTime;
      const targetGain = racing ? 0.05 + rev * 0.05 : 0;
      engineGain.gain.setTargetAtTime(targetGain, t, 0.06);
      engineOsc.frequency.setTargetAtTime(55 + rev * 165, t, 0.05);
      engineFilter.frequency.setTargetAtTime(500 + rev * 1600, t, 0.08);
      const skid = racing && slip > 0.3 ? Math.min(0.14, (slip - 0.3) * 0.35) : 0;
      skidGain.gain.setTargetAtTime(skid, t, 0.05);
    },
    countdownBeep(final) {
      if (final) beep(880, 0.5, 'square', 0.16);
      else beep(440, 0.18, 'square', 0.13);
    },
    lapChime() {
      beep(660, 0.12, 'triangle', 0.12);
      beep(990, 0.2, 'triangle', 0.12, 0.1);
    },
    finalLapChime() {
      beep(660, 0.12, 'triangle', 0.13);
      beep(880, 0.12, 'triangle', 0.13, 0.1);
      beep(1175, 0.24, 'triangle', 0.13, 0.2);
    },
    finishJingle() {
      [523, 659, 784, 1047].forEach((f, i) => beep(f, 0.22, 'triangle', 0.14, i * 0.13));
    },
    barrierThud() {
      beep(90, 0.16, 'sine', 0.2);
    },
    uiClick() {
      beep(740, 0.06, 'triangle', 0.08);
    },
  };
}
