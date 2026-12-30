# luNO-eta

**luNO-eta** is an independent fork of [Luneta](https://github.com/kevenloya/luneta-app), created by **Keven Loya**.

## Focus

The project prioritizes functionality and live, bidirectional Stremio playback and watch-state synchronization. Resume positions, watched episodes and Continue Watching should stay consistent across devices. The original importer transfers history in one direction. Two-way synchronization remains under development.

## Platforms

- **iPhone** — `App/`, `Core/` and `UITests/`.
- **Web** — `Web/` and shared `WebCore/` JavaScript.
- **Windows** — `Windows/` and shared `WebCore/` JavaScript.
- **Roku** — `Roku/` SceneGraph and BrighterScript for sideloading.
- **Jailbroken PS5** — future architectural exploration.

`WebCore/` contains shared JavaScript, protocol and watched-state utilities, tests and preview helpers. The legacy `Samsung/`, `Tele/` and `Mac/` directories remain in the repository pending removal approval. They are outside the active scope.

## Accounts and playback

The existing Supabase login remains responsible for luNO-eta accounts and profiles. Stremio sessions will stay in device-local protected storage. Stremio credentials will never be uploaded to Supabase.

Users configure Stremio-compatible addons for catalogs, metadata and streams. The application does not supply movies, series, links or private keys. Users are responsible for having the rights to access the content they configure.

## Building and testing

From `WebCore/`, run `npm ci` and `npm test`. Run `node armar.mjs` from `Web/` and `Windows/` to build their interface bundles. The Windows host uses .NET Framework 4.8 and WebView2. The iPhone app uses SwiftUI, Swift Package Manager and XcodeGen and requires macOS for builds and tests. Roku uses SceneGraph and BrighterScript.

`Pruebas/servidor.py` provides a local mock server for development. The shared test suite starts it automatically for protocol integration tests. Configure your own account services where required and keep private addon links, credentials and signing keys out of Git.

## Licensing and attribution

Luneta's original README reserves all rights to its original code. The source is publicly available for reading, and no license granting use or redistribution of that code was identified. Obtain the necessary permission from Keven Loya before using or distributing the fork.

Third-party components retain their respective licenses. See [LICENCIAS.md](LICENCIAS.md) and [licencias/](licencias/) for the original notices, including Inter and FFmpeg.

luNO-eta is independent and is not affiliated with Keven Loya, Stremio or the other brands referenced by the project. All trademarks belong to their respective owners.
