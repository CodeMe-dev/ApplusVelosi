import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Award,
  BookmarkCheck,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Cloud,
  Copy,
  Download,
  FileText,
  HardDrive,
  Loader2,
  MessageSquareText,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CVEvaluationResult,
  CertificateVerificationSummary,
  CriterionStatus,
  FitRecommendation,
  FitTier,
  RoleCriteriaInput,
  RoleCriteriaProfile,
  VerificationMatchStatus,
} from '../types/cvEvaluation';
import {
  exportCriteriaAsJson,
  importCriteriaFromJsonFile,
  loadLocalRoleCriteria,
  matchCriteriaForPosition,
  parseTagList,
  removeRoleCriteria,
  syncRoleCriteriaFromCloud,
  upsertRoleCriteria,
} from '../utils/cvCriteriaStore';
import { getCandidateLocalFiles, storedDocToFile } from '../utils/localCandidateDocs';
import { prepareResumePayload, type PreparedPageImage } from '../utils/resumePayloadPrep';

interface CVFitEvaluatorModalProps {
  isOpen: boolean;
  initialTab?: 'evaluate' | 'criteria';
  initialFile?: Blob | File | null;
  initialFileName?: string;
  candidateId?: string;
  candidateName?: string;
  positionApplied?: string;
  department?: string;
  actorId?: string;
  onClose: () => void;
  onApplyRemarks?: (summaryText: string) => Promise<void> | void;
}

interface CriteriaFormState {
  positionTitle: string;
  department: string;
  minYearsExperience: string;
  mustHaveCertsText: string;
  preferredCertsText: string;
  requiredSkillsText: string;
  education: string;
  clientApproval: string;
  jobDescription: string;
}

const EMPTY_FORM: CriteriaFormState = {
  positionTitle: '',
  department: '',
  minYearsExperience: '',
  mustHaveCertsText: '',
  preferredCertsText: '',
  requiredSkillsText: '',
  education: '',
  clientApproval: '',
  jobDescription: '',
};

const INDUSTRY_STANDARD_SENTINEL = '__industry_standard__';

function toFileObject(source: Blob | File, fileName: string): File {
  if (source instanceof File) return source;
  const safeName = fileName || 'candidate_resume.pdf';
  const ext = safeName.toLowerCase().split('.').pop();
  const inferredMime =
    source.type ||
    (ext === 'pdf'
      ? 'application/pdf'
      : ext === 'docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : ext === 'txt'
          ? 'text/plain'
          : ext === 'png'
            ? 'image/png'
            : ext === 'jpg' || ext === 'jpeg'
              ? 'image/jpeg'
              : ext === 'webp'
                ? 'image/webp'
                : 'application/octet-stream');
  return new File([source], safeName, { type: inferredMime });
}

function formatEvaluationSummary(result: CVEvaluationResult, candidateLabel?: string): string {
  const lines: string[] = [];
  lines.push(
    `CV Fit Evaluation${candidateLabel ? ` — ${candidateLabel}` : ''} (${result.evaluatedPosition})`
  );
  lines.push(
    `Score: ${result.overallScore}/100 | ${result.fitTier} | Recommendation: ${result.recommendation}`
  );
  lines.push(`Criteria: ${result.usedCriteriaTitle}`);
  if (result.summary) lines.push(`Summary: ${result.summary}`);
  if (result.strengths.length > 0) {
    lines.push(`Strengths: ${result.strengths.join('; ')}`);
  }
  if (result.gaps.length > 0) {
    lines.push(`Gaps: ${result.gaps.join('; ')}`);
  }
  const certVer = result.certificateVerification;
  if (certVer) {
    lines.push(
      `Certificate Verification: ${certVer.verifiedCount} matched, ${certVer.mismatchCount} mismatch, ${certVer.missingCount} missing — ${certVer.verdict}`
    );
    const issues = certVer.employmentChecks.filter((c) => c.status !== 'Matched');
    for (const item of issues) {
      const kind = item.checkType ? `${item.checkType} · ` : '';
      lines.push(
        `  - [${kind}${item.status}] ${item.employerOrIssuer}: CV "${item.cvPositionTitle}" (${item.cvPeriodAndYears || 'N/A'}) vs Cert "${item.certificatePositionTitle || 'Missing'}" (${item.certificatePeriodAndYears || 'N/A'})${item.discrepancyNote ? ` — ${item.discrepancyNote}` : ''}`
      );
    }
    if (certVer.missingCertificates.length > 0) {
      lines.push(`Missing Certificates: ${certVer.missingCertificates.join('; ')}`);
    }
  }
  return lines.join('\n');
}

function formatRemarksLine(result: CVEvaluationResult): string {
  const certVer = result.certificateVerification;
  let certSuffix = '';
  if (certVer) {
    if (!certVer.certificatesDetectedInFile && certVer.employmentChecks.length === 0) {
      certSuffix = ' | Certs: None attached';
    } else if (certVer.mismatchCount > 0 || certVer.missingCount > 0) {
      const parts: string[] = [];
      if (certVer.verifiedCount > 0) parts.push(`${certVer.verifiedCount} matched`);
      if (certVer.mismatchCount > 0) parts.push(`${certVer.mismatchCount} mismatch`);
      if (certVer.missingCount > 0) parts.push(`${certVer.missingCount} missing`);
      certSuffix = ` | Cert Check: ${parts.join(', ')}`;
    } else if (certVer.verifiedCount > 0) {
      certSuffix = ` | Cert Check: ${certVer.verifiedCount} matched`;
    }
  }
  const base = `AI Fit ${result.overallScore}/100 (${result.fitTier} · ${result.recommendation})${certSuffix}: ${result.summary}`;
  return base.replace(/\s+/g, ' ').trim().slice(0, 550);
}

function getVerificationBadgeClasses(status: VerificationMatchStatus): string {
  switch (status) {
    case 'Matched':
      return 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]';
    case 'Mismatch':
      return 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]';
    case 'Partial':
      return 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]';
    case 'Missing Certificate':
      return 'bg-[#FFF7ED] text-[#9A3412] border-[#FED7AA]';
    default:
      return 'bg-[#F4F4F5] text-[#52525B] border-[#E4E4E7]';
  }
}

function getCheckTypeBadgeClasses(checkType?: 'Employment' | 'Education' | 'Certification'): string {
  switch (checkType) {
    case 'Education':
      return 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]';
    case 'Certification':
      return 'bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]';
    default:
      return 'bg-[#F4F4F5] text-[#3F3F46] border-[#E4E4E7]';
  }
}

function getScoreStrokeColor(score: number): string {
  if (score >= 82) return '#059669';
  if (score >= 65) return '#0284C7';
  if (score >= 45) return '#D97706';
  return '#DC2626';
}

function getTierClasses(tier: FitTier): string {
  switch (tier) {
    case 'Strong Match':
      return 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]';
    case 'Good Match':
      return 'bg-[#F0F9FF] text-[#075985] border-[#BAE6FD]';
    case 'Partial Match':
      return 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]';
    default:
      return 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]';
  }
}

function getRecommendationClasses(rec: FitRecommendation): string {
  switch (rec) {
    case 'Shortlist':
      return 'bg-[#059669] text-white';
    case 'Review':
      return 'bg-[#D97706] text-white';
    default:
      return 'bg-[#DC2626] text-white';
  }
}

