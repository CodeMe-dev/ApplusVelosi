import * as XLSX from 'xlsx';
import type {
  CandidateBaseFields,
  CandidateRecord,
  ClosedApplicantRecord,
  CriticalPositionRecord,
  CVLineupHistoryEntry,
  CVTrackerBaseFields,
  CVTrackerRecord,
  DepartmentDirectoryBaseFields,
  MasterDataCategory,
  MasterDataItem,
  MasterHREmployeeBaseFields,
  MasterHRTempIdBaseFields,
  NewlyJoinedRecord,
  RecruitmentPlanBaseFields,
  SystemSettings,
} from '../types/mobilization';
import { calculatePositionBalance } from './firestoreService';

export type RecognizedSheetModule =
  | 'cv_tracker'
  | 'underprocess'
  | 'newly_joined'
  | 'closed_applicant'
  | 'critical_position'
  | 'master_data'
  | 'dashboard_reference'
  | 'unknown';

export interface ParsedImportRow<T> {
  rowNumber: number;
  data: T;
  errors: string[];
  warnings: string[];
  duplicateOfId?: string;
  duplicateReason?: string;
  overwriteApproved?: boolean;
}

export interface SheetInspectionSummary {
  sheetName: string;
  module: RecognizedSheetModule;
  rowCount: number;
  detectedHeaders: string[];
  mappedCount: number;
  unmappedHeaders: string[];
}

export interface WorkbookParsePreview {
  fileName: string;
  sheets: SheetInspectionSummary[];
  cvTrackerRows: Array<ParsedImportRow<Partial<CVTrackerBaseFields>>>;
  underprocessRows: Array<ParsedImportRow<Partial<CandidateBaseFields>>>;
  newlyJoinedRows: Array<ParsedImportRow<Partial<CandidateBaseFields> & { outstandingDocs?: string }>>;
  closedRows: Array<ParsedImportRow<Partial<CandidateBaseFields> & { closureReason?: string }>>;
  criticalPositionRows: Array<
    ParsedImportRow<Omit<CriticalPositionRecord, 'id' | 'createdBy' | 'updatedBy' | 'createdAt' | 'updatedAt'>>
  >;
  masterDataRows: Array<{ category: MasterDataCategory; value: string; sheetName: string }>;
}

function normalizeHeader(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function formatExcelCellDate(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === 'number' && value > 20000 && value < 90000) {
    // Excel serial date
    const parsed = XLSX.SSF.parse_date_code(value);
    if (parsed) {
      const y = String(parsed.y).padStart(4, '0');
      const m = String(parsed.m).padStart(2, '0');
      const d = String(parsed.d).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }
  const str = String(value).trim();
  if (!str) return '';
  const asDate = new Date(str);
  if (!Number.isNaN(asDate.getTime()) && /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/.test(str)) {
    return asDate.toISOString().slice(0, 10);
  }
  return str.slice(0, 40);
}

function formatExcelString(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return String(value).trim();
}

function formatExcelNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value);
  const cleaned = String(value ?? '').replace(/[^0-9.-]/g, '');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? Math.round(parsed) : 0;
}

const CANDIDATE_HEADER_MAP: Array<{ match: string[]; field: keyof CandidateBaseFields; isDate?: boolean; isNumber?: boolean }> = [
  { match: ['sr no', 'sr', 's no', 'serial no'], field: 'srNo', isNumber: true },
  { match: ['name', 'candidate name', 'employee name', 'full name'], field: 'name' },
  { match: ['nationality'], field: 'nationality' },
  { match: ['discipline'], field: 'discipline' },
  { match: ['department', 'dept'], field: 'department' },
  { match: ['position applied', 'position disc', 'position', 'position description', 'job title'], field: 'positionDisc' },
  { match: ['salt', 'salt no', 'salt number'], field: 'salt' },
  { match: ['current location', 'location'], field: 'currentLocation' },
  { match: ['source', 'recruitment source'], field: 'source' },
  { match: ['process method', 'processing method'], field: 'processMethod' },
  { match: ['processing agent', 'agent'], field: 'processingAgent' },
  { match: ['interview result sent to the candidate sraco', 'interview result sent', 'interview result sent date'], field: 'interviewResultSentDate', isDate: true },
  { match: ['no of days passed', 'days passed'], field: 'daysPassed', isNumber: true },
  { match: ['bi status'], field: 'biStatus' },
  { match: ['bi date paid'], field: 'biDatePaid', isDate: true },
  { match: ['medical test date'], field: 'medicalTestDate', isDate: true },
  { match: ['medical status'], field: 'medicalStatus' },
  { match: ['medical result'], field: 'medicalResult' },
  { match: ['job offer attestation'], field: 'jobOfferAttestation' },
  { match: ['degree diploma attestation apostille', 'degree attestation', 'diploma attestation', 'apostille'], field: 'degreeAttestation' },
  { match: ['biometric'], field: 'biometric' },
  { match: ['biometric date'], field: 'biometricDate', isDate: true },
  { match: ['biometric done'], field: 'biometricDone' },
  { match: ['skill test'], field: 'skillTest' },
  { match: ['passport submitted to saudi consulate', 'passport submitted'], field: 'passportSubmittedConsulate' },
  { match: ['visa status'], field: 'visaStatus' },
  { match: ['visa stamped date'], field: 'visaStampedDate', isDate: true },
  { match: ['oec clearance'], field: 'oecClearance' },
  { match: ['immigration clearance'], field: 'immigrationClearance' },
  { match: ['passport dispatch to candidate', 'passport dispatch', 'passport dispatch date'], field: 'passportDispatchDate', isDate: true },
  { match: ['ticket status', 'ticket issued', 'ticket'], field: 'ticketStatus' },
  { match: ['tentative date of travel', 'tentative travel date', 'travel date', 'eta'], field: 'tentativeTravelDate', isDate: true },
  { match: ['final remarks', 'remarks'], field: 'finalRemarks' },
  { match: ['e learning sent date', 'elearning sent date'], field: 'eLearningSentDate', isDate: true },
  { match: ['e learning done', 'elearning done'], field: 'eLearningDone' },
  { match: ['joined date', 'joining date'], field: 'joinedDate', isDate: true },
  { match: ['driving license'], field: 'drivingLicense' },
  { match: ['project proposed', 'project'], field: 'projectProposed' },
  { match: ['final status'], field: 'finalStatus' },
  { match: ['status'], field: 'status' },
];

