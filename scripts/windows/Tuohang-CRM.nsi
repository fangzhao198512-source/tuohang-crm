Unicode True
ManifestDPIAware True
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64

!ifndef APP_VERSION
  !define APP_VERSION "0.0.0"
!endif
!ifndef PACKAGE_SOURCE
  !error "PACKAGE_SOURCE must point to a sealed Tuohang Windows package directory"
!endif
!ifndef OUTPUT_DIR
  !define OUTPUT_DIR "."
!endif

!include "MUI2.nsh"

Name "拓航 CRM"
OutFile "${OUTPUT_DIR}\Tuohang-CRM-Setup-v${APP_VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\TuohangCRM"
InstallDirRegKey HKCU "Software\Tuohang\CRM" "InstallDir"
Icon "${PACKAGE_SOURCE}\assets\tuohang-ship.ico"
UninstallIcon "${PACKAGE_SOURCE}\assets\tuohang-ship.ico"
BrandingText "拓航 CRM ${APP_VERSION}"
VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey /LANG=2052 "ProductName" "拓航 CRM"
VIAddVersionKey /LANG=2052 "CompanyName" "拓航"
VIAddVersionKey /LANG=2052 "FileDescription" "拓航 CRM 安装程序"
VIAddVersionKey /LANG=2052 "FileVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=2052 "ProductVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=2052 "LegalCopyright" "Copyright (C) 2026 拓航"

!define MUI_ABORTWARNING
!define MUI_ICON "${PACKAGE_SOURCE}\assets\tuohang-ship.ico"
!define MUI_UNICON "${PACKAGE_SOURCE}\assets\tuohang-ship.ico"
!define MUI_FINISHPAGE_RUN "$SYSDIR\cmd.exe"
!define MUI_FINISHPAGE_RUN_PARAMETERS "/d /c $\"$INSTDIR\START-TUOHANG.cmd$\""
!define MUI_FINISHPAGE_RUN_TEXT "输入激活码并启动拓航 CRM"
!define MUI_FINISHPAGE_RUN_NOTCHECKED false

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "SimpChinese"

Section "拓航 CRM" SEC_MAIN
  SetShellVarContext current

  IfFileExists "$INSTDIR\STOP-TUOHANG.cmd" 0 +2
    ExecWait '"$SYSDIR\cmd.exe" /d /c ""$INSTDIR\STOP-TUOHANG.cmd""'

  SetOutPath "$INSTDIR"
  File /r "${PACKAGE_SOURCE}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateDirectory "$SMPROGRAMS\拓航 CRM"
  CreateShortCut "$SMPROGRAMS\拓航 CRM\拓航 CRM.lnk" "$INSTDIR\START-TUOHANG.cmd" "" "$INSTDIR\assets\tuohang-ship.ico" 0
  CreateShortCut "$SMPROGRAMS\拓航 CRM\卸载拓航 CRM.lnk" "$INSTDIR\Uninstall.exe"
  CreateShortCut "$DESKTOP\拓航 CRM.lnk" "$INSTDIR\START-TUOHANG.cmd" "" "$INSTDIR\assets\tuohang-ship.ico" 0

  WriteRegStr HKCU "Software\Tuohang\CRM" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\TuohangCRM" "DisplayName" "拓航 CRM"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\TuohangCRM" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\TuohangCRM" "Publisher" "拓航"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\TuohangCRM" "DisplayIcon" "$INSTDIR\assets\tuohang-ship.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\TuohangCRM" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\TuohangCRM" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\TuohangCRM" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current

  IfFileExists "$INSTDIR\LICENSED-EDITION.json" +3 0
    MessageBox MB_ICONSTOP "未找到拓航 CRM 安装标记。为保护其他文件，卸载已停止。"
    Abort

  IfFileExists "$INSTDIR\STOP-TUOHANG.cmd" 0 +2
    ExecWait '"$SYSDIR\cmd.exe" /d /c ""$INSTDIR\STOP-TUOHANG.cmd""'

  Delete "$DESKTOP\拓航 CRM.lnk"
  RMDir /r "$SMPROGRAMS\拓航 CRM"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\TuohangCRM"
  DeleteRegKey HKCU "Software\Tuohang\CRM"
  RMDir /r "$INSTDIR"
  ; 客户数据库、授权与浏览器资料位于 $LOCALAPPDATA\TuohangCRM，卸载时保留。
SectionEnd
