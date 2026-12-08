import type {
  CandidateRecord,
  ClosedApplicantRecord,
  CVTrackerRecord,
  MasterHREmployeeRecord,
  NewlyJoinedRecord,
  RecruitmentPlanBaseFields,
} from '../types/mobilization';

export interface SaltValidationPool {
  cvTracker: CVTrackerRecord[];
  candidates: CandidateRecord[];
  newlyJoined: NewlyJoinedRecord[];
  closedApplicants: ClosedApplicantRecord[];
  masterHrEmployees: MasterHREmployeeRecord[];
}

export type SaltValidationTarget =
  | {
      kind: 'cv_tracker';
      id?: string;
      mobilizedCandidateId?: string;
    }
  | {
      kind: 'candidate';
      id?: string;
    }
  | {
      kind: 'master_hr';
      id?: string;
      name?: string;
    };

export interface SaltConflictInfo {
  saltNumber: string;
  moduleLabel: string;
  ownerName: string;
  recordId: string;
}

export function normalizeCandidateMatchName(value: string | undefined | null): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function buildAssignedSaltByNameMap(
  planRows: RecruitmentPlanBaseFields[]
): Map<string, string> {
  const map = new Map<string, string>();
  const sorted = [...planRows].sort((a, b) => a.rowOrder - b.rowOrder);
  let curSaltNo = '';

  for (const row of sorted) {
    const rawSalt = String(row.saltNo ?? '').trim();
    if (rawSalt) {
      curSaltNo = rawSalt;
    }
    const effectiveSalt = rawSalt || curSaltNo;
    if (!effectiveSalt) continue;

    const statusLower = String(row.status ?? '').trim().toLowerCase();
    if (statusLower.includes('removed') || statusLower.includes('cancelled')) {
      continue;
    }

    const normName = normalizeCandidateMatchName(row.name);
    if (!normName) continue;

    map.set(normName, effectiveSalt);
  }

  return map;
}

export function resolveAssignedSaltForName(
  name: string | undefined | null,
  saltMap: Map<string, string>
): string {
  const norm = normalizeCandidateMatchName(name);
  if (!norm) return '';
  return saltMap.get(norm) ?? '';
}

export function normalizeSaltNumber(value: string | undefined | null): string {
  const trimmed = String(value ?? '').trim().toLowerCase();
  if (!trimmed || trimmed === '-' || trimmed === 'n/a' || trimmed === 'na' || trimmed === 'none') {
    return '';
  }
  return trimmed;
}

export function findSaltNumberConflict(
  saltValue: string | undefined | null,
  pool: SaltValidationPool,
  target: SaltValidationTarget
): SaltConflictInfo | null {
  const needle = normalizeSaltNumber(saltValue);
  if (!needle) return null;

  const targetCandidateId =
    target.kind === 'candidate'
      ? target.id || ''
      : target.kind === 'cv_tracker'
        ? target.mobilizedCandidateId || ''
        : '';

  const targetMasterHrName =
    target.kind === 'master_hr' ? (target.name || '').trim().toLowerCase() : '';

  for (const cv of pool.cvTracker) {
    if (target.kind === 'cv_tracker' && target.id && cv.id === target.id) continue;
    if (target.kind === 'candidate' && target.id && cv.mobilizedCandidateId === target.id) continue;
    if (normalizeSaltNumber(cv.saltNumber) === needle) {
      if (
        target.kind === 'master_hr' &&
        targetMasterHrName &&
        cv.candidateName.trim().toLowerCase() === targetMasterHrName &&
        Boolean(cv.mobilizedCandidateId)
      ) {
        continue;
      }
      return {
        saltNumber: cv.saltNumber.trim(),
        moduleLabel: 'CV Tracker',
        ownerName: cv.candidateName || `SR #${cv.srNo || '—'}`,
        recordId: cv.id,
      };
    }
  }

  for (const cand of pool.candidates) {
    if (targetCandidateId && cand.id === targetCandidateId) continue;
    if (normalizeSaltNumber(cand.salt) === needle) {
      if (
        target.kind === 'master_hr' &&
        cand.recordStatus === 'Transferred' &&
        targetMasterHrName &&
        cand.name.trim().toLowerCase() === targetMasterHrName
      ) {
        continue;
      }
      return {
        saltNumber: cand.salt.trim(),
        moduleLabel: cand.recordStatus === 'Closed' ? 'Closed Candidate' : 'Underprocess',
        ownerName: cand.name || `SR #${cand.srNo || '—'}`,
        recordId: cand.id,
      };
    }
  }

  for (const nj of pool.newlyJoined) {
    if (
      targetCandidateId &&
      (nj.id === targetCandidateId || nj.sourceCandidateId === targetCandidateId)
    ) {
      continue;
    }
    if (normalizeSaltNumber(nj.salt) === needle) {
      if (
        target.kind === 'master_hr' &&
        targetMasterHrName &&
        nj.name.trim().toLowerCase() === targetMasterHrName
      ) {
        continue;
      }
      return {
        saltNumber: nj.salt.trim(),
        moduleLabel: 'Newly Joined',
        ownerName: nj.name || `SR #${nj.srNo || '—'}`,
        recordId: nj.id,
      };
    }
  }

  for (const cl of pool.closedApplicants) {
    if (
      targetCandidateId &&
      (cl.id === targetCandidateId || cl.sourceCandidateId === targetCandidateId)
    ) {
      continue;
    }
    if (normalizeSaltNumber(cl.salt) === needle) {
      return {
        saltNumber: cl.salt.trim(),
        moduleLabel: 'Closed Applicant',
        ownerName: cl.name || `SR #${cl.srNo || '—'}`,
        recordId: cl.id,
      };
    }
  }

  for (const emp of pool.masterHrEmployees) {
    if (target.kind === 'master_hr' && target.id && emp.id === target.id) continue;
    if (normalizeSaltNumber(emp.saltNumber) === needle) {
      return {
        saltNumber: emp.saltNumber.trim(),
        moduleLabel: 'Master HR Record',
        ownerName: emp.name || emp.badgeNo || `Sr. ${emp.srNo || emp.rowOrder}`,
        recordId: emp.id,
      };
    }
  }

  return null;
}

export function formatSaltConflictMessage(conflict: SaltConflictInfo): string {
  return `SALT Number "${conflict.saltNumber}" is already used by ${conflict.ownerName} in ${conflict.moduleLabel}. Please enter a unique SALT Number before saving.`;
}
