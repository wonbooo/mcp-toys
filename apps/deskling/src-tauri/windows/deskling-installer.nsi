; Deskling online installer.
; 安装包只带应用与 sidecar；Node / Bun / ffmpeg 和宠物素材由应用首次启动时下载。
Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"

!define APP_NAME "Deskling"
!define APP_VERSION "0.1.0"
!define APP_ID "Deskling"
!define APP_ROOT "..\.."
!define OUT_DIR "..\..\dist-installer"

Name "${APP_NAME}"
OutFile "${OUT_DIR}\Deskling_${APP_VERSION}_x64-setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Deskling"
InstallDirRegKey HKCU "Software\Deskling" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
VIProductVersion "0.1.0.0"
VIAddVersionKey "ProductName" "${APP_NAME}"
VIAddVersionKey "FileDescription" "${APP_NAME} 安装程序"
VIAddVersionKey "FileVersion" "${APP_VERSION}"
VIAddVersionKey "ProductVersion" "${APP_VERSION}"
VIAddVersionKey "LegalCopyright" "Deskling"

!define MUI_ICON "..\icons\icon.ico"
!define MUI_UNICON "..\icons\icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\deskling.exe"
!define MUI_FINISHPAGE_RUN_TEXT "运行 Deskling"
!define MUI_FINISHPAGE_TEXT "安装程序会检查 WebView2；Node、Bun、ffmpeg 和宠物素材会在首次启动时由 Deskling 自动下载。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Var WebView2Path

Function CheckWebView2
  StrCpy $WebView2Path ""
  ; WebView2 Runtime 的 EdgeUpdate 客户端 GUID
  ReadRegStr $0 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
  ${If} $0 != ""
    StrCpy $WebView2Path "WebView2 $0"
    Return
  ${EndIf}
  ReadRegStr $0 HKCU "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
  ${If} $0 != ""
    StrCpy $WebView2Path "WebView2 $0"
    Return
  ${EndIf}
  ${If} ${FileExists} "$PROGRAMFILES(X86)\Microsoft\EdgeWebView\Application\msedgewebview2.exe"
    StrCpy $WebView2Path "$PROGRAMFILES(X86)\Microsoft\EdgeWebView\Application"
    Return
  ${EndIf}
  ${If} ${FileExists} "$PROGRAMFILES\Microsoft\EdgeWebView\Application\msedgewebview2.exe"
    StrCpy $WebView2Path "$PROGRAMFILES\Microsoft\EdgeWebView\Application"
    Return
  ${EndIf}
  ${If} ${FileExists} "$LOCALAPPDATA\Microsoft\EdgeWebView\Application\msedgewebview2.exe"
    StrCpy $WebView2Path "$LOCALAPPDATA\Microsoft\EdgeWebView\Application"
  ${EndIf}
FunctionEnd

Function EnsureWebView2
  Call CheckWebView2
  ${If} $WebView2Path != ""
    DetailPrint "WebView2 已安装：$WebView2Path"
    Return
  ${EndIf}
  DetailPrint "未检测到 WebView2，正在安装随包 bootstrapper…"
  ${If} ${FileExists} "$INSTDIR\installer-assets\MicrosoftEdgeWebview2Setup.exe"
    ExecWait '"$INSTDIR\installer-assets\MicrosoftEdgeWebview2Setup.exe" /silent /install' $0
    Call CheckWebView2
    ${If} $WebView2Path != ""
      DetailPrint "WebView2 安装完成。"
    ${Else}
      MessageBox MB_ICONEXCLAMATION|MB_OK "WebView2 安装没有成功。请手动安装 Microsoft Edge WebView2 Runtime 后再启动 Deskling。"
    ${EndIf}
  ${Else}
    MessageBox MB_ICONEXCLAMATION|MB_OK "安装包缺少 WebView2 bootstrapper，请手动安装 WebView2 Runtime。"
  ${EndIf}
FunctionEnd

Section "Deskling" SecMain
  SectionIn RO
  SetOutPath "$INSTDIR"
  DetailPrint "安装 Deskling 应用文件…"
  File "${APP_ROOT}\src-tauri\target\release\deskling.exe"

  DetailPrint "安装素材管线代码…"
  SetOutPath "$INSTDIR\runtime\pipeline"
  File /r "${APP_ROOT}\runtime\pipeline\*.*"

  DetailPrint "安装 FreeLLMAPI sidecar 资源…"
  SetOutPath "$INSTDIR\freellmapi"
  File /r "${APP_ROOT}\freellmapi\*.*"

  DetailPrint "安装语音 sidecar 资源…"
  SetOutPath "$INSTDIR\voice"
  File /r "${APP_ROOT}\voice\*.*"

  SetOutPath "$INSTDIR\installer-assets"
  File "${APP_ROOT}\installer-assets\MicrosoftEdgeWebview2Setup.exe"

  ${IfNot} ${FileExists} "$INSTDIR\runtime\pipeline\cli.ts"
    MessageBox MB_ICONSTOP|MB_OK "素材管线安装失败，请重新下载安装包。"
    Abort
  ${EndIf}
  ${IfNot} ${FileExists} "$INSTDIR\freellmapi\server-dist\index.js"
    MessageBox MB_ICONSTOP|MB_OK "FreeLLMAPI sidecar 安装失败，请重新下载安装包。"
    Abort
  ${EndIf}
  ${IfNot} ${FileExists} "$INSTDIR\voice\server.mjs"
    MessageBox MB_ICONSTOP|MB_OK "语音 sidecar 安装失败，请重新下载安装包。"
    Abort
  ${EndIf}

  Call EnsureWebView2

  CreateDirectory "$SMPROGRAMS\Deskling"
  CreateShortCut "$SMPROGRAMS\Deskling\Deskling.lnk" "$INSTDIR\deskling.exe"
  CreateShortCut "$SMPROGRAMS\Deskling\卸载 Deskling.lnk" "$INSTDIR\uninstall.exe"
  CreateShortCut "$DESKTOP\Deskling.lnk" "$INSTDIR\deskling.exe"

  WriteUninstaller "$INSTDIR\uninstall.exe"
  WriteRegStr HKCU "Software\Deskling" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "DisplayIcon" "$INSTDIR\deskling.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "EstimatedSize" "$0"
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /IM deskling.exe /T /F'
  Delete "$DESKTOP\Deskling.lnk"
  Delete "$SMPROGRAMS\Deskling\Deskling.lnk"
  Delete "$SMPROGRAMS\Deskling\卸载 Deskling.lnk"
  RMDir "$SMPROGRAMS\Deskling"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}"
  DeleteRegKey HKCU "Software\Deskling"
  RMDir /r "$INSTDIR"
SectionEnd
