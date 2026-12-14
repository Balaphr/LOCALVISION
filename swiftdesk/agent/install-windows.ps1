<#
.SYNOPSIS
  SwiftDesk Unattended Agent — Windows installer (PowerShell 5.1+).

.DESCRIPTION
  Installs the SwiftDesk agent for the current user, registers it to start
  automatically at sign-in through Task Scheduler, and prints the Desk ID and
  PIN needed to connect from any browser or phone. Works on Windows 10 and 11
  (x64 / ARM64).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File install-windows.ps1 -Id 123456789 -Pin 4321

.NOTES
  Relay URL, HTTP base, Desk ID and PIN below are injected by the SwiftDesk
  server when the installer is downloaded.
#>
param(
  [string]$Server = "__SWIFTDESK_SERVER__",
  [string]$Http   = "__SWIFTDESK_HTTP__",
  [string]$Id     = "__SWIFTDESK_DESK_ID__",
  [string]$Pin    = "__SWIFTDESK_PIN__",
  [string]$Alias  = "__SWIFTDESK_ALIAS__",
  [switch]$Uninstall
)

$ErrorActionPreference = "Stop"

# Windows PowerShell 5.1 negotiates TLS 1.0 on some builds, which modern hosts
# reject. Force TLS 1.2 before any download (agent, requirements, Python).
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.ServicePointManager]::SecurityProtocol
} catch { }

$TaskName   = "SwiftDesk Agent"
$RootDir    = Join-Path $env:LOCALAPPDATA "SwiftDesk"
$InstallDir = Join-Path $RootDir "agent"
$AgentFile  = Join-Path $InstallDir "swiftdesk_agent.py"
$VenvDir    = Join-Path $InstallDir "venv"
$PythonExe  = Join-Path $VenvDir "Scripts\python.exe"
$ConfigFile = Join-Path $RootDir "agent.json"
$LogDir     = Join-Path $RootDir "logs"

function Write-Step($text) { Write-Host "-> $text" -ForegroundColor Cyan }
function Write-Ok($text)   { Write-Host "OK $text" -ForegroundColor Green }
function Write-Warn($text) { Write-Host "!  $text" -ForegroundColor Yellow }

Write-Host "--------------------------------------------------------------"
Write-Host " SwiftDesk Unattended Agent - Windows installer"
Write-Host "--------------------------------------------------------------"

# --- uninstall ---------------------------------------------------------------
if ($Uninstall) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Remove-Item -Recurse -Force $InstallDir -ErrorAction SilentlyContinue
  Write-Ok "SwiftDesk agent removed."
  return
}

if ([string]::IsNullOrWhiteSpace($Http)) {
  $Http = ($Server -replace '^ws', 'http' -replace '/ws$', '')
}

# --- python -----------------------------------------------------------------
function Find-Python {
  foreach ($candidate in @("python", "py -3", "python3")) {
    try {
      $parts = $candidate.Split(" ")
      if ($parts.Count -gt 1) {
        $out = & $parts[0] $parts[1] --version 2>$null
      } else {
        $out = & $candidate --version 2>$null
      }
      if ($LASTEXITCODE -eq 0 -and $out) { return $candidate }
    } catch { }
  }
  return $null
}

$python = Find-Python
if (-not $python) {
  Write-Warn "Python 3 was not found. Trying winget..."
  try {
    winget install --id Python.Python.3.12 -e --silent --accept-package-agreements --accept-source-agreements | Out-Null
  } catch {
    Write-Warn "winget unavailable. Downloading the official Python installer..."
    $pyInstaller = Join-Path $env:TEMP "python-installer.exe"
    Invoke-WebRequest -Uri "https://www.python.org/ftp/python/3.12.7/python-3.12.7-amd64.exe" -OutFile $pyInstaller
    Start-Process -FilePath $pyInstaller -ArgumentList "/quiet","InstallAllUsers=0","PrependPath=1","Include_pip=1" -Wait
  }
  $env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")
  $python = Find-Python
}
if (-not $python) {
  throw "Python 3 is required. Install it from https://www.python.org/downloads/windows/ and re-run this script."
}

New-Item -ItemType Directory -Force -Path $InstallDir, $LogDir | Out-Null

