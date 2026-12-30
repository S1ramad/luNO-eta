#!/bin/zsh
# Compila Luneta para esta Mac con las herramientas de Apple que ya tienes y la deja en tu carpeta Aplicaciones.
# Solo lee el código de esta carpeta y solo escribe la app, su registro y una carpeta temporal.
cd "${0:A:h}" || exit 1
AQUI="$PWD"; COD="$AQUI/codigo"; TMP="$HOME/Library/Caches/Luneta-compilar"; LOG="$AQUI/registro.txt"; APP="$HOME/Applications/Luneta.app"
mkdir -p "$TMP"

compilar() {
  local SDK=/Library/Developer/CommandLineTools/SDKs/MacOSX26.5.sdk
  [[ -d $SDK ]] || SDK=$(xcrun --show-sdk-path)
  local BASE=(-sdk "$SDK" -target arm64-apple-macos15.0 -swift-version 5 -module-cache-path "$TMP/modulos" -suppress-warnings)
  local CORE=("$COD"/Core/Sources/LunetaCore/*.swift) FUENTES=("$COD"/App/AppModel.swift "$COD"/App/Platform.swift "$COD"/App/Views/*.swift "$COD"/App/Player/*.swift "$COD"/Mac/*.swift)
  echo "macOS $(sw_vers -productVersion), SDK $SDK"; swiftc --version 2>/dev/null
  [[ -d "$TMP/VLCKit.framework" ]] || tar xf "$AQUI/vlckit-mac.tar.xz" -C "$TMP" || return 1
  swiftc $BASE -O -wmo -parse-as-library -emit-library -static -emit-module -module-name LunetaCore -emit-module-path "$TMP/LunetaCore.swiftmodule" -o "$TMP/libLunetaCore.a" $CORE || return 1
  local USA=($BASE -parse-as-library -module-name Luneta -I "$TMP" -F "$TMP")
  swiftc $USA -typecheck $FUENTES || return 1
  swiftc $USA -O -wmo -L "$TMP" -lLunetaCore -framework VLCKit -Xlinker -rpath -Xlinker @executable_path/../Frameworks -o "$TMP/Luneta" $FUENTES || return 1
  local N="$TMP/Luneta.app"; rm -rf "$N"; mkdir -p "$N/Contents/MacOS" "$N/Contents/Resources" "$N/Contents/Frameworks"
  cp "$TMP/Luneta" "$N/Contents/MacOS/"; cp "$COD"/Mac/Recursos/* "$N/Contents/Resources/"; cp "$COD"/App/Entrada/*.png "$N/Contents/Resources/"; cp "$COD/Mac/Info.plist" "$N/Contents/"
  cp -R "$TMP/VLCKit.framework" "$N/Contents/Frameworks/"
  codesign --force -s - "$N/Contents/Frameworks/VLCKit.framework" && codesign --force -s - "$N" || return 1
  pkill -x Luneta; sleep 1
  rm -rf "$APP"; cp -R "$N" "$APP"
}

echo; echo "Luneta para Mac"; echo "Deja esta ventana abierta mientras Claude la afina: cada vez que cambie el código, se compila sola."; echo "Cuando la app ya esté lista, puedes cerrarla."; echo
ULTIMA=""
while true; do
  V=$(cat "$COD/version.txt" 2>/dev/null)
  if [[ -n $V && $V != $ULTIMA ]]; then
    ULTIMA=$V; echo "$(date +%H:%M) Compilando la versión $V. Tarda unos minutos…"
    echo "version $V empieza" > "$LOG"
    if compilar >> "$LOG" 2>&1; then echo "RESULTADO $V bien" >> "$LOG"; echo "$(date +%H:%M) Lista. Está en tu carpeta Aplicaciones."; open "$APP"
    else echo "RESULTADO $V mal" >> "$LOG"; echo "$(date +%H:%M) Todavía hay algo que corregir. Claude lo ve en el registro."; fi
  fi
  sleep 3
done
