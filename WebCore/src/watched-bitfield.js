import pako from "pako";

const MAX_VIDEOS = 1_000_000;
const bytesFor = n => Math.ceil(n / 8);
const bit = (bytes, i) => Boolean(bytes[i >> 3] & (1 << (i & 7)));
const write = (bytes, i, value) => {
  const mask = 1 << (i & 7);
  if (value) bytes[i >> 3] |= mask;
  else bytes[i >> 3] &= ~mask;
};
function idsChecked(ids) {
  if (!Array.isArray(ids) || ids.length > MAX_VIDEOS ||
      ids.some(id => typeof id !== "string" || !id) || new Set(ids).size !== ids.length)
    throw new Error("Invalid or duplicate video IDs");
  return ids.slice();
}
function unpack(text) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text) || text.length > 200_000)
    throw new Error("Invalid watched encoding");
  const binary = atob(text);
  const compressed = Uint8Array.from(binary, c => c.charCodeAt(0));
  if (compressed.length < 6 || (compressed[0] & 15) !== 8 ||
      ((compressed[0] << 8) + compressed[1]) % 31 !== 0)
    throw new Error("Expected zlib data");
  const inflater = new pako.Inflate({ chunkSize: 4096 });
  const chunks = []; let size = 0;
  inflater.onData = chunk => {
    size += chunk.length;
    if (size > bytesFor(MAX_VIDEOS)) throw new Error("Watched data exceeds limit");
    chunks.push(chunk);
  };
  if (!inflater.push(compressed, true) || inflater.err || !inflater.ended)
    throw new Error("Invalid compressed watched data");
  const bytes = new Uint8Array(size); let at = 0;
  for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.length; }
  return bytes;
}
function pack(bytes) {
  const compressed = pako.deflate(bytes);
  let binary = "";
  for (const b of compressed) binary += String.fromCharCode(b);
  return btoa(binary);
}

/**
 * Order metadata videos as Stremio core does. Specials (season 0) precede
 * regular seasons. Missing series information and release dates sort first.
 * @param {Array<object>} videos
 * @returns {string[]}
 */
export function stremioVideoOrder(videos) {
  const number = x => Number.isInteger(x) ? x : -Infinity;
  const date = x => { const n = typeof x === "string" ? Date.parse(x) : NaN; return Number.isFinite(n) ? n : -Infinity; };
  const compare = (a, b) => a === b ? 0 : a < b ? -1 : 1;
  const key = v => {
    const info = v.seriesInfo ?? v.series_info ?? v;
    return [number(info.season), number(info.episode), date(v.released)];
  };
  return idsChecked(videos.slice().sort((a, b) => {
    const x = key(a), y = key(b);
    return compare(x[0], y[0]) || compare(x[1], y[1]) || compare(x[2], y[2]);
  }).map(v => v.id));
}

/** Stremio's anchored, zlib-compressed, least-significant-bit-first bitmap. */
export class WatchedBitfield {
  constructor(videoIds) {
    this.ids = idsChecked(videoIds);
    this.index = new Map(this.ids.map((id, i) => [id, i]));
    this.bytes = new Uint8Array(bytesFor(this.ids.length));
  }

  /**
   * Restore against the current video list. Missing anchors throw by default
   * to protect history during writes. Use missingAnchor="clear" for the
   * official client's empty-field fallback when displaying read-only data.
   * @param {string|null} serialized
   * @param {string[]} videoIds
   * @param {{missingAnchor?: "throw"|"clear"}} options
   */
  static parse(serialized, videoIds, { missingAnchor = "throw" } = {}) {
    const field = new WatchedBitfield(videoIds);
    if (serialized === null || serialized === undefined || serialized === "") return field;
    if (typeof serialized !== "string") throw new Error("Invalid watched field");
    const parts = serialized.split(":");
    if (parts.length < 3) throw new Error("Invalid watched field");
    const encoded = parts.pop(), lengthText = parts.pop(), anchor = parts.join(":");
    if (!anchor || !/^[1-9]\d*$/.test(lengthText)) throw new Error("Invalid watched anchor");
    const length = Number(lengthText);
    if (!Number.isSafeInteger(length) || length > MAX_VIDEOS) throw new Error("Invalid watched length");
    const old = unpack(encoded);
    if (old.length < bytesFor(length)) throw new Error("Truncated watched data");
    const anchorIndex = field.index.get(anchor);
    if (anchorIndex === undefined) {
      if (missingAnchor === "clear") return field;
      throw new Error("Watched anchor is missing from metadata");
    }
    const shift = length - 1 - anchorIndex;
    for (let i = 0; i < field.ids.length; i++) {
      const oldIndex = i + shift;
      if (oldIndex >= 0 && oldIndex < length && bit(old, oldIndex)) write(field.bytes, i, true);
    }
    return field;
  }

  getVideo(id) { const i = this.index.get(id); return i !== undefined && bit(this.bytes, i); }
  setVideo(id, watched) {
    const i = this.index.get(id);
    if (i === undefined) throw new Error("Unknown video ID");
    write(this.bytes, i, Boolean(watched));
    return this;
  }
  serialize() {
    if (!this.ids.length) return null;
    let last = this.ids.length - 1;
    while (last > 0 && !bit(this.bytes, last)) last--;
    return this.ids[last] + ":" + (last + 1) + ":" + pack(this.bytes);
  }
}
