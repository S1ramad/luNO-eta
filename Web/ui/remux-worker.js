import { Film, Mp4Film, Links, Remote } from "./mkv.js";

let film, file, lanes = new Map(), sent = new Map();
const transfers = (...values) => [...new Set(values.filter(x => x instanceof Uint8Array).map(x => x.buffer))];
self.onmessage = async ({ data: m }) => {
  try {
    let result, transfer = [];
    if (m.op === "open") {
      Links.base = m.base;
      file = new Remote(m.url);
      const works = mime => mime.startsWith("video/") || m.supported.includes(mime);
      film = m.head[0] === 0x1a ? await Film.open(file, m.head, works) : await Mp4Film.open(file, m.head, works);
      if (film) {
        const opening = film.video.opening();
        result = { video: { mime: film.video.mime, opening }, sounds: film.sounds, texts: film.texts,
          tracks: film.mkv.tracks, pieces: film.pieces.map(p => ({ from: { time: p.from.time }, to: p.to && { time: p.to.time } })),
          duration: film.duration, blind: film.blind, mute: film.mute, container: film.container };
        transfer = transfers(opening);
      } else result = null;
    } else if (m.op === "lane") {
      const lane = await film.lane(m.number, m.index);
      if (lane) {
        lanes.set(m.number, lane);
        const opening = lane.opening();
        result = { track: { number: lane.track.number }, mime: lane.mime, opening, wasm: !!lane.turner };
        transfer = transfers(opening);
      } else result = null;
    } else if (m.op === "piece") {
      const lane = lanes.get(m.number), p = await film.piece(m.index, lane);
      const said = [];
      for (const [id, cues] of film.said) {
        const signature = cues.length + ":" + (cues[cues.length - 1]?.start ?? "");
        if (sent.get(id) !== signature) { sent.set(id, signature); said.push([id, cues]); }
      }
      result = { ...p, said, decode: lane?.turner?.stats || null, throughput: file.throughputMbps,
        cached: file.cached?.data.length || 0 };
      transfer = transfers(p.video, p.audio);
    } else if (m.op === "seek") { file?.cancelWarm(); result = true; }
    self.postMessage({ id: m.id, result }, transfer);
  } catch (e) {
    const detail = String(e.message || "").replace(/https?:\/\/\S+/gi, "[redacted]").replace(/(?:token|authKey|key)=[^ &]+/gi, "[redacted]");
    self.postMessage({ id: m.id, error: m.op + ": " + e.name + ": " + detail });
  }
};
