import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SwipeDetector, FrameTracker, frameQuad, framePose, quadArea } from '../src/gestures.js';

// Builds a 21-point hand at (cx, cy). `open` puts the thumb out and the index finger straight up.
function hand(cx, cy, { open = true, mirror = false } = {}) {
  const s = mirror ? -1 : 1;
  const pts = Array.from({ length: 21 }, () => ({ x: cx, y: cy }));
  pts[0] = { x: cx, y: cy + 0.1 }; // wrist
  pts[5] = { x: cx + 0.02 * s, y: cy }; // index base
  pts[9] = { x: cx, y: cy };
  pts[13] = { x: cx - 0.02 * s, y: cy };
  pts[17] = { x: cx - 0.04 * s, y: cy + 0.01 };
  pts[6] = { x: cx + 0.02 * s, y: cy - 0.04 }; // index middle joint
  pts[8] = open ? { x: cx + 0.02 * s, y: cy - 0.12 } : { x: cx + 0.02 * s, y: cy + 0.01 };
  pts[4] = open ? { x: cx + 0.12 * s, y: cy + 0.05 } : { x: cx + 0.025 * s, y: cy + 0.01 };
  return pts;
}

test('fast sideways movement is a swipe', () => {
  const d = new SwipeDetector();
  let result = null;
  for (let i = 0; i <= 10; i++) result = d.update('h', { x: 0.3 + i * 0.03, y: 0.5 }, 1000 + i * 20) || result;
  assert.equal(result, 'right');
});

test('leftward swipe is reported as left', () => {
  const d = new SwipeDetector();
  let result = null;
  for (let i = 0; i <= 10; i++) result = d.update('h', { x: 0.7 - i * 0.03, y: 0.5 }, i * 20) || result;
  assert.equal(result, 'left');
});

test('slow drift and vertical movement are not swipes', () => {
  const slow = new SwipeDetector();
  for (let i = 0; i <= 100; i++) assert.equal(slow.update('h', { x: 0.2 + i * 0.004, y: 0.5 }, i * 20), null);
  const vertical = new SwipeDetector();
  for (let i = 0; i <= 10; i++) assert.equal(vertical.update('h', { x: 0.5 + i * 0.01, y: 0.2 + i * 0.05 }, i * 20), null);
});

test('one long swipe fires once because of the cooldown', () => {
  const d = new SwipeDetector();
  let count = 0;
  for (let i = 0; i <= 15; i++) if (d.update('h', { x: 0.1 + i * 0.05, y: 0.5 }, i * 20)) count++;
  assert.equal(count, 1);
});

test('two open hands make a window, closed hands do not', () => {
  assert.ok(framePose(hand(0.3, 0.5)));
  assert.ok(!framePose(hand(0.3, 0.5, { open: false })));
  const q = frameQuad(hand(0.25, 0.5, { mirror: true }), hand(0.75, 0.5));
  assert.ok(q && q.length === 4);
  assert.ok(quadArea(q) > 0.05);
  assert.equal(frameQuad(hand(0.25, 0.5), hand(0.75, 0.5, { open: false })), null);
});

test('window opens after a few frames and survives a brief dropout', () => {
  const f = new FrameTracker();
  const q = frameQuad(hand(0.25, 0.5, { mirror: true }), hand(0.75, 0.5));
  assert.equal(f.update(q), false);
  f.update(q);
  assert.equal(f.update(q), true);
  assert.equal(f.update(null), true);
  for (let i = 0; i < 8; i++) f.update(null);
  assert.equal(f.active, false);
});
