import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Briefcase,
  CheckCircle2,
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
import { ScrollableTableWrapper } from './ScrollableTableWrapper';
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

const KNOWN_PLAN_DEPARTMENTS = [
  'VID',
  'NDT',
  'TSS',
  'Rig Services',
  'Power & Renewables',
  'Lifting',
  'Admin',
  'HSE',
  'BD',
  'Recruitment',
];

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

  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState(() => (isDepartmentOnlyUser ? userDept : ''));
  const [statusFilter, setStatusFilter] = useState('');
  const [pageSize, setPageSize] = useState<number>(100);
  const [page, setPage] = useState(1);

  const [syncingBaseline, setSyncingBaseline] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<RecruitmentPlanRecord | null>(null);
  const [formState, setFormState] = useState<RecruitmentPlanBaseFields>(
    EMPTY_RECRUITMENT_PLAN_FIELDS
  );
  const [slotCount, setSlotCount] = useState<number>(1);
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
    const match = activeRows.find((r) => r.id === initialSelectedId);
    if (match) {
      openEditModal(match);
    }
    onClearInitialSelection?.();
  }, [initialSelectedId, activeRows, onClearInitialSelection]);

  const departmentOptions = useMemo(
    () =>
      mergeUniqueDropdownOptions(
        KNOWN_PLAN_DEPARTMENTS,
        getDropdownOptions('departments'),
        activeRows.map((r) => r.department),
        STANDARD_MASTER_DATA_CATALOG.departments
      ),
    [activeRows, getDropdownOptions]
  );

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
    const map = new Map<string, { total: number; joined: number; underprocess: number; open: number }>();
    for (const { record: row, effectiveDept } of enrichedRows) {
      const dept = effectiveDept.trim() || 'Unspecified';
      const entry = map.get(dept) ?? { total: 0, joined: 0, underprocess: 0, open: 0 };
      entry.total += 1;
      const st = row.status.trim().toLowerCase();
      if (st === 'joined') entry.joined += 1;
      else if (st === 'underprocess') entry.underprocess += 1;
      else if (!st) entry.open += 1;
      map.set(dept, entry);
    }
    return Array.from(map.entries());
  }, [enrichedRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedRows.filter(({ record, effectiveSrNo, effectiveSaltNo, effectiveSaltPosition, effectiveDept }) => {
      if (isDepartmentOnlyUser && userDept) {
        if (!matchesDepartmentScope(effectiveDept, userDept)) return false;
      } else if (deptFilter && effectiveDept !== deptFilter) {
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
  }, [search, deptFilter, statusFilter, pageSize]);

  const totalPages = pageSize === 0 ? 1 : Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(() => {
    if (pageSize === 0) return filteredRows;
    const start = (safePage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, safePage, pageSize]);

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
      department: deptFilter || departmentOptions[0] || '',
    });
    setSlotCount(1);
    setModalOpen(true);
  }

  function openEditModal(record: RecruitmentPlanRecord) {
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

      const normalizedState: RecruitmentPlanBaseFields = {
        ...formState,
        department: capitalizeUserTextOnCommit(formState.department),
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
        const cleanSalt = normalizedState.saltNo.trim();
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
              {departmentOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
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
            aria-label="Rows per page"
            className="px-2.5 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
          >
            <option value={50}>50 / page</option>
            <option value={100}>100 / page</option>
            <option value={0}>All ({filteredRows.length})</option>
          </select>
        </div>
      </div>

      {/* Main Recruitment Plan Table */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden shadow-xs">
        <ScrollableTableWrapper
          watchKey={`${pagedRows.length}-${page}-${pageSize}`}
          ariaLabel="Recruitment Plan horizontal scrollbar"
        >
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-20 bg-[#2C2C31] text-white">
              <tr>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap border-r border-white/10 sticky left-0 z-30 bg-[#2C2C31] w-[64px] min-w-[64px] max-w-[64px]">
                  Sr No
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap border-r border-white/10 sticky left-[64px] z-30 bg-[#2C2C31] min-w-[165px] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.35)]">
                  SALT No.
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap border-r border-white/10">
                  Date Req. Raised
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap border-r border-white/10">
                  Department
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap border-r border-white/10">
                  SALT Position
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap border-r border-white/10">
                  Actual Position
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap border-r border-white/10">
                  Contract No.
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap border-r border-white/10">
                  Name
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap border-r border-white/10">
                  Status
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap border-r border-white/10">
                  Joining Date
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap border-r border-white/10">
                  Badge No.
                </th>
                <th className="px-3 py-2.5 font-semibold whitespace-nowrap text-right sticky right-0 z-30 bg-[#2C2C31] shadow-[-2px_0_4px_-2px_rgba(0,0,0,0.35)]">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAEAEA]">
              {pagedRows.length === 0 ? (
                <tr>
                  <td colSpan={12} className="px-6 py-12 text-center text-[#64748B]">
                    No Recruitment Plan rows match your current filters.
                  </td>
                </tr>
              ) : (
                pagedRows.map((item) => {
                  const r = item.record;
                  const displaySr = r.srNo || item.effectiveSrNo;
                  const displaySalt = r.saltNo || item.effectiveSaltNo;
                  const displayDateReq = r.dateReqRaised || item.effectiveDateReqRaised;
                  const displaySaltPos = r.saltPosition || item.effectiveSaltPosition;
                  const isBlankStatus = !r.status.trim();

                  return (
                    <tr
                      key={r.id}
                      className={`hover:bg-[#FFF9F4] transition-colors group ${
                        item.isGroupStart
                          ? 'border-t-2 border-t-[#CBD5E1] bg-[#FAFAFA]'
                          : 'bg-white'
                      }`}
                    >
                      <td
                        className={`px-3 py-2 font-mono font-bold text-[#111111] whitespace-nowrap sticky left-0 z-10 w-[64px] min-w-[64px] max-w-[64px] border-r border-[#F1F5F9] group-hover:bg-[#FFF9F4] ${
                          item.isGroupStart ? 'bg-[#FAFAFA]' : 'bg-white'
                        }`}
                      >
                        {displaySr || ''}
                      </td>
                      <td
                        className={`px-3 py-2 font-mono whitespace-nowrap max-w-[230px] truncate font-semibold text-[#1E293B] sticky left-[64px] z-10 min-w-[165px] border-r border-[#E2E8F0] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)] group-hover:bg-[#FFF9F4] ${
                          item.isGroupStart ? 'bg-[#FAFAFA]' : 'bg-white'
                        }`}
                        title={displaySalt || undefined}
                      >
                        {displaySalt || ''}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap text-[#334155]">
                        {displayDateReq || ''}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <span className="inline-flex px-2 py-0.5 rounded-md bg-[#F1F5F9] text-[#1E293B] font-semibold border border-[#E2E8F0]">
                          {r.department}
                        </span>
                      </td>
                      <td className="px-3 py-2 min-w-[170px] max-w-[240px] font-medium text-[#111111]">
                        {displaySaltPos || ''}
                      </td>
                      <td className="px-3 py-2 min-w-[180px] max-w-[250px] text-[#334155]">
                        {r.actualPosition || (
                          <span className="text-[#CBD5E1]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-[#0F172A] whitespace-nowrap">
                        {r.contractNo || <span className="text-[#CBD5E1]">—</span>}
                      </td>
                      <td className="px-3 py-2 min-w-[180px] font-semibold text-[#111111]">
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
                        {r.joiningDate || <span className="text-[#CBD5E1]">—</span>}
                      </td>
                      <td className="px-3 py-2 font-mono whitespace-nowrap text-[#334155]">
                        {r.badgeNo || <span className="text-[#CBD5E1]">—</span>}
                      </td>
                      <td
                        className={`px-3 py-2 whitespace-nowrap text-right sticky right-0 z-10 border-l border-[#E2E8F0] shadow-[-2px_0_4px_-2px_rgba(15,23,42,0.06)] group-hover:bg-[#FFF9F4] ${
                          item.isGroupStart ? 'bg-[#FAFAFA]' : 'bg-white'
                        }`}
                      >
                        <div className="inline-flex items-center gap-1">
                          {permissions.canEditCandidate && (
                            <button
                              type="button"
                              onClick={() => openEditModal(r)}
                              title="Edit plan row"
                              className="p-1.5 text-[#475569] hover:text-[#C84D00] hover:bg-[#FFF4ED] rounded-md cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {permissions.canDeleteRecords && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(r)}
                              title="Delete plan row"
                              className="p-1.5 text-[#475569] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded-md cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </ScrollableTableWrapper>

        {/* Footer Pagination Bar */}
        <div className="px-4 py-3 border-t border-[#E3E3E3] bg-[#FAFAFA] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-[#64748B]">
          <div>
            Showing{' '}
            <strong className="text-[#111111] tabular-nums">
              {filteredRows.length === 0
                ? 0
                : pageSize === 0
                  ? 1
                  : (safePage - 1) * pageSize + 1}
              –
              {pageSize === 0
                ? filteredRows.length
                : Math.min(safePage * pageSize, filteredRows.length)}
            </strong>{' '}
            of{' '}
            <strong className="text-[#111111] tabular-nums">
              {filteredRows.length}
            </strong>{' '}
            matching slot(s)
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
                  </div>

                  <div>
                    <label className="block font-semibold text-[#334155] mb-1">
                      SALT Position <span className="text-[#DC2626]">*</span>
                    </label>
                    <SmartDroplistControl
                      value={formState.saltPosition}
                      options={saltPositionOptions}
                      onChange={(nextVal) =>
                        setFormState((s) => ({ ...s, saltPosition: nextVal }))
                      }
                      placeholder="Select SALT Position..."
                      customPlaceholder="Enter new SALT position..."
                      required
                      allowSingleDropdown={false}
                      inputClassName="px-3 py-2 text-xs"
                    />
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
                    {formState.saltNo.trim() && (
                      <p className="mt-1 text-[11px] text-[#64748B] font-mono truncate">
                        Creates {formState.saltNo.trim()}-01/{String(slotCount).padStart(2, '0')}
                        {slotCount > 1
                          ? ` … ${String(slotCount).padStart(2, '0')}/${String(slotCount).padStart(2, '0')}`
                          : ''}
                      </p>
                    )}
                  </div>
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
