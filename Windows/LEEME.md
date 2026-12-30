# Luneta para Windows

Dos ventanas que se mueven juntas. La de abajo tiene el marco y el video: VLC (libVLC) dentro de un panel. La de encima, sin marco (`Layer`), las pantallas: una página con fondo transparente que abre WebView2, el Edge que ya trae Windows. Van separadas porque una página transparente no deja ver otro control de su misma ventana: con las dos capas en una sola se oía el video y no se veía.

- `ui/`: las pantallas y el reproductor (Preact). Lo que no se ve (cuentas, catálogos, progreso, pistas, vista previa) es el mismo código de `../WebCore/src`; donde ese código pide `platform.js`, aquí contesta `ui/puente.js`.
- `programa/`: la ventana (C#, .NET Framework 4.8, que ya viene en Windows 10 y 11) y el instalador (NSIS, por usuario, sin permisos de administrador).
- `armar.sh`: arma todo desde Linux o Mac. `node armar.mjs` arma solo las pantallas.
- El link y la sesión se guardan cifrados con el usuario de Windows en `%LocalAppData%\Luneta\llaves.bin`. Si algo falla queda escrito en `registro.txt`, ahí mismo, sin links.

## Pruebas

- `python3 pruebas/pantallas.py` y `python3 pruebas/reproductor.py`: en Chromium, con `<video>` en lugar de VLC.
- `pruebas/programa.py` y `pruebas/memoria.py`: contra `Luneta.exe` abierto. Variables para probar: `LUNETA_PANTALLAS` (opciones para WebView2), `LUNETA_WEBVIEW` (carpeta de otro WebView2), `LUNETA_VLC` (opciones para VLC).
- En Wine funciona todo menos la transparencia: el video corre debajo de la página pero no se ve. Eso solo se puede revisar en Windows.

## Lo que no tiene

Entrar con código QR, el Hub, el link con Stremio y mandar a la TV.
