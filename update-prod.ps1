#Requires -Version 5.1
<# Windows production deployment. Run via update-prod.cmd or .\update-prod.ps1. #>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$BackendDir = Join-Path $Root 'backend-springboot'
$FrontendDir = Join-Path $Root 'frontend-next'
$ProdDir = Join-Path (Split-Path $Root -Parent) 'todo-prod'
$BackupDir = Join-Path $ProdDir 'backups'
$DatabaseDir = 'D:\My Docs'
$Database = Join-Path $DatabaseDir 'todo.db'
$OldDatabase = Join-Path $ProdDir 'todo.db'
$PidFile = Join-Path $ProdDir 'todo-backend.pid'
$StaticDir = Join-Path $BackendDir 'src\main\resources\static'
$ServiceName = 'todo-backend'
$Service = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
$ServiceDir = Join-Path $ProdDir 'service'

function Invoke-BuildCommand([string]$Directory, [string]$Command, [string[]]$Arguments) {
    Push-Location $Directory
    try {
        & $Command @Arguments
        if ($LASTEXITCODE -ne 0) { throw "$Command failed with exit code $LASTEXITCODE." }
    } finally { Pop-Location }
}

if (-not (Test-Path -LiteralPath $DatabaseDir -PathType Container)) {
    throw "Production database directory not found: $DatabaseDir"
}
if (-not (Test-Path -LiteralPath $Database -PathType Leaf) -and
    -not (Test-Path -LiteralPath $OldDatabase -PathType Leaf)) {
    throw "No production database found at '$Database' or '$OldDatabase'. Place the existing database at '$Database' before deploying."
}
if ($Service) {
    $Principal = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
    if (-not $Principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'Open PowerShell as Administrator to deploy to the todo-backend service.'
    }
    if (-not (Test-Path -LiteralPath $Database -PathType Leaf)) {
        throw "The service requires the production database at '$Database'."
    }
} else {
    $Java = if ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME 'bin\java.exe' } else { 'java.exe' }
    if (-not (Get-Command $Java -ErrorAction SilentlyContinue)) { throw 'Java 21 was not found. Set JAVA_HOME or add java.exe to PATH.' }
}
if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) { throw 'npm.cmd was not found on PATH.' }
$Python = $null
if (-not (Test-Path -LiteralPath $Database -PathType Leaf)) {
    $Python = Get-Command python.exe -ErrorAction SilentlyContinue
    if (-not $Python) { throw "Python 3 is required to migrate '$OldDatabase' safely. Install it or copy the database using SQLite's backup command." }
}

Write-Host 'Building frontend...'
if (-not (Test-Path -LiteralPath (Join-Path $FrontendDir 'node_modules') -PathType Container)) {
    Invoke-BuildCommand $FrontendDir 'npm.cmd' @('ci')
}
# Run Next directly: package.json's postbuild uses Unix shell commands.
Invoke-BuildCommand $FrontendDir 'npm.cmd' @('exec', '--', 'next', 'build')
$ExportDir = Join-Path $FrontendDir 'out'
if (-not (Test-Path -LiteralPath (Join-Path $ExportDir 'index.html') -PathType Leaf)) {
    throw "Frontend export not found in $ExportDir."
}
New-Item -ItemType Directory -Force -Path $StaticDir | Out-Null
Get-ChildItem -LiteralPath $StaticDir -Force | Remove-Item -Recurse -Force
Copy-Item -Path (Join-Path $ExportDir '*') -Destination $StaticDir -Recurse -Force

Write-Host 'Building backend...'
Invoke-BuildCommand $BackendDir (Join-Path $BackendDir 'mvnw.cmd') @('clean', 'package', '-DskipTests')
$Jar = @(Get-ChildItem -LiteralPath (Join-Path $BackendDir 'target') -Filter '*.jar' -File | Where-Object { $_.Name -notlike '*-plain.jar' })
if ($Jar.Count -ne 1) { throw 'Expected exactly one backend JAR in target.' }
New-Item -ItemType Directory -Force -Path $ProdDir, $BackupDir | Out-Null

if ($Service) {
    $InstalledJar = Join-Path $ServiceDir 'todo-backend.jar'
    $StagedJar = Join-Path $ServiceDir ('todo-backend-' + [Guid]::NewGuid() + '.tmp')
    $Backup = Join-Path $BackupDir ('todo-backend.jar-' + (Get-Date -Format 'dd-MM-yy-HH-mm-ss-fff'))
    $Replaced = $false
    $Service.Refresh()
    $WasRunning = $Service.Status -ne 'Stopped'
    try {
        Copy-Item -LiteralPath $Jar[0].FullName -Destination $StagedJar
        Write-Host "Stopping the '$ServiceName' service..."
        Stop-Service -Name $ServiceName
        $Service.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(45))
        [IO.File]::Replace($StagedJar, $InstalledJar, $Backup)
        $Replaced = $true
        Write-Host "Starting the '$ServiceName' service..."
        Start-Service -Name $ServiceName
        for ($attempt = 0; $attempt -lt 60; $attempt++) {
            try {
                $response = Invoke-WebRequest -Uri 'http://127.0.0.1:5555/todo/count' -UseBasicParsing -TimeoutSec 2
                if ($response.StatusCode -eq 200) {
                    Write-Host "The '$ServiceName' service is running and the production API returned HTTP 200."
                    return
                }
            } catch {
                Start-Sleep -Seconds 1
            }
        }
        throw "Production API did not return HTTP 200. Check $ServiceDir\logs."
    } catch {
        if ($Replaced) {
            Write-Warning 'Deployment failed. Stopping the service. Older JARs can expose recycled tasks.'
            Stop-Service -Name $ServiceName
            $Service.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(45))
            throw "Service stopped. Deploy a compatible build or restore a matched database and JAR backup. See backend-springboot/AGENT.md. $($_.Exception.Message)"
        }
        if ($WasRunning) { Start-Service -Name $ServiceName }
        throw
    } finally {
        if (Test-Path -LiteralPath $StagedJar) { Remove-Item -LiteralPath $StagedJar }
    }
}

