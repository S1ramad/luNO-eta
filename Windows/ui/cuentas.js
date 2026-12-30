// Cuentas con teclado: crear, entrar, recuperar, perfiles, aparatos e historial. Lo mismo que Cloud.swift; el resto está en WebCore/src/nucleo.js.
import { Addon, Cloud, HELP, Profile, Times, Trouble, Watch, each, lun, zip } from "../../WebCore/src/nucleo.js";
import { AppModel } from "../../WebCore/src/modelo.js";
import { Secret, Store } from "./puente.js";
const { query, list, parse, text } = HELP;
export const SHORTEST = 8, LIMIT = Profile.LIMIT;
const BACK = "luneta://entrar", json = s => { try { return JSON.parse(s); } catch (e) { return null; } };
const say = (what, m) => new Trouble(what, m);
const WORDS = {
  over_email_send_rate_limit: "Ya se mandaron varios correos. Espera un rato antes de pedir otro.", over_request_rate_limit: "Demasiados intentos. Espera un momento.",
  email_address_not_authorized: "Todavía no podemos mandarle correos a esta dirección.", email_address_invalid: "Revisa el correo, parece que está mal escrito.", validation_failed: "Revisa el correo, parece que está mal escrito.",
  otp_disabled: "No hay una cuenta con ese correo. Revisa que esté bien escrito o crea una.", signup_disabled: "Por ahora no se pueden crear cuentas.", user_not_found: "No hay una cuenta con ese correo. Revisa que esté bien escrito o crea una.",
  invalid_credentials: "El correo o la contraseña no son correctos.", weak_password: `Usa una contraseña de al menos ${SHORTEST} caracteres que no sea fácil de adivinar.`,
  user_already_exists: "Ya hay una cuenta con ese correo. Inicia sesión o recupera tu contraseña.", email_exists: "Ya hay una cuenta con ese correo. Inicia sesión o recupera tu contraseña.", otp_expired: "Ese código no es correcto o ya venció.",
};
/** El servidor explica qué pasó con un código; aquí se dice en español. */
const plainly = e => { const c = String(e.detail || "").split(" ").find(w => WORDS[w]); return c ? Object.assign(say("cuenta", WORDS[c]), { code: c }) : e; };
async function challenge() {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_", v = Array.from(crypto.getRandomValues(new Uint8Array(64)), b => letters[b & 63]).join("");
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v))); return { code_challenge: btoa(String.fromCharCode(...h)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), code_challenge_method: "s256" };
}

export class Account extends Cloud {
  async ask(path, body, q = [], method = "POST", auth = false) { try { return await this.call(method, path, { q, body, auth }); } catch (e) { throw plainly(e); } }
  /** true si ya quedó adentro; false si falta el código del correo. */
  async signUp(email, password) {
    const r = await this.ask("auth/v1/signup", { email, password, ...await challenge() }, [["redirect_to", BACK]]), o = parse(r.text) || {}; if (o.access_token) { this.set(this.readSession(r)); return true; }
    const u = o.user || o; if (Array.isArray(u.identities) && !u.identities.length) throw say("cuenta", WORDS.email_exists); return false;
  }
  async signIn(email, password) { this.set(this.readSession(await this.ask("auth/v1/token", { email, password }, [["grant_type", "password"]]))); }
  async recover(email) { await this.ask("auth/v1/recover", { email, ...await challenge() }, [["redirect_to", BACK]]); }
  async resend(email) { await this.ask("auth/v1/resend", { type: "signup", email, ...await challenge() }, [["redirect_to", BACK]]); }
  async enter(email, code, type) { try { this.set(this.readSession(await this.call("POST", "auth/v1/verify", { body: { type, email, token: code.replace(/\D/g, "") }, auth: false }))); } catch (e) { if (e.what === "server" && /^4/.test(e.detail) && !e.detail.startsWith("429")) throw say("cuenta", WORDS.otp_expired); throw plainly(e); } }
  async setPassword(password) { if (password.length < SHORTEST) throw say("cuenta", WORDS.weak_password); try { await this.ask("auth/v1/user", { password }, [], "PUT", true); } catch (e) { if (!/same_password/.test(e.detail)) throw e; } }

  async devices() { return list(parse((await this.call("GET", "rest/v1/devices", { q: [["select", "id,kind,system,app,last_seen"], ["blocked_at", "is.null"], ["order", "last_seen.desc"]] })).text)); }
  /** El id de la cuenta viene dentro del permiso. */
  get userID() { const o = this.session && json(atob(this.session.access.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))); return o && text(o.sub); }
  async closeDevice(id) { await this.access(); await this.call("POST", "rest/v1/rpc/close_device", { body: { p_user: this.userID, p_id: id } }); }
  async history(profile, before) { const q = [["select", "*"], ["profile_id", "eq." + profile], ["order", "started_at.desc"], ["limit", "100"]]; if (before) q.push(["started_at", "lt." + Times.write(before)]); return each(await this.rows("rest/v1/history", q), Watch.of); }
  async deleteHistory(profile, id) { const q = [["profile_id", "eq." + profile]]; if (id) q.push(["id", "eq." + id]); await this.call("DELETE", "rest/v1/history", { q, prefer: "return=minimal" }); }
}

