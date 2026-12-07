export const CANDIDATE_FOLDER_BASE_UNC =
  '\\\\KSA-VFS-01\\Recruitment OOK\\16. HR File - New hire\\4. Mobilization';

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

export function buildCandidateFolderPath(department?: string, candidateName?: string): string {
  const parts = [CANDIDATE_FOLDER_BASE_UNC];
  const cleanDept = sanitizeFolderSegment(department || '');
  const cleanName = sanitizeFolderSegment(candidateName || '');
  if (cleanDept) parts.push(cleanDept);
  if (cleanName) parts.push(cleanName);
  return parts.join('\\');
}

export function buildCandidateFolderProtocolUrl(uncPath: string): string {
  return `${FOLDER_OPENER_PROTOCOL}://open?path=${encodeURIComponent(uncPath)}`;
}

/**
 * One-time per-user (HKCU, no admin rights required) Windows PowerShell command.
 * Registers the `applusfolder://` protocol handler that opens strictly paths under
 * `\\KSA-VFS-01\Recruitment OOK\` directly in Windows File Explorer.
 */
export const WINDOWS_FOLDER_OPENER_SETUP_COMMAND =
  `$ps1=Join-Path $env:LOCALAPPDATA 'ApplusFolderOpener.ps1';` +
  `$code='param([string]$u);if($u -match ''path=([^&]+)''){$p=[Uri]::UnescapeDataString($Matches[1]).TrimEnd(''/'');if($p.StartsWith(''\\KSA-VFS-01\Recruitment OOK\'',[StringComparison]::OrdinalIgnoreCase) -and $p -notmatch ''["\r\n]'' -and -not $p.Contains(''..'')){if(Test-Path -LiteralPath $p){Start-Process explorer.exe -ArgumentList (''"''+$p+''"'')}elseif(Test-Path -LiteralPath (Split-Path $p -Parent)){Start-Process explorer.exe -ArgumentList (''"''+(Split-Path $p -Parent)+''"'')}}}';` +
  `Set-Content -LiteralPath $ps1 -Value $code -Encoding UTF8;` +
  `New-Item -Path 'HKCU:\\Software\\Classes\\applusfolder\\shell\\open\\command' -Force | Out-Null;` +
  `Set-ItemProperty -Path 'HKCU:\\Software\\Classes\\applusfolder' -Name '(Default)' -Value 'URL:Applus Folder Opener';` +
  `Set-ItemProperty -Path 'HKCU:\\Software\\Classes\\applusfolder' -Name 'URL Protocol' -Value '';` +
  `Set-ItemProperty -Path 'HKCU:\\Software\\Classes\\applusfolder\\shell\\open\\command' -Name '(Default)' -Value ('powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $ps1 + '" "%1"');` +
  `Write-Host '1-Click File Explorer Folder Opener installed! Now click Folder in Chrome/Edge.' -ForegroundColor Green`;
