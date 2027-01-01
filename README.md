# luNO-eta

**luNO-eta** is an independent fork of [Luneta](https://github.com/kevenloya/luneta-app), created by **Keven Loya**.

## Platforms

- **Web** uses `Web/` and shared `WebCore/` JavaScript.
- **Windows** uses `Windows/` and shared `WebCore/` JavaScript.
- **iPhone** uses `App/`, `Core/` and `UITests/`.
- **Roku** uses `Roku/` SceneGraph and BrighterScript.
- **Jailbroken PS5** remains a future exploration.

## Accounts and catalogs

Sign in directly with Stremio using email and password or the link code flow. The local profile uses the Stremio library for My List, playback positions and watched state. Stremio provides the latest watch timestamp per library item, so the history view cannot reconstruct every viewing session.

Sessions and imported addon URLs stay in device-local protected storage. Installed Stremio addons are imported automatically. Cinemeta provides a default catalog. An optional additional manifest URL can be added in Settings. Platform-specific rows require a matching catalog addon. Otherwise the platform page identifies the general popular titles it displays.

The original Supabase account mode remains available when both `supabaseUrl` and `supabaseKey` are set in `WebCore/config.js`. Use a publishable key only. The default build needs no Supabase configuration.

Users are responsible for having the rights to access the content they configure. The application does not supply private keys.

## Run locally

Install Node.js and Python. From the repository root run `npm ci --prefix WebCore`, then `npm run dev --prefix Web -- --live-stremio`. Open http://127.0.0.1:7020 and sign in with Stremio. Set `PORT` to change the port.

For an offline mock preview, run `npm run dev --prefix Web` and sign in with `test@stremio.local` / `test-password`. The alternate mock account is `other@stremio.local` with the same password. Mock data resets when the server stops.

To launch Windows from the repository root run `./Windows/preview.ps1 -Run`. It requires the .NET SDK, Node.js, WebView2 and an installed x64 VLC 3. Supply `-VlcPath` if VLC is installed elsewhere. Windows checks GitHub releases at startup and offers to open the release page when a newer version is available.

## Roku TV sideloading

1. Connect the Roku and Windows computer to the same local network. Install Node.js and Python 3, then run `npm ci --prefix Roku` from the repository root.
2. On the Roku remote press Home three times, Up twice, then Right, Left, Right, Left, Right. Enable the Development Application Installer, accept the developer agreement, and set a password. The Roku restarts.
3. Note the IP address shown on the developer screen. In PowerShell, run `./Roku/sideload.ps1 -RokuIp 192.168.1.50`, replacing the example IP with your Roku's address. Enter the developer password at the secure prompt. The script builds and verifies `Roku/salida/luNO-eta-roku.zip` and uploads it using Digest authentication.
4. Open luNO-eta on the TV. Scan the QR code with your phone and approve Stremio sign-in, or choose email sign-in. In Settings, use Sync Now to retry pending changes and press `*` during playback to toggle statistics.

To build without installing, run `npm run build --prefix Roku`. Run `npm test --prefix Roku` for the compiler, package validation, native codec tests and local mock integration tests. Sideloading replaces the current development channel on the device. The Roku registry is device-local storage. Do not share the QR code, password or private addon URLs.

See [Roku developer setup](https://developer.roku.com/dev/docs/developer-setup) for the official device instructions. Physical playback and remote navigation should be checked on the target Roku model.

To capture startup logs, run `./Roku/debug-log.ps1 -RokuIp 192.168.1.160` before opening the channel. Replace the example address with your Roku's IP. The script saves a redacted log to `Roku/salida/last-roku-log.txt`. Review it before sharing.

## Building and testing

Run `npm test --prefix WebCore` and `python -B -m unittest discover -s Pruebas -p 'test_*.py'`. Run `node armar.mjs` from `Web/` and `Windows/` to build their interface bundles. Run `dotnet build Windows/programa/Luneta.csproj` for the native host. For an automated Edge smoke test on Windows, run `node Web/pruebas/preview.mjs`.

The static output in `Web/salida/` uses relative assets and can be hosted under a GitHub Pages project path over HTTPS. Pages serves the static app only. Live services and streams must allow the deployment origin through CORS. Playback also depends on browser codec support. The iPhone app requires macOS for SwiftUI builds and tests. Roku uses SceneGraph and BrighterScript.

### Web audio compatibility

Browser playback depends on the stream's audio codec and whether the provider permits cross-origin access. A stream can show video while its audio is unsupported. If playback is silent, try a stream with AAC or another browser-supported stereo track and check the browser console for CORS errors.

The local Web preview relays HTTPS byte ranges through the loopback server for browser access. Supported MKV and non-fragmented MP4 Dolby/DTS tracks can be converted to stereo with the bundled WASM decoder. Static hosting cannot use the local relay. Fragmented MP4, unsupported video codecs and streams without usable byte ranges may still require another version.

To inspect playback, open the browser console and run `lunetaAudioDiagnostics(true)`. Start a stream to see the engine, codec, channel count, WASM status and errors. Run `lunetaAudioDiagnostics(false)` to stop logging. Diagnostics omit stream URLs.

## Licensing and attribution

Luneta's original README reserves all rights to its original code. The source is publicly available for reading, and no license granting use or redistribution of that code was identified. Obtain the necessary permission from Keven Loya before using or distributing the fork.

Third-party components retain their respective licenses. See [LICENCIAS.md](LICENCIAS.md) and [licencias/](licencias/) for the original notices, including Inter and FFmpeg.

luNO-eta is independent and is not affiliated with Keven Loya, Stremio or the other brands referenced by the project. All trademarks belong to their respective owners.