/** El modelo compartido más lo que se hace con teclado. */
export class WinModel extends AppModel {
  constructor() { super(); const { session, onSession, base } = this.cloud; this.cloud = new Account(session, onSession, base); this.waiting = json(Secret.get("espera") || "null"); this.lastSync = null; this.covers = json(Store.get("portadas") || "null") || {}; this.coverDay = null; }
  wait(w) { Secret.set("espera", w ? JSON.stringify(w) : null); this.put({ waiting: w }); }
  async signUp(mail, password) { mail = tidy(mail); if (password.length < SHORTEST) throw say("cuenta", WORDS.weak_password); if (await this.cloud.signUp(mail, password)) await this.entered(); else this.wait({ email: mail, sent: Date.now(), purpose: "signup" }); }
  async signIn(mail, password) {
    mail = tidy(mail); try { await this.cloud.signIn(mail, password); } catch (e) { if (!/email_not_confirmed/.test(e.detail)) throw e; await this.cloud.resend(mail); return this.wait({ email: mail, sent: Date.now(), purpose: "signup" }); } await this.entered();
  }
  async recover(mail) { mail = tidy(mail); await this.cloud.recover(mail); this.wait({ email: mail, sent: Date.now(), purpose: "recovery" }); }
  async resend() { const w = this.waiting; if (!w) return; await (w.purpose === "signup" ? this.cloud.resend(w.email) : this.cloud.recover(w.email)); this.wait({ ...w, sent: Date.now() }); }
  async enter(code, password) {
    const w = this.waiting; if (!w) return; if (w.purpose === "recovery" && password.length < SHORTEST) throw say("cuenta", WORDS.weak_password);
    await this.cloud.enter(w.email, code, w.purpose); let note = null; if (w.purpose === "recovery") try { await this.cloud.setPassword(password); } catch (e) { note = "Entraste, pero la contraseña nueva no se guardó. Cámbiala en Ajustes."; }
    this.wait(null); await this.entered(note);
  }
  /** Ya hay sesión: perfiles, link compartido y catálogos. */
  async entered(note = null) {
    this.leaveGuest(); this.wait(null); this.put({ profiles: [], profile: null, notice: note, email: this.cloud.session.email }); await this.checkIn(true); if (this.email === null) return;
    await this.loadShared(); try { await this.loadProfiles(); } catch (e) { this.put({ notice: e.message }); } this.loadManifest();
  }
  /** Pega tu link: se prueba antes de guardarlo. */
  async connect(link) {
    const a = Addon.of(link); if (!a) throw say("cuenta", "Ese link no parece de un addon. Debe empezar con https."); const m = await a.manifest(); if (!m.hasStreams) throw say("cuenta", "Ese addon solo trae catálogos: con él no se puede reproducir.");
    Secret.set("addon", a.base); await this.keepAddon(a.base); this.pickAddon(); await this.loadManifest(true);
  }
  async history(before) {
    if (!this.profile) return []; const seen = Object.values(this.library.watches); if (seen.length) try { await this.cloud.add(seen, this.profile.id); this.put({ library: this.library.confirmWatches(seen) }); this.keepLibrary(); } catch (e) { /* luego */ }
    return this.cloud.history(this.profile.id, before);
  }
  /** La foto de cada plataforma sale de lo más visto ahí hoy (sus dos Top 10). Cambia cada día y no se repite entre plataformas. */
  async loadCovers(shelves) {
    this.newDay(); const day = this.day; if (!shelves.length || this.coverDay === day || this.covering) return; this.covering = true;
    const hot = async s => { if (s.code) { const [m, t] = await Promise.all(["movie", "series"].map(k => this.titles(lun(k, "en", s.code)).catch(() => []))), l = zip(m, t); if (l.some(x => x.background)) return l; } return this.titles(s.lists[s.lists.length - 1][1]).catch(() => []); };
    try {
      const all = await Promise.all(shelves.map(hot)), used = new Set(), fresh = {}; shelves.forEach((s, i) => { const good = all[i].filter(t => t.background && !used.has(t.id)).slice(0, 6), t = good[day % good.length]; if (t) { used.add(t.id); fresh[s.name] = { image: t.background, title: t.name }; } });
      if (Object.keys(fresh).length === shelves.length) this.coverDay = day; this.covers = { ...this.covers, ...fresh }; Store.set("portadas", JSON.stringify(this.covers)); this.put({});
    } finally { this.covering = false; }
  }
  async sync() { await super.sync(); if (!this.syncProblem && this.email !== null) this.put({ lastSync: Date.now() }); }
  get thisDevice() { return Store.get("aparato"); }
}
const tidy = m => m.trim().toLowerCase();
export { Profile, query };
