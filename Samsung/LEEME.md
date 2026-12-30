# Luneta para Samsung (Tizen)

App web para teles Samsung de 2022 en adelante. Mismas pantallas y misma cuenta que la de Google TV (`Tele/`).

- `npm ci && node armar.mjs` deja `salida/Luneta.wgt`, sin firmar. Cada tele pide su propia firma: la pone el instalador (Apps2Samsung) con una cuenta de Samsung.
- `npm test` revisa la lógica. `pruebas/avplay.js` imita las reglas del reproductor de la tele.
- `src/foco.js`: control remoto. `src/pantalla.js`: AVPlay. `src/pistas.js`: audio y subtítulos; lee los nombres de las pistas en el propio MKV porque la tele solo dice el idioma.
- AVPlay no cambia la velocidad con decimales, así que aquí no hay botón de velocidad.
- El id del paquete (`LunetaMx01`) no debe cambiar: con otro, la tele la trata como una app distinta.
