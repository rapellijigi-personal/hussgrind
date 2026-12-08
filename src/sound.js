// Plays the pop sound through Web Audio. Everything goes through one output node,
// which also feeds the recorder so saved clips include the sound.

// Where each part sits in assets/huss-huss-huss.mp3, in seconds. The clip opens with
// a different word, so we skip it; the "huss" parts are a voiced burst then a hiss.
const SEGMENTS = {
  single: [1.31, 1.54], // one clean "huss"
  triple: [0.33, 0.95], // "huss huss huss"
};

let ac = null;
let out = null;
let recDest = null;
let buffer = null;

export async function initSound(url) {
  if (!ac) {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    out = ac.createGain();
    out.connect(ac.destination);
    recDest = ac.createMediaStreamDestination();
    out.connect(recDest);
  }
  if (ac.state === 'suspended') await ac.resume();
  if (!buffer) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Could not load sound (${res.status})`);
    buffer = await ac.decodeAudioData(await res.arrayBuffer());
  }
}

/** mode: 'single' plays one huss, 'triple' plays three, 'off' is silent. */
export function playPop(mode) {
  const seg = SEGMENTS[mode];
  if (!buffer || !seg) return;
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const g = ac.createGain();
  src.connect(g).connect(out);
  const now = ac.currentTime;
  const [from, to] = seg;
  const dur = to - from;
  g.gain.setValueAtTime(0, now);
  g.gain.linearRampToValueAtTime(1, now + 0.01);
  g.gain.setValueAtTime(1, now + dur - 0.04);
  g.gain.linearRampToValueAtTime(0, now + dur);
  src.start(now, from, dur);
}

export function soundStream() {
  return recDest?.stream ?? null;
}
