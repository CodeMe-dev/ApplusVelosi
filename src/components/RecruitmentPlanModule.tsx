import { Fragment, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudUpload,
  Download,
  FileSpreadsheet,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import { RECRUITMENT_PLAN_SEED_ROWS } from '../data/recruitmentPlanSeed';
import { formatFriendlyFirestoreError } from '../firebase';
import { exportRecruitmentPlanToExcel } from '../services/excelService';
import {
  STANDARD_MASTER_DATA_CATALOG,
  createRecruitmentPlanSaltSlots,
  deleteRecruitmentPlanRecord,
  seedRecruitmentPlanBaseline,
  updateRecruitmentPlanRecord,
} from '../services/firestoreService';
import {
  EMPTY_RECRUITMENT_PLAN_FIELDS,
  RECRUITMENT_PLAN_STATUS_OPTIONS,
  type RecruitmentPlanBaseFields,
  type RecruitmentPlanRecord,
} from '../types/mobilization';
import {
  capitalizeUserTextOnCommit,
  matchesDepartmentScope,
  mergeUniqueDropdownOptions,
} from '../utils/textFormat';
import { SmartDroplistControl } from './SmartDroplistControl';

interface RecruitmentPlanModuleProps {
  initialSelectedId?: string | null;
  onClearInitialSelection?: () => void;
}

interface EnrichedPlanRow {
  record: RecruitmentPlanRecord;
  effectiveSrNo: string;
  effectiveSaltNo: string;
  effectiveDateReqRaised: string;
  effectiveSaltPosition: string;
  effectiveDept: string;
  isGroupStart: boolean;
}

interface SaltRequisitionGroup {
  groupKey: string;
  srNo: string;
  saltNo: string;
  dateReqRaised: string;
  department: string;
  saltPosition: string;
  extraPositionCount: number;
  slots: EnrichedPlanRow[];
  totalSlots: number;
  joined: number;
  underprocess: number;
  balance: number;
  removed: number;
}

function normalizeBaseSaltNo(raw: string): string {
  return raw
    .trim()
    .replace(/\s*-\s*\d+\s*\/\s*\d+\s*$/, '')
    .trim();
}

function getStatusBadgeClass(status: string): string {
  const s = status.trim().toLowerCase();
  if (s === 'joined') {
    return 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]';
  }
  if (s === 'underprocess') {
    return 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]';
  }
  if (s.includes('removed')) {
    return 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]';
  }
  return 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]';
}

