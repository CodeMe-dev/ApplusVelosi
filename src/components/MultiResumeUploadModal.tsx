import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FilePlus2,
  FileText,
  FileUp,
  FolderOpen,
  Loader2,
  RefreshCw,
  Save,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import { formatFriendlyFirestoreError } from '../firebase';
import {
  createCVTrackerRecord,
  STANDARD_MASTER_DATA_CATALOG,
} from '../services/firestoreService';
import {
  EMPTY_CV_TRACKER_FIELDS,
  hasClearedRecruitmentCvReview,
  isRecruitmentCvReviewPending,
  type CVTrackerBaseFields,
} from '../types/mobilization';
import {
  calculateAgeFromBirthday,
  formatDepartmentList,
  getPrimaryDepartment,
  HIRING_PROCESS_STATUS_OPTIONS,
  isSaudiNationality,
  mergeUniqueDropdownOptions,
  normalizeBirthdayToIso,
  parseDepartmentList,
  capitalizeUserTextOnCommit,
} from '../utils/textFormat';
import {
  ensureDirPermission,
  isCrossOriginPickerError,
  isEmbeddedInIframe,
  loadCVPipelineBaseDirHandle,
  replaceCandidateLocalFiles,
  saveCVPipelineBaseDirHandle,
  triggerBrowserFileDownload,
  writeCVPipelineDocsToLocalDir,
  type LocalDirHandleLike,
} from '../utils/localCandidateDocs';
import {
  buildMoveDownloadsToCVPipelineCommand,
  CV_PIPELINE_SHAREPOINT_ROOT_URL,
} from '../utils/candidateFolder';
import { copyTextReliably } from '../utils/requestPrintAndEmail';
import { SmartDroplistControl } from './SmartDroplistControl';
import { prepareResumePayload } from '../utils/resumePayloadPrep';

interface ParsedResumeResponse {
  candidateName: string;
  nationality: string;
  birthday: string;
  age: string;
  totalYearsExperience: string;
  education: string;
  email: string;
  contactNumber: string;
  driverLicense: string;
  recruitmentCvReviewRemarks: string;
  currentLocation: string;
  yearsExperience: string;
  certifications: string[];
  fileName: string;
}

type BatchRowStatus = 'queued' | 'parsing' | 'ready' | 'error' | 'saved';

interface MultiResumeItem {
  id: string;
  file: File;
  status: BatchRowStatus;
  selected: boolean;
  errorMsg?: string;
  filledCount: number;
  currentLocation: string;
  certifications: string[];
  fields: {
    candidateName: string;
    departments: string;
    positionApplied: string;
    positionLevel: string;
    priority: string;
    nationality: string;
    birthday: string;
    age: string;
    totalYearsExperience: string;
    education: string;
    email: string;
    contactNumber: string;
    driverLicense: string;
    recruiter: string;
    sourceAgent: string;
    coordinator: string;
    statusOfHiringProcess: string;
    eta: string;
    departmentEvaluationResult: string;
    recruitmentCvReviewResult: string;
    recruitmentCvReviewRemarks: string;
  };
}

interface MultiResumeUploadModalProps {
  onClose: () => void;
  initialFiles?: File[];
  onSaved?: (savedCount: number) => void;
  onOpenCVTracker?: () => void;
}

const PARSEABLE_RESUME_EXTS = new Set(['.pdf', '.docx', '.txt', '.png', '.jpg', '.jpeg', '.webp']);
const MAX_CONCURRENT_PARSES = 3;

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

function isSupportedResumeFile(file: File): boolean {
  return PARSEABLE_RESUME_EXTS.has(getFileExtension(file.name));
}

