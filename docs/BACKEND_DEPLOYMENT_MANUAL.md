# Backend deployment manual

This runbook covers the Windows workstation and the existing Linux V2 backend. Run workstation commands from the repository root in PowerShell 7. Run Linux commands only in an SSH session on the configured backend host.

## How a backend deployment works

1. Identify the running release through `/opt/elitehr/current` and check `/api/ready`.
2. Build a versioned backend archive with a SHA-256 checksum and a manifest containing a hash for each source file.
3. Extract a local copy, verify every file, and run the relevant tests against that copy.
4. Upload the archive and checksum over SSH, then verify them again on Linux.
5. Install dependencies into a new release directory and run the database, storage, configuration and scanner preflight.
6. Create an encrypted database, uploaded-file and configuration backup. The backup procedure pauses active application services and verifies authenticated decryption.
7. Stop active application services, point `/opt/elitehr/current` at the new release, and restart those services.
8. Verify API readiness, the active release, service status and the working directory of each running service.

The previous release directory stays available for code rollback. Existing configuration and application data live outside the release directory. Backend source archives contain application source, migrations, deployment files and production requirements.

## Prerequisites

- The repository has `backend/.venv-v2/Scripts/python.exe` and its test dependencies.
- PuTTY supplies `plink.exe` and `pscp.exe` under `C:/Program Files/PuTTY`.
- `backend/secrets/e2e-local-launch.json` contains the existing server address and private-key path. The key must exist and SSH authentication must work.
- The Linux host has `/etc/elitehr/migration-verified.json`, the systemd service units and the configured backup procedure.
- Review the intended source changes and use a unique release version.

Keep credentials, private-key contents, environment files, uploaded documents and database dumps out of source archives and Git.

## Standard deployment helper

The existing workstation helper packages the entire current `backend` directory, including uncommitted backend source edits. Review the scope before running it.

```powershell
git status --short
git diff -- backend
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/deploy_backend.ps1
```

The helper runs preflight, the backend test suite, packaging, checksum/manifest verification, upload and installation. It prints a release ID and stage progress. Logs are written under `artifacts/backend/deploy-logs/<release>/`.

To exercise packaging locally, use the dry-run mode.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/deploy_backend.ps1 -DryRun
```

The helper launches the host installation detached and polls its log. If the workstation disconnects, inspect the remote log and exit-code file before starting another deployment.

The current helper uses PuTTY's default transfer mode. This host has previously closed that transfer with an unexpected EOF. The targeted deployment below uses `pscp -scp`. A transfer failure requires checking the active release and remote staging state before retrying.

## Targeted deployment used for the HR report update

Release `20261208-hr-basic-reports-01` starts from live release `20261208-view-as-backend-01`. It changes five runtime files.

```text
app/api/reporting.py
app/services/assessment_flow.py
app/services/report_content.py
app/services/report_normalize.py
app/services/reporting.py
```

The process retrieves only manifest-listed source files from the live release and verifies their hashes. It then applies the reviewed report patch to that source. This keeps the package aligned with the currently deployed release.

The exact local preparation and deployment files for this run are under `.tmp/hr-reports-backend-20261208/`. This is temporary operational evidence. The final archive and checksum are under `artifacts/backend/`.

### Build and verify

After preparing the reviewed source directory, build the archive.

```powershell
.\backend\.venv-v2\Scripts\python.exe -B backend/deploy/build_release.py `
  --root .tmp/hr-reports-backend-20261208/source `
  --version 20261208-hr-basic-reports-01

Get-FileHash artifacts/backend/elitehr-backend-20261208-hr-basic-reports-01.tar.gz -Algorithm SHA256
Get-Content artifacts/backend/elitehr-backend-20261208-hr-basic-reports-01.tar.gz.sha256
```

Extract into a fresh directory and verify it before adding test files. The manifest verifier deliberately rejects unexpected files.

```powershell
New-Item -ItemType Directory .tmp/hr-reports-backend-20261208/verified
tar.exe -xzf artifacts/backend/elitehr-backend-20261208-hr-basic-reports-01.tar.gz `
  -C .tmp/hr-reports-backend-20261208/verified
.\backend\.venv-v2\Scripts\python.exe -B `
  .tmp/hr-reports-backend-20261208/verified/deploy/build_release.py `
  --root .tmp/hr-reports-backend-20261208/verified --verify
```

Compare the old and new manifests and require the five-file list above. Copy the test directory and pytest configuration into the extracted copy only after verification. Run its tests with the workstation virtual environment from that extracted directory.

