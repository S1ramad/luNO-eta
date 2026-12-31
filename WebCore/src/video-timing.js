// Preserve presentation order while writing samples in decode order at a stable cadence.
export function videoTiming(frames, tickToClock, nominal = 0) {
  if (!frames.length) return { base: 0, samples: [] };
  const raw = frames.map(f => f.tick * tickToClock);
  const sorted = raw.slice().sort((a,b) => a-b);
  const gaps = sorted.slice(1).map((x,i) => x-sorted[i]).filter(x => x > 0).sort((a,b) => a-b);
  const duration = nominal || (gaps.length ? gaps[Math.floor(gaps.length / 2)] : 3750);
  const grid = Math.round(sorted[0] / duration), start = grid * duration;
  const base = Math.max(0, Math.round(start));
  const snap = x => {
    const y = Math.round(x / duration) * duration;
    return Math.round(Math.abs(y - x) <= tickToClock * 1.01 ? y : x);
  };
  return { base, samples: frames.map((f,i) => {
    const dts = Math.round((grid + i) * duration);
    const end = Math.round((grid + i + 1) * duration);
    return { a: f.a, z: f.z, key: f.key, long: end - dts, shift: snap(raw[i]) - dts };
  }) };
}
