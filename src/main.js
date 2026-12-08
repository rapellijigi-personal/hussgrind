import { FilesetResolver, HandLandmarker } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/vision_bundle.mjs';
import { SwipeDetector, WindowTracker, palmCenter } from './gestures.js';
import { HandTracker } from './tracker.js';
import { layout, toPx, drawVideo, drawWindow, drawBurst, makeBurst, drawPop } from './draw.js';
import { initSound, playPop, soundStream } from './sound.js';
import { createRecorder } from './recorder.js';

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const SOUND_URL = 'assets/huss-huss-huss.mp3';
// Soft pastels: mint, lilac, pink, sky, butter.
const POP_COLORS = ['#9ff5dc', '#c3bcff', '#ffb8da', '#a9dcff', '#ffe3a3'];
const POP_GAP_MS = 150; // stops two hands popping on the same motion

const $ = (id) => document.getElementById(id);
const video = $('cam');
const canvas = $('stage');
const ctx = canvas.getContext('2d');
const ui = {
  status: $('status'),
  fps: $('fps'),
  log: $('log'),
  intro: $('intro'),
  start: $('start'),
  error: $('error'),
  controls: $('controls'),
  word: $('word'),
  record: $('record'),
  recDot: $('rec-dot'),
  recTime: $('rec-time'),
};

const settings = { style: 'lilac', sound: 'single' };
const hands = new HandTracker();
const swipe = new SwipeDetector();
const frame = new WindowTracker();
const recorder = createRecorder(canvas, soundStream);
const debug = new URLSearchParams(location.search).has('debug');
const events = [];
if (debug) window.gp = { events, hands, frame };

let landmarker = null;
let visible = [];
let pops = [];
let bursts = [];
let popCount = 0;
let lastPopAt = -Infinity;
let lastVideoTime = -1;
let detections = 0;
let fpsTimer = performance.now();
let wasWindowOpen = false;
let dpr = 1;
const t0 = performance.now();

// ---- helpers ---------------------------------------------------------------

function setStatus(text, live = false) {
  ui.status.textContent = text;
  ui.status.classList.toggle('live', live);
}

function log(text) {
  const time = (performance.now() - t0) / 1000;
  events.push({ time, text });
  const li = document.createElement('li');
  li.textContent = `[${time.toFixed(1).padStart(5, ' ')}] ${text}`;
  ui.log.append(li);
  while (ui.log.children.length > 5) ui.log.firstChild.remove();
}

function word() {
  return ui.word.value.trim() || 'Huss';
}

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
}
window.addEventListener('resize', resize);
resize();

function pop(x, y, dir, source = 'swipe') {
  const now = performance.now();
  if (now - lastPopAt < POP_GAP_MS) return;
  lastPopAt = now;
  const color = POP_COLORS[popCount++ % POP_COLORS.length];
  pops.push({ text: word(), x, y, dir, born: now, color });
  bursts.push(makeBurst(x, y, dir, color, now));
  playPop(settings.sound);
  log(`${source} ${dir === 1 ? '→' : '←'} ${word()}`);
}

// ---- start-up --------------------------------------------------------------

async function startCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: 'user',
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 60 }, // more frames means less motion blur on fast swipes
    },
    audio: false,
  });
  video.srcObject = stream;
  await video.play();
}

async function loadModel() {
  const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
  const options = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  try {
    return await HandLandmarker.createFromOptions(fileset, options('GPU'));
  } catch {
    return await HandLandmarker.createFromOptions(fileset, options('CPU'));
  }
}

function cameraError(err) {
  switch (err?.name) {
    case 'NotAllowedError':
      return 'Camera access was blocked. Allow the camera for this page in your browser, then try again.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera was found.';
    case 'NotReadableError':
      return 'The camera is busy in another app. Close it there and try again.';
    default:
      return `Could not start: ${err?.message || err}`;
  }
}

ui.start.addEventListener('click', async () => {
  ui.start.disabled = true;
  ui.error.classList.add('hidden');
  try {
    setStatus('starting sound…');
    await initSound(SOUND_URL).catch((e) => log(`sound unavailable: ${e.message}`));
    setStatus('waiting for camera…');
    await startCamera();
    ui.intro.classList.add('hidden');
    ui.controls.classList.remove('hidden');
    setStatus('loading hand model…');
    landmarker = await loadModel();
    setStatus('show your hands', true);
    log('ready');
    watchFrames();
  } catch (err) {
    setStatus('stopped');
    ui.error.textContent = cameraError(err);
    ui.error.classList.remove('hidden');
    ui.intro.classList.remove('hidden');
    ui.controls.classList.add('hidden');
    ui.start.disabled = false;
  }
});

// ---- controls --------------------------------------------------------------

