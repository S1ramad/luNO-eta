# Luneta para Roku

App en SceneGraph escrita en BrighterScript. Mismas pantallas y misma cuenta que las de Google TV y Samsung.

- `npm ci && bash armar.sh` deja `salida/Luneta-Roku.zip`, listo para subir a un Roku en modo de desarrollador. No lleva firma ni caduca, pero el Roku solo guarda una app subida así.
- `npm test` compara la llave y la caja del QR (X25519, HKDF, ChaCha20-Poly1305) con las de Node. `src/source/curva.brs` sale de `herramientas/curva.py`.
- `pruebas/correr.mjs` abre la app en un Roku simulado (brs-node), manda teclas, toma fotos y contesta por el reproductor. `pruebas/servidor.mjs` es una cuenta y un addon de mentira. El simulador no toca video.
- `src/components/Escena.bs` manda las pantallas; `Cuenta` es la tarea que vive siempre y guarda todo; `Pedido` es una tarea por cada cosa que se baja.
- Nada va después de un `if` de un solo renglón: los dos puntos siguen dentro del `if`.
- El link privado solo vive en el registro del Roku. Nunca se imprime.
- Para que se mueva bien en un Roku sencillo (probado en una Hisense 40H4+, 720p, 432 MB): el marco de lo escogido lo dibuja la lista, las tarjetas llevan lo mínimo, las tareas se reúsan, el menú e Inicio se quedan armados y las medidas de las filas solo se mandan si cambian. La app escribe `LUNETA … ms` en la consola (puerto 8085) para medir.
- `app/arte.json` son los fondos de los géneros mientras se buscan los de hoy: `Escena` los pide una vez al día y los guarda en `cachefs:`.
- La vista previa de la línea de tiempo es el mismo video encogido: Roku no deja sacar imágenes sueltas.
- El Roku no cambia la velocidad del video, así que aquí no hay botón de velocidad.