function formatFileSizeKb(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function deriveFallbackCandidateName(fileName: string): string {
  const stem = fileName.replace(/\.[^.]+$/, '');
  const cleaned = stem
    .replace(/\b(cv|resume|curriculum\s*vitae|profile|updated|latest|20\d{2})\b/gi, ' ')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned ? capitalizeUserTextOnCommit(cleaned) : '';
}

function MultiDepartmentPicker({
  value,
  options,
  disabled = false,
  placeholder = 'Select 1 or more...',
  variant = 'row',
  onChange,
}: {
  value: string;
  options: string[];
  disabled?: boolean;
  placeholder?: string;
  variant?: 'default' | 'row';
  onChange: (nextValue: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  const selectedDepts = parseDepartmentList(value);
  const availableDepts = mergeUniqueDropdownOptions(options, selectedDepts);

  function toggleDept(deptName: string) {
    const exists = selectedDepts.some((d) => d.toLowerCase() === deptName.toLowerCase());
    const next = exists
      ? selectedDepts.filter((d) => d.toLowerCase() !== deptName.toLowerCase())
      : [...selectedDepts, deptName];
    onChange(formatDepartmentList(next));
  }

  return (
    <div ref={containerRef} className="relative">
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-expanded={open}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen((prev) => !prev);
          }
        }}
        className={`w-full min-h-[30px] px-2 py-1 text-xs border rounded-lg flex items-center justify-between gap-1.5 ${
          disabled
            ? 'bg-[#F6F6F6] border-[#E3E3E3] cursor-not-allowed'
            : open
              ? 'bg-white border-[#FF6900] ring-1 ring-[#FF6900]/30 cursor-pointer'
              : variant === 'row'
                ? 'bg-[#FFFDF9] border-[#FFD2B3] hover:border-[#FF6900] cursor-pointer'
                : 'bg-white border-[#E3E3E3] hover:border-[#D4D4D8] cursor-pointer'
        }`}
      >
        <div className="flex flex-wrap items-center gap-1 min-w-0 flex-1">
          {selectedDepts.length === 0 ? (
            <span className="text-[#94A3B8] text-xs truncate">{placeholder}</span>
          ) : (
            selectedDepts.map((dept) => (
              <span
                key={dept}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold bg-[#FFF4ED] text-[#C84D00] border border-[#FFD2B3] rounded"
              >
                <span>{dept}</span>
                {!disabled && (
                  <button
                    type="button"
                    aria-label={`Remove ${dept}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleDept(dept);
                    }}
                    className="text-[#C84D00] hover:text-[#9A3412] cursor-pointer"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                )}
              </span>
            ))
          )}
        </div>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[#646469] shrink-0 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </div>

      {open && !disabled && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute left-0 right-0 min-w-[200px] mt-1 bg-white border border-[#E3E3E3] rounded-xl shadow-xl z-50 p-2 space-y-1.5"
        >
          <div className="max-h-44 overflow-y-auto space-y-0.5 pr-1">
            {availableDepts.map((dept) => {
              const isChecked = selectedDepts.some(
                (d) => d.toLowerCase() === dept.toLowerCase()
              );
              return (
                <label
                  key={dept}
                  className={`flex items-center gap-2 px-2 py-1 rounded-md text-xs cursor-pointer transition-colors ${
                    isChecked
                      ? 'bg-[#FFF4ED] text-[#111111] font-semibold'
                      : 'text-[#323233] hover:bg-[#F6F6F6]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => toggleDept(dept)}
                    className="rounded border-[#D4D4D8] accent-[#FF6900]"
                  />
                  <span className="truncate">{dept}</span>
                </label>
              );
            })}
          </div>

          <div className="pt-1.5 border-t border-[#F0F0F0] text-[10px] text-[#646469]">
            Synced from Departments directory.
          </div>

          <div className="flex items-center justify-between pt-0.5 text-[11px]">
            {selectedDepts.length > 0 ? (
              <button
                type="button"
                onClick={() => onChange('')}
                className="text-[#646469] hover:text-[#B91C1C] font-medium cursor-pointer"
              >
                Clear all
              </button>
            ) : (
              <span className="text-[#646469]">Multi-select</span>
            )}
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="px-2 py-0.5 font-semibold text-white bg-[#2C2C31] hover:bg-[#1E1E22] rounded cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function MultiResumeUploadModal({
  onClose,
  initialFiles,
  onSaved,
  onOpenCVTracker,
}: MultiResumeUploadModalProps) {
  const {
    profile,
    cvTracker,
    criticalPositions,
    departmentDirectory,
    getDropdownOptions,
    resolveAssignedSalt,
    notify,
  } = useAppData();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [items, setItems] = useState<MultiResumeItem[]>([]);
  const [savingAll, setSavingAll] = useState(false);
  const [savedSummary, setSavedSummary] = useState<{
    count: number;
    diskSavedCount: number;
    skippedDuplicates: number;
    pendingReviewCount: number;
    releasedCount: number;
    diskFolderName?: string;
  } | null>(null);

  const [pipelineDirHandle, setPipelineDirHandle] = useState<LocalDirHandleLike | null>(null);
  const [pipelineDirReady, setPipelineDirReady] = useState(false);
  const [connectingFolder, setConnectingFolder] = useState(false);
  const [iframeBlocked, setIframeBlocked] = useState(() => isEmbeddedInIframe());
  const [copiedMoveScript, setCopiedMoveScript] = useState(false);
  const [lastSavedDiskRows, setLastSavedDiskRows] = useState<
    Array<{ department: string; candidateName: string; file: File }>
  >([]);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const fullTabUrl = useMemo(
    () => (typeof window !== 'undefined' ? window.location.href : '#'),
    []
  );

  useEffect(() => {
    let active = true;
    void loadCVPipelineBaseDirHandle().then(async (handle) => {
      if (!active || !handle) return;
      setPipelineDirHandle(handle);
      try {
        const perm =
          typeof handle.queryPermission === 'function'
            ? await handle.queryPermission({ mode: 'readwrite' })
            : 'granted';
        if (active) setPipelineDirReady(perm === 'granted');
      } catch {
        if (active) setPipelineDirReady(false);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleConnectPipelineFolder(forcePickNew = false): Promise<LocalDirHandleLike | null> {
    if (isEmbeddedInIframe()) {
      setIframeBlocked(true);
      notify(
        'info',
        'Chrome blocks folder picking inside the preview frame. Click "Open in Full Tab" to connect your CV Pipeline folder directly.'
      );
      return null;
    }

    setConnectingFolder(true);
    try {
      let handle = forcePickNew ? null : pipelineDirHandle;
      if (!handle) {
        const picker = (
          window as Window & {
            showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<LocalDirHandleLike>;
          }
        ).showDirectoryPicker;
        if (typeof picker !== 'function') {
          notify(
            'error',
            'Direct local folder saving requires Chrome or Edge opened in a full browser tab.'
          );
          return null;
        }
        handle = await picker({ mode: 'readwrite' });
        setPipelineDirHandle(handle);
        await saveCVPipelineBaseDirHandle(handle);
      }

      const granted = await ensureDirPermission(handle, 'readwrite', true);
      setPipelineDirReady(granted);
      if (!granted) {
        notify('error', 'Folder write permission was not granted.');
        return null;
      }

      notify(
        'success',
        `Connected "${handle.name}" — uploaded CVs will save into CV Pipeline\\<Department>\\<Candidate>.`
      );
      return handle;
    } catch (err) {
      if (isCrossOriginPickerError(err)) {
        setIframeBlocked(true);
        notify(
          'info',
          'Chrome blocks folder picking inside the preview frame. Click "Open in Full Tab" to connect your CV Pipeline folder directly.'
        );
        return null;
      }
      const msg = err instanceof Error ? err.message : '';
      if (msg && !/abort|cancel/i.test(msg)) {
        notify('error', `Could not connect folder: ${msg}`);
      }
      return null;
    } finally {
      setConnectingFolder(false);
    }
  }

  function handleDownloadUnsavedDiskRows() {
    if (lastSavedDiskRows.length === 0) return;
    for (const entry of lastSavedDiskRows) {
      triggerBrowserFileDownload(entry.file, entry.file.name);
    }
    notify(
      'success',
      `Downloaded ${lastSavedDiskRows.length} CV file${lastSavedDiskRows.length === 1 ? '' : 's'} to your Downloads folder. Click "Copy Move Script" to auto-create CV Pipeline and move them straight in.`
    );
  }

  async function handleCopyMoveDownloadsScript() {
    if (lastSavedDiskRows.length === 0) return;
    const cmd = buildMoveDownloadsToCVPipelineCommand(
      lastSavedDiskRows.map((entry) => ({
        department: entry.department,
        candidateName: entry.candidateName,
        fileName: entry.file.name,
        role: 'resume',
      }))
    );
    if (!cmd) return;
    const ok = await copyTextReliably(cmd);
    if (ok) {
      setCopiedMoveScript(true);
      setTimeout(() => setCopiedMoveScript(false), 3500);
      notify(
        'success',
        'Copied move script! Paste in Windows PowerShell (Win + X → Terminal) to auto-create CV Pipeline and move your downloaded CVs straight in.'
      );
    } else {
      notify('error', 'Could not copy script to clipboard.');
    }
  }

  async function handleFlushSavedRowsToDisk() {
    if (lastSavedDiskRows.length === 0) return;
    const handle = await handleConnectPipelineFolder(false);
    if (!handle) return;
    let written = 0;
    for (const entry of lastSavedDiskRows) {
      try {
        await writeCVPipelineDocsToLocalDir({
          baseHandle: handle,
          department: entry.department,
          candidateName: entry.candidateName,
          organizeSubfolders: true,
          docs: [{ file: entry.file, role: 'resume' }],
        });
        written += 1;
      } catch {
        // Continue writing remaining CVs
      }
    }
    if (written > 0) {
      setSavedSummary((prev) =>
        prev ? { ...prev, diskSavedCount: written, diskFolderName: handle.name } : prev
      );
      setLastSavedDiskRows([]);
      notify(
        'success',
        `Saved ${written} CV file${written === 1 ? '' : 's'} into "${handle.name}" (CV Pipeline).`
      );
    }
  }

  const [showBatchDefaults, setShowBatchDefaults] = useState(false);

  // Batch default assignments (optional — can be applied to all blank rows or all rows)
  const [defaultDepartment, setDefaultDepartment] = useState('');
  const [defaultPosition, setDefaultPosition] = useState('');
  const [defaultPositionLevel, setDefaultPositionLevel] = useState('');
  const [defaultPriority, setDefaultPriority] = useState('');
  const [defaultRecruiter, setDefaultRecruiter] = useState('');
  const [defaultSourceAgent, setDefaultSourceAgent] = useState('');
  const [defaultCoordinator, setDefaultCoordinator] = useState('');
  const [defaultStatusOfHiringProcess, setDefaultStatusOfHiringProcess] = useState('');
  const [defaultEta, setDefaultEta] = useState('');
  const [defaultDeptEvaluationResult, setDefaultDeptEvaluationResult] = useState('');
  const [defaultCvReviewResult, setDefaultCvReviewResult] = useState('');

  const activeDefaultCount = [
    defaultDepartment,
    defaultPosition,
    defaultPositionLevel,
    defaultPriority,
    defaultRecruiter,
    defaultSourceAgent,
    defaultCoordinator,
    defaultStatusOfHiringProcess,
    defaultEta,
    defaultDeptEvaluationResult,
    defaultCvReviewResult,
  ].filter((v) => v.trim().length > 0).length;

  const activeWorkerCountRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Departments sourced strictly from the Departments directory (with seed fallback before lazy load);
  // other dropdown options sync with Master Data, Critical Positions & CV Tracker.
  const optionsMap = useMemo(() => {
    const deptSource =
      departmentDirectory.length > 0 ? departmentDirectory : DEPARTMENT_DIRECTORY_SEED;
    return {
      departments: mergeUniqueDropdownOptions(deptSource.map((d) => d.department)),
      positions: mergeUniqueDropdownOptions(
        getDropdownOptions('positions'),
        criticalPositions.map((p) => p.position),
        cvTracker.map((r) => r.positionApplied),
        STANDARD_MASTER_DATA_CATALOG.positions
      ),
      positionLevels: mergeUniqueDropdownOptions(
        ['Not Applicable'],
        criticalPositions.map((p) => p.position)
      ),
      priorities: ['Normal', 'Top'],
      nationalities: mergeUniqueDropdownOptions(
        getDropdownOptions('nationalities'),
        cvTracker.map((r) => r.nationality),
        STANDARD_MASTER_DATA_CATALOG.nationalities
      ),
      driverLicenses: mergeUniqueDropdownOptions(
        getDropdownOptions('driving_license'),
        ['Valid KSA', 'Valid GCC', 'Valid UAE', 'Home Country', 'International', 'None'],
        cvTracker.map((r) => r.driverLicense),
        STANDARD_MASTER_DATA_CATALOG.driving_license
      ),
      recruiters: mergeUniqueDropdownOptions(
        profile?.displayName ? [profile.displayName] : [],
        cvTracker.map((r) => r.recruiter)
      ),
      coordinators: mergeUniqueDropdownOptions(
        profile?.displayName ? [profile.displayName] : [],
        cvTracker.map((r) => r.coordinator)
      ),
      sources: mergeUniqueDropdownOptions(
        getDropdownOptions('sources'),
        cvTracker.map((r) => r.sourceAgent),
        STANDARD_MASTER_DATA_CATALOG.sources
      ),
      hiringStatuses: [...HIRING_PROCESS_STATUS_OPTIONS],
      etas: mergeUniqueDropdownOptions(cvTracker.map((r) => r.eta)),
      deptEvaluationResults: mergeUniqueDropdownOptions(
        [
          'Department Evaluation - Accepted',
          'Department Evaluation - Pending',
          'Department Evaluation - Rejected',
          'Shortlisted',
          'Selected',
          'On Hold',
          'Rejected',
        ],
        cvTracker.map((r) => r.departmentEvaluationResult)
      ),
      cvReviewResults: mergeUniqueDropdownOptions(
        [
          'CV is Suitable',
          'Shortlisted',
          'Suitable',
          'Pending Review',
          'On Hold',
          'Rejected',
          'CV Not Suitable',
        ],
        cvTracker.map((r) => r.recruitmentCvReviewResult)
      ),
    };
  }, [
    departmentDirectory,
    getDropdownOptions,
    criticalPositions,
    cvTracker,
    profile?.displayName,
  ]);

  const normalizeCandidateKey = (value: string) =>
    value.trim().replace(/\s+/g, ' ').toLowerCase();

  // Existing CV Tracker emails and names for duplicate detection
  const existingKeys = useMemo(() => {
    const emails = new Set<string>();
    const names = new Set<string>();
    for (const r of cvTracker) {
      const em = (r.email || '').trim().toLowerCase();
      const nm = normalizeCandidateKey(r.candidateName || '');
      if (em) emails.add(em);
      if (nm) names.add(nm);
    }
    return { emails, names };
  }, [cvTracker]);

  // Duplicate detection against both existing CV Tracker records and other rows in this batch
  const duplicateReasonByRowId = useMemo(() => {
    const map = new Map<string, string>();
    const seenBatchEmails = new Map<string, number>();
    const seenBatchNames = new Map<string, number>();

    items.forEach((item, idx) => {
      if (item.status === 'saved') return;
      const em = item.fields.email.trim().toLowerCase();
      const nm = normalizeCandidateKey(item.fields.candidateName);

      if (em && existingKeys.emails.has(em)) {
        map.set(item.id, `Email already exists in CV Tracker (${em})`);
        return;
      }
      if (nm && existingKeys.names.has(nm)) {
        map.set(item.id, 'Candidate name already exists in CV Tracker');
        return;
      }
      if (em && seenBatchEmails.has(em)) {
        map.set(item.id, `Duplicate email in upload list (same as #${seenBatchEmails.get(em)! + 1})`);
        return;
      }
      if (nm && seenBatchNames.has(nm)) {
        map.set(item.id, `Duplicate name in upload list (same as #${seenBatchNames.get(nm)! + 1})`);
        return;
      }

      if (em) seenBatchEmails.set(em, idx);
      if (nm) seenBatchNames.set(nm, idx);
    });

    return map;
  }, [items, existingKeys]);

  function getMissingRequiredFields(item: MultiResumeItem): string[] {
    const f = item.fields;
    const missing: string[] = [];
    const resolvedAge = (calculateAgeFromBirthday(f.birthday) || f.age).trim();

    if (!f.candidateName.trim()) missing.push('Candidate Name');
    if (!f.nationality.trim()) missing.push('Nationality');
    if (!f.email.trim()) missing.push('Email');
    if (!f.contactNumber.trim()) missing.push('Contact Number');
    if (!f.totalYearsExperience.trim()) missing.push('Total Years of Experience');
    if (!f.driverLicense.trim()) missing.push('Driver License');
    if (!f.education.trim()) missing.push('Education');
    if (!f.birthday.trim()) missing.push('Birthday');
    if (!resolvedAge) missing.push('Age');
    if (!f.positionApplied.trim()) missing.push('Position Applied');
    if (!f.positionLevel.trim()) missing.push('Position Level');
    if (parseDepartmentList(f.departments).length === 0) missing.push('Departments');
    if (!f.priority.trim()) missing.push('Priority');
    if (!f.recruiter.trim()) missing.push('Recruiter');
    if (!f.sourceAgent.trim()) missing.push('Source / Agent');
    if (!f.statusOfHiringProcess.trim()) missing.push('Status of Hiring Process');
    if (!f.eta.trim()) missing.push('ETA');
    if (!f.departmentEvaluationResult.trim()) missing.push('Department Evaluation Result');
    if (!f.recruitmentCvReviewRemarks.trim()) missing.push('CV Review Remarks');

    return missing;
  }

  function findDuplicateReason(item: MultiResumeItem): string | null {
    return duplicateReasonByRowId.get(item.id) || null;
  }

  function addFilesToQueue(fileList: FileList | File[] | null | undefined) {
    if (!fileList) return;
    const rawFiles = Array.from(fileList);
    if (rawFiles.length === 0) return;

    const unsupported: string[] = [];
    const newItems: MultiResumeItem[] = [];

    setItems((prev) => {
      const existingSignatures = new Set(prev.map((i) => `${i.file.name}::${i.file.size}`));
      for (const file of rawFiles) {
        if (!isSupportedResumeFile(file)) {
          unsupported.push(file.name);
          continue;
        }
        const sig = `${file.name}::${file.size}`;
        if (existingSignatures.has(sig)) continue;
        existingSignatures.add(sig);

        newItems.push({
          id: `mcv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          file,
          status: 'queued',
          selected: true,
          filledCount: 0,
          currentLocation: '',
          certifications: [],
          fields: {
            candidateName: '',
            departments: defaultDepartment.trim(),
            positionApplied: defaultPosition.trim(),
            positionLevel: defaultPositionLevel.trim(),
            priority: defaultPriority.trim(),
            nationality: '',
            birthday: '',
            age: '',
            totalYearsExperience: '',
            education: '',
            email: '',
            contactNumber: '',
            driverLicense: '',
            recruiter: defaultRecruiter.trim(),
            sourceAgent: defaultSourceAgent.trim(),
            coordinator: defaultCoordinator.trim(),
            statusOfHiringProcess: defaultStatusOfHiringProcess.trim(),
            eta: defaultEta.trim(),
            departmentEvaluationResult: defaultDeptEvaluationResult.trim(),
            recruitmentCvReviewResult: defaultCvReviewResult.trim(),
            recruitmentCvReviewRemarks: '',
          },
        });
      }
      return [...prev, ...newItems];
    });

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }

    if (unsupported.length > 0) {
      notify(
        'info',
        `Skipped unsupported file${unsupported.length === 1 ? '' : 's'} (${unsupported.slice(0, 3).join(', ')}). Supported: PDF, DOCX, TXT, PNG, JPG, WEBP.`
      );
    }
    if (newItems.length > 0) {
      setSavedSummary(null);
    }
  }

  // Seed initialFiles on open if provided (e.g. from Add Candidate modal dropzone)
  const seededInitialRef = useRef(false);
  useEffect(() => {
    if (seededInitialRef.current) return;
    if (initialFiles && initialFiles.length > 0) {
      seededInitialRef.current = true;
      addFilesToQueue(initialFiles);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFiles]);

  // Worker effect: automatically parse queued resumes with bounded concurrency
  useEffect(() => {
    const queued = items.filter((i) => i.status === 'queued');
    if (queued.length === 0) return;
    if (activeWorkerCountRef.current >= MAX_CONCURRENT_PARSES) return;

    const slotsAvailable = MAX_CONCURRENT_PARSES - activeWorkerCountRef.current;
    const toStart = queued.slice(0, slotsAvailable);

    for (const targetItem of toStart) {
      activeWorkerCountRef.current += 1;
      setItems((prev) =>
        prev.map((row) =>
          row.id === targetItem.id ? { ...row, status: 'parsing', errorMsg: undefined } : row
        )
      );

      void (async () => {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 45000);
        try {
          const prepared = await prepareResumePayload(targetItem.file, targetItem.file.name);
          let response: Response;
          if (prepared.mode === 'extracted') {
            response = await fetch('/api/cv-tracker/parse-resume', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
              },
              body: JSON.stringify({
                fileName: prepared.fileName,
                extractedText: prepared.extractedText || '',
                pageImages: prepared.pageImages || [],
              }),
              signal: controller.signal,
            });
          } else {
            const body = new FormData();
            body.append('resume', targetItem.file);

            response = await fetch('/api/cv-tracker/parse-resume', {
              method: 'POST',
              headers: {
                'X-Requested-With': 'XMLHttpRequest',
              },
              body,
              signal: controller.signal,
            });
          }

          const payload = (await response.json().catch(() => ({}))) as {
            data?: ParsedResumeResponse;
            error?: string;
          };

          if (!response.ok || !payload.data) {
            throw new Error(
              payload.error ||
                (response.status === 413
                  ? 'File is too large to parse directly.'
                  : response.status >= 502
                    ? 'Resume parsing took too long on this file. Please click Retry.'
                    : 'Could not extract details from this resume.')
            );
          }

          const extracted = payload.data;
          const matchedNationality =
            optionsMap.nationalities.find(
              (opt) => opt.toLowerCase() === extracted.nationality.toLowerCase()
            ) || extracted.nationality;
          const matchedDriverLicense =
            optionsMap.driverLicenses.find(
              (opt) => opt.toLowerCase() === extracted.driverLicense.toLowerCase()
            ) || extracted.driverLicense;
          const exp = extracted.totalYearsExperience || extracted.yearsExperience;
          const resolvedName =
            extracted.candidateName || deriveFallbackCandidateName(targetItem.file.name);

          const parsedBirthday = normalizeBirthdayToIso(extracted.birthday);
          const derivedAge = calculateAgeFromBirthday(parsedBirthday) || extracted.age;

          let filledCount = 0;
          if (extracted.candidateName) filledCount += 1;
          if (matchedNationality) filledCount += 1;
          if (parsedBirthday) filledCount += 1;
          if (derivedAge) filledCount += 1;
          if (exp) filledCount += 1;
          if (extracted.education) filledCount += 1;
          if (extracted.email) filledCount += 1;
          if (extracted.contactNumber) filledCount += 1;
          if (matchedDriverLicense) filledCount += 1;

          const isDupEmail =
            Boolean(extracted.email) &&
            existingKeys.emails.has(extracted.email.trim().toLowerCase());
          const isDupName =
            Boolean(resolvedName) &&
            existingKeys.names.has(resolvedName.trim().toLowerCase());

          if (!mountedRef.current) return;
          setItems((prev) =>
            prev.map((row) => {
              if (row.id !== targetItem.id) return row;
              const nextBirthday = row.fields.birthday || parsedBirthday;
              const nextAge = nextBirthday
                ? calculateAgeFromBirthday(nextBirthday) || derivedAge
                : row.fields.age || derivedAge;
              const nextNationality = row.fields.nationality || matchedNationality;
              const nextStatusOfHiringProcess = isSaudiNationality(nextNationality)
                ? 'Saudi'
                : row.fields.statusOfHiringProcess;
              return {
                ...row,
                status: 'ready',
                selected: !(isDupEmail || isDupName),
                filledCount,
                currentLocation: extracted.currentLocation || '',
                certifications: extracted.certifications || [],
                fields: {
                  ...row.fields,
                  candidateName: row.fields.candidateName || resolvedName,
                  nationality: nextNationality,
                  statusOfHiringProcess: nextStatusOfHiringProcess,
                  birthday: nextBirthday,
                  age: nextAge,
                  totalYearsExperience: row.fields.totalYearsExperience || exp,
                  education: row.fields.education || extracted.education,
                  email: row.fields.email || extracted.email,
                  contactNumber: row.fields.contactNumber || extracted.contactNumber,
                  driverLicense: row.fields.driverLicense || matchedDriverLicense,
                  recruitmentCvReviewRemarks:
                    row.fields.recruitmentCvReviewRemarks ||
                    extracted.recruitmentCvReviewRemarks,
                },
              };
            })
          );
        } catch (err) {
          if (!mountedRef.current) return;
          const raw = err instanceof Error ? err.message : 'Failed to parse resume.';
          const isAbort = err instanceof Error && err.name === 'AbortError';
          const msg = isAbort
            ? 'Resume parsing timed out on this file. Please click Retry or fill fields manually.'
            : /failed to fetch|networkerror|load failed/i.test(raw)
              ? 'Connection to the resume parser was interrupted. Please click Retry.'
              : raw;
          setItems((prev) =>
            prev.map((row) =>
              row.id === targetItem.id
                ? {
                    ...row,
                    status: 'error',
                    errorMsg: msg,
                    fields: {
                      ...row.fields,
                      candidateName:
                        row.fields.candidateName ||
                        deriveFallbackCandidateName(targetItem.file.name),
                    },
                  }
                : row
            )
          );
        } finally {
          clearTimeout(timeoutId);
          activeWorkerCountRef.current = Math.max(0, activeWorkerCountRef.current - 1);
        }
      })();
    }
  }, [items, optionsMap.nationalities, optionsMap.driverLicenses, existingKeys]);

  function updateRowField(
    rowId: string,
    key: keyof MultiResumeItem['fields'],
    value: string
  ) {
    setItems((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        if (key === 'birthday') {
          return {
            ...row,
            fields: {
              ...row.fields,
              birthday: value,
              age: calculateAgeFromBirthday(value),
            },
          };
        }
        if (key === 'nationality' && isSaudiNationality(value)) {
          return {
            ...row,
            fields: {
              ...row.fields,
              nationality: value,
              statusOfHiringProcess: 'Saudi',
            },
          };
        }
        return {
          ...row,
          fields: {
            ...row.fields,
            [key]: value,
          },
        };
      })
    );
  }

  function applyDefaultsToRows(overwriteExisting = false) {
    setItems((prev) =>
      prev.map((row) => {
        if (row.status === 'saved') return row;
        const pick = (current: string, fallback: string, neverOverwrite = false) => {
          const next = fallback.trim();
          if (!next) return current;
          if (current.trim() && (neverOverwrite || !overwriteExisting)) return current;
          return next;
        };
        return {
          ...row,
          fields: {
            ...row.fields,
            departments: pick(row.fields.departments, defaultDepartment),
            positionApplied: pick(row.fields.positionApplied, defaultPosition),
            positionLevel: pick(row.fields.positionLevel, defaultPositionLevel),
            priority: pick(row.fields.priority, defaultPriority),
            // Recruiter & Source/Agent never rewrite existing row values below
            recruiter: pick(row.fields.recruiter, defaultRecruiter, true),
            sourceAgent: pick(row.fields.sourceAgent, defaultSourceAgent, true),
            coordinator: pick(row.fields.coordinator, defaultCoordinator),
            statusOfHiringProcess: pick(
              row.fields.statusOfHiringProcess,
              defaultStatusOfHiringProcess
            ),
            eta: pick(row.fields.eta, defaultEta),
            departmentEvaluationResult: pick(
              row.fields.departmentEvaluationResult,
              defaultDeptEvaluationResult
            ),
            recruitmentCvReviewResult: pick(
              row.fields.recruitmentCvReviewResult,
              defaultCvReviewResult
            ),
          },
        };
      })
    );
    notify(
      'info',
      overwriteExisting
        ? 'Applied batch defaults (existing Recruiter / Source values and blank defaults were preserved).'
        : 'Filled blank fields from batch defaults without rewriting existing data.'
    );
  }

  function retryParseRow(rowId: string) {
    setItems((prev) =>
      prev.map((row) =>
        row.id === rowId ? { ...row, status: 'queued', errorMsg: undefined } : row
      )
    );
  }

  function removeRow(rowId: string) {
    setItems((prev) => prev.filter((row) => row.id !== rowId));
  }

  const counts = useMemo(() => {
    let queuedOrParsing = 0;
    let ready = 0;
    let errored = 0;
    let saved = 0;
    let duplicateCount = 0;
    let selectedForSave = 0;
    let selectedMissingCount = 0;
    let readyToSaveCount = 0;

    for (const r of items) {
      if (r.status === 'queued' || r.status === 'parsing') queuedOrParsing += 1;
      else if (r.status === 'ready') ready += 1;
      else if (r.status === 'error') errored += 1;
      else if (r.status === 'saved') saved += 1;

      const isActiveRow =
        r.status !== 'saved' && r.status !== 'queued' && r.status !== 'parsing';
      const isDup = isActiveRow && duplicateReasonByRowId.has(r.id);
      if (isDup) duplicateCount += 1;

      if (r.selected && isActiveRow && !isDup) {
        selectedForSave += 1;
        const missing = getMissingRequiredFields(r);
        if (missing.length > 0) {
          selectedMissingCount += 1;
        } else {
          readyToSaveCount += 1;
        }
      }
    }

    return {
      total: items.length,
      queuedOrParsing,
      ready,
      errored,
      saved,
      duplicateCount,
      selectedForSave,
      selectedMissingCount,
      readyToSaveCount,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, duplicateReasonByRowId]);

  async function handleSaveSelectedCandidates() {
    if (!profile || savingAll) return;

    const checkedActiveRows = items.filter(
      (r) =>
        r.selected &&
        r.status !== 'saved' &&
        r.status !== 'queued' &&
        r.status !== 'parsing'
    );

    if (checkedActiveRows.length === 0) {
      notify('error', 'Select at least one non-duplicate candidate with all fields filled before saving.');
      return;
    }

    // Hard block if any selected row already exists in CV Tracker or is duplicated in this batch
    const duplicateRow = checkedActiveRows.find((r) => duplicateReasonByRowId.has(r.id));
    if (duplicateRow) {
      const reason = duplicateReasonByRowId.get(duplicateRow.id);
      notify(
        'error',
        `Cannot save "${duplicateRow.fields.candidateName || duplicateRow.file.name}": ${reason}.`
      );
      return;
    }

    // Hard block if any selected row has any missing required field
    const incompleteRow = checkedActiveRows.find((r) => getMissingRequiredFields(r).length > 0);
    if (incompleteRow) {
      const missing = getMissingRequiredFields(incompleteRow);
      notify(
        'error',
        `All fields are mandatory. "${incompleteRow.fields.candidateName || incompleteRow.file.name}" is missing: ${missing.slice(0, 4).join(', ')}${missing.length > 4 ? ` (+${missing.length - 4} more)` : ''}.`
      );
      return;
    }

    const toSave = checkedActiveRows;

    setSavingAll(true);
    let nextSrNo = cvTracker.reduce((max, r) => (r.srNo > max ? r.srNo : max), 0) + 1;
    const todayIso = new Date().toISOString().slice(0, 10);

    // Resolve CV Pipeline local folder handle ONLY (never fall back to Mobilization/Underprocess)
    let writableLocalDir: LocalDirHandleLike | null = null;
    let diskErrorMsg = '';
    try {
      let candidateDir = pipelineDirHandle;
      if (candidateDir) {
        const ok = await ensureDirPermission(candidateDir, 'readwrite', true);
        setPipelineDirReady(ok);
        if (ok) {
          writableLocalDir = candidateDir;
        } else {
          diskErrorMsg = 'Folder write permission was not granted.';
        }
      } else {
        candidateDir = await loadCVPipelineBaseDirHandle();
        if (candidateDir) {
          const ok = await ensureDirPermission(candidateDir, 'readwrite', true);
          setPipelineDirHandle(candidateDir);
          setPipelineDirReady(ok);
          if (ok) {
            writableLocalDir = candidateDir;
          } else {
            diskErrorMsg = 'Click "Allow Write Access" on the CV Pipeline bar to write files to disk.';
          }
        }
      }
    } catch (permErr) {
      writableLocalDir = null;
      diskErrorMsg =
        permErr instanceof Error ? permErr.message : 'Folder permission request failed.';
    }

    let createdCount = 0;
    let diskSavedCount = 0;
    let pendingReviewSavedCount = 0;
    let releasedSavedCount = 0;
    let firstError = '';
    const unsavedDiskEntries: Array<{ department: string; candidateName: string; file: File }> = [];

    for (const row of toSave) {
      const cleanName = capitalizeUserTextOnCommit(row.fields.candidateName);
      if (!cleanName) continue;

      const resolvedSalt = resolveAssignedSalt(cleanName);

      const payload: CVTrackerBaseFields = {
        ...EMPTY_CV_TRACKER_FIELDS,
        srNo: nextSrNo,
        submissionDate: todayIso,
        saltNumber: resolvedSalt,
        candidateName: cleanName,
        departments: formatDepartmentList(
          parseDepartmentList(row.fields.departments || defaultDepartment)
        ),
        positionApplied: capitalizeUserTextOnCommit(
          row.fields.positionApplied || defaultPosition
        ),
        positionLevel: capitalizeUserTextOnCommit(
          row.fields.positionLevel || defaultPositionLevel
        ),
        priority: capitalizeUserTextOnCommit(
          row.fields.priority || defaultPriority
        ),
        nationality: capitalizeUserTextOnCommit(row.fields.nationality),
        birthday: row.fields.birthday.trim(),
        age: (calculateAgeFromBirthday(row.fields.birthday) || row.fields.age).trim(),
        totalYearsExperience: capitalizeUserTextOnCommit(
          row.fields.totalYearsExperience
        ),
        education: capitalizeUserTextOnCommit(row.fields.education),
        email: row.fields.email.trim().toLowerCase(),
        contactNumber: row.fields.contactNumber.trim(),
        driverLicense: capitalizeUserTextOnCommit(row.fields.driverLicense),
        recruiter: capitalizeUserTextOnCommit(
          row.fields.recruiter || defaultRecruiter
        ),
        sourceAgent: capitalizeUserTextOnCommit(
          row.fields.sourceAgent || defaultSourceAgent
        ),
        coordinator: capitalizeUserTextOnCommit(
          row.fields.coordinator || defaultCoordinator
        ),
        recruitmentCvReviewResult: capitalizeUserTextOnCommit(
          row.fields.recruitmentCvReviewResult || defaultCvReviewResult
        ),
        recruitmentCvReviewRemarks: capitalizeUserTextOnCommit(
          row.fields.recruitmentCvReviewRemarks
        ),
        statusOfHiringProcess: capitalizeUserTextOnCommit(
          row.fields.statusOfHiringProcess ||
            defaultStatusOfHiringProcess ||
            (isSaudiNationality(row.fields.nationality) ? 'Saudi' : '')
        ),
        eta: capitalizeUserTextOnCommit(row.fields.eta || defaultEta),
        departmentEvaluationResult: capitalizeUserTextOnCommit(
          row.fields.departmentEvaluationResult || defaultDeptEvaluationResult
        ),
      };

      try {
        const newId = await createCVTrackerRecord(profile, payload);
        nextSrNo += 1;
        createdCount += 1;
        if (hasClearedRecruitmentCvReview(payload)) {
          releasedSavedCount += 1;
        } else if (isRecruitmentCvReviewPending(payload)) {
          pendingReviewSavedCount += 1;
        }

        let savedLocation = 'Cached in browser (connect CV Pipeline folder to save on PC)';
        let wroteToDisk = false;
        if (writableLocalDir) {
          try {
            const { folderLabel } = await writeCVPipelineDocsToLocalDir({
              baseHandle: writableLocalDir,
              department: getPrimaryDepartment(payload.departments),
              candidateName: payload.candidateName,
              organizeSubfolders: true,
              docs: [{ file: row.file, role: 'resume' }],
            });
            savedLocation = `Saved in ${folderLabel}`;
            diskSavedCount += 1;
            wroteToDisk = true;
          } catch (writeErr) {
            if (!diskErrorMsg) {
              diskErrorMsg =
                writeErr instanceof Error ? writeErr.message : 'Failed writing CV to folder.';
            }
          }
        }
        if (!wroteToDisk) {
          unsavedDiskEntries.push({
            department: getPrimaryDepartment(payload.departments),
            candidateName: payload.candidateName,
            file: row.file,
          });
        }

        try {
          await replaceCandidateLocalFiles(newId, [
            {
              id: `${newId}_resume_${Date.now()}`,
              file: row.file,
              role: 'resume',
              savedLocation,
            },
          ]);
        } catch {
          // Non-blocking vault save
        }

        setItems((prev) =>
          prev.map((item) =>
            item.id === row.id ? { ...item, status: 'saved', selected: false } : item
          )
        );
      } catch (err) {
        if (!firstError) {
          firstError = formatFriendlyFirestoreError(err);
        }
        setItems((prev) =>
          prev.map((item) =>
            item.id === row.id
              ? { ...item, status: 'error', errorMsg: formatFriendlyFirestoreError(err) }
              : item
          )
        );
      }
    }

    setSavingAll(false);

    if (createdCount > 0) {
      const skippedDuplicates = items.filter((r) => !r.selected && r.status === 'ready').length;
      setLastSavedDiskRows(unsavedDiskEntries);
      setSavedSummary({
        count: createdCount,
        diskSavedCount,
        skippedDuplicates,
        pendingReviewCount: pendingReviewSavedCount,
        releasedCount: releasedSavedCount,
        diskFolderName: writableLocalDir?.name,
      });
      if (diskSavedCount === createdCount) {
        notify(
          'success',
          `Saved ${createdCount} candidate${createdCount === 1 ? '' : 's'} to CV Tracker and wrote CV file${diskSavedCount === 1 ? '' : 's'} to "${writableLocalDir?.name}".`
        );
      } else if (diskSavedCount > 0) {
        notify(
          'info',
          `Saved ${createdCount} candidate(s) (${diskSavedCount} written to disk${diskErrorMsg ? `: ${diskErrorMsg}` : ''}).`
        );
      } else {
        notify(
          diskErrorMsg ? 'error' : 'info',
          diskErrorMsg
            ? `Saved ${createdCount} candidate${createdCount === 1 ? '' : 's'} to CV Tracker, but CV file${createdCount === 1 ? '' : 's'} failed to write to folder: ${diskErrorMsg}`
            : `Saved ${createdCount} candidate${createdCount === 1 ? '' : 's'} to CV Tracker, but CV file${createdCount === 1 ? '' : 's'} were NOT saved to your PC folder yet. Connect "Recruitment Team - Documents" to write them.`
        );
      }
      onSaved?.(createdCount);
    } else if (firstError) {
      notify('error', firstError);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      onClick={() => {
        if (!savingAll && counts.queuedOrParsing === 0) onClose();
      }}
    >
      <div
        className="bg-white border border-[#E3E3E3] rounded-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-[#1E1E22] text-white flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#FF6900] text-[#18181B] flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold truncate">
                Upload Multiple Resumes / CVs (Auto-Fill)
              </h3>
              <p className="text-xs text-zinc-300 truncate">
                Upload one or many candidate CVs at once — fields are auto-filled and each resume is attached automatically.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={savingAll}
            onClick={onClose}
            aria-label="Close multi-resume upload"
            className="p-1.5 text-zinc-400 hover:text-white rounded-lg cursor-pointer disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-[#FAFAFA]">
          {/* Dropzone + Add More Files */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              addFilesToQueue(e.dataTransfer.files);
            }}
            className={`rounded-xl border-2 border-dashed p-5 transition-colors bg-white ${
              dragOver
                ? 'border-[#FF6900] bg-[#FFF4ED]'
                : 'border-[#FFD2B3] hover:border-[#FF6900]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp"
              className="hidden"
              onChange={(e) => addFilesToQueue(e.target.files)}
            />
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-[#FFF4ED] border border-[#FFD2B3] text-[#FF6900] flex items-center justify-center shrink-0">
                  {counts.queuedOrParsing > 0 ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <FileUp className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#111111]">
                    {items.length === 0
                      ? 'Drop multiple Resumes / CVs here or click Select CVs'
                      : counts.queuedOrParsing > 0
                        ? `Reading & auto-filling ${counts.queuedOrParsing} remaining CV${counts.queuedOrParsing === 1 ? '' : 's'}...`
                        : `${counts.total} CV${counts.total === 1 ? '' : 's'} uploaded · ${counts.ready} ready to save`}
                  </p>
                  <p className="text-xs text-[#646469] mt-0.5">
                    Auto-fills Name, Nationality, Email, Contact, Experience, Driver License, Education, Birthday &amp; Age (= Birthday). Submission Date is locked to today ({todayIso}).
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={savingAll}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer shrink-0 disabled:opacity-50"
              >
                <FilePlus2 className="w-4 h-4" />
                {items.length === 0 ? 'Select Multiple CVs' : '+ Add More CVs'}
              </button>
            </div>
          </div>

          {/* CV Pipeline Local Disk Save Folder Bar */}
          <div
            className={`px-4 py-2.5 border rounded-xl flex flex-wrap items-center justify-between gap-2.5 text-xs ${
              iframeBlocked
                ? 'bg-[#FFFBEB] border-[#FDE68A]'
                : 'bg-white border-[#E3E3E3]'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <FolderOpen
                className={`w-4 h-4 shrink-0 ${
                  pipelineDirReady
                    ? 'text-[#15803D]'
                    : iframeBlocked
                      ? 'text-[#B45309]'
                      : 'text-[#C84D00]'
                }`}
              />
              <div className="min-w-0">
                <span className="font-bold text-[#111111]">
                  {iframeBlocked
                    ? 'Open in a full browser tab to connect CV Pipeline directly'
                    : pipelineDirReady && pipelineDirHandle
                      ? `Saving CVs directly to "${pipelineDirHandle.name}"`
                      : pipelineDirHandle
                        ? `Folder "${pipelineDirHandle.name}" needs write permission`
                        : 'Local CV Pipeline folder not connected yet'}
                </span>
                <p
                  className={`text-[11px] truncate ${
                    iframeBlocked ? 'text-[#92400E]' : 'text-[#646469]'
                  }`}
                >
                  {iframeBlocked ? (
                    <>
                      Chrome blocks folder pickers inside the preview frame. Use <strong>Open in Full Tab</strong> to save straight into{' '}
                      <code className="font-mono">%USERPROFILE%\ApplusGlobal\Recruitment Team - Documents\CV Pipeline</code>.
                    </>
                  ) : (
                    <>
                      Target: <code className="font-mono">%USERPROFILE%\ApplusGlobal\Recruitment Team - Documents\CV Pipeline</code> (auto-created if missing)
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href={CV_PIPELINE_SHAREPOINT_ROOT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-white hover:bg-[#EFF6FF] border border-[#BFDBFE] text-[#0F172A]"
                title="Open Applus SharePoint Document Library (RecruitmentTeam416) — click Sync once if not on your PC yet"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#0284C7]" />
                Open SharePoint
              </a>
              {iframeBlocked ? (
                <a
                  href={fullTabUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold rounded-lg bg-[#2C2C31] hover:bg-[#1E1E22] text-white"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#FF6900]" />
                  Open in Full Tab
                </a>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={connectingFolder || savingAll}
                    onClick={() => void handleConnectPipelineFolder(false)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold rounded-lg cursor-pointer disabled:opacity-50 ${
                      pipelineDirReady
                        ? 'bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]'
                        : 'bg-[#2C2C31] hover:bg-[#1E1E22] text-white'
                    }`}
                  >
                    {connectingFolder ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FolderOpen className="w-3.5 h-3.5 text-[#FF6900]" />
                    )}
                    {pipelineDirReady
                      ? 'Connected'
                      : pipelineDirHandle
                        ? 'Allow Write Access'
                        : 'Connect CV Pipeline Folder'}
                  </button>
                  {pipelineDirHandle && (
                    <button
                      type="button"
                      disabled={connectingFolder || savingAll}
                      onClick={() => void handleConnectPipelineFolder(true)}
                      className="px-2.5 py-1.5 text-[11px] font-semibold bg-[#F6F6F6] hover:bg-[#EEEEEE] border border-[#E3E3E3] text-[#323233] rounded-lg cursor-pointer"
                    >
                      Change
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Batch Defaults Bar (Collapsible) */}
          {items.length > 0 && (
            <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
              <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowBatchDefaults((prev) => !prev)}
                  aria-expanded={showBatchDefaults}
                  className="flex items-center gap-2 text-left min-w-0 flex-1 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[#111111]">
                        Optional Batch Assignment (Apply to Uploaded CVs)
                      </h4>
                      {activeDefaultCount > 0 && (
                        <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#FFF4ED] text-[#C84D00] border border-[#FFD2B3] rounded">
                          {activeDefaultCount} set
                        </span>
                      )}
                    </div>
                    {showBatchDefaults && (
                      <p className="text-[11px] text-[#646469] mt-0.5">
                        Optionally pre-assign recruiter fields across uploaded candidates. Blank defaults and existing Recruiter / Source values below are never overwritten.
                      </p>
                    )}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setShowBatchDefaults((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold bg-[#F6F6F6] hover:bg-[#EEEEEE] border border-[#E3E3E3] text-[#111111] rounded-lg cursor-pointer shrink-0"
                >
                  {showBatchDefaults ? (
                    <>
                      <ChevronUp className="w-3.5 h-3.5" />
                      Hide
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-3.5 h-3.5" />
                      Show
                    </>
                  )}
                </button>
              </div>

              {showBatchDefaults && (
                <div className="px-4 pb-4 pt-3 border-t border-[#F0F0F0] space-y-3">
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={savingAll}
                      onClick={() => applyDefaultsToRows(false)}
                      className="px-3 py-1.5 text-[11px] font-semibold bg-[#F6F6F6] hover:bg-[#EEEEEE] border border-[#E3E3E3] text-[#111111] rounded-lg cursor-pointer"
                    >
                      Fill Blank Rows
                    </button>
                    <button
                      type="button"
                      disabled={savingAll}
                      onClick={() => applyDefaultsToRows(true)}
                      className="px-3 py-1.5 text-[11px] font-semibold bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] text-[#C84D00] rounded-lg cursor-pointer"
                    >
                      Apply to All Rows
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Position Applied
                  </label>
                  <input
                    type="text"
                    list="mcv-pos-options"
                    value={defaultPosition}
                    onChange={(e) => setDefaultPosition(e.target.value)}
                    onBlur={(e) => {
                      const formatted = capitalizeUserTextOnCommit(e.target.value);
                      if (formatted !== e.target.value) setDefaultPosition(formatted);
                    }}
                    placeholder="Type or pick existing..."
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Position Level
                  </label>
                  <select
                    value={defaultPositionLevel}
                    onChange={(e) => setDefaultPositionLevel(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  >
                    <option value="">— Optional —</option>
                    {optionsMap.positionLevels.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Departments <span className="font-normal text-[#646469]">(multi-select)</span>
                  </label>
                  <MultiDepartmentPicker
                    value={defaultDepartment}
                    options={optionsMap.departments}
                    placeholder="— Optional —"
                    variant="default"
                    onChange={setDefaultDepartment}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Priority
                  </label>
                  <select
                    value={defaultPriority}
                    onChange={(e) => setDefaultPriority(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  >
                    <option value="">— Optional —</option>
                    {optionsMap.priorities.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Recruiter <span className="font-normal text-[#646469]">(won&apos;t overwrite)</span>
                  </label>
                  <SmartDroplistControl
                    value={defaultRecruiter}
                    options={optionsMap.recruiters}
                    onChange={setDefaultRecruiter}
                    placeholder="— Optional —"
                    customPlaceholder="Enter new recruiter..."
                    allowSingleDropdown
                    allowCustom
                    inputClassName="px-2.5 py-1.5 text-xs border-[#E3E3E3]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Source / Agent <span className="font-normal text-[#646469]">(won&apos;t overwrite)</span>
                  </label>
                  <SmartDroplistControl
                    value={defaultSourceAgent}
                    options={optionsMap.sources}
                    onChange={setDefaultSourceAgent}
                    placeholder="— Optional —"
                    customPlaceholder="Enter new source / agent..."
                    allowSingleDropdown
                    allowCustom
                    inputClassName="px-2.5 py-1.5 text-xs border-[#E3E3E3]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Coordinator <span className="font-normal text-[#646469]">(optional)</span>
                  </label>
                  <SmartDroplistControl
                    value={defaultCoordinator}
                    options={optionsMap.coordinators}
                    onChange={setDefaultCoordinator}
                    placeholder="— Optional —"
                    customPlaceholder="Enter new coordinator..."
                    allowSingleDropdown
                    allowCustom
                    inputClassName="px-2.5 py-1.5 text-xs border-[#E3E3E3]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Status of Hiring Process
                  </label>
                  <select
                    value={defaultStatusOfHiringProcess}
                    onChange={(e) => setDefaultStatusOfHiringProcess(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  >
                    <option value="">— Optional —</option>
                    {optionsMap.hiringStatuses.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    ETA
                  </label>
                  <SmartDroplistControl
                    value={defaultEta}
                    options={optionsMap.etas}
                    onChange={setDefaultEta}
                    placeholder="— Optional —"
                    customPlaceholder="e.g. 2 Weeks / Immediate"
                    allowSingleDropdown
                    allowCustom
                    inputClassName="px-2.5 py-1.5 text-xs border-[#E3E3E3]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Department Evaluation Result
                  </label>
                  <SmartDroplistControl
                    value={defaultDeptEvaluationResult}
                    options={optionsMap.deptEvaluationResults}
                    onChange={setDefaultDeptEvaluationResult}
                    placeholder="— Optional —"
                    customPlaceholder="Enter evaluation result..."
                    allowSingleDropdown
                    allowCustom
                    inputClassName="px-2.5 py-1.5 text-xs border-[#E3E3E3]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    CV Review Status <span className="font-normal text-[#646469]">(optional — leave blank to screen later)</span>
                  </label>
                  <SmartDroplistControl
                    value={defaultCvReviewResult}
                    options={optionsMap.cvReviewResults}
                    onChange={setDefaultCvReviewResult}
                    placeholder="Not Set (Screen Later)"
                    customPlaceholder="Enter CV review status..."
                    allowSingleDropdown
                    allowCustom
                    inputClassName="px-2.5 py-1.5 text-xs border-[#E3E3E3]"
                  />
                </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Post-Save Success Banner */}
          {savedSummary && (
            <div
              className={`p-4 border rounded-xl flex flex-wrap items-center justify-between gap-3 ${
                savedSummary.diskSavedCount === savedSummary.count
                  ? 'bg-[#F0FDF4] border-[#BBF7D0]'
                  : 'bg-[#FFFBEB] border-[#FDE68A]'
              }`}
            >
              <div
                className={`flex items-center gap-2.5 text-xs font-semibold ${
                  savedSummary.diskSavedCount === savedSummary.count
                    ? 'text-[#15803D]'
                    : 'text-[#92400E]'
                }`}
              >
                {savedSummary.diskSavedCount === savedSummary.count ? (
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                ) : (
                  <AlertCircle className="w-5 h-5 shrink-0" />
                )}
                <div className="space-y-0.5">
                  <span>
                    Added {savedSummary.count} candidate{savedSummary.count === 1 ? '' : 's'} to CV Tracker
                    {savedSummary.diskSavedCount === savedSummary.count
                      ? ` and saved ${savedSummary.diskSavedCount} CV file${savedSummary.diskSavedCount === 1 ? '' : 's'} to "${savedSummary.diskFolderName}" (CV Pipeline).`
                      : ` — ${savedSummary.count - savedSummary.diskSavedCount} CV file(s) are cached in browser only because the local folder wasn't connected yet.`}
                    {savedSummary.skippedDuplicates > 0
                      ? ` (${savedSummary.skippedDuplicates} unselected skipped)`
                      : ''}
                  </span>
                  {savedSummary.pendingReviewCount > 0 && (
                    <p className="text-[11px] font-medium text-[#92400E]">
                      {savedSummary.pendingReviewCount} CV{savedSummary.pendingReviewCount === 1 ? ' is' : 's are'} highlighted in Recruitment CV Tracker (<strong>CV Review Status: Not Set / Pending</strong>) and hidden from Department CV Trackers until updated
                      {savedSummary.releasedCount > 0
                        ? ` · ${savedSummary.releasedCount} released directly to Dept CV Tracker.`
                        : '.'}
                    </p>
                  )}
                  {savedSummary.pendingReviewCount === 0 && savedSummary.releasedCount > 0 && (
                    <p className="text-[11px] font-medium text-[#15803D]">
                      All {savedSummary.releasedCount} candidate{savedSummary.releasedCount === 1 ? ' has' : 's have'} cleared CV Review Status and {savedSummary.releasedCount === 1 ? 'is' : 'are'} now visible in their assigned Department CV Tracker.
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {lastSavedDiskRows.length > 0 &&
                  (iframeBlocked ? (
                    <>
                      <button
                        type="button"
                        onClick={handleDownloadUnsavedDiskRows}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold bg-[#FF6900] hover:bg-[#E55E00] text-[#18181B] rounded-lg cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download {lastSavedDiskRows.length} CV{lastSavedDiskRows.length === 1 ? '' : 's'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyMoveDownloadsScript()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#BBF7D0] text-[#15803D] rounded-lg cursor-pointer"
                        title="After downloading, paste in PowerShell to auto-create CV Pipeline and move files straight into SharePoint-synced folders"
                      >
                        {copiedMoveScript ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedMoveScript ? 'Copied! Paste in PowerShell' : 'Copy Move Script'}
                      </button>
                      <a
                        href={fullTabUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold bg-[#2C2C31] hover:bg-[#1E1E22] text-white rounded-lg"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-[#FF6900]" />
                        Open in Full Tab
                      </a>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={connectingFolder}
                      onClick={() => void handleFlushSavedRowsToDisk()}
                      className="px-3.5 py-1.5 text-xs font-bold bg-[#FF6900] hover:bg-[#E55E00] text-[#18181B] rounded-lg cursor-pointer"
                    >
                      Save {lastSavedDiskRows.length} CV{lastSavedDiskRows.length === 1 ? '' : 's'} to Folder Now
                    </button>
                  ))}
                {onOpenCVTracker && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenCVTracker();
                    }}
                    className="px-3.5 py-1.5 text-xs font-bold bg-[#15803D] hover:bg-[#166534] text-white rounded-lg cursor-pointer"
                  >
                    View in CV Tracker
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Parsed Candidates Review List */}
          {items.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <span className="text-xs font-bold text-[#111111]">
                  Candidate Auto-Fill Review ({items.length})
                </span>
                <div className="flex items-center gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      setItems((prev) =>
                        prev.map((r) =>
                          r.status === 'saved' || duplicateReasonByRowId.has(r.id)
                            ? { ...r, selected: false }
                            : { ...r, selected: true }
                        )
                      )
                    }
                    className="font-semibold text-[#C84D00] hover:underline cursor-pointer"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setItems((prev) =>
                        prev.map((r) => (r.status === 'saved' ? r : { ...r, selected: false }))
                      )
                    }
                    className="font-semibold text-[#646469] hover:text-[#111111] cursor-pointer"
                  >
                    Unselect All
                  </button>
                </div>
              </div>

              {items.map((row, idx) => {
                const dupReason = row.status === 'saved' ? null : findDuplicateReason(row);
                const isDisabled = row.status === 'saved' || row.status === 'parsing' || row.status === 'queued';
                const showValidation = row.status === 'ready' || row.status === 'error';
                const missingFields = showValidation ? getMissingRequiredFields(row) : [];
                const resolvedAge = (
                  calculateAgeFromBirthday(row.fields.birthday) || row.fields.age
                ).trim();
                const reqCls = (val: string, base: string, emptyCls = 'border-red-300 bg-red-50/40') =>
                  showValidation && !val.trim() ? `${base} ${emptyCls}` : base;

                return (
                  <div
                    key={row.id}
                    className={`bg-white border rounded-xl p-4 space-y-3 transition-colors ${
                      row.status === 'saved'
                        ? 'border-emerald-300 bg-emerald-50/40'
                        : dupReason
                          ? 'border-red-400 bg-red-50/20'
                          : row.status === 'error'
                            ? 'border-red-300'
                            : missingFields.length > 0 && row.selected
                              ? 'border-amber-300'
                              : 'border-[#E3E3E3]'
                    }`}
                  >
                    {/* Row Header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F0F0F0] pb-2.5">
                      <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
                        <input
                          type="checkbox"
                          disabled={isDisabled || Boolean(dupReason)}
                          checked={row.selected && !dupReason}
                          onChange={(e) => {
                            if (dupReason) return;
                            setItems((prev) =>
                              prev.map((item) =>
                                item.id === row.id ? { ...item, selected: e.target.checked } : item
                              )
                            );
                          }}
                          aria-label={`Select ${row.file.name}`}
                          className="rounded border-[#BDBDBD] accent-[#FF6900] cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                        />
                        <span className="font-mono text-[11px] font-bold text-[#746661]">
                          #{idx + 1}
                        </span>
                        <FileText className="w-4 h-4 text-[#FF6900] shrink-0" />
                        <span className="text-xs font-bold text-[#111111] truncate max-w-[260px]">
                          {row.file.name}
                        </span>
                        <span className="text-[11px] font-mono text-[#646469] shrink-0">
                          {formatFileSizeKb(row.file.size)}
                        </span>

                        {row.status === 'queued' && (
                          <span className="px-2 py-0.5 text-[10px] font-semibold bg-[#F6F6F6] text-[#646469] border border-[#E3E3E3] rounded">
                            Queued
                          </span>
                        )}
                        {row.status === 'parsing' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-[#FFF4ED] text-[#C84D00] border border-[#FFD2B3] rounded">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            Reading CV...
                          </span>
                        )}
                        {row.status === 'ready' && !dupReason && missingFields.length === 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0] rounded">
                            <CheckCircle2 className="w-3 h-3" />
                            All fields complete — Ready
                          </span>
                        )}
                        {showValidation && !dupReason && missingFields.length > 0 && (
                          <span
                            title={`Missing: ${missingFields.join(', ')}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-300 rounded"
                          >
                            <AlertCircle className="w-3 h-3" />
                            {missingFields.length} required missing
                          </span>
                        )}
                        {row.status === 'saved' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-emerald-600 text-white rounded">
                            <CheckCircle2 className="w-3 h-3" />
                            Saved to CV Tracker
                          </span>
                        )}
                        {dupReason && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold bg-[#FEF2F2] text-[#B91C1C] border border-[#FCA5A5] rounded">
                            <AlertCircle className="w-3 h-3" />
                            Exists — Cannot Save
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {row.certifications.slice(0, 2).map((cert) => (
                          <span
                            key={cert}
                            className="hidden md:inline-block px-2 py-0.5 text-[10px] font-medium bg-[#FFF4ED] text-[#C84D00] border border-[#FFD2B3] rounded"
                          >
                            {cert}
                          </span>
                        ))}
                        {row.status === 'error' && (
                          <button
                            type="button"
                            onClick={() => retryParseRow(row.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded-md cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3" />
                            Retry
                          </button>
                        )}
                        {row.status !== 'saved' && (
                          <button
                            type="button"
                            disabled={savingAll}
                            onClick={() => removeRow(row.id)}
                            aria-label={`Remove ${row.file.name}`}
                            className="p-1 text-[#646469] hover:text-[#DC2626] rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {dupReason && (
                      <div className="px-3 py-2 bg-[#FEF2F2] border border-[#FCA5A5] rounded-lg text-[11px] text-[#991B1B] font-medium flex items-center gap-2">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 text-[#DC2626]" />
                        <span>
                          <strong>{dupReason}.</strong> Existing candidates cannot be saved — remove this row or correct the Name/Email to continue.
                        </span>
                      </div>
                    )}

                    {row.errorMsg && (
                      <div className="px-3 py-2 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-[11px] text-[#991B1B] flex items-center gap-2">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{row.errorMsg} — You can still fill the fields below manually and save, or click Retry.</span>
                      </div>
                    )}

                    {/* Section 1: Auto-Filled from CV */}
                    <div className="space-y-2">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#15803D]">
                        Auto-Filled from CV <span className="text-[#DC2626] font-normal normal-case">(All fields required)</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                            Candidate Name <span className="text-[#DC2626]">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            disabled={isDisabled}
                            value={row.fields.candidateName}
                            onChange={(e) => updateRowField(row.id, 'candidateName', e.target.value)}
                            onBlur={(e) =>
                              updateRowField(
                                row.id,
                                'candidateName',
                                capitalizeUserTextOnCommit(e.target.value)
                              )
                            }
                            placeholder="Full Name"
                            className={reqCls(
                              row.fields.candidateName,
                              'w-full px-2.5 py-1.5 text-xs font-semibold bg-white border border-[#E3E3E3] rounded-lg capitalize focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6]'
                            )}
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                            Nationality <span className="text-[#DC2626]">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            disabled={isDisabled}
                            list="mcv-nationality-options"
                            value={row.fields.nationality}
                            onChange={(e) => updateRowField(row.id, 'nationality', e.target.value)}
                            placeholder="e.g. Indian"
                            className={reqCls(
                              row.fields.nationality,
                              'w-full px-2.5 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6]'
                            )}
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                            Email <span className="text-[#DC2626]">*</span>
                          </label>
                          <input
                            type="email"
                            required
                            disabled={isDisabled}
                            value={row.fields.email}
                            onChange={(e) => updateRowField(row.id, 'email', e.target.value)}
                            placeholder="email@domain.com"
                            className={reqCls(
                              row.fields.email,
                              'w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6]'
                            )}
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                            Contact Number <span className="text-[#DC2626]">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            disabled={isDisabled}
                            value={row.fields.contactNumber}
                            onChange={(e) => updateRowField(row.id, 'contactNumber', e.target.value)}
                            placeholder="+966 5X XXX XXXX"
                            className={reqCls(
                              row.fields.contactNumber,
                              'w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6]'
                            )}
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                            Total Years of Experience <span className="text-[#DC2626]">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            disabled={isDisabled}
                            value={row.fields.totalYearsExperience}
                            onChange={(e) =>
                              updateRowField(row.id, 'totalYearsExperience', e.target.value)
                            }
                            placeholder="e.g. 8 years"
                            className={reqCls(
                              row.fields.totalYearsExperience,
                              'w-full px-2.5 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6]'
                            )}
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                            Driver License <span className="text-[#DC2626]">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            disabled={isDisabled}
                            list="mcv-license-options"
                            value={row.fields.driverLicense}
                            onChange={(e) => updateRowField(row.id, 'driverLicense', e.target.value)}
                            placeholder="e.g. Valid KSA"
                            className={reqCls(
                              row.fields.driverLicense,
                              'w-full px-2.5 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6]'
                            )}
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                            Education <span className="text-[#DC2626]">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            disabled={isDisabled}
                            value={row.fields.education}
                            onChange={(e) => updateRowField(row.id, 'education', e.target.value)}
                            placeholder="Degree / Qualification"
                            className={reqCls(
                              row.fields.education,
                              'w-full px-2.5 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6]'
                            )}
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                            Birthday <span className="text-[#DC2626]">*</span>
                          </label>
                          <input
                            type="date"
                            required
                            disabled={isDisabled}
                            value={row.fields.birthday}
                            onChange={(e) => updateRowField(row.id, 'birthday', e.target.value)}
                            className={reqCls(
                              row.fields.birthday,
                              'w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6]'
                            )}
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                            Age <span className="text-[#DC2626]">*</span>{' '}
                            {calculateAgeFromBirthday(row.fields.birthday) ? <span className="text-[#15803D]">(= Birthday)</span> : ''}
                          </label>
                          <input
                            type="text"
                            required
                            disabled={isDisabled || Boolean(calculateAgeFromBirthday(row.fields.birthday))}
                            value={resolvedAge}
                            onChange={(e) => updateRowField(row.id, 'age', e.target.value)}
                            placeholder="Auto from Birthday"
                            className={reqCls(
                              resolvedAge,
                              'w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6] disabled:text-[#475569]'
                            )}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Section 2: Recruiter to Fill */}
                    <div className="space-y-2 pt-2.5 border-t border-[#F0F0F0]">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#C84D00]">
                        Recruiter to Fill <span className="text-[#DC2626] font-normal normal-case">(All fields required)</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                        <div>
                          <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                            Position Applied <span className="text-[#DC2626]">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            disabled={isDisabled}
                            list="mcv-pos-options"
                            value={row.fields.positionApplied}
                            onChange={(e) => updateRowField(row.id, 'positionApplied', e.target.value)}
                            onBlur={(e) =>
                              updateRowField(
                                row.id,
                                'positionApplied',
                                capitalizeUserTextOnCommit(e.target.value)
                              )
                            }
                            placeholder="Type or pick existing..."
                            className={reqCls(
                              row.fields.positionApplied,
                              'w-full px-2.5 py-1.5 text-xs bg-[#FFFDF9] border border-[#FFD2B3] rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6]'
                            )}
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                            Position Level <span className="text-[#DC2626]">*</span>
                          </label>
                          <select
                            required
                            disabled={isDisabled}
                            value={row.fields.positionLevel}
                            onChange={(e) => updateRowField(row.id, 'positionLevel', e.target.value)}
                            className={reqCls(
                              row.fields.positionLevel,
                              'w-full px-2.5 py-1.5 text-xs bg-[#FFFDF9] border border-[#FFD2B3] rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6]'
                            )}
                          >
                            <option value="">— Select —</option>
                            {optionsMap.positionLevels.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                            Departments <span className="text-[#DC2626]">*</span>{' '}
                            {parseDepartmentList(row.fields.departments).length > 0 && (
                              <span className="text-[#C84D00]">
                                ({parseDepartmentList(row.fields.departments).length})
                              </span>
                            )}
                          </label>
                          <div
                            className={
                              showValidation && parseDepartmentList(row.fields.departments).length === 0
                                ? 'rounded-lg ring-1 ring-red-300'
                                : ''
                            }
                          >
                            <MultiDepartmentPicker
                              disabled={isDisabled}
                              value={row.fields.departments}
                              options={optionsMap.departments}
                              placeholder="— Select 1+ —"
                              variant="row"
                              onChange={(nextVal) => updateRowField(row.id, 'departments', nextVal)}
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                            Priority <span className="text-[#DC2626]">*</span>
                          </label>
                          <select
                            required
                            disabled={isDisabled}
                            value={row.fields.priority}
                            onChange={(e) => updateRowField(row.id, 'priority', e.target.value)}
                            className={reqCls(
                              row.fields.priority,
                              'w-full px-2.5 py-1.5 text-xs bg-[#FFFDF9] border border-[#FFD2B3] rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6]'
                            )}
                          >
                            <option value="">— Select —</option>
                            {optionsMap.priorities.map((p) => (
                              <option key={p} value={p}>
                                {p}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                            Submission Date <span className="text-[#DC2626]">*</span>{' '}
                            <span className="text-[#15803D]">(= Today)</span>
                          </label>
                          <input
                            type="date"
                            disabled
                            value={todayIso}
                            className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg text-[#475569] cursor-not-allowed"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                            Recruiter <span className="text-[#DC2626]">*</span>
                          </label>
                          <SmartDroplistControl
                            disabled={isDisabled}
                            value={row.fields.recruiter}
                            options={optionsMap.recruiters}
                            onChange={(val) => updateRowField(row.id, 'recruiter', val)}
                            placeholder="— Select —"
                            customPlaceholder="Enter new recruiter..."
                            allowSingleDropdown
                            allowCustom
                            inputClassName={reqCls(
                              row.fields.recruiter,
                              'px-2.5 py-1.5 text-xs bg-[#FFFDF9] border-[#FFD2B3]'
                            )}
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                            Source / Agent <span className="text-[#DC2626]">*</span>
                          </label>
                          <SmartDroplistControl
                            disabled={isDisabled}
                            value={row.fields.sourceAgent}
                            options={optionsMap.sources}
                            onChange={(val) => updateRowField(row.id, 'sourceAgent', val)}
                            placeholder="— Select —"
                            customPlaceholder="Enter new source / agent..."
                            allowSingleDropdown
                            allowCustom
                            inputClassName={reqCls(
                              row.fields.sourceAgent,
                              'px-2.5 py-1.5 text-xs bg-[#FFFDF9] border-[#FFD2B3]'
                            )}
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                            Status of Hiring Process <span className="text-[#DC2626]">*</span>{' '}
                            {isSaudiNationality(row.fields.nationality) &&
                              row.fields.statusOfHiringProcess === 'Saudi' && (
                                <span className="text-[#15803D]">(Auto: Saudi)</span>
                              )}
                          </label>
                          <select
                            required
                            disabled={isDisabled}
                            value={row.fields.statusOfHiringProcess}
                            onChange={(e) =>
                              updateRowField(row.id, 'statusOfHiringProcess', e.target.value)
                            }
                            className={reqCls(
                              row.fields.statusOfHiringProcess,
                              'w-full px-2.5 py-1.5 text-xs bg-[#FFFDF9] border border-[#FFD2B3] rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6]'
                            )}
                          >
                            <option value="">— Select —</option>
                            {optionsMap.hiringStatuses.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                            ETA <span className="text-[#DC2626]">*</span>
                          </label>
                          <SmartDroplistControl
                            disabled={isDisabled}
                            value={row.fields.eta}
                            options={optionsMap.etas}
                            onChange={(val) => updateRowField(row.id, 'eta', val)}
                            placeholder="— Select —"
                            customPlaceholder="e.g. 2 Weeks / Immediate"
                            allowSingleDropdown
                            allowCustom
                            inputClassName={reqCls(
                              row.fields.eta,
                              'px-2.5 py-1.5 text-xs bg-[#FFFDF9] border-[#FFD2B3]'
                            )}
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                            Department Evaluation Result <span className="text-[#DC2626]">*</span>
                          </label>
                          <SmartDroplistControl
                            disabled={isDisabled}
                            value={row.fields.departmentEvaluationResult}
                            options={optionsMap.deptEvaluationResults}
                            onChange={(val) =>
                              updateRowField(row.id, 'departmentEvaluationResult', val)
                            }
                            placeholder="— Select —"
                            customPlaceholder="Enter evaluation result..."
                            allowSingleDropdown
                            allowCustom
                            inputClassName={reqCls(
                              row.fields.departmentEvaluationResult,
                              'px-2.5 py-1.5 text-xs bg-[#FFFDF9] border-[#FFD2B3]'
                            )}
                          />
                        </div>

                        <div>
                          <label className="flex items-center justify-between gap-1 text-[10px] font-semibold text-[#646469] mb-1">
                            <span>CV Review Status</span>
                            {hasClearedRecruitmentCvReview({
                              recruitmentCvReviewResult: row.fields.recruitmentCvReviewResult,
                            }) ? (
                              <span className="px-1.5 py-0.5 text-[9px] font-bold bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0] rounded">
                                Release to Dept
                              </span>
                            ) : isRecruitmentCvReviewPending({
                                recruitmentCvReviewResult: row.fields.recruitmentCvReviewResult,
                              }) ? (
                              <span className="px-1.5 py-0.5 text-[9px] font-bold bg-[#FFFBEB] text-[#92400E] border border-[#F59E0B] rounded">
                                Hold from Dept
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 text-[9px] font-bold bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] rounded">
                                Rejected
                              </span>
                            )}
                          </label>
                          <SmartDroplistControl
                            disabled={isDisabled}
                            value={row.fields.recruitmentCvReviewResult}
                            options={optionsMap.cvReviewResults}
                            onChange={(val) =>
                              updateRowField(row.id, 'recruitmentCvReviewResult', val)
                            }
                            placeholder="Not Set (Screen Later)"
                            customPlaceholder="Enter CV review status..."
                            allowSingleDropdown
                            allowCustom
                            inputClassName={`px-2.5 py-1.5 text-xs ${
                              hasClearedRecruitmentCvReview({
                                recruitmentCvReviewResult: row.fields.recruitmentCvReviewResult,
                              })
                                ? 'bg-[#F0FDF4] border-[#86EFAC]'
                                : 'bg-[#FFFBEB] border-[#F59E0B]'
                            }`}
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                            Coordinator <span className="text-[#646469] font-normal">(Optional)</span>
                          </label>
                          <SmartDroplistControl
                            disabled={isDisabled}
                            value={row.fields.coordinator}
                            options={optionsMap.coordinators}
                            onChange={(val) => updateRowField(row.id, 'coordinator', val)}
                            placeholder="— Optional —"
                            customPlaceholder="Enter new coordinator..."
                            allowSingleDropdown
                            allowCustom
                            inputClassName="px-2.5 py-1.5 text-xs bg-white border-[#E3E3E3]"
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-semibold text-[#646469] mb-1">
                        CV Review Remarks (Auto-Summary) <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        disabled={isDisabled}
                        value={row.fields.recruitmentCvReviewRemarks}
                        onChange={(e) =>
                          updateRowField(row.id, 'recruitmentCvReviewRemarks', e.target.value)
                        }
                        placeholder="Key certifications, background & location..."
                        className={reqCls(
                          row.fields.recruitmentCvReviewRemarks,
                          'w-full px-2.5 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6]'
                        )}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <datalist id="mcv-pos-options">
            {optionsMap.positions.map((opt) => (
              <option key={opt} value={opt} />
            ))}
          </datalist>
          <datalist id="mcv-nationality-options">
            {optionsMap.nationalities.map((opt) => (
              <option key={opt} value={opt} />
            ))}
          </datalist>
          <datalist id="mcv-license-options">
            {optionsMap.driverLicenses.map((opt) => (
              <option key={opt} value={opt} />
            ))}
          </datalist>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-white border-t border-[#E3E3E3] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-[#646469]">
            {items.length === 0 ? (
              'Select or drag multiple candidate Resumes / CVs to auto-fill.'
            ) : (
              <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span>
                  <strong className="text-[#111111]">{counts.readyToSaveCount}</strong> ready to save
                </span>
                {counts.duplicateCount > 0 && (
                  <span className="text-[#B91C1C] font-semibold">
                    · {counts.duplicateCount} already exist{counts.duplicateCount === 1 ? 's' : ''} (blocked)
                  </span>
                )}
                {counts.selectedMissingCount > 0 && (
                  <span className="text-amber-700 font-semibold">
                    · Complete all required fields on {counts.selectedMissingCount} selected row{counts.selectedMissingCount === 1 ? '' : 's'}
                  </span>
                )}
                {counts.queuedOrParsing > 0 && (
                  <span>
                    · Waiting for {counts.queuedOrParsing} CV{counts.queuedOrParsing === 1 ? '' : 's'} to finish parsing
                  </span>
                )}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={savingAll}
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-[#555558] hover:text-[#111111] bg-white border border-[#E3E3E3] rounded-lg cursor-pointer disabled:opacity-50"
            >
              Close
            </button>
            <button
              type="button"
              disabled={
                savingAll ||
                counts.queuedOrParsing > 0 ||
                counts.selectedForSave === 0 ||
                counts.selectedMissingCount > 0
              }
              onClick={() => void handleSaveSelectedCandidates()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {savingAll ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {savingAll
                ? 'Saving Candidates...'
                : `Save ${counts.readyToSaveCount} Candidate${counts.readyToSaveCount === 1 ? '' : 's'} to CV Tracker`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
