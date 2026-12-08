import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SwipeDetector, FrameTracker, WindowTracker, frameQuad, framePose, quadArea, handSize } from '../src/gestures.js';
import { HandTracker } from '../src/tracker.js';
import { OneEuro } from '../src/filters.js';

// Builds a 21-point hand at (cx, cy) in frame units, fingers pointing up.
// open: the "L" (thumb out, index straight, other fingers folded).
// spread: every finger straight, like an open palm. mirror: thumb on the left side.
function hand(cx, cy, { open = true, spread = false, mirror = false, scale = 1 } = {}) {
  const s = mirror ? -1 : 1;
  const P = (dx, dy) => ({ x: cx + dx * s * scale, y: cy + dy * scale, z: 0 });
  const pts = Array.from({ length: 21 }, () => P(0, 0));
  pts[0] = P(0, 0.1); // wrist
  pts[1] = P(0.03, 0.08);
  pts[2] = P(0.05, 0.06); // thumb base
  pts[3] = P(open ? 0.09 : 0.04, open ? 0.05 : 0.03);
  pts[4] = open ? P(0.13, 0.04) : P(0.03, 0.0); // thumb tip
  pts[5] = P(0.02, 0); // index knuckle
  pts[6] = P(0.02, -0.04);
  pts[7] = open ? P(0.02, -0.07) : P(0.03, -0.03);
  pts[8] = open ? P(0.02, -0.1) : P(0.03, 0.01); // index tip
  pts[9] = P(0, 0);
  pts[13] = P(-0.02, 0);
  pts[17] = P(-0.04, 0.01);
  for (const base of [9, 13, 17]) {
    const at = (dy) => ({ x: pts[base].x, y: pts[base].y + dy * scale, z: 0 });
    pts[base + 1] = at(-0.035);
    pts[base + 2] = spread ? at(-0.06) : at(-0.01); // folded fingers curl back down
    pts[base + 3] = spread ? at(-0.085) : at(0.015);
  }
  return pts;
}

function run(detector, path, size = 0.1, stepMs = 16) {
  const fired = [];
  path.forEach((p, i) => {
    const r = detector.update('h', p, size, i * stepMs);
    if (r) fired.push({ dir: r, at: i });
  });
  return fired;
}

test('fast sideways movement is a swipe, in both directions', () => {
  const right = run(new SwipeDetector(), Array.from({ length: 15 }, (_, i) => ({ x: 0.4 + i * 0.03, y: 0.5 })));
  assert.equal(right[0]?.dir, 'right');
  const left = run(new SwipeDetector(), Array.from({ length: 15 }, (_, i) => ({ x: 1.2 - i * 0.03, y: 0.5 })));
  assert.equal(left[0]?.dir, 'left');
});

test('a swipe fires early, before the motion ends', () => {
  const fired = run(new SwipeDetector(), Array.from({ length: 20 }, (_, i) => ({ x: 0.3 + i * 0.03, y: 0.5 })));
  assert.ok(fired[0].at <= 8, `fired at step ${fired[0].at}`);
});

test('slow drift, vertical motion and jitter are not swipes', () => {
  assert.equal(run(new SwipeDetector(), Array.from({ length: 120 }, (_, i) => ({ x: 0.3 + i * 0.003, y: 0.5 }))).length, 0);
  assert.equal(run(new SwipeDetector(), Array.from({ length: 15 }, (_, i) => ({ x: 0.8 + i * 0.01, y: 0.2 + i * 0.05 }))).length, 0);
  const jitter = Array.from({ length: 200 }, (_, i) => ({ x: 0.8 + (i % 2 ? 0.02 : -0.02), y: 0.5 }));
  assert.equal(run(new SwipeDetector(), jitter).length, 0);
});

test('thresholds scale with hand size', () => {
  // A small motion that is a real swipe for a small, far-away hand...
  const path = Array.from({ length: 10 }, (_, i) => ({ x: 0.8 + i * 0.012, y: 0.5 }));
  assert.equal(run(new SwipeDetector(), path, 0.05).length, 1);
  // ...is too small to count for a big hand close to the camera.
  assert.equal(run(new SwipeDetector(), path, 0.2).length, 0);
});

