import { Fragment, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import { renderAsync } from 'docx-preview';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  Maximize2,
  Minimize2,
  Plus,
  Search,
  Send,
  Table2,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { isDepartmentOnlyUserProfile, isModuleVisibleForProfile } from '../config/departmentModules';
import { useAppData } from '../context/AppDataContext';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import { formatFriendlyFirestoreError } from '../firebase';
import {
  approveManpowerRequestAndCopyToCritical,
  createManpowerRequest,
  deleteManpowerRequest,
  rejectManpowerRequest,
  STANDARD_MASTER_DATA_CATALOG,
  updateManpowerRequestRecruitmentStatus,
} from '../services/firestoreService';
import type {
  CandidateRecord,
  CVTrackerRecord,
  ManpowerRequestRecord,
  NewlyJoinedRecord,
} from '../types/mobilization';
import {
  capitalizeUserTextOnCommit,
  matchesDepartmentListScope,
  matchesDepartmentScope,
  mergeUniqueDropdownOptions,
} from '../utils/textFormat';

interface ManpowerRequestModuleProps {
  initialSelectedId?: string | null;
  onClearInitialSelection?: () => void;
  onNavigateToCriticalPosition?: (criticalPositionId: string) => void;
}

const MAX_SALT_FILE_BYTES = 650 * 1024; // ~650 KB raw (~870 KB base64, safely under Firestore 1 MB limit)

const COMMON_NATIONALITIES = [
  'Any Nationality',
  'Saudi',
  'Indian',
  'Pakistani',
  'Filipino',
  'Egyptian',
  'Bangladeshi',
  'Nepali',
  'Jordanian',
  'Sudanese',
  'Yemeni',
  'British',
  'European',
  'South African',
];

function normalizeBaseSalt(raw: string): string {
  return (raw || '')
    .trim()
    .replace(/\s*-\s*\d+\s*\/\s*\d+\s*$/, '')
    .trim()
    .toLowerCase();
}

function normText(raw: string | undefined | null): string {
  return (raw || '').trim().toLowerCase();
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDisplayDate(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

type SaltPreviewKind = 'pdf' | 'image' | 'excel' | 'docx' | 'text' | 'unsupported';

interface SaltPreviewTarget {
  requestCode?: string;
  saltNumber?: string;
  saltFileName: string;
  saltFileMimeType: string;
  saltFileSize: number;
  saltFileBase64: string;
}

interface ParsedExcelSheet {
  name: string;
  rows: string[][];
}

function base64ToBytes(base64: string): Uint8Array | null {
  try {
    const raw = (base64 || '').trim();
    if (!raw) return null;
    const clean = (raw.includes(',') ? raw.split(',')[1] : raw).replace(/\s+/g, '');
    if (!clean) return null;
    const binary = atob(clean);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function resolveSaltMimeType(
  fileName: string,
  rawMimeType?: string,
  bytes?: Uint8Array | null
): string {
  const lowerName = (fileName || '').trim().toLowerCase();
  const rawMime = (rawMimeType || '').trim().toLowerCase();

  if (lowerName.endsWith('.pdf')) return 'application/pdf';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg';
  if (lowerName.endsWith('.webp')) return 'image/webp';
  if (lowerName.endsWith('.gif')) return 'image/gif';
  if (lowerName.endsWith('.bmp')) return 'image/bmp';
  if (lowerName.endsWith('.svg')) return 'image/svg+xml';
  if (lowerName.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lowerName.endsWith('.doc')) return 'application/msword';
  if (lowerName.endsWith('.xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (lowerName.endsWith('.xls')) return 'application/vnd.ms-excel';
  if (lowerName.endsWith('.csv')) return 'text/csv';
  if (lowerName.endsWith('.txt') || lowerName.endsWith('.md') || lowerName.endsWith('.log')) {
    return 'text/plain';
  }

  if (rawMime && rawMime !== 'application/octet-stream') {
    return rawMime;
  }

  if (bytes && bytes.length >= 4) {
    // %PDF
    if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
      return 'application/pdf';
    }
    // PNG
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      return 'image/png';
    }
    // JPEG
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'image/jpeg';
    }
    // GIF
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
      return 'image/gif';
    }
    // WEBP (RIFF....WEBP)
    if (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return 'image/webp';
    }
    // BMP
    if (bytes[0] === 0x42 && bytes[1] === 0x4d) {
      return 'image/bmp';
    }
  }

  return rawMime || 'application/octet-stream';
}

function detectSaltFileKind(fileName: string, resolvedMime: string): SaltPreviewKind {
  const lowerName = (fileName || '').trim().toLowerCase();
  const mime = (resolvedMime || '').trim().toLowerCase();

  if (mime === 'application/pdf' || lowerName.endsWith('.pdf')) return 'pdf';
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg)$/.test(lowerName)) {
    return 'image';
  }
  if (
    mime.includes('spreadsheetml') ||
    mime === 'application/vnd.ms-excel' ||
    mime === 'text/csv' ||
    /\.(xlsx|xls|csv)$/.test(lowerName)
  ) {
    return 'excel';
  }
  if (mime.includes('wordprocessingml') || lowerName.endsWith('.docx')) {
    return 'docx';
  }
  if (mime.startsWith('text/') || /\.(txt|md|log|json|xml)$/.test(lowerName)) {
    return 'text';
  }
  return 'unsupported';
}

function formatExcelCellValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }
  return String(value);
}

function decodeSaltFile(
  base64: string,
  fileName: string,
  rawMimeType: string
): { bytes: Uint8Array; blob: Blob; resolvedMime: string; kind: SaltPreviewKind } | null {
  const bytes = base64ToBytes(base64);
  if (!bytes) return null;
  const resolvedMime = resolveSaltMimeType(fileName, rawMimeType, bytes);
  const kind = detectSaltFileKind(fileName, resolvedMime);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: resolvedMime });
  return { bytes: copy, blob, resolvedMime, kind };
}

