<#
.SYNOPSIS
  Weekly Rune benchmark: with vs without Rune, graded by hidden tests, results PR.

.DESCRIPTION
  Runs on the maintainer's PC (scheduled task RuneWeeklyEval, see
  register-weekly-eval.ps1). Uses the agent CLI that is already logged in on this
  machine (Grok CLI by default) - no model API key on GitHub or anywhere else.

  1. Fresh clone of the repo into %TEMP%\rune-weekly-eval\<stamp> (never touches
     your working checkouts).
  2. Grader self-test (no model). Stops if a task is broken.
  3. node scripts/bench.mjs --agent <agent> --runs <N>   (both arms, interleaved)
  4. Renders bench/results/latest.md; regenerates the README table only when the
     run is complete (every task, both arms, >= 3 completed runs).
  5. Commits to bench/weekly-<date>, pushes, opens a PR with gh.
  Log: -Log (default D:\Project\Rune\rune-weekly-eval.log).

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File rune-weekly-eval.ps1 -Runs 1 -Tasks 01,02 -NoPr
#>
param(
  [string]$Repo = 'Rune-kit/rune',
  [string]$Branch = 'master',
  [int]$Runs = 3,
  [string]$Agent = 'grok',
  [string]$Model = '',
  [string]$Tasks = '',
  [int]$TimeoutMin = 20,
  [string]$WorkRoot = (Join-Path $env:TEMP 'rune-weekly-eval'),
  [string]$Log = 'D:\Project\Rune\rune-weekly-eval.log',
  [string]$GitName = 'NGUYEN VIET NAM',
  [string]$GitEmail = '36666537+nhadaututtheky@users.noreply.github.com',
  [switch]$NoPr,
  [switch]$Keep
)

$ErrorActionPreference = 'Stop'
$logDir = Split-Path -Parent $Log
if ($logDir -and -not (Test-Path $logDir)) { $Log = Join-Path $env:TEMP 'rune-weekly-eval.log' }

function Write-Log([string]$msg) {
  $line = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg
  Add-Content -Path $Log -Value $line -Encoding utf8
  Write-Host $line
}

function Invoke-Native([string]$exe, [string[]]$argv, [switch]$AllowFail) {
  # Windows PowerShell turns native stderr into errors under 'Stop'; judge by exit code instead.
  $ErrorActionPreference = 'Continue'
  $out = & $exe @argv 2>&1 | ForEach-Object { "$_" }
  $code = $LASTEXITCODE
  foreach ($l in $out) { Add-Content -Path $Log -Value "    $l" -Encoding utf8 }
  if ($code -ne 0 -and -not $AllowFail) { throw "$exe $($argv -join ' ') exited $code" }
  return $code
}

# One run at a time (the scheduled task also sets MultipleInstances=IgnoreNew).
New-Item -ItemType Directory -Force -Path $WorkRoot | Out-Null
$lock = Join-Path $WorkRoot 'running.lock'
if ((Test-Path $lock) -and ((Get-Item $lock).LastWriteTime -gt (Get-Date).AddHours(-12))) {
  Write-Log 'another weekly eval is running (lock < 12h old) - skipping'
  exit 0
}
Set-Content -Path $lock -Value $PID

$exitCode = 0
try {
  $stamp = Get-Date -Format 'yyyyMMdd-HHmm'
  $date = Get-Date -Format 'yyyy-MM-dd'
  $dir = Join-Path $WorkRoot $stamp
  $clone = Join-Path $dir 'rune'
  Write-Log "=== weekly eval ${stamp}: agent=$Agent runs=$Runs tasks=$(if ($Tasks) { $Tasks } else { 'all' }) ==="

  Invoke-Native 'git' @('clone', '--quiet', '--depth', '50', '-c', 'core.autocrlf=false', '--branch', $Branch, "https://github.com/$Repo.git", $clone) | Out-Null
  Set-Location $clone
  Invoke-Native 'git' @('config', 'user.name', $GitName) | Out-Null
  Invoke-Native 'git' @('config', 'user.email', $GitEmail) | Out-Null

  Write-Log 'grader self-test'
  Invoke-Native 'node' @('scripts/eval-selftest.mjs') | Out-Null

  $out = "bench/results/$date-$Agent.json"
  $benchArgs = @('scripts/bench.mjs', '--agent', $Agent, '--runs', "$Runs", '--out', $out, '--timeout-min', "$TimeoutMin")
  if ($Model) { $benchArgs += @('--model', $Model) }
  if ($Tasks) { $benchArgs += @('--tasks', $Tasks) }
  Write-Log "bench: node $($benchArgs -join ' ')"
  Invoke-Native 'node' $benchArgs | Out-Null

  Invoke-Native 'node' @('scripts/bench-report.mjs', $out, '--out', 'bench/results/latest.md') | Out-Null
  $readmeCode = Invoke-Native 'node' @('scripts/bench-report.mjs', $out, '--readme') -AllowFail
  $full = ($readmeCode -eq 0)
  Write-Log $(if ($full) { 'full run: README table regenerated' } else { 'partial run: README left unchanged' })

  if ($NoPr) {
    Write-Log "NoPr: results kept at $clone\$out"
  } else {
    $branchName = "bench/weekly-$date-$Agent"
    Invoke-Native 'git' @('checkout', '-q', '-b', $branchName) | Out-Null
    Invoke-Native 'git' @('add', 'bench/results', 'README.md') | Out-Null
    Invoke-Native 'git' @('commit', '-q', '-m', "bench: weekly eval $date ($Agent, $Runs runs per arm)") | Out-Null
    Invoke-Native 'git' @('push', '-q', '-u', 'origin', $branchName) | Out-Null
    $body = Join-Path $dir 'pr-body.md'
    $summary = Get-Content -Raw 'bench/results/latest.md'
    $note = if ($full) { 'Full run: the README benchmark block was regenerated from these results.' } else { 'Partial run (some task/arm has fewer than 3 completed runs): README left unchanged.' }
    Set-Content -Path $body -Encoding utf8 -Value @"
Weekly with/without-Rune benchmark, run headless on the maintainer's PC by ``scripts/windows/rune-weekly-eval.ps1`` (scheduled task RuneWeeklyEval). No API key involved.

$note

$summary

Raw results: ``$out``.
"@
    Invoke-Native 'gh' @('pr', 'create', '--repo', $Repo, '--base', $Branch, '--head', $branchName, '--title', "bench: weekly eval $date ($Agent)", '--body-file', $body) | Out-Null
    Write-Log "results PR opened from $branchName"
  }
} catch {
  Write-Log "FAILED: $($_.Exception.Message)"
  $exitCode = 1
} finally {
  Set-Location $env:TEMP
  Remove-Item -Force $lock -ErrorAction SilentlyContinue
  if (-not $Keep) {
    # Keep the last 4 runs' clones for post-mortem; drop older ones.
    Get-ChildItem -Directory $WorkRoot | Sort-Object Name -Descending | Select-Object -Skip 4 |
      ForEach-Object { Remove-Item -Recurse -Force $_.FullName -ErrorAction SilentlyContinue }
  }
  Write-Log "=== done (exit $exitCode) ==="
}
exit $exitCode
