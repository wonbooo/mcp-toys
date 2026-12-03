# 找到 Deskling Spike 的窗口矩形（物理像素）。
Add-Type @"
using System;
using System.Runtime.InteropServices;

public static class Win32Rect {
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
    public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}
"@

[Win32Rect]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null
$p = Get-Process | Where-Object { $_.MainWindowTitle -eq "Deskling Spike" } | Select-Object -First 1
if (-not $p) {
    Write-Output "Deskling Spike window not found"
    exit 1
}
$rect = New-Object Win32Rect+RECT
[Win32Rect]::GetWindowRect($p.MainWindowHandle, [ref]$rect) | Out-Null
$w = $rect.Right - $rect.Left
$h = $rect.Bottom - $rect.Top
Write-Output "$($rect.Left) $($rect.Top) $w $h"
