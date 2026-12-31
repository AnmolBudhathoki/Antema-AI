$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host ""
Write-Host "======================================" -ForegroundColor DarkRed
Write-Host "       ANTEMA AI - CRIMSON CORE       " -ForegroundColor Red
Write-Host "======================================" -ForegroundColor DarkRed
Write-Host ""

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
    Write-Host "Node.js was not found. Install Node.js 18.17+ from https://nodejs.org/" -ForegroundColor Yellow
    Read-Host "Press Enter to close"
    exit 1
}

Write-Host "Starting ANTEMA AI..." -ForegroundColor Cyan
Start-Process "http://localhost:3000"
node server.js
