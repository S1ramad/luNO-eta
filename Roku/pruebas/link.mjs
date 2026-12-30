// El link del addon va en la cuenta: node pruebas/link.mjs
import { correr } from "./correr.mjs"; import { estado, prepara, recibido, registro, servidor } from "./servidor.mjs";
const { app, casa } = await prepara(); let mal = 0; const ok = (q, v) => { if (!v) mal++; console.log((v ? "bien  " : "MAL   ") + q); }, D = "34c6fceca75e456f25e7e99531e2425c6c1de443.luneta.", X = "https://uno.invalid/k";
const caso = process.argv[2]; const reg = registro(casa); if (caso !== "sube") reg.delete(D + "addon"); if (caso === "quita") { reg.set(D + "addon", X); reg.set(D + "addonDeCuenta", "1"); } if (caso === "llega") estado.propio = X;
let fin; const l = await correr(async ({ espera, registro: r, tecla }) => { await espera(7000); await tecla("ok"); await espera(9000); fin = r(); }, { registry: reg, app }); const t = fin instanceof Map ? fin : new Map(Object.entries(fin.current ? Object.fromEntries(fin.current) : fin)), g = k => t.get(D + k) || "";
if (caso === "sube") ok("el de este Roku se sube", recibido.some(r => r[1].includes("save_addon") && JSON.parse(r[2]).p_link === casa + "clave") && g("addonDeCuenta") === "1");
if (caso === "llega") ok("llega el de la cuenta", g("addon") === X && g("addonDeCuenta") === "1" && !recibido.some(r => r[1].includes("save_addon")));
if (caso === "quita") ok("se quitó en otro aparato y aquí también", g("addon") === "" && !recibido.some(r => r[1].includes("save_addon")));
console.log(l.filter(x => /error|rror en|MURIÓ/i.test(x)).slice(0, 8).join("\n")); process.exit(mal ? 1 : 0);