# Only stop a process that is both recorded by this script and still running
# the installed JAR. This avoids killing a process that reused an old PID.
$ManagedId = 0
if (Test-Path -LiteralPath $PidFile) {
    $processId = 0
    if (-not [int]::TryParse((Get-Content -LiteralPath $PidFile -Raw).Trim(), [ref]$processId)) { throw "Invalid PID file: $PidFile" }
    $retained = Get-Process -Id $processId -ErrorAction SilentlyContinue
    if ($retained) { $null = $retained.Handle }
    $process = Get-CimInstance Win32_Process -Filter "ProcessId = $processId"
    if ($process) {
        if ($process.Name -notmatch '^javaw?\.exe$' -or -not $process.CommandLine -or
            $process.CommandLine.IndexOf($ProdDir, [StringComparison]::OrdinalIgnoreCase) -lt 0) {
            throw "PID $processId does not identify this production backend; check $PidFile."
        }
        if (!$retained -or $retained.HasExited) { throw 'Backend changed during process validation.' }
        $ManagedId = $processId
    }
}
$Listeners = @(Get-NetTCPConnection -LocalPort 5555 -State Listen -ErrorAction SilentlyContinue)
if (@($Listeners | Where-Object { $_.OwningProcess -ne $ManagedId }).Count -gt 0) {
    throw 'Port 5555 is already in use by a process not managed by this script. Stop it before deploying.'
}
if (Test-Path -LiteralPath $PidFile) {
    if ($ManagedId -ne 0) {
        Write-Host "Stopping production backend (PID $processId)..."
        Stop-Process -InputObject $retained
        if (!$retained.WaitForExit(30000)) { throw 'Timed out stopping production backend.' }
    }
    Remove-Item -LiteralPath $PidFile -Force
}

if (-not (Test-Path -LiteralPath $Database -PathType Leaf)) {
    # SQLite's backup API captures committed WAL data as well as the main file.
    $Migration = @'
from contextlib import closing
import os, pathlib, sqlite3, sys, tempfile
fd, temp = tempfile.mkstemp(prefix='.todo-migration-', dir=os.path.dirname(sys.argv[2]))
os.close(fd)
try:
    with closing(sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri() + '?mode=ro', uri=True)) as source, closing(sqlite3.connect(temp)) as dest:
        source.backup(dest)
    os.rename(temp, sys.argv[2])
finally:
    if os.path.exists(temp): os.unlink(temp)
'@
    Write-Host "Copying production database to $Database..."
    $Migration | & $Python.Source - $OldDatabase $Database
    if ($LASTEXITCODE -ne 0) { throw 'Database migration failed.' }
}

foreach ($Existing in @(Get-ChildItem -LiteralPath $ProdDir -Filter '*.jar' -File)) {
    $Backup = Join-Path $BackupDir ($Existing.Name + '-' + (Get-Date -Format 'dd-MM-yy-HH-mm-ss-fff'))
    Write-Host "Backing up $($Existing.Name) to $Backup"
    Move-Item -LiteralPath $Existing.FullName -Destination $Backup
}
$InstalledJar = Join-Path $ProdDir $Jar[0].Name
Move-Item -LiteralPath $Jar[0].FullName -Destination $InstalledJar

Write-Host 'Starting production backend...'
$Arguments = @('-Dspring.profiles.active=prod', '-jar', ('"' + $InstalledJar + '"'))
$Backend = Start-Process -FilePath $Java -ArgumentList $Arguments -WorkingDirectory $ProdDir `
    -RedirectStandardOutput (Join-Path $ProdDir 'backend.log') `
    -RedirectStandardError (Join-Path $ProdDir 'backend-error.log') -PassThru
Set-Content -LiteralPath $PidFile -Value $Backend.Id
for ($attempt = 0; $attempt -lt 60; $attempt++) {
    Start-Sleep -Seconds 1
    $Backend.Refresh()
    if ($Backend.HasExited) { throw "Production backend exited during startup. Check $ProdDir\backend-error.log and backend.log." }
    if (Get-NetTCPConnection -LocalPort 5555 -State Listen -OwningProcess $Backend.Id -ErrorAction SilentlyContinue) {
        Write-Host "Production backend is listening on port 5555 (PID $($Backend.Id)); logs are in $ProdDir."
        exit 0
    }
}
throw "Production backend did not start listening on port 5555 within 60 seconds. Check the logs in $ProdDir."