function downloadSaltFile(req: SaltPreviewTarget) {
  if (!req.saltFileBase64) return;
  const decoded = decodeSaltFile(req.saltFileBase64, req.saltFileName, req.saltFileMimeType);
  if (!decoded) return;
  const url = URL.createObjectURL(decoded.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = req.saltFileName || `${req.saltNumber || req.requestCode || 'SALT'}-SALT`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

interface LiveManpowerMetrics {
  sourcedCount: number;
  underprocessCount: number;
  joinedCount: number;
  balanceCount: number;
  effectiveStatus: 'Pending Review' | 'Ongoing' | 'Completed' | 'Rejected';
  sourcedList: CVTrackerRecord[];
  underprocessList: CandidateRecord[];
  joinedList: Array<{ id: string; name: string; joinedDate: string; salt: string; source: string }>;
}

export function ManpowerRequestModule({
  initialSelectedId,
  onClearInitialSelection,
  onNavigateToCriticalPosition,
}: ManpowerRequestModuleProps) {
  const {
    manpowerRequests,
    criticalPositions,
    cvTracker,
    activeUnderprocess,
    newlyJoined,
    recruitmentPlan,
    departmentDirectory,
    profile,
    settings,
    getDropdownOptions,
    notify,
  } = useAppData();

  const userDept = (profile?.department || '').trim();
  const isDepartmentOnlyUser = isDepartmentOnlyUserProfile(profile);
  const isRecruitmentReviewer = !isDepartmentOnlyUser;
  const canOpenCriticalPositions = isModuleVisibleForProfile(
    'critical_position',
    profile,
    settings.navAccessJson
  );

  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Raise Request Modal state
  const [raiseModalOpen, setRaiseModalOpen] = useState(false);
  const [departmentInput, setDepartmentInput] = useState('');
  const [positionInput, setPositionInput] = useState('');
  const [positionSuggestOpen, setPositionSuggestOpen] = useState(false);
  const [nationalityInput, setNationalityInput] = useState('');
  const [nationalitySuggestOpen, setNationalitySuggestOpen] = useState(false);
  const [projectInput, setProjectInput] = useState('');
  const [projectSuggestOpen, setProjectSuggestOpen] = useState(false);
  const [openingsInput, setOpeningsInput] = useState<number>(1);
  const [saltNumberInput, setSaltNumberInput] = useState('');
  const [remarksInput, setRemarksInput] = useState('');
  const [saltFileName, setSaltFileName] = useState('');
  const [saltFileMimeType, setSaltFileMimeType] = useState('');
  const [saltFileSize, setSaltFileSize] = useState(0);
  const [saltFileBase64, setSaltFileBase64] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Review / Approval Modal state (Recruitment only)
  const [reviewTarget, setReviewTarget] = useState<ManpowerRequestRecord | null>(null);
  const [reviewDecision, setReviewDecision] = useState<'approve' | 'reject'>('approve');
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  // SALT File Preview Modal state
  const [previewTarget, setPreviewTarget] = useState<SaltPreviewTarget | null>(null);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewExcelSheets, setPreviewExcelSheets] = useState<ParsedExcelSheet[]>([]);
  const [activeExcelSheetIdx, setActiveExcelSheetIdx] = useState(0);
  const [previewText, setPreviewText] = useState('');
  const [docxRendered, setDocxRendered] = useState(false);
  const [imageZoomActual, setImageZoomActual] = useState(false);
  const docxContainerRef = useRef<HTMLDivElement | null>(null);

  // Delete confirmation state
  const [deleteTarget, setDeleteTarget] = useState<ManpowerRequestRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);

  const decodedPreview = useMemo(() => {
    if (!previewTarget || !previewTarget.saltFileBase64) return null;
    return decodeSaltFile(
      previewTarget.saltFileBase64,
      previewTarget.saltFileName,
      previewTarget.saltFileMimeType
    );
  }, [previewTarget]);

  // Manage Blob URL lifecycle and inline document rendering for SALT preview modal
  useEffect(() => {
    let cancelled = false;
    setPreviewError(null);
    setPreviewExcelSheets([]);
    setActiveExcelSheetIdx(0);
    setPreviewText('');
    setDocxRendered(false);
    setImageZoomActual(false);

    if (docxContainerRef.current) {
      docxContainerRef.current.innerHTML = '';
    }

    if (!previewTarget) {
      setPreviewBlobUrl(null);
      setPreviewLoading(false);
      return;
    }

    if (!decodedPreview) {
      setPreviewBlobUrl(null);
      setPreviewLoading(false);
      setPreviewError('Unable to decode the attached SALT file. Please click Download to open it.');
      return;
    }

    const url = URL.createObjectURL(decodedPreview.blob);
    setPreviewBlobUrl(url);

    if (decodedPreview.kind === 'excel') {
      setPreviewLoading(true);
      try {
        const workbook = XLSX.read(decodedPreview.bytes, { type: 'array', cellDates: true });
        const sheets: ParsedExcelSheet[] = workbook.SheetNames.map((sheetName) => {
          const ws = workbook.Sheets[sheetName];
          const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
            header: 1,
            defval: '',
            blankrows: false,
          });
          const formattedRows = rawMatrix.map((row) =>
            (Array.isArray(row) ? row : [row]).map(formatExcelCellValue)
          );
          const maxCols = formattedRows.reduce((max, r) => Math.max(max, r.length), 0);
          const normalizedRows = formattedRows
            .filter((r) => r.some((cell) => cell.trim() !== ''))
            .map((r) => {
              if (r.length >= maxCols) return r;
              return [...r, ...Array<string>(maxCols - r.length).fill('')];
            });
          return { name: sheetName, rows: normalizedRows };
        });
        if (!cancelled) {
          setPreviewExcelSheets(sheets);
          setActiveExcelSheetIdx(0);
          setPreviewLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setPreviewError(
            err instanceof Error
              ? `Could not render spreadsheet preview: ${err.message}`
              : 'Could not render spreadsheet preview.'
          );
          setPreviewLoading(false);
        }
      }
    } else if (decodedPreview.kind === 'text') {
      try {
        const text = new TextDecoder('utf-8').decode(decodedPreview.bytes);
        if (!cancelled) {
          setPreviewText(text);
          setPreviewLoading(false);
        }
      } catch {
        if (!cancelled) {
          setPreviewError('Unable to decode text file.');
          setPreviewLoading(false);
        }
      }
    } else if (decodedPreview.kind === 'docx') {
      setPreviewLoading(true);
      (async () => {
        try {
          const container = docxContainerRef.current;
          if (container) {
            container.innerHTML = '';
            await renderAsync(decodedPreview.blob, container, undefined, {
              className: 'docx',
              inWrapper: true,
              ignoreWidth: false,
              ignoreHeight: false,
              ignoreFonts: false,
              breakPages: true,
              ignoreLastRenderedPageBreak: false,
              renderHeaders: true,
              renderFooters: true,
              renderFootnotes: true,
              renderEndnotes: true,
              useBase64URL: true,
            });
            if (!cancelled) {
              setDocxRendered(true);
            }
          } else {
            throw new Error('Preview container unavailable');
          }
        } catch {
          try {
            const arrayBuffer = await decodedPreview.blob.arrayBuffer();
            const extracted = await mammoth.extractRawText({ arrayBuffer });
            if (!cancelled) {
              setPreviewText((extracted.value || '').trim());
            }
          } catch {
            if (!cancelled) {
              setPreviewError('Could not render Word document inline. Click Download to view it.');
            }
          }
        } finally {
          if (!cancelled) {
            setPreviewLoading(false);
          }
        }
      })();
    } else {
      setPreviewLoading(false);
    }

    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
    };
  }, [previewTarget, decodedPreview]);

  // Close preview modal with Escape key
  useEffect(() => {
    if (!previewTarget) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setPreviewTarget(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewTarget]);

  // Handle cross-module quick select from global search
  useEffect(() => {
    if (!initialSelectedId) return;
    const match = manpowerRequests.find((r) => r.id === initialSelectedId);
    if (match) {
      setExpandedId(match.id);
    }
    onClearInitialSelection?.();
  }, [initialSelectedId, manpowerRequests, onClearInitialSelection]);

  // Real company departments (for Recruitment when raising a request on behalf of a dept)
  const directoryDepartments = useMemo(() => {
    const dirRows =
      departmentDirectory.length > 0 ? departmentDirectory : DEPARTMENT_DIRECTORY_SEED;
    return mergeUniqueDropdownOptions(
      dirRows.map((d) => d.department),
      manpowerRequests.map((r) => r.department),
      recruitmentPlan.map((r) => r.department)
    );
  }, [departmentDirectory, manpowerRequests, recruitmentPlan]);

  // Existing positions for typeahead suggestions while typing
  const existingPositions = useMemo(
    () =>
      mergeUniqueDropdownOptions(
        getDropdownOptions('positions'),
        criticalPositions.map((p) => p.position),
        recruitmentPlan.map((r) => r.saltPosition),
        recruitmentPlan.map((r) => r.actualPosition),
        manpowerRequests.map((r) => r.position),
        STANDARD_MASTER_DATA_CATALOG.positions
      ),
    [getDropdownOptions, criticalPositions, recruitmentPlan, manpowerRequests]
  );

  const positionSuggestions = useMemo(() => {
    const q = positionInput.trim().toLowerCase();
    if (!q) return [];
    const startsWith: string[] = [];
    const includes: string[] = [];
    for (const opt of existingPositions) {
      const lower = opt.toLowerCase();
      if (lower === q) continue;
      if (lower.startsWith(q)) startsWith.push(opt);
      else if (lower.includes(q)) includes.push(opt);
    }
    return [...startsWith, ...includes].slice(0, 8);
  }, [positionInput, existingPositions]);

  // Existing nationalities for typeahead suggestions while typing
  const existingNationalities = useMemo(
    () =>
      mergeUniqueDropdownOptions(
        COMMON_NATIONALITIES,
        getDropdownOptions('nationalities'),
        cvTracker.map((c) => c.nationality),
        manpowerRequests.map((r) => r.nationality)
      ),
    [getDropdownOptions, cvTracker, manpowerRequests]
  );

  const nationalitySuggestions = useMemo(() => {
    const q = nationalityInput.trim().toLowerCase();
    if (!q) return [];
    const startsWith: string[] = [];
    const includes: string[] = [];
    for (const opt of existingNationalities) {
      const lower = opt.toLowerCase();
      if (lower === q) continue;
      if (lower.startsWith(q)) startsWith.push(opt);
      else if (lower.includes(q)) includes.push(opt);
    }
    return [...startsWith, ...includes].slice(0, 8);
  }, [nationalityInput, existingNationalities]);

  // Existing projects for typeahead suggestions while typing
  const existingProjects = useMemo(
    () =>
      mergeUniqueDropdownOptions(
        getDropdownOptions('projects'),
        criticalPositions.map((p) => p.project),
        manpowerRequests.map((r) => r.project)
      ),
    [getDropdownOptions, criticalPositions, manpowerRequests]
  );

  const projectSuggestions = useMemo(() => {
    const q = projectInput.trim().toLowerCase();
    if (!q) return [];
    const startsWith: string[] = [];
    const includes: string[] = [];
    for (const opt of existingProjects) {
      const lower = opt.toLowerCase();
      if (lower === q) continue;
      if (lower.startsWith(q)) startsWith.push(opt);
      else if (lower.includes(q)) includes.push(opt);
    }
    return [...startsWith, ...includes].slice(0, 8);
  }, [projectInput, existingProjects]);

  // Scope manpower requests to department for non-Recruitment users
  const scopedRequests = useMemo(() => {
    if (!isDepartmentOnlyUser || !userDept) return manpowerRequests;
    return manpowerRequests.filter((r) => matchesDepartmentScope(r.department, userDept));
  }, [manpowerRequests, isDepartmentOnlyUser, userDept]);

  // Compute live recruitment pipeline metrics per Manpower Request
  const metricsByRequestId = useMemo(() => {
    const map = new Map<string, LiveManpowerMetrics>();
    const cpById = new Map(criticalPositions.map((cp) => [cp.id, cp]));

    for (const req of scopedRequests) {
      const baseSalt = normalizeBaseSalt(req.saltNumber);
      const targetPos = normText(req.position);
      const targetDept = req.department.trim();
      const linkedCp = req.linkedCriticalPositionId
        ? cpById.get(req.linkedCriticalPositionId)
        : undefined;

      // 1. Sourced candidates from CV Tracker
      const sourcedList: CVTrackerRecord[] = [];
      const seenCvIds = new Set<string>();
      for (const cv of cvTracker) {
        const cvSalt = normalizeBaseSalt(cv.saltNumber);
        const matchesSalt = Boolean(baseSalt && cvSalt && cvSalt === baseSalt);
        const matchesPosDept =
          Boolean(targetPos && targetDept) &&
          (normText(cv.positionLevel) === targetPos || normText(cv.positionApplied) === targetPos) &&
          matchesDepartmentListScope(cv.departments, targetDept);
        if (matchesSalt || matchesPosDept) {
          if (!seenCvIds.has(cv.id)) {
            seenCvIds.add(cv.id);
            sourcedList.push(cv);
          }
        }
      }
      const sourcedCount = Math.max(sourcedList.length, linkedCp?.cvDevelop ?? 0);

      // 2. Underprocess candidates
      const underprocessList: CandidateRecord[] = [];
      const seenUpIds = new Set<string>();
      for (const cand of activeUnderprocess) {
        const candSalt = normalizeBaseSalt(cand.salt);
        const matchesCp = Boolean(
          req.linkedCriticalPositionId && cand.criticalPositionId === req.linkedCriticalPositionId
        );
        const matchesSalt = Boolean(baseSalt && candSalt && candSalt === baseSalt);
        const matchesPosDept =
          Boolean(targetPos && targetDept) &&
          normText(cand.positionDisc) === targetPos &&
          matchesDepartmentScope(cand.department, targetDept);
        if (matchesCp || matchesSalt || matchesPosDept) {
          if (!seenUpIds.has(cand.id)) {
            seenUpIds.add(cand.id);
            underprocessList.push(cand);
          }
        }
      }
      const underprocessCount = Math.max(underprocessList.length, linkedCp?.underHiring ?? 0);

      // 3. Joined employees (Newly Joined + SALT Status Joined slots, deduplicated by name)
      const joinedList: Array<{
        id: string;
        name: string;
        joinedDate: string;
        salt: string;
        source: string;
      }> = [];
      const seenJoinedNames = new Set<string>();

      for (const emp of newlyJoined as NewlyJoinedRecord[]) {
        const empSalt = normalizeBaseSalt(emp.salt);
        const matchesCp = Boolean(
          req.linkedCriticalPositionId && emp.criticalPositionId === req.linkedCriticalPositionId
        );
        const matchesSalt = Boolean(baseSalt && empSalt && empSalt === baseSalt);
        const matchesPosDept =
          Boolean(targetPos && targetDept) &&
          normText(emp.positionDisc) === targetPos &&
          matchesDepartmentScope(emp.department, targetDept);
        if (matchesCp || matchesSalt || matchesPosDept) {
          const nameKey = normText(emp.name) || emp.id;
          if (!seenJoinedNames.has(nameKey)) {
            seenJoinedNames.add(nameKey);
            joinedList.push({
              id: emp.id,
              name: emp.name || 'Unnamed Employee',
              joinedDate: emp.joinedDate || '—',
              salt: emp.salt || req.saltNumber,
              source: 'Newly Joined',
            });
          }
        }
      }

      if (baseSalt) {
        for (const rp of recruitmentPlan) {
          if (normText(rp.status) !== 'joined') continue;
          const rpSalt = normalizeBaseSalt(rp.saltNo || rp.contractNo);
          if (rpSalt && rpSalt === baseSalt) {
            const nameKey = normText(rp.name) || rp.id;
            if (!seenJoinedNames.has(nameKey)) {
              seenJoinedNames.add(nameKey);
              joinedList.push({
                id: rp.id,
                name: rp.name || rp.contractNo || 'Joined Slot',
                joinedDate: rp.joiningDate || '—',
                salt: rp.contractNo || rp.saltNo,
                source: 'SALT Status',
              });
            }
          }
        }
      }

      const joinedCount = Math.max(joinedList.length, linkedCp?.arrivedJoined ?? 0);
      const balanceCount = Math.max(0, req.numberOfOpenings - joinedCount);

      let effectiveStatus: LiveManpowerMetrics['effectiveStatus'] = 'Pending Review';
      if (req.approvalStatus === 'Rejected') {
        effectiveStatus = 'Rejected';
      } else if (req.approvalStatus === 'Approved') {
        if (req.recruitmentStatus === 'Completed' || joinedCount >= req.numberOfOpenings) {
          effectiveStatus = 'Completed';
        } else {
          effectiveStatus = 'Ongoing';
        }
      }

      map.set(req.id, {
        sourcedCount,
        underprocessCount,
        joinedCount,
        balanceCount,
        effectiveStatus,
        sourcedList,
        underprocessList,
        joinedList,
      });
    }

    return map;
  }, [scopedRequests, criticalPositions, cvTracker, activeUnderprocess, newlyJoined, recruitmentPlan]);

  // Department filter options strictly from existing manpower requests
  const filterDepartmentOptions = useMemo(() => {
    const map = new Map<string, { label: string; count: number }>();
    for (const r of scopedRequests) {
      const label = r.department.trim();
      if (!label) continue;
      const key = label.toLowerCase();
      const entry = map.get(key) ?? { label, count: 0 };
      entry.count += 1;
      map.set(key, entry);
    }
    return Array.from(map.values());
  }, [scopedRequests]);

  // Filtered list
  const filteredRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedRequests.filter((r) => {
      const m = metricsByRequestId.get(r.id);
      const effStatus = m?.effectiveStatus ?? 'Pending Review';

      if (!isDepartmentOnlyUser && deptFilter) {
        if (r.department.trim().toLowerCase() !== deptFilter.trim().toLowerCase()) return false;
      }
      if (statusFilter && effStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return [
        r.requestCode,
        r.department,
        r.position,
        r.nationality,
        r.project,
        r.saltNumber,
        r.requestedByName,
      ].some((v) => (v || '').toLowerCase().includes(q));
    });
  }, [scopedRequests, metricsByRequestId, isDepartmentOnlyUser, deptFilter, statusFilter, search]);

  // Summary KPIs
  const summaryStats = useMemo(() => {
    let pending = 0;
    let ongoing = 0;
    let completed = 0;
    let rejected = 0;
    let totalOpenings = 0;
    let totalSourced = 0;
    let totalUnderprocess = 0;
    let totalJoined = 0;

    for (const r of filteredRequests) {
      const m = metricsByRequestId.get(r.id);
      const st = m?.effectiveStatus ?? 'Pending Review';
      if (st === 'Pending Review') pending += 1;
      else if (st === 'Ongoing') ongoing += 1;
      else if (st === 'Completed') completed += 1;
      else if (st === 'Rejected') rejected += 1;

      if (st === 'Ongoing' || st === 'Completed') {
        totalOpenings += r.numberOfOpenings;
        totalSourced += m?.sourcedCount ?? 0;
        totalUnderprocess += m?.underprocessCount ?? 0;
        totalJoined += m?.joinedCount ?? 0;
      }
    }

    return {
      total: filteredRequests.length,
      pending,
      ongoing,
      completed,
      rejected,
      totalOpenings,
      totalSourced,
      totalUnderprocess,
      totalJoined,
    };
  }, [filteredRequests, metricsByRequestId]);

  function openRaiseModal() {
    setDepartmentInput(
      isDepartmentOnlyUser && userDept
        ? userDept
        : deptFilter || directoryDepartments[0] || ''
    );
    setPositionInput('');
    setPositionSuggestOpen(false);
    setNationalityInput('');
    setNationalitySuggestOpen(false);
    setProjectInput('');
    setProjectSuggestOpen(false);
    setOpeningsInput(1);
    setSaltNumberInput('');
    setRemarksInput('');
    setSaltFileName('');
    setSaltFileMimeType('');
    setSaltFileSize(0);
    setSaltFileBase64('');
    if (fileInputRef.current) fileInputRef.current.value = '';
    setRaiseModalOpen(true);
  }

  function handleSaltFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_SALT_FILE_BYTES) {
      notify(
        'error',
        `SALT file is too large (${formatBytes(file.size)}). Please upload a file under 650 KB (PDF, Word, Excel, or compressed image).`
      );
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64Only = result.includes(',') ? result.split(',')[1] : result;
      if (base64Only.length > 900000) {
        notify('error', 'Encoded SALT file exceeds the storage limit. Please compress and retry.');
        return;
      }
      setSaltFileName(file.name);
      setSaltFileMimeType(resolveSaltMimeType(file.name, file.type));
      setSaltFileSize(file.size);
      setSaltFileBase64(base64Only);
    };
    reader.onerror = () => {
      notify('error', 'Failed to read the selected SALT file.');
    };
    reader.readAsDataURL(file);
  }

  function clearSelectedSaltFile() {
    setSaltFileName('');
    setSaltFileMimeType('');
    setSaltFileSize(0);
    setSaltFileBase64('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function handleRaiseSubmit(e: FormEvent) {
    e.preventDefault();
    if (!profile) return;

    const finalDept = isDepartmentOnlyUser && userDept ? userDept : departmentInput.trim();
    if (!finalDept) {
      notify('error', 'Department is required.');
      return;
    }
    if (!positionInput.trim()) {
      notify('error', 'Position is required.');
      return;
    }
    if (!nationalityInput.trim()) {
      notify('error', 'Nationality is required.');
      return;
    }
    if (!projectInput.trim()) {
      notify('error', 'Project is required.');
      return;
    }
    if (!saltNumberInput.trim()) {
      notify('error', 'SALT Number is required.');
      return;
    }
    if (!saltFileBase64 || !saltFileName) {
      notify('error', 'Please upload the SALT file before submitting the manpower request.');
      return;
    }

    setSubmitting(true);
    try {
      const { requestCode } = await createManpowerRequest(profile, {
        department: capitalizeUserTextOnCommit(finalDept),
        position: capitalizeUserTextOnCommit(positionInput),
        nationality: capitalizeUserTextOnCommit(nationalityInput),
        project: capitalizeUserTextOnCommit(projectInput),
        numberOfOpenings: Math.max(1, Math.min(500, Math.round(openingsInput || 1))),
        saltNumber: saltNumberInput.trim(),
        saltFileName,
        saltFileMimeType,
        saltFileSize,
        saltFileBase64,
        remarks: remarksInput.trim(),
      });
      notify(
        'success',
        `Manpower Request ${requestCode} submitted for Recruitment review.`
      );
      setRaiseModalOpen(false);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSubmitting(false);
    }
  }

  function openReviewModal(req: ManpowerRequestRecord, defaultDecision: 'approve' | 'reject' = 'approve') {
    setReviewTarget(req);
    setReviewDecision(defaultDecision);
    setReviewNotes('');
  }

  async function handleReviewSubmit(e: FormEvent) {
    e.preventDefault();
    if (!profile || !reviewTarget || !isRecruitmentReviewer) return;

    if (reviewDecision === 'reject' && !reviewNotes.trim()) {
      notify('error', 'Please enter a rejection reason.');
      return;
    }

    setReviewSubmitting(true);
    try {
      if (reviewDecision === 'approve') {
        const nextCriticalSrNo =
          criticalPositions.reduce((max, cp) => Math.max(max, cp.srNo || 0), 0) + 1;
        await approveManpowerRequestAndCopyToCritical(profile, reviewTarget, {
          reviewNotes: reviewNotes.trim(),
          nextCriticalSrNo,
        });
        notify(
          'success',
          `${reviewTarget.requestCode} approved! A copy has been sent to Critical Position to start sourcing.`
        );
      } else {
        await rejectManpowerRequest(profile, reviewTarget, reviewNotes.trim());
        notify('info', `${reviewTarget.requestCode} has been rejected.`);
      }
      setReviewTarget(null);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setReviewSubmitting(false);
    }
  }

  async function handleToggleRecruitmentStatus(
    req: ManpowerRequestRecord,
    nextStatus: 'Ongoing' | 'Completed'
  ) {
    if (!profile || !isRecruitmentReviewer) return;
    setUpdatingStatusId(req.id);
    try {
      await updateManpowerRequestRecruitmentStatus(profile, req, nextStatus);
      notify('success', `${req.requestCode} marked as ${nextStatus}.`);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setUpdatingStatusId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!profile || !deleteTarget || !isRecruitmentReviewer) return;
    setDeleting(true);
    try {
      await deleteManpowerRequest(profile, deleteTarget);
      notify('success', `Manpower Request ${deleteTarget.requestCode} deleted.`);
      if (expandedId === deleteTarget.id) setExpandedId(null);
      setDeleteTarget(null);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setDeleting(false);
    }
  }

  function renderStatusBadge(status: LiveManpowerMetrics['effectiveStatus']) {
    if (status === 'Pending Review') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]">
          <Clock className="w-3 h-3" />
          Pending Review
        </span>
      );
    }
    if (status === 'Ongoing') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold bg-[#FFF4ED] text-[#C84D00] border-[#FDBA74]">
          <Users className="w-3 h-3" />
          Ongoing
        </span>
      );
    }
    if (status === 'Completed') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]">
          <CheckCircle2 className="w-3 h-3" />
          Completed
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]">
        <XCircle className="w-3 h-3" />
        Rejected
      </span>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Primary CTA */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="font-display text-xl font-bold text-[#111111]">
              {isDepartmentOnlyUser && userDept
                ? `${userDept} Manpower Request`
                : 'Manpower Request'}
            </h2>
            {isDepartmentOnlyUser && userDept && (
              <span className="px-2 py-0.5 text-[11px] font-semibold rounded-md bg-[#FFF4ED] text-[#C84D00] border border-[#FED7AA]">
                {userDept} Scope
              </span>
            )}
          </div>
          <p className="text-xs text-[#64748B] mt-1">
            Raise department manpower requisitions with SALT file attachment. Approved requests are
            automatically copied to Critical Position with live Sourced, Underprocess, and Joined
            tracking.
          </p>
        </div>

        <button
          type="button"
          onClick={openRaiseModal}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#FF6900] hover:bg-[#E05C00] rounded-lg shadow-xs transition-colors cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          Raise Manpower Request
        </button>
      </div>

      {/* Compact KPI Summary Strip (renders only active summary cards when requests exist) */}
      {summaryStats.total > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="bg-white border border-[#E3E3E3] rounded-xl p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
              Total Requests
            </p>
            <p className="mt-1 font-display text-2xl font-bold text-[#111111] tabular-nums">
              {summaryStats.total}
            </p>
          </div>

          <div className="bg-white border border-[#E3E3E3] rounded-xl p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#92400E]">
              Pending Review
            </p>
            <p className="mt-1 font-display text-2xl font-bold text-[#B45309] tabular-nums">
              {summaryStats.pending}
            </p>
          </div>

          <div className="bg-white border border-[#E3E3E3] rounded-xl p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#C84D00]">
              Ongoing
            </p>
            <p className="mt-1 font-display text-2xl font-bold text-[#FF6900] tabular-nums">
              {summaryStats.ongoing}
            </p>
          </div>

          <div className="bg-white border border-[#E3E3E3] rounded-xl p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#1D4ED8]">
              Sourced CVs
            </p>
            <p className="mt-1 font-display text-2xl font-bold text-[#1E3A8A] tabular-nums">
              {summaryStats.totalSourced}
            </p>
          </div>

          <div className="bg-white border border-[#E3E3E3] rounded-xl p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#92400E]">
              Underprocess
            </p>
            <p className="mt-1 font-display text-2xl font-bold text-[#D97706] tabular-nums">
              {summaryStats.totalUnderprocess}
            </p>
          </div>

          <div className="bg-white border border-[#E3E3E3] rounded-xl p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#065F46]">
              Joined / Openings
            </p>
            <p className="mt-1 font-display text-2xl font-bold text-[#059669] tabular-nums">
              {summaryStats.totalJoined}
              <span className="text-sm font-semibold text-[#64748B]">
                /{summaryStats.totalOpenings}
              </span>
            </p>
          </div>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-3.5 flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#746661] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Request Code, Position, Project, SALT No., Nationality, or Department..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isDepartmentOnlyUser && filterDepartmentOptions.length > 0 && (
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              aria-label="Filter by Department"
              className="px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
            >
              <option value="">All Departments ({scopedRequests.length})</option>
              {filterDepartmentOptions.map((d) => (
                <option key={d.label} value={d.label}>
                  {d.label} ({d.count})
                </option>
              ))}
            </select>
          )}

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by Status"
            className="px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
          >
            <option value="">All Statuses</option>
            <option value="Pending Review">Pending Review</option>
            <option value="Ongoing">Ongoing</option>
            <option value="Completed">Completed</option>
            <option value="Rejected">Rejected</option>
          </select>
        </div>
      </div>

      {/* Main Manpower Requests Table (Compact single-open accordion) */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-[#2C2C31] text-white">
              <tr>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap border-r border-white/10">
                  Req. Code
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap text-center border-r border-white/10">
                  Department
                </th>
                <th className="px-3 py-2.5 font-semibold border-r border-white/10">
                  Position / Project
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap text-center border-r border-white/10">
                  SALT No. & File
                </th>
                <th className="px-2.5 py-2.5 font-semibold whitespace-nowrap text-center border-r border-white/10 w-[74px]">
                  Openings
                </th>
                <th className="px-2.5 py-2.5 font-semibold whitespace-nowrap text-center border-r border-white/10 w-[74px]">
                  Sourced
                </th>
                <th className="px-2.5 py-2.5 font-semibold whitespace-nowrap text-center border-r border-white/10 w-[92px]">
                  Underprocess
                </th>
                <th className="px-2.5 py-2.5 font-semibold whitespace-nowrap text-center border-r border-white/10 w-[74px]">
                  Joined
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap text-center border-r border-white/10">
                  Status
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap text-right">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAEAEA]">
              {filteredRequests.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-6 py-12 text-center">
                    <div className="max-w-sm mx-auto space-y-2">
                      <UserPlus className="w-8 h-8 text-[#CBD5E1] mx-auto" />
                      <p className="text-sm font-semibold text-[#1E293B]">
                        No Manpower Requests yet
                      </p>
                      <p className="text-xs text-[#64748B]">
                        Click &ldquo;Raise Manpower Request&rdquo; to submit a requisition with
                        SALT file for Recruitment approval.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredRequests.map((req) => {
                  const m = metricsByRequestId.get(req.id)!;
                  const isExpanded = expandedId === req.id;
                  const isApproved = req.approvalStatus === 'Approved';

                  return (
                    <Fragment key={req.id}>
                      <tr
                        onClick={() => setExpandedId((prev) => (prev === req.id ? null : req.id))}
                        className={`cursor-pointer transition-colors ${
                          isExpanded
                            ? 'bg-[#FFF7F1] border-t border-t-[#FED7AA]'
                            : 'bg-white hover:bg-[#FFF9F4]'
                        }`}
                      >
                        <td className="px-3 py-2.5 font-mono font-bold text-[#111111] whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {isExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5 text-[#FF6900] shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                            )}
                            <div>
                              <div>{req.requestCode}</div>
                              <div className="text-[10px] font-sans font-normal text-[#64748B]">
                                {formatDisplayDate(req.createdAt)}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          <span className="inline-flex px-2 py-0.5 rounded-md bg-[#F1F5F9] text-[#1E293B] font-semibold border border-[#E2E8F0]">
                            {req.department}
                          </span>
                        </td>

                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-[#111111]">{req.position}</div>
                          <div className="text-[11px] text-[#64748B] mt-0.5">
                            {req.project} · <span className="text-[#475569]">{req.nationality}</span>
                          </div>
                        </td>

                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          <div className="font-mono font-semibold text-[#1E293B]">
                            {req.saltNumber}
                          </div>
                          {req.saltFileBase64 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPreviewTarget(req);
                              }}
                              className="mt-0.5 inline-flex items-center gap-1 text-[10px] font-semibold text-[#C84D00] hover:underline cursor-pointer"
                              title={`View ${req.saltFileName}`}
                            >
                              <FileText className="w-3 h-3" />
                              View SALT File
                            </button>
                          )}
                        </td>

                        <td className="px-2.5 py-2.5 text-center font-mono font-bold text-[#111111] tabular-nums bg-[#FAFAFA] border-l border-[#F1F5F9]">
                          {req.numberOfOpenings}
                        </td>

                        <td className="px-2.5 py-2.5 text-center font-mono tabular-nums border-l border-[#F1F5F9]">
                          {isApproved ? (
                            m.sourcedCount > 0 ? (
                              <span className="inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 rounded-md bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE] font-bold">
                                {m.sourcedCount}
                              </span>
                            ) : (
                              <span className="text-[#94A3B8]">0</span>
                            )
                          ) : (
                            <span className="text-[#CBD5E1]">—</span>
                          )}
                        </td>

                        <td className="px-2.5 py-2.5 text-center font-mono tabular-nums border-l border-[#F1F5F9]">
                          {isApproved ? (
                            m.underprocessCount > 0 ? (
                              <span className="inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 rounded-md bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A] font-bold">
                                {m.underprocessCount}
                              </span>
                            ) : (
                              <span className="text-[#94A3B8]">0</span>
                            )
                          ) : (
                            <span className="text-[#CBD5E1]">—</span>
                          )}
                        </td>

                        <td className="px-2.5 py-2.5 text-center font-mono tabular-nums border-l border-[#F1F5F9]">
                          {isApproved ? (
                            <div className="flex flex-col items-center">
                              {m.joinedCount > 0 ? (
                                <span className="inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 rounded-md bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0] font-bold">
                                  {m.joinedCount}
                                </span>
                              ) : (
                                <span className="text-[#94A3B8]">0</span>
                              )}
                              {m.balanceCount > 0 && (
                                <span className="text-[10px] font-sans text-[#C84D00] mt-0.5">
                                  Bal {m.balanceCount}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[#CBD5E1]">—</span>
                          )}
                        </td>

                        <td className="px-3 py-2.5 text-center whitespace-nowrap border-l border-[#F1F5F9]">
                          {renderStatusBadge(m.effectiveStatus)}
                        </td>

                        <td className="px-3 py-2.5 text-right whitespace-nowrap border-l border-[#F1F5F9]">
                          <div className="inline-flex items-center gap-1.5">
                            {isRecruitmentReviewer && req.approvalStatus === 'Pending Review' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openReviewModal(req, 'approve');
                                }}
                                className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[#2C2C31] hover:bg-[#1E1E22] text-white transition-colors cursor-pointer"
                              >
                                Review
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedId((prev) => (prev === req.id ? null : req.id));
                              }}
                              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                                isExpanded
                                  ? 'bg-[#FF6900] text-white border-[#FF6900]'
                                  : 'bg-white text-[#334155] border-[#E2E8F0] hover:border-[#FF6900] hover:text-[#C84D00]'
                              }`}
                            >
                              {isExpanded ? 'Hide' : 'Details'}
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Expanded Single-Open Detail Panel */}
                      {isExpanded && (
                        <tr className="bg-[#F8FAFC]">
                          <td colSpan={10} className="p-0 border-b-2 border-b-[#CBD5E1]">
                            <div className="px-4 py-4 border-l-4 border-l-[#FF6900] space-y-4">
                              {/* Top Info + SALT Attachment + Reviewer Controls */}
                              <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                                <div className="lg:col-span-2 bg-white border border-[#E2E8F0] rounded-lg p-3.5 space-y-2">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="font-semibold text-[#111111]">
                                      {req.requestCode} — {req.position}
                                    </div>
                                    <div className="text-[11px] text-[#64748B]">
                                      Raised by{' '}
                                      <strong className="text-[#1E293B]">
                                        {req.requestedByName}
                                      </strong>{' '}
                                      on {formatDisplayDate(req.createdAt)}
                                    </div>
                                  </div>

                                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] pt-1 border-t border-[#F1F5F9]">
                                    <div>
                                      <span className="text-[#64748B] block">Department</span>
                                      <strong className="text-[#111111]">{req.department}</strong>
                                    </div>
                                    <div>
                                      <span className="text-[#64748B] block">Project</span>
                                      <strong className="text-[#111111]">{req.project}</strong>
                                    </div>
                                    <div>
                                      <span className="text-[#64748B] block">Nationality</span>
                                      <strong className="text-[#111111]">{req.nationality}</strong>
                                    </div>
                                    <div>
                                      <span className="text-[#64748B] block">SALT Number</span>
                                      <strong className="font-mono text-[#111111]">
                                        {req.saltNumber}
                                      </strong>
                                    </div>
                                  </div>

                                  {req.remarks && (
                                    <div className="pt-2 border-t border-[#F1F5F9] text-[11px] text-[#334155]">
                                      <span className="font-semibold text-[#64748B]">
                                        Department Notes:{' '}
                                      </span>
                                      {req.remarks}
                                    </div>
                                  )}

                                  {req.approvalStatus === 'Approved' && (
                                    <div className="pt-2 border-t border-[#F1F5F9] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                      <div className="text-[#065F46]">
                                        Approved by <strong>{req.reviewedByName || 'Recruitment'}</strong>
                                        {req.reviewedAt ? ` on ${formatDisplayDate(req.reviewedAt)}` : ''}
                                        {req.reviewNotes ? ` · "${req.reviewNotes}"` : ''}
                                      </div>
                                      {req.linkedCriticalPositionId &&
                                        canOpenCriticalPositions &&
                                        onNavigateToCriticalPosition && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              onNavigateToCriticalPosition(
                                                req.linkedCriticalPositionId
                                              )
                                            }
                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#FFF4ED] text-[#C84D00] border border-[#FED7AA] font-semibold hover:bg-[#FFEDD5] cursor-pointer"
                                          >
                                            Open in Critical Position
                                            <ArrowUpRight className="w-3 h-3" />
                                          </button>
                                        )}
                                    </div>
                                  )}

                                  {req.approvalStatus === 'Rejected' && (
                                    <div className="pt-2 border-t border-[#FECACA] bg-[#FEF2F2] -mx-3.5 -mb-3.5 px-3.5 py-2.5 rounded-b-lg text-[11px] text-[#991B1B]">
                                      <strong>Rejected by {req.reviewedByName || 'Recruitment'}</strong>
                                      {req.reviewedAt ? ` (${formatDisplayDate(req.reviewedAt)})` : ''}:{' '}
                                      {req.rejectionReason || 'No reason provided.'}
                                    </div>
                                  )}
                                </div>

                                {/* SALT File & Actions Card */}
                                <div className="bg-white border border-[#E2E8F0] rounded-lg p-3.5 flex flex-col justify-between gap-3">
                                  <div>
                                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                                      SALT Document Attachment
                                    </p>
                                    {req.saltFileBase64 ? (
                                      <div className="mt-2 p-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]">
                                        <div className="flex items-start gap-2">
                                          <FileText className="w-4 h-4 text-[#FF6900] shrink-0 mt-0.5" />
                                          <div className="min-w-0 flex-1">
                                            <p
                                              className="text-xs font-semibold text-[#111111] truncate"
                                              title={req.saltFileName}
                                            >
                                              {req.saltFileName}
                                            </p>
                                            <p className="text-[10px] text-[#64748B]">
                                              {formatBytes(req.saltFileSize)}
                                            </p>
                                          </div>
                                        </div>
                                        <div className="mt-2.5 flex items-center gap-2">
                                          <button
                                            type="button"
                                            onClick={() => setPreviewTarget(req)}
                                            className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#1E293B] bg-white hover:bg-[#F1F5F9] border border-[#E2E8F0] rounded-md cursor-pointer"
                                          >
                                            <Eye className="w-3.5 h-3.5" />
                                            Preview
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => downloadSaltFile(req)}
                                            className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#2C2C31] hover:bg-[#1E1E22] rounded-md cursor-pointer"
                                          >
                                            <Download className="w-3.5 h-3.5" />
                                            Download
                                          </button>
                                        </div>
                                      </div>
                                    ) : (
                                      <p className="mt-2 text-[11px] text-[#94A3B8] italic">
                                        No SALT file attached.
                                      </p>
                                    )}
                                  </div>

                                  {isRecruitmentReviewer && (
                                    <div className="pt-2 border-t border-[#F1F5F9] flex flex-wrap items-center gap-2">
                                      {req.approvalStatus === 'Pending Review' && (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() => openReviewModal(req, 'approve')}
                                            className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#059669] hover:bg-[#047857] rounded-md cursor-pointer"
                                          >
                                            <CheckCircle2 className="w-3.5 h-3.5" />
                                            Approve
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => openReviewModal(req, 'reject')}
                                            className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#DC2626] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-md cursor-pointer"
                                          >
                                            <XCircle className="w-3.5 h-3.5" />
                                            Reject
                                          </button>
                                        </>
                                      )}

                                      {req.approvalStatus === 'Approved' && (
                                        <button
                                          type="button"
                                          disabled={updatingStatusId === req.id}
                                          onClick={() =>
                                            void handleToggleRecruitmentStatus(
                                              req,
                                              req.recruitmentStatus === 'Completed'
                                                ? 'Ongoing'
                                                : 'Completed'
                                            )
                                          }
                                          className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#1E293B] bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded-md cursor-pointer disabled:opacity-50"
                                        >
                                          {updatingStatusId === req.id ? (
                                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                          ) : (
                                            <CheckCircle2 className="w-3.5 h-3.5 text-[#059669]" />
                                          )}
                                          {req.recruitmentStatus === 'Completed'
                                            ? 'Reopen as Ongoing'
                                            : 'Mark Completed'}
                                        </button>
                                      )}

                                      <button
                                        type="button"
                                        onClick={() => setDeleteTarget(req)}
                                        title="Delete manpower request"
                                        className="p-1.5 text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded-md border border-[#E2E8F0] cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>

                              {/* Live Sourcing / Underprocess / Joined Pipeline Breakdown (for Approved Requests) */}
                              {req.approvalStatus === 'Approved' && (
                                <div className="space-y-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="text-xs font-bold text-[#111111]">
                                      Live Recruitment Progress — {m.joinedCount} of{' '}
                                      {req.numberOfOpenings} Opening
                                      {req.numberOfOpenings > 1 ? 's' : ''} Filled
                                      {m.balanceCount > 0 ? (
                                        <span className="ml-2 text-[#C84D00] font-semibold">
                                          ({m.balanceCount} remaining)
                                        </span>
                                      ) : (
                                        <span className="ml-2 text-[#059669] font-semibold">
                                          (All openings filled)
                                        </span>
                                      )}
                                    </div>
                                    <div className="w-48 h-2 bg-[#E2E8F0] rounded-full overflow-hidden">
                                      <div
                                        className={`h-full transition-all ${
                                          m.balanceCount === 0 ? 'bg-[#059669]' : 'bg-[#FF6900]'
                                        }`}
                                        style={{
                                          width: `${Math.min(
                                            100,
                                            Math.round(
                                              (m.joinedCount / Math.max(1, req.numberOfOpenings)) *
                                                100
                                            )
                                          )}%`,
                                        }}
                                      />
                                    </div>
                                  </div>

                                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                    {/* Sourced Candidates */}
                                    <div className="bg-white border border-[#E2E8F0] rounded-lg p-3">
                                      <div className="flex items-center justify-between mb-2">
                                        <span className="text-[11px] font-bold uppercase tracking-wide text-[#1D4ED8] flex items-center gap-1.5">
                                          <Users className="w-3.5 h-3.5" />
                                          Sourced Candidates
                                        </span>
                                        <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-[#EFF6FF] text-[#1D4ED8]">
                                          {m.sourcedCount}
                                        </span>
                                      </div>
                                      {m.sourcedList.length === 0 ? (
                                        <p className="text-[11px] text-[#94A3B8] italic">
                                          No sourced CVs linked to this SALT / position yet.
                                        </p>
                                      ) : (
                                        <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                                          {m.sourcedList.map((cv) => (
                                            <div
                                              key={cv.id}
                                              className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-[#F1F5F9] last:border-b-0"
                                            >
                                              <span className="font-medium text-[#111111] truncate">
                                                {cv.candidateName}
                                              </span>
                                              <span className="text-[10px] text-[#64748B] shrink-0">
                                                {cv.interviewStatusDept ||
                                                  cv.departmentEvaluationResult ||
                                                  cv.recruitmentCvReviewResult ||
                                                  'Sourced'}
                                              </span>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>

                                    {/* Underprocess Candidates */}
                                    <div className="bg-white border border-[#E2E8F0] rounded-lg p-3">
                                      <div className="flex items-center justify-between mb-2">
                                        <span className="text-[11px] font-bold uppercase tracking-wide text-[#92400E] flex items-center gap-1.5">
                                          <Clock className="w-3.5 h-3.5" />
                                          Underprocess
                                        </span>
                                        <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-[#FFFBEB] text-[#92400E]">
                                          {m.underprocessCount}
                                        </span>
                                      </div>
                                      {m.underprocessList.length === 0 ? (
                                        <p className="text-[11px] text-[#94A3B8] italic">
                                          No candidates currently in mobilization.
                                        </p>
                                      ) : (
                                        <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                                          {m.underprocessList.map((cand) => (
                                            <div
                                              key={cand.id}
                                              className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-[#F1F5F9] last:border-b-0"
                                            >
                                              <span className="font-medium text-[#111111] truncate">
                                                {cand.name}
                                              </span>
                                              <span className="text-[10px] text-[#92400E] shrink-0">
                                                {cand.currentStage || cand.status || 'Underprocess'}
                                              </span>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>

                                    {/* Joined Employees */}
                                    <div className="bg-white border border-[#E2E8F0] rounded-lg p-3">
                                      <div className="flex items-center justify-between mb-2">
                                        <span className="text-[11px] font-bold uppercase tracking-wide text-[#065F46] flex items-center gap-1.5">
                                          <UserCheck className="w-3.5 h-3.5" />
                                          Joined
                                        </span>
                                        <span className="font-mono font-bold text-xs px-2 py-0.5 rounded bg-[#ECFDF5] text-[#065F46]">
                                          {m.joinedCount}
                                        </span>
                                      </div>
                                      {m.joinedList.length === 0 ? (
                                        <p className="text-[11px] text-[#94A3B8] italic">
                                          No candidates joined yet for this requisition.
                                        </p>
                                      ) : (
                                        <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                                          {m.joinedList.map((emp) => (
                                            <div
                                              key={emp.id}
                                              className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-[#F1F5F9] last:border-b-0"
                                            >
                                              <span className="font-medium text-[#111111] truncate">
                                                {emp.name}
                                              </span>
                                              <span className="text-[10px] text-[#065F46] shrink-0">
                                                {emp.joinedDate}
                                              </span>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Raise Manpower Request Modal */}
      {raiseModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-2xl w-full max-w-xl max-h-[90vh] flex flex-col shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between bg-[#FAFAFA]">
              <div>
                <h3 className="font-display text-base font-bold text-[#111111]">
                  Raise Manpower Request
                </h3>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  Fill out the required headcount details and attach the SALT file for Recruitment
                  approval.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRaiseModalOpen(false)}
                className="p-1.5 text-[#64748B] hover:text-[#111111] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleRaiseSubmit} className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Department */}
                <div>
                  {isDepartmentOnlyUser && userDept ? (
                    <>
                      <div className="flex items-center justify-between mb-1">
                        <label className="font-semibold text-[#334155]">Department</label>
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-[#C84D00]">
                          Auto
                        </span>
                      </div>
                      <input
                        type="text"
                        readOnly
                        value={userDept}
                        className="w-full px-3 py-2 border border-[#E3E3E3] bg-[#F8FAFC] text-[#475569] font-semibold rounded-lg cursor-not-allowed"
                      />
                    </>
                  ) : (
                    <>
                      <label className="block font-semibold text-[#334155] mb-1">
                        Department <span className="text-[#DC2626]">*</span>
                      </label>
                      <select
                        required
                        value={departmentInput}
                        onChange={(e) => setDepartmentInput(e.target.value)}
                        className="w-full px-3 py-2 border border-[#E3E3E3] rounded-lg bg-white focus:outline-none focus:border-[#FF6900]"
                      >
                        <option value="">Select Department...</option>
                        {directoryDepartments.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </>
                  )}
                </div>

                {/* Number of Openings */}
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">
                    Number of Openings <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={500}
                    value={openingsInput}
                    onChange={(e) =>
                      setOpeningsInput(Math.max(1, Math.min(500, Number(e.target.value) || 1)))
                    }
                    className="w-full px-3 py-2 border border-[#E3E3E3] rounded-lg font-mono focus:outline-none focus:border-[#FF6900]"
                  />
                </div>

                {/* Position (typeahead while typing) */}
                <div className="relative">
                  <label className="block font-semibold text-[#334155] mb-1">
                    Position <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    autoComplete="off"
                    value={positionInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPositionInput(val);
                      setPositionSuggestOpen(val.trim().length > 0);
                    }}
                    onFocus={() => {
                      if (positionInput.trim().length > 0) setPositionSuggestOpen(true);
                    }}
                    onBlur={() => setTimeout(() => setPositionSuggestOpen(false), 150)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setPositionSuggestOpen(false);
                    }}
                    placeholder="Type position title..."
                    className="w-full px-3 py-2 border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                  {positionSuggestOpen && positionSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-[#E3E3E3] rounded-lg shadow-lg overflow-hidden">
                      <div className="max-h-40 overflow-y-auto divide-y divide-[#F1F5F9]">
                        {positionSuggestions.map((pos) => (
                          <button
                            key={pos}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setPositionInput(pos);
                              setPositionSuggestOpen(false);
                            }}
                            className="w-full text-left px-3 py-2 text-xs text-[#111111] hover:bg-[#FFF4ED] hover:text-[#C84D00] cursor-pointer"
                          >
                            {pos}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Nationality (typeahead while typing) */}
                <div className="relative">
                  <label className="block font-semibold text-[#334155] mb-1">
                    Nationality <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    autoComplete="off"
                    value={nationalityInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNationalityInput(val);
                      setNationalitySuggestOpen(val.trim().length > 0);
                    }}
                    onFocus={() => {
                      if (nationalityInput.trim().length > 0) setNationalitySuggestOpen(true);
                    }}
                    onBlur={() => setTimeout(() => setNationalitySuggestOpen(false), 150)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setNationalitySuggestOpen(false);
                    }}
                    placeholder="e.g. Any Nationality, Saudi, Indian..."
                    className="w-full px-3 py-2 border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                  {nationalitySuggestOpen && nationalitySuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-[#E3E3E3] rounded-lg shadow-lg overflow-hidden">
                      <div className="max-h-40 overflow-y-auto divide-y divide-[#F1F5F9]">
                        {nationalitySuggestions.map((nat) => (
                          <button
                            key={nat}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setNationalityInput(nat);
                              setNationalitySuggestOpen(false);
                            }}
                            className="w-full text-left px-3 py-2 text-xs text-[#111111] hover:bg-[#FFF4ED] hover:text-[#C84D00] cursor-pointer"
                          >
                            {nat}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Project (typeahead while typing) */}
                <div className="relative">
                  <label className="block font-semibold text-[#334155] mb-1">
                    Project <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    autoComplete="off"
                    value={projectInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setProjectInput(val);
                      setProjectSuggestOpen(val.trim().length > 0);
                    }}
                    onFocus={() => {
                      if (projectInput.trim().length > 0) setProjectSuggestOpen(true);
                    }}
                    onBlur={() => setTimeout(() => setProjectSuggestOpen(false), 150)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setProjectSuggestOpen(false);
                    }}
                    placeholder="Type project name..."
                    className="w-full px-3 py-2 border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                  {projectSuggestOpen && projectSuggestions.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-[#E3E3E3] rounded-lg shadow-lg overflow-hidden">
                      <div className="max-h-40 overflow-y-auto divide-y divide-[#F1F5F9]">
                        {projectSuggestions.map((proj) => (
                          <button
                            key={proj}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setProjectInput(proj);
                              setProjectSuggestOpen(false);
                            }}
                            className="w-full text-left px-3 py-2 text-xs text-[#111111] hover:bg-[#FFF4ED] hover:text-[#C84D00] cursor-pointer"
                          >
                            {proj}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* SALT Number */}
                <div>
                  <label className="block font-semibold text-[#334155] mb-1">
                    SALT Number <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={saltNumberInput}
                    onChange={(e) => setSaltNumberInput(e.target.value)}
                    placeholder="3113-REC-03xxxx-00xxx"
                    className="w-full px-3 py-2 border border-[#E3E3E3] rounded-lg font-mono focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
              </div>

              {/* Upload SALT File */}
              <div>
                <label className="block font-semibold text-[#334155] mb-1">
                  Upload SALT File <span className="text-[#DC2626]">*</span>
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg"
                  onChange={handleSaltFileChange}
                  className="hidden"
                />
                {saltFileName ? (
                  <div className="p-3 bg-[#FFF9F4] border border-[#FDBA74] rounded-lg flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText className="w-5 h-5 text-[#FF6900] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#111111] truncate">
                          {saltFileName}
                        </p>
                        <p className="text-[10px] text-[#64748B]">{formatBytes(saltFileSize)}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewTarget({
                            requestCode: 'Draft Request',
                            saltNumber: saltNumberInput.trim() || 'Pending SALT',
                            saltFileName,
                            saltFileMimeType,
                            saltFileSize,
                            saltFileBase64,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#1E293B] bg-white hover:bg-[#F1F5F9] border border-[#E2E8F0] rounded-md cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={clearSelectedSaltFile}
                        className="px-2 py-1 text-[11px] font-semibold text-[#DC2626] hover:bg-[#FEF2F2] rounded-md cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full p-4 border-2 border-dashed border-[#CBD5E1] hover:border-[#FF6900] bg-[#FAFAFA] hover:bg-[#FFF9F4] rounded-xl flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Upload className="w-5 h-5 text-[#FF6900]" />
                    <span className="text-xs font-semibold text-[#111111]">
                      Click to upload signed SALT file
                    </span>
                    <span className="text-[10px] text-[#64748B]">
                      PDF, Word, Excel, or Image (max 650 KB)
                    </span>
                  </button>
                )}
              </div>

              {/* Remarks */}
              <div>
                <label className="block font-semibold text-[#334155] mb-1">
                  Remarks / Justification (Optional)
                </label>
                <textarea
                  rows={2}
                  value={remarksInput}
                  onChange={(e) => setRemarksInput(e.target.value)}
                  placeholder="Target mobilization date, specific certifications, or client requirements..."
                  className="w-full px-3 py-2 border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                />
              </div>

              <div className="pt-2 border-t border-[#EAEAEA] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRaiseModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#475569] bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#FF6900] hover:bg-[#E05C00] rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  Submit Request
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Review / Approve / Reject Modal (Recruitment Only) */}
      {reviewTarget && isRecruitmentReviewer && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between bg-[#FAFAFA]">
              <div>
                <h3 className="font-display text-base font-bold text-[#111111]">
                  Review Manpower Request — {reviewTarget.requestCode}
                </h3>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  Approving automatically sends a copy to Critical Position and sets status to
                  Ongoing.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="p-1.5 text-[#64748B] hover:text-[#111111] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleReviewSubmit} className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* Summary Card */}
              <div className="p-3.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl space-y-2">
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <span className="text-[#64748B] block">Department</span>
                    <strong className="text-[#111111]">{reviewTarget.department}</strong>
                  </div>
                  <div>
                    <span className="text-[#64748B] block">Position</span>
                    <strong className="text-[#111111]">{reviewTarget.position}</strong>
                  </div>
                  <div>
                    <span className="text-[#64748B] block">Project</span>
                    <strong className="text-[#111111]">{reviewTarget.project}</strong>
                  </div>
                  <div>
                    <span className="text-[#64748B] block">Nationality & Openings</span>
                    <strong className="text-[#111111]">
                      {reviewTarget.nationality} · {reviewTarget.numberOfOpenings} opening(s)
                    </strong>
                  </div>
                  <div className="col-span-2">
                    <span className="text-[#64748B] block">SALT Number</span>
                    <strong className="font-mono text-[#111111]">{reviewTarget.saltNumber}</strong>
                  </div>
                </div>

                {reviewTarget.saltFileBase64 && (
                  <div className="pt-2 border-t border-[#E2E8F0] flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#334155] truncate">
                      SALT File: <strong>{reviewTarget.saltFileName}</strong>
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPreviewTarget(reviewTarget)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFEDD5] rounded-md cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadSaltFile(reviewTarget)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#1E293B] bg-white border border-[#E2E8F0] hover:bg-[#F1F5F9] rounded-md cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        Download
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Decision Selector */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setReviewDecision('approve')}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    reviewDecision === 'approve'
                      ? 'bg-[#ECFDF5] border-[#059669] text-[#065F46]'
                      : 'bg-white border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-bold text-xs">
                    <CheckCircle2 className="w-4 h-4" />
                    Approve & Start Sourcing
                  </div>
                  <p className="text-[10px] mt-1 opacity-80">
                    Copies to Critical Position and sets status to Ongoing.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setReviewDecision('reject')}
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    reviewDecision === 'reject'
                      ? 'bg-[#FEF2F2] border-[#DC2626] text-[#991B1B]'
                      : 'bg-white border-[#E2E8F0] text-[#475569] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-bold text-xs">
                    <XCircle className="w-4 h-4" />
                    Reject Request
                  </div>
                  <p className="text-[10px] mt-1 opacity-80">
                    Return to department with rejection explanation.
                  </p>
                </button>
              </div>

              {/* Notes / Rejection Reason */}
              <div>
                <label className="block font-semibold text-[#334155] mb-1">
                  {reviewDecision === 'approve' ? (
                    'Approval Notes (Optional)'
                  ) : (
                    <>
                      Rejection Reason <span className="text-[#DC2626]">*</span>
                    </>
                  )}
                </label>
                <textarea
                  rows={3}
                  required={reviewDecision === 'reject'}
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  placeholder={
                    reviewDecision === 'approve'
                      ? 'Optional note for sourcing team or requesting department...'
                      : 'Explain why this manpower request cannot be approved...'
                  }
                  className="w-full px-3 py-2 border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                />
              </div>

              <div className="pt-2 border-t border-[#EAEAEA] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviewTarget(null)}
                  className="px-4 py-2 text-xs font-semibold text-[#475569] bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reviewSubmitting}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-50 cursor-pointer ${
                    reviewDecision === 'approve'
                      ? 'bg-[#059669] hover:bg-[#047857]'
                      : 'bg-[#DC2626] hover:bg-[#B91C1C]'
                  }`}
                >
                  {reviewSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {reviewDecision === 'approve'
                    ? 'Approve & Copy to Critical Position'
                    : 'Confirm Rejection'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SALT File Preview Modal */}
      {previewTarget && (
        <div
          className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
          onClick={() => setPreviewTarget(null)}
        >
          <div
            className="bg-white border border-[#E3E3E3] rounded-2xl w-full max-w-5xl h-[90vh] flex flex-col shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-3.5 bg-[#2C2C31] text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-[#FF6900] text-[#18181B] flex items-center justify-center shrink-0">
                  {decodedPreview?.kind === 'excel' ? (
                    <Table2 className="w-4 h-4" />
                  ) : (
                    <FileText className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-display text-sm font-bold truncate">
                      {previewTarget.saltFileName || 'SALT Attachment'}
                    </h3>
                    {decodedPreview && decodedPreview.kind !== 'unsupported' && (
                      <span className="px-1.5 py-0.5 text-[10px] font-mono uppercase bg-white/10 rounded text-[#FFD2B3]">
                        {decodedPreview.kind}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#D4D4D8] truncate">
                    {[
                      previewTarget.requestCode,
                      previewTarget.saltNumber ? `SALT ${previewTarget.saltNumber}` : '',
                      formatBytes(previewTarget.saltFileSize),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {previewBlobUrl &&
                  (decodedPreview?.kind === 'pdf' || decodedPreview?.kind === 'image') && (
                    <a
                      href={previewBlobUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-white/10 hover:bg-white/20 border border-white/15 rounded-lg"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open Tab
                    </a>
                  )}
                <button
                  type="button"
                  onClick={() => downloadSaltFile(previewTarget)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTarget(null)}
                  aria-label="Close SALT file preview"
                  className="p-1.5 text-[#D4D4D8] hover:text-white hover:bg-white/10 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 min-h-0 bg-[#F4F4F5] overflow-auto flex flex-col p-3 sm:p-4">
              {previewError ? (
                <div className="flex-1 flex items-center justify-center">
                  <div className="text-center max-w-md space-y-3 bg-white p-6 rounded-xl border border-[#E2E8F0] shadow-xs">
                    <AlertCircle className="w-9 h-9 text-[#DC2626] mx-auto" />
                    <p className="text-xs font-semibold text-[#111111]">{previewError}</p>
                    <button
                      type="button"
                      onClick={() => downloadSaltFile(previewTarget)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download File
                    </button>
                  </div>
                </div>
              ) : decodedPreview?.kind === 'image' ? (
                !previewBlobUrl ? (
                  <div className="flex-1 flex items-center justify-center gap-2 text-xs text-[#64748B]">
                    <Loader2 className="w-4 h-4 text-[#FF6900] animate-spin" />
                    Loading image preview...
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col items-center gap-3 min-h-0">
                    <div className="flex items-center justify-end w-full shrink-0">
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
                        src={previewBlobUrl}
                        alt={previewTarget.saltFileName}
                        className={
                          imageZoomActual
                            ? 'max-w-none rounded-lg border border-[#E3E3E3] bg-white shadow-sm'
                            : 'max-w-full max-h-full object-contain rounded-lg border border-[#E3E3E3] bg-white shadow-sm'
                        }
                      />
                    </div>
                  </div>
                )
              ) : decodedPreview?.kind === 'pdf' ? (
                !previewBlobUrl ? (
                  <div className="flex-1 flex items-center justify-center gap-2 text-xs text-[#64748B]">
                    <Loader2 className="w-4 h-4 text-[#FF6900] animate-spin" />
                    Loading PDF preview...
                  </div>
                ) : (
                  <object
                    data={previewBlobUrl}
                    type="application/pdf"
                    className="w-full flex-1 min-h-0 rounded-xl border border-[#CBD5E1] bg-white"
                  >
                    <iframe
                      src={previewBlobUrl}
                      title={previewTarget.saltFileName || 'SALT PDF Preview'}
                      className="w-full h-full min-h-[70vh] rounded-xl bg-white"
                    />
                  </object>
                )
              ) : decodedPreview?.kind === 'excel' ? (
                <div className="flex-1 min-h-0 flex flex-col bg-white border border-[#E2E8F0] rounded-xl shadow-xs overflow-hidden">
                  {/* Sheet tabs bar */}
                  <div className="px-3 py-2 bg-[#FAFAFA] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {previewExcelSheets.map((sheet, idx) => (
                        <button
                          key={sheet.name}
                          type="button"
                          onClick={() => setActiveExcelSheetIdx(idx)}
                          className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                            idx === activeExcelSheetIdx
                              ? 'bg-[#2C2C31] text-white'
                              : 'bg-white text-[#475569] border border-[#E2E8F0] hover:bg-[#F1F5F9]'
                          }`}
                        >
                          {sheet.name}
                        </button>
                      ))}
                    </div>
                    {previewExcelSheets[activeExcelSheetIdx] && (
                      <span className="text-[11px] text-[#64748B]">
                        {previewExcelSheets[activeExcelSheetIdx].rows.length} rows
                      </span>
                    )}
                  </div>

                  {previewLoading ? (
                    <div className="flex-1 flex items-center justify-center gap-2 text-xs text-[#64748B]">
                      <Loader2 className="w-4 h-4 text-[#FF6900] animate-spin" />
                      Loading spreadsheet...
                    </div>
                  ) : (() => {
                    const currentSheet = previewExcelSheets[activeExcelSheetIdx];
                    if (!currentSheet || currentSheet.rows.length === 0) {
                      return (
                        <div className="flex-1 flex items-center justify-center p-8 text-xs text-[#64748B]">
                          This worksheet has no visible rows.
                        </div>
                      );
                    }
                    const colCount = currentSheet.rows[0]?.length || 0;
                    return (
                      <div className="flex-1 min-h-0 overflow-auto">
                        <table className="min-w-full border-collapse text-xs">
                          <thead className="sticky top-0 z-10 bg-[#F1F5F9]">
                            <tr>
                              <th className="w-10 px-2 py-1.5 text-center font-mono text-[10px] font-semibold text-[#64748B] border-b border-r border-[#CBD5E1] bg-[#E2E8F0]">
                                #
                              </th>
                              {Array.from({ length: colCount }).map((_, colIdx) => (
                                <th
                                  key={colIdx}
                                  className="px-2.5 py-1.5 text-center font-mono text-[10px] font-semibold text-[#475569] border-b border-r border-[#CBD5E1] whitespace-nowrap"
                                >
                                  {XLSX.utils.encode_col(colIdx)}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {currentSheet.rows.map((row, rowIdx) => (
                              <tr
                                key={rowIdx}
                                className={
                                  rowIdx === 0
                                    ? 'bg-[#FFF9F4] font-semibold text-[#111111]'
                                    : 'hover:bg-[#F8FAFC]'
                                }
                              >
                                <td className="px-2 py-1.5 text-center font-mono text-[10px] text-[#64748B] border-b border-r border-[#E2E8F0] bg-[#F8FAFC] select-none">
                                  {rowIdx + 1}
                                </td>
                                {row.map((cell, cellIdx) => (
                                  <td
                                    key={cellIdx}
                                    className="px-2.5 py-1.5 text-[#1E293B] border-b border-r border-[#E2E8F0] whitespace-pre-wrap align-top max-w-[320px] break-words"
                                  >
                                    {cell}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    );
                  })()}
                </div>
              ) : decodedPreview?.kind === 'docx' ? (
                <div className="flex-1 min-h-0 overflow-auto flex flex-col">
                  {previewLoading && (
                    <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#64748B]">
                      <Loader2 className="w-4 h-4 text-[#FF6900] animate-spin" />
                      Rendering Word document...
                    </div>
                  )}
                  <div
                    ref={docxContainerRef}
                    className={docxRendered ? 'sample-docx-preview w-full' : 'hidden'}
                  />
                  {!previewLoading && !docxRendered && previewText && (
                    <div className="max-w-4xl w-full mx-auto bg-white border border-[#E3E3E3] rounded-xl shadow-xs p-6 sm:p-8">
                      <pre className="whitespace-pre-wrap font-sans text-[13px] leading-relaxed text-[#18181B] break-words">
                        {previewText}
                      </pre>
                    </div>
                  )}
                  {!previewLoading && !docxRendered && !previewText && (
                    <div className="flex-1 flex items-center justify-center">
                      <div className="text-center max-w-md space-y-3 bg-white p-6 rounded-xl border border-[#E2E8F0] shadow-xs">
                        <FileText className="w-10 h-10 text-[#FF6900] mx-auto" />
                        <p className="text-xs font-semibold text-[#111111]">
                          {previewTarget.saltFileName}
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          No readable content could be displayed inline. Click Download to open the
                          document locally.
                        </p>
                        <button
                          type="button"
                          onClick={() => downloadSaltFile(previewTarget)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Download File
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : decodedPreview?.kind === 'text' ? (
                <div className="max-w-4xl w-full mx-auto bg-white border border-[#E3E3E3] rounded-xl shadow-xs p-6 sm:p-8">
                  <pre className="whitespace-pre-wrap font-sans text-[13px] leading-relaxed text-[#18181B] break-words">
                    {previewText || 'Empty text file.'}
                  </pre>
                </div>
              ) : (
                <div className="flex-1 flex items-center justify-center">
                  <div className="text-center max-w-md space-y-3 bg-white p-6 rounded-xl border border-[#E2E8F0] shadow-xs">
                    <FileText className="w-10 h-10 text-[#FF6900] mx-auto" />
                    <p className="text-xs font-semibold text-[#111111]">
                      {previewTarget.saltFileName}
                    </p>
                    <p className="text-[11px] text-[#64748B]">
                      This legacy file format cannot be displayed directly in the browser. Click
                      Download to open it in its native application.
                    </p>
                    <button
                      type="button"
                      onClick={() => downloadSaltFile(previewTarget)}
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
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-2xl max-w-md w-full p-5 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-[#111111]">
                  Delete Manpower Request?
                </h3>
                <p className="text-xs text-[#64748B] mt-1">
                  This will remove <strong>{deleteTarget.requestCode}</strong> (
                  {deleteTarget.position} — {deleteTarget.department}). Any already-created Critical
                  Position copy will remain unaffected.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-2 text-xs font-semibold text-[#475569] bg-[#F1F5F9] hover:bg-[#E2E8F0] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg disabled:opacity-50 cursor-pointer"
              >
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
