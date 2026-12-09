<#
.SYNOPSIS
  Deploys the PrimeHire V2 backend to the E2E host through the reviewed update path.

.DESCRIPTION
  Runs six stages in order: preflight, tests, package, verify, upload, install.
  Every stage prints marker lines. The Claude Code "elite-hr-deploy" mod reads
  them to draw progress; people can read them too:

    ELITEHR_STAGE|<stage>|start|<label>
    ELITEHR_STAGE|<stage>|ok|<detail>
    ELITEHR_STAGE|<stage>|skip|<reason>
    ELITEHR_STAGE|<stage>|fail|<reason>
    ELITEHR_RELEASE|<version>
    ELITEHR_RESULT|ok|<version>
    ELITEHR_RESULT|dry-run|<version>
    ELITEHR_RESULT|fail|<stage>|<reason>
    ELITEHR_PROGRESS|<stage>|<percent>|<note>

  PROGRESS lines come while a long stage runs (pytest's own percentage), so the
  band can show movement instead of a frozen stage.

  Command output goes to artifacts/backend/deploy-logs/<version>/ and is not
  printed. The tests log is written line by line while pytest runs. The host and SSH key path come from backend/secrets/e2e-local-launch.json
  (written by scripts/start_e2e_local.ps1); their values are never printed.

  The install stage runs deploy/e2e/update.sh on the host detached (nohup/setsid),
  so closing this script or the app does not interrupt the update halfway. The
  script polls the host log until update.sh writes its exit code.

  A lock file (artifacts/backend/deploy.lock) stops two deploys from running at once.

.PARAMETER DryRun
  Runs preflight, tests, package and verify locally, then skips upload and install.
  Makes no connection to the host.

.PARAMETER SkipTests
  Skips the backend pytest stage. Use it for dry runs only; a real deploy runs the tests.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\deploy_backend.ps1 -DryRun -SkipTests
#>
[CmdletBinding()]
param(
    [switch]$DryRun,
    [switch]$SkipTests
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root

$backendDir   = Join-Path $root 'backend'
$python       = Join-Path $backendDir '.venv-v2\Scripts\python.exe'
$buildScript  = Join-Path $backendDir 'deploy\build_release.py'
$profilePath  = Join-Path $backendDir 'secrets\e2e-local-launch.json'
$artifactsDir = Join-Path $root 'artifacts\backend'
$lockPath     = Join-Path $artifactsDir 'deploy.lock'
$plink        = Join-Path $env:ProgramFiles 'PuTTY\plink.exe'
$pscp         = Join-Path $env:ProgramFiles 'PuTTY\pscp.exe'

$script:lockHeld = $false
$script:currentStage = 'preflight'
$e2eHost = $null
$keyPath = $null

function Clean-Text([string]$text) {
    $single = ($text -replace '[\r\n|]+', ' ') -replace '\s+', ' '
    return $single.Trim()
}

function Emit-Stage([string]$stage, [string]$status, [string]$detail) {
    $script:currentStage = $stage
    Write-Output ('ELITEHR_STAGE|{0}|{1}|{2}' -f $stage, $status, (Clean-Text $detail))
}

function Release-Lock {
    if ($script:lockHeld) {
        Remove-Item -LiteralPath $lockPath -Force -ErrorAction SilentlyContinue
        $script:lockHeld = $false
    }
}

function Stop-Deploy([string]$stage, [string]$reason) {
    Emit-Stage $stage 'fail' $reason
    Write-Output ('ELITEHR_RESULT|fail|{0}|{1}' -f $stage, (Clean-Text $reason))
    Release-Lock
    exit 1
}

# Native tools write progress to stderr; a non-zero exit is judged by the caller, not by PowerShell.
function Invoke-Native([string]$exe, [string[]]$arguments, [string]$logFile) {
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $output = @(& $exe @arguments 2>&1 | ForEach-Object { "$_" })
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previous
    }
    if ($logFile) {
        $output | Out-File -LiteralPath $logFile -Append -Encoding utf8
    }
    return [pscustomobject]@{ Code = $code; Output = $output }
}

# Like Invoke-Native, but writes the log as lines arrive and turns pytest's
# "[ 42%]" line endings into ELITEHR_PROGRESS markers. Write-Host, not
# Write-Output, so the markers reach stdout without becoming the return value.
function Invoke-NativeWithProgress([string]$stage, [string]$exe, [string[]]$arguments, [string]$logFile) {
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $lastPercent = -1
    $failing = 0
    try {
        $output = @(& $exe @arguments 2>&1 | ForEach-Object {
            $line = "$_"
            if ($logFile) { Add-Content -LiteralPath $logFile -Value $line -Encoding utf8 }
            if ($line -match '\[\s*(\d{1,3})%\]\s*$') {
                $failing += ([regex]::Matches(($line -replace '\[.*$', ''), '[FE]')).Count
                $percent = [int]$Matches[1]
                if ($percent -ne $lastPercent) {
                    $lastPercent = $percent
                    $note = if ($failing -gt 0) { "$failing failing so far" } else { 'all passing so far' }
                    Write-Host ('ELITEHR_PROGRESS|{0}|{1}|{2}' -f $stage, $percent, $note)
                }
            }
            $line
        })
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previous
    }
    return [pscustomobject]@{ Code = $code; Output = $output }
}

function Invoke-Remote([string]$command, [string]$logFile) {
    return Invoke-Native $plink @('-batch', '-ssh', '-i', $keyPath, "root@$e2eHost", $command) $logFile
}

function Last-Line($lines) {
    $found = @($lines | Where-Object { $_ -match '\S' })
    if ($found.Count -eq 0) { return '' }
    return [string]$found[-1]
}

try {
    # Version: UTC timestamp plus short commit, the shape build_release.py accepts.
    $shortSha = 'nogit'
    try {
        $probe = Invoke-Native 'git' @('-C', $root, 'rev-parse', '--short=7', 'HEAD') $null
        if ($probe.Code -eq 0 -and $probe.Output.Count -gt 0) {
            $shortSha = ([string]$probe.Output[0]).Trim()
        }
    } catch {
        $shortSha = 'nogit'
    }
    $version = '{0}-{1}' -f (Get-Date).ToUniversalTime().ToString('yyyyMMdd-HHmmss'), $shortSha
    $logDir = Join-Path $artifactsDir ("deploy-logs\$version")
    Write-Output "ELITEHR_RELEASE|$version"

    # ---------------------------------------------------------------- preflight
    Emit-Stage 'preflight' 'start' 'Checking tools, host profile and lock'
    New-Item -ItemType Directory -Force -Path $logDir | Out-Null

    if (-not (Test-Path -LiteralPath $python -PathType Leaf)) {
        Stop-Deploy 'preflight' 'backend virtualenv missing (backend\.venv-v2, the PostgreSQL V2 environment)'
    }
    if (-not (Test-Path -LiteralPath $buildScript -PathType Leaf)) {
        Stop-Deploy 'preflight' 'backend/deploy/build_release.py missing'
    }

    if (Test-Path -LiteralPath $lockPath) {
        $holder = (Get-Content -LiteralPath $lockPath -ErrorAction SilentlyContinue | Select-Object -First 1)
        $holderAlive = $false
        if ($holder -match '^\d+$') {
            $holderAlive = [bool](Get-Process -Id ([int]$holder) -ErrorAction SilentlyContinue)
        }
        if ($holderAlive) {
            Stop-Deploy 'preflight' 'another backend deploy is already running'
        }
    }
    Set-Content -LiteralPath $lockPath -Value $PID -Encoding ascii
    $script:lockHeld = $true

    $status = Invoke-Native 'git' @('-C', $root, 'status', '--porcelain', '--', 'backend') $null
    $dirtyFiles = @($status.Output | Where-Object { $_ -match '\S' }).Count

    if (-not $DryRun) {
        if (-not (Test-Path -LiteralPath $profilePath -PathType Leaf)) {
            Stop-Deploy 'preflight' 'E2E launch profile missing; run scripts\start_e2e_local.ps1 once with -PrivateKeyPath'
        }
        if (-not (Test-Path -LiteralPath $plink -PathType Leaf) -or -not (Test-Path -LiteralPath $pscp -PathType Leaf)) {
            Stop-Deploy 'preflight' 'PuTTY plink.exe and pscp.exe are needed (install PuTTY)'
        }
        $launch = Get-Content -LiteralPath $profilePath -Raw | ConvertFrom-Json
        $e2eHost = [string]$launch.server
        $keyPath = [string]$launch.privateKeyPath
        if ($e2eHost -notmatch '^[A-Za-z0-9.-]+$') {
            Stop-Deploy 'preflight' 'launch profile has no valid E2E host'
        }
        if (-not (Test-Path -LiteralPath $keyPath -PathType Leaf)) {
            Stop-Deploy 'preflight' 'SSH key named in the launch profile is missing'
        }

        $cleared = Invoke-Remote 'test -f /etc/elitehr/migration-verified.json && echo HOST_CLEARED || echo HOST_NOT_CLEARED' (Join-Path $logDir 'preflight.log')
        if ($cleared.Code -ne 0) {
            Stop-Deploy 'preflight' 'cannot reach the E2E host over SSH (see the preflight log)'
        }
        if ((Last-Line $cleared.Output) -ne 'HOST_CLEARED') {
            Stop-Deploy 'preflight' 'host has no verified migration marker; update.sh would refuse'
        }
    }

    Emit-Stage 'preflight' 'ok' ("release $version, $dirtyFiles uncommitted backend file(s) will ship")

    # ---------------------------------------------------------------- tests
    if ($SkipTests) {
        Emit-Stage 'tests' 'skip' 'skipped by -SkipTests'
    } else {
        Emit-Stage 'tests' 'start' 'Running the backend test suite'
        $tests = Invoke-NativeWithProgress 'tests' $python @('-m', 'pytest', 'backend\tests', '-q', '-p', 'no:cacheprovider') (Join-Path $logDir 'tests.log')
        if ($tests.Code -ne 0) {
            Stop-Deploy 'tests' ("pytest exited $($tests.Code): " + (Last-Line $tests.Output) + " (log in $logDir)")
        }
        Emit-Stage 'tests' 'ok' (Last-Line $tests.Output)
    }

    # ---------------------------------------------------------------- package
    Emit-Stage 'package' 'start' "Building the backend-only release $version"
    $built = Invoke-Native $python @($buildScript, '--root', $backendDir, '--output', $artifactsDir, '--version', $version) (Join-Path $logDir 'package.log')
    if ($built.Code -ne 0) {
        Stop-Deploy 'package' ("build_release exited $($built.Code) (log in $logDir)")
    }
    $archive  = Join-Path $artifactsDir "elitehr-backend-$version.tar.gz"
    $checksum = "$archive.sha256"
    if (-not (Test-Path -LiteralPath $archive -PathType Leaf) -or -not (Test-Path -LiteralPath $checksum -PathType Leaf)) {
        Stop-Deploy 'package' 'release archive or checksum was not written'
    }
    $sizeMb = [math]::Round((Get-Item -LiteralPath $archive).Length / 1MB, 2)
    Emit-Stage 'package' 'ok' ("$(Split-Path -Leaf $archive), $sizeMb MB")

    # ---------------------------------------------------------------- verify
    Emit-Stage 'verify' 'start' 'Unpacking a copy and checking every hash'
    $expected = ((Get-Content -LiteralPath $checksum -TotalCount 1) -split '\s+')[0].ToLowerInvariant()
    $actual = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($expected -ne $actual) {
        Stop-Deploy 'verify' 'archive checksum does not match its .sha256 file'
    }
    $verifyRoot = Join-Path $env:TEMP "elitehr-verify-$version"
    if (Test-Path -LiteralPath $verifyRoot) {
        Remove-Item -LiteralPath $verifyRoot -Recurse -Force
    }
    New-Item -ItemType Directory -Force -Path $verifyRoot | Out-Null
    # Python unpacks it, not tar: Git for Windows' tar misreads C:\ paths as remote hosts.
    $extractCode = 'import sys, tarfile; archive = tarfile.open(sys.argv[1]); kwargs = {''filter'': ''data''} if hasattr(tarfile, ''data_filter'') else {}; archive.extractall(sys.argv[2], **kwargs)'
    $unpacked = Invoke-Native $python @('-c', $extractCode, $archive, $verifyRoot) (Join-Path $logDir 'verify.log')
    if ($unpacked.Code -ne 0) {
        Stop-Deploy 'verify' 'could not unpack the release archive'
    }
    $verified = Invoke-Native $python @($buildScript, '--root', $verifyRoot, '--verify') (Join-Path $logDir 'verify.log')
    Remove-Item -LiteralPath $verifyRoot -Recurse -Force -ErrorAction SilentlyContinue
    if ($verified.Code -ne 0 -or (Last-Line $verified.Output).Trim() -ne $version) {
        Stop-Deploy 'verify' 'release manifest failed its integrity check'
    }
    Emit-Stage 'verify' 'ok' 'checksum and every file hash match'

    if ($DryRun) {
        Emit-Stage 'upload' 'skip' 'dry run: nothing sent to the host'
        Emit-Stage 'install' 'skip' 'dry run: host untouched'
        Write-Output ("ELITEHR_RESULT|dry-run|$version")
        Release-Lock
        exit 0
    }

    # ---------------------------------------------------------------- upload
    Emit-Stage 'upload' 'start' 'Sending the release to the E2E host'
    $sent = Invoke-Native $pscp @('-batch', '-q', '-i', $keyPath, $archive, $checksum, "root@${e2eHost}:/tmp/") (Join-Path $logDir 'upload.log')
    if ($sent.Code -ne 0) {
        Stop-Deploy 'upload' 'pscp could not copy the release to the host'
    }
    $remoteCheck = Invoke-Remote ("cd /tmp && sha256sum -c elitehr-backend-$version.tar.gz.sha256") (Join-Path $logDir 'upload.log')
    if ($remoteCheck.Code -ne 0) {
        Stop-Deploy 'upload' 'host copy fails its checksum; nothing was installed'
    }
    Emit-Stage 'upload' 'ok' 'host copy matches the checksum'

    # ---------------------------------------------------------------- install
    Emit-Stage 'install' 'start' 'Starting the reviewed update.sh on the host'
    $remoteDir = "/tmp/elitehr-$version"
    $setup = 'set -e; cd /tmp; sha256sum -c elitehr-backend-{VER}.tar.gz.sha256 >/dev/null; rm -rf /tmp/elitehr-{VER}; mkdir -p /tmp/elitehr-{VER}; tar -xzf /tmp/elitehr-backend-{VER}.tar.gz -C /tmp/elitehr-{VER}; nohup setsid bash -c ''bash /tmp/elitehr-{VER}/deploy/e2e/update.sh /tmp/elitehr-{VER}; echo $? > /tmp/elitehr-{VER}/deploy.exit'' > /tmp/elitehr-{VER}/deploy.log 2>&1 < /dev/null & echo STARTED'.Replace('{VER}', $version)
    $started = Invoke-Remote $setup (Join-Path $logDir 'install.log')
    if ($started.Code -ne 0 -or (Last-Line $started.Output) -ne 'STARTED') {
        Stop-Deploy 'install' 'host refused to start the update (see the install log)'
    }

    $deadline = (Get-Date).AddMinutes(45)
    $seen = 0
    $misses = 0
    $remoteExit = $null
    $pollTemplate = 'tail -n +{N} {LOG} 2>/dev/null; if [ -f {EXIT} ]; then echo ELITEHR_REMOTE_EXIT=$(cat {EXIT}); fi'
    $logRemote = "$remoteDir/deploy.log"
    $exitRemote = "$remoteDir/deploy.exit"

    while ($null -eq $remoteExit) {
        if ((Get-Date) -gt $deadline) {
            Stop-Deploy 'install' 'still running after 45 minutes; the host log keeps the rest'
        }
        Start-Sleep -Seconds 5
        $poll = Invoke-Remote ($pollTemplate.Replace('{N}', [string]($seen + 1)).Replace('{LOG}', $logRemote).Replace('{EXIT}', $exitRemote)) (Join-Path $logDir 'install.log')
        if ($poll.Code -ne 0) {
            $misses += 1
            if ($misses -ge 12) {
                Stop-Deploy 'install' 'lost contact with the host; the update may still finish there (deploy.log)'
            }
            continue
        }
        $misses = 0
        foreach ($line in $poll.Output) {
            if ($line -like 'ELITEHR_REMOTE_EXIT=*') {
                $remoteExit = [int]($line.Substring('ELITEHR_REMOTE_EXIT='.Length).Trim())
            } else {
                $seen += 1
                Write-Output ('  host: ' + (Clean-Text $line))
            }
        }
    }

    if ($remoteExit -eq 0) {
        Emit-Stage 'install' 'ok' 'update.sh finished and the API reports ready'
        Write-Output ("ELITEHR_RESULT|ok|$version")
        Release-Lock
        exit 0
    }
    Stop-Deploy 'install' "update.sh exited $remoteExit; it restores the previous release on failure (deploy.log on the host)"
}
catch {
    Stop-Deploy $script:currentStage $_.Exception.Message
}
finally {
    Release-Lock
}