const CRITICAL_POSITION_HEADER_MAP: Array<{
  match: string[];
  field: keyof Omit<CriticalPositionRecord, 'id' | 'createdBy' | 'updatedBy' | 'createdAt' | 'updatedAt' | 'allowNegativeBalance'>;
  isNumber?: boolean;
}> = [
  { match: ['sr no', 'sr', 's no'], field: 'srNo', isNumber: true },
  { match: ['position', 'position disc', 'job title'], field: 'position' },
  { match: ['department', 'dept'], field: 'department' },
  { match: ['project', 'project name'], field: 'project' },
  { match: ['required process', 'process'], field: 'requiredProcess' },
  { match: ['required', 'req'], field: 'required', isNumber: true },
  { match: ['balance', 'bal', 'remaining'], field: 'balance', isNumber: true },
  { match: ['cv develop'], field: 'cvDevelop', isNumber: true },
  { match: ['cv suitable'], field: 'cvSuitable', isNumber: true },
  { match: ['cv pending'], field: 'cvPending', isNumber: true },
  { match: ['cv shortlisted'], field: 'cvShortlisted', isNumber: true },
  { match: ['pending for interview'], field: 'pendingForInterview', isNumber: true },
  { match: ['cv rejected'], field: 'cvRejected', isNumber: true },
  { match: ['start hiring'], field: 'startHiring', isNumber: true },
  { match: ['for client interview'], field: 'forClientInterview', isNumber: true },
  { match: ['pending for interview by client'], field: 'pendingForInterviewByClient', isNumber: true },
  { match: ['rejected'], field: 'rejected', isNumber: true },
  { match: ['recommended to hire'], field: 'recommendedToHire', isNumber: true },
  { match: ['under hiring'], field: 'underHiring', isNumber: true },
  { match: ['arrived joined', 'arrived', 'joined'], field: 'arrivedJoined', isNumber: true },
  { match: ['dropped backout', 'dropped', 'backout'], field: 'droppedBackout', isNumber: true },
  { match: ['status'], field: 'status' },
];

const DROPDOWN_COLUMN_TO_CATEGORY: Array<{ match: string[]; category: MasterDataCategory }> = [
  { match: ['department', 'departments'], category: 'departments' },
  { match: ['position', 'positions', 'position disc'], category: 'positions' },
  { match: ['discipline', 'disciplines'], category: 'disciplines' },
  { match: ['nationality', 'nationalities'], category: 'nationalities' },
  { match: ['source', 'sources', 'recruitment source'], category: 'sources' },
  { match: ['process method', 'processing method'], category: 'process_methods' },
  { match: ['processing agent', 'agent', 'agents'], category: 'processing_agents' },
  { match: ['bi status'], category: 'bi_status' },
  { match: ['medical status'], category: 'medical_status' },
  { match: ['medical result'], category: 'medical_result' },
  { match: ['job offer attestation'], category: 'job_offer_attestation' },
  { match: ['apostille', 'degree attestation', 'degree diploma attestation'], category: 'apostille_status' },
  { match: ['biometric', 'biometric status'], category: 'biometric_status' },
  { match: ['skill test'], category: 'skill_test' },
  { match: ['visa status'], category: 'visa_status' },
  { match: ['oec clearance', 'oec'], category: 'oec_clearance' },
  { match: ['immigration clearance', 'immigration'], category: 'immigration_clearance' },
  { match: ['e learning', 'elearning'], category: 'elearning_status' },
  { match: ['driving license'], category: 'driving_license' },
  { match: ['final status'], category: 'final_status' },
  { match: ['project', 'projects', 'project proposed'], category: 'projects' },
  { match: ['position status', 'critical status'], category: 'critical_position_status' },
];

