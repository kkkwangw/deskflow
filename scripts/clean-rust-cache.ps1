param(
    [switch]$All
)

$ErrorActionPreference = 'Stop'

function Get-DirSizeMB([string]$Path) {
    if (-not (Test-Path $Path)) { return 0 }
    $sum = (Get-ChildItem -Path $Path -Recurse -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum
    if (-not $sum) { return 0 }
    return [math]::Round($sum / 1MB, 2)
}

$targetDir = 'D:\Service\rust\cache\target'
$registryCache = 'D:\Service\rust\cargo\registry\cache'

$targetSize = Get-DirSizeMB $targetDir
$regSize = Get-DirSizeMB $registryCache

Write-Host "当前构建缓存大小:"
Write-Host "  $targetDir : $targetSize MB"
Write-Host "  $registryCache : $regSize MB"

$freed = 0

if (Test-Path $targetDir) {
    Write-Host "正在清理 $targetDir ..."
    Remove-Item -Path $targetDir -Recurse -Force
    New-Item -ItemType Directory -Force -Path $targetDir | Out-Null
    $freed += $targetSize
}

if ($All -and (Test-Path $registryCache)) {
    Write-Host "正在清理 $registryCache ..."
    Remove-Item -Path $registryCache -Recurse -Force
    New-Item -ItemType Directory -Force -Path $registryCache | Out-Null
    $freed += $regSize
} elseif (-not $All -and $regSize -gt 0) {
    Write-Host "提示: 如需一并清理 Cargo 下载缓存，请加参数 -All。"
}

Write-Host "清理完成，共释放 $([math]::Round($freed, 2)) MB。" -ForegroundColor Green
