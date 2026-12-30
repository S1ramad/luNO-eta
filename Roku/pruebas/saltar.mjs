// "Saltar intro" en el Roku: node pruebas/saltar.mjs [carpeta]
import { mkdirSync } from "node:fs"; import { correr } from "./correr.mjs"; import { prepara, registro } from "./servidor.mjs";
const sale = process.argv[2] || "/tmp/rk-saltar"; mkdirSync(sale, { recursive: true }); const { app, casa } = await prepara(); let mal = 0; const ok = (q, v) => { if (!v) mal++; console.log((v ? "bien  " : "MAL   ") + q); };
const l = await correr(async ({ tecla, foto, espera, cine }) => { cine.dura = 3500; const f = (n, ms = 600) => espera(ms).then(() => foto(`${sale}/${n}.png`)), otro = async p => { cine.pos = p; await espera(2500); };
  await espera(9000); await tecla("ok"); await espera(14000); await tecla("down"); await tecla("down"); await tecla("ok"); await espera(9000); await tecla("ok"); await espera(1000); await tecla("ok"); await espera(9000); console.log("serie:", cine.lista?.[0]?.title, cine.pos);
  await otro(300); await f("a", 100); await espera(4000); await otro(314); await f("a2", 1500); const antes = cine.ordenes.length; await tecla("ok"); await espera(1500); await f("b-saltado"); console.log(cine.ordenes.slice(antes), cine.pos); await tecla("down"); await tecla("down"); await f("c-controles");
}, { registry: registro(casa), app }); console.log(l.filter(x => /error|rror en|MURIÓ|warning/i.test(x)).slice(0, 20).join("\n")); process.exit(0);
