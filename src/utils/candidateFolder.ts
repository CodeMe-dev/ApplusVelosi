export const CANDIDATE_FOLDER_BASE_UNC =
  '\\\\KSA-VFS-01\\Recruitment OOK\\16. HR File - New hire\\4. Mobilization';

export const JOINED_CANDIDATE_FOLDER_BASE_UNC =
  '\\\\KSA-VFS-01\\Recruitment OOK\\16. HR File - New hire\\5. Joined Candidates';

export const REJECTED_CANDIDATE_FOLDER_BASE_UNC =
  '\\\\KSA-VFS-01\\Recruitment OOK\\16. HR File - New hire\\6. Rejected Candidates';

export const CV_PIPELINE_FOLDER_NAME = 'CV Pipeline';

export const CV_PIPELINE_DOCS_ROOT_ENV =
  '%USERPROFILE%\\ApplusGlobal\\Recruitment Team - Documents';

export const CV_PIPELINE_BASE_UNC =
  '%USERPROFILE%\\ApplusGlobal\\Recruitment Team - Documents\\CV Pipeline';

export const CV_PIPELINE_SHAREPOINT_ROOT_URL =
  'https://applusglobal.sharepoint.com/teams/RecruitmentTeam416/Documentos%20compartidos/Forms/AllItems.aspx?id=%2Fteams%2FRecruitmentTeam416%2FDocumentos%20compartidos';

export function buildCVPipelineSharePointUrl(
  department?: string,
  candidateName?: string
): string {
  const baseServerPath = '/teams/RecruitmentTeam416/Documentos compartidos';
  const segments = [baseServerPath, CV_PIPELINE_FOLDER_NAME];
  const cleanDept = sanitizeFolderSegment(department || '');
  const cleanName = sanitizeFolderSegment(candidateName || '');
  if (cleanDept) segments.push(cleanDept);
  if (cleanName) segments.push(cleanName);
  const fullId = segments.join('/');
  return `https://applusglobal.sharepoint.com/teams/RecruitmentTeam416/Documentos%20compartidos/Forms/AllItems.aspx?id=${encodeURIComponent(fullId)}`;
}

function psSingleQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Generates a safe per-user PowerShell command (no hardcoded username) that moves
 * downloaded candidate resume/document files from `%USERPROFILE%\Downloads` into
 * `%USERPROFILE%\ApplusGlobal\Recruitment Team - Documents\CV Pipeline\<Department>\<Candidate>`
 * (auto-creating `CV Pipeline` and subfolders if missing, once the SharePoint library is synced).
 */
