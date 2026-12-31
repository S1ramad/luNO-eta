# luNO-eta

**luNO-eta** is an independent fork of [Luneta](https://github.com/kevenloya/luneta-app), created by **Keven Loya**.

## Focus

The project prioritizes live, bidirectional Stremio playback and watch-state synchronization. Web and Windows support linked Stremio accounts in the 0.1.0-alpha development build. Live interoperability still needs testing with a real account.

## Platforms

- **iPhone** — `App/`, `Core/` and `UITests/`.
- **Web** — `Web/` and shared `WebCore/` JavaScript.
- **Windows** — `Windows/` and shared `WebCore/` JavaScript.
- **Roku** — `Roku/` SceneGraph and BrighterScript for sideloading.
- **Jailbroken PS5** — future architectural exploration.

`WebCore/` contains shared JavaScript, protocol and watched-state utilities, tests and preview helpers. The legacy Samsung, Android TV and Mac platform directories have been removed from the active tree.

## Accounts and playback

The existing Supabase login remains responsible for luNO-eta accounts and profiles. Linked Stremio sessions stay in device-local protected storage. Stremio credentials are never uploaded to Supabase. For linked profiles, Stremio supplies playback positions and watched state.

Users configure Stremio-compatible addons for catalogs, metadata and streams. The application does not supply movies, series, links or private keys. Users are responsible for having the rights to access the content they configure.

## Building and testing

From `WebCore/`, run `npm ci` and `npm test`. Run `node armar.mjs` from `Web/` and `Windows/` to build their interface bundles. The Windows host uses .NET Framework 4.8 and WebView2. The iPhone app uses SwiftUI, Swift Package Manager and XcodeGen and requires macOS for builds and tests. Roku uses SceneGraph and BrighterScript.

`Pruebas/servidor.py` provides a local mock server for development. The shared test suite starts it automatically for protocol integration tests. Configure your own account services where required and keep private addon links, credentials and signing keys out of Git.

### Local Web preview

Install Node.js, Python and the shared dependencies with `cd WebCore` followed by `npm ci`. From `Web/`, run `npm run dev` and open http://127.0.0.1:7020. The preview builds the app and starts a local mock server. Set `PORT` to change the port.

Use `kevin@prueba.mx` / `una-clave-larga` for the local luNO-eta login, create a profile, and link `test@stremio.local` / `test-password` in Settings. The mock also provides `other@stremio.local` with the same password. Mock data lives in the server process and resets when it stops.

Run `npm run dev -- --live-stremio` to use a real Stremio account with the local luNO-eta login and sample catalog. Link your Stremio email and password in Settings. Use a disposable account for testing. For production, configure the intended Supabase and addon services.

For an automated Edge smoke test on Windows, run `node Web/pruebas/preview.mjs` from the repository root. The preview requires a secure browser context, which localhost provides.

To stage a Windows development build, run `./Windows/preview.ps1` from the repository root. It requires the .NET SDK, Node.js, WebView2 and an installed x64 VLC 3. Supply `-VlcPath` if VLC is installed elsewhere. Add `-Run` to launch the staged executable. Configure the intended Supabase and addon endpoints before signing in to the native app.

The static output in `Web/salida/` uses relative assets and can be hosted under a GitHub Pages project path over HTTPS. Pages serves the static app only. The development mock and proxy require the local preview server. Live services must allow the deployment origin through CORS, and playback depends on stream and addon policies.

## Licensing and attribution

Luneta's original README reserves all rights to its original code. The source is publicly available for reading, and no license granting use or redistribution of that code was identified. Obtain the necessary permission from Keven Loya before using or distributing the fork.

Third-party components retain their respective licenses. See [LICENCIAS.md](LICENCIAS.md) and [licencias/](licencias/) for the original notices, including Inter and FFmpeg.

luNO-eta is independent and is not affiliated with Keven Loya, Stremio or the other brands referenced by the project. All trademarks belong to their respective owners.
