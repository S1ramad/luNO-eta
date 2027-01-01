# luNO-eta para Roku

Desde la raíz del repositorio, instala Node.js y Python 3 y ejecuta
`npm ci --prefix Roku`. Para compilar y validar el ZIP usa
`npm run build --prefix Roku`. Para ejecutar las pruebas usa
`npm test --prefix Roku`.

Activa el modo desarrollador en el Roku y ejecuta
`./Roku/sideload.ps1 -RokuIp 192.168.1.50` en PowerShell con la dirección
local de tu dispositivo. El script solicita la contraseña de forma segura.
Las instrucciones completas están en el [README](../README.md#roku-tv-sideloading).

El código de enlace, las credenciales y las URL privadas de addons no deben
compartirse. Los cambios pendientes se conservan localmente por cuenta y se
reintentan al volver a conectar esa cuenta.

Para capturar el arranque, activa el modo desarrollador y ejecuta
`./Roku/debug-log.ps1 -RokuIp 192.168.1.160` antes de abrir el canal.
El archivo queda en `Roku/salida/last-roku-log.txt`. Usa
`-TimeoutSeconds 0` para mantener la captura abierta hasta pulsar Ctrl+C.
Revisa el archivo antes de compartirlo.
