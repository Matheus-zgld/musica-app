/**
 * Subtle synthesized Persona 3 Reload UI sound effects (zero audio files needed, 100% offline).
 * Auto-suspends AudioContext right after each short SFX so Android/iOS Bluetooth A2DP
 * stays in native hardware-buffered deep-buffer mode with ZERO audio stuttering!
 */
let ctx = null;
let sfxEnabled = true;
let suspendTimer = null;

export function setUiSfxEnabled(enabled) {
  sfxEnabled = Boolean(enabled);
}

function scheduleSuspend(c) {
  if (suspendTimer) clearTimeout(suspendTimer);
  suspendTimer = setTimeout(() => {
    suspendTimer = null;
    if (c && c.state === 'running') {
      c.suspend().catch(() => {});
    }
  }, 350);
}

function getCtx() {
  if (!sfxEnabled) return null;
  try {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx({ latencyHint: 'playback' });
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    scheduleSuspend(ctx);
    return ctx;
  } catch {
    return null;
  }
}

export function playP3Tick() {
  const c = getCtx();
  if (!c) return;
  try {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1180, c.currentTime);
    osc.frequency.exponentialRampToValueAtTime(620, c.currentTime + 0.035);
    gain.gain.setValueAtTime(0.04, c.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.04);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start();
    osc.stop(c.currentTime + 0.045);
  } catch {
    // ignore
  }
}

export function playP3Confirm() {
  const c = getCtx();
  if (!c) return;
  try {
    const now = c.currentTime;
    [740, 1110].forEach((freq, i) => {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.045);
      gain.gain.setValueAtTime(0.045, now + i * 0.045);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.045 + 0.09);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(now + i * 0.045);
      osc.stop(now + i * 0.045 + 0.1);
    });
  } catch {
    // ignore
  }
}

export function playP3CutIn() {
  const c = getCtx();
  if (!c) return;
  try {
    const now = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.12);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.24);
  } catch {
    // ignore
  }
}
