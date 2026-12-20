param(
    [switch]$NoDefault
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$appDir = Split-Path -Parent $PSScriptRoot
$vbsPath = Join-Path $appDir 'Lumina-MD.vbs'
$icoPath = Join-Path $appDir 'public\lumina.ico'

if (-not (Test-Path $vbsPath)) {
    throw "未找到启动脚本: $vbsPath"
}

$cmdValue = "wscript.exe `"$vbsPath`" `"%1`""
$menuLabel = '用 Lumina MD 阅读 (支持 LaTeX)'
$progId = 'LuminaMD.Markdown'

# 1. Register ProgID (LuminaMD.Markdown)
$progPath = "HKCU:\Software\Classes\$progId"
New-Item -Path "$progPath\DefaultIcon" -Force | Out-Null
New-Item -Path "$progPath\shell\open\command" -Force | Out-Null
Set-ItemProperty -Path $progPath -Name '(Default)' -Value 'Markdown 文档 (Lumina MD)'
Set-ItemProperty -Path "$progPath\DefaultIcon" -Name '(Default)' -Value "$icoPath,0"
Set-ItemProperty -Path "$progPath\shell" -Name '(Default)' -Value 'open'
Set-ItemProperty -Path "$progPath\shell\open" -Name '(Default)' -Value $menuLabel
Set-ItemProperty -Path "$progPath\shell\open" -Name 'Icon' -Value $icoPath
Set-ItemProperty -Path "$progPath\shell\open\command" -Name '(Default)' -Value $cmdValue

# 2. Register context menu & OpenWithProgids for .md and .markdown
foreach ($ext in @('.md', '.markdown')) {
    $sfaKey = "HKCU:\Software\Classes\SystemFileAssociations\$ext\shell\LuminaMD"
    New-Item -Path "$sfaKey\command" -Force | Out-Null
    Set-ItemProperty -Path $sfaKey -Name '(Default)' -Value $menuLabel
    Set-ItemProperty -Path $sfaKey -Name 'Icon' -Value $icoPath
    Set-ItemProperty -Path "$sfaKey\command" -Name '(Default)' -Value $cmdValue

    $extKey = "HKCU:\Software\Classes\$ext"
    New-Item -Path "$extKey\OpenWithProgids" -Force | Out-Null
    New-ItemProperty -Path "$extKey\OpenWithProgids" -Name $progId -Value '' -PropertyType String -Force | Out-Null

    if (-not $NoDefault) {
        Set-ItemProperty -Path $extKey -Name '(Default)' -Value $progId
        Set-ItemProperty -Path $extKey -Name 'Content Type' -Value 'text/markdown'
        Set-ItemProperty -Path $extKey -Name 'PerceivedType' -Value 'text'
    }
}

# 3. Notify Windows Explorer to refresh icons & context menu immediately
$sig = @'
[System.Runtime.InteropServices.DllImport("shell32.dll", CharSet = System.Runtime.InteropServices.CharSet.Auto, SetLastError = true)]
public static extern void SHChangeNotify(uint wEventId, uint uFlags, System.IntPtr dwItem1, System.IntPtr dwItem2);
'@
Add-Type -Namespace Win32 -Name ShellNotify -MemberDefinition $sig
[Win32.ShellNotify]::SHChangeNotify(0x08000000, 0x0000, [System.IntPtr]::Zero, [System.IntPtr]::Zero)

Write-Host ''
Write-Host '========================================================' -ForegroundColor Cyan
Write-Host '  Lumina MD 注册成功！(无需管理员权限)' -ForegroundColor Green
Write-Host '========================================================' -ForegroundColor Cyan
Write-Host '  1. 右键菜单：右键 .md 文件 -> 显示更多选项 -> 用 Lumina MD 阅读'
Write-Host '  2. 打开方式：右键 .md 文件 -> 打开方式 -> Lumina MD'
if (-not $NoDefault) {
    Write-Host '  3. 默认打开：直接双击 .md 文件即可用 Lumina MD 打开'
}
Write-Host ''
