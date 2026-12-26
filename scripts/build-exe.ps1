$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$package = Join-Path $root 'work/package'
$buildArguments = @(
    '--noconfirm', '--onefile', '--windowed', '--noupx',
    '--name', 'GE200 Studio',
    '--paths', (Join-Path $root 'app'),
    '--paths', (Join-Path $root 'tools'),
    '--add-data', ((Join-Path $root 'app/web') + ':app/web'),
    '--add-data', ((Join-Path $root 'GE200_全效果图鉴.html') + ':.'),
    '--specpath', $package,
    '--workpath', (Join-Path $package 'build'),
    '--distpath', (Join-Path $package 'dist')
)
$localIcon = Join-Path $root 'work/ge200/img/logo.ico'
if (Test-Path -LiteralPath $localIcon) {
    $buildArguments += @('--icon', $localIcon)
}
python -m PyInstaller @buildArguments (Join-Path $root 'app/main.py')
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}
