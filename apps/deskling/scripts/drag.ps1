param(
  [Parameter(Mandatory = $true)][int]$X1,
  [Parameter(Mandatory = $true)][int]$Y1,
  [Parameter(Mandatory = $true)][int]$X2,
  [Parameter(Mandatory = $true)][int]$Y2,
  [int]$Ms = 700,
  [int]$Steps = 30,
  [switch]$Throw
)

# Simulate a mouse drag. Default ease-out (gentle drop); -Throw uses a linear
# short path so the release has velocity.
Add-Type @"
using System;
using System.Runtime.InteropServices;

public static class Drag {
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
}
"@

[Drag]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null
[Drag]::SetThreadDpiAwarenessContext([IntPtr](-4)) | Out-Null
[Drag]::SetCursorPos($X1, $Y1) | Out-Null
Start-Sleep -Milliseconds 150
[Drag]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero)

$stepMs = [Math]::Max(1, [int]($Ms / [Math]::Max(1, $Steps)))
for ($i = 1; $i -le $Steps; $i++) {
    $t = $i / $Steps
    $e = if ($Throw) { $t } else { 1 - [Math]::Pow(1 - $t, 3) }
    $x = [int]($X1 + ($X2 - $X1) * $e)
    $y = [int]($Y1 + ($Y2 - $Y1) * $e)
    [Drag]::SetCursorPos($x, $y) | Out-Null
    Start-Sleep -Milliseconds $stepMs
}

[Drag]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
$mode = if ($Throw) { "throw" } else { "drag" }
Write-Output "$mode $X1,$Y1 -> $X2,$Y2 over ${Ms}ms"
