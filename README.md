# luNO-eta

**luNO-eta** is an independent fork of [Luneta](https://github.com/kevenloya/luneta-app). **Keven Loya** created the original application and designed its multi-platform interface.

## Our focus

luNO-eta prioritizes functionality over aesthetics. Our goal is live, bidirectional Stremio playback and watch-state synchronization through `api.strem.io`, while preserving Luneta's existing account login and profiles. Resume positions, watched episodes and Continue Watching should stay consistent across devices. The original importer currently brings history into Luneta in one direction. Two-way synchronization is under development.

## Platform roadmap

- **iPhone** — active development in `App/` and `Core/`.
- **Web** — active development in `Web/` and shared JavaScript in `Samsung/src/`.
- **Windows** — active development in `Windows/` and the shared JavaScript layer.
- **Jailbroken PS5** — future architectural exploration.

The Android/Google TV, macOS, Roku and Samsung Tizen packaging folders are inherited from upstream. They are outside the current engineering scope.

## Accounts and playback

Luneta's Supabase login remains responsible for luNO-eta accounts and profiles. Stremio sessions will stay in device-local protected storage. Stremio credentials will never be uploaded to Supabase.

The application uses user-configured Stremio-compatible addons for catalogs, metadata and streams. It does not supply movies, series, links or private keys. Users are responsible for having the rights to access the content they configure.

## Building and testing

The shared JavaScript code lives in `Samsung/src/`. Install its dependencies with `npm ci` from `Samsung/` and run `npm test` there. Build the Web and Windows interface bundles with `node armar.mjs` from their respective directories.

The Windows host uses .NET Framework 4.8 and WebView2. The iPhone app uses SwiftUI, Swift Package Manager and XcodeGen. Apple builds and tests require macOS. `Pruebas/servidor.py` provides a local mock server for development.

The upstream project contains placeholder service addresses and public Supabase configuration values. Configure your own services for account features. Keep private addon links, credentials and signing keys out of Git.

## Licensing and attribution

Luneta's original README reserves all rights to its original code. The source is publicly available for reading, and no license granting use or redistribution of that code was identified. Obtain the necessary permission from Keven Loya before using or distributing the fork.

Third-party components retain their respective licenses. See [LICENCIAS.md](LICENCIAS.md) and [licencias/](licencias/) for the original notices, including Inter and FFmpeg.

luNO-eta is independent and is not affiliated with Keven Loya, Stremio or the other brands referenced by the project. All trademarks belong to their respective owners.
