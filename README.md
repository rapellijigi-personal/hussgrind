# gesture-pop

Webcam effects you control with your hands, right in the browser.

- **Swipe** one hand left or right to pop a word onto the screen with a sound.
- **Hold up both hands** with thumbs and index fingers out. A glass window opens between your fingertips and follows them as you move. Pick **Mono**, **Heat** or **Frost**.
- **Record** saves a clip of the screen with the sound, ready to post.

Change the word in the panel; it defaults to "Huss". Under **Sound**, pick **One** for a single "huss" per swipe, **Full clip** for the whole sound, or **Off**. Press <kbd>Space</kbd> for a test pop.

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

These cover swipe detection and the two-hand window logic.

## Code

- `src/main.js`: camera, hand tracking loop, controls
- `src/gestures.js`: swipe detector and two-hand window (no browser APIs, so it's testable)
- `src/draw.js`: video, glass window, hand markers and word pops
- `src/sound.js`: pop sound through Web Audio, also routed into recordings
- `src/recorder.js`: canvas and audio recording to MP4 or WebM

## Sound credit

`assets/huss-huss-huss.mp3` is the "Huss Huss Huss" clip from myinstants.com, uploaded by another user. It's here for personal use only. Swap in your own recording before making this repo public.