```powershell
$testPython = (Resolve-Path backend/.venv-v2/Scripts/python.exe).Path
Copy-Item backend/tests .tmp/hr-reports-backend-20261208/verified/tests -Recurse
Copy-Item backend/pytest.ini .tmp/hr-reports-backend-20261208/verified/pytest.ini
Push-Location .tmp/hr-reports-backend-20261208/verified
& $testPython -B -m pytest tests/test_hr_report_compatibility.py `
  tests/test_reporting_module.py tests/test_assessment_flow.py `
  tests/test_report_backfill.py -q -p no:cacheprovider
Pop-Location
```

Use fresh staging paths and a new version for each future deployment. This run's directories already exist after execution.

### Upload and install

Read the saved SSH profile without printing its values. Create a private remote staging directory using `mktemp -d`. Upload the archive, `.sha256` file and reviewed `deploy.sh` with `pscp -scp -batch -q -i <key-path>`.

The reviewed wrapper verifies the expected previous release, obtains `/run/lock/elitehr-backend-update.lock`, checks the uploaded archive, verifies the manifest and exact changed-file list, imports the Linux application and smoke-tests HR/Basic presentation. It then invokes the established updater.

```bash
bash "$source_dir/deploy/e2e/update.sh" "$source_dir"
```

Launch that wrapper detached with output redirected to a private `deploy.log`, and record its exit code in `deploy.exit`. Poll the log until the exit code is present. Exit code zero is followed by independent service and API verification.

The upload and launch commands for a prepared, reviewed package follow. Run them once for a new version. The release-specific wrapper checks its expected previous release and refuses an already-installed target.

```powershell
$ErrorActionPreference = 'Stop'
$profile = Get-Content backend/secrets/e2e-local-launch.json -Raw | ConvertFrom-Json
if ($profile.server -notmatch '^[A-Za-z0-9.-]+$') { throw 'Invalid saved host' }
$plink = Join-Path $env:ProgramFiles 'PuTTY/plink.exe'
$pscp = Join-Path $env:ProgramFiles 'PuTTY/pscp.exe'
$login = 'root@' + $profile.server
$archive = (Resolve-Path artifacts/backend/elitehr-backend-20261208-hr-basic-reports-01.tar.gz).Path
$wrapper = (Resolve-Path .tmp/hr-reports-backend-20261208/deploy.sh).Path
$stage = (& $plink -batch -ssh -T -i $profile.privateKeyPath $login `
  'umask 077; mktemp -d /var/tmp/elitehr-hr-reports-20261208.XXXXXXXX' | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or $stage -notmatch '^/var/tmp/elitehr-hr-reports-20261208\.[A-Za-z0-9]{8}$') {
  throw 'Remote staging failed'
}
& $pscp -scp -batch -q -i $profile.privateKeyPath $archive ($archive + '.sha256') `
  $wrapper ('{0}:{1}/' -f $login, $stage)
if ($LASTEXITCODE -ne 0) { throw 'Upload failed' }
$launch = 'set -eu; bash -n {0}/deploy.sh; nohup setsid bash -c ''bash {0}/deploy.sh; rc=$?; echo "$rc" > {0}/deploy.exit; exit "$rc"'' > {0}/deploy.log 2>&1 < /dev/null & echo DEPLOY_STARTED'
& $plink -batch -ssh -T -i $profile.privateKeyPath $login ($launch -f $stage)
if ($LASTEXITCODE -ne 0) { throw 'Remote launch failed' }
```

Check progress through the same SSH connection. Repeat this read-only command until `DEPLOY_EXIT=0` appears. A nonzero exit requires inspecting the log and the active release.

```powershell
$poll = 'tail -n 24 {0}/deploy.log; if test -f {0}/deploy.exit; then printf "DEPLOY_EXIT="; cat {0}/deploy.exit; fi'
& $plink -batch -ssh -T -i $profile.privateKeyPath $login ($poll -f $stage)
```

## Verify the backend

Run on Linux after installation.

```bash
readlink -f /opt/elitehr/current
curl --fail --silent --show-error http://127.0.0.1:8002/api/ready
systemctl is-active elitehr@api elitehr@resume elitehr@assessment elitehr@recruitment
```

Readiness should report `ready` with PostgreSQL, storage and scanner all `ok`. Each service that was active before deployment should be active afterward and running from the new release directory.

```bash
for role in api resume assessment recruitment; do
  unit="elitehr@$role.service"
  pid=$(systemctl show --property=MainPID --value "$unit")
  printf '%s ' "$unit"
  readlink -f "/proc/$pid/cwd"
done
```

For this release, the deployment also checks the Linux report parser with synthetic HR and Basic results. A real candidate submission requires its own end-to-end verification after the matching frontend is deployed.

