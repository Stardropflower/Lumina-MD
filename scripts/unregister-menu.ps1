$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$progId = 'LuminaMD.Markdown'

if (Test-Path "HKCU:\Software\Classes\$progId") {
    Remove-Item -Path "HKCU:\Software\Classes\$progId" -Recurse -Force
}

foreach ($ext in @('.md', '.markdown')) {
    $sfaKey = "HKCU:\Software\Classes\SystemFileAssociations\$ext\shell\LuminaMD"
    if (Test-Path $sfaKey) {
        Remove-Item -Path $sfaKey -Recurse -Force
    }
    $openWithKey = "HKCU:\Software\Classes\$ext\OpenWithProgids"
    if (Test-Path $openWithKey) {
        Remove-ItemProperty -Path $openWithKey -Name $progId -Force
    }
    $extKey = "HKCU:\Software\Classes\$ext"
    if (Test-Path $extKey) {
        $cur = (Get-ItemProperty -Path $extKey -Name '(Default)').'(Default)'
        if ($cur -eq $progId) {
            Remove-ItemProperty -Path $extKey -Name '(Default)' -Force
        }
    }
}

$sig = @'
[System.Runtime.InteropServices.DllImport("shell32.dll", CharSet = System.Runtime.InteropServices.CharSet.Auto, SetLastError = true)]
public static extern void SHChangeNotify(uint wEventId, uint uFlags, System.IntPtr dwItem1, System.IntPtr dwItem2);
'@
Add-Type -Namespace Win32 -Name ShellNotifyUnreg -MemberDefinition $sig
[Win32.ShellNotifyUnreg]::SHChangeNotify(0x08000000, 0x0000, [System.IntPtr]::Zero, [System.IntPtr]::Zero)

Write-Host '已移除 Lumina MD 右键菜单与文件关联。' -ForegroundColor Yellow
