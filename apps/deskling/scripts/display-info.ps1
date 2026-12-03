param()

# Enumerate monitors with effective DPI (physical pixels, per-monitor aware).
Add-Type @"
using System;
using System.Runtime.InteropServices;

public static class DpiInfo {
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] public static extern IntPtr MonitorFromPoint(POINT pt, uint flags);
    [DllImport("shcore.dll")] public static extern int GetDpiForMonitor(IntPtr hmon, int dpiType, out uint dpiX, out uint dpiY);

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X; public int Y; }
}
"@

[DpiInfo]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null
Add-Type -AssemblyName System.Windows.Forms

$i = 0
foreach ($s in [System.Windows.Forms.Screen]::AllScreens) {
    $b = $s.Bounds
    $w = $s.WorkingArea
    $pt = [DpiInfo+POINT]::new()
    $pt.X = $b.Left + [int]($b.Width / 2)
    $pt.Y = $b.Top + [int]($b.Height / 2)
    $hmon = [DpiInfo]::MonitorFromPoint($pt, 2)
    [uint32]$dx = 0
    [uint32]$dy = 0
    $hr = [DpiInfo]::GetDpiForMonitor($hmon, 0, [ref]$dx, [ref]$dy)
    $scale = if ($dx -gt 0) { [math]::Round($dx / 96.0, 2) } else { 0 }
    Write-Output ("monitor[{0}] {1} primary={2} bounds={3},{4} {5}x{6} work={7},{8} {9}x{10} dpi={11} scale={12} hr={13}" -f `
        $i, $s.DeviceName, $s.Primary, $b.X, $b.Y, $b.Width, $b.Height, $w.X, $w.Y, $w.Width, $w.Height, $dx, $scale, $hr)
    $i++
}
