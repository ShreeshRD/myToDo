#Requires -Version 5.1
#Requires -RunAsAdministrator
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$ServiceName = 'todo-backend'
$ProdDir = Join-Path (Split-Path $PSScriptRoot -Parent) 'todo-prod'
$ServiceDir = Join-Path $ProdDir 'service'
$LogDir = Join-Path $ServiceDir 'logs'
$ServiceJar = Join-Path $ServiceDir 'todo-backend.jar'
$Wrapper = Join-Path $ServiceDir 'todo-backend.exe'
$PidFile = Join-Path $ProdDir 'todo-backend.pid'
$DatabaseDir = 'D:\My Docs'
$Database = Join-Path $DatabaseDir 'todo.db'
$Java = if ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME 'bin\java.exe' } else { (Get-Command java.exe).Source }
$Java = (Get-Item -LiteralPath $Java).FullName

$OriginalAccess = [ordered]@{}
function Grant-BackendAccess([string]$Path, [string]$Rights) {
    $OriginalAccess[$Path] = Get-Acl -LiteralPath $Path
    & icacls.exe $Path /grant ("NT SERVICE\${ServiceName}:" + $Rights) | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not grant $ServiceName access to '$Path'." }
}

function Wait-ForBackend {
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        try {
            $response = Invoke-WebRequest -Uri 'http://127.0.0.1:5555/todo/count' -UseBasicParsing -TimeoutSec 2
            if ($response.StatusCode -eq 200) { return }
        } catch {
            Start-Sleep -Seconds 1
        }
    }
    throw "Production API did not return HTTP 200. Check $LogDir."
}

