import { ExternalLink, FileText, FolderOpen, Paperclip } from 'lucide-react';
import type { CVTrackerRecord } from '../types/mobilization';
import { buildCVPipelineSharePointUrl } from '../utils/candidateFolder';
import type { CandidateDocSummary } from '../utils/localCandidateDocs';
import { getPrimaryDepartment } from '../utils/textFormat';

interface CandidateAttachmentQuickBarProps {
  record: CVTrackerRecord;
  docSummary?: CandidateDocSummary;
  onPreviewResume?: (record: CVTrackerRecord) => void;
  onOpenFolderModal?: (record: CVTrackerRecord) => void;
  title?: string;
}

function isHttpUrl(raw: string | undefined | null): boolean {
  return /^https?:\/\/\S+/i.test((raw || '').trim());
}

export function CandidateAttachmentQuickBar({
  record,
  docSummary,
  onPreviewResume,
  onOpenFolderModal,
  title = 'Attached Candidate Resume & Folder',
}: CandidateAttachmentQuickBarProps) {
  const primaryDept = getPrimaryDepartment(record.departments);
  const sharePointUrl = buildCVPipelineSharePointUrl(primaryDept, record.candidateName);

  const externalCvUrl = (record.onlineApplication?.externalCvUrl || '').trim();
  const hasExternalCv = isHttpUrl(externalCvUrl);
  const hasLocalResume = Boolean(docSummary?.hasResume);
  const docsCount = docSummary?.totalCount || 0;

  if (!hasLocalResume && docsCount === 0 && !hasExternalCv) {
    return null;
  }

  const rawSubmitted = record.onlineApplication?.submittedFileNames;
  const submittedFiles = Array.isArray(rawSubmitted)
    ? rawSubmitted.filter(Boolean)
    : typeof rawSubmitted === 'string' && rawSubmitted.trim()
      ? rawSubmitted
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
  const resumeLabel =
    docSummary?.resumeName ||
    submittedFiles[0] ||
    (hasExternalCv ? 'Online Application CV Link' : `${docsCount} attached file${docsCount === 1 ? '' : 's'}`);

  return (
    <div className="p-3 bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#1E293B]">
          <Paperclip className="w-3.5 h-3.5 text-[#C84D00] shrink-0" />
          {title}
        </span>
        <span className="text-[10px] font-semibold text-[#64748B]">
          {hasLocalResume
            ? `Resume Attached${docsCount > 1 ? ` · ${docsCount} files` : ''}`
            : docsCount > 0
              ? `${docsCount} file${docsCount === 1 ? '' : 's'} attached`
              : 'External CV Link'}
        </span>
      </div>

      <p className="text-[11px] text-[#475569] truncate" title={resumeLabel}>
        File:{' '}
        <span className="font-semibold text-[#0F172A]">{resumeLabel}</span>
        {primaryDept ? <span className="text-[#64748B]"> · {primaryDept}</span> : null}
      </p>

      <div className="flex flex-wrap items-center gap-1.5">
        {(hasLocalResume || docsCount > 0) && onPreviewResume && (
          <button
            type="button"
            onClick={() => onPreviewResume(record)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            {hasLocalResume ? 'Preview Resume' : 'Preview Document'}
          </button>
        )}

        {hasExternalCv && (
          <a
            href={externalCvUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg"
          >
            <FileText className="w-3.5 h-3.5" />
            Open External CV
            <ExternalLink className="w-3 h-3" />
          </a>
        )}

        {docsCount > 0 && onOpenFolderModal && (
          <button
            type="button"
            onClick={() => onOpenFolderModal(record)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#334155] bg-white hover:bg-[#F1F5F9] border border-[#CBD5E1] rounded-lg cursor-pointer"
            title="Open candidate attached documents folder"
          >
            <FolderOpen className="w-3.5 h-3.5 text-[#C84D00]" />
            Candidate Folder ({docsCount})
          </button>
        )}

        {docsCount > 0 && (
          <a
            href={sharePointUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#0F172A] bg-white hover:bg-[#EFF6FF] border border-[#BFDBFE] rounded-lg"
            title={`Open SharePoint folder for ${record.candidateName}`}
          >
            <FolderOpen className="w-3.5 h-3.5 text-[#1D4ED8]" />
            SharePoint Folder
            <ExternalLink className="w-3 h-3 text-[#1D4ED8]" />
          </a>
        )}
      </div>
    </div>
  );
}
