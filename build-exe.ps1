<#
.SYNOPSIS
  打包 DedsiAiCodingDesktop 的 Windows 安装包。
.DESCRIPTION
  安装依赖并执行 Tauri 正式构建，把安装包 exe 输出到 release 目录。
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\build-exe.ps1
#>
$ErrorActionPreference = 'Stop'

function Invoke-Step([string]$Title, [string]$Command, [string[]]$Arguments) {
  Write-Host "==> $Title" -ForegroundColor Cyan
  & $Command @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "$Title 失败（退出码 $LASTEXITCODE）"
  }
}

Push-Location $PSScriptRoot
try {
  foreach ($tool in 'bun', 'cargo') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
      throw "未找到 $tool，请先安装并加入 PATH"
    }
  }

  $targetDir = if ($env:CARGO_TARGET_DIR) { $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($env:CARGO_TARGET_DIR) } else { Join-Path $PSScriptRoot 'src-tauri\target' }
  $nsisDir = Join-Path $targetDir 'release\bundle\nsis'
  $outDir = Join-Path $PSScriptRoot 'release'

  Invoke-Step '安装前端依赖' 'bun' @('install', '--frozen-lockfile')

  # 清掉旧安装包，避免把上一次的产物当成本次结果。
  if (Test-Path $nsisDir) { Remove-Item (Join-Path $nsisDir '*.exe') -Force -ErrorAction SilentlyContinue }
  Invoke-Step '构建安装包' 'bun' @('run', 'tauri', 'build', '--bundles', 'nsis')

  $installers = @(Get-ChildItem $nsisDir -Filter '*.exe' -ErrorAction SilentlyContinue)
  if ($installers.Count -eq 0) { throw "未找到安装包：$nsisDir" }
  New-Item -ItemType Directory -Force -Path $outDir | Out-Null

  Write-Host "`n打包完成：" -ForegroundColor Green
  foreach ($file in $installers) {
    $output = Copy-Item $file.FullName $outDir -Force -PassThru
    Write-Host ('  {0}  ({1:N1} MB)' -f $output.FullName, ($output.Length / 1MB))
  }
} catch {
  Write-Host "打包失败：$($_.Exception.Message)" -ForegroundColor Red
  exit 1
} finally {
  Pop-Location
}
