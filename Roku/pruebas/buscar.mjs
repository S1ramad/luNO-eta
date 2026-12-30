// Buscar por quien dirige, abrir su página y ver la fila de dirección en una ficha: node pruebas/buscar.mjs [carpeta]
import { mkdirSync } from "node:fs"; import { correr } from "./correr.mjs"; import { prepara, registro } from "./servidor.mjs";
const sale = process.argv[2] || "/tmp/rk-buscar"; mkdirSync(sale, { recursive: true }); const { app, casa } = await prepara();
const l = await correr(async ({ tecla, foto, espera, manda }) => { const f = (n, ms = 700) => espera(ms).then(() => foto(`${sale}/${n}.png`));
  await espera(9000); await tecla("ok"); await espera(14000); await tecla("left"); await tecla("up", 1); await f("1-menu"); await tecla("ok"); await f("2-buscar", 2500); for (const c of "nolan") { await manda(c.charCodeAt(0), 0); await espera(80); await manda(c.charCodeAt(0), 100); await espera(150); } await f("3-escrito", 7000);
  await tecla("right", 6); await tecla("down", 1, 600); await f("4a-foco"); await tecla("down", 10, 600); await tecla("right", 2, 500); await f("4-foco", 2500); await tecla("ok"); await f("5-persona", 9000); await tecla("ok"); await espera(9000); await tecla("down", 3, 900); await f("6-ficha", 2500); await tecla("down", 1, 900); await f("7-ficha", 1500);
}, { registry: registro(casa), app }); console.log(l.filter(x => /error|rror en|MURIÓ|warning/i.test(x)).slice(0, 20).join("\n")); process.exit(0);
