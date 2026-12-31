/**
 * @typedef {{[key: string]: unknown}} JSONObject
 * @typedef {JSONObject & {_id: string, type: string, name: string,
 *   _mtime: string, state: JSONObject}} LibraryItem
 * @typedef {{authKey: string, user: JSONObject}} StremioSession
 * @typedef {[string, number]} ItemMetadata
 */

/** Errors contain no request bodies or credentials. */
export class StremioError extends Error {
  constructor(kind, message, status = null, code = null) {
    super(message);
    this.name = "StremioError";
    this.kind = kind;
    this.status = status;
    this.code = code;
  }
}

const object = v => v !== null && typeof v === "object" && !Array.isArray(v);
const invalid = () => new StremioError("data", "Invalid Stremio response");
const endpoint = value => new URL(value.endsWith("/") ? value : value + "/");

/** Clone JSON without projecting away fields added by other Stremio clients. */
export function cloneLibraryItem(item) {
  if (!object(item) || typeof item._id !== "string" || !object(item.state)) throw invalid();
  return JSON.parse(JSON.stringify(item));
}

/** Request-based Stremio API client. Bases and fetch can be injected for tests. */
export class StremioAPI {
  constructor({ apiBase = "https://api.strem.io/api/", linkBase = "https://link.stremio.com/api/v2/",
    fetch: fetcher = globalThis.fetch } = {}) {
    this.api = endpoint(apiBase);
    this.link = endpoint(linkBase);
    this.fetch = (...args) => fetcher(...args);
  }

  async request(url, body) {
    let response, data;
    try {
      const signal = globalThis.AbortSignal?.timeout?.(20000);
      response = await this.fetch(url, body === undefined ? { method: "GET", signal } : {
        method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
    } catch (cause) {
      throw new StremioError("offline", "Could not connect to Stremio");
    }
    try { data = await response.json(); } catch {
      if (!response.ok) throw new StremioError("http", "Stremio HTTP error", response.status);
      throw invalid();
    }
    if (object(data) && data.error) {
      const e = data.error;
      throw new StremioError("api", typeof e.message === "string" ? e.message : "Stremio API error",
        response.status, e.code ?? null);
    }
    if (!response.ok) throw new StremioError("http", "Stremio HTTP error", response.status);
    if (!object(data) || !Object.prototype.hasOwnProperty.call(data, "result")) throw invalid();
    return data.result;
  }

  /** @param {string} email @param {string} password @returns {Promise<StremioSession>} */
  async login(email, password) {
    const r = await this.request(new URL("login", this.api), { type: "Login", email, password, facebook: false });
    if (!object(r) || typeof r.authKey !== "string" || !r.authKey || !object(r.user)) throw invalid();
    return r;
  }

  /** Request a user-approved link code. */
  async startLink() {
    const url = new URL("create", this.link);
    url.searchParams.set("type", "Create");
    const r = await this.request(url);
    if (!object(r) || typeof r.code !== "string" || typeof r.link !== "string") throw invalid();
    let link;
    try { link = new URL(r.link); } catch { throw invalid(); }
    if (link.origin !== this.link.origin) throw invalid();
    return { code: r.code, link: link.href };
  }

  /** Return null until the user approves the link. */
  async claimLink(code) {
    const url = new URL("read", this.link);
    url.searchParams.set("type", "Read"); url.searchParams.set("code", code);
    const r = await this.request(url);
    return object(r) && typeof r.authKey === "string" && r.authKey ? r.authKey : null;
  }

  /** @param {string} authKey @returns {Promise<JSONObject>} */
  async getUser(authKey) {
    const r = await this.request(new URL("getUser", this.api), { type: "GetUser", authKey });
    if (!object(r)) throw invalid();
    return r;
  }

  /** Revoke this Stremio session. */
  async logout(authKey) {
    return this.request(new URL("logout", this.api), { type: "Logout", authKey });
  }

  /** Installed addon descriptors include private transport URLs. */
  async addonCollectionGet(authKey) {
    const r = await this.request(new URL("addonCollectionGet", this.api),
      { type: "AddonCollectionGet", authKey, update: false });
    if (!object(r) || !Array.isArray(r.addons)) throw invalid();
    return r.addons;
  }

  /** @param {string} authKey @returns {Promise<ItemMetadata[]>} */
  async datastoreMeta(authKey) {
    const r = await this.request(new URL("datastoreMeta", this.api), { authKey, collection: "libraryItem" });
    if (!Array.isArray(r) || r.some(p => !Array.isArray(p) || typeof p[0] !== "string" || !Number.isFinite(p[1]))) throw invalid();
    return r;
  }

  /** @param {string} authKey @param {string[]} ids @param {boolean} all @returns {Promise<LibraryItem[]>} */
  async datastoreGet(authKey, ids = [], all = false) {
    const r = await this.request(new URL("datastoreGet", this.api), { authKey, collection: "libraryItem", ids, all });
    if (!Array.isArray(r)) throw invalid();
    return r.map(cloneLibraryItem);
  }

  /** @param {string} authKey @param {LibraryItem[]} changes */
  async datastorePut(authKey, changes) {
    return this.request(new URL("datastorePut", this.api), {
      authKey, collection: "libraryItem", changes: changes.map(cloneLibraryItem),
    });
  }
}
