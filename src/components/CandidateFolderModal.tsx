import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FilePlus2,
  FileText,
  FolderOpen,
  HardDriveDownload,
  Loader2,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  UNDERPROCESS_CANDIDATE_SUBFOLDERS,
  WINDOWS_FOLDER_OPENER_SETUP_COMMAND,
  buildCVPipelineFolderPath,
  buildCVPipelineSharePointUrl,
  buildCandidateFolderProtocolUrl,
  buildCandidateStageFolderPath,
  buildMoveDownloadsToCVPipelineCommand,
  type CandidateFolderStage,
} from '../utils/candidateFolder';
import type { StoredCandidateDoc } from '../utils/localCandidateDocs';
import { copyTextReliably } from '../utils/requestPrintAndEmail';

interface CandidateFolderModalProps {
  isOpen: boolean;
  candidateName: string;
  department?: string;
  positionApplied?: string;
  saltNumber?: string;
  docs: StoredCandidateDoc[];
  loading?: boolean;
  canEdit?: boolean;
  localBaseDirName?: string | null;
  savingToLocalDrive?: boolean;
  baseMode?: 'mobilization' | CandidateFolderStage;
  onClose: () => void;
  onPreviewDoc: (doc: StoredCandidateDoc) => void;
  onUploadDocs: (files: FileList) => Promise<void> | void;
  onSetAsResume: (docId: string) => Promise<void> | void;
  onRemoveDoc: (docId: string) => Promise<void> | void;
  onSaveAllToLocalFolder: (forcePickNew?: boolean) => Promise<void> | void;
  onScanLocalFolder?: () => Promise<void> | void;
}