const CV_TRACKER_HEADER_MAP: Array<{
  match: string[];
  field: keyof CVTrackerBaseFields;
  isDate?: boolean;
  isNumber?: boolean;
}> = [
  { match: ['sr no', 'sr', 's no', 'serial no'], field: 'srNo', isNumber: true },
  { match: ['submission date'], field: 'submissionDate', isDate: true },
  { match: ['salt number', 'salt no', 'salt'], field: 'saltNumber' },
  { match: ['candidate name', 'name', 'full name'], field: 'candidateName' },
  { match: ['position applied', 'position'], field: 'positionApplied' },
  { match: ['position level', 'level'], field: 'positionLevel' },
  { match: ['departments', 'department', 'dept'], field: 'departments' },
  { match: ['priority'], field: 'priority' },
  { match: ['nationality'], field: 'nationality' },
  { match: ['age'], field: 'age' },
  { match: ['total years experience', 'total experience', 'years of experience', 'years experience', 'experience'], field: 'totalYearsExperience' },
  { match: ['education', 'highest education', 'qualification', 'degree'], field: 'education' },
  { match: ['email', 'email address'], field: 'email' },
  { match: ['contact number', 'contact no', 'phone', 'mobile'], field: 'contactNumber' },
  { match: ['driver license', 'driving license'], field: 'driverLicense' },
  { match: ['recruiter'], field: 'recruiter' },
  { match: ['source agent', 'source', 'agent'], field: 'sourceAgent' },
  { match: ['recruitment cv review result'], field: 'recruitmentCvReviewResult' },
  { match: ['coordinator'], field: 'coordinator' },
  { match: ['recruitment cv review remarks'], field: 'recruitmentCvReviewRemarks' },
  { match: ['offer acceptance'], field: 'offerAcceptance' },
  { match: ['status of hiring process'], field: 'statusOfHiringProcess' },
  { match: ['eta'], field: 'eta' },
  { match: ['recruitment interview result send cv to'], field: 'recruitmentInterviewSendCvTo' },
  { match: ['recruitment interview result'], field: 'recruitmentInterviewResult' },
  { match: ['recruitment interview remarks'], field: 'recruitmentInterviewRemarks' },
  { match: ['department evaluation result'], field: 'departmentEvaluationResult' },
  { match: ['department shortlisting date'], field: 'departmentShortlistingDate', isDate: true },
  { match: ['dept interview date'], field: 'deptInterviewDate', isDate: true },
  { match: ['time start'], field: 'timeStart' },
  { match: ['time end'], field: 'timeEnd' },
  { match: ['interview status dept'], field: 'interviewStatusDept' },
  { match: ['interview result date dept'], field: 'interviewResultDateDept', isDate: true },
  { match: ['interview scheduled date'], field: 'interviewScheduledDate', isDate: true },
  { match: ['interview status client'], field: 'interviewStatusClient' },
  { match: ['interview feedback date'], field: 'interviewFeedbackDate', isDate: true },
  { match: ['candidate result provided date'], field: 'candidateResultProvidedDate', isDate: true },
  { match: ['job offer issued date'], field: 'jobOfferIssuedDate', isDate: true },
  { match: ['offer status'], field: 'offerStatus' },
  { match: ['offer feedback'], field: 'offerFeedback' },
  { match: ['proceed to mobilization'], field: 'proceedToMobilization' },
  { match: ['processing agent'], field: 'processingAgent' },
  { match: ['process date'], field: 'processDate', isDate: true },
  { match: ['candidate final status'], field: 'candidateFinalStatus' },
  { match: ['date', 'final status date'], field: 'finalStatusDate', isDate: true },
  { match: ['basic salary'], field: 'basicSalary' },
  { match: ['housing'], field: 'housing' },
  { match: ['transportation'], field: 'transportation' },
  { match: ['food'], field: 'food' },
  { match: ['other allowance'], field: 'otherAllowance' },
];

function classifySheetName(name: string): RecognizedSheetModule {
  const n = normalizeHeader(name);
  if (n.includes('dropdown') || n.includes('helper') || n.includes('master')) return 'master_data';
  if (n.includes('cv tracker') || n === 'cv' || n.includes('cvtracker')) return 'cv_tracker';
  if (n.includes('underprocess') || n.includes('under process')) return 'underprocess';
  if (n.includes('newly joined') || n.includes('joined')) return 'newly_joined';
  if (n.includes('closed')) return 'closed_applicant';
  if (n.includes('critical')) return 'critical_position';
  if (n.includes('dashboard') || n.includes('control')) return 'dashboard_reference';
  return 'unknown';
}