function chips(groupId, key) {
  const group = $(groupId);
  group.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    settings[key] = btn.dataset[key];
    for (const b of group.querySelectorAll('button')) b.classList.toggle('on', b === btn);
    btn.blur();
  });
}
chips('styles', 'style');
chips('sound', 'sound');

// Minimize the controls to a small button; remembered between visits.
const MIN_KEY = 'hussgrind:controls-min';
const collapse = $('collapse');
function setMinimized(min) {
  ui.controls.classList.toggle('min', min);
  collapse.textContent = min ? '+' : '–';
  collapse.title = min ? 'Show controls' : 'Minimize';
  collapse.setAttribute('aria-label', min ? 'Show controls' : 'Minimize controls');
  collapse.setAttribute('aria-expanded', String(!min));
  try {
    localStorage.setItem(MIN_KEY, min ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
}
collapse.addEventListener('click', () => {
  setMinimized(!ui.controls.classList.contains('min'));
  collapse.blur();
});
try {
  if (localStorage.getItem(MIN_KEY) === '1') setMinimized(true);
} catch {
  /* storage unavailable */
}

ui.record.addEventListener('click', () => {
  if (recorder.recording) {
    recorder.stop();
    log('recording saved');
  } else {
    recorder.start();
    log('recording');
  }
  ui.record.classList.toggle('on', recorder.recording);
  ui.record.textContent = recorder.recording ? 'Stop & save' : 'Record';
  ui.recDot.classList.toggle('hidden', !recorder.recording);
  ui.record.blur();
});

// Space pops a word in the middle of the screen, handy for checking the sound.
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || e.target === ui.word || !landmarker) return;
  e.preventDefault();
  if (!e.repeat) pop(window.innerWidth / 2, window.innerHeight / 2, Math.random() < 0.5 ? -1 : 1, 'test pop');
});

// ---- tracking ----------------------------------------------------------------

/** Runs hand tracking once for every new camera frame. */
function watchFrames() {
  if ('requestVideoFrameCallback' in HTMLVideoElement.prototype) {
    const onFrame = () => {
      track(performance.now());
      video.requestVideoFrameCallback(onFrame);
    };
    video.requestVideoFrameCallback(onFrame);
  } else {
    const poll = () => {
      if (video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        track(performance.now());
      }
      requestAnimationFrame(poll);
    };
    requestAnimationFrame(poll);
  }
}

function track(now) {
  if (!landmarker || video.readyState < 2 || !video.videoWidth) return;
  const aspect = video.videoWidth / video.videoHeight;
  const res = landmarker.detectForVideo(video, now);
  detections++;

  // Mirror x and put everything in frame units so distances are equal in x and y.
  const found = res.landmarks.map((lm) => lm.map((p) => ({ x: (1 - p.x) * aspect, y: p.y, z: p.z * aspect })));
  const sides = res.landmarks.map((_, i) => res.handedness?.[i]?.[0]?.categoryName);
  visible = hands.update(found, now, sides);
  swipe.keep(hands.ids());

  const open = frame.update(visible, now);
  if (open !== wasWindowOpen) {
    log(open ? 'window open' : 'window closed');
    wasWindowOpen = open;
  }

  if (open || frame.hits > 0) {
    swipe.clear();
  } else {
    // Swipes use the unsmoothed palm so they fire the instant the motion qualifies.
    const view = layout(window.innerWidth, window.innerHeight, video.videoWidth, video.videoHeight);
    for (const h of visible) {
      const dir = swipe.update(h.id, h.palm, h.size, now);
      if (dir) {
        const at = toPx(view, palmCenter(h.pts));
        pop(at.x, at.y - view.ch * 0.08, dir === 'right' ? 1 : -1);
      }
    }
  }

  const n = visible.length;
  setStatus(n ? `tracking ${n} hand${n > 1 ? 's' : ''}` : 'show your hands', true);
}

// ---- drawing ---------------------------------------------------------------

function render(now) {
  requestAnimationFrame(render);
  const cw = window.innerWidth;
  const ch = window.innerHeight;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  if (video.readyState < 2 || !video.videoWidth) {
    ctx.fillStyle = '#110e1c';
    ctx.fillRect(0, 0, cw, ch);
    return;
  }

  const view = layout(cw, ch, video.videoWidth, video.videoHeight);
  drawVideo(ctx, video, view);

  if (frame.active && frame.corners) {
    drawWindow(ctx, video, view, frame.corners.map((p) => toPx(view, p)), settings.style, now / 1000);
  }

  bursts = bursts.filter((b) => drawBurst(ctx, b, now));
  pops = pops.filter((p) => drawPop(ctx, p, now, ch));

  if (now - fpsTimer > 500) {
    ui.fps.textContent = `${Math.round((detections * 1000) / (now - fpsTimer))} fps`;
    detections = 0;
    fpsTimer = now;
  }
  if (recorder.recording) {
    const s = Math.floor(recorder.elapsed());
    ui.recTime.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
}
requestAnimationFrame(render);