export function buildMoveDownloadsToCVPipelineCommand(
  entries: Array<{
    department?: string;
    candidateName?: string;
    fileName: string;
    role?: 'resume' | 'document';
  }>
): string {
  const safeEntries = entries
    .map((e) => ({
      dept: sanitizeFolderSegment(e.department || '').replace(/\.\./g, ''),
      cand: sanitizeFolderSegment(e.candidateName || '').replace(/\.\./g, ''),
      file: sanitizeLocalFileName(e.fileName).replace(/\.\./g, ''),
      sub: e.role === 'document' ? 'Documents' : '',
    }))
    .filter((e) => Boolean(e.file));

  if (safeEntries.length === 0) return '';

  const itemLiterals = safeEntries
    .map(
      (e) =>
        `@{d=${psSingleQuote(e.dept)};c=${psSingleQuote(e.cand)};f=${psSingleQuote(e.file)};s=${psSingleQuote(e.sub)}}`
    )
    .join(',');

  return (
    String.raw`$root=Join-Path $env:USERPROFILE 'ApplusGlobal\Recruitment Team - Documents';` +
    String.raw`if(-not (Test-Path -LiteralPath $root)){Write-Host ('OneDrive SharePoint sync folder not found: '+$root+'. Open SharePoint and click Sync first.') -ForegroundColor Red;return};` +
    String.raw`$cv=Join-Path $root 'CV Pipeline';` +
    String.raw`if(-not (Test-Path -LiteralPath $cv)){New-Item -ItemType Directory -Path $cv -Force | Out-Null};` +
    String.raw`$dl=Join-Path $env:USERPROFILE 'Downloads';` +
    String.raw`$moved=0;$last=$cv;` +
    String.raw`$items=@(` +
    itemLiterals +
    String.raw`);` +
    String.raw`foreach($it in $items){$t=$cv;if($it.d){$t=Join-Path $t $it.d};if($it.c){$t=Join-Path $t $it.c};if($it.s){$t=Join-Path $t $it.s};if(-not (Test-Path -LiteralPath $t)){New-Item -ItemType Directory -Path $t -Force | Out-Null};$src=Join-Path $dl $it.f;if(Test-Path -LiteralPath $src){Move-Item -LiteralPath $src -Destination (Join-Path $t $it.f) -Force;$moved++;$last=$t}else{Write-Host ('Not found in Downloads: '+$it.f) -ForegroundColor Yellow}};` +
    String.raw`Write-Host ('Moved '+$moved+' file(s) to CV Pipeline (syncing to SharePoint).') -ForegroundColor Green;` +
    String.raw`Start-Process -FilePath 'explorer.exe' -ArgumentList ('"'+$last+'"')`
  );
}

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
 * Registers the `applusfolder://` protocol handler that dynamically resolves
 * `%USERPROFILE%` (no hardcoded username) and strictly operates on paths under:
 * - `%USERPROFILE%\ApplusGlobal\Recruitment Team - Documents\CV Pipeline`
 * - `\\KSA-VFS-01\Recruitment OOK\`
 *
 * Behavior:
 * - `open?path=...`: if under CV Pipeline and missing, creates `CV Pipeline` (and
 *   Department/Candidate subfolders) automatically before opening in Explorer.
 * - `transfer?from=...&to=...&subs=...`: creates destination Dept/Candidate folders,
 *   transfers all files/subfolders from `from` to `to`, creates required subfolders,
 *   and opens `to`.
 */
export const WINDOWS_FOLDER_OPENER_SETUP_COMMAND =
  String.raw`$ps1=Join-Path $env:LOCALAPPDATA 'ApplusFolderOpener.ps1';` +
  String.raw`$code='param([string]$u);$docsRoot=Join-Path $env:USERPROFILE ''ApplusGlobal\Recruitment Team - Documents'';$cvRoot=Join-Path $docsRoot ''CV Pipeline'';function Pop([string]$m){try{(New-Object -ComObject WScript.Shell).Popup($m,0,''Applus Folder Opener'',48)|Out-Null}catch{}};function Dec([string]$s){$r=$s.Replace(''+'','' '');for($i=0;$i -lt 2;$i++){$n=[Uri]::UnescapeDataString($r);if($n -eq $r){break};$r=$n};return $r};function IsCv([string]$p){return ($p.Equals($cvRoot,[StringComparison]::OrdinalIgnoreCase) -or $p.StartsWith($cvRoot+''\'',[StringComparison]::OrdinalIgnoreCase))};function SafeP([string]$s){if([string]::IsNullOrWhiteSpace($s)){return $null};$x=[Environment]::ExpandEnvironmentVariables($s);$c=$x.TrimEnd(''/'',''\'');$okOok=($c.Equals(''\\KSA-VFS-01\Recruitment OOK'',[StringComparison]::OrdinalIgnoreCase) -or $c.StartsWith(''\\KSA-VFS-01\Recruitment OOK\'',[StringComparison]::OrdinalIgnoreCase));$okCv=(IsCv $c);if(($okOok -or $okCv) -and $c -notmatch ''["\r\n]'' -and -not $c.Contains(''..'')){return $c};return $null};try{if($u -match ''^applusfolder://transfer\?(.+)$''){$qs=@{};foreach($kv in ($Matches[1] -split ''&'')){$p=$kv -split ''='',2;if($p.Count -eq 2){$qs[$p[0]]=Dec $p[1]}};$from=SafeP $qs[''from''];$to=SafeP $qs[''to''];if(-not $to){Pop(''Blocked or invalid destination path: ''+$qs[''to'']);exit 1};if(-not (Test-Path -LiteralPath $to)){New-Item -ItemType Directory -Path $to -Force | Out-Null};if($from -and ($from -ne $to) -and (Test-Path -LiteralPath $from)){Get-ChildItem -LiteralPath $from -Force | ForEach-Object { Move-Item -LiteralPath $_.FullName -Destination $to -Force -ErrorAction SilentlyContinue };if(-not (Get-ChildItem -LiteralPath $from -Force | Select-Object -First 1)){Remove-Item -LiteralPath $from -Force -ErrorAction SilentlyContinue}};if($qs[''subs'']){foreach($sf in ($qs[''subs''] -split ''\|'')){$clean=$sf.Trim();if($clean -and $clean -notmatch ''[\\/:*?"<>|]''){$sp=Join-Path $to $clean;if(-not (Test-Path -LiteralPath $sp)){New-Item -ItemType Directory -Path $sp -Force | Out-Null}}}};Start-Process -FilePath ''explorer.exe'' -ArgumentList (''"''+$to+''"'')}elseif($u -match ''path=([^&]+)''){$raw=Dec $Matches[1];$p=SafeP $raw;if(-not $p){Pop(''Path not allowed or invalid: ''+$raw);exit 1};if((IsCv $p) -and -not (Test-Path -LiteralPath $docsRoot)){Pop(''OneDrive SharePoint sync folder not found: ''+$docsRoot+''. Open SharePoint (RecruitmentTeam416) and click Sync first.'');exit 1};if((IsCv $p) -and -not (Test-Path -LiteralPath $p)){New-Item -ItemType Directory -Path $p -Force | Out-Null};if(Test-Path -LiteralPath $p){Start-Process -FilePath ''explorer.exe'' -ArgumentList (''"''+$p+''"'')}elseif(Test-Path -LiteralPath (Split-Path $p -Parent)){Start-Process -FilePath ''explorer.exe'' -ArgumentList (''"''+(Split-Path $p -Parent)+''"'')}else{Pop(''Folder not found and could not be reached: ''+$p)}}}catch{Pop(''Could not open folder: ''+$_.Exception.Message)}';` +
  String.raw`Set-Content -LiteralPath $ps1 -Value $code -Encoding UTF8;` +
  String.raw`New-Item -Path 'HKCU:\Software\Classes\applusfolder\shell\open\command' -Force | Out-Null;` +
  String.raw`Set-ItemProperty -Path 'HKCU:\Software\Classes\applusfolder' -Name '(Default)' -Value 'URL:Applus Folder Opener';` +
  String.raw`Set-ItemProperty -Path 'HKCU:\Software\Classes\applusfolder' -Name 'URL Protocol' -Value '';` +
  String.raw`Set-ItemProperty -Path 'HKCU:\Software\Classes\applusfolder\shell\open\command' -Name '(Default)' -Value ('powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $ps1 + '" "%1"');` +
  String.raw`$docsRoot=Join-Path $env:USERPROFILE 'ApplusGlobal\Recruitment Team - Documents';` +
  String.raw`if(Test-Path -LiteralPath $docsRoot){$cvBase=Join-Path $docsRoot 'CV Pipeline';if(-not (Test-Path -LiteralPath $cvBase)){New-Item -ItemType Directory -Path $cvBase -Force | Out-Null};Write-Host ('Installed! CV Pipeline ready at: ' + $cvBase) -ForegroundColor Green}else{Write-Host ('Installed! Note: Click Sync in SharePoint first so ' + $docsRoot + ' exists on this PC.') -ForegroundColor Yellow}`;

