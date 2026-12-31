; El instalador de Luneta. Se instala solo para tu usuario, sin pedir permiso de administrador. Lo arma armar.sh
Unicode true
!include MUI2.nsh
!include x64.nsh
!include LogicLib.nsh
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Luneta"
!define VER "0.1.0-alpha"
Name "Luneta"
OutFile "..\salida\Luneta-Windows.exe"
InstallDir "$LOCALAPPDATA\Programs\Luneta"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64
ManifestDPIAware true
BrandingText "Luneta ${VER}"
VIProductVersion "0.1.0.0"
VIAddVersionKey /LANG=0 "ProductName" "Luneta"
VIAddVersionKey /LANG=0 "FileDescription" "Instalador de Luneta"
VIAddVersionKey /LANG=0 "FileVersion" "${VER}"
VIAddVersionKey /LANG=0 "ProductVersion" "${VER}"
VIAddVersionKey /LANG=0 "LegalCopyright" ""
!define MUI_ICON "luneta.ico"
!define MUI_UNICON "luneta.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "lado.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "lado.bmp"
!define MUI_FINISHPAGE_TITLE "Listo"
!define MUI_FINISHPAGE_TEXT "Luneta ya está en tu computadora."
!define MUI_FINISHPAGE_RUN "$INSTDIR\Luneta.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir Luneta"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Spanish"

; Pide que se cierre Luneta mientras siga abierta
!macro Closed un
Function ${un}Closed
  again:
  ClearErrors
  ${If} ${FileExists} "$INSTDIR\Luneta.exe"
    FileOpen $0 "$INSTDIR\Luneta.exe" a
    ${If} ${Errors}
      MessageBox MB_RETRYCANCEL|MB_ICONINFORMATION "Cierra Luneta para seguir." /SD IDCANCEL IDRETRY again
      Abort
    ${EndIf}
    FileClose $0
  ${EndIf}
FunctionEnd
!macroend
!insertmacro Closed ""
!insertmacro Closed "un."

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "Luneta necesita Windows 10 u 11 de 64 bits." /SD IDOK
    Abort
  ${EndIf}
  Call Closed
FunctionEnd

Section
  SetOutPath "$INSTDIR"
  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\vlc"
  File /r "..\salida\Luneta\*.*"
  CreateShortCut "$SMPROGRAMS\Luneta.lnk" "$INSTDIR\Luneta.exe"
  CreateShortCut "$DESKTOP\Luneta.lnk" "$INSTDIR\Luneta.exe"
  WriteUninstaller "$INSTDIR\Quitar Luneta.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "Luneta"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VER}"
  WriteRegStr HKCU "${KEY}" "Publisher" "Luneta"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\Luneta.exe"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Quitar Luneta.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Quitar Luneta.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${KEY}" "EstimatedSize" 76000
  ; WebView2 ya viene en Windows 11 y en casi todos los Windows 10
  ReadRegStr $0 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    ReadRegStr $0 HKCU "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
  ${EndIf}
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    DetailPrint "Instalando WebView2, de Microsoft"
    ExecWait '"$INSTDIR\MicrosoftEdgeWebview2Setup.exe" /silent /install'
  ${EndIf}
SectionEnd

Function un.onInit
  Call un.Closed
FunctionEnd

Section Uninstall
  Delete "$SMPROGRAMS\Luneta.lnk"
  Delete "$DESKTOP\Luneta.lnk"
  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\vlc"
  Delete "$INSTDIR\*.dll"
  Delete "$INSTDIR\*.txt"
  Delete "$INSTDIR\Luneta.exe"
  Delete "$INSTDIR\Luneta.exe.config"
  Delete "$INSTDIR\MicrosoftEdgeWebview2Setup.exe"
  Delete "$INSTDIR\Quitar Luneta.exe"
  RMDir "$INSTDIR"
  RMDir /r "$LOCALAPPDATA\Luneta"
  DeleteRegKey HKCU "${KEY}"
SectionEnd