function StatusIcon({ status }: { status: CriterionStatus }) {
  if (status === 'Met') {
    return <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />;
  }
  if (status === 'Partial') {
    return <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />;
  }
  return <XCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />;
}

function SvgScoreBar({ label, score }: { label: string; score: number }) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const fill = getScoreStrokeColor(clamped);
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-semibold text-[#323233]">{label}</span>
        <span className="font-bold text-[#111111] tabular-nums">{clamped}/100</span>
      </div>
      <svg
        viewBox="0 0 100 6"
        className="w-full h-1.5 rounded-full overflow-hidden block"
        preserveAspectRatio="none"
        aria-label={`${label}: ${clamped} out of 100`}
      >
        <rect x="0" y="0" width="100" height="6" rx="3" fill="#E9E9EC" />
        <rect x="0" y="0" width={clamped} height="6" rx="3" fill={fill} />
      </svg>
    </div>
  );
}

function ScoreRing({ score }: { score: number }) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);
  const strokeColor = getScoreStrokeColor(clamped);
  return (
    <div className="relative w-22 h-22 shrink-0 flex items-center justify-center">
      <svg viewBox="0 0 80 80" className="w-full h-full -rotate-90">
        <circle cx="40" cy="40" r={radius} fill="none" stroke="#E9E9EC" strokeWidth="7" />
        <circle
          cx="40"
          cy="40"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
        <span className="font-display text-xl font-bold text-[#111111] tabular-nums">
          {clamped}
        </span>
        <span className="text-[10px] font-semibold text-[#646469] mt-0.5">/ 100</span>
      </div>
    </div>
  );
}