if (Get-Service -Name $ServiceName -ErrorAction SilentlyContinue) {
    throw "The '$ServiceName' service is already registered. Use Start-Service $ServiceName to start it."
}
if (-not (Test-Path -LiteralPath $Database -PathType Leaf)) {
    throw "The production database must already exist at '$Database'."
}
$Jars = @(Get-ChildItem -LiteralPath $ProdDir -Filter '*.jar' -File)
if ($Jars.Count -ne 1) { throw "Expected one deployed JAR in '$ProdDir'. Run update-prod.cmd first." }
$LegacyJar = $Jars[0].FullName
$LegacyProcess = $null
if (Test-Path -LiteralPath $PidFile) {
    $LegacyId = [int](Get-Content -LiteralPath $PidFile -Raw)
    $Process = Get-CimInstance Win32_Process -Filter "ProcessId = $LegacyId"
    if ($Process -and $Process.Name -match '^javaw?\.exe$' -and
        $Process.CommandLine -and $Process.CommandLine.IndexOf($LegacyJar, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
        $LegacyProcess = Get-Process -Id $LegacyId
    }
}
$Listeners = @(Get-NetTCPConnection -LocalPort 5555 -State Listen -ErrorAction SilentlyContinue)
if ($Listeners | Where-Object { -not $LegacyProcess -or $_.OwningProcess -ne $LegacyProcess.Id }) {
    throw 'Port 5555 is already in use by a process outside the old deployment.'
}

$WinSWHash = '362B15AF2F8914E56F79B47F464B3ED3B51E11C7ABA13A3D33CB536E7E0CDB69'
$Download = Join-Path ([IO.Path]::GetTempPath()) 'WinSW-2.14.2-NET462.exe'
if (-not (Test-Path -LiteralPath $Download -PathType Leaf) -or
    (Get-FileHash -LiteralPath $Download -Algorithm SHA256).Hash -ne $WinSWHash) {
    Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/winsw/winsw/releases/download/v2.14.2/WinSW.NET462.exe' -OutFile $Download
}
if ((Get-FileHash -LiteralPath $Download -Algorithm SHA256).Hash -ne $WinSWHash) {
    throw 'The WinSW download failed SHA-256 verification.'
}

New-Item -ItemType Directory -Path $ServiceDir, $LogDir -Force | Out-Null
Copy-Item -LiteralPath $Download -Destination $Wrapper -Force
Copy-Item -LiteralPath $LegacyJar -Destination $ServiceJar -Force


$JavaXml = [Security.SecurityElement]::Escape($Java)
@"
<service>
  <id>todo-backend</id>
  <name>MyToDo Production Backend</name>
  <description>Runs the MyToDo production application on port 5555.</description>
  <executable>$JavaXml</executable>
  <arguments>-Dspring.profiles.active=prod -jar "%BASE%\todo-backend.jar"</arguments>
  <workingdirectory>%BASE%</workingdirectory>
  <startmode>Automatic</startmode>
  <delayedAutoStart>true</delayedAutoStart>
  <onfailure action="restart" delay="10 sec" />
  <resetfailure>1 hour</resetfailure>
  <logpath>%BASE%\logs</logpath>
  <log mode="roll-by-size">
    <sizeThreshold>10240</sizeThreshold>
    <keepFiles>5</keepFiles>
  </log>
  <serviceaccount>
    <domain>NT AUTHORITY</domain>
    <user>LocalService</user>
  </serviceaccount>
</service>
"@ | Set-Content -LiteralPath (Join-Path $ServiceDir 'todo-backend.xml') -Encoding UTF8

& $Wrapper install
if ($LASTEXITCODE -ne 0) { throw "WinSW install failed with exit code $LASTEXITCODE." }
$LegacyStopped = $false
try {
    # The virtual account gives new SQLite sidecars a service-specific owner.
    & sc.exe config $ServiceName obj= "NT SERVICE\$ServiceName"
    if ($LASTEXITCODE -ne 0) { throw 'Could not configure the service account.' }
    & sc.exe sidtype $ServiceName unrestricted
    if ($LASTEXITCODE -ne 0) { throw 'Could not enable the service SID.' }
    Grant-BackendAccess $ServiceDir '(OI)(CI)(RX)'
    Grant-BackendAccess $LogDir '(OI)(CI)(M)'
    # SQLite creates journal files alongside the database and removes its own files.
    Grant-BackendAccess $DatabaseDir '(RD,REA,RA,X,RC,S,WD)'
    Grant-BackendAccess $Database '(M)'
    foreach ($Suffix in '-journal', '-wal', '-shm') {
        $Sidecar = $Database + $Suffix
        if (Test-Path -LiteralPath $Sidecar -PathType Leaf) { Grant-BackendAccess $Sidecar '(M)' }
    }
    if ($LegacyProcess) {
        $LegacyProcess.Refresh()
        if (-not $LegacyProcess.HasExited) {
            Stop-Process -InputObject $LegacyProcess
            $LegacyStopped = $true
            Wait-Process -InputObject $LegacyProcess -Timeout 30
        }
    }
    Start-Service -Name $ServiceName
    Wait-ForBackend
} catch {
    Stop-Service -Name $ServiceName -ErrorAction SilentlyContinue
    foreach ($Path in $OriginalAccess.Keys) {
        if (Test-Path -LiteralPath $Path) {
            Set-Acl -LiteralPath $Path -AclObject $OriginalAccess[$Path] -ErrorAction Continue
        }
    }
    & $Wrapper uninstall
    if ($LegacyStopped) {
        $LegacyArgs = @('-Dspring.profiles.active=prod', '-jar', ('"' + $LegacyJar + '"'))
        $Restored = Start-Process -FilePath $Java -ArgumentList $LegacyArgs -WorkingDirectory $ProdDir `
            -WindowStyle Hidden -RedirectStandardOutput (Join-Path $ProdDir 'backend.log') `
            -RedirectStandardError (Join-Path $ProdDir 'backend-error.log') -PassThru
        Set-Content -LiteralPath $PidFile -Value $Restored.Id
    }
    throw
}
if (Test-Path -LiteralPath $PidFile) { Remove-Item -LiteralPath $PidFile }
Write-Host "The '$ServiceName' service is running and the production API returned HTTP 200."
