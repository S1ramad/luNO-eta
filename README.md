# Luneta

App para ver tu propio contenido y explorar catálogos de cine y series, con el mismo diseño en todos lados: iPhone, iPad, Mac, Google TV, Android, Samsung, Roku, Windows y navegador.

Luneta no trae películas ni series, ni links a ellas, ni claves. Es un reproductor: enseña lo que le da el addon que cada quien configure, y cada quien es responsable de tener derecho a ver lo que ponga ahí.

## Antes de compilar

El código viene con direcciones de ejemplo. Cámbialas por las tuyas:

| Qué | Ejemplo que trae | Dónde |
| --- | --- | --- |
| Addon de catálogos (protocolo de Stremio) | `tu-addon.example.com` | `Addon.swift`, `Addon.kt`, `nucleo.js`, `nucleo.bs`, `carro.js` |
| Proyecto de Supabase para las cuentas | `tu-proyecto.supabase.co` | `Cloud.swift`, `Cloud.kt`, `nucleo.js`, `Cuenta.bs`, `Web/vercel.json` |
| Clave pública de ese proyecto | `sb_publishable_TU_CLAVE` | los mismos |
| Página web de Luneta | `tu-luneta.example.com` | textos de Ajustes |

Las tablas y permisos de las cuentas no están incluidos. Sin ellos se puede usar Luneta sin cuenta.

## Carpetas

- `App/`, `Core/`, `Mac/`: iPhone, iPad y Mac (SwiftUI). El proyecto se genera con `xcodegen generate`.
- `Tele/`: Google TV (`app`) y Android (`movil`), en Kotlin.
- `Samsung/`, `Windows/`, `Web/`: comparten pantallas y lógica (Preact).
- `Roku/`: BrighterScript.
- `Pruebas/`, `UITests/`: servidor de mentira y recorridos automáticos. Varias pruebas esperan un addon de catálogos de verdad.

Para firmar los APK, pon la ruta de tu llave en `LUNETA_LLAVE` y su contraseña en un archivo con el mismo nombre más `.clave`. Nunca los subas al repositorio.

## Licencia y marcas

El código es público para leerse, pero no tiene licencia de uso: todos los derechos reservados. Las piezas de otros conservan la suya; están en [LICENCIAS.md](LICENCIAS.md).

Luneta no está afiliada con Apple, Google, Samsung, Roku, Microsoft, Netflix, Disney, Warner, Amazon, Paramount, TelevisaUnivision, Crunchyroll, Stremio, Real-Debrid, TMDB, IntroDB ni OpenSubtitles. Sus nombres son de sus dueños.