## Rollback

The standard updater attempts to restore the previous release if readiness fails. The reviewed wrapper additionally checks and restarts services whose working directory still points at the failed release.

For an operator-controlled rollback of this specific release, obtain the deployment lock, stop the services that are currently active, switch the symlink and start those same services. Run this as root on Linux.

```bash
set -Eeuo pipefail
exec 9>/run/lock/elitehr-backend-update.lock
flock -n 9
previous=/opt/elitehr/releases/20261208-view-as-backend-01
test -d "$previous"
active=()
for role in api resume assessment recruitment scheduler; do
  unit="elitehr@$role.service"
  if systemctl is-active --quiet "$unit"; then active+=("$unit"); fi
done
if ((${#active[@]})); then systemctl stop "${active[@]}"; fi
ln -sfn "$previous" /opt/elitehr/current
if ((${#active[@]})); then systemctl start "${active[@]}"; fi
curl --fail --silent --show-error --retry 10 --retry-delay 1 --retry-connrefused \
  http://127.0.0.1:8002/api/ready
```

Code rollback restores application code. Database restoration is a separate operation that must account for writes made after the backup. This report update requires no database migration.

## Time required

For a prepared targeted release on this host, allow approximately 3–10 minutes for review, packaging, scoped tests, upload, backup, installation and verification. A full backend test suite or dependency downloads can extend the standard-helper workflow to 10–30 minutes or longer. These are planning estimates, and network or package-registry delays can increase them.

The backend continues serving while local tests, packaging, upload and dependency installation run. The backup pauses active application services, and the code switch includes another service restart. Those are the interruption windows. Total deployment time and user-visible interruption are different measurements.

### Observed deployment on December 8, 2026

All times below are IST.

| Measurement | Observed result |
| --- | --- |
| Work started | 19:48:27 |
| Remote deployment wrapper started | 19:53:49 |
| Remote deployment completed | 19:54:07 |
| Independent verification completed | 19:55:52 |
| Preparation, exact-package tests, deployment and verification | Approximately 7 minutes 25 seconds |
| Remote installation, backup, switch and wrapper checks | Approximately 18 seconds |
| Exact-package tests | 75 passed, pytest runtime approximately 6 seconds |
| Production readiness | PostgreSQL, storage and scanner all `ok` |
| Active service checks | API, resume, assessment and recruitment active in the new release |

The remote 18-second measurement includes dependency setup, preflight, backup, switching and checks. User-visible interruption was not instrumented separately.

Backup `elitehr-postgres-20261208T142400Z.enc` was encrypted and passed authenticated decryption verification. A fresh PostgreSQL restore exercise remains unverified for this run.

The deployed parser passed HR, Basic, camelCase-envelope and unavailable-evaluation smoke checks as the unprivileged `elitehr` service account. The matching frontend release is required to display the new HR sections in the browser.

### Observed deployment on December 9, 2026 (interview email templates)

Release `20261209-interview-templates-01` replaced `20261209-password-recovery-01`. It was built from the full working `backend/` tree: 49 changed manifest entries (48 changed files plus the new `app/services/interview_templates.py`), none removed. Before packaging, every file changed by the two previous targeted releases was compared with the local copy; the only differences were reworded user-facing messages, so no live change was lost.

- The server installs **only** `requirements-production.txt`. A new runtime dependency must be pinned there as well as in `requirements.txt` (here `nh3==0.3.8`; it was missing at first and would have stopped the API from starting). `scripts/prepare_oracle_lock.py` now lists `nh3` as a root.
- A wrapper check that imports `app.main` must run with the **new** release's environment after installation; the previous environment does not have new dependencies.
- Package tests need `MONGODB_DATABASE=primehire_admin_v2`, which a bare extracted copy does not get from a local `.env`; without it Candidate Management returns 404 and one authorization-matrix row fails.

| Measurement | Observed result |
| --- | --- |
| Upload completed | 23:58:31 IST |
| Remote deployment completed | 23:58:57 IST (about 26 seconds including install, backup and switch) |
| Exact-package tests | 1,365 passed |
| Backup | `elitehr-postgres-20261209T182841Z.enc`, encrypted, authenticated decryption verified; restore not exercised |
| Production readiness | PostgreSQL, storage and scanner all `ok` |
| Active services | API, resume, assessment and recruitment active from the new release; `nh3` 0.3.8 installed |
| Release smoke checks | Template routes present, sanitizer strips script/event/`javascript:` content, preset renders, presets reject unauthenticated requests (401) |

Code rollback target: `/opt/elitehr/releases/20261209-password-recovery-01` (use the rollback steps above with that path).