function findHeaderRowIndex(rows: unknown[][]): number {
  let bestIndex = 0;
  let bestScore = -1;
  const maxScan = Math.min(rows.length, 12);
  for (let i = 0; i < maxScan; i++) {
    const row = rows[i] || [];
    const nonEmptyStrings = row.filter((c) => typeof c === 'string' && c.trim().length > 0).length;
    const hasKeyHeader = row.some((c) => {
      const h = normalizeHeader(String(c ?? ''));
      return h === 'name' || h === 'position' || h === 'department' || h === 'nationality' || h === 'sr no';
    });
    const score = nonEmptyStrings + (hasKeyHeader ? 10 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }
  return bestIndex;
}

function checkCandidateDuplicate(
  row: Partial<CandidateBaseFields>,
  existingList: Array<{ id: string; name: string; salt: string; positionDisc: string }>,
  rule: SystemSettings['duplicateMatchRule']
): { id: string; reason: string } | null {
  const name = (row.name || '').trim().toLowerCase();
  const salt = (row.salt || '').trim().toLowerCase();
  const pos = (row.positionDisc || '').trim().toLowerCase();

  for (const ex of existingList) {
    const exName = (ex.name || '').trim().toLowerCase();
    const exSalt = (ex.salt || '').trim().toLowerCase();
    const exPos = (ex.positionDisc || '').trim().toLowerCase();

    if (rule === 'salt_only' && salt && exSalt && salt === exSalt) {
      return { id: ex.id, reason: `Matches existing SALT (${ex.salt})` };
    }
    if (rule === 'name_and_salt') {
      if (salt && exSalt && salt === exSalt) {
        return { id: ex.id, reason: `Matches existing SALT (${ex.salt})` };
      }
      if (name && exName && name === exName && (!salt || !exSalt)) {
        return { id: ex.id, reason: `Matches existing candidate name (${ex.name})` };
      }
    }
    if (rule === 'name_and_position' && name && exName && name === exName && pos === exPos) {
      return { id: ex.id, reason: `Matches existing name & position (${ex.name})` };
    }
  }
  return null;
}

export async function parseExcelWorkbook(
  file: File,
  context: {
    existingCVTracker?: CVTrackerRecord[];
    existingCandidates: CandidateRecord[];
    existingNewlyJoined: NewlyJoinedRecord[];
    existingClosed: ClosedApplicantRecord[];
    existingCriticalPositions: CriticalPositionRecord[];
    existingMasterData: MasterDataItem[];
    settings: SystemSettings;
  }
): Promise<WorkbookParsePreview> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });

  const preview: WorkbookParsePreview = {
    fileName: file.name,
    sheets: [],
    cvTrackerRows: [],
    underprocessRows: [],
    newlyJoinedRows: [],
    closedRows: [],
    criticalPositionRows: [],
    masterDataRows: [],
  };

  const existingMasterSet = new Set(
    context.existingMasterData.map((m) => `${m.category}::${m.value.trim().toLowerCase()}`)
  );

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const module = classifySheetName(sheetName);
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });

    if (matrix.length === 0) {
      preview.sheets.push({
        sheetName,
        module,
        rowCount: 0,
        detectedHeaders: [],
        mappedCount: 0,
        unmappedHeaders: [],
      });
      continue;
    }

    const headerRowIdx = findHeaderRowIndex(matrix);
    const rawHeaders = (matrix[headerRowIdx] || []).map((h) => String(h ?? '').trim());
    const dataRows = matrix.slice(headerRowIdx + 1).filter((r) =>
      r.some((cell) => cell !== null && cell !== undefined && String(cell).trim() !== '')
    );

    if (module === 'cv_tracker') {
      const colMap = new Map<number, (typeof CV_TRACKER_HEADER_MAP)[number]>();
      const unmappedHeaders: string[] = [];

      rawHeaders.forEach((h, idx) => {
        if (!h) return;
        const norm = normalizeHeader(h);
        const found =
          CV_TRACKER_HEADER_MAP.find((entry) => entry.match.some((m) => norm === m)) ||
          CV_TRACKER_HEADER_MAP.find((entry) =>
            entry.match.some((m) => m.length >= 5 && norm.includes(m))
          );
        if (found) {
          colMap.set(idx, found);
        } else {
          unmappedHeaders.push(h);
        }
      });

      preview.sheets.push({
        sheetName,
        module,
        rowCount: dataRows.length,
        detectedHeaders: rawHeaders.filter(Boolean),
        mappedCount: colMap.size,
        unmappedHeaders,
      });

      const existingCVList = (context.existingCVTracker || []).map((r) => ({
        id: r.id,
        name: r.candidateName,
        salt: r.saltNumber,
        positionDisc: r.positionApplied,
      }));

      dataRows.forEach((cells, rIdx) => {
        const rec: Partial<CVTrackerBaseFields> = {};
        colMap.forEach((mapping, colIdx) => {
          const val = cells[colIdx];
          if (mapping.isDate) {
            (rec as Record<string, unknown>)[mapping.field] = formatExcelCellDate(val);
          } else if (mapping.isNumber) {
            (rec as Record<string, unknown>)[mapping.field] = formatExcelNumber(val);
          } else {
            (rec as Record<string, unknown>)[mapping.field] = formatExcelString(val);
          }
        });

        const errors: string[] = [];
        const warnings: string[] = [];
        if (!rec.candidateName) errors.push('Missing Candidate Name');

        const dup = checkCandidateDuplicate(
          {
            name: rec.candidateName || '',
            salt: rec.saltNumber || '',
            positionDisc: rec.positionApplied || '',
          },
          existingCVList,
          context.settings.duplicateMatchRule
        );

        preview.cvTrackerRows.push({
          rowNumber: headerRowIdx + rIdx + 2,
          data: rec,
          errors,
          warnings,
          duplicateOfId: dup?.id,
          duplicateReason: dup?.reason,
          overwriteApproved: false,
        });
      });
    } else if (module === 'underprocess' || module === 'newly_joined' || module === 'closed_applicant') {
      const colMap = new Map<number, (typeof CANDIDATE_HEADER_MAP)[number]>();
      const unmappedHeaders: string[] = [];

      rawHeaders.forEach((h, idx) => {
        if (!h) return;
        const norm = normalizeHeader(h);
        const found = CANDIDATE_HEADER_MAP.find((entry) =>
          entry.match.some((m) => norm === m || norm.includes(m))
        );
        if (found) {
          colMap.set(idx, found);
        } else {
          unmappedHeaders.push(h);
        }
      });

      preview.sheets.push({
        sheetName,
        module,
        rowCount: dataRows.length,
        detectedHeaders: rawHeaders.filter(Boolean),
        mappedCount: colMap.size,
        unmappedHeaders,
      });

      const targetExisting =
        module === 'underprocess'
          ? context.existingCandidates
          : module === 'newly_joined'
            ? context.existingNewlyJoined
            : context.existingClosed;

      dataRows.forEach((cells, rIdx) => {
        const record: Partial<CandidateBaseFields> = {};
        colMap.forEach((mapping, colIdx) => {
          const val = cells[colIdx];
          if (mapping.isDate) {
            (record as Record<string, unknown>)[mapping.field] = formatExcelCellDate(val);
          } else if (mapping.isNumber) {
            (record as Record<string, unknown>)[mapping.field] = formatExcelNumber(val);
          } else {
            (record as Record<string, unknown>)[mapping.field] = formatExcelString(val);
          }
        });

        const errors: string[] = [];
        const warnings: string[] = [];
        if (!record.name) errors.push('Missing Name');
        if (!record.department) {
          record.department = 'General';
          warnings.push('Department empty — defaulted to General');
        }

        const dup = checkCandidateDuplicate(record, targetExisting, context.settings.duplicateMatchRule);

        const parsedRow: ParsedImportRow<Partial<CandidateBaseFields>> = {
          rowNumber: headerRowIdx + rIdx + 2,
          data: record,
          errors,
          warnings,
          duplicateOfId: dup?.id,
          duplicateReason: dup?.reason,
          overwriteApproved: false,
        };

        if (module === 'underprocess') {
          preview.underprocessRows.push(parsedRow);
        } else if (module === 'newly_joined') {
          preview.newlyJoinedRows.push({
            ...parsedRow,
            data: { ...record, outstandingDocs: '' },
          });
        } else {
          preview.closedRows.push({
            ...parsedRow,
            data: {
              ...record,
              closureReason: record.finalStatus || record.finalRemarks || 'Closed Applicant',
            },
          });
        }
      });
    } else if (module === 'critical_position') {
      const colMap = new Map<number, (typeof CRITICAL_POSITION_HEADER_MAP)[number]>();
      const unmappedHeaders: string[] = [];

      rawHeaders.forEach((h, idx) => {
        if (!h) return;
        const norm = normalizeHeader(h);
        const found = CRITICAL_POSITION_HEADER_MAP.find((entry) =>
          entry.match.some((m) => norm === m)
        ) || CRITICAL_POSITION_HEADER_MAP.find((entry) =>
          entry.match.some((m) => m.length >= 5 && norm.includes(m))
        );
        if (found) {
          colMap.set(idx, found);
        } else {
          unmappedHeaders.push(h);
        }
      });

      preview.sheets.push({
        sheetName,
        module,
        rowCount: dataRows.length,
        detectedHeaders: rawHeaders.filter(Boolean),
        mappedCount: colMap.size,
        unmappedHeaders,
      });

      dataRows.forEach((cells, rIdx) => {
        const rec: Omit<
          CriticalPositionRecord,
          'id' | 'createdBy' | 'updatedBy' | 'createdAt' | 'updatedAt'
        > = {
          srNo: rIdx + 1,
          position: '',
          department: '',
          project: '',
          requiredProcess: '',
          required: 0,
          balance: 0,
          cvDevelop: 0,
          cvSuitable: 0,
          cvPending: 0,
          cvShortlisted: 0,
          pendingForInterview: 0,
          cvRejected: 0,
          startHiring: 0,
          forClientInterview: 0,
          pendingForInterviewByClient: 0,
          rejected: 0,
          recommendedToHire: 0,
          underHiring: 0,
          arrivedJoined: 0,
          droppedBackout: 0,
          status: 'Open',
          allowNegativeBalance: false,
          nationalityRequirement: '',
          yearsOfExperience: '',
          genderPreference: '',
          jobDescription: '',
          educationRequirement: '',
          trainingCertificates: '',
        };

        let explicitBalanceProvided = false;
        colMap.forEach((mapping, colIdx) => {
          const val = cells[colIdx];
          if (mapping.field === 'balance' && String(val ?? '').trim() !== '') {
            explicitBalanceProvided = true;
          }
          if (mapping.isNumber) {
            (rec as Record<string, unknown>)[mapping.field] = formatExcelNumber(val);
          } else {
            (rec as Record<string, unknown>)[mapping.field] = formatExcelString(val);
          }
        });

        const errors: string[] = [];
        const warnings: string[] = [];
        if (!rec.position) errors.push('Missing Position');
        if (!rec.department) {
          rec.department = 'General';
          warnings.push('Department empty — defaulted to General');
        }
        if (!explicitBalanceProvided) {
          rec.balance = calculatePositionBalance(rec, 'required_minus_joined_and_under_hiring');
        }
        if (rec.balance <= 0 && rec.status.trim().toLowerCase() !== 'cancelled') {
          rec.status = 'Closed';
        }
        if (rec.balance < 0) {
          warnings.push(`Negative balance (${rec.balance}) will be clamped to 0 unless authorized`);
        }

        const dup = context.existingCriticalPositions.find(
          (p) =>
            p.position.trim().toLowerCase() === rec.position.trim().toLowerCase() &&
            p.department.trim().toLowerCase() === rec.department.trim().toLowerCase() &&
            p.project.trim().toLowerCase() === rec.project.trim().toLowerCase()
        );

        preview.criticalPositionRows.push({
          rowNumber: headerRowIdx + rIdx + 2,
          data: rec,
          errors,
          warnings,
          duplicateOfId: dup?.id,
          duplicateReason: dup ? `Matches existing position (${dup.position} / ${dup.department})` : undefined,
          overwriteApproved: false,
        });
      });
    } else if (module === 'master_data') {
      const colToCat = new Map<number, MasterDataCategory>();
      const unmappedHeaders: string[] = [];
      rawHeaders.forEach((h, idx) => {
        if (!h) return;
        const norm = normalizeHeader(h);
        const found = DROPDOWN_COLUMN_TO_CATEGORY.find((c) =>
          c.match.some((m) => norm === m || norm.includes(m))
        );
        if (found) {
          colToCat.set(idx, found.category);
        } else {
          unmappedHeaders.push(h);
        }
      });

      const seenInWorkbook = new Set<string>();
      dataRows.forEach((cells) => {
        colToCat.forEach((category, idx) => {
          const val = formatExcelString(cells[idx]);
          if (!val) return;
          const key = `${category}::${val.toLowerCase()}`;
          if (!existingMasterSet.has(key) && !seenInWorkbook.has(key)) {
            seenInWorkbook.add(key);
            preview.masterDataRows.push({ category, value: val, sheetName });
          }
        });
      });

      preview.sheets.push({
        sheetName,
        module,
        rowCount: dataRows.length,
        detectedHeaders: rawHeaders.filter(Boolean),
        mappedCount: colToCat.size,
        unmappedHeaders,
      });
    } else {
      preview.sheets.push({
        sheetName,
        module,
        rowCount: dataRows.length,
        detectedHeaders: rawHeaders.filter(Boolean),
        mappedCount: 0,
        unmappedHeaders: [],
      });
    }
  }

  return preview;
}

