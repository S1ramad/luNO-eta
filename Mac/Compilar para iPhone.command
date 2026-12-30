#!/bin/zsh
# Arma Luneta.ipa para iPhone y iPad con el Xcode de esta Mac.
# Solo lee el código de esta carpeta y solo escribe Luneta.ipa, su registro y una carpeta temporal.
cd "${0:A:h}" || exit 1
AQUI="$PWD"; COD="$AQUI/codigo"; TMP="$HOME/Library/Caches/Luneta-iphone"; LOG="$AQUI/registro-iphone.txt"
XCODE=/Applications/Xcode.app
[[ -d $XCODE ]] || XCODE=$(mdfind "kMDItemCFBundleIdentifier == 'com.apple.dt.Xcode'" 2>/dev/null | head -1)
# Puede estar en un disco externo
if [[ -z $XCODE ]]; then CERCA=(/Volumes/*/Xcode*.app(N) /Volumes/*/*/Xcode*.app(N)); XCODE=$CERCA[1]; fi
export DEVELOPER_DIR="$XCODE/Contents/Developer"
mkdir -p "$TMP"

compilar() {
  local SDK; SDK=$(xcrun --sdk iphoneos --show-sdk-path) || return 1
  local BASE=(-sdk "$SDK" -target arm64-apple-ios18.0 -swift-version 5 -module-cache-path "$TMP/modulos" -suppress-warnings)
  local CORE=("$COD"/Core/Sources/LunetaCore/*.swift) FUENTES=("$COD"/App/*.swift "$COD"/App/Views/*.swift "$COD"/App/Player/*.swift)
  echo "SDK $SDK"; xcrun swiftc --version 2>/dev/null
  [[ -d "$TMP/VLCKit.framework" ]] || tar xf "$AQUI/iphone.tar.xz" -C "$TMP" || return 1
  xcrun swiftc $BASE -O -wmo -parse-as-library -emit-library -static -emit-module -module-name LunetaCore -emit-module-path "$TMP/LunetaCore.swiftmodule" -o "$TMP/libLunetaCore.a" $CORE || return 1
  local USA=($BASE -parse-as-library -module-name Luneta -I "$TMP" -F "$TMP")
  xcrun swiftc $USA -typecheck $FUENTES || return 1
  xcrun swiftc $USA -O -wmo -L "$TMP" -lLunetaCore -framework VLCKit -Xlinker -rpath -Xlinker @executable_path/Frameworks -o "$TMP/Luneta" $FUENTES || return 1
  local P="$TMP/ipa"; rm -rf "$P"; mkdir -p "$P/Payload/Luneta.app/Frameworks"; local N="$P/Payload/Luneta.app"
  cp "$TMP"/base/* "$N/"; rm -f "$N"/AppIcon*; cp "$COD"/Mac/iPhone/* "$N/"; cp "$COD"/App/Entrada/*.png "$N/"; cp "$COD/Mac/Info-iphone.plist" "$N/Info.plist"; cp "$TMP/Luneta" "$N/"
  mkdir "$N/Frameworks/VLCKit.framework"; cp "$TMP/VLCKit.framework/VLCKit" "$TMP/VLCKit.framework/Info.plist" "$N/Frameworks/VLCKit.framework/"
  (cd "$P" && zip -qry "$TMP/Luneta.ipa.nuevo" Payload) && mv -f "$TMP/Luneta.ipa.nuevo" "$AQUI/Luneta.ipa"
}

echo; echo "Luneta para iPhone y iPad"
if [[ -z $XCODE || ! -d $DEVELOPER_DIR ]]; then echo "No encuentro Xcode en esta Mac." | tee "$LOG"; exit 1; fi
echo "Xcode: $XCODE"
if ! xcrun --sdk iphoneos --show-sdk-path >/dev/null 2>"$LOG"; then cat "$LOG"; echo "Abre Xcode una vez, acepta la licencia y vuelve a abrir esto."; exit 1; fi
echo "Deja esta ventana abierta: cada vez que Claude corrija algo, se compila sola."; echo
ULTIMA=""
while true; do
  V=$(cat "$COD/version-iphone.txt" 2>/dev/null)
  if [[ -n $V && $V != $ULTIMA ]]; then
    ULTIMA=$V; echo "$(date +%H:%M) Compilando la versión $V. Tarda unos minutos…"
    echo "version $V empieza" > "$LOG"
    if compilar >> "$LOG" 2>&1; then echo "RESULTADO $V bien" >> "$LOG"; echo "$(date +%H:%M) Lista: Luneta.ipa está en esta carpeta."
    else echo "RESULTADO $V mal" >> "$LOG"; echo "$(date +%H:%M) Todavía hay algo que corregir. Claude lo ve en el registro."; fi
  fi
  sleep 3
done
