// Records the canvas (video plus effects) and the pop sound into a downloadable clip.

const TYPES = [
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

export function createRecorder(canvas, getAudio) {
  let rec = null;
  let chunks = [];
  let startedAt = 0;

  function start() {
    const stream = canvas.captureStream(30);
    const audio = getAudio();
    if (audio) for (const track of audio.getAudioTracks()) stream.addTrack(track);
    const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t)) || '';
    rec = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 8_000_000 } : undefined);
    chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      const type = rec.mimeType || 'video/webm';
      const blob = new Blob(chunks, { type });
      const ext = type.includes('mp4') ? 'mp4' : 'webm';
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `gesture-pop-${stamp}.${ext}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      rec = null;
    };
    rec.start(250);
    startedAt = performance.now();
  }

  function stop() {
    rec?.stop();
  }

  return {
    start,
    stop,
    get recording() {
      return rec !== null && rec.state === 'recording';
    },
    elapsed: () => (rec ? (performance.now() - startedAt) / 1000 : 0),
  };
}
