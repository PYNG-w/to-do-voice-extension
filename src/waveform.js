/**
 * waveform.js — a tiny live audio-level visualizer.
 *
 * Usage:
 *   const wave = createWaveform(canvasEl);
 *   wave.start(mediaStream);   // draws until…
 *   wave.stop();
 *
 * Bars are drawn in the canvas's CSS `color`, so styling stays in CSS.
 * It only *reads* the stream; it never stops the stream's tracks.
 */

const BAR_COUNT = 28;

export function createWaveform(canvas) {
  let audioCtx = null;
  let source = null;
  let analyser = null;
  let raf = 0;
  const levels = new Array(BAR_COUNT).fill(0); // rolling history, newest on the right

  function sizeCanvas() {
    const dpr = window.devicePixelRatio || 1;
    const { width, height } = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
  }

  function draw() {
    const g = canvas.getContext("2d");
    const data = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(data);

    // RMS of the current frame → 0..1 level (boosted so speech fills the bars).
    let sum = 0;
    for (const v of data) sum += ((v - 128) / 128) ** 2;
    const level = Math.min(1, Math.sqrt(sum / data.length) * 4);
    levels.shift();
    levels.push(level);

    const { width: w, height: h } = canvas;
    g.clearRect(0, 0, w, h);
    g.fillStyle = getComputedStyle(canvas).color;
    const slot = w / BAR_COUNT;
    const barW = Math.max(1, slot * 0.6);
    levels.forEach((lv, i) => {
      const barH = Math.max(h * 0.08, lv * h);
      g.fillRect(i * slot + (slot - barW) / 2, (h - barH) / 2, barW, barH);
    });
    raf = requestAnimationFrame(draw);
  }

  return {
    start(stream) {
      this.stop();
      try {
        audioCtx = new AudioContext();
        // May start suspended without a user gesture (e.g. keyboard shortcut); try to resume.
        if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
        source = audioCtx.createMediaStreamSource(stream);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 1024;
        source.connect(analyser); // not connected to speakers: no echo
        levels.fill(0);
        sizeCanvas();
        canvas.hidden = false;
        draw();
      } catch {
        this.stop(); // visualizer is optional; recording continues without it
      }
    },

    stop() {
      cancelAnimationFrame(raf);
      raf = 0;
      source?.disconnect();
      audioCtx?.close().catch(() => {});
      audioCtx = source = analyser = null;
      canvas.hidden = true;
    },
  };
}
