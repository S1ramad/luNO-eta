import { FrameTelemetry } from "../../WebCore/src/frame-telemetry.js";

export class PresentationMonitor {
  constructor(video) {
    this.video = video; this.data = new FrameTelemetry(); this.events = new AbortController();
    const options = { signal: this.events.signal };
    video.addEventListener("seeking", () => this.reset(), options);
    video.addEventListener("playing", () => this.start(), options);
    video.addEventListener("pause", () => this.stop(), options);
    video.addEventListener("ended", () => this.stop(), options);
    try {
      this.observer = new PerformanceObserver(list => {
        if (!video.paused) for (const entry of list.getEntries()) this.data.task(entry.duration);
      });
      if (!PerformanceObserver.supportedEntryTypes?.includes("longtask")) { this.observer.disconnect(); this.observer = null; }
      else this.observer.observe({ type: "longtask", buffered: false });
    } catch { this.observer = null; }
    if (!video.paused) this.start();
  }
  expect(nanoseconds) { if (nanoseconds > 0) this.data.expect(1e9 / nanoseconds); else this.data.fps = 0; }
  reset() { this.data.reset(); }
  start() {
    if (this.running) return;
    this.running = true; this.lastRAF = null;
    if (this.video.requestVideoFrameCallback) {
      const frame = (_, m) => { if (!this.running) return; this.data.frame(m); this.rvfc = this.video.requestVideoFrameCallback(frame); };
      this.rvfc = this.video.requestVideoFrameCallback(frame);
    }
    if (!this.observer || !this.video.requestVideoFrameCallback) {
      const tick = t => {
        if (!this.running) return;
        if (!this.observer && this.lastRAF !== null) this.data.task(t - this.lastRAF);
        this.lastRAF = t;
        if (!this.video.requestVideoFrameCallback && this.video.currentTime !== this.lastMedia) {
          this.lastMedia = this.video.currentTime;
          // Without frame callbacks, currentTime cannot establish presented-frame cadence.
        }
        this.raf = requestAnimationFrame(tick);
      };
      this.raf = requestAnimationFrame(tick);
    }
  }
  stop() {
    this.running = false;
    if (this.rvfc != null) this.video.cancelVideoFrameCallback?.(this.rvfc);
    if (this.raf != null) cancelAnimationFrame(this.raf);
    this.data.last = null;
  }
  snapshot(quality) { return this.data.snapshot(quality); }
  close() { this.stop(); this.events.abort(); this.observer?.disconnect(); }
}
