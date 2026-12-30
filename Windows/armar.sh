#!/bin/bash
# Arma Luneta para Windows completa: ./armar.sh → salida/Luneta (la carpeta) y salida/Luneta-Windows.exe (el instalador).
# Pide node, dotnet (basta el SDK, también en Linux o Mac), makensis y dos paquetes: VLC (videolan.libvlc.windows) descomprimido en $VLC y el instalador de WebView2 en $WEBVIEW.
set -e; cd "$(dirname "$0")"; O=salida/Luneta; [ "$1" = programa ] || rm -rf salida
node armar.mjs; export DOTNET_NOLOGO=1 DOTNET_CLI_TELEMETRY_OPTOUT=1; dotnet build programa/Luneta.csproj -c Release -o salida/programa -v q
rm -rf $O; mkdir -p $O/vlc; cp salida/programa/{Luneta.exe,Luneta.exe.config,LibVLCSharp.dll,Microsoft.Web.WebView2.Core.dll,WebView2Loader.dll,System.Buffers.dll,System.Memory.dll,System.Numerics.Vectors.dll,System.Runtime.CompilerServices.Unsafe.dll} $O/; cp -r salida/app $O/app
cp "$VLC"/build/x64/{libvlc,libvlccore}.dll $O/vlc/; cp -r "$VLC"/build/x64/plugins "$VLC"/build/x64/hrtfs $O/vlc/; P=$O/vlc/plugins
# De VLC se quita lo que Luneta no usa: discos, capturas, transmisiones y codificadores
rm -rf $P/{access_output,stream_out,visualization,lua,services_discovery,mux,video_splitter,control,gui}; rm -f $P/access/{*.jar,lib{libbluray,dcp,access_srt,rist,vdr,vcd,cdda,screen,shm,sftp,smb,nfs,live555,dtv,satip,rtp,access_wasapi,timecode}_plugin.dll} $P/codec/lib{x264,x265,x26410b,qsv,fluidsynth,twolame,crystalhd}_plugin.dll $P/misc/lib{addonsfsstorage,addonsvorepository,fingerprinter}_plugin.dll
[ -n "$WEBVIEW" ] && cp "$WEBVIEW" $O/MicrosoftEdgeWebview2Setup.exe; cp "Como instalar.txt" LICENCIAS.txt $O/ 2>/dev/null || true
du -sh $O; if command -v makensis >/dev/null; then makensis -V2 programa/instalador.nsi; ls -l salida/Luneta-Windows.exe; fi