function formatSizeKb(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function CandidateFolderModal({
  isOpen,
  candidateName,
  department,
  positionApplied,
  saltNumber,
  docs,
  loading = false,
  canEdit = true,
  localBaseDirName,
  savingToLocalDrive = false,
  baseMode = 'mobilization',
  onClose,
  onPreviewDoc,
  onUploadDocs,
  onSetAsResume,
  onRemoveDoc,
  onSaveAllToLocalFolder,
  onScanLocalFolder,
}: CandidateFolderModalProps) {
  const addDocsRef = useRef<HTMLInputElement>(null);
  const [copiedPath, setCopiedPath] = useState(false);
  const [copiedSetup, setCopiedSetup] = useState(false);
  const [copiedMoveCmd, setCopiedMoveCmd] = useState(false);
  const [explorerTip, setExplorerTip] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const resolvedStage: CandidateFolderStage =
    baseMode === 'mobilization' ? 'underprocess' : baseMode;

  const uncPath =
    resolvedStage === 'cv_pipeline'
      ? buildCVPipelineFolderPath(department, candidateName)
      : buildCandidateStageFolderPath(resolvedStage, department, candidateName);
  const sharePointUrl =
    resolvedStage === 'cv_pipeline'
      ? buildCVPipelineSharePointUrl(department, candidateName)
      : '';
  const moveDownloadsCmd =
    resolvedStage === 'cv_pipeline' && docs.length > 0
      ? buildMoveDownloadsToCVPipelineCommand(
          docs.map((d) => ({
            department,
            candidateName,
            fileName: d.fileName,
            role: d.role,
          }))
        )
      : '';
  const protocolUrl = buildCandidateFolderProtocolUrl(uncPath);

  function handleDownloadSingle(doc: StoredCandidateDoc) {
    const url = URL.createObjectURL(doc.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleFilesSelected(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      await onUploadDocs(files);
    } finally {
      setUploading(false);
      if (addDocsRef.current) addDocsRef.current.value = '';
    }
  }

  async function handleScanClick() {
    if (!onScanLocalFolder) return;
    setScanning(true);
    try {
      await onScanLocalFolder();
    } finally {
      setScanning(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[65] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[88vh] bg-white rounded-2xl shadow-2xl border border-[#E3E3E3] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={addDocsRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => void handleFilesSelected(e.target.files)}
        />

        {/* Header */}
        <div className="px-5 py-4 bg-[#2C2C31] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#FF6900] text-[#18181B] flex items-center justify-center shrink-0">
              <FolderOpen className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-display text-sm font-bold truncate">
                  Candidate Folder — {candidateName}
                </h3>
                {saltNumber && (
                  <span className="px-1.5 py-0.5 text-[10px] font-mono bg-white/10 rounded text-[#FFD2B3]">
                    {saltNumber}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#D4D4D8] truncate">
                {[department, positionApplied].filter(Boolean).join(' · ') ||
                  'Resume & Supporting Documents'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close candidate folder"
            className="p-1.5 text-[#D4D4D8] hover:text-white hover:bg-white/10 rounded-lg cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4">
          {/* Shared Network / Windows File Explorer Box */}
          <div className="p-3.5 rounded-xl bg-[#F6F6F6] border border-[#E3E3E3] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#2C2C31]">
                Candidate Shared Folder
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <a
                  href={protocolUrl}
                  target="_top"
                  onClick={() => {
                    setExplorerTip(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg"
                  title="Open this candidate folder in Windows File Explorer (auto-creates CV Pipeline & subfolders if missing)"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open in Explorer
                </a>
                <button
                  type="button"
                  onClick={() => {
                    void copyTextReliably(uncPath).then((ok) => {
                      if (ok) {
                        setCopiedPath(true);
                        setTimeout(() => setCopiedPath(false), 2000);
                      }
                    });
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#323233] bg-white hover:bg-[#EEEEEE] border border-[#E3E3E3] rounded-lg cursor-pointer"
                >
                  {copiedPath ? (
                    <Check className="w-3.5 h-3.5 text-[#15803D]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedPath ? 'Copied' : 'Copy Path'}
                </button>
                {resolvedStage === 'cv_pipeline' && sharePointUrl && (
                  <a
                    href={sharePointUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#0F172A] bg-white hover:bg-[#EFF6FF] border border-[#BFDBFE] rounded-lg"
                    title="Open this SharePoint Document Library folder in browser (RecruitmentTeam416)"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#0284C7]" />
                    Open SharePoint
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => {
                    void copyTextReliably(WINDOWS_FOLDER_OPENER_SETUP_COMMAND).then((ok) => {
                      if (ok) {
                        setCopiedSetup(true);
                        setExplorerTip(true);
                        setTimeout(() => setCopiedSetup(false), 3000);
                      }
                    });
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded-lg cursor-pointer"
                  title="Copy 1-time PowerShell command to enable/update 1-click Explorer opening & auto-creating CV Pipeline"
                >
                  {copiedSetup ? (
                    <Check className="w-3.5 h-3.5 text-[#15803D]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedSetup ? 'Copied! Paste in PowerShell' : 'Copy 1-Time Setup'}
                </button>
              </div>
            </div>
            <code className="block px-2.5 py-1.5 bg-white border border-[#E3E3E3] rounded-lg font-mono text-[11px] text-[#111111] break-all">
              {uncPath}
            </code>
            {explorerTip && (
              <p className="text-[11px] text-[#9A3412] bg-[#FFF4ED] border border-[#FFD2B3] rounded-lg px-2.5 py-1.5 leading-relaxed">
                <strong>Didn&apos;t open?</strong> Click <strong>Copy 1-Time Setup</strong> above, press <strong>Win + X → Terminal / PowerShell</strong>, right-click to paste, and press <strong>Enter</strong> once. That updates your PC to auto-create and open{' '}
                <code className="font-mono">CV Pipeline</code> under your synced SharePoint folder.
              </p>
            )}
            {resolvedStage === 'cv_pipeline' && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#646469]">
                <p>
                  Synced with SharePoint library (<code className="font-mono text-[#111111]">RecruitmentTeam416 / Documentos compartidos</code>) · Resume in{' '}
                  <code className="font-mono text-[#111111]">{candidateName || '<Candidate Name>'}</code> · Docs in{' '}
                  <code className="font-mono text-[#111111]">\Documents</code>
                </p>
                {moveDownloadsCmd && (
                  <button
                    type="button"
                    onClick={() => {
                      void copyTextReliably(moveDownloadsCmd).then((ok) => {
                        if (ok) {
                          setCopiedMoveCmd(true);
                          setTimeout(() => setCopiedMoveCmd(false), 3000);
                        }
                      });
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#15803D] bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#BBF7D0] rounded-md cursor-pointer shrink-0"
                    title="Download files first, then paste this command in PowerShell to auto-create CV Pipeline and move them straight in"
                  >
                    {copiedMoveCmd ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    {copiedMoveCmd ? 'Copied! Paste in PowerShell' : 'Copy Move-to-Pipeline Cmd'}
                  </button>
                )}
              </div>
            )}
            {resolvedStage === 'underprocess' && (
              <p className="text-[11px] text-[#646469]">
                Underprocess subfolders:{' '}
                <span className="font-mono text-[#111111]">
                  {UNDERPROCESS_CANDIDATE_SUBFOLDERS.join(' · ')}
                </span>
              </p>
            )}
          </div>

          {/* Local Documents Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold text-[#111111]">
                Local Candidate Documents ({docs.length})
              </h4>
              <p className="text-[11px] text-[#646469]">
                Stored locally on your PC/drive (not uploaded to server).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {canEdit && (
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => addDocsRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {uploading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FilePlus2 className="w-3.5 h-3.5" />
                  )}
                  Add Files
                </button>
              )}

              {localBaseDirName && onScanLocalFolder && (
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => void handleScanClick()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#323233] bg-white hover:bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg cursor-pointer disabled:opacity-60"
                  title={`Load files from connected folder "${localBaseDirName}"`}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
                  Sync Local Folder
                </button>
              )}

              {docs.length > 0 && (
                <button
                  type="button"
                  disabled={savingToLocalDrive}
                  onClick={() => void onSaveAllToLocalFolder(false)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#2C2C31] hover:bg-[#1E1E22] rounded-lg cursor-pointer disabled:opacity-60"
                >
                  <HardDriveDownload className="w-3.5 h-3.5 text-[#FF6900]" />
                  {savingToLocalDrive
                    ? 'Saving...'
                    : localBaseDirName
                      ? `Save to "${localBaseDirName}"`
                      : 'Save to Local Folder'}
                </button>
              )}
            </div>
          </div>

          {/* Document List */}
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#646469]">
              <Loader2 className="w-4 h-4 text-[#FF6900] animate-spin" />
              Loading candidate documents...
            </div>
          ) : docs.length === 0 ? (
            <div className="p-8 border border-dashed border-[#D4D4D8] rounded-xl text-center space-y-2 bg-[#FAFAFA]">
              <FolderOpen className="w-7 h-7 text-[#94A3B8] mx-auto" />
              <p className="text-xs font-semibold text-[#111111]">
                No documents cached on this browser for {candidateName}
              </p>
              <p className="text-[11px] text-[#646469] max-w-md mx-auto">
                Click &ldquo;Add Files&rdquo; to attach passport, certificates, IDs, or resume locally, or click &ldquo;Open in Explorer&rdquo; above to check the shared network folder.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E3E3E3] border border-[#E3E3E3] rounded-xl overflow-hidden bg-white">
              {docs.map((doc) => (
                <div
                  key={doc.id}
                  className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-[#FAFAFA]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText
                      className={`w-4 h-4 shrink-0 ${
                        doc.role === 'resume' ? 'text-[#FF6900]' : 'text-[#646469]'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-semibold text-[#111111] truncate max-w-[260px]">
                          {doc.fileName}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border ${
                            doc.role === 'resume'
                              ? 'bg-[#FFF4ED] text-[#C84D00] border-[#FFD2B3]'
                              : 'bg-[#F6F6F6] text-[#646469] border-[#E3E3E3]'
                          }`}
                        >
                          {doc.role === 'resume' ? 'Resume / CV' : 'Document'}
                        </span>
                      </div>
                      <p className="text-[10px] text-[#646469]">
                        <span className="font-mono">{formatSizeKb(doc.size)}</span>
                        {doc.savedLocation ? ` · ${doc.savedLocation}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onPreviewDoc(doc)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#18181B] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded cursor-pointer"
                    >
                      <Eye className="w-3 h-3 text-[#C84D00]" />
                      {doc.role === 'resume' ? 'Review Resume' : 'Preview'}
                    </button>

                    {canEdit && doc.role !== 'resume' && (
                      <button
                        type="button"
                        onClick={() => void onSetAsResume(doc.id)}
                        className="px-2 py-1 text-[11px] font-semibold text-[#323233] bg-white hover:bg-[#F6F6F6] border border-[#E3E3E3] rounded cursor-pointer"
                        title="Mark this document as the candidate's main Resume"
                      >
                        Set as Resume
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDownloadSingle(doc)}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      Save
                    </button>

                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => void onRemoveDoc(doc.id)}
                        aria-label={`Remove ${doc.fileName}`}
                        className="p-1 text-[#646469] hover:text-[#B91C1C] cursor-pointer"
                        title="Remove from browser cache"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