// =========================================================================
// EXCEL EXPORT & TEMPLATE GENERATOR
// =========================================================================

function candidateToExcelRow(c: CandidateBaseFields, idx: number, extra?: Record<string, unknown>) {
  return {
    'Sr. No': c.srNo || idx + 1,
    Name: c.name,
    Nationality: c.nationality,
    Discipline: c.discipline,
    Department: c.department,
    'Position Disc': c.positionDisc,
    SALT: c.salt,
    'Current Location': c.currentLocation,
    Source: c.source,
    'Process Method': c.processMethod,
    'Processing Agent': c.processingAgent,
    'Interview Result Sent to the Candidate / SRACO': c.interviewResultSentDate,
    'No. of Days Passed': c.daysPassed,
    'BI Status': c.biStatus,
    'BI Date Paid': c.biDatePaid,
    'Medical Test Date': c.medicalTestDate,
    'Medical Status': c.medicalStatus,
    'Medical Result': c.medicalResult,
    'Job Offer Attestation': c.jobOfferAttestation,
    'Degree/Diploma Attestation / Apostille': c.degreeAttestation,
    Biometric: c.biometric,
    'Biometric Date': c.biometricDate,
    'Biometric Done': c.biometricDone,
    'Skill Test': c.skillTest,
    'Passport Submitted to Saudi Consulate': c.passportSubmittedConsulate,
    'Visa Status': c.visaStatus,
    'Visa Stamped Date': c.visaStampedDate,
    'OEC Clearance': c.oecClearance,
    'Immigration Clearance': c.immigrationClearance,
    'Passport Dispatch to Candidate': c.passportDispatchDate,
    'Ticket Status': c.ticketStatus,
    'Tentative Date of Travel': c.tentativeTravelDate,
    'Final Remarks': c.finalRemarks,
    'E-Learning Sent Date': c.eLearningSentDate,
    'E-Learning Done': c.eLearningDone,
    'Joined Date': c.joinedDate,
    'Driving License': c.drivingLicense,
    'Project Proposed': c.projectProposed,
    Status: c.status,
    'Final Status': c.finalStatus,
    ...extra,
  };
}