function getTodayDateInputValue(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function RecruitmentPlanModule({
  initialSelectedId,
  onClearInitialSelection,
}: RecruitmentPlanModuleProps) {
  const {
    recruitmentPlan,
    departmentDirectory,
    cvTracker,
    candidates,
    newlyJoined,
    masterHrEmployees,
    profile,
    permissions,
    getDropdownOptions,
    notify,
  } = useAppData();

  const userDept = (profile?.department || '').trim();
  const isDepartmentOnlyUser =
    userDept &&
    userDept.toLowerCase() !== 'recruitment' &&
    profile?.role !== 'Super Admin';
  const canEditSlotRow = Boolean(permissions.canEditCandidate && !isDepartmentOnlyUser);
  const canDeleteSlotRow = Boolean(permissions.canDeleteRecords && !isDepartmentOnlyUser);
  const showSlotActionsColumn = canEditSlotRow || canDeleteSlotRow;

  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState(() => (isDepartmentOnlyUser ? userDept : ''));
  const [statusFilter, setStatusFilter] = useState('');
  const [pageSize, setPageSize] = useState<number>(100);
  const [page, setPage] = useState(1);
  const [expandedGroupKey, setExpandedGroupKey] = useState<string | null>(null);

  const [syncingBaseline, setSyncingBaseline] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<RecruitmentPlanRecord | null>(null);
  const [formState, setFormState] = useState<RecruitmentPlanBaseFields>(
    EMPTY_RECRUITMENT_PLAN_FIELDS
  );
  const [slotCount, setSlotCount] = useState<number>(1);
  const [saltPosSuggestOpen, setSaltPosSuggestOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<RecruitmentPlanRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const isUsingBaseline = recruitmentPlan.length === 0;

  const activeRows: RecruitmentPlanRecord[] = useMemo(() => {
    if (recruitmentPlan.length > 0) {
      return [...recruitmentPlan].sort((a, b) => a.rowOrder - b.rowOrder);
    }
    return RECRUITMENT_PLAN_SEED_ROWS.map((row) => ({
      ...row,
      id: `rp_${String(row.rowOrder).padStart(4, '0')}`,
      createdBy: profile?.uid || 'baseline',
      updatedBy: profile?.uid || 'baseline',
      createdAt: '',
      updatedAt: '',
    }));
  }, [recruitmentPlan, profile?.uid]);

  // Enrich rows with inherited Sr No / SALT No. / Date Req. Raised / SALT Position for accurate filtering & grouping
  const enrichedRows: EnrichedPlanRow[] = useMemo(() => {
    let curSrNo = '';
    let curSaltNo = '';
    let curDateReq = '';
    let curSaltPos = '';
    let curDept = '';
    let prevGroupKey = '';

    return activeRows.map((record, idx) => {
      const rawSr = record.srNo.trim();
      const rawSalt = record.saltNo.trim();
      const rawDept = record.department.trim();
      if (rawSr) curSrNo = rawSr;
      if (rawSalt) {
        curSaltNo = rawSalt;
        curDateReq = record.dateReqRaised.trim();
        curSaltPos = record.saltPosition.trim();
      } else {
        if (record.dateReqRaised.trim() !== '') curDateReq = record.dateReqRaised.trim();
        if (record.saltPosition.trim() !== '') curSaltPos = record.saltPosition.trim();
      }
      if (rawDept) curDept = rawDept;

      const effectiveSrNo = rawSr || curSrNo;
      const effectiveSaltNo = rawSalt || curSaltNo;
      const effectiveDept = rawDept || curDept;
      const groupKey = `${effectiveSrNo}::${effectiveSaltNo}`;
      const isGroupStart = idx === 0 || groupKey !== prevGroupKey;
      prevGroupKey = groupKey;

      return {
        record,
        effectiveSrNo,
        effectiveSaltNo,
        effectiveDateReqRaised: record.dateReqRaised.trim() || curDateReq,
        effectiveSaltPosition: record.saltPosition.trim() || curSaltPos,
        effectiveDept,
        isGroupStart,
      };
    });
  }, [activeRows]);

  // Handle cross-module quick select from global search
  useEffect(() => {
    if (!initialSelectedId) return;
    const matchIndex = enrichedRows.findIndex((item) => item.record.id === initialSelectedId);
    if (matchIndex >= 0) {
      const matchedItem = enrichedRows[matchIndex];
      if (canEditSlotRow) {
        openEditModal(matchedItem.record);
      } else {
        const salt = matchedItem.effectiveSaltNo.trim();
        const sr = matchedItem.effectiveSrNo.trim();
        const groupKey = !salt && !sr ? `row_${matchIndex}` : `${sr.toLowerCase()}::${salt.toLowerCase()}`;
        setExpandedGroupKey(groupKey);
      }
    }
    onClearInitialSelection?.();
  }, [initialSelectedId, enrichedRows, canEditSlotRow, onClearInitialSelection]);

  const departmentOptions = useMemo(() => {
    const dirRows =
      departmentDirectory.length > 0 ? departmentDirectory : DEPARTMENT_DIRECTORY_SEED;
    return mergeUniqueDropdownOptions(
      enrichedRows.map((r) => r.effectiveDept),
      dirRows.map((d) => d.department)
    );
  }, [enrichedRows, departmentDirectory]);

  const statusOptions = useMemo(
    () =>
      mergeUniqueDropdownOptions(
        [...RECRUITMENT_PLAN_STATUS_OPTIONS],
        activeRows.map((r) => r.status)
      ),
    [activeRows]
  );

  const saltPositionOptions = useMemo(
    () =>
      mergeUniqueDropdownOptions(
        getDropdownOptions('positions'),
        activeRows.map((r) => r.saltPosition),
        activeRows.map((r) => r.actualPosition),
        STANDARD_MASTER_DATA_CATALOG.positions
      ),
    [activeRows, getDropdownOptions]
  );

  const saltPositionSuggestions = useMemo(() => {
    const q = formState.saltPosition.trim().toLowerCase();
    if (!q) return [];
    const startsWith: string[] = [];
    const includes: string[] = [];
    for (const opt of saltPositionOptions) {
      const lower = opt.toLowerCase();
      if (lower === q) continue;
      if (lower.startsWith(q)) startsWith.push(opt);
      else if (lower.includes(q)) includes.push(opt);
    }
    return [...startsWith, ...includes].slice(0, 8);
  }, [formState.saltPosition, saltPositionOptions]);

  const actualPositionOptions = useMemo(
    () =>
      mergeUniqueDropdownOptions(
        getDropdownOptions('positions'),
        activeRows.map((r) => r.actualPosition),
        activeRows.map((r) => r.saltPosition),
        STANDARD_MASTER_DATA_CATALOG.positions
      ),
    [activeRows, getDropdownOptions]
  );

  const candidateNameSuggestions = useMemo(
    () =>
      mergeUniqueDropdownOptions(
        cvTracker.map((r) => r.candidateName),
        candidates.map((c) => c.name),
        newlyJoined.map((n) => n.name),
        masterHrEmployees.map((e) => e.name),
        activeRows.map((r) => r.name)
      ),
    [cvTracker, candidates, newlyJoined, masterHrEmployees, activeRows]
  );

  const departmentCounts = useMemo(() => {
    const map = new Map<
      string,
      { label: string; total: number; joined: number; underprocess: number; open: number }
    >();
    for (const { record: row, effectiveDept } of enrichedRows) {
      const label = effectiveDept.trim() || 'Unspecified';
      const key = label.toLowerCase();
      const entry = map.get(key) ?? { label, total: 0, joined: 0, underprocess: 0, open: 0 };
      entry.total += 1;
      const st = row.status.trim().toLowerCase();
      if (st === 'joined') entry.joined += 1;
      else if (st === 'underprocess') entry.underprocess += 1;
      else if (!st) entry.open += 1;
      map.set(key, entry);
    }
    return Array.from(map.values()).map(
      ({ label, total, joined, underprocess, open }): [
        string,
        { total: number; joined: number; underprocess: number; open: number },
      ] => [label, { total, joined, underprocess, open }]
    );
  }, [enrichedRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedRows.filter(({ record, effectiveSrNo, effectiveSaltNo, effectiveSaltPosition, effectiveDept }) => {
      if (isDepartmentOnlyUser && userDept) {
        if (!matchesDepartmentScope(effectiveDept, userDept)) return false;
      } else if (
        deptFilter &&
        (effectiveDept.trim() || 'Unspecified').toLowerCase() !== deptFilter.trim().toLowerCase()
      ) {
        return false;
      }
      if (statusFilter === '__OPEN__') {
        if (record.status.trim() !== '') return false;
      } else if (statusFilter) {
        const stNorm = record.status.trim().toLowerCase();
        const filterNorm = statusFilter.trim().toLowerCase();
        if (stNorm !== filterNorm) return false;
      }

      if (!q) return true;
      const haystack = [
        record.srNo,
        effectiveSrNo,
        record.saltNo,
        effectiveSaltNo,
        record.dateReqRaised,
        record.department,
        record.saltPosition,
        effectiveSaltPosition,
        record.actualPosition,
        record.contractNo,
        record.name,
        record.status,
        record.joiningDate,
        record.badgeNo,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [enrichedRows, search, deptFilter, statusFilter, isDepartmentOnlyUser, userDept]);

  const kpis = useMemo(() => {
    let joined = 0;
    let underprocess = 0;
    let removed = 0;
    let openSlots = 0;
    const uniqueSr = new Set<string>();
    const uniqueSalt = new Set<string>();

    for (const { record: row, effectiveSrNo, effectiveSaltNo } of filteredRows) {
      const st = row.status.trim().toLowerCase();
      if (st === 'joined') joined += 1;
      else if (st === 'underprocess') underprocess += 1;
      else if (st.includes('removed')) removed += 1;
      else openSlots += 1;

      if (effectiveSrNo.trim()) uniqueSr.add(effectiveSrNo.trim());
      if (effectiveSaltNo.trim()) uniqueSalt.add(effectiveSaltNo.trim());
    }

    const total = filteredRows.length;
    const fillRate = total > 0 ? Math.round((joined / total) * 100) : 0;

    return {
      total,
      joined,
      underprocess,
      removed,
      openSlots,
      srGroups: uniqueSr.size,
      saltCount: uniqueSalt.size,
      fillRate,
    };
  }, [filteredRows]);

  useEffect(() => {
    setPage(1);
    setExpandedGroupKey(null);
  }, [search, deptFilter, statusFilter, pageSize]);

  useEffect(() => {
    setExpandedGroupKey(null);
  }, [page]);

  // Group filtered slots into compact one-row-per-SALT requisition summaries
  const saltGroups: SaltRequisitionGroup[] = useMemo(() => {
    const map = new Map<string, SaltRequisitionGroup>();
    const positionSets = new Map<string, Set<string>>();

    filteredRows.forEach((row, idx) => {
      const salt = row.effectiveSaltNo.trim();
      const sr = row.effectiveSrNo.trim();
      const groupKey = !salt && !sr ? `row_${idx}` : `${sr.toLowerCase()}::${salt.toLowerCase()}`;

      const st = row.record.status.trim().toLowerCase();
      const isJoined = st === 'joined';
      const isUnderprocess = st === 'underprocess';
      const isRemoved = st.includes('removed');
      const isBalance = !isJoined && !isUnderprocess && !isRemoved;

      const existing = map.get(groupKey);
      const posVal = (row.record.saltPosition || row.effectiveSaltPosition).trim();

      if (!existing) {
        const posSet = new Set<string>();
        if (posVal) posSet.add(posVal.toLowerCase());
        positionSets.set(groupKey, posSet);

        map.set(groupKey, {
          groupKey,
          srNo: row.record.srNo || row.effectiveSrNo,
          saltNo: row.record.saltNo || row.effectiveSaltNo,
          dateReqRaised: row.record.dateReqRaised || row.effectiveDateReqRaised,
          department: row.record.department || row.effectiveDept,
          saltPosition: posVal,
          extraPositionCount: 0,
          slots: [row],
          totalSlots: 1,
          joined: isJoined ? 1 : 0,
          underprocess: isUnderprocess ? 1 : 0,
          balance: isBalance ? 1 : 0,
          removed: isRemoved ? 1 : 0,
        });
      } else {
        existing.slots.push(row);
        existing.totalSlots += 1;
        if (isJoined) existing.joined += 1;
        else if (isUnderprocess) existing.underprocess += 1;
        else if (isRemoved) existing.removed += 1;
        else existing.balance += 1;

        if (!existing.dateReqRaised && (row.record.dateReqRaised || row.effectiveDateReqRaised)) {
          existing.dateReqRaised = row.record.dateReqRaised || row.effectiveDateReqRaised;
        }
        if (!existing.department && (row.record.department || row.effectiveDept)) {
          existing.department = row.record.department || row.effectiveDept;
        }
        if (posVal) {
          const posSet = positionSets.get(groupKey)!;
          if (!existing.saltPosition) existing.saltPosition = posVal;
          posSet.add(posVal.toLowerCase());
          existing.extraPositionCount = Math.max(0, posSet.size - 1);
        }
      }
    });

    return Array.from(map.values());
  }, [filteredRows]);

  const totalPages = pageSize === 0 ? 1 : Math.max(1, Math.ceil(saltGroups.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedSaltGroups = useMemo(() => {
    if (pageSize === 0) return saltGroups;
    const start = (safePage - 1) * pageSize;
    return saltGroups.slice(start, start + pageSize);
  }, [saltGroups, safePage, pageSize]);

  function isGroupExpanded(group: SaltRequisitionGroup): boolean {
    return expandedGroupKey === group.groupKey;
  }

  function toggleGroup(group: SaltRequisitionGroup) {
    setExpandedGroupKey((prev) => (prev === group.groupKey ? null : group.groupKey));
  }

  function openAddModal() {
    const nextOrder =
      activeRows.reduce((max, r) => Math.max(max, r.rowOrder), 0) + 1;
    const maxSrNo = activeRows.reduce((max, r) => {
      const n = Number(r.srNo.trim());
      return Number.isFinite(n) && n > max ? n : max;
    }, 0);
    setEditingRecord(null);
    setFormState({
      ...EMPTY_RECRUITMENT_PLAN_FIELDS,
      rowOrder: nextOrder,
      srNo: String(maxSrNo + 1),
      dateReqRaised: getTodayDateInputValue(),
      department: isDepartmentOnlyUser && userDept ? userDept : deptFilter || departmentOptions[0] || '',
    });
    setSlotCount(1);
    setSaltPosSuggestOpen(false);
    setModalOpen(true);
  }

  function openEditModal(record: RecruitmentPlanRecord) {
    if (!canEditSlotRow) {
      notify('error', 'Editing SALT row information is restricted to Recruitment.');
      return;
    }
    setEditingRecord(record);
    setFormState({
      rowOrder: record.rowOrder,
      srNo: record.srNo,
      saltNo: record.saltNo,
      dateReqRaised: record.dateReqRaised,
      department: record.department,
      saltPosition: record.saltPosition,
      actualPosition: record.actualPosition,
      contractNo: record.contractNo,
      name: record.name,
      status: record.status,
      joiningDate: record.joiningDate,
      badgeNo: record.badgeNo,
      remarks: record.remarks || '',
    });
    setModalOpen(true);
  }

  async function handleSyncBaselineToCloud() {
    if (!profile) return;
    setSyncingBaseline(true);
    try {
      const count = await seedRecruitmentPlanBaseline(profile, RECRUITMENT_PLAN_SEED_ROWS);
      notify('success', `Saved ${count} Recruitment Plan rows to Cloud Firestore.`);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSyncingBaseline(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!profile) return;
    if (editingRecord && !canEditSlotRow) {
      notify('error', 'Editing SALT row information is restricted to Recruitment.');
      return;
    }
    if (!formState.department.trim()) {
      notify('error', 'Department is required.');
      return;
    }
    if (!editingRecord && !formState.saltNo.trim()) {
      notify('error', 'SALT Number is required.');
      return;
    }
    if (!editingRecord && !formState.saltPosition.trim()) {
      notify('error', 'SALT Position is required.');
      return;
    }

    setSaving(true);
    try {
      if (isUsingBaseline) {
        await seedRecruitmentPlanBaseline(profile, RECRUITMENT_PLAN_SEED_ROWS);
      }

      const effectiveDepartment =
        isDepartmentOnlyUser && userDept ? userDept : formState.department;

      const normalizedState: RecruitmentPlanBaseFields = {
        ...formState,
        department: capitalizeUserTextOnCommit(effectiveDepartment),
        saltPosition: capitalizeUserTextOnCommit(formState.saltPosition),
        actualPosition: capitalizeUserTextOnCommit(formState.actualPosition),
        name: capitalizeUserTextOnCommit(formState.name),
        status: capitalizeUserTextOnCommit(formState.status),
        remarks: capitalizeUserTextOnCommit(formState.remarks),
      };

      if (editingRecord) {
        await updateRecruitmentPlanRecord(profile, editingRecord, normalizedState);
        notify('success', 'Recruitment Plan row updated.');
      } else {
        const qty = Math.max(1, Math.min(100, Math.round(slotCount || 1)));
        const cleanSalt = normalizeBaseSaltNo(normalizedState.saltNo);
        const padTotal = String(qty).padStart(2, '0');
        const newSlots: Array<Partial<RecruitmentPlanBaseFields>> = Array.from(
          { length: qty },
          (_, idx) => ({
            rowOrder: normalizedState.rowOrder + idx,
            srNo: normalizedState.srNo.trim(),
            saltNo: cleanSalt,
            dateReqRaised: normalizedState.dateReqRaised.trim(),
            department: normalizedState.department,
            saltPosition: normalizedState.saltPosition,
            actualPosition: '',
            contractNo: `${cleanSalt}-${String(idx + 1).padStart(2, '0')}/${padTotal}`,
            name: '',
            status: '',
            joiningDate: '',
            badgeNo: '',
            remarks: '',
          })
        );
        await createRecruitmentPlanSaltSlots(profile, newSlots);
        notify(
          'success',
          `Added SALT ${cleanSalt} (${qty} slot${qty > 1 ? 's' : ''}) under Sr No ${normalizedState.srNo}.`
        );
      }
      setModalOpen(false);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!profile || !deleteTarget) return;
    if (!canDeleteSlotRow) {
      notify('error', 'Deleting SALT rows is restricted to Recruitment.');
      setDeleteTarget(null);
      return;
    }
    setDeleting(true);
    try {
      if (isUsingBaseline) {
        await seedRecruitmentPlanBaseline(profile, RECRUITMENT_PLAN_SEED_ROWS);
      }
      await deleteRecruitmentPlanRecord(profile, deleteTarget);
      notify('success', 'Recruitment Plan row deleted.');
      setDeleteTarget(null);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header & Primary Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="font-display text-xl font-bold text-[#111111]">
              SALT Status
            </h2>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold rounded-md border bg-white border-[#E3E3E3] text-[#475569]">
              <Briefcase className="w-3 h-3 text-[#FF6900]" />
              {kpis.srGroups} Requisitions · {kpis.total} Contract Slots
            </span>
          </div>
          <p className="text-xs text-[#64748B] mt-1">
            Master SALT requisition & contract allocation register tracking Joined, Underprocess, and open manpower slots by department.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isUsingBaseline && permissions.canCreateCandidate && (
            <button
              type="button"
              disabled={syncingBaseline}
              onClick={handleSyncBaselineToCloud}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE8D6] border border-[#FED7AA] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              {syncingBaseline ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CloudUpload className="w-3.5 h-3.5" />
              )}
              {syncingBaseline ? 'Saving 311 Rows...' : 'Save 311 Rows to Cloud'}
            </button>
          )}

          {permissions.canExportExcel && (
            <button
              type="button"
              onClick={() =>
                exportRecruitmentPlanToExcel(
                  filteredRows.map((item) => ({
                    ...item.record,
                    srNo: item.record.srNo || item.effectiveSrNo,
                    saltNo: item.record.saltNo || item.effectiveSaltNo,
                    dateReqRaised: item.record.dateReqRaised || item.effectiveDateReqRaised,
                    saltPosition: item.record.saltPosition || item.effectiveSaltPosition,
                  })),
                  'recruitment-plan'
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#323233] bg-white hover:bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#C84D00]" />
              Export Excel ({filteredRows.length})
            </button>
          )}

          {permissions.canCreateCandidate && (
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E05D00] rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add SALT
            </button>
          )}
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => setStatusFilter('')}
          className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
            statusFilter === ''
              ? 'bg-white border-[#FF6900] shadow-xs'
              : 'bg-white border-[#E3E3E3] hover:border-[#CBD5E1]'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span className="font-medium">Total Contract Slots</span>
            <Users className="w-4 h-4 text-[#2C2C31]" />
          </div>
          <p className="mt-1.5 font-display text-2xl font-bold text-[#111111] tabular-nums">
            {kpis.total}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">
            {kpis.fillRate}% mobilized overall
          </p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'Joined' ? '' : 'Joined')}
          className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
            statusFilter === 'Joined'
              ? 'bg-[#ECFDF5] border-[#10B981]'
              : 'bg-white border-[#E3E3E3] hover:border-[#A7F3D0]'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-[#065F46]">
            <span className="font-medium">Joined</span>
            <UserCheck className="w-4 h-4 text-[#059669]" />
          </div>
          <p className="mt-1.5 font-display text-2xl font-bold text-[#065F46] tabular-nums">
            {kpis.joined}
          </p>
          <p className="text-[11px] text-[#047857] mt-0.5">Active deployed headcount</p>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter(statusFilter === 'Underprocess' ? '' : 'Underprocess')
          }
          className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
            statusFilter === 'Underprocess'
              ? 'bg-[#FFFBEB] border-[#F59E0B]'
              : 'bg-white border-[#E3E3E3] hover:border-[#FDE68A]'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-[#92400E]">
            <span className="font-medium">Underprocess</span>
            <Clock className="w-4 h-4 text-[#D97706]" />
          </div>
          <p className="mt-1.5 font-display text-2xl font-bold text-[#92400E] tabular-nums">
            {kpis.underprocess}
          </p>
          <p className="text-[11px] text-[#B45309] mt-0.5">In mobilization pipeline</p>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter(statusFilter === '__OPEN__' ? '' : '__OPEN__')
          }
          className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
            statusFilter === '__OPEN__'
              ? 'bg-[#F8FAFC] border-[#475569]'
              : 'bg-white border-[#E3E3E3] hover:border-[#CBD5E1]'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-[#475569]">
            <span className="font-medium">Open / Vacant Slots</span>
            <FileSpreadsheet className="w-4 h-4 text-[#64748B]" />
          </div>
          <p className="mt-1.5 font-display text-2xl font-bold text-[#1E293B] tabular-nums">
            {kpis.openSlots}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">Unassigned contract slots</p>
        </button>

        <button
          type="button"
          onClick={() =>
            setStatusFilter(
              statusFilter === 'Removed from mobilization'
                ? ''
                : 'Removed from mobilization'
            )
          }
          className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
            statusFilter === 'Removed from mobilization'
              ? 'bg-[#FEF2F2] border-[#EF4444]'
              : 'bg-white border-[#E3E3E3] hover:border-[#FECACA]'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-[#991B1B]">
            <span className="font-medium">Removed</span>
            <UserMinus className="w-4 h-4 text-[#DC2626]" />
          </div>
          <p className="mt-1.5 font-display text-2xl font-bold text-[#991B1B] tabular-nums">
            {kpis.removed}
          </p>
          <p className="text-[11px] text-[#B91C1C] mt-0.5">Removed from mobilization</p>
        </button>
      </div>

      {!isDepartmentOnlyUser && (
        <div className="bg-white border border-[#E3E3E3] rounded-xl p-3">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Department Allocation Breakdown
            </span>
            {deptFilter && (
              <button
                type="button"
                onClick={() => setDeptFilter('')}
                className="text-[11px] font-semibold text-[#C84D00] hover:underline cursor-pointer"
              >
                Show All Departments
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {departmentCounts.map(([dept, stats]) => {
              const active = deptFilter === dept;
              return (
                <button
                  key={dept}
                  type="button"
                  onClick={() => setDeptFilter(active ? '' : dept)}
                  className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#2C2C31] text-white border-[#2C2C31] font-semibold'
                      : 'bg-[#F8FAFC] text-[#1E293B] border-[#E2E8F0] hover:border-[#FF6900]'
                  }`}
                >
                  <span>{dept}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? 'text-[#FF6900]' : 'text-[#646469]'
                    }`}
                  >
                    {stats.joined}/{stats.total}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-3.5 flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#746661] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search SALT No., Contract No., Name, Position, Badge No., or Department..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isDepartmentOnlyUser && (
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              aria-label="Filter by Department"
              className="px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
            >
              <option value="">All Departments ({activeRows.length})</option>
              {departmentCounts.map(([dept, stats]) => (
                <option key={dept} value={dept}>
                  {dept} ({stats.total})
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
            {statusOptions.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
            <option value="__OPEN__">Open / Vacant (Blank)</option>
          </select>

          <select
            value={pageSize}
            onChange={(e) => setPageSize(Number(e.target.value))}
            aria-label="SALTs per page"
            className="px-2.5 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
          >
            <option value={50}>50 SALTs / page</option>
            <option value={100}>100 SALTs / page</option>
            <option value={0}>All ({saltGroups.length} SALTs)</option>
          </select>
        </div>
      </div>

      {/* Main SALT Summary Table (Compact — no horizontal scroll needed; click any SALT row for slot details) */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-20 bg-[#2C2C31] text-white">
              <tr>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap border-r border-white/10 w-[76px]">
                  Sr No
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap border-r border-white/10">
                  SALT No.
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap text-center border-r border-white/10">
                  Date Raised
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap text-center border-r border-white/10">
                  Department
                </th>
                <th className="px-3 py-2.5 font-semibold text-center border-r border-white/10">
                  SALT Position
                </th>
                <th className="px-2.5 py-2.5 font-semibold whitespace-nowrap text-center border-r border-white/10 w-[64px]">
                  Slots
                </th>
                <th className="px-2.5 py-2.5 font-semibold whitespace-nowrap text-center border-r border-white/10 w-[72px]">
                  Joined
                </th>
                <th className="px-2.5 py-2.5 font-semibold whitespace-nowrap text-center border-r border-white/10 w-[96px]">
                  Underprocess
                </th>
                <th className="px-2.5 py-2.5 font-semibold whitespace-nowrap text-center border-r border-white/10 w-[78px]">
                  Balance
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap text-right w-[92px]">
                  Details
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAEAEA]">
              {pagedSaltGroups.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-6 py-12 text-center text-[#64748B]">
                    No Recruitment Plan rows match your current filters.
                  </td>
                </tr>
              ) : (
                pagedSaltGroups.map((group) => {
                  const expanded = isGroupExpanded(group);

                  return (
                    <Fragment key={group.groupKey}>
                      <tr
                        onClick={() => toggleGroup(group)}
                        className={`cursor-pointer transition-colors ${
                          expanded
                            ? 'bg-[#FFF7F1] border-t border-t-[#FED7AA]'
                            : 'bg-white hover:bg-[#FFF9F4]'
                        }`}
                      >
                        <td className="px-3 py-2.5 font-mono font-bold text-[#111111] whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {expanded ? (
                              <ChevronDown className="w-3.5 h-3.5 text-[#FF6900] shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                            )}
                            <span>{group.srNo || '—'}</span>
                          </div>
                        </td>
                        <td
                          className="px-3 py-2.5 font-mono font-semibold text-[#1E293B] whitespace-nowrap"
                          title={group.saltNo || undefined}
                        >
                          {group.saltNo || '—'}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-center text-[#334155]">
                          {group.dateReqRaised || '—'}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap text-center">
                          {group.department ? (
                            <span className="inline-flex px-2 py-0.5 rounded-md bg-[#F1F5F9] text-[#1E293B] font-semibold border border-[#E2E8F0]">
                              {group.department}
                            </span>
                          ) : (
                            <span className="text-[#CBD5E1]">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-medium text-center text-[#111111]">
                          <div className="flex items-center justify-center gap-1.5 flex-wrap">
                            <span>{group.saltPosition || '—'}</span>
                            {group.extraPositionCount > 0 && (
                              <span className="text-[10px] font-semibold text-[#64748B]">
                                +{group.extraPositionCount} more
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5 text-center font-mono font-bold text-[#111111] tabular-nums bg-[#FAFAFA] border-l border-[#F1F5F9]">
                          {group.totalSlots}
                        </td>
                        <td className="px-2.5 py-2.5 text-center font-mono tabular-nums border-l border-[#F1F5F9]">
                          {group.joined > 0 ? (
                            <span className="inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 rounded-md bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0] font-bold">
                              {group.joined}
                            </span>
                          ) : (
                            <span className="text-[#CBD5E1] font-medium">0</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2.5 text-center font-mono tabular-nums border-l border-[#F1F5F9]">
                          {group.underprocess > 0 ? (
                            <span className="inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 rounded-md bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A] font-bold">
                              {group.underprocess}
                            </span>
                          ) : (
                            <span className="text-[#CBD5E1] font-medium">0</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2.5 text-center font-mono tabular-nums border-l border-[#F1F5F9]">
                          <div className="flex flex-col items-center">
                            {group.balance > 0 ? (
                              <span className="inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 rounded-md bg-[#FFF4ED] text-[#C84D00] border border-[#FDBA74] font-bold">
                                {group.balance}
                              </span>
                            ) : (
                              <span className="text-[#16A34A] font-semibold">0</span>
                            )}
                            {group.removed > 0 && (
                              <span className="mt-0.5 text-[10px] font-sans text-[#991B1B]">
                                {group.removed} removed
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap border-l border-[#F1F5F9]">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleGroup(group);
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                              expanded
                                ? 'bg-[#FF6900] text-white border-[#FF6900]'
                                : 'bg-white text-[#334155] border-[#E2E8F0] hover:border-[#FF6900] hover:text-[#C84D00]'
                            }`}
                          >
                            {expanded ? 'Hide' : 'Details'}
                          </button>
                        </td>
                      </tr>

                      {expanded && (
                        <tr className="bg-[#F8FAFC]">
                          <td colSpan={10} className="p-0 border-b-2 border-b-[#CBD5E1]">
                            <div className="px-4 py-3 border-l-4 border-l-[#FF6900]">
                              <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-[11px] text-[#475569]">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono font-bold text-[#111111]">
                                    {group.saltNo || 'SALT Slot Details'}
                                  </span>
                                  <span className="text-[#CBD5E1]">|</span>
                                  <span>
                                    Slots: <strong className="text-[#111111]">{group.totalSlots}</strong>
                                  </span>
                                  <span>
                                    Joined: <strong className="text-[#065F46]">{group.joined}</strong>
                                  </span>
                                  <span>
                                    Underprocess:{' '}
                                    <strong className="text-[#92400E]">{group.underprocess}</strong>
                                  </span>
                                  <span>
                                    Balance: <strong className="text-[#C84D00]">{group.balance}</strong>
                                  </span>
                                  {group.removed > 0 && (
                                    <span>
                                      Removed: <strong className="text-[#991B1B]">{group.removed}</strong>
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="overflow-x-auto bg-white border border-[#E2E8F0] rounded-lg">
                                <table className="w-full text-left border-collapse text-xs">
                                  <thead className="bg-[#F1F5F9] text-[#475569] border-b border-[#E2E8F0]">
                                    <tr>
                                      <th className="px-3 py-2 font-semibold whitespace-nowrap w-[44px]">
                                        Slot
                                      </th>
                                      <th className="px-3 py-2 font-semibold whitespace-nowrap">
                                        Contract No.
                                      </th>
                                      <th className="px-3 py-2 font-semibold">
                                        Actual Position
                                      </th>
                                      <th className="px-3 py-2 font-semibold">
                                        Name
                                      </th>
                                      <th className="px-3 py-2 font-semibold whitespace-nowrap">
                                        Status
                                      </th>
                                      <th className="px-3 py-2 font-semibold whitespace-nowrap">
                                        Joining Date
                                      </th>
                                      <th className="px-3 py-2 font-semibold whitespace-nowrap">
                                        Badge No.
                                      </th>
                                      {showSlotActionsColumn && (
                                        <th className="px-3 py-2 font-semibold whitespace-nowrap text-right w-[80px]">
                                          Actions
                                        </th>
                                      )}
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[#F1F5F9]">
                                    {group.slots.map((slotItem, slotIdx) => {
                                      const r = slotItem.record;
                                      const isBlankStatus = !r.status.trim();

                                      return (
                                        <tr
                                          key={r.id}
                                          className="hover:bg-[#FFF9F4] transition-colors"
                                        >
                                          <td className="px-3 py-2 font-mono text-[11px] text-[#64748B] whitespace-nowrap">
                                            {String(slotIdx + 1).padStart(2, '0')}
                                          </td>
                                          <td className="px-3 py-2 font-mono text-[#0F172A] whitespace-nowrap">
                                            {r.contractNo || (
                                              <span className="text-[#CBD5E1]">—</span>
                                            )}
                                          </td>
                                          <td className="px-3 py-2 text-[#334155]">
                                            {r.actualPosition || (
                                              <span className="text-[#CBD5E1]">—</span>
                                            )}
                                          </td>
                                          <td className="px-3 py-2 font-semibold text-[#111111]">
                                            {r.name || (
                                              <span className="text-[#94A3B8] italic font-normal">
                                                Vacant slot
                                              </span>
                                            )}
                                          </td>
                                          <td className="px-3 py-2 whitespace-nowrap">
                                            <span
                                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${getStatusBadgeClass(
                                                r.status
                                              )}`}
                                            >
                                              {r.status.trim() === 'Joined' && (
                                                <CheckCircle2 className="w-3 h-3" />
                                              )}
                                              {isBlankStatus ? 'Open / Vacant' : r.status}
                                            </span>
                                          </td>
                                          <td className="px-3 py-2 whitespace-nowrap text-[#334155]">
                                            {r.joiningDate || (
                                              <span className="text-[#CBD5E1]">—</span>
                                            )}
                                          </td>
                                          <td className="px-3 py-2 font-mono whitespace-nowrap text-[#334155]">
                                            {r.badgeNo || (
                                              <span className="text-[#CBD5E1]">—</span>
                                            )}
                                          </td>
                                          {showSlotActionsColumn && (
                                            <td className="px-3 py-2 whitespace-nowrap text-right">
                                              <div className="inline-flex items-center gap-1">
                                                {canEditSlotRow && (
                                                  <button
                                                    type="button"
                                                    onClick={() => openEditModal(r)}
                                                    title="Edit slot row"
                                                    className="p-1.5 text-[#475569] hover:text-[#C84D00] hover:bg-[#FFF4ED] rounded-md cursor-pointer"
                                                  >
                                                    <Pencil className="w-3.5 h-3.5" />
                                                  </button>
                                                )}
                                                {canDeleteSlotRow && (
                                                  <button
                                                    type="button"
                                                    onClick={() => setDeleteTarget(r)}
                                                    title="Delete slot row"
                                                    className="p-1.5 text-[#475569] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded-md cursor-pointer"
                                                  >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                  </button>
                                                )}
                                              </div>
                                            </td>
                                          )}
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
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

        {/* Footer Pagination Bar */}
        <div className="px-4 py-3 border-t border-[#E3E3E3] bg-[#FAFAFA] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-[#64748B]">
          <div>
            Showing{' '}
            <strong className="text-[#111111] tabular-nums">
              {saltGroups.length === 0
                ? 0
                : pageSize === 0
                  ? 1
                  : (safePage - 1) * pageSize + 1}
              –
              {pageSize === 0
                ? saltGroups.length
                : Math.min(safePage * pageSize, saltGroups.length)}
            </strong>{' '}
            of{' '}
            <strong className="text-[#111111] tabular-nums">
              {saltGroups.length}
            </strong>{' '}
            SALT requisition(s) (
            <strong className="text-[#111111] tabular-nums">{filteredRows.length}</strong>{' '}
            matching slot(s))
            {isUsingBaseline
              ? ' · Baseline dataset loaded locally (click "Save 311 Rows to Cloud" to persist to Firestore)'
              : ' · Synced with Cloud Firestore'}
          </div>

          {pageSize > 0 && totalPages > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1 border border-[#E3E3E3] bg-white rounded-md hover:bg-[#F6F6F6] disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>
              <span className="px-2 font-mono text-[#111111] tabular-nums">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1 border border-[#E3E3E3] bg-white rounded-md hover:bg-[#F6F6F6] disabled:opacity-40 cursor-pointer"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Add SALT / Edit Plan Row Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-[#1E1E22]/60 flex items-center justify-center p-4">
          <div
            className={`bg-white border border-[#E3E3E3] rounded-2xl w-full max-h-[90vh] flex flex-col shadow-xl overflow-hidden ${
              editingRecord ? 'max-w-3xl' : 'max-w-xl'
            }`}
          >
            <div className="px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between bg-[#FAFAFA]">
              <div>
                <h3 className="font-display text-base font-bold text-[#111111]">
                  {editingRecord ? 'Edit Recruitment Plan Row' : 'Add SALT'}
                </h3>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  {editingRecord
                    ? 'Manage SALT requisition slot, assigned candidate, joining date, and badge number.'
                    : 'Enter SALT details to register a new requisition (Sr No is auto-generated).'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-[#64748B] hover:text-[#111111] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4 text-xs">
              {!editingRecord ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-semibold text-[#334155]">Sr No</label>
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-[#C84D00]">
                        Auto
                      </span>
                    </div>
                    <input
                      type="text"
                      readOnly
                      value={formState.srNo}
                      className="w-full px-3 py-2 border border-[#E3E3E3] bg-[#F8FAFC] text-[#475569] font-mono font-bold rounded-lg cursor-not-allowed"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">
                      SALT Number <span className="text-[#DC2626]">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={formState.saltNo}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, saltNo: e.target.value }))
                      }
                      placeholder="3113-REC-03xxxx-00xxx"
                      className="w-full px-3 py-2 border border-[#E3E3E3] rounded-lg font-mono focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">
                      Request Date
                    </label>
                    <input
                      type="date"
                      value={formState.dateReqRaised}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, dateReqRaised: e.target.value }))
                      }
                      className="w-full px-3 py-2 border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>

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
                        <SmartDroplistControl
                          value={formState.department}
                          options={departmentOptions}
                          onChange={(nextVal) =>
                            setFormState((s) => ({ ...s, department: nextVal }))
                          }
                          placeholder="Select Department..."
                          customPlaceholder="Enter new department..."
                          required
                          allowSingleDropdown
                          inputClassName="px-3 py-2 text-xs"
                        />
                      </>
                    )}
                  </div>

                  <div className="relative">
                    <label className="block font-semibold text-[#334155] mb-1">
                      SALT Position <span className="text-[#DC2626]">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      autoComplete="off"
                      value={formState.saltPosition}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setFormState((s) => ({ ...s, saltPosition: nextVal }));
                        setSaltPosSuggestOpen(nextVal.trim().length > 0);
                      }}
                      onFocus={() => {
                        if (formState.saltPosition.trim().length > 0) {
                          setSaltPosSuggestOpen(true);
                        }
                      }}
                      onBlur={() => {
                        setTimeout(() => setSaltPosSuggestOpen(false), 150);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setSaltPosSuggestOpen(false);
                        }
                      }}
                      placeholder="Type SALT Position..."
                      className="w-full px-3 py-2 border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    />
                    {saltPosSuggestOpen && saltPositionSuggestions.length > 0 && (
                      <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white border border-[#E3E3E3] rounded-lg shadow-lg overflow-hidden">
                        <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-[#64748B] bg-[#FAFAFA] border-b border-[#EAEAEA]">
                          Existing positions — click to use or keep typing
                        </div>
                        <div className="max-h-44 overflow-y-auto divide-y divide-[#F1F5F9]">
                          {saltPositionSuggestions.map((pos) => (
                            <button
                              key={pos}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setFormState((s) => ({ ...s, saltPosition: pos }));
                                setSaltPosSuggestOpen(false);
                              }}
                              className="w-full text-left px-3 py-2 text-xs text-[#111111] hover:bg-[#FFF4ED] hover:text-[#C84D00] transition-colors cursor-pointer"
                            >
                              {pos}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">
                      No. of Slots
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={slotCount}
                      onChange={(e) =>
                        setSlotCount(Math.max(1, Math.min(100, Number(e.target.value) || 1)))
                      }
                      className="w-full px-3 py-2 border border-[#E3E3E3] rounded-lg font-mono focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>

                  {normalizeBaseSaltNo(formState.saltNo) && (
                    <div className="sm:col-span-2 p-3 bg-[#FAFAFA] border border-[#E3E3E3] rounded-lg space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold text-[#334155]">
                          SALT No. (merged in display):{' '}
                          <span className="font-mono text-[#111111]">
                            {normalizeBaseSaltNo(formState.saltNo)}
                          </span>
                        </span>
                        <span className="font-mono font-semibold text-[#C84D00]">
                          {slotCount} slot{slotCount > 1 ? 's' : ''}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#64748B]">
                        Auto-generated Contract No.{slotCount > 1 ? 's' : ''}:
                      </div>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11px] text-[#0F172A]">
                        {Array.from(
                          { length: Math.min(slotCount, 4) },
                          (_, i) =>
                            `${normalizeBaseSaltNo(formState.saltNo)}-${String(i + 1).padStart(
                              2,
                              '0'
                            )}/${String(slotCount).padStart(2, '0')}`
                        ).map((contractCode) => (
                          <span key={contractCode}>{contractCode}</span>
                        ))}
                        {slotCount > 4 && (
                          <span className="text-[#64748B]">
                            … {normalizeBaseSaltNo(formState.saltNo)}-
                            {String(slotCount).padStart(2, '0')}/
                            {String(slotCount).padStart(2, '0')}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">
                      Sr No
                    </label>
                    <input
                      type="text"
                      value={formState.srNo}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, srNo: e.target.value }))
                      }
                      placeholder="e.g. 47"
                      className="w-full px-3 py-2 border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">
                      SALT No.
                    </label>
                    <input
                      type="text"
                      value={formState.saltNo}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, saltNo: e.target.value }))
                      }
                      placeholder="3113-REC-036xxx-00xxx"
                      className="w-full px-3 py-2 border border-[#E3E3E3] rounded-lg font-mono focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">
                      Date Req. Raised
                    </label>
                    <input
                      type="text"
                      value={formState.dateReqRaised}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, dateReqRaised: e.target.value }))
                      }
                      placeholder="e.g. 22-Jul-26"
                      className="w-full px-3 py-2 border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>

                  <div>
                    {isDepartmentOnlyUser && userDept ? (
                      <>
                        <label className="block font-semibold text-[#334155] mb-1">
                          Department
                        </label>
                        <input
                          type="text"
                          readOnly
                          value={formState.department || userDept}
                          className="w-full px-3 py-2 border border-[#E3E3E3] bg-[#F8FAFC] text-[#475569] font-semibold rounded-lg cursor-not-allowed"
                        />
                      </>
                    ) : (
                      <>
                        <label className="block font-semibold text-[#334155] mb-1">
                          Department <span className="text-[#DC2626]">*</span>
                        </label>
                        <SmartDroplistControl
                          value={formState.department}
                          options={departmentOptions}
                          onChange={(nextVal) =>
                            setFormState((s) => ({ ...s, department: nextVal }))
                          }
                          placeholder="Select Department..."
                          customPlaceholder="Enter new department..."
                          required
                          allowSingleDropdown
                          inputClassName="px-3 py-2 text-xs"
                        />
                      </>
                    )}
                  </div>

                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">
                      SALT Position
                    </label>
                    <SmartDroplistControl
                      value={formState.saltPosition}
                      options={saltPositionOptions}
                      onChange={(nextVal) =>
                        setFormState((s) => ({ ...s, saltPosition: nextVal }))
                      }
                      placeholder="Select SALT Position..."
                      customPlaceholder="Enter new SALT position..."
                      allowSingleDropdown={false}
                      inputClassName="px-3 py-2 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">
                      Actual Position
                    </label>
                    <SmartDroplistControl
                      value={formState.actualPosition}
                      options={actualPositionOptions}
                      onChange={(nextVal) =>
                        setFormState((s) => ({ ...s, actualPosition: nextVal }))
                      }
                      placeholder="Select Actual Position..."
                      customPlaceholder="Enter new actual position..."
                      allowSingleDropdown={false}
                      inputClassName="px-3 py-2 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">
                      Contract No.
                    </label>
                    <input
                      type="text"
                      value={formState.contractNo}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, contractNo: e.target.value }))
                      }
                      placeholder="3113-REC-03xxxx-00xxx-01/05"
                      className="w-full px-3 py-2 border border-[#E3E3E3] rounded-lg font-mono focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">
                      Candidate / Employee Name
                    </label>
                    <input
                      type="text"
                      list="rp-candidate-name-suggestions"
                      value={formState.name}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, name: e.target.value }))
                      }
                      onBlur={(e) => {
                        const formatted = capitalizeUserTextOnCommit(e.target.value);
                        if (formatted !== e.target.value) {
                          setFormState((s) => ({ ...s, name: formatted }));
                        }
                      }}
                      placeholder="Select or type name (blank if vacant)"
                      className="w-full px-3 py-2 border border-[#E3E3E3] rounded-lg capitalize focus:outline-none focus:border-[#FF6900]"
                    />
                    <datalist id="rp-candidate-name-suggestions">
                      {candidateNameSuggestions.map((n) => (
                        <option key={n} value={n} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">
                      Status
                    </label>
                    <SmartDroplistControl
                      value={formState.status}
                      options={statusOptions}
                      onChange={(nextVal) =>
                        setFormState((s) => ({ ...s, status: nextVal }))
                      }
                      placeholder="Open / Vacant (Blank)"
                      customPlaceholder="Enter new status..."
                      allowSingleDropdown
                      inputClassName="px-3 py-2 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">
                      Joining Date
                    </label>
                    <input
                      type="text"
                      value={formState.joiningDate}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, joiningDate: e.target.value }))
                      }
                      placeholder="e.g. 26-Jan-2026"
                      className="w-full px-3 py-2 border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">
                      Badge No.
                    </label>
                    <input
                      type="text"
                      value={formState.badgeNo}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, badgeNo: e.target.value }))
                      }
                      placeholder="e.g. 24004996"
                      className="w-full px-3 py-2 border border-[#E3E3E3] rounded-lg font-mono focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">
                      Row Sequence Order
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={1000000}
                      value={formState.rowOrder}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          rowOrder: Number(e.target.value) || 0,
                        }))
                      }
                      className="w-full px-3 py-2 border border-[#E3E3E3] rounded-lg font-mono focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E3E3E3]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#334155] border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E05D00] rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {editingRecord ? 'Save Changes' : 'Add SALT'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-[#1E1E22]/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-2xl max-w-md w-full p-6 shadow-xl">
            <h3 className="font-display text-base font-bold text-[#111111]">
              Delete Recruitment Plan Row?
            </h3>
            <p className="text-xs text-[#64748B] mt-2 leading-relaxed">
              This will permanently remove slot{' '}
              <strong className="text-[#111111] font-mono">
                {deleteTarget.contractNo || `#${deleteTarget.rowOrder}`}
              </strong>
              {deleteTarget.name ? ` (${deleteTarget.name})` : ''} from the Recruitment Plan.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-[#334155] border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer disabled:opacity-60"
              >
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Delete Row
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
