<#
.SYNOPSIS
  Register (or update) the weekly Rune benchmark as a Windows scheduled task.

.DESCRIPTION
  Same shape as RuneAutoSync (sync-rune.ps1): hidden PowerShell, current user,
  interactive logon, limited rights. Points at the runner inside your synced
  Free checkout, so merged changes to the runner are picked up automatically.
  -StartWhenAvailable: if the PC was off at the scheduled time, it runs at the
  next logon. Re-run this script to change the schedule; -Unregister removes it.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File register-weekly-eval.ps1
  powershell -NoProfile -ExecutionPolicy Bypass -File register-weekly-eval.ps1 -Day Saturday -At 22:00 -Runs 3
#>
param(
  [string]$TaskName = 'RuneWeeklyEval',
  [ValidateSet('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday')]
  [string]$Day = 'Sunday',
  [string]$At = '02:00',
  [int]$Runs = 3,
  [string]$Agent = 'grok',
  [string]$Script = 'D:\Project\Rune\Free\scripts\windows\rune-weekly-eval.ps1',
  [switch]$Unregister
)

$ErrorActionPreference = 'Stop'
if ($Unregister) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
  Write-Host "Removed scheduled task $TaskName"
  exit 0
}
if (-not (Test-Path $Script)) { throw "Runner not found: $Script (pull the Free repo first)" }

$argLine = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$Script`" -Runs $Runs -Agent $Agent"
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $argLine
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek $Day -At $At
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Hours 10) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
  -Description 'Weekly Rune benchmark (with vs without Rune, hidden-test graded) via the logged-in agent CLI; opens a results PR.' -Force | Out-Null
$info = Get-ScheduledTaskInfo -TaskName $TaskName
Write-Host "Registered $TaskName : every $Day at $At (next run $($info.NextRunTime)), runs=$Runs agent=$Agent"