test('one long swipe fires once', () => {
  assert.equal(run(new SwipeDetector(), Array.from({ length: 25 }, (_, i) => ({ x: 0.1 + i * 0.05, y: 0.5 }))).length, 1);
});

test('frame pose is the L shape, not a fist or an open palm', () => {
  assert.ok(framePose(hand(0.5, 0.5)));
  assert.ok(!framePose(hand(0.5, 0.5, { open: false })));
  assert.ok(!framePose(hand(0.5, 0.5, { spread: true })));
  assert.ok(Math.abs(handSize(hand(0.5, 0.5)) - 0.1) < 1e-9);
});

test('two open hands make a window, a closed hand does not', () => {
  const q = frameQuad(hand(0.5, 0.5, { mirror: true }), hand(1.3, 0.5));
  assert.ok(q && q.length === 4);
  assert.ok(quadArea(q) > 0.05);
  assert.equal(frameQuad(hand(0.5, 0.5, { mirror: true }), hand(1.3, 0.5, { open: false })), null);
});

test('window opens after a few frames and survives a brief dropout', () => {
  const f = new FrameTracker();
  const q = frameQuad(hand(0.5, 0.5, { mirror: true }), hand(1.3, 0.5));
  assert.equal(f.update(q), false);
  f.update(q);
  assert.equal(f.update(q), true);
  assert.equal(f.update(null), true);
  for (let i = 0; i < 8; i++) f.update(null);
  assert.equal(f.active, false);
});

test('hands keep their identity when the detector swaps their order', () => {
  const tr = new HandTracker();
  const [a, b] = tr.update([hand(0.4, 0.5), hand(1.3, 0.5)], 0).map((h) => h.id);
  const next = tr.update([hand(1.32, 0.5), hand(0.42, 0.5)], 16);
  assert.equal(next.find((h) => h.palm.x < 0.9).id, a);
  assert.equal(next.find((h) => h.palm.x > 0.9).id, b);
});

test('a hand lost for a moment mid-swipe keeps its identity', () => {
  const tr = new HandTracker();
  const id = tr.update([hand(0.4, 0.5)], 0)[0].id;
  assert.equal(tr.update([], 16).length, 0);
  assert.equal(tr.update([], 33).length, 0);
  assert.equal(tr.update([hand(0.75, 0.5)], 50)[0].id, id);
  tr.update([], 400);
  assert.notEqual(tr.update([hand(0.75, 0.5)], 420)[0].id, id);
});

test('smoothing removes jitter but keeps up with fast moves', () => {
  const f = new OneEuro(1.2, 6);
  let spread = 0;
  for (let i = 0; i < 120; i++) {
    const v = f.filter(0.5 + (i % 2 ? 0.004 : -0.004), i / 60);
    if (i > 60) spread = Math.max(spread, Math.abs(v - 0.5));
  }
  assert.ok(spread < 0.002, `still jitters by ${spread}`);
  const g = new OneEuro(1.2, 6);
  let v = 0;
  for (let i = 0; i <= 10; i++) v = g.filter(i * 0.05, i / 60);
  assert.ok(0.5 - v < 0.08, `lags by ${0.5 - v}`);
});

test('window holds when one hand drops out briefly, then closes', () => {
  const w = new WindowTracker();
  const L = { id: 1, pts: hand(0.5, 0.5, { mirror: true }), framing: true };
  const R = { id: 2, pts: hand(1.3, 0.5), framing: true };
  for (let i = 0; i < 3; i++) w.update([L, R], i * 33);
  assert.equal(w.active, true);
  for (let i = 3; i < 10; i++) assert.equal(w.update([L], i * 33), true, `closed at frame ${i}`);
  for (let i = 10; i < 30; i++) w.update([L], i * 33);
  assert.equal(w.active, false);
});

test('a single framing hand never opens a window', () => {
  const w = new WindowTracker();
  const L = { id: 1, pts: hand(0.5, 0.5, { mirror: true }), framing: true };
  for (let i = 0; i < 20; i++) w.update([L], i * 33);
  assert.equal(w.active, false);
});
