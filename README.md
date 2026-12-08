# hussgrind

Webcam effects you control with your hands, right in the browser.

**Try it: [hussgrind.vercel.app](https://hussgrind.vercel.app)**

- **Swipe** one hand left or right to pop a word onto the screen with a sound.
- **Make an L with both hands**: index finger up, thumb out, other fingers folded. A glass window opens between your fingertips and follows them as you move. Pick **Mono**, **Heat** or **Frost**. An open palm doesn't trigger it.
- **Record** saves a clip of the screen with the sound, ready to post.

Change the word in the panel; it defaults to "Huss". Under **Sound**, pick **One** for a single "huss" per swipe, **Triple** for "huss huss huss", or **Off**. Press <kbd>Space</kbd> for a test pop.

## How the tracking works

- **Smooth, not laggy:** every landmark goes through a One Euro filter, which removes jitter when your hand is still and follows instantly when it moves.
- **Stable hands:** each hand keeps its identity across frames, matched by position and left/right label, even when the model swaps their order.
- **Blur-proof swipes:** a fast swipe often blurs the hand out of tracking for a few frames. The swipe detector compares where the hand vanished with where it reappears, so those swipes still count. Diagonal chops count too, and thresholds scale with your hand's size, so distance from the camera doesn't matter.
- **A steady window:** the L-pose has to hold for a couple of frames to switch on or off, and if one hand drops out for a moment, its corners are held for 0.4 s.

Video never leaves your device. Hand tracking runs locally with [MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker); the library and model load from a CDN the first time.

## Run it

No build step. Serve the folder over HTTP, since browsers only allow the camera on `localhost` or HTTPS:

```bash
npm start
```

Then open http://localhost:5180 and click **Start camera**. Chrome works best.

## Tests

```bash
npm test
```

These cover swipe detection, hand identity, smoothing and the two-hand window.

## Code

- `src/main.js`: camera, hand tracking loop, controls
- `src/gestures.js`: hand poses, swipe detector and two-hand window (no browser APIs, so it's testable)
- `src/tracker.js`: hand identity across frames, smoothing, pose memory
- `src/filters.js`: One Euro filter
- `src/draw.js`: video, glass window, hand skeletons, trails, swipe bursts and word pops
- `src/sound.js`: pop sound through Web Audio, also routed into recordings
- `src/recorder.js`: canvas and audio recording to MP4 or WebM

## Sound credit

`assets/huss-huss-huss.mp3` is the "Huss Huss Huss" clip from myinstants.com, uploaded by another user. It's here for personal use only. Swap in your own recording before making this repo public.
