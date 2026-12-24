import { useMemo, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  DollarSign,
  Eye,
  EyeOff,
  FileText,
  FileUp,
  GraduationCap,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { formatFriendlyFirestoreError } from '../firebase';
import {
  STANDARD_MASTER_DATA_CATALOG,
  submitOnlineCandidateApplication,
} from '../services/firestoreService';
import {
  EMPTY_ONLINE_APPLICATION_DETAILS,
  type OnlineApplicationCertificationEntry,
  type OnlineApplicationDetails,
  type OnlineApplicationWorkEntry,
} from '../types/mobilization';
import { prepareResumePayload } from '../utils/resumePayloadPrep';
import {
  calculateAgeFromBirthday,
  capitalizeUserTextOnCommit,
  mergeUniqueDropdownOptions,
} from '../utils/textFormat';
import { ApplusLogo } from './ApplusLogo';

interface CandidateApplicationPortalProps {
  standalone?: boolean;
  onExitStandalone?: () => void;
}

interface ParsedResumeResponse {
  candidateName?: string;
  nationality?: string;
  birthday?: string;
  age?: string;
  totalYearsExperience?: string;
  education?: string;
  email?: string;
  contactNumber?: string;
  driverLicense?: string;
  recruitmentCvReviewRemarks?: string;
  currentLocation?: string;
  certifications?: string[];
  workHistory?: OnlineApplicationWorkEntry[];
  fileName?: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const QUALIFICATION_OPTIONS = [
  "Bachelor's Degree",
  'Bachelor of Engineering',
  'Bachelor of Science',
  'Technical / Diploma',
  'Associate Degree',
  "Master's Degree",
  'PhD / Doctorate',
  'High School / Vocational',
];

const IQAMA_STATUS_OPTIONS = [
  'Transferable Iqama (Inside KSA)',
  'Non-Transferable Iqama (Inside KSA)',
  'Business Visit Visa (Inside KSA)',
  'Outside KSA (New Employment Visa Needed)',
  'Saudi National',
  'Dependent / Family Sponsored Iqama',
  'Final Exit / Expired Iqama',
];

const IQAMA_STATUS_AR: Record<string, string> = {
  'Transferable Iqama (Inside KSA)': 'إقامة قابلة للنقل (داخل المملكة)',
  'Non-Transferable Iqama (Inside KSA)': 'إقامة غير قابلة للنقل (داخل المملكة)',
  'Business Visit Visa (Inside KSA)': 'تأشيرة زيارة عمل (داخل المملكة)',
  'Outside KSA (New Employment Visa Needed)': 'خارج المملكة (بحاجة لتأشيرة عمل جديدة)',
  'Saudi National': 'مواطن سعودي',
  'Dependent / Family Sponsored Iqama': 'إقامة مرافق / كفالة عائلية',
  'Final Exit / Expired Iqama': 'خروج نهائي / إقامة منتهية',
};

const DRIVING_LICENSE_OPTIONS = [
  'Yes — Valid Saudi / GCC License',
  'Yes — Valid Home Country License',
  'Yes — International Driving Permit',
  'No',
];

const DRIVING_LICENSE_AR: Record<string, string> = {
  'Yes — Valid Saudi / GCC License': 'نعم — رخصة قيادة سعودية / خليجية سارية',
  'Yes — Valid Home Country License': 'نعم — رخصة قيادة من البلد الأم سارية',
  'Yes — International Driving Permit': 'نعم — رخصة قيادة دولية',
  No: 'لا',
};

const CLIENT_APPROVAL_PRESETS = [
  'Saudi Aramco',
  'SABIC',
  'Sadara',
  "Ma'aden",
  'Qiddiya',
  'SEC (Saudi Electricity Company)',
  'NEOM',
  'Royal Commission (RCJY)',
  'None / N/A',
];

const CLIENT_APPROVAL_AR: Record<string, string> = {
  'Saudi Aramco': 'أرامكو السعودية',
  SABIC: 'سابك',
  Sadara: 'صدارة',
  "Ma'aden": 'معادن',
  Qiddiya: 'القدية',
  'SEC (Saudi Electricity Company)': 'الشركة السعودية للكهرباء',
  NEOM: 'نيوم',
  'Royal Commission (RCJY)': 'الهيئة الملكية (RCJY)',
  'None / N/A': 'لا يوجد / غير منطبق',
};

const NOTICE_PERIOD_OPTIONS = [
  'Immediate',
  '15 Days',
  '30 Days / 1 Month',
  '60 Days / 2 Months',
  '90 Days / 3 Months',
];

const COMMON_NATIONALITIES = [
  'Saudi Arabia',
  'India',
  'Philippines',
  'Pakistan',
  'Egypt',
  'Jordan',
  'Nepal',
  'Bangladesh',
  'Sri Lanka',
  'Indonesia',
  'Malaysia',
  'United Kingdom',
  'United States',
  'Canada',
  'Spain',
  'South Africa',
  'Nigeria',
  'Kenya',
  'Sudan',
  'Yemen',
  'Lebanon',
  'Syria',
  'Tunisia',
  'Morocco',
  'Algeria',
  'Turkey',
  'Bahrain',
  'United Arab Emirates',
  'Kuwait',
  'Oman',
  'Qatar',
];

function localizeText(preferredLanguage: string, en: string, ar: string): string {
  if (preferredLanguage === 'Arabic') return ar;
  if (preferredLanguage === 'English / Arabic') return `${en} / ${ar}`;
  return en;
}

const EMPTY_WORK_ENTRY: OnlineApplicationWorkEntry = {
  companyName: '',
  position: '',
  country: '',
  startDate: '',
  endDate: '',
};

const EMPTY_CERT_ENTRY: OnlineApplicationCertificationEntry = {
  certificateType: '',
  certificateNo: '',
  issuedDate: '',
  expiryDate: '',
  yearsAfterCertification: '',
};

function computeYearsSinceDate(dateStr: string): string {
  const trimmed = (dateStr || '').trim();
  if (!trimmed) return '';
  const dt = new Date(trimmed);
  if (Number.isNaN(dt.getTime())) return '';
  const diffMs = Date.now() - dt.getTime();
  if (diffMs <= 0) return '0';
  const years = Math.round((diffMs / (365.25 * 24 * 60 * 60 * 1000)) * 10) / 10;
  return `${years} ${years === 1 ? 'Year' : 'Years'}`;
}

function sumMonthlyValues(values: string[]): string {
  let hasNumber = false;
  let total = 0;
  for (const raw of values) {
    const cleaned = (raw || '').replace(/,/g, '').trim();
    if (!cleaned) continue;
    const match = cleaned.match(/^\d+(\.\d+)?$/);
    if (match) {
      hasNumber = true;
      total += Number(match[0]);
    }
  }
  return hasNumber && total > 0 ? String(Math.round(total * 100) / 100) : '';
}

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

const PARSEABLE_CV_EXTS = new Set(['.pdf', '.docx', '.txt', '.png', '.jpg', '.jpeg', '.webp']);

const PRESERVED_UPPERCASE_WORDS = new Set([
  'QA', 'QC', 'NDT', 'HSE', 'HR', 'IT', 'MEP', 'HVAC', 'CNC', 'PLC', 'CAD', 'BIM',
  'API', 'NACE', 'ASNT', 'BGAS', 'LEEA', 'AWS', 'CSWIP', 'CWI', 'SSPC', 'PAUT',
  'TOFD', 'AUT', 'PMI', 'PWHT', 'RT', 'UT', 'MT', 'PT', 'LV', 'HV', 'MV', 'UPS',
  'DCS', 'SCADA', 'ESD', 'EPC', 'PMC', 'KSA', 'UAE', 'UK', 'USA', 'II', 'III', 'IV',
]);

const COMMON_TYPO_CORRECTIONS: Record<string, string> = {
  techician: 'Technician',
  tecnician: 'Technician',
  techinician: 'Technician',
  technicain: 'Technician',
  technican: 'Technician',
  enginer: 'Engineer',
  enginner: 'Engineer',
  engineeer: 'Engineer',
  enginering: 'Engineering',
  enginnering: 'Engineering',
  inspetor: 'Inspector',
  inpector: 'Inspector',
  inspecter: 'Inspector',
  insepctor: 'Inspector',
  superviser: 'Supervisor',
  supervisior: 'Supervisor',
  suppervisor: 'Supervisor',
  cordinator: 'Coordinator',
  coordiantor: 'Coordinator',
  coordinater: 'Coordinator',
  electical: 'Electrical',
  electrcal: 'Electrical',
  eletrical: 'Electrical',
  mechnical: 'Mechanical',
  mecanical: 'Mechanical',
  machanical: 'Mechanical',
  instument: 'Instrument',
  instrumnt: 'Instrument',
  instrumentaion: 'Instrumentation',
  pipng: 'Piping',
  pipeing: 'Piping',
  civl: 'Civil',
  strctural: 'Structural',
  structral: 'Structural',
  saftey: 'Safety',
  safty: 'Safety',
  assitant: 'Assistant',
  assisant: 'Assistant',
  asistant: 'Assistant',
  manger: 'Manager',
  managr: 'Manager',
  managment: 'Management',
  operater: 'Operator',
  operatr: 'Operator',
  foremn: 'Foreman',
  forman: 'Foreman',
  fittr: 'Fitter',
  fiter: 'Fitter',
  weldr: 'Welder',
  weilder: 'Welder',
  fabricater: 'Fabricator',
  draftman: 'Draftsman',
  draughtman: 'Draughtsman',
  scafolder: 'Scaffolder',
  surveyer: 'Surveyor',
  survyor: 'Surveyor',
  plannner: 'Planner',
  planing: 'Planning',
  schedular: 'Scheduler',
  maintanance: 'Maintenance',
  maintenace: 'Maintenance',
  commisioning: 'Commissioning',
  comissioning: 'Commissioning',
  certifed: 'Certified',
  certfied: 'Certified',
  certifcate: 'Certificate',
  certficate: 'Certificate',
  bacheler: 'Bachelor',
  bacheolar: 'Bachelor',
  bachlor: 'Bachelor',
  diplmoa: 'Diploma',
  univeristy: 'University',
  univesity: 'University',
  institue: 'Institute',
  institite: 'Institute',
  departmnt: 'Department',
  companey: 'Company',
  experince: 'Experience',
  filipno: 'Filipino',
  philipino: 'Filipino',
  philipines: 'Philippines',
  pakstani: 'Pakistani',
  indain: 'Indian',
  egyptain: 'Egyptian',
  egytian: 'Egyptian',
  bangaldeshi: 'Bangladeshi',
  saudii: 'Saudi',
  jordinian: 'Jordanian',
  yemni: 'Yemeni',
};

function formatProperTitleCase(value: string): string {
  if (!value) return '';
  return value.replace(/[A-Za-z]+/g, (word) => {
    const upper = word.toUpperCase();
    if (PRESERVED_UPPERCASE_WORDS.has(upper)) {
      return upper;
    }
    return upper.charAt(0) + word.slice(1).toLowerCase();
  });
}

/**
 * Corrects completed typo words followed by whitespace or punctuation during typing
 * (so in-progress words are never interrupted mid-keystroke) and applies Title Case when enabled.
 */
function autoCorrectOnType(value: string, titleCase = true): string {
  if (!value) return '';
  const corrected = value.replace(
    /([A-Za-z]+)(?=[\s/,.;:)-])/g,
    (word) => COMMON_TYPO_CORRECTIONS[word.toLowerCase()] ?? word
  );
  return titleCase ? formatProperTitleCase(corrected) : corrected;
}

function autoCorrectOnCommit(value: string, titleCase = true): string {
  if (!value) return '';
  const corrected = value.replace(
    /[A-Za-z]+/g,
    (word) => COMMON_TYPO_CORRECTIONS[word.toLowerCase()] ?? word
  );
  const formatted = titleCase ? formatProperTitleCase(corrected) : corrected;
  return formatted.trim();
}

export function CandidateApplicationPortal({
  standalone = false,
  onExitStandalone,
}: CandidateApplicationPortalProps) {
  const {
    getDropdownOptions,
    criticalPositions,
    criticalPositionsLoading,
    refreshCriticalPositions,
    settings,
    notify,
  } = useAppData();

  const [formStartedAt] = useState(() => new Date().toISOString());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const docsInputRef = useRef<HTMLInputElement | null>(null);
  const cvAutoFillSectionRef = useRef<HTMLElement | null>(null);
  const positionSectionRef = useRef<HTMLElement | null>(null);
  const customPositionInputRef = useRef<HTMLInputElement | null>(null);

  // Core mapped CV Tracker fields
  const [candidateName, setCandidateName] = useState('');
  const [positionApplied, setPositionApplied] = useState('');
  const [customPosition, setCustomPosition] = useState('');
  const [selectedCriticalId, setSelectedCriticalId] = useState('');
  const [showAllOpenings, setShowAllOpenings] = useState(false);
  const [showOpeningsPanel, setShowOpeningsPanel] = useState(true);
  const [hasStartedApplication, setHasStartedApplication] = useState(false);
  const [positionSearch, setPositionSearch] = useState('');
  const [nationality, setNationality] = useState('');
  const [customNationality, setCustomNationality] = useState('');
  const [birthday, setBirthday] = useState('');
  const [email, setEmail] = useState('');
  const [driverLicense, setDriverLicense] = useState('');
  const [totalYearsExperience, setTotalYearsExperience] = useState('');

  // Extended Microsoft-Form-aligned fields
  const [details, setDetails] = useState<OnlineApplicationDetails>({
    ...EMPTY_ONLINE_APPLICATION_DETAILS,
    preferredLanguage: 'English',
    sceRegistered: 'Not Applicable - N/A',
    aramcoSapStatus: 'No',
    aramcoCbtStatus: 'Not Applicable - N/A',
    aramcoBlockedStatus: 'No',
    exVelosiEmployee: 'No',
    englishRating: '8',
    storageStatus: 'Pending External Storage',
  });

  const [selectedClientApprovals, setSelectedClientApprovals] = useState<string[]>([]);
  const [otherClientApproval, setOtherClientApproval] = useState('');

  const [workHistory, setWorkHistory] = useState<OnlineApplicationWorkEntry[]>([
    { ...EMPTY_WORK_ENTRY },
  ]);
  const [certificationsList, setCertificationsList] = useState<
    OnlineApplicationCertificationEntry[]
  >([{ ...EMPTY_CERT_ENTRY }]);

  // Document reference & stateless AI auto-fill state (zero files saved to server)
  const [selectedFiles, setSelectedFiles] = useState<Array<{ name: string; sizeKb: number }>>([]);
  const [supportingFiles, setSupportingFiles] = useState<Array<{ name: string; sizeKb: number }>>([]);
  const [docsDragOver, setDocsDragOver] = useState(false);
  const [parsingCv, setParsingCv] = useState(false);
  const [cvParseMessage, setCvParseMessage] = useState<string | null>(null);
  const [cvParseError, setCvParseError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [autoSummaryRemarks, setAutoSummaryRemarks] = useState('');

  // Submission & confirmation state
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [confirmation, setConfirmation] = useState<{
    id: string;
    srNo: number;
    candidateName: string;
    positionApplied: string;
    email: string;
    submittedAt: string;
    fileCount: number;
    intakeMode: 'critical' | 'talent_pool';
  } | null>(null);

  const openCriticalPositions = useMemo(() => {
    return criticalPositions
      .filter((p) => {
        const statusLower = (p.status || '').trim().toLowerCase();
        if (
          statusLower === 'closed' ||
          statusLower === 'filled' ||
          statusLower === 'on hold' ||
          statusLower === 'cancelled' ||
          statusLower === 'canceled'
        ) {
          return false;
        }
        const remaining = Number(p.balance ?? 0);
        const required = Number(p.required ?? 0);
        return remaining > 0 || (required > 0 && statusLower === 'open');
      })
      .map((p) => ({
        ...p,
        displayTitle: formatProperTitleCase(p.position),
        vacancies: Math.max(1, Number(p.balance > 0 ? p.balance : p.required || 1)),
      }))
      .filter((p) => Boolean(p.displayTitle))
      .sort((a, b) => b.vacancies - a.vacancies || a.displayTitle.localeCompare(b.displayTitle));
  }, [criticalPositions]);

  const [modalCriticalPos, setModalCriticalPos] = useState<
    (typeof openCriticalPositions)[number] | null
  >(null);

  const filteredOpenCriticalPositions = useMemo(() => {
    const q = positionSearch.trim().toLowerCase();
    if (!q) return openCriticalPositions;
    return openCriticalPositions.filter((p) => {
      const haystack = [
        p.displayTitle,
        p.department,
        p.project,
        p.nationalityRequirement,
        p.yearsOfExperience,
        p.educationRequirement,
        p.trainingCertificates,
        p.jobDescription,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [openCriticalPositions, positionSearch]);

  const openPositionSummaries = useMemo(() => {
    const byTitle = new Map<
      string,
      { title: string; totalVacancies: number; departments: string[] }
    >();
    for (const p of openCriticalPositions) {
      const existing = byTitle.get(p.displayTitle);
      if (existing) {
        existing.totalVacancies += p.vacancies;
        if (p.department && !existing.departments.includes(p.department)) {
          existing.departments.push(p.department);
        }
      } else {
        byTitle.set(p.displayTitle, {
          title: p.displayTitle,
          totalVacancies: p.vacancies,
          departments: p.department ? [p.department] : [],
        });
      }
    }
    return Array.from(byTitle.values()).sort((a, b) => a.title.localeCompare(b.title));
  }, [openCriticalPositions]);

  const openTitleSet = useMemo(
    () => new Set(openPositionSummaries.map((s) => s.title.toLowerCase())),
    [openPositionSummaries]
  );

  const otherPositionOptions = useMemo(() => {
    const dynamic = getDropdownOptions('positions');
    const fallback =
      dynamic.length > 0 ? dynamic : STANDARD_MASTER_DATA_CATALOG.positions;
    return mergeUniqueDropdownOptions(
      criticalPositions.map((p) => formatProperTitleCase(p.position)),
      fallback.map((p) => formatProperTitleCase(p))
    )
      .filter((title) => !openTitleSet.has(title.toLowerCase()))
      .sort((a, b) => a.localeCompare(b));
  }, [criticalPositions, getDropdownOptions, openTitleSet]);

  const totalOpenVacancies = useMemo(
    () => openCriticalPositions.reduce((sum, p) => sum + p.vacancies, 0),
    [openCriticalPositions]
  );

  const nationalityOptions = useMemo(() => {
    return mergeUniqueDropdownOptions(
      getDropdownOptions('nationalities'),
      STANDARD_MASTER_DATA_CATALOG.nationalities,
      COMMON_NATIONALITIES
    ).sort((a, b) => a.localeCompare(b));
  }, [getDropdownOptions]);

  const effectivePosition =
    positionApplied === '__other__'
      ? formatProperTitleCase(customPosition).trim()
      : positionApplied.trim();
  const effectiveNationality =
    nationality === '__other__'
      ? formatProperTitleCase(customNationality).trim()
      : nationality.trim();

  const matchedOpenCritical = useMemo(() => {
    if (selectedCriticalId) {
      const exact = openCriticalPositions.find((p) => p.id === selectedCriticalId);
      if (exact) return exact;
    }
    if (!effectivePosition) return undefined;
    return openCriticalPositions.find(
      (p) => p.displayTitle.toLowerCase() === effectivePosition.toLowerCase()
    );
  }, [selectedCriticalId, openCriticalPositions, effectivePosition]);

  const isArabic = details.preferredLanguage === 'Arabic';
  const t = (en: string, ar: string) => localizeText(details.preferredLanguage, en, ar);

  function updateDetail<K extends keyof OnlineApplicationDetails>(
    key: K,
    value: OnlineApplicationDetails[K]
  ) {
    setDetails((prev) => ({ ...prev, [key]: value }));
  }

  function updateCompensationCurrent(
    field:
      | 'currentBasicSalary'
      | 'currentAccommodation'
      | 'currentTransportation'
      | 'currentOtherAllowance',
    value: string
  ) {
    setDetails((prev) => {
      const next = { ...prev, [field]: value };
      const autoSum = sumMonthlyValues([
        next.currentBasicSalary,
        next.currentAccommodation,
        next.currentTransportation,
        next.currentOtherAllowance,
      ]);
      return {
        ...next,
        totalCurrentPackage: autoSum || prev.totalCurrentPackage,
      };
    });
  }

  function updateCompensationExpected(
    field: 'expectedBasicSalary' | 'expectedHousingAllowance' | 'expectedOtherAllowance',
    value: string
  ) {
    setDetails((prev) => {
      const next = { ...prev, [field]: value };
      const autoSum = sumMonthlyValues([
        next.expectedBasicSalary,
        next.expectedHousingAllowance,
        next.expectedOtherAllowance,
      ]);
      return {
        ...next,
        totalExpectedPackage: autoSum || prev.totalExpectedPackage,
      };
    });
  }

  function updateWorkRow(
    index: number,
    field: keyof OnlineApplicationWorkEntry,
    value: string
  ) {
    setWorkHistory((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row))
    );
  }

  function addWorkRow() {
    setWorkHistory((prev) =>
      prev.length >= 15 ? prev : [...prev, { ...EMPTY_WORK_ENTRY }]
    );
  }

  function removeWorkRow(index: number) {
    setWorkHistory((prev) => {
      if (prev.length <= 1) return [{ ...EMPTY_WORK_ENTRY }];
      return prev.filter((_, idx) => idx !== index);
    });
  }

  function updateCertRow(
    index: number,
    field: keyof OnlineApplicationCertificationEntry,
    value: string
  ) {
    setCertificationsList((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        const nextRow = { ...row, [field]: value };
        if (field === 'issuedDate' && !row.yearsAfterCertification.trim()) {
          const suggested = computeYearsSinceDate(value);
          if (suggested) nextRow.yearsAfterCertification = suggested;
        }
        return nextRow;
      })
    );
  }

  function addCertRow() {
    setCertificationsList((prev) =>
      prev.length >= 25 ? prev : [...prev, { ...EMPTY_CERT_ENTRY }]
    );
  }

  function removeCertRow(index: number) {
    setCertificationsList((prev) => {
      if (prev.length <= 1) return [{ ...EMPTY_CERT_ENTRY }];
      return prev.filter((_, idx) => idx !== index);
    });
  }

  function toggleClientApproval(name: string) {
    if (name === 'None / N/A') {
      setSelectedClientApprovals((prev) =>
        prev.includes('None / N/A') ? [] : ['None / N/A']
      );
      setOtherClientApproval('');
      return;
    }
    setSelectedClientApprovals((prev) => {
      const withoutNone = prev.filter((item) => item !== 'None / N/A');
      return withoutNone.includes(name)
        ? withoutNone.filter((item) => item !== name)
        : [...withoutNone, name];
    });
  }

  function buildSubmittedFileNames(
    cvList: Array<{ name: string; sizeKb: number }>,
    docList: Array<{ name: string; sizeKb: number }>
  ): string {
    const parts: string[] = [];
    if (cvList.length > 0) parts.push(`CV: ${cvList.map((f) => f.name).join(', ')}`);
    if (docList.length > 0) parts.push(`Docs: ${docList.map((f) => f.name).join(', ')}`);
    return parts.join(' | ').slice(0, 400);
  }

  function addSupportingDocuments(fileList: FileList | File[]) {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;
    const mergedDocs = [...supportingFiles];
    for (const f of incoming) {
      if (!mergedDocs.some((existing) => existing.name === f.name)) {
        mergedDocs.push({ name: f.name, sizeKb: Math.max(1, Math.round(f.size / 1024)) });
      }
    }
    setSupportingFiles(mergedDocs);
    updateDetail('submittedFileNames', buildSubmittedFileNames(selectedFiles, mergedDocs));
  }

  function removeSupportingDocument(name: string) {
    setSupportingFiles((prev) => {
      const next = prev.filter((item) => item.name !== name);
      updateDetail('submittedFileNames', buildSubmittedFileNames(selectedFiles, next));
      return next;
    });
  }

  async function processFilesForAutoFill(fileList: FileList | File[]) {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const mergedMeta = [...selectedFiles];
    for (const f of incoming) {
      if (!mergedMeta.some((existing) => existing.name === f.name)) {
        mergedMeta.push({ name: f.name, sizeKb: Math.max(1, Math.round(f.size / 1024)) });
      }
    }
    setSelectedFiles(mergedMeta);
    updateDetail(
      'submittedFileNames',
      buildSubmittedFileNames(mergedMeta, supportingFiles)
    );

    const parseable =
      incoming.find((f) => PARSEABLE_CV_EXTS.has(getFileExtension(f.name))) || null;
    if (!parseable) return;

    setParsingCv(true);
    setCvParseError(null);
    setCvParseMessage(null);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45000);
    try {
      const prepared = await prepareResumePayload(parseable, parseable.name);
      let res: Response;
      if (prepared.mode === 'extracted') {
        res = await fetch('/api/cv-tracker/parse-resume', {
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
        body.append('resume', parseable);
        res = await fetch('/api/cv-tracker/parse-resume', {
          method: 'POST',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
          },
          body,
          signal: controller.signal,
        });
      }

      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        data?: ParsedResumeResponse;
        parsed?: ParsedResumeResponse;
      };
      const parsedData = json.data || json.parsed;
      if (!res.ok || !parsedData) {
        throw new Error(
          json.error ||
            (res.status === 413
              ? 'File is too large to auto-fill directly.'
              : res.status >= 502
                ? 'Resume reading took too long on this file. Please try again.'
                : 'Could not auto-fill from this file.')
        );
      }

      const p = parsedData;
      if (p.candidateName && !candidateName.trim()) {
        setCandidateName(p.candidateName);
      }
      if (p.email && !email.trim()) {
        setEmail(p.email);
      }
      if (p.birthday && !birthday.trim()) {
        setBirthday(p.birthday);
      }
      if (p.totalYearsExperience && !totalYearsExperience.trim()) {
        setTotalYearsExperience(p.totalYearsExperience);
      }
      if (p.nationality && !effectiveNationality) {
        const matchedNat = nationalityOptions.find(
          (n) => n.toLowerCase() === p.nationality!.trim().toLowerCase()
        );
        if (matchedNat) {
          setNationality(matchedNat);
        } else {
          setNationality('__other__');
          setCustomNationality(formatProperTitleCase(p.nationality).trim());
        }
      }
      if (p.driverLicense && !driverLicense.trim()) {
        const lower = p.driverLicense.toLowerCase();
        if (lower.includes('ksa') || lower.includes('saudi') || lower.includes('gcc') || lower.includes('uae')) {
          setDriverLicense(DRIVING_LICENSE_OPTIONS[0]);
        } else if (lower.includes('international')) {
          setDriverLicense(DRIVING_LICENSE_OPTIONS[2]);
        } else if (lower.includes('home') || lower.includes('yes') || lower.includes('valid')) {
          setDriverLicense(DRIVING_LICENSE_OPTIONS[1]);
        } else if (lower.includes('none') || lower === 'no') {
          setDriverLicense(DRIVING_LICENSE_OPTIONS[3]);
        }
      }

      setDetails((prev) => ({
        ...prev,
        currentLocation: prev.currentLocation || p.currentLocation || '',
        gccKsaMobile:
          prev.gccKsaMobile ||
          (p.contactNumber && /^\+?(966|05)/.test(p.contactNumber.replace(/\s+/g, ''))
            ? p.contactNumber
            : ''),
        homeCountryMobile:
          prev.homeCountryMobile ||
          (p.contactNumber && !/^\+?(966|05)/.test(p.contactNumber.replace(/\s+/g, ''))
            ? p.contactNumber
            : ''),
        highestQualification: prev.highestQualification || p.education || '',
        certificationsAndTrainings:
          prev.certificationsAndTrainings ||
          (Array.isArray(p.certifications) && p.certifications.length > 0
            ? p.certifications.join(', ')
            : ''),
      }));

      if (Array.isArray(p.certifications) && p.certifications.length > 0) {
        setCertificationsList((prev) => {
          const hasAnyEntered = prev.some((c) => Boolean(c.certificateType.trim()));
          if (hasAnyEntered) return prev;
          return p.certifications!.slice(0, 25).map((certName) => ({
            ...EMPTY_CERT_ENTRY,
            certificateType: certName.trim(),
          }));
        });
      }

      if (Array.isArray(p.workHistory) && p.workHistory.length > 0) {
        setWorkHistory((prev) => {
          const hasAnyEntered = prev.some(
            (w) =>
              Boolean(w.companyName.trim()) ||
              Boolean(w.position.trim()) ||
              Boolean(w.country.trim()) ||
              Boolean(w.startDate.trim()) ||
              Boolean(w.endDate.trim())
          );
          if (hasAnyEntered) return prev;
          return p.workHistory!.slice(0, 15).map((w) => ({
            companyName: (w.companyName || '').trim(),
            position: (w.position || '').trim(),
            country: (w.country || '').trim(),
            startDate: (w.startDate || '').trim(),
            endDate: (w.endDate || '').trim(),
          }));
        });
      }

      if (p.recruitmentCvReviewRemarks) {
        setAutoSummaryRemarks(p.recruitmentCvReviewRemarks);
      }

      setCvParseMessage(
        t(
          `Auto-filled fields from "${parseable.name}". Please review and complete remaining sections below.`,
          `تمت تعبئة الحقول تلقائياً من "${parseable.name}". يرجى المراجعة وإكمال الأقسام المتبقية أدناه.`
        )
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setCvParseError(
          t(
            'Auto-fill timed out on this file. Please try again or enter details manually.',
            'انتهت مهلة التعبئة التلقائية لهذا الملف. يرجى المحاولة مرة أخرى أو إدخال البيانات يدوياً.'
          )
        );
      } else {
        setCvParseError(
          err instanceof Error
            ? err.message
            : t(
                'Auto-fill unavailable for this file. You can still fill the form manually.',
                'التعبئة التلقائية غير متاحة لهذا الملف. يمكنك تعبئة النموذج يدوياً.'
              )
        );
      }
    } finally {
      clearTimeout(timeoutId);
      setParsingCv(false);
    }
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    if (e.target.files && e.target.files.length > 0) {
      void processFilesForAutoFill(e.target.files);
      e.target.value = '';
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void processFilesForAutoFill(e.dataTransfer.files);
    }
  }

  function handleDocsFileChange(e: ChangeEvent<HTMLInputElement>) {
    if (e.target.files && e.target.files.length > 0) {
      addSupportingDocuments(e.target.files);
      e.target.value = '';
    }
  }

  function handleDocsDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDocsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addSupportingDocuments(e.dataTransfer.files);
    }
  }

  function removeSelectedFile(name: string) {
    setSelectedFiles((prev) => {
      const next = prev.filter((item) => item.name !== name);
      updateDetail('submittedFileNames', buildSubmittedFileNames(next, supportingFiles));
      return next;
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitError('');

    // Section 1 validation
    if (!effectivePosition) {
      setSubmitError(t('Section 1: Please select or enter the Position Applied for.', 'القسم 1: يرجى اختيار أو إدخال الوظيفة المتقدم لها.'));
      return;
    }
    const cleanName = capitalizeUserTextOnCommit(candidateName.trim());
    if (!cleanName) {
      setSubmitError(t('Section 1: Please enter your Full Name.', 'القسم 1: يرجى إدخال الاسم الكامل.'));
      return;
    }
    if (!effectiveNationality) {
      setSubmitError(t('Section 1: Please select or enter your Nationality.', 'القسم 1: يرجى اختيار أو إدخال الجنسية.'));
      return;
    }
    if (!birthday.trim()) {
      setSubmitError(t('Section 1: Please enter your Date of Birth.', 'القسم 1: يرجى إدخال تاريخ الميلاد.'));
      return;
    }
    if (!details.currentLocation.trim()) {
      setSubmitError(t('Section 1: Please enter your Current Location (City & Country).', 'القسم 1: يرجى إدخال موقعك الحالي (المدينة والدولة).'));
      return;
    }
    const cleanEmail = email.trim();
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      setSubmitError(t('Section 1: Please enter a valid E-mail address.', 'القسم 1: يرجى إدخال بريد إلكتروني صحيح.'));
      return;
    }
    if (!details.homeCountryMobile.trim()) {
      setSubmitError(t('Section 1: Please enter your Home Country Mobile Number.', 'القسم 1: يرجى إدخال رقم الجوال في البلد الأم.'));
      return;
    }
    if (!driverLicense.trim()) {
      setSubmitError(t('Section 1: Please select your Driving License status.', 'القسم 1: يرجى تحديد حالة رخصة القيادة.'));
      return;
    }
    if (!details.heightCm.trim()) {
      setSubmitError(t('Section 1: Please enter your Height in cm.', 'القسم 1: يرجى إدخال الطول بالسنتيمتر.'));
      return;
    }
    if (!details.weightKg.trim()) {
      setSubmitError(t('Section 1: Please enter your Weight in kg.', 'القسم 1: يرجى إدخال الوزن بالكيلوجرام.'));
      return;
    }

    // Section 2 validation
    if (!details.highestQualification.trim()) {
      setSubmitError(t('Section 2: Please enter your Highest Qualification.', 'القسم 2: يرجى إدخال أعلى مؤهل علمي.'));
      return;
    }
    if (!details.majorIn.trim()) {
      setSubmitError(t('Section 2: Please enter your Major / Field of Study.', 'القسم 2: يرجى إدخال التخصص الدراسي.'));
      return;
    }
    if (!details.graduationDate.trim()) {
      setSubmitError(t('Section 2: Please enter your Graduation Date / Year.', 'القسم 2: يرجى إدخال تاريخ أو سنة التخرج.'));
      return;
    }

    // Section 3 validation
    if (!details.iqamaStatus.trim()) {
      setSubmitError(t('Section 3: Please select your current IQAMA Status.', 'القسم 3: يرجى تحديد حالة الإقامة الحالية.'));
      return;
    }
    if (!details.needVisaForHiring.trim()) {
      setSubmitError(t('Section 3: Please indicate whether you need a visa for hiring.', 'القسم 3: يرجى تحديد ما إذا كنت بحاجة إلى تأشيرة عمل.'));
      return;
    }
    if (!details.noticePeriod.trim()) {
      setSubmitError(t('Section 3: Please enter your Notice Period / Availability to Join.', 'القسم 3: يرجى إدخال فترة الإشعار / الجاهزية للالتحاق بالعمل.'));
      return;
    }
    if (!details.sceRegistered.trim()) {
      setSubmitError(t('Section 3: Please select your Saudi Council of Engineers (SCE) Registration status.', 'القسم 3: يرجى تحديد حالة التسجيل في الهيئة السعودية للمهندسين.'));
      return;
    }
    if (details.sceRegistered === 'Yes' && !details.sceDetails.trim()) {
      setSubmitError(t('Section 3: Please enter your SCE Certificate Number & Validity Date.', 'القسم 3: يرجى إدخال رقم شهادة الهيئة السعودية للمهندسين وتاريخ الصلاحية.'));
      return;
    }

    const combinedClientApprovalItems = [
      ...selectedClientApprovals,
      ...otherClientApproval
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ].filter((val, idx, arr) => arr.indexOf(val) === idx);

    if (combinedClientApprovalItems.length === 0) {
      setSubmitError(t('Section 3: Please select at least one Client Approval option (or choose None / N/A).', 'القسم 3: يرجى اختيار اعتماد عميل واحد على الأقل (أو اختيار لا يوجد / غير منطبق).'));
      return;
    }
    const combinedClientApprovals = combinedClientApprovalItems.join(', ');

    // Section 4 validation (List of Certifications — mandatory)
    if (certificationsList.length === 0) {
      setSubmitError(
        t(
          'Section 4: Please add at least one certification entry.',
          'القسم 4: يرجى إضافة شهادة واحدة على الأقل.'
        )
      );
      return;
    }
    for (let i = 0; i < certificationsList.length; i++) {
      const cert = certificationsList[i];
      if (
        !cert.certificateType.trim() ||
        !cert.certificateNo.trim() ||
        !cert.issuedDate.trim() ||
        !cert.expiryDate.trim() ||
        !cert.yearsAfterCertification.trim()
      ) {
        setSubmitError(
          t(
            `Section 4: Please complete all fields (Type of Certificate, Certificate No., Issued Date, Expiry Date, Years of Experience After Certification) for Certification #${i + 1}.`,
            `القسم 4: يرجى إكمال جميع الحقول (نوع الشهادة، رقم الشهادة، تاريخ الإصدار، تاريخ الانتهاء، سنوات الخبرة بعد الشهادة) للشهادة رقم ${i + 1}.`
          )
        );
        return;
      }
    }

    // Section 5 validation (Work Experience)
    if (!details.aramcoQaQcYears.trim()) {
      setSubmitError(t('Section 5: Please enter Total Years Experience in Aramco QA/QC (or 0).', 'القسم 5: يرجى إدخال إجمالي سنوات الخبرة في أرامكو QA/QC (أو 0).'));
      return;
    }
    if (!details.nonAramcoQaQcYears.trim()) {
      setSubmitError(t('Section 5: Please enter Total Years in Non-Aramco QA/QC (or 0).', 'القسم 5: يرجى إدخال إجمالي سنوات الخبرة خارج أرامكو QA/QC (أو 0).'));
      return;
    }
    if (!totalYearsExperience.trim()) {
      setSubmitError(t('Section 5: Please enter your Total Years Work Experience.', 'القسم 5: يرجى إدخال إجمالي سنوات الخبرة العملية.'));
      return;
    }
    for (let i = 0; i < workHistory.length; i++) {
      const row = workHistory[i];
      if (
        !row.companyName.trim() ||
        !row.position.trim() ||
        !row.country.trim() ||
        !row.startDate.trim() ||
        !row.endDate.trim()
      ) {
        setSubmitError(
          t(
            `Section 5: Please complete all fields (Company Name, Position, Country, Start, End) for Employer #${i + 1}.`,
            `القسم 5: يرجى إكمال جميع الحقول (اسم الشركة، المسمى الوظيفي، الدولة، البداية، النهاية) لجهة العمل رقم ${i + 1}.`
          )
        );
        return;
      }
    }

    // Section 6 validation (Monthly Salary & Allowances)
    if (
      !details.currentBasicSalary.trim() ||
      !details.currentAccommodation.trim() ||
      !details.currentTransportation.trim() ||
      !details.currentOtherAllowance.trim() ||
      !details.totalCurrentPackage.trim()
    ) {
      setSubmitError(t('Section 6: Please complete all Current / Last Package salary and allowance fields.', 'القسم 6: يرجى إكمال جميع حقول الراتب والبدلات للراتب الحالي / الأخير.'));
      return;
    }
    if (
      !details.expectedBasicSalary.trim() ||
      !details.expectedHousingAllowance.trim() ||
      !details.expectedOtherAllowance.trim() ||
      !details.totalExpectedPackage.trim()
    ) {
      setSubmitError(t('Section 6: Please complete all Expected Package salary and allowance fields.', 'القسم 6: يرجى إكمال جميع حقول الراتب والبدلات للراتب المتوقع.'));
      return;
    }

    // Section 7 validation (English, Aramco & Ex-Velosi)
    if (!details.englishRating.trim()) {
      setSubmitError(t('Section 7: Please select your English Language Skills rating (1 to 10).', 'القسم 7: يرجى تقييم مهارات اللغة الإنجليزية (من 1 إلى 10).'));
      return;
    }
    if (details.aramcoSapStatus === 'Yes' && !details.aramcoSapNumber.trim()) {
      setSubmitError(t('Section 7: Please enter your Aramco SAP Number.', 'القسم 7: يرجى إدخال رقم SAP الخاص بأرامكو.'));
      return;
    }
    if (details.aramcoCbtStatus === 'Yes' && !details.aramcoCbtDetails.trim()) {
      setSubmitError(t('Section 7: Please enter your Saudi Aramco CBT Grade, Registration # & Validation #.', 'القسم 7: يرجى إدخال تفاصيل اختبار أرامكو CBT (الدرجة ورقم التسجيل ورقم التحقق).'));
      return;
    }
    if (details.aramcoBlockedStatus === 'Yes' && !details.aramcoBlockedDetails.trim()) {
      setSubmitError(t('Section 7: Please explain the ARAMCO system block / issue details.', 'القسم 7: يرجى توضيح تفاصيل الحظر أو المشكلة في نظام أرامكو.'));
      return;
    }
    if (
      details.exVelosiEmployee === 'Yes' &&
      (!details.exVelosiBadgeNumber.trim() || !details.reasonLeavingVelosi.trim())
    ) {
      setSubmitError(t('Section 7: Please provide your Ex-Velosi Badge Number and Reason for Leaving.', 'القسم 7: يرجى إدخال رقم بطاقة فيلوسي السابقة وسبب المغادرة.'));
      return;
    }

    const combinedContacts = [
      details.gccKsaMobile.trim() ? `KSA/GCC: ${details.gccKsaMobile.trim()}` : '',
      details.homeCountryMobile.trim() ? `Home: ${details.homeCountryMobile.trim()}` : '',
      details.whatsappImoNumber.trim() ? `WA/IMO: ${details.whatsappImoNumber.trim()}` : '',
    ]
      .filter(Boolean)
      .join(' | ');

    const educationSummaryParts = [
      details.highestQualification.trim(),
      details.majorIn.trim() ? `in ${details.majorIn.trim()}` : '',
      details.schoolName.trim() ? `— ${details.schoolName.trim()}` : '',
      details.graduationDate.trim() ? `(${details.graduationDate.trim()})` : '',
    ].filter(Boolean);

    const trimmedHistory = workHistory
      .map((row) => ({
        companyName: capitalizeUserTextOnCommit(row.companyName.trim()),
        position: capitalizeUserTextOnCommit(row.position.trim()),
        country: capitalizeUserTextOnCommit(row.country.trim()),
        startDate: row.startDate.trim(),
        endDate: row.endDate.trim(),
      }))
      .filter(
        (row) =>
          Boolean(row.companyName) ||
          Boolean(row.position) ||
          Boolean(row.country) ||
          Boolean(row.startDate) ||
          Boolean(row.endDate)
      )
      .slice(0, 15);

    const trimmedCertsList = certificationsList
      .map((row) => ({
        certificateType: row.certificateType.trim(),
        certificateNo: row.certificateNo.trim(),
        issuedDate: row.issuedDate.trim(),
        expiryDate: row.expiryDate.trim(),
        yearsAfterCertification: row.yearsAfterCertification.trim(),
      }))
      .filter(
        (row) =>
          Boolean(row.certificateType) ||
          Boolean(row.certificateNo) ||
          Boolean(row.issuedDate) ||
          Boolean(row.expiryDate) ||
          Boolean(row.yearsAfterCertification)
      )
      .slice(0, 25);

    const completedAt = new Date().toISOString();
    const submissionDate = completedAt.slice(0, 10);
    const computedAge = birthday ? calculateAgeFromBirthday(birthday) : '';
    const totalFileCount = selectedFiles.length + supportingFiles.length;

    const storageStatus = details.externalCvUrl.trim()
      ? 'External Link Provided'
      : totalFileCount > 0
        ? 'Pending External Storage (Filenames Recorded)'
        : 'Pending External Storage';

    const payloadDetails: OnlineApplicationDetails = {
      ...details,
      formStartedAt,
      formCompletedAt: completedAt,
      clientApprovals: combinedClientApprovals,
      certificationsList: trimmedCertsList,
      workHistory: trimmedHistory,
      submittedFileNames: buildSubmittedFileNames(selectedFiles, supportingFiles),
      storageStatus,
    };

    const hiringAlignmentTag = matchedOpenCritical
      ? `Active Critical Opening: ${matchedOpenCritical.displayTitle} (${matchedOpenCritical.department}${
          matchedOpenCritical.project ? ` - ${matchedOpenCritical.project}` : ''
        })`
      : !criticalPositionsLoading && openCriticalPositions.length === 0
        ? 'General Talent Pool Submission (No Active Hiring Currently)'
        : 'General / Other Role Application';

    const summaryHighlights = [
      hiringAlignmentTag,
      autoSummaryRemarks,
      payloadDetails.iqamaStatus ? `IQAMA: ${payloadDetails.iqamaStatus}` : '',
      payloadDetails.noticePeriod ? `Availability: ${payloadDetails.noticePeriod}` : '',
      combinedClientApprovals ? `Approvals: ${combinedClientApprovals}` : '',
      payloadDetails.aramcoBlockedStatus === 'Yes'
        ? `ARAMCO BLOCKED ALERT: ${payloadDetails.aramcoBlockedDetails || 'Yes'}`
        : '',
      payloadDetails.exVelosiEmployee === 'Yes'
        ? `Ex-Velosi Badge: ${payloadDetails.exVelosiBadgeNumber || 'Yes'}`
        : '',
    ]
      .filter(Boolean)
      .join(' | ');

    setSubmitting(true);
    try {
      const result = await submitOnlineCandidateApplication({
        submissionDate,
        candidateName: autoCorrectOnCommit(cleanName, true),
        positionApplied: autoCorrectOnCommit(effectivePosition, true),
        departments: matchedOpenCritical?.department || '',
        priority: matchedOpenCritical ? 'High' : '',
        nationality: autoCorrectOnCommit(effectiveNationality, true),
        birthday: birthday.trim(),
        age: computedAge,
        totalYearsExperience: totalYearsExperience.trim(),
        education: educationSummaryParts.join(' '),
        email: cleanEmail,
        contactNumber: combinedContacts,
        driverLicense: driverLicense.trim(),
        eta: details.noticePeriod.trim(),
        sourceAgent: 'Online Application Form',
        recruitmentCvReviewResult: '',
        recruitmentCvReviewRemarks: summaryHighlights,
        onlineApplication: payloadDetails,
      });

      setConfirmation({
        id: result.id,
        srNo: result.srNo,
        candidateName: autoCorrectOnCommit(cleanName, true),
        positionApplied: autoCorrectOnCommit(effectivePosition, true),
        email: cleanEmail,
        submittedAt: completedAt,
        fileCount: totalFileCount,
        intakeMode: matchedOpenCritical ? 'critical' : 'talent_pool',
      });
      notify('success', 'Application submitted and added to CV Tracker.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setSubmitError(formatFriendlyFirestoreError(err));
    } finally {
      setSubmitting(false);
    }
  }

  function handleSelectOpenCritical(pos: (typeof openCriticalPositions)[number]) {
    setSelectedCriticalId(pos.id);
    setPositionApplied(pos.displayTitle);
    setCustomPosition('');
    setHasStartedApplication(true);
    setShowOpeningsPanel(false);
    setTimeout(() => {
      (cvAutoFillSectionRef.current ?? positionSectionRef.current)?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 80);
  }

  function handleSelectGeneralApplication() {
    setSelectedCriticalId('');
    setPositionApplied('__other__');
    setHasStartedApplication(true);
    setShowOpeningsPanel(false);
    setTimeout(() => {
      (cvAutoFillSectionRef.current ?? positionSectionRef.current)?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
      setTimeout(() => customPositionInputRef.current?.focus(), 260);
    }, 80);
  }

  function handleResetForm(resetFlow = false) {
    setCandidateName('');
    setPositionApplied('');
    setCustomPosition('');
    setSelectedCriticalId('');
    setNationality('');
    setCustomNationality('');
    setBirthday('');
    setEmail('');
    setDriverLicense('');
    setTotalYearsExperience('');
    setDetails({
      ...EMPTY_ONLINE_APPLICATION_DETAILS,
      preferredLanguage: 'English',
      sceRegistered: 'Not Applicable - N/A',
      aramcoSapStatus: 'No',
      aramcoCbtStatus: 'Not Applicable - N/A',
      aramcoBlockedStatus: 'No',
      exVelosiEmployee: 'No',
      englishRating: '8',
      storageStatus: 'Pending External Storage',
    });
    setSelectedClientApprovals([]);
    setOtherClientApproval('');
    setWorkHistory([{ ...EMPTY_WORK_ENTRY }]);
    setCertificationsList([{ ...EMPTY_CERT_ENTRY }]);
    setSelectedFiles([]);
    setSupportingFiles([]);
    setDocsDragOver(false);
    setCvParseMessage(null);
    setCvParseError(null);
    setAutoSummaryRemarks('');
    setSubmitError('');
    setConfirmation(null);
    if (resetFlow) {
      setHasStartedApplication(false);
      setShowOpeningsPanel(true);
    }
  }

  return (
    <div
      className="min-h-screen bg-[#F6F6F6] text-[#111111]"
      dir={isArabic ? 'rtl' : 'ltr'}
      lang={isArabic ? 'ar' : 'en'}
    >
      {/* Corporate Top Bar */}
      <header className="bg-[#2C2C31] text-white border-b border-white/10 sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <ApplusLogo variant="dark" className="h-7 w-auto shrink-0" />
            <div className="border-s border-white/20 ps-3.5 min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#FF8C3B]">
                {settings.organizationName || 'Applus+ Velosi'} ·{' '}
                {t('Talent Acquisition', 'استقطاب المواهب')}
              </p>
              <h1 className="font-display text-sm sm:text-base font-bold text-white truncate">
                {t('Online Candidate Application Form', 'نموذج التقديم الإلكتروني للمرشحين')}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {standalone && onExitStandalone && (
              <button
                type="button"
                onClick={onExitStandalone}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:text-white bg-white/10 hover:bg-white/15 rounded-lg transition-colors cursor-pointer"
              >
                <ArrowLeft className={`w-3.5 h-3.5 ${isArabic ? 'rotate-180' : ''}`} />
                {t('Back to HR Workspace', 'العودة إلى لوحة الموارد البشرية')}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {confirmation ? (
          <div className="bg-white border border-[#E3E3E3] rounded-2xl p-6 sm:p-10 max-w-2xl mx-auto shadow-xs space-y-6">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D] flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#15803D]">
                  {t('Application Received', 'تم استلام الطلب')}
                </p>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#111111] mt-0.5">
                  {t(`Thank you, ${confirmation.candidateName}`, `شكراً لك، ${confirmation.candidateName}`)}
                </h2>
                <p className="text-xs text-[#646469] mt-1 leading-relaxed">
                  {t(
                    'Your candidate application has been submitted directly to the Recruitment CV Tracker for screening and department alignment.',
                    'تم إرسال طلبك مباشرة إلى نظام متابعة السير الذاتية للمراجعة والفرز الوظيفي.'
                  )}
                </p>
              </div>
            </div>

            <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] block">
                  {t('Tracker Reference', 'الرقم المرجعي')}
                </span>
                <span className="font-mono font-bold text-[#111111]" dir="ltr">
                  {confirmation.srNo > 0 ? `SR #${confirmation.srNo}` : confirmation.id}
                </span>
              </div>
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] block">
                  {t('Position Applied', 'الوظيفة المتقدم لها')}
                </span>
                <span className="font-semibold text-[#111111]">{confirmation.positionApplied}</span>
              </div>
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] block">
                  {t('Application Channel', 'مسار التقديم')}
                </span>
                <span className="font-semibold text-[#111111]">
                  {confirmation.intakeMode === 'critical'
                    ? t('Active Critical Hiring Opening', 'شاغر وظيفي حرج مفتوح حالياً')
                    : t('General Talent Pool Submission', 'تسجيل في قاعدة المواهب العامة')}
                </span>
              </div>
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] block">
                  {t('Registered Email', 'البريد الإلكتروني المسجل')}
                </span>
                <span className="font-medium text-[#334155]" dir="ltr">
                  {confirmation.email}
                </span>
              </div>
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] block">
                  {t('Submitted On', 'تاريخ الإرسال')}
                </span>
                <span className="font-mono text-[#334155]" dir="ltr">
                  {new Date(confirmation.submittedAt).toLocaleString()}
                </span>
              </div>
            </div>

            {confirmation.fileCount > 0 && (
              <div className="bg-[#FFF8F3] border border-[#FFD9BE] rounded-lg px-4 py-3 text-xs text-[#9A3412]">
                <strong>{t('Document Reference Recorded:', 'تم تسجيل مرجع المستندات:')}</strong>{' '}
                {confirmation.fileCount}{' '}
                {t(
                  'filename(s) logged for recruiter follow-up. Formal document upload storage will be linked separately.',
                  'اسم ملف مسجل لمتابعة التوظيف. سيتم ربط مخزن رفع المستندات الرسمي بشكل منفصل.'
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => handleResetForm(true)}
                className="px-4 py-2.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
              >
                {t('Submit Another Application', 'تقديم طلب آخر')}
              </button>
              {standalone && onExitStandalone && (
                <button
                  type="button"
                  onClick={onExitStandalone}
                  className="px-4 py-2.5 text-xs font-semibold text-[#323233] bg-white hover:bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg cursor-pointer"
                >
                  {t('Open in CV Tracker', 'فتح في متابع السير الذاتية')}
                </button>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Unified Top Card: Header + Preferred Language + Current Open Hiring */}
            <section className="bg-white border border-[#E3E3E3] rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1 max-w-2xl">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#C84D00]">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {t('Direct Recruitment Intake', 'التقديم المباشر للتوظيف')}
                  </div>
                  <h2 className="font-display text-lg sm:text-xl font-bold text-[#111111]">
                    {t(
                      'Candidate Profile & Technical Qualification Form',
                      'نموذج ملف المرشح والمؤهلات الفنية'
                    )}
                  </h2>
                </div>

                <div className="w-full sm:w-52">
                  <label
                    htmlFor="app-language"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t('Preferred Language', 'اللغة المفضلة')}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <select
                    id="app-language"
                    required
                    value={details.preferredLanguage}
                    onChange={(e) => updateDetail('preferredLanguage', e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  >
                    <option value="English">English</option>
                    <option value="Arabic">العربية (Arabic)</option>
                    <option value="English / Arabic">English &amp; Arabic / إنجليزي وعربي</option>
                  </select>
                </div>
              </div>

              <div className="border-t border-[#F1F5F9] pt-5 space-y-4">
              {criticalPositionsLoading && openCriticalPositions.length === 0 ? (
                <div className="space-y-4" aria-live="polite" aria-busy="true">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <Loader2 className="w-4 h-4 text-[#FF6900] mt-0.5 shrink-0 animate-spin" />
                      <div>
                        <h3 className="font-display text-sm font-bold text-[#111111]">
                          {t(
                            'Looking for Open Positions...',
                            'جارٍ البحث عن الوظائف المفتوحة...'
                          )}
                        </h3>
                        <p className="text-[11px] text-[#646469] mt-0.5">
                          {t(
                            'Checking our active hiring openings right now. Please wait a moment.',
                            'نبحث حالياً عن الشواغر النشطة لدينا. يرجى الانتظار لحظة.'
                          )}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {[0, 1, 2].map((idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-[#E2E8F0] bg-[#FAFAFA] p-3.5 space-y-2.5 animate-pulse"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="h-3.5 w-36 bg-[#E2E8F0] rounded" />
                          <div className="h-4 w-16 bg-[#E2E8F0] rounded" />
                        </div>
                        <div className="h-3 w-44 bg-[#E2E8F0]/80 rounded" />
                        <div className="h-2.5 w-28 bg-[#E2E8F0]/60 rounded" />
                        <div className="pt-2 border-t border-[#E2E8F0]/70 flex items-center justify-between">
                          <div className="h-2.5 w-12 bg-[#E2E8F0]/70 rounded" />
                          <div className="h-2.5 w-24 bg-[#FFD9BE] rounded" />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : openCriticalPositions.length > 0 ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <Briefcase className="w-4 h-4 text-[#FF6900] mt-0.5 shrink-0" />
                      <div>
                        <h3 className="font-display text-sm font-bold text-[#111111]">
                          {t(
                            'Current Open Hiring — Critical Positions',
                            'الشواغر المفتوحة حالياً — الوظائف الحرجة'
                          )}
                        </h3>
                        <p className="text-[11px] text-[#646469] mt-0.5">
                          {t(
                            'Select any open position to view details & apply, or choose General / Other Role below to open the application form.',
                            'اختر أي وظيفة مفتوحة لعرض التفاصيل والتقديم، أو اختر التقديم العام أدناه لفتح نموذج التقديم.'
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold bg-[#FFF4ED] text-[#C84D00] border border-[#FFD9BE] rounded-md">
                        <Users className="w-3.5 h-3.5" />
                        {openCriticalPositions.length}{' '}
                        {t(
                          openCriticalPositions.length === 1 ? 'Open Role' : 'Open Roles',
                          'وظيفة مفتوحة'
                        )}{' '}
                        · {totalOpenVacancies} {t('Vacancies', 'شاغر')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowOpeningsPanel((prev) => !prev)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#334155] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#CBD5E1] rounded-md cursor-pointer"
                        aria-expanded={showOpeningsPanel}
                      >
                        {showOpeningsPanel ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            {t('Hide', 'إخفاء')}
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            {t('Show', 'عرض')}
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {showOpeningsPanel && (
                    <>
                      {/* Position Search Box */}
                      <div className="flex flex-wrap items-center gap-2.5">
                        <div className="relative flex-1 min-w-[220px]">
                          <Search className="w-3.5 h-3.5 text-[#64748B] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            value={positionSearch}
                            onChange={(e) => setPositionSearch(e.target.value)}
                            placeholder={t(
                              'Search position by title, department, project, nationality, or certificate...',
                              'ابحث عن الوظيفة بالمسمى أو القسم أو المشروع أو الجنسية أو الشهادة...'
                            )}
                            className="w-full ps-9 pe-8 py-2 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                          />
                          {positionSearch && (
                            <button
                              type="button"
                              onClick={() => setPositionSearch('')}
                              className="absolute end-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#111111] cursor-pointer"
                              aria-label="Clear search"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        {positionSearch.trim() && (
                          <span className="text-[11px] font-medium text-[#64748B]">
                            {t(
                              `Showing ${filteredOpenCriticalPositions.length} of ${openCriticalPositions.length}`,
                              `عرض ${filteredOpenCriticalPositions.length} من ${openCriticalPositions.length}`
                            )}
                          </span>
                        )}
                      </div>

                      {filteredOpenCriticalPositions.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-5 text-center space-y-2.5">
                          <p className="text-xs font-semibold text-[#334155]">
                            {t(
                              `No open critical positions match "${positionSearch}".`,
                              `لا توجد وظائف مفتوحة تطابق "${positionSearch}".`
                            )}
                          </p>
                          <div className="flex flex-wrap items-center justify-center gap-3">
                            <button
                              type="button"
                              onClick={() => setPositionSearch('')}
                              className="px-3 py-1.5 text-xs font-semibold text-[#334155] bg-white border border-[#CBD5E1] hover:bg-[#F1F5F9] rounded-lg cursor-pointer"
                            >
                              {t('Clear Search', 'مسح البحث')}
                            </button>
                            <button
                              type="button"
                              onClick={handleSelectGeneralApplication}
                              className="px-3 py-1.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
                            >
                              {t('Apply Under General / Other Role', 'قدّم كطلب عام / وظيفة أخرى')}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            {(showAllOpenings || positionSearch.trim()
                              ? filteredOpenCriticalPositions
                              : filteredOpenCriticalPositions.slice(0, 6)
                            ).map((pos) => {
                              const isSelected =
                                selectedCriticalId === pos.id ||
                                (!selectedCriticalId &&
                                  effectivePosition.toLowerCase() === pos.displayTitle.toLowerCase());
                              return (
                                <button
                                  key={pos.id}
                                  type="button"
                                  onClick={() => setModalCriticalPos(pos)}
                                  className={`text-start rounded-xl border p-3.5 transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                                    isSelected
                                      ? 'border-[#FF6900] bg-[#FFF8F3] ring-2 ring-[#FF6900]/20'
                                      : 'border-[#E2E8F0] bg-[#FAFAFA] hover:border-[#FF6900] hover:bg-white'
                                  }`}
                                >
                                  <div className="space-y-1.5">
                                    <div className="flex items-start justify-between gap-2">
                                      <span className="font-display text-xs font-bold text-[#111111] leading-snug">
                                        {pos.displayTitle}
                                      </span>
                                      <span className="shrink-0 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide rounded bg-[#ECFDF5] text-[#15803D] border border-[#BBF7D0]">
                                        {pos.vacancies}{' '}
                                        {t(pos.vacancies === 1 ? 'Opening' : 'Openings', 'شاغر')}
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-[#475569] truncate">
                                      {pos.department}
                                      {pos.project ? ` · ${pos.project}` : ''}
                                    </p>
                                    {(pos.nationalityRequirement ||
                                      pos.yearsOfExperience ||
                                      pos.educationRequirement) && (
                                      <p className="text-[10px] text-[#64748B] truncate">
                                        {[
                                          pos.nationalityRequirement,
                                          pos.yearsOfExperience,
                                          pos.educationRequirement,
                                        ]
                                          .filter(Boolean)
                                          .join(' · ')}
                                      </p>
                                    )}
                                  </div>

                                  <div className="flex items-center justify-between pt-2 border-t border-[#E2E8F0]/70 text-[11px]">
                                    <span className="text-[#64748B] font-medium">
                                      {pos.status || t('Open', 'مفتوح')}
                                    </span>
                                    <span
                                      className={`inline-flex items-center gap-1 font-bold ${
                                        isSelected ? 'text-[#C84D00]' : 'text-[#FF6900]'
                                      }`}
                                    >
                                      {isSelected ? (
                                        <>
                                          <Check className="w-3.5 h-3.5" />
                                          {t('Selected · View Details', 'محدد · عرض التفاصيل')}
                                        </>
                                      ) : (
                                        t('View Info & Apply →', 'التفاصيل والتقديم ←')
                                      )}
                                    </span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                            {!positionSearch.trim() && filteredOpenCriticalPositions.length > 6 ? (
                              <button
                                type="button"
                                onClick={() => setShowAllOpenings((prev) => !prev)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[#C84D00] hover:underline cursor-pointer"
                              >
                                {showAllOpenings ? (
                                  <>
                                    <ChevronUp className="w-3.5 h-3.5" />
                                    {t('Show fewer openings', 'عرض عدد أقل')}
                                  </>
                                ) : (
                                  <>
                                    <ChevronDown className="w-3.5 h-3.5" />
                                    {t(
                                      `Show all ${filteredOpenCriticalPositions.length} open positions`,
                                      `عرض جميع الوظائف المفتوحة (${filteredOpenCriticalPositions.length})`
                                    )}
                                  </>
                                )}
                              </button>
                            ) : (
                              <span />
                            )}

                            <button
                              type="button"
                              onClick={handleSelectGeneralApplication}
                              className="text-xs font-semibold text-[#475569] hover:text-[#111111] underline cursor-pointer"
                            >
                              {t(
                                'Position not listed? Apply under General / Other Role',
                                'وظيفتك غير مدرجة؟ قدّم كطلب عام / مسمى آخر'
                              )}
                            </button>
                          </div>
                        </>
                      )}
                    </>
                  )}

                  {!showOpeningsPanel && !hasStartedApplication && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                      <span className="text-[#646469]">
                        {t(
                          'Openings list is hidden. Click Show to browse roles or start a general application.',
                          'قائمة الشواغر مخفية. اضغط عرض لتصفح الوظائف أو ابدأ التقديم العام.'
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={handleSelectGeneralApplication}
                        className="font-semibold text-[#C84D00] hover:underline cursor-pointer"
                      >
                        {t(
                          'Position not listed? Apply under General / Other Role',
                          'وظيفتك غير مدرجة؟ قدّم كطلب عام / مسمى آخر'
                        )}
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-start gap-3 max-w-2xl">
                    <div className="w-9 h-9 rounded-lg bg-[#F1F5F9] text-[#475569] flex items-center justify-center shrink-0">
                      <Briefcase className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-sm font-bold text-[#111111]">
                          {t(
                            'No Active Hiring Available Currently — General Application Open',
                            'لا توجد شواغر نشطة حالياً — التقديم العام مفتوح'
                          )}
                        </h3>
                        <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide rounded bg-[#F1F5F9] text-[#475569] border border-[#CBD5E1]">
                          {t('Talent Pool Open', 'قاعدة المواهب متاحة')}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#646469] mt-1 leading-relaxed">
                        {t(
                          'There are currently no open critical positions, but you can still fill out and submit your application below. Our recruitment team will keep your profile on file for upcoming projects.',
                          'لا توجد شواغر حرجة مفتوحة في الوقت الحالي، ولكن لا يزال بإمكانك تعبئة النموذج وإرسال طلبك أدناه لحفظ ملفك للمشاريع القادمة.'
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void refreshCriticalPositions()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#334155] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#CBD5E1] rounded-lg cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      {t('Check Again', 'إعادة الفحص')}
                    </button>
                    <button
                      type="button"
                      onClick={handleSelectGeneralApplication}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
                    >
                      {t('Enter Your Position & Apply', 'أدخل وظيفتك وقدّم الآن')}
                    </button>
                  </div>
                </div>
              )}
              </div>
            </section>

            {submitError && (
              <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-xl px-4 py-3 text-xs font-medium text-[#991B1B] flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{submitError}</span>
              </div>
            )}

            {hasStartedApplication && (
              <>
            {/* 1. Quick CV Auto-Fill + Position & Personal Identity (Single Card) */}
            <section
              ref={positionSectionRef}
              id="position-applied-section"
              className="bg-white border border-[#E3E3E3] rounded-2xl p-5 sm:p-6 space-y-5 scroll-mt-20"
            >
              <div
                ref={(el) => {
                  cvAutoFillSectionRef.current = el;
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
                className={`rounded-xl border-2 border-dashed p-3.5 sm:p-4 transition-colors scroll-mt-24 ${
                  dragOver
                    ? 'border-[#FF6900] bg-[#FFF4ED]'
                    : 'border-[#CBD5E1] bg-[#F8FAFC]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-[#FF6900]/15 text-[#C84D00] flex items-center justify-center shrink-0">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#111111]">
                        {t(
                          'Quick CV Auto-Fill (Optional) — No Server File Storage',
                          'تعبئة تلقائية سريعة من السيرة الذاتية (اختياري) — بدون تخزين ملفات على الخادم'
                        )}
                      </p>
                      <p className="text-[11px] text-[#646469] mt-0.5 leading-relaxed">
                        {t(
                          'Attach your CV (PDF, DOCX, or image) to auto-fill your contact details, education, and experience. Files are processed in memory only and not saved on this server; external storage upload will be configured separately.',
                          'أرفق سيرتك الذاتية (PDF أو DOCX أو صورة) لتعبئة بيانات التواصل والتعليم والخبرة تلقائياً. تتم معالجة الملفات في الذاكرة فقط ولا تُحفظ على هذا الخادم؛ سيتم ربط التخزين الخارجي لاحقاً.'
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0">
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={parsingCv}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-60"
                    >
                      {parsingCv ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileUp className="w-3.5 h-3.5" />
                      )}
                      {parsingCv
                        ? t('Reading CV...', 'جاري قراءة السيرة الذاتية...')
                        : t('Select CV for Auto-Fill', 'اختر السيرة الذاتية للتعبئة التلقائية')}
                    </button>
                  </div>
                </div>

                {selectedFiles.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {selectedFiles.map((f) => (
                      <span
                        key={f.name}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium bg-white border border-[#E2E8F0] rounded-md text-[#334155]"
                      >
                        <FileText className="w-3 h-3 text-[#C84D00]" />
                        <span className="truncate max-w-[220px]" dir="ltr">
                          {f.name}
                        </span>
                        <span className="text-[#94A3B8]">({f.sizeKb} KB)</span>
                        <button
                          type="button"
                          onClick={() => removeSelectedFile(f.name)}
                          className="text-[#94A3B8] hover:text-[#DC2626] cursor-pointer"
                          aria-label={`Remove ${f.name}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {cvParseMessage && (
                  <p className="mt-2.5 text-[11px] font-medium text-[#15803D]">{cvParseMessage}</p>
                )}
                {cvParseError && (
                  <p className="mt-2.5 text-[11px] font-medium text-[#B91C1C]">{cvParseError}</p>
                )}
              </div>

              <div className="flex items-center gap-2 pb-3 border-b border-[#F1F5F9]">
                <UserCheck className="w-4 h-4 text-[#FF6900]" />
                <h3 className="font-display text-sm font-bold text-[#111111]">
                  {t('1. Position & Personal Information', '1. الوظيفة والبيانات الشخصية')}
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    {t('Position Applied', 'الوظيفة المتقدم لها')}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <select
                    value={positionApplied}
                    onChange={(e) => {
                      setPositionApplied(e.target.value);
                      setSelectedCriticalId('');
                    }}
                    required
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  >
                    <option value="">{t('Select position...', 'اختر الوظيفة...')}</option>
                    {openPositionSummaries.length > 0 && (
                      <optgroup
                        label={t(
                          'Currently Hiring — Critical Positions',
                          'الوظائف الحرجة المفتوحة حالياً'
                        )}
                      >
                        {openPositionSummaries.map((item) => (
                          <option key={item.title} value={item.title}>
                            {item.title} ({item.totalVacancies}{' '}
                            {t(item.totalVacancies === 1 ? 'opening' : 'openings', 'شاغر')})
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {otherPositionOptions.length > 0 && (
                      <optgroup
                        label={
                          openPositionSummaries.length > 0
                            ? t('Other / General Talent Pool Roles', 'وظائف أخرى / قاعدة المواهب')
                            : t(
                                'General Talent Pool Roles (No Current Vacancy)',
                                'وظائف قاعدة المواهب العامة'
                              )
                        }
                      >
                        {otherPositionOptions.map((pos) => (
                          <option key={pos} value={pos}>
                            {pos}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <option value="__other__">
                      {t(
                        'Add New Position / General Application (Specify below)',
                        'إضافة وظيفة جديدة / تقديم عام (حدد أدناه)'
                      )}
                    </option>
                  </select>
                  {matchedOpenCritical ? (
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-medium text-[#15803D]">
                        {t(
                          `Applying to open position: ${matchedOpenCritical.department}${
                            matchedOpenCritical.project ? ` · ${matchedOpenCritical.project}` : ''
                          }`,
                          `التقديم لشاغر مفتوح: ${matchedOpenCritical.department}${
                            matchedOpenCritical.project ? ` · ${matchedOpenCritical.project}` : ''
                          }`
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => setModalCriticalPos(matchedOpenCritical)}
                        className="font-semibold text-[#C84D00] hover:underline cursor-pointer"
                      >
                        {t('View JD & Info', 'عرض الوصف والشروط')}
                      </button>
                    </div>
                  ) : effectivePosition ? (
                    <p className="mt-1 text-[11px] text-[#64748B]">
                      {t(
                        'Submitting to General Talent Pool for upcoming openings.',
                        'سيتم التسجيل في قاعدة المواهب العامة للشواغر القادمة.'
                      )}
                    </p>
                  ) : null}
                  {positionApplied === '__other__' && (
                    <input
                      ref={customPositionInputRef}
                      type="text"
                      autoCorrect="on"
                      autoCapitalize="words"
                      spellCheck
                      value={customPosition}
                      onChange={(e) => setCustomPosition(autoCorrectOnType(e.target.value, true))}
                      onBlur={() =>
                        setCustomPosition((prev) => autoCorrectOnCommit(prev, true))
                      }
                      placeholder={t(
                        'Enter position (e.g., Technician)',
                        'أدخل المسمى الوظيفي (مثال: Technician)'
                      )}
                      required
                      className="mt-2 w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    />
                  )}
                </div>

                <div>
                  <label
                    htmlFor="app-full-name"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t('Full Name', 'الاسم الكامل')} <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    id="app-full-name"
                    type="text"
                    autoCorrect="on"
                    autoCapitalize="words"
                    spellCheck
                    required
                    value={candidateName}
                    onChange={(e) => setCandidateName(autoCorrectOnType(e.target.value, true))}
                    onBlur={() => setCandidateName((prev) => autoCorrectOnCommit(prev, true))}
                    placeholder={t('First Middle Last Name', 'الاسم الأول والأوسط والأخير')}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    {t('Nationality', 'الجنسية')} <span className="text-[#DC2626]">*</span>
                  </label>
                  <select
                    value={nationality}
                    onChange={(e) => setNationality(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  >
                    <option value="">{t('Select nationality...', 'اختر الجنسية...')}</option>
                    {nationalityOptions.map((nat) => (
                      <option key={nat} value={nat}>
                        {nat}
                      </option>
                    ))}
                    <option value="__other__">
                      {t('Other / Add Nationality (Specify below)', 'أخرى / إضافة جنسية (حدد أدناه)')}
                    </option>
                  </select>
                  {nationality === '__other__' && (
                    <input
                      type="text"
                      autoCorrect="on"
                      autoCapitalize="words"
                      spellCheck
                      value={customNationality}
                      onChange={(e) => setCustomNationality(autoCorrectOnType(e.target.value, true))}
                      onBlur={() =>
                        setCustomNationality((prev) => autoCorrectOnCommit(prev, true))
                      }
                      placeholder={t('Enter nationality...', 'أدخل الجنسية...')}
                      required
                      className="mt-2 w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    />
                  )}
                </div>

                <div>
                  <label
                    htmlFor="app-dob"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t('Date of Birth', 'تاريخ الميلاد')} <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    id="app-dob"
                    type="date"
                    dir="ltr"
                    required
                    value={birthday}
                    onChange={(e) => setBirthday(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="app-location"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t('Current Location (City & Country)', 'الموقع الحالي (المدينة والدولة)')}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    id="app-location"
                    type="text"
                    autoCorrect="on"
                    autoCapitalize="words"
                    spellCheck
                    required
                    value={details.currentLocation}
                    onChange={(e) =>
                      updateDetail('currentLocation', autoCorrectOnType(e.target.value, true))
                    }
                    onBlur={() =>
                      updateDetail('currentLocation', autoCorrectOnCommit(details.currentLocation, true))
                    }
                    placeholder={t('e.g., Al Khobar, Saudi Arabia', 'مثال: الخبر، المملكة العربية السعودية')}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="app-email"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t('E-mail Address', 'البريد الإلكتروني')}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    id="app-email"
                    type="email"
                    dir="ltr"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="app-gcc-mobile"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t('GCC / KSA Mobile Number (Optional)', 'رقم الجوال في الخليج / السعودية (اختياري)')}
                  </label>
                  <input
                    id="app-gcc-mobile"
                    type="tel"
                    dir="ltr"
                    value={details.gccKsaMobile}
                    onChange={(e) => updateDetail('gccKsaMobile', e.target.value)}
                    placeholder="e.g., +966 5X XXX XXXX"
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="app-home-mobile"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t('Home Country Mobile Number', 'رقم الجوال في البلد الأم')}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    id="app-home-mobile"
                    type="tel"
                    dir="ltr"
                    required
                    value={details.homeCountryMobile}
                    onChange={(e) => updateDetail('homeCountryMobile', e.target.value)}
                    placeholder={t('Include country code', 'شامل رمز الدولة')}
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="app-whatsapp"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t('WhatsApp No. & IMO No. (Optional)', 'رقم الواتساب و IMO (اختياري)')}
                  </label>
                  <input
                    id="app-whatsapp"
                    type="text"
                    dir="ltr"
                    value={details.whatsappImoNumber}
                    onChange={(e) => updateDetail('whatsappImoNumber', e.target.value)}
                    placeholder={t('WhatsApp / IMO number', 'رقم واتساب / IMO')}
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="app-license"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t('Do you have Driving License?', 'هل لديك رخصة قيادة؟')}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <select
                    id="app-license"
                    required
                    value={driverLicense}
                    onChange={(e) => setDriverLicense(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  >
                    <option value="">{t('Select license status...', 'اختر حالة رخصة القيادة...')}</option>
                    {DRIVING_LICENSE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {t(opt, DRIVING_LICENSE_AR[opt] || opt)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="app-height"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t('Height in cm', 'الطول (سم)')} <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    id="app-height"
                    type="text"
                    dir="ltr"
                    required
                    value={details.heightCm}
                    onChange={(e) => updateDetail('heightCm', e.target.value)}
                    placeholder="e.g., 172"
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="app-weight"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t('Weight in kg', 'الوزن (كجم)')} <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    id="app-weight"
                    type="text"
                    dir="ltr"
                    required
                    value={details.weightKg}
                    onChange={(e) => updateDetail('weightKg', e.target.value)}
                    placeholder="e.g., 74"
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  />
                </div>
              </div>
            </section>

            {/* 2. Education & Qualification */}
            <section className="bg-white border border-[#E3E3E3] rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2 pb-3 border-b border-[#F1F5F9]">
                <GraduationCap className="w-4 h-4 text-[#FF6900]" />
                <div>
                  <h3 className="font-display text-sm font-bold text-[#111111]">
                    {t('2. Academic Qualification', '2. المؤهلات الأكاديمية')}
                  </h3>
                  <p className="text-[11px] text-[#646469]">
                    {t(
                      'Please write full degree and major names without abbreviations (e.g., Bachelor of Engineering in Mechanical Engineering).',
                      'يرجى كتابة الدرجة العلمية والتخصص بالكامل دون اختصارات (مثال: بكالوريوس الهندسة الميكانيكية).'
                    )}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="app-qualification"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t(
                      'Highest Qualification (Do Not Abbreviate)',
                      'أعلى مؤهل علمي (بدون اختصارات)'
                    )}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    id="app-qualification"
                    list="qualification-presets"
                    type="text"
                    autoCorrect="on"
                    autoCapitalize="words"
                    spellCheck
                    required
                    value={details.highestQualification}
                    onChange={(e) =>
                      updateDetail('highestQualification', autoCorrectOnType(e.target.value, true))
                    }
                    onBlur={() =>
                      updateDetail(
                        'highestQualification',
                        autoCorrectOnCommit(details.highestQualification, true)
                      )
                    }
                    placeholder={t(
                      'e.g., Bachelor of Engineering or Technical Diploma',
                      'مثال: بكالوريوس هندسة أو دبلوم تقني'
                    )}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  />
                  <datalist id="qualification-presets">
                    {QUALIFICATION_OPTIONS.map((q) => (
                      <option key={q} value={q} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label
                    htmlFor="app-major"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t('Major In (Do Not Abbreviate)', 'التخصص (بدون اختصارات)')}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    id="app-major"
                    type="text"
                    autoCorrect="on"
                    autoCapitalize="words"
                    spellCheck
                    required
                    value={details.majorIn}
                    onChange={(e) =>
                      updateDetail('majorIn', autoCorrectOnType(e.target.value, true))
                    }
                    onBlur={() =>
                      updateDetail('majorIn', autoCorrectOnCommit(details.majorIn, true))
                    }
                    placeholder={t(
                      'e.g., Civil / Electrical / Mechanical / Electronics & Communication Engineering',
                      'مثال: الهندسة المدنية / الكهربائية / الميكانيكية'
                    )}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="app-grad-date"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t('Date Graduated / Year of Graduation', 'تاريخ أو سنة التخرج')}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    id="app-grad-date"
                    type="text"
                    autoCorrect="on"
                    spellCheck
                    required
                    value={details.graduationDate}
                    onChange={(e) => updateDetail('graduationDate', e.target.value)}
                    placeholder={t('e.g., May 2016 or 2016', 'مثال: مايو 2016 أو 2016')}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="app-school"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t(
                      'Name of School / University / Institute (Optional)',
                      'اسم الجامعة / المعهد / المدرسة (اختياري)'
                    )}
                  </label>
                  <input
                    id="app-school"
                    type="text"
                    autoCorrect="on"
                    autoCapitalize="words"
                    spellCheck
                    value={details.schoolName}
                    onChange={(e) =>
                      updateDetail('schoolName', autoCorrectOnType(e.target.value, true))
                    }
                    onBlur={() =>
                      updateDetail('schoolName', autoCorrectOnCommit(details.schoolName, true))
                    }
                    placeholder={t('Full institution name', 'الاسم الكامل للمؤسسة التعليمية')}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  />
                </div>
              </div>
            </section>

            {/* 3. Visa, IQAMA, SCE & Client Approvals */}
            <section className="bg-white border border-[#E3E3E3] rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2 pb-3 border-b border-[#F1F5F9]">
                <ShieldCheck className="w-4 h-4 text-[#FF6900]" />
                <h3 className="font-display text-sm font-bold text-[#111111]">
                  {t(
                    '3. Visa, IQAMA, SCE & Client Approvals',
                    '3. التأشيرة والإقامة والهيئة السعودية للمهندسين واعتمادات العملاء'
                  )}
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label
                    htmlFor="app-iqama"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t('What is your IQAMA Status?', 'ما هي حالة الإقامة الحالية؟')}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <select
                    id="app-iqama"
                    required
                    value={details.iqamaStatus}
                    onChange={(e) => updateDetail('iqamaStatus', e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  >
                    <option value="">{t('Select IQAMA status...', 'اختر حالة الإقامة...')}</option>
                    {IQAMA_STATUS_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {t(opt, IQAMA_STATUS_AR[opt] || opt)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="app-need-visa"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t('Do you need Visa for Hiring?', 'هل تحتاج إلى تأشيرة للتوظيف؟')}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <select
                    id="app-need-visa"
                    required
                    value={details.needVisaForHiring}
                    onChange={(e) => updateDetail('needVisaForHiring', e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  >
                    <option value="">{t('Select...', 'اختر...')}</option>
                    <option value="Yes">
                      {t('Yes (New Employment Visa Needed)', 'نعم (بحاجة لتأشيرة عمل جديدة)')}
                    </option>
                    <option value="No">
                      {t('No (Saudi National / Valid Sponsorship)', 'لا (مواطن سعودي / كفالة سارية)')}
                    </option>
                    <option value="Local Transfer">
                      {t('Local Iqama Transfer', 'نقل كفالة محلي')}
                    </option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="app-notice"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t('Notice Period / Availability to Join', 'فترة الإشعار / الجاهزية للالتحاق')}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    id="app-notice"
                    list="notice-presets"
                    type="text"
                    required
                    value={details.noticePeriod}
                    onChange={(e) => updateDetail('noticePeriod', e.target.value)}
                    placeholder={t('e.g., Immediate or 30 Days', 'مثال: فوري أو 30 يوماً')}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  />
                  <datalist id="notice-presets">
                    {NOTICE_PERIOD_OPTIONS.map((opt) => (
                      <option key={opt} value={opt} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label
                    htmlFor="app-sce-status"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t(
                      'Saudi Council of Engineers (SCE) Registration',
                      'التسجيل في الهيئة السعودية للمهندسين (SCE)'
                    )}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <select
                    id="app-sce-status"
                    required
                    value={details.sceRegistered}
                    onChange={(e) => updateDetail('sceRegistered', e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  >
                    <option value="Yes">{t('Yes', 'نعم')}</option>
                    <option value="No">{t('No', 'لا')}</option>
                    <option value="Not Applicable - N/A">
                      {t('Not Applicable - N/A', 'غير منطبق - N/A')}
                    </option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="app-sce-details"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t(
                      'SCE Certificate Number & Validity Date (if Yes)',
                      'رقم شهادة الهيئة السعودية للمهندسين وتاريخ الصلاحية (في حال نعم)'
                    )}
                    {details.sceRegistered === 'Yes' && (
                      <span className="text-[#DC2626]"> *</span>
                    )}
                  </label>
                  <input
                    id="app-sce-details"
                    type="text"
                    required={details.sceRegistered === 'Yes'}
                    value={details.sceDetails}
                    onChange={(e) => updateDetail('sceDetails', e.target.value)}
                    placeholder="Ex. SCE - 123456 | Valid until YYYY-MM-DD"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  />
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-[#F1F5F9]">
                <label className="block text-[11px] font-semibold text-[#334155]">
                  {t(
                    "Client Approvals (Aramco, SABIC, Sadara, Ma'aden, Qiddiya, Other, or None / N/A)",
                    'اعتمادات العملاء (أرامكو، سابك، صدارة، معادن، القدية، أخرى، أو لا يوجد)'
                  )}{' '}
                  <span className="text-[#DC2626]">*</span>
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                  {CLIENT_APPROVAL_PRESETS.map((client) => {
                    const checked = selectedClientApprovals.includes(client);
                    return (
                      <label
                        key={client}
                        className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                          checked
                            ? 'bg-[#FFF4ED] border-[#FF6900] text-[#9A3412] font-semibold'
                            : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#334155] hover:bg-white'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleClientApproval(client)}
                          className="accent-[#FF6900] rounded"
                        />
                        <span className="truncate">
                          {t(client, CLIENT_APPROVAL_AR[client] || client)}
                        </span>
                      </label>
                    );
                  })}
                </div>
                <input
                  type="text"
                  value={otherClientApproval}
                  onChange={(e) => {
                    const val = e.target.value;
                    setOtherClientApproval(val);
                    if (val.trim()) {
                      setSelectedClientApprovals((prev) =>
                        prev.filter((item) => item !== 'None / N/A')
                      );
                    }
                  }}
                  placeholder={t(
                    'Other client approvals (e.g., SASREF, YASREF, MARAFIQ, SATORP)...',
                    'اعتمادات عملاء أخرى (مثال: ساسرف، ياسرف، مرافق، ساتورب)...'
                  )}
                  className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                />
              </div>
            </section>

            {/* 4. List of Certifications (Highlighted Standalone Section — Mandatory) */}
            <section className="bg-white border-2 border-[#FF6900]/45 rounded-2xl overflow-hidden shadow-xs">
              <div className="px-5 sm:px-6 py-4 bg-[#FFF8F3] border-b border-[#FFE0C7] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Award className="w-4 h-4 text-[#FF6900] shrink-0 mt-0.5" />
                  <div>
                    <h3 className="font-display text-sm font-bold text-[#111111]">
                      {t('4. List of Certifications', '4. قائمة الشهادات')}{' '}
                      <span className="text-[#DC2626]">*</span>
                    </h3>
                    <p className="text-[11px] text-[#646469] mt-0.5">
                      {t(
                        'Required: List each technical certificate with Certificate No., Issued Date, Expiry Date, and years of experience after certification.',
                        'مطلوب: يرجى إدراج كل شهادة فنية مع رقم الشهادة وتاريخ الإصدار وتاريخ الانتهاء وسنوات الخبرة بعد الشهادة.'
                      )}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={certificationsList.length >= 25}
                  onClick={addCertRow}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t('Add Certification', 'إضافة شهادة')}
                </button>
              </div>

              <div className="p-5 sm:p-6 space-y-4">
                <div className="border border-[#E2E8F0] rounded-xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-start border-collapse min-w-[760px]">
                      <thead>
                        <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[10px] font-bold uppercase tracking-wider text-[#475569]">
                          <th className="px-3 py-2.5 w-12 text-center">{t('No.', 'م')}</th>
                          <th className="px-3 py-2.5 min-w-[190px]">
                            {t('Type of Certificate', 'نوع الشهادة')}{' '}
                            <span className="text-[#DC2626]">*</span>
                          </th>
                          <th className="px-3 py-2.5 min-w-[140px]">
                            {t('Certificate No.', 'رقم الشهادة')}{' '}
                            <span className="text-[#DC2626]">*</span>
                          </th>
                          <th className="px-3 py-2.5 w-36">
                            {t('Issued Date', 'تاريخ الإصدار')}{' '}
                            <span className="text-[#DC2626]">*</span>
                          </th>
                          <th className="px-3 py-2.5 w-36">
                            {t('Expiry Date', 'تاريخ الانتهاء')}{' '}
                            <span className="text-[#DC2626]">*</span>
                          </th>
                          <th className="px-3 py-2.5 min-w-[165px]">
                            {t(
                              'Years of Experience After Certification',
                              'سنوات الخبرة بعد الشهادة'
                            )}{' '}
                            <span className="text-[#DC2626]">*</span>
                          </th>
                          <th className="px-2 py-2.5 w-12 text-center">{t('Remove', 'حذف')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9]">
                        {certificationsList.map((cert, idx) => (
                          <tr key={idx} className="bg-white hover:bg-[#FFFBF7]/60">
                            <td className="px-3 py-2 text-center text-xs font-mono font-bold text-[#64748B]">
                              {idx + 1}
                            </td>
                            <td className="px-2 py-2">
                              <input
                                type="text"
                                autoCorrect="on"
                                spellCheck
                                required
                                value={cert.certificateType}
                                onChange={(e) =>
                                  updateCertRow(
                                    idx,
                                    'certificateType',
                                    autoCorrectOnType(e.target.value, false)
                                  )
                                }
                                onBlur={() =>
                                  updateCertRow(
                                    idx,
                                    'certificateType',
                                    autoCorrectOnCommit(cert.certificateType, false)
                                  )
                                }
                                placeholder="e.g., CSWIP 3.1 / API 510 / NEBOSH"
                                className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D4D4D8] rounded-md focus:outline-none focus:border-[#FF6900]"
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                type="text"
                                dir="ltr"
                                autoCorrect="off"
                                spellCheck={false}
                                required
                                value={cert.certificateNo}
                                onChange={(e) =>
                                  updateCertRow(idx, 'certificateNo', e.target.value)
                                }
                                placeholder={t('Certificate #', 'رقم الشهادة')}
                                className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-[#D4D4D8] rounded-md focus:outline-none focus:border-[#FF6900]"
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                type="date"
                                dir="ltr"
                                required
                                value={cert.issuedDate}
                                onChange={(e) =>
                                  updateCertRow(idx, 'issuedDate', e.target.value)
                                }
                                className="w-full px-2 py-1.5 text-xs bg-white border border-[#D4D4D8] rounded-md focus:outline-none focus:border-[#FF6900]"
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                type="date"
                                dir="ltr"
                                required
                                value={cert.expiryDate}
                                onChange={(e) =>
                                  updateCertRow(idx, 'expiryDate', e.target.value)
                                }
                                className="w-full px-2 py-1.5 text-xs bg-white border border-[#D4D4D8] rounded-md focus:outline-none focus:border-[#FF6900]"
                              />
                            </td>
                            <td className="px-2 py-2">
                              <input
                                type="text"
                                autoCorrect="on"
                                spellCheck
                                required
                                value={cert.yearsAfterCertification}
                                onChange={(e) =>
                                  updateCertRow(idx, 'yearsAfterCertification', e.target.value)
                                }
                                placeholder={t('e.g., 4 Years', 'مثال: 4 سنوات')}
                                className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D4D4D8] rounded-md focus:outline-none focus:border-[#FF6900]"
                              />
                            </td>
                            <td className="px-2 py-2 text-center">
                              <button
                                type="button"
                                onClick={() => removeCertRow(idx)}
                                title={
                                  certificationsList.length > 1
                                    ? t(`Remove row #${idx + 1}`, `حذف الصف رقم ${idx + 1}`)
                                    : t('Clear row', 'مسح الصف')
                                }
                                className="p-1.5 text-[#94A3B8] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded-md cursor-pointer transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="app-certs"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t(
                      'Additional Trainings & Seminars (Optional Summary Notes)',
                      'دورات تدريبية وندوات إضافية (ملاحظات اختيارية)'
                    )}
                  </label>
                  <textarea
                    id="app-certs"
                    rows={2}
                    autoCorrect="on"
                    autoCapitalize="sentences"
                    spellCheck
                    value={details.certificationsAndTrainings}
                    onChange={(e) =>
                      updateDetail(
                        'certificationsAndTrainings',
                        autoCorrectOnType(e.target.value, false)
                      )
                    }
                    onBlur={() =>
                      updateDetail(
                        'certificationsAndTrainings',
                        autoCorrectOnCommit(details.certificationsAndTrainings, false)
                      )
                    }
                    placeholder={t(
                      'List any additional seminars, HSE inductions, or safety trainings not listed above...',
                      'أضف أي ندوات أو دورات سلامة أو تدريب إضافي غير مذكور أعلاه...'
                    )}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                  />
                </div>
              </div>
            </section>

            {/* 5. Work Experience & Employment History (Dynamic Repeater) */}
            <section className="bg-white border border-[#E3E3E3] rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#F1F5F9]">
                <div className="flex items-center gap-2">
                  <Briefcase className="w-4 h-4 text-[#FF6900]" />
                  <div>
                    <h3 className="font-display text-sm font-bold text-[#111111]">
                      {t('5. Work Experience & Employment History', '5. الخبرات العملية والسجل الوظيفي')}
                    </h3>
                    <p className="text-[11px] text-[#646469]">
                      {t(
                        'Start with your current or most recent employer and add more employment history as needed.',
                        'ابدأ بجهة العمل الحالية أو الأخيرة ويمكنك إضافة خبرات وظيفية أخرى حسب الحاجة.'
                      )}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={workHistory.length >= 15}
                  onClick={addWorkRow}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t(`Add Employer (${workHistory.length})`, `إضافة جهة عمل (${workHistory.length})`)}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4">
                <div>
                  <label
                    htmlFor="app-aramco-years"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t(
                      'Total Years Experience in Aramco QA/QC',
                      'إجمالي سنوات الخبرة في أرامكو QA/QC'
                    )}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    id="app-aramco-years"
                    type="text"
                    required
                    value={details.aramcoQaQcYears}
                    onChange={(e) => updateDetail('aramcoQaQcYears', e.target.value)}
                    placeholder={t('e.g., 4 Years or 0', 'مثال: 4 سنوات أو 0')}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="app-non-aramco-years"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t(
                      'Total Years in Non-Aramco QA/QC',
                      'إجمالي سنوات الخبرة خارج أرامكو QA/QC'
                    )}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    id="app-non-aramco-years"
                    type="text"
                    required
                    value={details.nonAramcoQaQcYears}
                    onChange={(e) => updateDetail('nonAramcoQaQcYears', e.target.value)}
                    placeholder={t('e.g., 6 Years or 0', 'مثال: 6 سنوات أو 0')}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="app-total-years"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {t('Total Years Work Experience', 'إجمالي سنوات الخبرة العملية')}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    id="app-total-years"
                    type="text"
                    required
                    value={totalYearsExperience}
                    onChange={(e) => setTotalYearsExperience(e.target.value)}
                    placeholder={t('e.g., 10 Years', 'مثال: 10 سنوات')}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
              </div>

              <div className="space-y-3">
                {workHistory.map((row, idx) => (
                  <div
                    key={idx}
                    className="border border-[#E2E8F0] rounded-xl p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Building2 className="w-3.5 h-3.5 text-[#64748B]" />
                        <h4 className="text-xs font-bold text-[#1E293B]">
                          {idx === 0
                            ? t('Current / Most Recent Employer (#1)', 'جهة العمل الحالية / الأخيرة (#1)')
                            : t(`Previous Employer (#${idx + 1})`, `جهة عمل سابقة (#${idx + 1})`)}
                        </h4>
                      </div>
                      {workHistory.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeWorkRow(idx)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#DC2626] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-md cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          {t('Remove', 'حذف')}
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                      <div className="lg:col-span-2">
                        <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
                          {t('Company Name', 'اسم الشركة')} <span className="text-[#DC2626]">*</span>
                        </label>
                        <input
                          type="text"
                          autoCorrect="on"
                          autoCapitalize="words"
                          spellCheck
                          required
                          value={row.companyName}
                          onChange={(e) =>
                            updateWorkRow(
                              idx,
                              'companyName',
                              autoCorrectOnType(e.target.value, true)
                            )
                          }
                          onBlur={() =>
                            updateWorkRow(
                              idx,
                              'companyName',
                              autoCorrectOnCommit(row.companyName, true)
                            )
                          }
                          placeholder={t('Company name', 'اسم الشركة')}
                          className="w-full px-3 py-1.5 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
                          {t('Position / Role', 'المسمى الوظيفي')}{' '}
                          <span className="text-[#DC2626]">*</span>
                        </label>
                        <input
                          type="text"
                          autoCorrect="on"
                          autoCapitalize="words"
                          spellCheck
                          required
                          value={row.position}
                          onChange={(e) =>
                            updateWorkRow(idx, 'position', autoCorrectOnType(e.target.value, true))
                          }
                          onBlur={() =>
                            updateWorkRow(idx, 'position', autoCorrectOnCommit(row.position, true))
                          }
                          placeholder={t('Job title', 'المسمى الوظيفي')}
                          className="w-full px-3 py-1.5 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
                          {t('Country', 'الدولة')} <span className="text-[#DC2626]">*</span>
                        </label>
                        <input
                          type="text"
                          autoCorrect="on"
                          autoCapitalize="words"
                          spellCheck
                          required
                          value={row.country}
                          onChange={(e) =>
                            updateWorkRow(idx, 'country', autoCorrectOnType(e.target.value, true))
                          }
                          onBlur={() =>
                            updateWorkRow(idx, 'country', autoCorrectOnCommit(row.country, true))
                          }
                          placeholder={t('Country', 'الدولة')}
                          className="w-full px-3 py-1.5 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
                            {t('Start', 'البداية')} <span className="text-[#DC2626]">*</span>
                          </label>
                          <input
                            type="text"
                            dir="ltr"
                            required
                            value={row.startDate}
                            onChange={(e) => updateWorkRow(idx, 'startDate', e.target.value)}
                            placeholder="MM/YYYY"
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
                            {t('End', 'النهاية')} <span className="text-[#DC2626]">*</span>
                          </label>
                          <input
                            type="text"
                            dir="ltr"
                            required
                            value={row.endDate}
                            onChange={(e) => updateWorkRow(idx, 'endDate', e.target.value)}
                            placeholder={idx === 0 ? 'Present' : 'MM/YYYY'}
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ))}

                <div>
                  <button
                    type="button"
                    disabled={workHistory.length >= 15}
                    onClick={addWorkRow}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t('Add Another Employment History', 'إضافة خبرة وظيفية أخرى')}
                  </button>
                </div>
              </div>
            </section>

            {/* 6. Current & Expected Compensation Package */}
            <section className="bg-white border border-[#E3E3E3] rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2 pb-3 border-b border-[#F1F5F9]">
                <DollarSign className="w-4 h-4 text-[#FF6900]" />
                <div>
                  <h3 className="font-display text-sm font-bold text-[#111111]">
                    {t(
                      '6. Monthly Salary & Allowances (Specify Currency, e.g., SAR)',
                      '6. الراتب الشهري والبدلات (حدد العملة، مثال: ريال سعودي)'
                    )}
                  </h3>
                  <p className="text-[11px] text-[#646469]">
                    {t(
                      'Totals auto-calculate when numeric amounts are entered.',
                      'يتم حساب الإجمالي تلقائياً عند إدخال القيم الرقمية.'
                    )}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Current Package */}
                <div className="border border-[#E2E8F0] rounded-xl p-4 bg-[#F8FAFC] space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#334155]">
                    {t('Current / Last Package per Month', 'الراتب والحزمة الشهرية الحالية / الأخيرة')}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                        {t('Current / Last Basic Salary', 'الراتب الأساسي الحالي / الأخير')}{' '}
                        <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        required
                        value={details.currentBasicSalary}
                        onChange={(e) =>
                          updateCompensationCurrent('currentBasicSalary', e.target.value)
                        }
                        placeholder="e.g., 8000"
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                        {t('Accommodation Provided or Allowance', 'السكن أو بدل السكن')}{' '}
                        <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        required
                        value={details.currentAccommodation}
                        onChange={(e) =>
                          updateCompensationCurrent('currentAccommodation', e.target.value)
                        }
                        placeholder={t('e.g., 2000 or Provided', 'مثال: 2000 أو مؤمن')}
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                        {t('Transportation Provided or Allowance', 'المواصلات أو بدل النقل')}{' '}
                        <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        required
                        value={details.currentTransportation}
                        onChange={(e) =>
                          updateCompensationCurrent('currentTransportation', e.target.value)
                        }
                        placeholder={t('e.g., 800 or Provided', 'مثال: 800 أو مؤمن')}
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                        {t('Other Allowance', 'بدلات أخرى')}{' '}
                        <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        required
                        value={details.currentOtherAllowance}
                        onChange={(e) =>
                          updateCompensationCurrent('currentOtherAllowance', e.target.value)
                        }
                        placeholder="e.g., 500 or 0"
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-[#0F172A] mb-1">
                        {t('Total Current Package per Month', 'إجمالي الحزمة الشهرية الحالية')}{' '}
                        <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        required
                        value={details.totalCurrentPackage}
                        onChange={(e) => updateDetail('totalCurrentPackage', e.target.value)}
                        placeholder={t('Total monthly package', 'إجمالي الراتب والبدلات شهرياً')}
                        className="w-full px-3 py-2 text-xs font-mono font-bold bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#FF6900]"
                      />
                    </div>
                  </div>
                </div>

                {/* Expected Package */}
                <div className="border border-[#FFD2B3] rounded-xl p-4 bg-[#FFFBF7] space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#9A3412]">
                    {t('Expected Package per Month', 'الراتب والحزمة الشهرية المتوقعة')}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                        {t('Expected Basic Salary', 'الراتب الأساسي المتوقع')}{' '}
                        <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        required
                        value={details.expectedBasicSalary}
                        onChange={(e) =>
                          updateCompensationExpected('expectedBasicSalary', e.target.value)
                        }
                        placeholder="e.g., 10000"
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                        {t('Housing / Accommodation Allowance', 'بدل السكن المتوقع')}{' '}
                        <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        required
                        value={details.expectedHousingAllowance}
                        onChange={(e) =>
                          updateCompensationExpected('expectedHousingAllowance', e.target.value)
                        }
                        placeholder={t('e.g., 2500 or Provided', 'مثال: 2500 أو مؤمن')}
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                        {t(
                          'Other Allowance (Transport / Food / etc.)',
                          'بدلات أخرى (نقل / طعام / إلخ)'
                        )}{' '}
                        <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        required
                        value={details.expectedOtherAllowance}
                        onChange={(e) =>
                          updateCompensationExpected('expectedOtherAllowance', e.target.value)
                        }
                        placeholder="e.g., 1000 or 0"
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-[#9A3412] mb-1">
                        {t('Total Expected Package per Month', 'إجمالي الحزمة الشهرية المتوقعة')}{' '}
                        <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        required
                        value={details.totalExpectedPackage}
                        onChange={(e) => updateDetail('totalExpectedPackage', e.target.value)}
                        placeholder={t(
                          'Total expected monthly package',
                          'إجمالي الراتب والبدلات المتوقع شهرياً'
                        )}
                        className="w-full px-3 py-2 text-xs font-mono font-bold bg-white border border-[#FDBA74] rounded-lg focus:outline-none focus:border-[#FF6900]"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* 7. English Proficiency, Aramco Credentials & Ex-Velosi Check */}
            <section className="bg-white border border-[#E3E3E3] rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex items-center gap-2 pb-3 border-b border-[#F1F5F9]">
                <ShieldCheck className="w-4 h-4 text-[#FF6900]" />
                <h3 className="font-display text-sm font-bold text-[#111111]">
                  {t(
                    '7. English Proficiency, Aramco Records & Previous Velosi History',
                    '7. إجادة اللغة الإنجليزية وسجلات أرامكو والعمل السابق في فيلوسي'
                  )}
                </h3>
              </div>

              {/* English Rating 1 to 10 */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <label className="text-[11px] font-semibold text-[#334155]">
                    {t(
                      'English Language Skills — Written & Spoken (1 to 10, where 10 is Excellent)',
                      'مهارات اللغة الإنجليزية — كتابة وتحدثاً (من 1 إلى 10، حيث 10 ممتاز)'
                    )}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <span className="text-xs font-mono font-bold text-[#C84D00]" dir="ltr">
                    {details.englishRating || '—'} / 10
                  </span>
                </div>
                <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5" dir="ltr">
                  {Array.from({ length: 10 }, (_, idx) => String(idx + 1)).map((score) => {
                    const selected = details.englishRating === score;
                    return (
                      <button
                        key={score}
                        type="button"
                        onClick={() => updateDetail('englishRating', score)}
                        className={`py-2 text-xs font-mono font-bold rounded-lg border cursor-pointer transition-colors ${
                          selected
                            ? 'bg-[#FF6900] text-[#18181B] border-[#E55E00]'
                            : 'bg-[#F8FAFC] text-[#334155] border-[#E2E8F0] hover:bg-white'
                        }`}
                      >
                        {score}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#F1F5F9]">
                {/* Aramco SAP # */}
                <div className="space-y-2">
                  <label className="block text-[11px] font-semibold text-[#334155]">
                    {t('Do you have Aramco SAP #?', 'هل لديك رقم SAP في أرامكو؟')}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <select
                    required
                    value={details.aramcoSapStatus}
                    onChange={(e) => updateDetail('aramcoSapStatus', e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  >
                    <option value="No">{t('No', 'لا')}</option>
                    <option value="Yes">
                      {t('Yes — Enter SAP Number below', 'نعم — أدخل رقم SAP أدناه')}
                    </option>
                  </select>
                  {details.aramcoSapStatus === 'Yes' && (
                    <input
                      type="text"
                      dir="ltr"
                      required
                      value={details.aramcoSapNumber}
                      onChange={(e) => updateDetail('aramcoSapNumber', e.target.value)}
                      placeholder="Ex. SAP - 123456"
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    />
                  )}
                </div>

                {/* Saudi Aramco CBT */}
                <div className="space-y-2">
                  <label className="block text-[11px] font-semibold text-[#334155]">
                    {t(
                      'Have you taken the Saudi Aramco Computer-Based Testing (CBT)?',
                      'هل خضعت لاختبار أرامكو المحوسب (CBT)؟'
                    )}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <select
                    required
                    value={details.aramcoCbtStatus}
                    onChange={(e) => updateDetail('aramcoCbtStatus', e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  >
                    <option value="Not Applicable - N/A">
                      {t('Not Applicable - N/A', 'غير منطبق - N/A')}
                    </option>
                    <option value="Yes">
                      {t(
                        'Yes — Provide Grade, Reg # & Validation #',
                        'نعم — أدرج الدرجة ورقم التسجيل ورقم التحقق'
                      )}
                    </option>
                    <option value="No">{t('No', 'لا')}</option>
                  </select>
                  {details.aramcoCbtStatus === 'Yes' && (
                    <input
                      type="text"
                      required
                      value={details.aramcoCbtDetails}
                      onChange={(e) => updateDetail('aramcoCbtDetails', e.target.value)}
                      placeholder="Grade / Registration # / Validation # (Ex. CBT - 123456)"
                      className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    />
                  )}
                </div>

                {/* Blocked in ARAMCO system */}
                <div className="space-y-2">
                  <label className="block text-[11px] font-semibold text-[#334155]">
                    {t(
                      'Do you have any issues with ARAMCO that may mean you are blocked in their system?',
                      'هل لديك أي مشاكل مع أرامكو قد تسبب حظراً في نظامهم؟'
                    )}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <select
                    required
                    value={details.aramcoBlockedStatus}
                    onChange={(e) => updateDetail('aramcoBlockedStatus', e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  >
                    <option value="No">{t('No', 'لا')}</option>
                    <option value="Yes">
                      {t('Yes — Please explain details below', 'نعم — يرجى التوضيح أدناه')}
                    </option>
                  </select>
                  {details.aramcoBlockedStatus === 'Yes' && (
                    <textarea
                      rows={2}
                      autoCorrect="on"
                      autoCapitalize="sentences"
                      spellCheck
                      required
                      value={details.aramcoBlockedDetails}
                      onChange={(e) =>
                        updateDetail(
                          'aramcoBlockedDetails',
                          autoCorrectOnType(e.target.value, false)
                        )
                      }
                      onBlur={() =>
                        updateDetail(
                          'aramcoBlockedDetails',
                          autoCorrectOnCommit(details.aramcoBlockedDetails, false)
                        )
                      }
                      placeholder={t(
                        'Explain Aramco system issue / block status...',
                        'اشرح تفاصيل المشكلة أو الحظر في نظام أرامكو...'
                      )}
                      className="w-full px-3 py-2 text-xs bg-[#FEF2F2] border border-[#FECACA] rounded-lg focus:outline-none focus:border-[#DC2626]"
                    />
                  )}
                </div>

                {/* Ex-Velosi employee */}
                <div className="space-y-2">
                  <label className="block text-[11px] font-semibold text-[#334155]">
                    {t('Are you an Ex-Velosi employee?', 'هل أنت موظف سابق في فيلوسي؟')}{' '}
                    <span className="text-[#DC2626]">*</span>
                  </label>
                  <select
                    required
                    value={details.exVelosiEmployee}
                    onChange={(e) => updateDetail('exVelosiEmployee', e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  >
                    <option value="No">{t('No', 'لا')}</option>
                    <option value="Yes">
                      {t('Yes — Enter Badge Number & Reason below', 'نعم — أدخل رقم البطاقة والسبب أدناه')}
                    </option>
                  </select>
                  {details.exVelosiEmployee === 'Yes' && (
                    <div className="space-y-2">
                      <input
                        type="text"
                        dir="ltr"
                        autoCorrect="off"
                        spellCheck={false}
                        required
                        value={details.exVelosiBadgeNumber}
                        onChange={(e) => updateDetail('exVelosiBadgeNumber', e.target.value)}
                        placeholder="Ex. Badge - 123456"
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                      />
                      <input
                        type="text"
                        autoCorrect="on"
                        autoCapitalize="sentences"
                        spellCheck
                        required
                        value={details.reasonLeavingVelosi}
                        onChange={(e) =>
                          updateDetail(
                            'reasonLeavingVelosi',
                            autoCorrectOnType(e.target.value, false)
                          )
                        }
                        onBlur={() =>
                          updateDetail(
                            'reasonLeavingVelosi',
                            autoCorrectOnCommit(details.reasonLeavingVelosi, false)
                          )
                        }
                        placeholder={t('Reason for leaving Velosi...', 'سبب مغادرة فيلوسي...')}
                        className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:border-[#FF6900]"
                      />
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* 8. Upload Supporting Documents (Optional) */}
            <section className="bg-white border border-[#E3E3E3] rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#F1F5F9]">
                <div className="flex items-start gap-2.5">
                  <FileUp className="w-4 h-4 text-[#FF6900] shrink-0 mt-0.5" />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-sm font-bold text-[#111111]">
                        {t('8. Upload Supporting Documents', '8. رفع المستندات الداعمة')}
                      </h3>
                      <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[#F1F5F9] border border-[#E2E8F0] text-[#475569]">
                        {t('Optional', 'اختياري')}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#646469] mt-0.5">
                      {t(
                        'Optional: Attach copies of your Passport, Iqama / National ID, Educational Degree, Technical Certificates, Driving License, or Experience Letters if ready. You may submit without uploading documents.',
                        'اختياري: أرفق نسخاً من جواز السفر أو الإقامة / الهوية أو الشهادة الجامعية أو الشهادات الفنية أو رخصة القيادة أو خطابات الخبرة إن وجدت. يمكنك الإرسال بدون رفع مستندات.'
                      )}
                    </p>
                  </div>
                </div>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDocsDragOver(true);
                }}
                onDragLeave={() => setDocsDragOver(false)}
                onDrop={handleDocsDrop}
                className={`rounded-xl border-2 border-dashed p-4 transition-colors ${
                  docsDragOver
                    ? 'border-[#FF6900] bg-[#FFF4ED]'
                    : 'border-[#CBD5E1] bg-[#F8FAFC]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-[#E2E8F0]/70 text-[#334155] flex items-center justify-center shrink-0">
                      <FileText className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#111111]">
                        {t(
                          'Supporting Documents (Passport, Iqama, Certificates, Degree, Experience Letters)',
                          'المستندات الداعمة (جواز السفر، الإقامة، الشهادات، المؤهل العلمي، خطابات الخبرة)'
                        )}
                      </p>
                      <p className="text-[11px] text-[#646469] mt-0.5 leading-relaxed">
                        {t(
                          'Files are not uploaded to this server; filenames are recorded for external storage follow-up.',
                          'لا يتم حفظ الملفات على هذا الخادم؛ يتم تسجيل أسماء الملفات للمتابعة عبر التخزين الخارجي.'
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0">
                    <input
                      ref={docsInputRef}
                      type="file"
                      multiple
                      accept=".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg,.webp"
                      onChange={handleDocsFileChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => docsInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#18181B] bg-white hover:bg-[#FFF4ED] border border-[#CBD5E1] hover:border-[#FF6900] rounded-lg cursor-pointer transition-colors"
                    >
                      <FileUp className="w-3.5 h-3.5 text-[#C84D00]" />
                      {t('Select Documents (Optional)', 'اختر المستندات (اختياري)')}
                    </button>
                  </div>
                </div>

                {supportingFiles.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {supportingFiles.map((f) => (
                      <span
                        key={f.name}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium bg-white border border-[#E2E8F0] rounded-md text-[#334155]"
                      >
                        <FileText className="w-3 h-3 text-[#C84D00]" />
                        <span className="truncate max-w-[220px]" dir="ltr">
                          {f.name}
                        </span>
                        <span className="text-[#94A3B8]">({f.sizeKb} KB)</span>
                        <button
                          type="button"
                          onClick={() => removeSupportingDocument(f.name)}
                          className="text-[#94A3B8] hover:text-[#DC2626] cursor-pointer"
                          aria-label={`Remove ${f.name}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="app-external-cv-url"
                  className="flex items-center gap-1.5 text-[11px] font-semibold text-[#334155] mb-1"
                >
                  <Link2 className="w-3.5 h-3.5 text-[#64748B]" />
                  {t(
                    'Cloud CV / Documents Folder Link (Optional — OneDrive, Google Drive, or SharePoint URL)',
                    'رابط السيرة الذاتية أو مجلد المستندات السحابي (اختياري — OneDrive أو Google Drive أو SharePoint)'
                  )}
                </label>
                <input
                  id="app-external-cv-url"
                  type="url"
                  dir="ltr"
                  value={details.externalCvUrl}
                  onChange={(e) => updateDetail('externalCvUrl', e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                />
              </div>
            </section>

            {/* Bottom Submit Bar */}
            <div className="bg-white border border-[#E3E3E3] rounded-2xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
              <p className="text-[11px] text-[#646469]">
                {t(
                  'By submitting this form, you confirm that all information provided is accurate and up to date.',
                  'بإرسال هذا النموذج، فإنك تؤكد أن جميع المعلومات المقدمة صحيحة ومحدثة.'
                )}
              </p>
              <div className="flex items-center gap-3 ms-auto">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleResetForm(false)}
                  className="px-4 py-2.5 text-xs font-semibold text-[#475569] hover:text-[#111111] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg cursor-pointer disabled:opacity-50"
                >
                  {t('Clear Form', 'مسح النموذج')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-6 py-2.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-60 shadow-xs"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  {submitting
                    ? t('Submitting Application...', 'جاري إرسال الطلب...')
                    : t('Submit Application', 'إرسال الطلب')}
                </button>
              </div>
            </div>
              </>
            )}
          </form>
        )}
      </main>

      {/* Position Requirements & JD Modal (click Close or Apply only — outside click does not close) */}
      {modalCriticalPos && (
        <div
          className="fixed inset-0 z-50 bg-[#1E1E22]/65 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="position-info-modal-title"
          dir={isArabic ? 'rtl' : 'ltr'}
        >
          <div className="w-full max-w-2xl bg-white border border-[#E3E3E3] rounded-2xl shadow-2xl my-auto flex flex-col max-h-[90vh] overflow-hidden">
            <div className="px-6 py-4 bg-[#2C2C31] text-white flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-[#ECFDF5] text-[#15803D]">
                    {modalCriticalPos.vacancies}{' '}
                    {t(
                      modalCriticalPos.vacancies === 1 ? 'Opening' : 'Openings',
                      'شاغر متاح'
                    )}
                  </span>
                  <span className="text-[11px] font-medium text-[#FF8C3B]">
                    {modalCriticalPos.department}
                    {modalCriticalPos.project ? ` · ${modalCriticalPos.project}` : ''}
                  </span>
                </div>
                <h3
                  id="position-info-modal-title"
                  className="font-display text-lg font-bold text-white mt-1.5"
                >
                  {modalCriticalPos.displayTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalCriticalPos(null)}
                className="p-1.5 text-zinc-300 hover:text-white hover:bg-white/10 rounded-lg cursor-pointer shrink-0"
                aria-label={t('Close modal', 'إغلاق')}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] block">
                    {t('Nationality Requirement', 'الجنسية المطلوبة')}
                  </span>
                  <span className="mt-1 font-semibold text-[#111111] block">
                    {modalCriticalPos.nationalityRequirement ||
                      t('Expat & Saudi (Open)', 'مقيم وسعودي (متاح للجميع)')}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] block">
                    {t('Years of Experience', 'سنوات الخبرة المطلوبة')}
                  </span>
                  <span className="mt-1 font-semibold text-[#111111] block">
                    {modalCriticalPos.yearsOfExperience ||
                      t('As per position qualification', 'حسب متطلبات الوظيفة')}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] block">
                    {t('Education', 'المؤهل العلمي')}
                  </span>
                  <span className="mt-1 font-semibold text-[#111111] block">
                    {modalCriticalPos.educationRequirement ||
                      t('Bachelor or Diploma', 'بكالوريوس أو دبلوم')}
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] block">
                    {t('Gender Preference', 'الجنس')}
                  </span>
                  <span className="mt-1 font-semibold text-[#111111] block">
                    {modalCriticalPos.genderPreference ||
                      t('Any / Not Specified', 'الجميع / غير محدد')}
                  </span>
                </div>
              </div>

              {modalCriticalPos.requiredProcess && (
                <div className="p-3 rounded-xl bg-[#FFFBF7] border border-[#FFD9BE]">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#C84D00] block">
                    {t('Required Mobilization / Visa Process', 'إجراءات التوظيف / التأشيرة')}
                  </span>
                  <span className="mt-1 font-semibold text-[#111111] block">
                    {modalCriticalPos.requiredProcess}
                  </span>
                </div>
              )}

              <div className="space-y-1.5">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#334155]">
                  {t('Training / Certificate Required', 'التدريب والشهادات المطلوبة')}
                </h4>
                <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-[#1E293B] whitespace-pre-line leading-relaxed">
                  {modalCriticalPos.trainingCertificates ||
                    t(
                      'Relevant technical & safety certifications for this discipline.',
                      'الشهادات الفنية وشهادات السلامة المعتمدة لهذا التخصص.'
                    )}
                </div>
              </div>

              <div className="space-y-1.5">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#334155]">
                  {t('Job Description (JD)', 'الوصف الوظيفي')}
                </h4>
                <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-[#1E293B] whitespace-pre-line leading-relaxed">
                  {modalCriticalPos.jobDescription ||
                    t(
                      'Full project scope, inspection/technical duties, and client requirements will be reviewed with shortlisted candidates.',
                      'سيتم استعراض نطاق المشروع والمهام الفنية ومتطلبات العميل مع المرشحين المؤهلين.'
                    )}
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-[#E3E3E3] bg-[#F6F6F6] flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setModalCriticalPos(null)}
                className="px-4 py-2 text-xs font-semibold text-[#334155] bg-white hover:bg-[#F1F5F9] border border-[#CBD5E1] rounded-lg cursor-pointer"
              >
                {t('Close', 'إغلاق')}
              </button>
              <button
                type="button"
                onClick={() => {
                  const chosen = modalCriticalPos;
                  setModalCriticalPos(null);
                  handleSelectOpenCritical(chosen);
                }}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {t('Apply for this Position', 'التقديم على هذه الوظيفة')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
