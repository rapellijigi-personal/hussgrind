// Plays the pop sound through Web Audio. Everything goes through one output node,
// which also feeds the recorder so saved clips include the sound.

const SINGLE_END = 0.3; // seconds: the first "huss" of the clip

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

/** mode: 'single' plays the first huss, 'full' plays the whole clip, 'off' is silent. */
export function playPop(mode) {
  if (!buffer || mode === 'off') return;
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const g = ac.createGain();
  src.connect(g).connect(out);
  const now = ac.currentTime;
  if (mode === 'single') {
    g.gain.setValueAtTime(1, now);
    g.gain.setValueAtTime(1, now + SINGLE_END - 0.06);
    g.gain.linearRampToValueAtTime(0, now + SINGLE_END);
    src.start(now, 0, SINGLE_END);
  } else {
    src.start(now);
  }
}

export function soundStream() {
  return recDest?.stream ?? null;
}
