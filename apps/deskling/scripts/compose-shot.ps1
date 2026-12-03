param([Parameter(Mandatory = $true)][string]$In, [Parameter(Mandatory = $true)][string]$Out)

# Composite a transparent WebView screenshot onto a light neutral background.
Add-Type -AssemblyName System.Drawing
$fg = [System.Drawing.Image]::FromFile($In)
$bmp = New-Object System.Drawing.Bitmap $fg.Width, $fg.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.Clear([System.Drawing.Color]::FromArgb(255, 242, 244, 248))
$g.DrawImage($fg, 0, 0)
$bmp.Save($Out)
$fg.Dispose()
$g.Dispose()
$bmp.Dispose()
"saved $Out"
