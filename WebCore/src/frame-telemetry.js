// Presentation cadence and decoder counters measure different stages of playback.
export class FrameTelemetry {
  constructor(fps = 0) { this.fps = fps; this.reset(); }
  reset() { this.last = null; this.start = null; this.count = this.elapsed = this.pairs = this.late = this.skipped = this.longTasks = this.maxGap = 0; this.intervals = []; }
  expect(fps) { if (Number.isFinite(fps) && fps > 0 && fps <= 240) this.fps = fps; }
  task(ms) { if (ms > 50) this.longTasks++; }
  frame(m) {
    if (!Number.isFinite(m.mediaTime)) return;
    const now = m.presentationTime ?? m.expectedDisplayTime;
    if (this.last && (m.mediaTime <= this.last.mediaTime || !Number.isFinite(now) || now < this.last.now)) this.last = null;
    if (this.last) {
      const dt = (m.mediaTime - this.last.mediaTime) * 1000, gap = now - this.last.now;
      if (Number.isFinite(gap) && gap > 0) { this.elapsed += gap; this.pairs++; }
      if (dt > 0 && dt < 250) { this.intervals.push(dt); if (this.intervals.length > 60) this.intervals.shift(); }
      const sorted = this.intervals.slice().sort((a,b) => a-b);
      const expected = this.fps ? 1000 / this.fps : sorted.length >= 5 ? sorted[Math.floor(sorted.length / 2)] : 0;
      if (expected) {
        this.maxGap = Math.max(this.maxGap, gap, dt);
        const presented = Number.isFinite(m.presentedFrames) && Number.isFinite(this.last.presentedFrames)
          ? m.presentedFrames - this.last.presentedFrames : 1;
        // Callback gaps alone can mean the main thread missed callbacks, so retain a presentation estimate.
        const missed = Math.max(0, Math.round(dt / expected) - 1, presented - 1);
        if (dt > expected * 1.5 || gap > expected * 1.5 || missed) { this.late++; this.skipped += missed; }
      }
    }
    if (this.start === null) this.start = now;
    this.count++;
    this.last = { mediaTime: m.mediaTime, now, presentedFrames: m.presentedFrames };
  }
  snapshot(quality = {}) {
    const sorted = this.intervals.slice().sort((a,b) => a-b);
    const inferred = sorted.length >= 5 ? 1000 / sorted[Math.floor(sorted.length / 2)] : null;
    const total = quality.totalVideoFrames ?? null, dropped = quality.droppedVideoFrames ?? null;
    return { expectedFps: this.fps || inferred, renderedFps: this.elapsed > 0 ? this.pairs * 1000 / this.elapsed : null,
      total, dropped, dropPercent: total ? 100 * dropped / total : null,
      late: this.late, skipped: this.skipped, maxGap: this.maxGap, longTasks: this.longTasks };
  }
}
