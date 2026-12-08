import { FilesetResolver, HandLandmarker } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/vision_bundle.mjs';
import { SwipeDetector, FrameTracker, frameQuad, palmCenter } from './gestures.js';
import { layout, toPx, drawVideo, drawWindow, drawHand, drawPop } from './draw.js';
import { initSound, playPop, soundStream } from './sound.js';
import { createRecorder } from './recorder.js';

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const SOUND_URL = 'assets/huss-huss-huss.mp3';
const POP_COLORS = ['#b8ff5c', '#7df9ff', '#ff7ac6', '#ffd84d'];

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

const settings = { style: 'mono', sound: 'single' };
const swipe = new SwipeDetector();
const frame = new FrameTracker();
const recorder = createRecorder(canvas, soundStream);

let landmarker = null;
let hands = [];
let pops = [];
let popCount = 0;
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
  const li = document.createElement('li');
  li.textContent = `[${((performance.now() - t0) / 1000).toFixed(1).padStart(5, ' ')}] ${text}`;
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
  pops.push({ text: word(), x, y, dir, born: performance.now(), color: POP_COLORS[popCount++ % POP_COLORS.length] });
  playPop(settings.sound);
  log(`${source} ${dir === 1 ? '→' : '←'} ${word()}`);
}

// ---- start-up --------------------------------------------------------------

async function startCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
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
    minHandDetectionConfidence: 0.6,
    minHandPresenceConfidence: 0.6,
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

// ---- main loop -------------------------------------------------------------

function track(now, view) {
  const res = landmarker.detectForVideo(video, now);
  detections++;
  // Keys must stay stable while a hand moves, so use the model's handedness;
  // fall back to the index when both hands get the same label.
  const sides = res.landmarks.map((_, i) => res.handedness?.[i]?.[0]?.categoryName ?? `hand${i}`);
  hands = res.landmarks.map((lm, i) => ({
    pts: lm.map((p) => ({ x: 1 - p.x, y: p.y })),
    key: sides.indexOf(sides[i]) === sides.lastIndexOf(sides[i]) ? sides[i] : `${sides[i]}-${i}`,
  }));
  const keys = hands.map((h) => h.key);
  swipe.keep(keys);

  const quad = hands.length === 2 ? frameQuad(hands[0].pts, hands[1].pts) : null;
  const open = frame.update(quad);
  if (open !== wasWindowOpen) {
    log(open ? 'window open' : 'window closed');
    wasWindowOpen = open;
  }

  if (open || frame.hits > 0) {
    swipe.clear();
  } else {
    for (const h of hands) {
      const c = palmCenter(h.pts);
      const dir = swipe.update(h.key, c, now);
      if (dir) {
        const px = toPx(view, c);
        pop(px.x, px.y - view.ch * 0.08, dir === 'right' ? 1 : -1);
      }
    }
  }

  setStatus(hands.length ? `tracking ${hands.length} hand${hands.length > 1 ? 's' : ''}` : 'show your hands', true);
}

function render(now) {
  requestAnimationFrame(render);
  const cw = window.innerWidth;
  const ch = window.innerHeight;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  if (video.readyState < 2 || !video.videoWidth) {
    ctx.fillStyle = '#0b0c0a';
    ctx.fillRect(0, 0, cw, ch);
    return;
  }

  const view = layout(cw, ch, video.videoWidth, video.videoHeight);
  if (landmarker && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    track(now, view);
  }

  drawVideo(ctx, video, view);

  if (frame.active && frame.corners) {
    drawWindow(ctx, video, view, frame.corners.map((p) => toPx(view, p)), settings.style, now / 1000);
  }

  hands.forEach((h, i) => {
    const pts = h.pts.map((p) => toPx(view, p));
    let label = 'one';
    if (hands.length === 2) {
      const other = hands[1 - i].pts;
      label = palmCenter(h.pts).x < palmCenter(other).x ? 'left' : 'right';
    }
    drawHand(ctx, pts, label);
  });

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
