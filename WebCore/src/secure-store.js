// Browser credentials remain encrypted in IndexedDB. Same-origin scripts can
// still use the key, so a strict CSP and trusted deployments are essential.
const open = () => new Promise((resolve, reject) => {
  if (!globalThis.indexedDB || !globalThis.crypto?.subtle) return reject(new Error("El almacenamiento seguro no está disponible."));
  const r = indexedDB.open("luneta-stremio-v1", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("vault");
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(new Error("No se pudo abrir el almacenamiento seguro."));
  r.onblocked = () => reject(new Error("El almacenamiento seguro está ocupado."));
});
async function transaction(mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("vault", mode), r = action(tx.objectStore("vault"));
    tx.oncomplete = () => { db.close(); resolve(r.result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(new Error("No se pudo guardar el acceso seguro.")); };
  });
}
export class BrowserCredentials {
  async key() {
    let key = await transaction("readonly", s => s.get("key"));
    if (key) return key;
    const fresh = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    // add is atomic across tabs. Another tab may have created the key first.
    try { await transaction("readwrite", s => s.add(fresh, "key")); return fresh; }
    catch { key = await transaction("readonly", s => s.get("key")); if (key) return key; throw new Error("No se pudo crear la llave segura."); }
  }
  async get(profile) {
    const box = await transaction("readonly", s => s.get("profile:" + profile));
    if (!box) return null;
    try {
      const key = await this.key();
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: box.iv, additionalData: new TextEncoder().encode(profile) }, key, box.data);
      return JSON.parse(new TextDecoder().decode(plain));
    } catch { throw new Error("No se pudo abrir el acceso guardado. Desvincula y vuelve a conectar."); }
  }
  async set(profile, value) {
    if (!value) { await transaction("readwrite", s => s.delete("profile:" + profile)); return; }
    const key = await this.key(), iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(profile) }, key, new TextEncoder().encode(JSON.stringify(value)));
    await transaction("readwrite", s => s.put({ iv, data }, "profile:" + profile));
  }
}
export const browserCredentials = new BrowserCredentials();
