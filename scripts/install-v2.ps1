param(
    [Parameter(Mandatory = $true)]
    [string]$Destination
)

$ErrorActionPreference = 'Stop'
$sourceDirectory = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$targetDirectory = [System.IO.Path]::GetFullPath($Destination)
if ($targetDirectory -eq $sourceDirectory) { throw 'Choose the deployment folder, not this working copy.' }
if (-not (Test-Path -LiteralPath $targetDirectory -PathType Container)) { throw 'The destination folder must already exist.' }

$runtimeFiles = @(
    'fonts/dmsans.woff2', 'fonts/manrope.woff2', 'fonts/dmsans-OFL.txt', 'fonts/manrope-OFL.txt',
    'index.html', 'app.css', 'app.js', 'coin.js', 'budget.js', 'names.js', 'sw.js', 'manifest.json',
    'icons/icon.svg', 'icons/icon-192x192.png', 'icons/icon-512x512.png', 'icons/apple-touch-icon.png'
)
foreach ($relativePath in $runtimeFiles) {
    if (-not (Test-Path -LiteralPath (Join-Path $sourceDirectory $relativePath) -PathType Leaf)) { throw "Missing source file: $relativePath" }
}
$backupDirectory = Join-Path $targetDirectory ('budget-before-v2-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
foreach ($relativePath in $runtimeFiles) {
    $targetFile = Join-Path $targetDirectory $relativePath
    if (Test-Path -LiteralPath $targetFile -PathType Leaf) {
        $backupFile = Join-Path $backupDirectory $relativePath
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $backupFile) | Out-Null
        Copy-Item -LiteralPath $targetFile -Destination $backupFile
    }
}
foreach ($relativePath in $runtimeFiles) {
    $targetFile = Join-Path $targetDirectory $relativePath
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $targetFile) | Out-Null
    Copy-Item -LiteralPath (Join-Path $sourceDirectory $relativePath) -Destination $targetFile -Force
}
Write-Output "Installed Budget v2 to $targetDirectory"
if (Test-Path -LiteralPath $backupDirectory) { Write-Output "Previous runtime files: $backupDirectory" }