export function CVFitEvaluatorModal({
  isOpen,
  initialTab = 'evaluate',
  initialFile = null,
  initialFileName = '',
  candidateId,
  candidateName = '',
  positionApplied = '',
  department = '',
  actorId,
  onClose,
  onApplyRemarks,
}: CVFitEvaluatorModalProps) {
  const resumeInputRef = useRef<HTMLInputElement>(null);
  const supportingInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<'evaluate' | 'criteria'>(initialTab);
  const [criteriaList, setCriteriaList] = useState<RoleCriteriaProfile[]>([]);
  const [cloudStatus, setCloudStatus] = useState<'loading' | 'synced' | 'local_fallback'>('loading');

  // Evaluate tab state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [supportingFiles, setSupportingFiles] = useState<File[]>([]);
  const [targetPosition, setTargetPosition] = useState(positionApplied);
  const [targetDepartment, setTargetDepartment] = useState(department);
  const [selectedCriteriaId, setSelectedCriteriaId] = useState<string>(INDUSTRY_STANDARD_SENTINEL);
  const [autoMatchedId, setAutoMatchedId] = useState<string | null>(null);
  const [evaluating, setEvaluating] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [result, setResult] = useState<CVEvaluationResult | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [applyingRemarks, setApplyingRemarks] = useState(false);
  const [appliedRemarks, setAppliedRemarks] = useState(false);

  // Criteria tab state
  const [criteriaSearch, setCriteriaSearch] = useState('');
  const [editingFormOpen, setEditingFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formState, setFormState] = useState<CriteriaFormState>(EMPTY_FORM);
  const [savingCriteria, setSavingCriteria] = useState(false);
  const [criteriaNotice, setCriteriaNotice] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Initialize when opened
  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    setTargetPosition(positionApplied || '');
    setTargetDepartment(department || '');
    setEvalError(null);
    setResult(null);
    setCopiedSummary(false);
    setAppliedRemarks(false);
    setCriteriaNotice(null);
    setConfirmDeleteId(null);
    setEditingFormOpen(false);
    setEditingId(null);

    if (initialFile) {
      setSelectedFile(toFileObject(initialFile, initialFileName || 'candidate_resume.pdf'));
    } else {
      setSelectedFile(null);
    }
    setSupportingFiles([]);

    const immediateLocal = loadLocalRoleCriteria();
    setCriteriaList(immediateLocal);
    const matched = matchCriteriaForPosition(immediateLocal, positionApplied);
    if (matched) {
      setSelectedCriteriaId(matched.id);
      setAutoMatchedId(matched.id);
    } else {
      setSelectedCriteriaId(INDUSTRY_STANDARD_SENTINEL);
      setAutoMatchedId(null);
    }

    let cancelled = false;
    setCloudStatus('loading');
    void syncRoleCriteriaFromCloud().then(({ items, cloudStatus: nextStatus }) => {
      if (cancelled) return;
      setCriteriaList(items);
      setCloudStatus(nextStatus);
      const nextMatch = matchCriteriaForPosition(items, positionApplied);
      if (nextMatch) {
        setSelectedCriteriaId((prev) =>
          prev === INDUSTRY_STANDARD_SENTINEL ? nextMatch.id : prev
        );
        setAutoMatchedId(nextMatch.id);
      }
    });

    if (candidateId) {
      void getCandidateLocalFiles(candidateId).then((docs) => {
        if (cancelled) return;
        const extraCerts = docs
          .filter(
            (d) =>
              d.role === 'document' &&
              /\.(pdf|docx|txt|png|jpe?g|webp)$/i.test(d.fileName || '')
          )
          .slice(0, 6)
          .map((d) => storedDocToFile(d));
        if (extraCerts.length > 0) {
          setSupportingFiles(extraCerts);
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [isOpen, initialTab, initialFile, initialFileName, candidateId, positionApplied, department]);

  const selectedCriteria = useMemo(
    () =>
      selectedCriteriaId === INDUSTRY_STANDARD_SENTINEL
        ? null
        : criteriaList.find((c) => c.id === selectedCriteriaId) || null,
    [criteriaList, selectedCriteriaId]
  );

  const filteredCriteria = useMemo(() => {
    const q = criteriaSearch.trim().toLowerCase();
    if (!q) return criteriaList;
    return criteriaList.filter(
      (c) =>
        c.positionTitle.toLowerCase().includes(q) ||
        c.department.toLowerCase().includes(q) ||
        c.clientApproval.toLowerCase().includes(q) ||
        c.mustHaveCerts.some((cert) => cert.toLowerCase().includes(q)) ||
        c.requiredSkills.some((sk) => sk.toLowerCase().includes(q))
    );
  }, [criteriaList, criteriaSearch]);

  if (!isOpen) return null;

  function openNewCriteriaForm(seed?: Partial<CriteriaFormState>) {
    setEditingId(null);
    setFormState({
      ...EMPTY_FORM,
      ...seed,
    });
    setCriteriaNotice(null);
    setEditingFormOpen(true);
    setActiveTab('criteria');
  }

  function openEditCriteriaForm(item: RoleCriteriaProfile) {
    setEditingId(item.id);
    setFormState({
      positionTitle: item.positionTitle,
      department: item.department,
      minYearsExperience: item.minYearsExperience,
      mustHaveCertsText: item.mustHaveCerts.join(', '),
      preferredCertsText: item.preferredCerts.join(', '),
      requiredSkillsText: item.requiredSkills.join('\n'),
      education: item.education,
      clientApproval: item.clientApproval,
      jobDescription: item.jobDescription,
    });
    setCriteriaNotice(null);
    setEditingFormOpen(true);
    setActiveTab('criteria');
  }

  function handleDuplicateCriteria(item: RoleCriteriaProfile) {
    openNewCriteriaForm({
      positionTitle: `${item.positionTitle} (Copy)`,
      department: item.department,
      minYearsExperience: item.minYearsExperience,
      mustHaveCertsText: item.mustHaveCerts.join(', '),
      preferredCertsText: item.preferredCerts.join(', '),
      requiredSkillsText: item.requiredSkills.join('\n'),
      education: item.education,
      clientApproval: item.clientApproval,
      jobDescription: item.jobDescription,
    });
  }

  async function handleSaveCriteria(e: React.FormEvent) {
    e.preventDefault();
    setCriteriaNotice(null);
    const title = formState.positionTitle.trim();
    if (title.length < 2) {
      setCriteriaNotice({ type: 'error', text: 'Enter a Role / Position Title (at least 2 characters).' });
      return;
    }

    const input: RoleCriteriaInput = {
      positionTitle: title,
      department: formState.department.trim(),
      minYearsExperience: formState.minYearsExperience.trim(),
      mustHaveCerts: parseTagList(formState.mustHaveCertsText, 25, 100),
      preferredCerts: parseTagList(formState.preferredCertsText, 25, 100),
      requiredSkills: parseTagList(formState.requiredSkillsText, 30, 120),
      education: formState.education.trim(),
      clientApproval: formState.clientApproval.trim(),
      jobDescription: formState.jobDescription.trim(),
    };

    setSavingCriteria(true);
    try {
      const { profile, all, syncedToCloud } = await upsertRoleCriteria(input, {
        id: editingId || undefined,
        actorId,
      });
      setCriteriaList(all);
      setSelectedCriteriaId(profile.id);
      if (!targetPosition.trim()) {
        setTargetPosition(profile.positionTitle);
      }
      if (!targetDepartment.trim() && profile.department) {
        setTargetDepartment(profile.department);
      }
      if (syncedToCloud) setCloudStatus('synced');
      setEditingFormOpen(false);
      setEditingId(null);
      setCriteriaNotice({
        type: 'success',
        text: syncedToCloud
          ? `Saved "${profile.positionTitle}" criteria and synced to cloud.`
          : `Saved "${profile.positionTitle}" criteria locally on this browser (ready to reuse anytime).`,
      });
    } catch (err) {
      setCriteriaNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save criteria.',
      });
    } finally {
      setSavingCriteria(false);
    }
  }

  async function handleDeleteCriteria(id: string) {
    const { all } = await removeRoleCriteria(id);
    setCriteriaList(all);
    setConfirmDeleteId(null);
    if (selectedCriteriaId === id) {
      setSelectedCriteriaId(INDUSTRY_STANDARD_SENTINEL);
    }
    setCriteriaNotice({ type: 'info', text: 'Deleted saved role criteria.' });
  }

  async function handleImportFile(files: FileList | null) {
    const picked = files?.[0];
    if (importInputRef.current) importInputRef.current.value = '';
    if (!picked) return;
    setCriteriaNotice(null);
    try {
      const { importedCount, all } = await importCriteriaFromJsonFile(picked, actorId);
      setCriteriaList(all);
      setCriteriaNotice({
        type: 'success',
        text: `Imported ${importedCount} role criteria profile${importedCount === 1 ? '' : 's'}.`,
      });
    } catch (err) {
      setCriteriaNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to import criteria JSON file.',
      });
    }
  }

  function handleResumePick(files: FileList | null) {
    const picked = files?.[0];
    if (resumeInputRef.current) resumeInputRef.current.value = '';
    if (!picked) return;
    setSelectedFile(picked);
    setResult(null);
    setEvalError(null);
  }

  function handleSupportingPick(files: FileList | null) {
    const pickedList = files ? Array.from(files) : [];
    if (supportingInputRef.current) supportingInputRef.current.value = '';
    if (pickedList.length === 0) return;

    const merged = [...supportingFiles];
    for (const file of pickedList) {
      if (!merged.some((f) => f.name === file.name && f.size === file.size)) {
        merged.push(file);
      }
    }
    const nextSupporting = merged.slice(0, 8);
    setSupportingFiles(nextSupporting);
    setEvalError(null);

    if (selectedFile && result) {
      void handleEvaluate(nextSupporting);
    } else {
      setResult(null);
    }
  }

  function handleRemoveSupporting(idx: number) {
    setSupportingFiles((prev) => prev.filter((_, i) => i !== idx));
    setResult(null);
  }

  async function handleEvaluate(overrideSupportingFiles?: File[]) {
    const activeSupporting = overrideSupportingFiles ?? supportingFiles;
    setEvalError(null);
    setCopiedSummary(false);
    setAppliedRemarks(false);

    if (!selectedFile) {
      setEvalError('Select or upload a candidate CV / Resume file first.');
      return;
    }

    const effectivePosition = selectedCriteria?.positionTitle || targetPosition.trim();
    if (!effectivePosition) {
      setEvalError('Enter a Position Title or choose a saved Role Criteria profile.');
      return;
    }

    setEvaluating(true);
    setElapsedSeconds(0);
    const startMs = Date.now();
    const tick = setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startMs) / 1000));
    }, 500);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 50000);
    try {
      const prepared = await prepareResumePayload(selectedFile, selectedFile.name, {
        maxPdfPages: 25,
        maxImagePages: 12,
        maxImageBytes: 3_600_000,
      });

      let mergedText = prepared.extractedText || '';
      const mergedImages: PreparedPageImage[] = [...(prepared.pageImages || [])];

      if (activeSupporting.length > 0) {
        const extraTexts: string[] = [];
        for (const sf of activeSupporting) {
          const sfPrep = await prepareResumePayload(sf, sf.name, {
            maxPdfPages: 10,
            maxImagePages: 4,
            maxImageBytes: 1_200_000,
          });
          if (sfPrep.extractedText) {
            extraTexts.push(`--- SEPARATE CERTIFICATE FILE: ${sf.name} ---\n${sfPrep.extractedText}`);
          }
          if (sfPrep.pageImages && sfPrep.pageImages.length > 0) {
            for (const img of sfPrep.pageImages) {
              if (mergedImages.length < 14) {
                mergedImages.push(img);
              }
            }
          }
        }
        if (extraTexts.length > 0) {
          mergedText = [mergedText, ...extraTexts].filter(Boolean).join('\n\n').slice(0, 84000);
        }
      }

      const criteriaPayload = selectedCriteria
        ? {
            positionTitle: selectedCriteria.positionTitle,
            department: selectedCriteria.department,
            minYearsExperience: selectedCriteria.minYearsExperience,
            mustHaveCerts: selectedCriteria.mustHaveCerts,
            preferredCerts: selectedCriteria.preferredCerts,
            requiredSkills: selectedCriteria.requiredSkills,
            education: selectedCriteria.education,
            clientApproval: selectedCriteria.clientApproval,
            jobDescription: selectedCriteria.jobDescription,
          }
        : undefined;

      let resp: Response;
      if (prepared.mode === 'extracted' || mergedText.length > 0 || mergedImages.length > 0) {
        resp = await fetch('/api/cv-tracker/evaluate-resume', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({
            fileName: prepared.fileName,
            extractedText: mergedText,
            pageImages: mergedImages.slice(0, 14),
            positionFallback: effectivePosition,
            departmentFallback: selectedCriteria?.department || targetDepartment.trim(),
            criteria: criteriaPayload,
          }),
          signal: controller.signal,
        });
      } else {
        const formData = new FormData();
        formData.append('resume', selectedFile);
        formData.append('positionFallback', effectivePosition);
        formData.append('departmentFallback', selectedCriteria?.department || targetDepartment.trim());
        if (criteriaPayload) {
          formData.append('criteria', JSON.stringify(criteriaPayload));
        }
        resp = await fetch('/api/cv-tracker/evaluate-resume', {
          method: 'POST',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: formData,
          signal: controller.signal,
        });
      }

      const json = (await resp.json().catch(() => ({}))) as {
        data?: CVEvaluationResult;
        error?: string;
      };
      if (!resp.ok || !json.data) {
        if (json.error) throw new Error(json.error);
        if (resp.status === 413) {
          throw new Error('This CV file is too large to upload directly. Please try a smaller PDF or DOCX.');
        }
        if (resp.status === 502 || resp.status === 503 || resp.status === 504) {
          throw new Error('The evaluation service timed out or was temporarily busy. Please click Evaluate again.');
        }
        throw new Error(`Could not evaluate this CV (status ${resp.status}). Please try again.`);
      }
      setResult(json.data);
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      const isAbort = err instanceof Error && err.name === 'AbortError';
      if (isAbort) {
        setEvalError('Evaluation timed out. Please retry (or try a smaller PDF/DOCX file).');
      } else if (/failed to fetch|networkerror|load failed/i.test(raw)) {
        setEvalError(
          'Connection to the evaluation service was interrupted or timed out. Please wait a moment and click Evaluate CV Strength again.'
        );
      } else {
        setEvalError(raw || 'Unable to evaluate this CV.');
      }
    } finally {
      clearInterval(tick);
      clearTimeout(timeoutId);
      setEvaluating(false);
    }
  }

  async function handleCopySummary() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(formatEvaluationSummary(result, candidateName));
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  }

  async function handleApplyRemarks() {
    if (!result || !onApplyRemarks) return;
    setApplyingRemarks(true);
    try {
      await onApplyRemarks(formatRemarksLine(result));
      setAppliedRemarks(true);
    } finally {
      setApplyingRemarks(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5">
      <div className="w-full max-w-5xl max-h-[92vh] bg-white rounded-2xl shadow-2xl border border-[#E3E3E3] flex flex-col overflow-hidden">
        <input
          ref={resumeInputRef}
          type="file"
          accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp"
          className="hidden"
          onChange={(e) => handleResumePick(e.target.files)}
        />
        <input
          ref={supportingInputRef}
          type="file"
          multiple
          accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp"
          className="hidden"
          onChange={(e) => handleSupportingPick(e.target.files)}
        />
        <input
          ref={importInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => void handleImportFile(e.target.files)}
        />

        {/* Header */}
        <div className="px-5 py-3.5 bg-[#2C2C31] text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#FF6900] text-[#18181B] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-sm font-bold truncate">
                AI CV Fit Evaluator &amp; Role Criteria
              </h3>
              <p className="text-[11px] text-[#D4D4D8] truncate">
                {candidateName
                  ? `${candidateName}${positionApplied ? ` · ${positionApplied}` : ''}`
                  : 'Combine your saved role requirements with AI CV strength scoring'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/10 text-[10px] font-medium text-[#E4E4E7]"
              title={
                cloudStatus === 'synced'
                  ? 'Role criteria synced with Cloud Firestore and cached locally'
                  : 'Role criteria stored locally on this browser and ready to export/import'
              }
            >
              {cloudStatus === 'synced' ? (
                <>
                  <Cloud className="w-3 h-3 text-[#34D399]" />
                  Cloud Synced
                </>
              ) : (
                <>
                  <HardDrive className="w-3 h-3 text-[#FDBA74]" />
                  Saved Locally
                </>
              )}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close CV evaluator"
              className="p-1.5 text-[#D4D4D8] hover:text-white hover:bg-white/10 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 bg-[#FAFAFA] border-b border-[#E3E3E3] flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('evaluate')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'evaluate'
                ? 'border-[#FF6900] text-[#111111]'
                : 'border-transparent text-[#646469] hover:text-[#111111]'
            }`}
          >
            <Award className="w-3.5 h-3.5" />
            Evaluate CV
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('criteria')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
              activeTab === 'criteria'
                ? 'border-[#FF6900] text-[#111111]'
                : 'border-transparent text-[#646469] hover:text-[#111111]'
            }`}
          >
            <BookmarkCheck className="w-3.5 h-3.5" />
            Saved Criteria ({criteriaList.length})
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto bg-[#F4F4F5] p-4 sm:p-5">
          {activeTab === 'evaluate' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Left Configuration Column */}
              <div className="lg:col-span-5 space-y-3.5">
                {/* Resume File Card */}
                <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-display text-xs font-bold uppercase tracking-wide text-[#323233]">
                      1. Candidate CV / Resume
                    </h4>
                    <button
                      type="button"
                      onClick={() => resumeInputRef.current?.click()}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#C84D00] hover:underline cursor-pointer"
                    >
                      <Upload className="w-3 h-3" />
                      {selectedFile ? 'Change File' : 'Upload CV'}
                    </button>
                  </div>

                  {selectedFile ? (
                    <div className="flex items-center gap-2.5 p-2.5 rounded-lg bg-[#FFF4ED] border border-[#FFD2B3]">
                      <FileText className="w-4 h-4 text-[#C84D00] shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-[#111111] truncate">
                          {selectedFile.name}
                        </p>
                        <p className="text-[10px] text-[#646469]">
                          {(selectedFile.size / 1024).toFixed(0)} KB · Ready to evaluate
                        </p>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => resumeInputRef.current?.click()}
                      className="w-full py-5 px-3 border border-dashed border-[#D4D4D8] hover:border-[#FF6900] hover:bg-[#FFFBF7] rounded-lg flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer transition-colors"
                    >
                      <Upload className="w-5 h-5 text-[#FF6900]" />
                      <span className="text-xs font-semibold text-[#111111]">
                        Select PDF, DOCX, TXT, or Image CV
                      </span>
                      <span className="text-[10px] text-[#646469]">Max 10 MB</span>
                    </button>
                  )}

                  <div className="pt-2.5 border-t border-[#F0F0F2] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[10px] text-[#646469] leading-snug">
                        Certificates attached inside the CV PDF are scanned automatically (up to 25 pages).
                      </p>
                      <button
                        type="button"
                        onClick={() => supportingInputRef.current?.click()}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded shrink-0 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        Attach Extra Certificates
                      </button>
                    </div>
                    {supportingFiles.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {supportingFiles.map((sf, idx) => (
                          <div
                            key={`${sf.name}-${sf.size}-${idx}`}
                            className="inline-flex items-center gap-1.5 px-2 py-1 bg-[#F4F4F5] border border-[#E4E4E7] rounded-md text-[10px] text-[#27272A] max-w-full"
                          >
                            <FileText className="w-3 h-3 text-[#646469] shrink-0" />
                            <span className="truncate max-w-[170px] font-medium">{sf.name}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveSupporting(idx)}
                              aria-label={`Remove ${sf.name}`}
                              className="text-[#71717A] hover:text-[#DC2626] cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Role & Saved Criteria Card */}
                <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-display text-xs font-bold uppercase tracking-wide text-[#323233]">
                      2. Role &amp; Criteria
                    </h4>
                    <button
                      type="button"
                      onClick={() =>
                        openNewCriteriaForm({
                          positionTitle: targetPosition.trim(),
                          department: targetDepartment.trim(),
                        })
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#C84D00] hover:underline cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      Add Criteria
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-semibold text-[#323233]">
                      Saved Criteria Profile
                    </label>
                    <select
                      value={selectedCriteriaId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSelectedCriteriaId(val);
                        const found = criteriaList.find((c) => c.id === val);
                        if (found) {
                          setTargetPosition(found.positionTitle);
                          if (found.department) setTargetDepartment(found.department);
                        }
                      }}
                      className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/40 focus:border-[#FF6900]"
                    >
                      <option value={INDUSTRY_STANDARD_SENTINEL}>
                        AI Industry Standard (No saved criteria)
                      </option>
                      {criteriaList.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.positionTitle}
                          {c.department ? ` — ${c.department}` : ''}
                          {c.id === autoMatchedId ? ' (Matched)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-semibold text-[#323233]">
                      Target Position Title
                    </label>
                    <input
                      type="text"
                      value={targetPosition}
                      onChange={(e) => setTargetPosition(e.target.value)}
                      placeholder="e.g. Mechanical Inspector"
                      className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/40 focus:border-[#FF6900]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-semibold text-[#323233]">
                      Department (optional)
                    </label>
                    <input
                      type="text"
                      value={targetDepartment}
                      onChange={(e) => setTargetDepartment(e.target.value)}
                      placeholder="e.g. Vendor Inspection / Asset Integrity"
                      className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/40 focus:border-[#FF6900]"
                    />
                  </div>

                  {/* Active Criteria Snapshot */}
                  {selectedCriteria ? (
                    <div className="p-3 rounded-lg bg-[#FAFAFA] border border-[#E3E3E3] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-[#111111] truncate">
                          Using: {selectedCriteria.positionTitle}
                        </span>
                        <button
                          type="button"
                          onClick={() => openEditCriteriaForm(selectedCriteria)}
                          className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#C84D00] hover:underline shrink-0 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          Edit
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-[#52525B]">
                        {selectedCriteria.minYearsExperience && (
                          <span>Exp: {selectedCriteria.minYearsExperience}</span>
                        )}
                        {selectedCriteria.education && (
                          <span>Edu: {selectedCriteria.education}</span>
                        )}
                        {selectedCriteria.clientApproval && (
                          <span>Approval: {selectedCriteria.clientApproval}</span>
                        )}
                      </div>
                      {selectedCriteria.mustHaveCerts.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {selectedCriteria.mustHaveCerts.map((cert) => (
                            <span
                              key={cert}
                              className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#FFF4ED] text-[#9A3412] border border-[#FFD2B3] rounded"
                            >
                              {cert}
                            </span>
                          ))}
                        </div>
                      )}
                      {selectedCriteria.requiredSkills.length > 0 && (
                        <p className="text-[10px] text-[#646469] line-clamp-2">
                          Skills: {selectedCriteria.requiredSkills.join(', ')}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="p-3 rounded-lg bg-[#F0F9FF] border border-[#BAE6FD] text-[11px] text-[#0C4A6E] leading-relaxed">
                      No custom profile selected. AI will benchmark the CV against recognized oil
                      &amp; gas / industrial inspection standards for this position.
                    </div>
                  )}

                  {evalError && (
                    <div className="p-2.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{evalError}</span>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={evaluating}
                    onClick={() => void handleEvaluate()}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-60 transition-colors"
                  >
                    {evaluating ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Evaluating CV... ({elapsedSeconds}s)
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        Evaluate CV Strength
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Right Results Column */}
              <div className="lg:col-span-7">
                {evaluating ? (
                  <div className="bg-white border border-[#E3E3E3] rounded-xl p-10 flex flex-col items-center justify-center text-center gap-3 min-h-[340px]">
                    <Loader2 className="w-8 h-8 text-[#FF6900] animate-spin" />
                    <div className="space-y-1">
                      <h4 className="font-display text-sm font-bold text-[#111111]">
                        Reviewing CV against criteria...
                      </h4>
                      <p className="text-xs text-[#646469] max-w-sm">
                        Checking certifications, years of experience, client approvals, and core
                        technical skills from the uploaded document.
                      </p>
                    </div>
                  </div>
                ) : !result ? (
                  <div className="bg-white border border-[#E3E3E3] rounded-xl p-10 flex flex-col items-center justify-center text-center gap-3 min-h-[340px]">
                    <div className="w-12 h-12 rounded-xl bg-[#FFF4ED] text-[#C84D00] flex items-center justify-center">
                      <Award className="w-6 h-6" />
                    </div>
                    <div className="space-y-1 max-w-md">
                      <h4 className="font-display text-sm font-bold text-[#111111]">
                        Ready to Evaluate CV Strength
                      </h4>
                      <p className="text-xs text-[#646469] leading-relaxed">
                        Choose a saved Role Criteria profile (like Mechanical Inspector with API
                        510/570 &amp; Aramco approval) or evaluate using AI industry standards.
                      </p>
                    </div>
                    {criteriaList.length === 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          openNewCriteriaForm({
                            positionTitle: targetPosition.trim() || 'Mechanical Inspector',
                          })
                        }
                        className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded-lg cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Create Your First Saved Criteria
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {/* Score Summary Card */}
                    <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 sm:p-5 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                        <ScoreRing score={result.overallScore} />
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`px-2.5 py-0.5 text-[11px] font-bold border rounded-md ${getTierClasses(
                                result.fitTier
                              )}`}
                            >
                              {result.fitTier}
                            </span>
                            <span
                              className={`px-2.5 py-0.5 text-[11px] font-bold rounded-md ${getRecommendationClasses(
                                result.recommendation
                              )}`}
                            >
                              {result.recommendation}
                            </span>
                            {result.totalYearsDetected && (
                              <span className="text-[11px] font-medium text-[#52525B]">
                                {result.totalYearsDetected} exp.
                              </span>
                            )}
                          </div>
                          <h4 className="font-display text-sm font-bold text-[#111111]">
                            {result.evaluatedPosition}
                            {result.candidateNameDetected
                              ? ` — ${result.candidateNameDetected}`
                              : ''}
                          </h4>
                          <p className="text-[11px] text-[#646469]">
                            Benchmarked via: <strong className="text-[#323233]">{result.usedCriteriaTitle}</strong>
                          </p>
                          <p className="text-xs text-[#27272A] leading-relaxed">{result.summary}</p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#E3E3E3]">
                        <button
                          type="button"
                          onClick={() => void handleCopySummary()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-lg cursor-pointer"
                        >
                          {copiedSummary ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#059669]" />
                              Copied Summary
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              Copy Summary
                            </>
                          )}
                        </button>
                        {onApplyRemarks && (
                          <button
                            type="button"
                            disabled={applyingRemarks || appliedRemarks}
                            onClick={() => void handleApplyRemarks()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-[#2C2C31] hover:bg-[#18181B] rounded-lg cursor-pointer disabled:opacity-70"
                          >
                            {applyingRemarks ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : appliedRemarks ? (
                              <Check className="w-3.5 h-3.5 text-[#34D399]" />
                            ) : (
                              <ClipboardCheck className="w-3.5 h-3.5 text-[#FF6900]" />
                            )}
                            {appliedRemarks ? 'Saved to CV Remarks' : 'Save to CV Review Remarks'}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Category Breakdown */}
                    <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-3">
                      <h5 className="font-display text-xs font-bold uppercase tracking-wide text-[#323233]">
                        Category Score Breakdown
                      </h5>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5">
                        <SvgScoreBar
                          label="Experience Depth"
                          score={result.categoryScores.experience}
                        />
                        <SvgScoreBar
                          label="Certifications & Approvals"
                          score={result.categoryScores.certifications}
                        />
                        <SvgScoreBar
                          label="Technical Skills"
                          score={result.categoryScores.technicalSkills}
                        />
                        <SvgScoreBar
                          label="Education"
                          score={result.categoryScores.education}
                        />
                        <SvgScoreBar
                          label="Client / Domain Relevance"
                          score={result.categoryScores.clientRelevance}
                        />
                      </div>
                    </div>

                    {/* Must-Have Checklist */}
                    {result.mustHaveChecks.length > 0 && (
                      <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-2.5">
                        <h5 className="font-display text-xs font-bold uppercase tracking-wide text-[#323233]">
                          Criteria &amp; Requirements Check
                        </h5>
                        <div className="divide-y divide-[#F0F0F2]">
                          {result.mustHaveChecks.map((check, idx) => (
                            <div key={`${check.criterion}-${idx}`} className="py-2 flex items-start gap-2.5">
                              <StatusIcon status={check.status} />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-xs font-bold text-[#111111]">
                                    {check.criterion}
                                  </span>
                                  <span className="text-[10px] font-semibold uppercase text-[#646469]">
                                    {check.status}
                                  </span>
                                </div>
                                <p className="text-[11px] text-[#52525B] mt-0.5 leading-snug">
                                  {check.evidence}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Strengths & Gaps */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-2">
                        <h5 className="font-display text-xs font-bold uppercase tracking-wide text-[#065F46]">
                          Key Strengths
                        </h5>
                        {result.strengths.length > 0 ? (
                          <ul className="space-y-1.5 text-xs text-[#27272A]">
                            {result.strengths.map((s, idx) => (
                              <li key={idx} className="flex items-start gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 text-[#059669] shrink-0 mt-0.5" />
                                <span>{s}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-xs text-[#646469]">No standout matches noted.</p>
                        )}
                      </div>

                      <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-2">
                        <h5 className="font-display text-xs font-bold uppercase tracking-wide text-[#991B1B]">
                          Gaps / Risks
                        </h5>
                        {result.gaps.length > 0 ? (
                          <ul className="space-y-1.5 text-xs text-[#27272A]">
                            {result.gaps.map((g, idx) => (
                              <li key={idx} className="flex items-start gap-1.5">
                                <AlertTriangle className="w-3.5 h-3.5 text-[#D97706] shrink-0 mt-0.5" />
                                <span>{g}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-xs text-[#646469]">No major gaps identified.</p>
                        )}
                      </div>
                    </div>

                    {/* Employment & Certificate Cross-Verification */}
                    {result.certificateVerification && (
                      <CertificateVerificationCard
                        verification={result.certificateVerification}
                        supportingCount={supportingFiles.length}
                        onAttachCertificates={() => supportingInputRef.current?.click()}
                      />
                    )}

                    {/* Interview Questions */}
                    {result.interviewQuestions.length > 0 && (
                      <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-2">
                        <h5 className="font-display text-xs font-bold uppercase tracking-wide text-[#323233] flex items-center gap-1.5">
                          <MessageSquareText className="w-3.5 h-3.5 text-[#FF6900]" />
                          Suggested Screening Questions
                        </h5>
                        <ol className="list-decimal list-inside space-y-1.5 text-xs text-[#27272A]">
                          {result.interviewQuestions.map((q, idx) => (
                            <li key={idx} className="leading-snug">
                              {q}
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* SAVED CRITERIA LIBRARY TAB */
            <div className="space-y-4">
              {criteriaNotice && (
                <div
                  className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                    criteriaNotice.type === 'success'
                      ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                      : criteriaNotice.type === 'error'
                        ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                        : 'bg-[#F0F9FF] border-[#BAE6FD] text-[#0C4A6E]'
                  }`}
                >
                  <span>{criteriaNotice.text}</span>
                  <button
                    type="button"
                    onClick={() => setCriteriaNotice(null)}
                    className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {editingFormOpen ? (
                <form
                  onSubmit={(e) => void handleSaveCriteria(e)}
                  className="bg-white border border-[#E3E3E3] rounded-xl p-5 space-y-4"
                >
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E3E3E3]">
                    <div>
                      <h4 className="font-display text-sm font-bold text-[#111111]">
                        {editingId ? 'Edit Role Criteria Profile' : 'New Role Criteria Profile'}
                      </h4>
                      <p className="text-[11px] text-[#646469]">
                        Save these standards once and reuse them anytime you evaluate CVs for this
                        position.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingFormOpen(false);
                        setEditingId(null);
                      }}
                      className="px-2.5 py-1.5 text-xs font-semibold text-[#52525B] hover:bg-[#F4F4F5] rounded-lg cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="space-y-1">
                      <label className="block text-[11px] font-bold text-[#323233]">
                        Role / Position Title <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={formState.positionTitle}
                        onChange={(e) =>
                          setFormState((s) => ({ ...s, positionTitle: e.target.value }))
                        }
                        placeholder="e.g. Mechanical Inspector"
                        className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/40 focus:border-[#FF6900]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11px] font-bold text-[#323233]">
                        Department
                      </label>
                      <input
                        type="text"
                        value={formState.department}
                        onChange={(e) =>
                          setFormState((s) => ({ ...s, department: e.target.value }))
                        }
                        placeholder="e.g. Vendor Inspection / Asset Integrity"
                        className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/40 focus:border-[#FF6900]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11px] font-bold text-[#323233]">
                        Minimum Years Experience
                      </label>
                      <input
                        type="text"
                        value={formState.minYearsExperience}
                        onChange={(e) =>
                          setFormState((s) => ({ ...s, minYearsExperience: e.target.value }))
                        }
                        placeholder="e.g. 7 years oil & gas"
                        className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/40 focus:border-[#FF6900]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11px] font-bold text-[#323233]">
                        Education Requirement
                      </label>
                      <input
                        type="text"
                        value={formState.education}
                        onChange={(e) =>
                          setFormState((s) => ({ ...s, education: e.target.value }))
                        }
                        placeholder="e.g. B.E. / B.Sc. or Diploma in Mechanical Engineering"
                        className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/40 focus:border-[#FF6900]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="space-y-1">
                      <label className="block text-[11px] font-bold text-[#323233]">
                        Must-Have Certifications (comma or new line)
                      </label>
                      <textarea
                        rows={3}
                        value={formState.mustHaveCertsText}
                        onChange={(e) =>
                          setFormState((s) => ({ ...s, mustHaveCertsText: e.target.value }))
                        }
                        placeholder="API 510, API 570, CSWIP 3.1, NDT Level II"
                        className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/40 focus:border-[#FF6900]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11px] font-bold text-[#323233]">
                        Preferred / Bonus Certifications
                      </label>
                      <textarea
                        rows={3}
                        value={formState.preferredCertsText}
                        onChange={(e) =>
                          setFormState((s) => ({ ...s, preferredCertsText: e.target.value }))
                        }
                        placeholder="API 653, BGAS Grade 2, NACE CIP Level 2"
                        className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/40 focus:border-[#FF6900]"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-[#323233]">
                      Client / Approval Requirement
                    </label>
                    <input
                      type="text"
                      value={formState.clientApproval}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, clientApproval: e.target.value }))
                      }
                      placeholder="e.g. Valid Saudi Aramco CBT / Approval, SABIC, ADNOC"
                      className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/40 focus:border-[#FF6900]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-[#323233]">
                      Required Technical Skills / Inspection Scope (one per line or comma-separated)
                    </label>
                    <textarea
                      rows={3}
                      value={formState.requiredSkillsText}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, requiredSkillsText: e.target.value }))
                      }
                      placeholder={
                        'Static equipment & piping inspection\nTurnaround / shutdown experience\nRFI / NCR reporting & ASME code knowledge'
                      }
                      className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/40 focus:border-[#FF6900]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-[#323233]">
                      Job Description / Extra Recruiter Notes (optional)
                    </label>
                    <textarea
                      rows={4}
                      value={formState.jobDescription}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, jobDescription: e.target.value }))
                      }
                      placeholder="Paste key responsibilities, project location, mobilization rules, or disqualifiers..."
                      className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/40 focus:border-[#FF6900]"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#E3E3E3]">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingFormOpen(false);
                        setEditingId(null);
                      }}
                      className="px-4 py-2 text-xs font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-lg cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingCriteria}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-60"
                    >
                      {savingCriteria ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <BookmarkCheck className="w-3.5 h-3.5" />
                      )}
                      {editingId ? 'Update Criteria' : 'Save Criteria'}
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  {/* Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="relative flex-1 min-w-[200px] max-w-sm">
                      <Search className="w-3.5 h-3.5 text-[#8A8A92] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={criteriaSearch}
                        onChange={(e) => setCriteriaSearch(e.target.value)}
                        placeholder="Search roles, certs, approvals..."
                        className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/40 focus:border-[#FF6900]"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {criteriaList.length > 0 && (
                        <button
                          type="button"
                          onClick={() => exportCriteriaAsJson(criteriaList)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#323233] bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
                          title="Export all saved role criteria as a JSON backup to share with teammates"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Export JSON
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => importInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#323233] bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Import JSON
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openNewCriteriaForm({
                            positionTitle: targetPosition.trim(),
                            department: targetDepartment.trim(),
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        New Criteria
                      </button>
                    </div>
                  </div>

                  {/* List */}
                  {filteredCriteria.length === 0 ? (
                    <div className="bg-white border border-[#E3E3E3] rounded-xl p-10 text-center space-y-3">
                      <BookmarkCheck className="w-8 h-8 text-[#FF6900] mx-auto" />
                      <div className="space-y-1">
                        <h4 className="font-display text-sm font-bold text-[#111111]">
                          {criteriaList.length === 0
                            ? 'No Saved Role Criteria Yet'
                            : 'No matching criteria profiles'}
                        </h4>
                        <p className="text-xs text-[#646469] max-w-md mx-auto">
                          Add must-have certifications, years of experience, client approvals, and
                          technical skills for any position so you can evaluate future CVs in one
                          click.
                        </p>
                      </div>
                      {criteriaList.length === 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            openNewCriteriaForm({
                              positionTitle: targetPosition.trim() || 'Mechanical Inspector',
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add First Role Criteria
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      {filteredCriteria.map((item) => {
                        const isConfirmingDelete = confirmDeleteId === item.id;
                        return (
                          <div
                            key={item.id}
                            className="bg-white border border-[#E3E3E3] rounded-xl p-4 flex flex-col justify-between gap-3"
                          >
                            <div className="space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <h4 className="font-display text-sm font-bold text-[#111111] truncate">
                                    {item.positionTitle}
                                  </h4>
                                  <p className="text-[11px] text-[#646469] truncate">
                                    {[item.department, item.minYearsExperience && `Min ${item.minYearsExperience}`]
                                      .filter(Boolean)
                                      .join(' · ') || 'General role profile'}
                                  </p>
                                </div>
                                <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#F4F4F5] text-[#52525B] rounded shrink-0">
                                  {item.syncStatus === 'synced' ? 'Synced' : 'Local'}
                                </span>
                              </div>

                              {item.clientApproval && (
                                <p className="text-[11px] font-semibold text-[#075985]">
                                  Approval: {item.clientApproval}
                                </p>
                              )}

                              {item.mustHaveCerts.length > 0 && (
                                <div className="flex flex-wrap gap-1">
                                  {item.mustHaveCerts.slice(0, 6).map((cert) => (
                                    <span
                                      key={cert}
                                      className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#FFF4ED] text-[#9A3412] border border-[#FFD2B3] rounded"
                                    >
                                      {cert}
                                    </span>
                                  ))}
                                  {item.mustHaveCerts.length > 6 && (
                                    <span className="text-[10px] text-[#646469] self-center">
                                      +{item.mustHaveCerts.length - 6} more
                                    </span>
                                  )}
                                </div>
                              )}

                              {item.requiredSkills.length > 0 && (
                                <p className="text-[11px] text-[#52525B] line-clamp-2">
                                  {item.requiredSkills.join(', ')}
                                </p>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[#F0F0F2]">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedCriteriaId(item.id);
                                  setTargetPosition(item.positionTitle);
                                  if (item.department) setTargetDepartment(item.department);
                                  setActiveTab('evaluate');
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
                              >
                                <Sparkles className="w-3 h-3" />
                                Use to Evaluate
                              </button>

                              <div className="flex items-center gap-1">
                                {isConfirmingDelete ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteCriteria(item.id)}
                                      className="px-2 py-1 text-[10px] font-bold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded cursor-pointer"
                                    >
                                      Confirm
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="px-2 py-1 text-[10px] font-semibold text-[#52525B] hover:bg-[#F4F4F5] rounded cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => openEditCriteriaForm(item)}
                                      className="p-1.5 text-[#52525B] hover:text-[#111111] hover:bg-[#F4F4F5] rounded-lg cursor-pointer"
                                      title="Edit criteria"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDuplicateCriteria(item)}
                                      className="p-1.5 text-[#52525B] hover:text-[#111111] hover:bg-[#F4F4F5] rounded-lg cursor-pointer"
                                      title="Duplicate criteria"
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(item.id)}
                                      className="p-1.5 text-[#DC2626] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                                      title="Delete criteria"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-2.5 bg-[#FAFAFA] border-t border-[#E3E3E3] flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold text-[#323233] bg-white hover:bg-[#F4F4F5] border border-[#D4D4D8] rounded-lg cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function CertificateVerificationCard({
  verification,
  supportingCount,
  onAttachCertificates,
}: {
  verification: CertificateVerificationSummary;
  supportingCount: number;
  onAttachCertificates: () => void;
}) {
  const noCertificatesAttached =
    !verification.certificatesDetectedInFile &&
    verification.employmentChecks.length === 0 &&
    verification.mismatchCount === 0 &&
    supportingCount === 0;
  const hasMismatch = verification.mismatchCount > 0;
  const hasMissing = verification.missingCount > 0 || verification.missingCertificates.length > 0;
  const hasIssues = hasMismatch || hasMissing || !verification.certificatesDetectedInFile;

  const verdictToneClasses = hasMismatch
    ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
    : hasIssues
      ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
      : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]';

  if (noCertificatesAttached) {
    return (
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-4 h-4 shrink-0 text-[#646469]" />
            <h5 className="font-display text-xs font-bold uppercase tracking-wide text-[#323233]">
              Employment, Education &amp; Certificate Verification
            </h5>
          </div>
          <span className="px-2 py-0.5 text-[10px] font-bold bg-[#F4F4F5] text-[#52525B] border border-[#E4E4E7] rounded-md">
            No Certificates Attached
          </span>
        </div>

        <div className="p-3.5 rounded-lg border border-dashed border-[#D4D4D8] bg-[#FAFAFA] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-bold text-[#111111]">
              No experience, education, or training certificates attached in this CV
            </p>
            <p className="text-[11px] text-[#52525B] leading-snug">
              Want to verify job positions, education/degrees, years of experience, or training
              credentials? Upload the certificate file(s) and we will process them automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onAttachCertificates}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg shrink-0 cursor-pointer transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Certificates &amp; Process
          </button>
        </div>

        {verification.missingCertificates.length > 0 && (
          <div className="text-[11px] text-[#52525B] space-y-1">
            <span className="font-semibold text-[#323233]">
              Claimed roles / credentials in CV without attached proof yet:
            </span>
            <p className="text-[#646469] leading-snug">
              {verification.missingCertificates.slice(0, 6).join(' · ')}
            </p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {hasIssues ? (
            <ShieldAlert
              className={`w-4 h-4 shrink-0 ${hasMismatch ? 'text-[#DC2626]' : 'text-[#D97706]'}`}
            />
          ) : (
            <ShieldCheck className="w-4 h-4 shrink-0 text-[#059669]" />
          )}
          <h5 className="font-display text-xs font-bold uppercase tracking-wide text-[#323233]">
            Employment, Education &amp; Certificate Verification
          </h5>
          {verification.certificatePagesDetected && (
            <span className="px-1.5 py-0.5 text-[10px] font-medium bg-[#F4F4F5] text-[#52525B] rounded">
              {verification.certificatePagesDetected}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="px-2 py-0.5 text-[10px] font-bold bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0] rounded-md">
            {verification.verifiedCount} Matched
          </span>
          {verification.mismatchCount > 0 && (
            <span className="px-2 py-0.5 text-[10px] font-bold bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA] rounded-md">
              {verification.mismatchCount} Mismatch
            </span>
          )}
          {verification.missingCount > 0 && (
            <span className="px-2 py-0.5 text-[10px] font-bold bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A] rounded-md">
              {verification.missingCount} Missing
            </span>
          )}
          <button
            type="button"
            onClick={onAttachCertificates}
            className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded-md cursor-pointer"
          >
            <Upload className="w-3 h-3" />
            Add Certificates
          </button>
        </div>
      </div>

      {verification.verdict && (
        <div className={`p-2.5 rounded-lg border text-xs leading-snug ${verdictToneClasses}`}>
          {verification.verdict}
        </div>
      )}

      {verification.employmentChecks.length > 0 && (
        <div className="space-y-2.5">
          {verification.employmentChecks.map((check, idx) => {
            const isMismatch = check.status === 'Mismatch';
            const isMissing = check.status === 'Missing Certificate';
            const cardBorder = isMismatch
              ? 'border-[#FECACA] bg-[#FEF2F2]/40'
              : isMissing || check.status === 'Partial'
                ? 'border-[#FDE68A] bg-[#FFFBEB]/40'
                : 'border-[#E4E4E7] bg-[#FAFAFA]';

            return (
              <div
                key={`${check.employerOrIssuer}-${idx}`}
                className={`rounded-lg border p-3 space-y-2 ${cardBorder}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    {check.checkType && (
                      <span
                        className={`px-1.5 py-0.5 text-[10px] font-semibold border rounded shrink-0 ${getCheckTypeBadgeClasses(
                          check.checkType
                        )}`}
                      >
                        {check.checkType}
                      </span>
                    )}
                    <span className="text-xs font-bold text-[#111111]">
                      {check.employerOrIssuer}
                    </span>
                    {check.certificateEvidence && (
                      <span className="text-[10px] text-[#646469]">
                        ({check.certificateEvidence})
                      </span>
                    )}
                  </div>
                  <span
                    className={`px-2 py-0.5 text-[10px] font-bold border rounded-md shrink-0 ${getVerificationBadgeClasses(
                      check.status
                    )}`}
                  >
                    {check.status}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                  <div className="bg-white border border-[#E4E4E7] rounded-md p-2 space-y-0.5">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-[#646469]">
                      CV / Resume Claim
                    </div>
                    <div className="font-semibold text-[#111111]">
                      {check.cvPositionTitle || 'Not specified'}
                    </div>
                    <div className="text-[#52525B]">
                      {check.cvPeriodAndYears || 'Dates not specified'}
                    </div>
                  </div>

                  <div
                    className={`border rounded-md p-2 space-y-0.5 ${
                      isMismatch
                        ? 'bg-[#FEF2F2] border-[#FECACA]'
                        : isMissing
                          ? 'bg-[#FFFBEB] border-[#FDE68A]'
                          : 'bg-white border-[#E4E4E7]'
                    }`}
                  >
                    <div className="text-[10px] font-bold uppercase tracking-wide text-[#646469]">
                      Attached Certificate
                    </div>
                    <div
                      className={`font-semibold ${
                        isMismatch
                          ? 'text-[#991B1B]'
                          : isMissing
                            ? 'text-[#92400E]'
                            : 'text-[#111111]'
                      }`}
                    >
                      {check.certificatePositionTitle || 'No certificate attached'}
                    </div>
                    <div className="text-[#52525B]">
                      {check.certificatePeriodAndYears || '—'}
                    </div>
                  </div>
                </div>

                {check.discrepancyNote && (
                  <p
                    className={`text-[11px] leading-snug font-medium ${
                      isMismatch
                        ? 'text-[#991B1B]'
                        : isMissing || check.status === 'Partial'
                          ? 'text-[#92400E]'
                          : 'text-[#3F3F46]'
                    }`}
                  >
                    {check.discrepancyNote}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {verification.missingCertificates.length > 0 && (
        <div className="p-3 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[#92400E]">
            <AlertTriangle className="w-3.5 h-3.5 text-[#D97706]" />
            Missing / Unverified Certificates ({verification.missingCertificates.length})
          </div>
          <ul className="space-y-1 text-xs text-[#78350F] list-disc list-inside">
            {verification.missingCertificates.map((item, idx) => (
              <li key={idx} className="leading-snug">
                {item}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

