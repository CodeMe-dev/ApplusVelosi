export const CANDIDATE_FOLDER_BASE_UNC =
  '\\\\KSA-VFS-01\\Recruitment OOK\\16. HR File - New hire\\4. Mobilization';

export const JOINED_CANDIDATE_FOLDER_BASE_UNC =
  '\\\\KSA-VFS-01\\Recruitment OOK\\16. HR File - New hire\\5. Joined Candidates';

export const REJECTED_CANDIDATE_FOLDER_BASE_UNC =
  '\\\\KSA-VFS-01\\Recruitment OOK\\16. HR File - New hire\\6. Rejected Candidates';

export const CV_PIPELINE_BASE_UNC =
  '\\\\KSA-VFS-01\\Recruitment OOK\\28. CV Pipeline';

export const UNDERPROCESS_CANDIDATE_SUBFOLDERS = [
  'Assessment Report',
  'BI',
  'Contract',
  'E-learning',
  'Handbook',
  'Joining Documents',
  'Medical',
  'Offer',
  'SALT',
] as const;

export type CandidateFolderStage =
  | 'cv_pipeline'
  | 'underprocess'
  | 'newly_joined'
  | 'closed_applicant';

export const FOLDER_OPENER_PROTOCOL = 'applusfolder';

export function sanitizeFolderSegment(value: string): string {
  return value
    .trim()
    .replace(/[<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\.+$/, '')
    .trim();
}

export function sanitizeLocalFileName(fileName: string): string {
  const cleaned = fileName
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
    .replace(/^\.+/, '');
  return cleaned || 'candidate-document';
}

export function getStageFolderBaseUnc(stage: CandidateFolderStage): string {
  switch (stage) {
    case 'cv_pipeline':
      return CV_PIPELINE_BASE_UNC;
    case 'underprocess':
      return CANDIDATE_FOLDER_BASE_UNC;
    case 'newly_joined':
      return JOINED_CANDIDATE_FOLDER_BASE_UNC;
    case 'closed_applicant':
      return REJECTED_CANDIDATE_FOLDER_BASE_UNC;
  }
}

export function buildCandidateStageFolderPath(
  stage: CandidateFolderStage,
  department?: string,
  candidateName?: string
): string {
  const parts = [getStageFolderBaseUnc(stage)];
  const cleanDept = sanitizeFolderSegment(department || '');
  const cleanName = sanitizeFolderSegment(candidateName || '');
  if (cleanDept) parts.push(cleanDept);
  if (cleanName) parts.push(cleanName);
  return parts.join('\\');
}

export function buildCandidateFolderPath(department?: string, candidateName?: string): string {
  return buildCandidateStageFolderPath('underprocess', department, candidateName);
}

export function buildJoinedCandidateFolderPath(
  department?: string,
  candidateName?: string
): string {
  return buildCandidateStageFolderPath('newly_joined', department, candidateName);
}

export function buildRejectedCandidateFolderPath(
  department?: string,
  candidateName?: string
): string {
  return buildCandidateStageFolderPath('closed_applicant', department, candidateName);
}

export function buildCVPipelineFolderPath(
  department?: string,
  candidateName?: string,
  subFolder?: 'Documents'
): string {
  const parts = [CV_PIPELINE_BASE_UNC];
  const cleanDept = sanitizeFolderSegment(department || '');
  const cleanName = sanitizeFolderSegment(candidateName || '');
  if (cleanDept) parts.push(cleanDept);
  if (cleanName) parts.push(cleanName);
  if (cleanName && subFolder) parts.push(subFolder);
  return parts.join('\\');
}

export function buildCandidateFolderProtocolUrl(uncPath: string): string {
  return `${FOLDER_OPENER_PROTOCOL}://open?path=${encodeURIComponent(uncPath)}`;
}

export function buildCandidateFolderTransferProtocolUrl(params: {
  fromPath: string;
  toPath: string;
  subfolders?: readonly string[];
}): string {
  const query = new URLSearchParams();
  query.set('from', params.fromPath);
  query.set('to', params.toPath);
  if (params.subfolders && params.subfolders.length > 0) {
    query.set('subs', params.subfolders.join('|'));
  }
  return `${FOLDER_OPENER_PROTOCOL}://transfer?${query.toString()}`;
}

/**
 * One-time per-user (HKCU, no admin rights required) Windows PowerShell command.
 * Registers the `applusfolder://` protocol handler that strictly operates on paths under
 * `\\KSA-VFS-01\Recruitment OOK\`:
 * - `open?path=...`: opens the candidate folder (or its nearest existing parent) in Explorer
 * - `transfer?from=...&to=...&subs=...`: creates destination Dept/Candidate folders, transfers
 *   all files/subfolders from `from` to `to`, creates required subfolders, and opens `to`.
 */
export const WINDOWS_FOLDER_OPENER_SETUP_COMMAND =
  `$ps1=Join-Path $env:LOCALAPPDATA 'ApplusFolderOpener.ps1';` +
  `$code='param([string]$u);function SafeP([string]$s){if([string]::IsNullOrWhiteSpace($s)){return $null};$c=$s.TrimEnd(''/'',''\\'');if($c.StartsWith(''\\KSA-VFS-01\Recruitment OOK\'',[StringComparison]::OrdinalIgnoreCase) -and $c -notmatch ''["\r\n]'' -and -not $c.Contains(''..'')){return $c};return $null};if($u -match ''^applusfolder://transfer\?(.+)$''){$qs=@{};foreach($kv in ($Matches[1] -split ''&'')){$p=$kv -split ''='',2;if($p.Count -eq 2){$qs[$p[0]]=[Uri]::UnescapeDataString($p[1].Replace(''+'','' ''))}};$from=SafeP $qs[''from''];$to=SafeP $qs[''to''];if($to){if(-not (Test-Path -LiteralPath $to)){New-Item -ItemType Directory -Path $to -Force | Out-Null};if($from -and ($from -ne $to) -and (Test-Path -LiteralPath $from)){Get-ChildItem -LiteralPath $from -Force | ForEach-Object { Move-Item -LiteralPath $_.FullName -Destination $to -Force -ErrorAction SilentlyContinue };if(-not (Get-ChildItem -LiteralPath $from -Force | Select-Object -First 1)){Remove-Item -LiteralPath $from -Force -ErrorAction SilentlyContinue}};if($qs[''subs'']){foreach($sf in ($qs[''subs''] -split ''\|'')){$clean=$sf.Trim();if($clean -and $clean -notmatch ''[\\/:*?"<>|]''){$sp=Join-Path $to $clean;if(-not (Test-Path -LiteralPath $sp)){New-Item -ItemType Directory -Path $sp -Force | Out-Null}}}};Start-Process explorer.exe -ArgumentList (''"''+$to+''"'')}}elseif($u -match ''path=([^&]+)''){$p=SafeP ([Uri]::UnescapeDataString($Matches[1].Replace(''+'','' '')));if($p){if(Test-Path -LiteralPath $p){Start-Process explorer.exe -ArgumentList (''"''+$p+''"'')}elseif(Test-Path -LiteralPath (Split-Path $p -Parent)){Start-Process explorer.exe -ArgumentList (''"''+(Split-Path $p -Parent)+''"'')}}}';` +
  `Set-Content -LiteralPath $ps1 -Value $code -Encoding UTF8;` +
  `New-Item -Path 'HKCU:\\Software\\Classes\\applusfolder\\shell\\open\\command' -Force | Out-Null;` +
  `Set-ItemProperty -Path 'HKCU:\\Software\\Classes\\applusfolder' -Name '(Default)' -Value 'URL:Applus Folder Opener';` +
  `Set-ItemProperty -Path 'HKCU:\\Software\\Classes\\applusfolder' -Name 'URL Protocol' -Value '';` +
  `Set-ItemProperty -Path 'HKCU:\\Software\\Classes\\applusfolder\\shell\\open\\command' -Name '(Default)' -Value ('powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $ps1 + '" "%1"');` +
  `Write-Host '1-Click File Explorer Folder Opener & Transfer installed! Now click Open/Transfer in Chrome/Edge.' -ForegroundColor Green`;