# --- agent source -------------------------------------------------------------
Write-Step "Fetching agent..."
$agentUrl = "$Http/api/agent/source"
try {
  Invoke-WebRequest -Uri $agentUrl -OutFile $AgentFile -UseBasicParsing
} catch {
  $localAgent = Join-Path $PSScriptRoot "swiftdesk_agent.py"
  if (Test-Path $localAgent) { Copy-Item $localAgent $AgentFile -Force }
  else { throw "Could not download the agent from $agentUrl" }
}

# --- virtual environment ------------------------------------------------------
Write-Step "Creating isolated Python environment..."
$parts = $python.Split(" ")
if ($parts.Count -gt 1) { & $parts[0] $parts[1] -m venv $VenvDir } else { & $python -m venv $VenvDir }

Write-Step "Installing dependencies (websockets, mss, pillow, pyautogui)..."
& $PythonExe -m pip install --quiet --upgrade pip
$reqUrl = "$Http/api/agent/requirements"
$reqFile = Join-Path $InstallDir "requirements.txt"
try { Invoke-WebRequest -Uri $reqUrl -OutFile $reqFile -UseBasicParsing } catch {
  Set-Content -Path $reqFile -Value @("websockets>=12.0","mss>=9.0.1","pillow>=10.0.0","pyautogui>=0.9.54","pyperclip>=1.8.2")
}
& $PythonExe -m pip install --quiet -r $reqFile

# --- id / pin -----------------------------------------------------------------
if ([string]::IsNullOrWhiteSpace($Id)) {
  if (Test-Path $ConfigFile) {
    try { $Id = (Get-Content $ConfigFile -Raw | ConvertFrom-Json).deskId } catch { }
  }
}
if ([string]::IsNullOrWhiteSpace($Id)) { $Id = Get-Random -Minimum 100000000 -Maximum 999999999 }
if ([string]::IsNullOrWhiteSpace($Pin)) { $Pin = Get-Random -Minimum 1000 -Maximum 999999 }
if ([string]::IsNullOrWhiteSpace($Alias)) { $Alias = ("{0}@sd" -f $env:COMPUTERNAME.ToLower()) }

$config = @{ server = $Server; deskId = "$Id"; pin = "$Pin"; alias = $Alias } | ConvertTo-Json
Set-Content -Path $ConfigFile -Value $config -Encoding UTF8

# --- hidden launcher + scheduled task ----------------------------------------
$VbsFile = Join-Path $InstallDir "start-agent.vbs"
$arguments = "--server `"$Server`" --id `"$Id`" --pin `"$Pin`" --alias `"$Alias`""
$vbs = @"
Set shell = CreateObject("WScript.Shell")
shell.Run """$PythonExe"" ""$AgentFile"" $arguments", 0, False
"@
Set-Content -Path $VbsFile -Value $vbs -Encoding ASCII

Write-Step "Registering auto-start task (runs at every sign-in)..."
$action    = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "`"$VbsFile`""
$trigger   = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings  = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit (New-TimeSpan -Days 0)
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Highest
try {
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
} catch {
  # Not elevated: the task still works for the current user, just without the
  # "run with highest privileges" flag.
  Write-Warn "Elevation not available, registering without highest privileges."
  $principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
}
Start-ScheduledTask -TaskName $TaskName

# Keep the inbound listener off but allow outbound WSS automatically (default).
Write-Ok "Agent installed and started."

$formatted = ($Id -replace '(\d{3})(\d{3})(\d{3})', '$1 $2 $3')
Write-Host ""
Write-Host "--------------------------------------------------------------"
Write-Host " SwiftDesk is ready - this PC will be reachable any time"
Write-Host "--------------------------------------------------------------"
Write-Host "  Desk ID : $formatted"
Write-Host "  PIN     : $Pin"
Write-Host "  Alias   : $Alias"
Write-Host "  Relay   : $Server"
Write-Host ""
Write-Host "  Connect from any browser: open SwiftDesk, enter the Desk ID,"
Write-Host "  then the PIN. No one has to approve anything on this PC."
Write-Host ""
Write-Host "  Logs    : $LogDir"
Write-Host "  Remove  : powershell -ExecutionPolicy Bypass -File install-windows.ps1 -Uninstall"
Write-Host "--------------------------------------------------------------"
