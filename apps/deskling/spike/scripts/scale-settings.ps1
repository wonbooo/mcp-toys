param([string]$Scale = "150")

# Set Windows display scale via Settings UI automation.
# Language-independent: find the Settings window by the scale combo's AutomationId.
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class WinFocus {
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
}
"@

$root = [System.Windows.Automation.AutomationElement]::RootElement
$idCond = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::AutomationIdProperty,
    "SystemSettings_Display_Scaling_ItemSizeOverride_ComboBox")
$listCond = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::ListItem)
$winCond = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::Window)

function Find-ScaleCombo {
    $wins = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $winCond)
    foreach ($w in $wins) {
        $c = $w.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $idCond)
        if ($c) { return @{ Window = $w; Combo = $c } }
    }
    return $null
}

$found = Find-ScaleCombo
if (-not $found) {
    Start-Process "ms-settings:display"
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Milliseconds 700
        $found = Find-ScaleCombo
        if ($found) { break }
    }
}
if (-not $found) { Write-Output "SCALE_COMBO_NOT_FOUND"; exit 1 }

$sw = $found.Window
$combo = $found.Combo
$hwnd = [IntPtr]$sw.Current.NativeWindowHandle
[WinFocus]::ShowWindow($hwnd, 9) | Out-Null
[WinFocus]::SetForegroundWindow($hwnd) | Out-Null
Start-Sleep -Milliseconds 500

$expand = $combo.GetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern)
if ($expand.Current.ExpandCollapseState -ne [System.Windows.Automation.ExpandCollapseState]::Expanded) {
    $expand.Expand()
}
Start-Sleep -Milliseconds 800

$scopes = @($combo, $sw, $root)
$target = $null
foreach ($scope in $scopes) {
    $items = $scope.FindAll([System.Windows.Automation.TreeScope]::Descendants, $listCond)
    foreach ($it in $items) {
        if ($it.Current.Name -like "$Scale%*") { $target = $it; break }
    }
    if ($target) { break }
}

if (-not $target) {
    Write-Output "SCALE_ITEM_NOT_FOUND scale=$Scale"
    $items = $combo.FindAll([System.Windows.Automation.TreeScope]::Descendants, $listCond)
    foreach ($it in $items) { Write-Output ("  item: " + $it.Current.Name) }
    exit 1
}

Write-Output ("SELECTING: " + $target.Current.Name)
$target.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern).Select()
Start-Sleep -Milliseconds 900
try { $expand.Collapse() } catch { }
Start-Sleep -Milliseconds 1500

$keepCond = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
    [System.Windows.Automation.ControlType]::Button)
$buttons = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $keepCond)
foreach ($b in $buttons) {
    if ($b.Current.Name -match "Keep changes|保留") {
        Write-Output ("KEEP: " + $b.Current.Name)
        try { $b.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke() } catch { }
        break
    }
}

Write-Output "DONE scale=$Scale"
