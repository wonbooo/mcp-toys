param([string]$Out = 'shot.png', [int]$Margin = 28)

# Capture the Deskling window plus a margin (physical pixels, per-monitor DPI aware).
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class ShotWin {
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
    public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}
"@

[ShotWin]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null
$p = Get-Process deskling -ErrorAction Stop | Where-Object { $_.MainWindowTitle -eq 'Deskling' } | Select-Object -First 1
if (-not $p) { throw 'Deskling window not found' }
$r = New-Object ShotWin+RECT
[ShotWin]::GetWindowRect($p.MainWindowHandle, [ref]$r) | Out-Null
$w = $r.Right - $r.Left
$h = $r.Bottom - $r.Top
$bmp = New-Object System.Drawing.Bitmap ($w + 2 * $Margin), ($h + 2 * $Margin)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($r.Left - $Margin, $r.Top - $Margin, 0, 0, $bmp.Size)
$bmp.Save($Out)
"$($r.Left) $($r.Top) $w $h -> $Out"
