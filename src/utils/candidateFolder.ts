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