export function exportCandidatesToExcel(
  rows: CandidateBaseFields[],
  sheetName: string,
  fileName: string,
  extraMapper?: (row: CandidateBaseFields) => Record<string, unknown>
): void {
  const formatted = rows.map((r, i) => candidateToExcelRow(r, i, extraMapper ? extraMapper(r) : undefined));
  const ws = XLSX.utils.json_to_sheet(formatted);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, `${fileName}-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

function buildCriticalPositionsWorkbook(positions: CriticalPositionRecord[]): XLSX.WorkBook {
  const formatted = positions.map((p, i) => ({
    'Sr. No': p.srNo || i + 1,
    Position: p.position,
    Department: p.department,
    Project: p.project,
    'Required Process': p.requiredProcess,
    Required: p.required,
    Balance: p.balance,
    'CV Develop': p.cvDevelop,
    'CV Suitable': p.cvSuitable,
    'CV Pending': p.cvPending,
    'CV Shortlisted': p.cvShortlisted,
    'Pending for Interview': p.pendingForInterview,
    'CV Rejected': p.cvRejected,
    'Start Hiring': p.startHiring,
    'For Client Interview': p.forClientInterview,
    'Pending for Interview by Client': p.pendingForInterviewByClient,
    Rejected: p.rejected,
    'Recommended to Hire': p.recommendedToHire,
    'Under Hiring': p.underHiring,
    'Arrived/Joined': p.arrivedJoined,
    'Dropped/Backout': p.droppedBackout,
    Status: p.status,
  }));
  const ws = XLSX.utils.json_to_sheet(formatted);
  if (formatted.length > 0) {
    const keys = Object.keys(formatted[0]);
    ws['!cols'] = keys.map((key) => {
      const maxLen = formatted.reduce((max, row) => {
        const val = String((row as Record<string, unknown>)[key] ?? '');
        return Math.max(max, val.length);
      }, key.length);
      return { wch: Math.min(Math.max(maxLen + 3, 10), 48) };
    });
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Critical Position');
  return wb;
}

export function buildCriticalPositionsWorkbookBase64(
  positions: CriticalPositionRecord[]
): string {
  const wb = buildCriticalPositionsWorkbook(positions);
  return XLSX.write(wb, { bookType: 'xlsx', type: 'base64' }) as string;
}

export function exportCriticalPositionsToExcel(
  positions: CriticalPositionRecord[],
  fileName = 'critical-positions',
  exactFileName = false
): void {
  const wb = buildCriticalPositionsWorkbook(positions);
  const outputName = exactFileName
    ? fileName.endsWith('.xlsx')
      ? fileName
      : `${fileName}.xlsx`
    : `${fileName}-${new Date().toISOString().slice(0, 10)}.xlsx`;
  XLSX.writeFile(wb, outputName);
}

export function exportGenericReportToExcel(
  rows: Record<string, unknown>[],
  sheetName: string,
  fileName: string
): void {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, `${fileName}-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportCVTrackerToExcel(
  rows: CVTrackerBaseFields[],
  fileName = 'cv-tracker',
  lineupHistory?: CVLineupHistoryEntry[]
): void {
  const formatted = rows.map((r, i) => ({
    'SR No': r.srNo || i + 1,
    'Submission Date': r.submissionDate,
    'SALT Number': r.saltNumber,
    'Candidate Name': r.candidateName,
    'Position Applied': r.positionApplied,
    'Position Level': r.positionLevel,
    Departments: r.departments,
    Priority: r.priority,
    Nationality: r.nationality,
    Age: r.age,
    'Total Years Experience': r.totalYearsExperience,
    Education: r.education,
    Email: r.email,
    'Contact Number': r.contactNumber,
    'Driver License': r.driverLicense,
    Recruiter: r.recruiter,
    'Source/ Agent': r.sourceAgent,
    'Recruitment CV review result': r.recruitmentCvReviewResult,
    Coordinator: r.coordinator,
    'Recruitment CV Review Remarks': r.recruitmentCvReviewRemarks,
    'Offer acceptance': r.offerAcceptance,
    'Status of Hiring Process': r.statusOfHiringProcess,
    ETA: r.eta,
    'Recruitment interview result': r.recruitmentInterviewResult,
    'Recruitment Interview Result (send CV to ..)': r.recruitmentInterviewSendCvTo,
    'Recruitment Interview Remarks': r.recruitmentInterviewRemarks,
    'Department Evaluation Result': r.departmentEvaluationResult,
    'Department Shortlisting Date': r.departmentShortlistingDate,
    'Dept Interview Date': r.deptInterviewDate,
    'Time Start': r.timeStart,
    'Time End': r.timeEnd,
    'Interview Status (Dept)': r.interviewStatusDept,
    'Interview Result Date (Dept)': r.interviewResultDateDept,
    'Interview Scheduled Date': r.interviewScheduledDate,
    'Interview Status (Client)': r.interviewStatusClient,
    'Interview Feedback Date': r.interviewFeedbackDate,
    'Candidate Result Provided Date': r.candidateResultProvidedDate,
    'Job Offer Issued Date': r.jobOfferIssuedDate,
    'Offer Status': r.offerStatus,
    'Offer Feedback': r.offerFeedback,
    'Proceed to Mobilization': r.proceedToMobilization,
    'Processing Agent': r.processingAgent,
    'Process Date': r.processDate,
    'Candidate Final Status': r.candidateFinalStatus,
    Date: r.finalStatusDate,
    'Basic Salary': r.basicSalary,
    Housing: r.housing,
    Transportation: r.transportation,
    Food: r.food,
    'Other Allowance': r.otherAllowance,
  }));
  const ws = XLSX.utils.json_to_sheet(formatted);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'CV Tracker');

  if (lineupHistory && lineupHistory.length > 0) {
    const lineupRows = lineupHistory.map((h, idx) => ({
      '#': idx + 1,
      'Candidate Name': h.candidateName,
      'SALT Number': h.saltNumber,
      Department: h.department,
      'Client / Project': h.clientName,
      Position: h.positionApplied,
      'Lineup Date': h.lineupDate,
      Outcome: h.outcome,
      'Reason of Rejection': h.rejectionReason,
      Remarks: h.remarks,
      'Recorded By': h.linedUpByName,
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(lineupRows), 'Lineup History');
  }

  XLSX.writeFile(wb, `${fileName}-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportRecruitmentPlanToExcel(
  rows: RecruitmentPlanBaseFields[],
  fileName = 'recruitment-plan'
): void {
  const formatted = rows.map((r) => ({
    'Sr No': r.srNo,
    'SALT No.': r.saltNo,
    'Date Req. Raised': r.dateReqRaised,
    Department: r.department,
    'SALT Position': r.saltPosition,
    'Actual Position': r.actualPosition,
    'Contract No.': r.contractNo,
    Name: r.name,
    Status: r.status,
    'Joining Date': r.joiningDate,
    'Badge No.': r.badgeNo,
  }));
  const ws = XLSX.utils.json_to_sheet(formatted);
  if (formatted.length > 0) {
    const keys = Object.keys(formatted[0]);
    ws['!cols'] = keys.map((key) => {
      const maxLen = formatted.reduce((max, row) => {
        const val = String((row as Record<string, unknown>)[key] ?? '');
        return Math.max(max, val.length);
      }, key.length);
      return { wch: Math.min(Math.max(maxLen + 3, 12), 46) };
    });
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Recruitment Plan');
  XLSX.writeFile(wb, `${fileName}-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportMasterHREmployeesToExcel(
  rows: MasterHREmployeeBaseFields[],
  fileName = 'master-hr-all-employees'
): void {
  const formatted = rows.map((r) => ({
    'Sr.': r.srNo,
    Name: r.name,
    Department: r.department,
    Position: r.position,
    'Badge No.': r.badgeNo,
    Location: r.location,
    DOJ: r.doj,
    Nationality: r.nationality,
    'SALT Number': r.saltNumber,
    Agent: r.agent,
    Visa: r.visa,
    'Visa Number': r.visaNumber,
    Contractor: r.contractor,
    'Contractor Desc': r.contractorDesc,
    'Mobile Number': r.mobileNumber,
    'Candidate Country Number': r.countryNumber,
    'KSA Number': r.ksaNumber,
    Email: r.email,
    'Company Email': r.companyEmail,
    'Temporary Password': r.temporaryPassword,
    Manager: r.manager,
    'Cost Center': r.costCenter,
    'Manager Email': r.managerEmail,
    'Iqama Number': r.iqamaNumber,
    'Iqama Profession': r.iqamaProfession,
    'Iqama Expiry date': r.iqamaExpiryDate,
    Address: r.address,
    'Short Address': r.shortAddress,
    Remarks: r.remarks,
  }));
  const ws = XLSX.utils.json_to_sheet(formatted);
  if (formatted.length > 0) {
    const keys = Object.keys(formatted[0]);
    ws['!cols'] = keys.map((key) => ({
      wch: Math.min(Math.max(key.length + 4, 14), 38),
    }));
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'All Employees');
  XLSX.writeFile(wb, `${fileName}-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportMasterHRTempIdsToExcel(
  rows: MasterHRTempIdBaseFields[],
  fileName = 'master-hr-temporary-id'
): void {
  const formatted = rows.map((r) => ({
    'Sr.': r.srNo,
    Name: r.name,
    Department: r.department,
    Position: r.position,
    'Badge No.': r.badgeNo,
    Project: r.project,
    'DOJ/ARRIVAL DATE': r.dojArrivalDate,
    Nationality: r.nationality,
    Contractor: r.contractor,
    'Contact Number': r.contactNumber,
    Email: r.email,
    'Company Email': r.companyEmail,
    'Temporary Password': r.temporaryPassword,
    Manager: r.manager,
    'Cost Center': r.costCenter,
    'Manager Email': r.managerEmail,
  }));
  const ws = XLSX.utils.json_to_sheet(formatted);
  if (formatted.length > 0) {
    const keys = Object.keys(formatted[0]);
    ws['!cols'] = keys.map((key) => ({
      wch: Math.min(Math.max(key.length + 4, 14), 38),
    }));
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Temporary ID');
  XLSX.writeFile(wb, `${fileName}-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportDepartmentDirectoryToExcel(
  rows: DepartmentDirectoryBaseFields[],
  fileName = 'department-directory'
): void {
  const formatted = rows.map((r, idx) => ({
    'Sr.': r.srNo || String(idx + 1),
    Department: r.department,
    Role: r.role,
    Name: r.name,
    Email: r.email,
    Notes: r.notes,
  }));
  const ws = XLSX.utils.json_to_sheet(formatted);
  if (formatted.length > 0) {
    const keys = Object.keys(formatted[0]);
    ws['!cols'] = keys.map((key) => ({
      wch: Math.min(Math.max(key.length + 6, 14), 42),
    }));
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Department');
  XLSX.writeFile(wb, `${fileName}-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function downloadWorkbookTemplate(): void {
  const wb = XLSX.utils.book_new();
  const cvHeaders = [
    'SR No', 'Submission Date', 'SALT Number', 'Candidate Name', 'Position Applied',
    'Position Level', 'Departments', 'Priority', 'Nationality', 'Email', 'Contact Number',
    'Driver License', 'Recruiter', 'Source/ Agent', 'Recruitment CV review result', 'Coordinator',
    'Recruitment CV Review Remarks', 'Offer acceptance', 'Status of Hiring Process', 'ETA',
    'Recruitment interview result', 'Recruitment Interview Result  (send CV to ..)',
    'Recruitment Interview Remarks', 'Department Evaluation Result', 'Department Shortlisting Date',
    'Dept Interview Date', 'Time Start', 'Time End', 'Interview Status (Dept)',
    'Interview Result Date (Dept)', 'Interview Scheduled Date', 'Interview Status (Client)',
    'Interview Feedback Date', 'Candidate Result Provided Date', 'Job Offer Issued Date',
    'Offer Status', 'Offer Feedback', 'Proceed to Mobilization', 'Processing Agent', 'Process Date',
    'Candidate Final Status', 'Date', 'Basic Salary', 'Housing', 'Transportation', 'Food',
    'Other Allowance',
  ];
  const candHeaders = Object.keys(candidateToExcelRow({
    srNo: 1, name: '', nationality: '', discipline: '', department: '', positionDisc: '',
    salt: '', currentLocation: '', source: '', processMethod: '', processingAgent: '',
    interviewResultSentDate: '', daysPassed: 0, biStatus: '', biDatePaid: '',
    medicalTestDate: '', medicalStatus: '', medicalResult: '', jobOfferAttestation: '',
    degreeAttestation: '', biometric: '', biometricDate: '', biometricDone: '',
    skillTest: '', passportSubmittedConsulate: '', visaStatus: '', visaStampedDate: '',
    oecClearance: '', immigrationClearance: '', passportDispatchDate: '',
    ticketStatus: '', tentativeTravelDate: '', finalRemarks: '', eLearningSentDate: '', eLearningDone: '',
    joinedDate: '', drivingLicense: '', projectProposed: '', currentStage: '',
    status: '', finalStatus: '', criticalPositionId: '',
  }, 0));

  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([cvHeaders]), 'CV Tracker');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([candHeaders]), 'Underprocess');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([candHeaders]), 'Newly Joined');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([candHeaders]), 'Closed Applicant');
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([[
      'Sr. No', 'Position', 'Department', 'Project', 'Required Process', 'Required', 'Balance',
      'CV Develop', 'CV Suitable', 'CV Pending', 'CV Shortlisted', 'Pending for Interview',
      'CV Rejected', 'Start Hiring', 'For Client Interview', 'Pending for Interview by Client',
      'Rejected', 'Recommended to Hire', 'Under Hiring', 'Arrived/Joined', 'Dropped/Backout', 'Status',
    ]]),
    'Critical Position'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([[
      'Departments', 'Positions', 'Disciplines', 'Nationalities', 'Sources', 'Process Method',
      'Processing Agent', 'BI Status', 'Medical Status', 'Medical Result', 'Visa Status',
      'Apostille', 'Biometric Status', 'E-Learning', 'Final Status', 'Projects',
    ]]),
    '_CV_Dropdown_Data'
  );
  XLSX.writeFile(wb, 'Mobilization-Import-Template.xlsx');
}
