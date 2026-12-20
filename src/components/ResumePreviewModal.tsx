import { useEffect, useMemo, useRef, useState } from 'react';
import mammoth from 'mammoth';
import {
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Loader2,
  Maximize2,
  Minimize2,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { CVFitEvaluatorModal } from './CVFitEvaluatorModal';
import { PdfCanvasViewer } from './PdfCanvasViewer';

interface ResumePreviewModalProps {
  isOpen: boolean;
  candidateName: string;
  positionApplied?: string;
  department?: string;
  saltNumber?: string;
  mode: 'resume' | 'document';
  file: Blob | File | null;
  fileName: string;
  loading?: boolean;
  canEdit?: boolean;
  hasConnectedLocalFolder?: boolean;
  onClose: () => void;
  onAttachOrReplaceFile?: (file: File) => Promise<void> | void;
  onScanLocalFolder?: () => Promise<void> | void;
  onOpenCandidateFolder?: () => void;
  onEvaluateFit?: () => void;
}

type PreviewKind = 'none' | 'pdf' | 'image' | 'docx' | 'text' | 'unsupported';

function detectPreviewKind(file: Blob | File | null, fileName: string): PreviewKind {
  if (!file) return 'none';
  const lowerName = (fileName || '').toLowerCase();
  const mime = (file.type || '').toLowerCase();

  if (mime === 'application/pdf' || lowerName.endsWith('.pdf')) return 'pdf';
  if (
    mime.startsWith('image/') ||
    /\.(png|jpe?g|webp|gif|bmp|svg)$/.test(lowerName)
  ) {
    return 'image';
  }
  if (
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    lowerName.endsWith('.docx')
  ) {
    return 'docx';
  }
  if (
    mime.startsWith('text/') ||
    /\.(txt|md|csv|log|json)$/.test(lowerName)
  ) {
    return 'text';
  }
  return 'unsupported';
}

export function ResumePreviewModal({
  isOpen,
  candidateName,
  positionApplied,
  department,
  saltNumber,
  mode,
  file,
  fileName,
  loading = false,
  canEdit = true,
  hasConnectedLocalFolder = false,
  onClose,
  onAttachOrReplaceFile,
  onScanLocalFolder,
  onOpenCandidateFolder,
  onEvaluateFit,
}: ResumePreviewModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [extractedText, setExtractedText] = useState<string>('');
  const [extractingText, setExtractingText] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [scanningFolder, setScanningFolder] = useState(false);
  const [imageZoomActual, setImageZoomActual] = useState(false);
  const [internalEvaluatorOpen, setInternalEvaluatorOpen] = useState(false);

  const kind = useMemo(() => detectPreviewKind(file, fileName), [file, fileName]);

  useEffect(() => {
    if (!isOpen || !file) {
      setObjectUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [isOpen, file]);

  useEffect(() => {
    let cancelled = false;
    setExtractedText('');
    setExtractError(null);
    setImageZoomActual(false);

    if (!isOpen || !file) return;
    if (kind !== 'docx' && kind !== 'text') return;

    setExtractingText(true);
    (async () => {
      try {
        if (kind === 'docx') {
          const buffer = await file.arrayBuffer();
          const result = await mammoth.extractRawText({ arrayBuffer: buffer });
          if (!cancelled) {
            setExtractedText((result.value || '').trim());
          }
        } else {
          const text = await file.text();
          if (!cancelled) {
            setExtractedText(text.trim());
          }
        }
      } catch (err) {
        if (!cancelled) {
          setExtractError(
            err instanceof Error ? err.message : 'Unable to extract preview text from file.'
          );
        }
      } finally {
        if (!cancelled) setExtractingText(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, file, kind]);

  useEffect(() => {
    if (!isOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  function handleDownload() {
    if (!file) return;
    const url = objectUrl || URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName || (mode === 'resume' ? `${candidateName}_Resume` : 'document');
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    if (!objectUrl) {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  function handleOpenNewTab() {
    if (!objectUrl) return;
    const tab = window.open(objectUrl, '_blank', 'noopener,noreferrer');
    if (!tab) {
      handleDownload();
    }
  }

  async function handleFileInputChange(files: FileList | null) {
    const picked = files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!picked || !onAttachOrReplaceFile) return;
    setAttaching(true);
    try {
      await onAttachOrReplaceFile(picked);
    } finally {
      setAttaching(false);
    }
  }

  async function handleScanFolderClick() {
    if (!onScanLocalFolder) return;
    setScanningFolder(true);
    try {
      await onScanLocalFolder();
    } finally {
      setScanningFolder(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl h-[90vh] bg-white rounded-2xl shadow-2xl border border-[#E3E3E3] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.docx,.doc,.txt,.png,.jpg,.jpeg,.webp"
          className="hidden"
          onChange={(e) => void handleFileInputChange(e.target.files)}
        />

        {/* Modal Header */}
        <div className="px-5 py-3.5 bg-[#2C2C31] text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#FF6900] text-[#18181B] flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-display text-sm font-bold truncate">
                  {mode === 'resume' ? 'Review Resume' : 'Preview Document'} — {candidateName}
                </h3>
                {saltNumber && (
                  <span className="px-1.5 py-0.5 text-[10px] font-mono bg-white/10 rounded text-[#FFD2B3]">
                    {saltNumber}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#D4D4D8] truncate">
                {[department, positionApplied, fileName].filter(Boolean).join(' · ') ||
                  'Local Resume Viewer'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {file && (
              <button
                type="button"
                onClick={() => {
                  if (onEvaluateFit) {
                    onEvaluateFit();
                  } else {
                    setInternalEvaluatorOpen(true);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#FF6900]/20 hover:bg-[#FF6900]/30 border border-[#FF6900]/50 rounded-lg cursor-pointer"
                title="Evaluate CV strength against saved role criteria and AI"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#FF6900]" />
                Evaluate Fit
              </button>
            )}

            {onOpenCandidateFolder && (
              <button
                type="button"
                onClick={onOpenCandidateFolder}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-white/10 hover:bg-white/20 border border-white/15 rounded-lg cursor-pointer"
                title="Check other candidate documents & folder"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[#FF6900]" />
                Candidate Folder
              </button>
            )}

            {canEdit && onAttachOrReplaceFile && (
              <button
                type="button"
                disabled={attaching}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-white/10 hover:bg-white/20 border border-white/15 rounded-lg cursor-pointer disabled:opacity-60"
              >
                <Upload className="w-3.5 h-3.5 text-[#FF6900]" />
                {file ? (mode === 'resume' ? 'Replace Resume' : 'Replace File') : 'Attach Resume'}
              </button>
            )}

            {file && kind === 'image' && objectUrl && (
              <button
                type="button"
                onClick={handleOpenNewTab}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-white/10 hover:bg-white/20 border border-white/15 rounded-lg cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open Tab
              </button>
            )}

            {file && (
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close resume preview"
              className="p-1.5 text-[#D4D4D8] hover:text-white hover:bg-white/10 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 min-h-0 bg-[#F4F4F5] p-3 sm:p-4 overflow-auto flex flex-col">
          {loading || attaching ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-2 text-[#646469] text-xs">
              <Loader2 className="w-6 h-6 text-[#FF6900] animate-spin" />
              <span>{attaching ? 'Loading resume file...' : 'Opening local resume...'}</span>
            </div>
          ) : !file ? (
            <div className="flex-1 flex items-center justify-center">
              <div className="max-w-md w-full bg-white border border-[#E3E3E3] rounded-2xl p-6 text-center space-y-4 shadow-sm">
                <div className="w-12 h-12 rounded-xl bg-[#FFF4ED] text-[#C84D00] flex items-center justify-center mx-auto">
                  <FileText className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h4 className="font-display text-sm font-bold text-[#111111]">
                    No Resume Stored on This Browser Yet
                  </h4>
                  <p className="text-xs text-[#646469] leading-relaxed">
                    Resumes stay on your local PC/folder instead of the server. Select the candidate&apos;s resume once to preview it immediately here and keep it ready on this browser.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-1">
                  {canEdit && onAttachOrReplaceFile && (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Select Resume File
                    </button>
                  )}

                  {hasConnectedLocalFolder && onScanLocalFolder && (
                    <button
                      type="button"
                      disabled={scanningFolder}
                      onClick={() => void handleScanFolderClick()}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2C2C31] hover:bg-[#1E1E22] rounded-lg cursor-pointer disabled:opacity-60"
                    >
                      {scanningFolder ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FolderOpen className="w-3.5 h-3.5 text-[#FF6900]" />
                      )}
                      Load from Local Folder
                    </button>
                  )}

                  {onOpenCandidateFolder && (
                    <button
                      type="button"
                      onClick={onOpenCandidateFolder}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-lg cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-[#C84D00]" />
                      Candidate Folder
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : kind === 'pdf' && file ? (
            <PdfCanvasViewer
              file={file}
              fileName={fileName || 'Resume Preview'}
              onDownload={handleDownload}
            />
          ) : kind === 'image' && objectUrl ? (
            <div className="flex-1 flex flex-col items-center gap-3 overflow-auto">
              <div className="flex items-center justify-end w-full">
                <button
                  type="button"
                  onClick={() => setImageZoomActual((z) => !z)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-[#323233] bg-white border border-[#E3E3E3] rounded-lg shadow-xs cursor-pointer"
                >
                  {imageZoomActual ? (
                    <>
                      <Minimize2 className="w-3 h-3" />
                      Fit to Window
                    </>
                  ) : (
                    <>
                      <Maximize2 className="w-3 h-3" />
                      Actual Size
                    </>
                  )}
                </button>
              </div>
              <div className="flex-1 w-full flex items-start justify-center overflow-auto">
                <img
                  src={objectUrl}
                  alt={fileName}
                  className={
                    imageZoomActual
                      ? 'max-w-none rounded-lg border border-[#E3E3E3] bg-white shadow-sm'
                      : 'max-w-full max-h-full object-contain rounded-lg border border-[#E3E3E3] bg-white shadow-sm'
                  }
                />
              </div>
            </div>
          ) : kind === 'docx' || kind === 'text' ? (
            <div className="max-w-4xl w-full mx-auto bg-white border border-[#E3E3E3] rounded-xl shadow-xs p-6 sm:p-8 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E3E3E3]">
                <span className="text-xs font-bold text-[#111111]">{fileName}</span>
                <span className="text-[11px] text-[#646469]">
                  {kind === 'docx'
                    ? 'Document Text Preview · Click Download for full Word layout'
                    : 'Plain Text Preview'}
                </span>
              </div>
              {extractingText ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#646469]">
                  <Loader2 className="w-4 h-4 text-[#FF6900] animate-spin" />
                  Rendering document preview...
                </div>
              ) : extractError ? (
                <div className="py-8 text-center space-y-3">
                  <p className="text-xs text-[#991B1B]">{extractError}</p>
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#18181B] bg-[#FF6900] rounded-lg cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download File
                  </button>
                </div>
              ) : extractedText ? (
                <pre className="whitespace-pre-wrap font-sans text-[13px] leading-relaxed text-[#18181B] break-words">
                  {extractedText}
                </pre>
              ) : (
                <p className="text-xs text-[#646469] py-8 text-center">
                  No readable text content was found in this document. Click Download to open it locally.
                </p>
              )}
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center">
              <div className="max-w-md w-full bg-white border border-[#E3E3E3] rounded-2xl p-6 text-center space-y-4 shadow-sm">
                <div className="w-12 h-12 rounded-xl bg-[#F6F6F6] text-[#2C2C31] flex items-center justify-center mx-auto">
                  <FileText className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h4 className="font-display text-sm font-bold text-[#111111]">
                    {fileName}
                  </h4>
                  <p className="text-xs text-[#646469]">
                    This file format cannot be previewed directly inside the browser. Download it to open in its native application.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download File
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {internalEvaluatorOpen && (
        <CVFitEvaluatorModal
          isOpen={internalEvaluatorOpen}
          initialTab="evaluate"
          initialFile={file}
          initialFileName={fileName}
          candidateName={candidateName}
          positionApplied={positionApplied}
          department={department}
          onClose={() => setInternalEvaluatorOpen(false)}
        />
      )}
    </div>
  );
}