### Observed deployment on December 17, 2026 (Custom Assessment Creator and sender name)

Release `20261217-custom-assessments-01` replaced `20261210-ist-everywhere-01` with 9 changed or new files. Package tests: 1,368 passed. Upload, install, backup, switch and checks finished by 17:46:32 IST; readiness was `ok` for PostgreSQL, storage and scanner.

- `EMAIL_FROM_NAME` in `/etc/elitehr/backend.env` overrides the code default. It was changed from "PrimeHire Careers" to "Elite HR" in the same run. The earlier file is kept as `/etc/elitehr/backend-before-sender-name-<timestamp>.env`.
- Backup `elitehr-postgres-20261217T121623Z.enc`: authenticated decryption verified; restore not exercised.
- Code rollback target: `/opt/elitehr/releases/20261210-ist-everywhere-01`. Restore the saved environment file too if the old sender name is wanted.

### Observed deployment on December 18, 2026 (PrimeHire IST clock times)

Release `20261218-ist-provider-times-01` replaced `20261217-custom-assessments-01` with 2 changed files
(`app/services/interview_window.py`, `app/services/assessment_management.py`); no migration, environment or
dependency change. Source was rebuilt from the live release and checked file by file against its manifest.
See INTERVIEW_WINDOW_INVESTIGATION.md for the cause.

- Package tests: 2,358 passed. The 20 failures/errors are repository-only checks (`test_repository_hygiene`,
  release-builder tests) that need the git checkout and `scripts/`; `test_local_mail_mode` was excluded for the same reason.
- Launched 19:59:18 IST; finished with `DEPLOY_EXIT=0` and was verified by 20:00:07 IST. Readiness `ok` for
  PostgreSQL, storage and scanner; API, resume, assessment and recruitment active from the new release.
  The wrapper confirmed, as the service account, that 23:59 IST is sent as `2026-12-18T23:59:00.000+00:00`.
- Backup `elitehr-postgres-20261218T142928Z.enc`: authenticated decryption verified; restore not exercised.
- Code rollback target: `/opt/elitehr/releases/20261217-custom-assessments-01`.

### Observed deployment on December 19, 2026 (custom assessment status and reports)

Release `20261219-custom-reports-01` replaced `20261218-ist-provider-times-01` with 9 changed or new files from
commit `845d2c4`, rebuilt from the live release and checked file by file against its manifest. It adds the
`custom_report_sync` job to the `assessment` worker lane (`deploy/runtime.py`) and migration
`014_custom_assessment_reports_v2`, which runs at API startup. See CUSTOM_ASSESSMENTS.md.

- Package tests (custom assessments, reports, authorization matrix, interview window, workers): 1,309 passed.
  The full workstation suite: 2,392 passed; the 21 failures are the job-description and readiness tests that
  already failed before this change. Coverage 82.6%.
- Launched 09:54:23 IST; `DEPLOY_EXIT=0`. Readiness `ok` for PostgreSQL, storage and scanner; API, resume,
  assessment and recruitment active from the new release. The wrapper confirmed the new routes and sync job as
  the service account and that unauthenticated requests are rejected. Migration 014 and its four indexes exist.
- Backup `elitehr-postgres-20261219T042432Z.enc`: authenticated decryption verified; restore not exercised.
- The frontend went out through Cloudflare Pages (`elite-hr-v2`, production branch `v2`) as deployment `e4824201`
  from the same commit, a few minutes before the backend. Deploy the backend first next time when the
  frontend depends on new API routes.
- Code rollback target: `/opt/elitehr/releases/20261218-ist-provider-times-01`.

### Observed deployment on December 21, 2026 (custom assessment candidate dates)

Release `20261221-custom-dates-01` replaced `20261219-custom-reports-01` with 5 changed or new files from commit
`3ff0bf0`. No migration, environment variable or worker lane change. See CUSTOM_ASSESSMENTS.md.

- Full workstation suite in five parallel parts, coverage 83%: the 21 known job-description and readiness failures,
  plus two timing failures while the workstation slept, which passed when re-run. Frontend: 463 passed.
- Launched 19:38:21 IST; `DEPLOY_EXIT=0`. Readiness `ok`; API, resume, assessment and recruitment active from the
  new release. The new routes exist and reject unauthenticated requests.
- Backup `elitehr-postgres-20261221T140833Z.enc`: authenticated decryption verified; restore not exercised.
- Backend deployed first; the frontend followed through Cloudflare Pages from the `v2` push.
- Code rollback target: `/opt/elitehr/releases/20261219-custom-reports-01`.
