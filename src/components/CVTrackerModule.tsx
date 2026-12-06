import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  ExternalLink,
  Filter,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { formatFriendlyFirestoreError } from '../firebase';
import { exportCVTrackerToExcel } from '../services/excelService';
import {
  createCVTrackerRecord,
  deleteCVTrackerRecord,
  mobilizeCVTrackerToUnderprocess,
  recordActivityLog,
  updateCVTrackerRecord,
} from '../services/firestoreService';
import {
  CV_TRACKER_COLUMNS,
  CV_TRACKER_EDIT_SECTIONS,
  EMPTY_CV_TRACKER_FIELDS,
  type CVTrackerBaseFields,
  type CVTrackerEditSection,
  type CVTrackerRecord,
} from '../types/mobilization';

interface CVTrackerModuleProps {
  initialSelectedId?: string | null;
  onClearInitialSelection?: () => void;
  onNavigateToUnderprocess?: (candidateId: string) => void;
}

const DATE_FIELDS = new Set<keyof CVTrackerBaseFields>([
  'submissionDate',
  'departmentShortlistingDate',
  'deptInterviewDate',
  'interviewResultDateDept',
  'interviewScheduledDate',
  'interviewFeedbackDate',
  'candidateResultProvidedDate',
  'jobOfferIssuedDate',
  'processDate',
  'finalStatusDate',
]);

const TEXTAREA_FIELDS = new Set<keyof CVTrackerBaseFields>([
  'recruitmentCvReviewRemarks',
  'recruitmentInterviewRemarks',
  'offerFeedback',
]);

const SALARY_FIELDS: Array<keyof CVTrackerBaseFields> = [
  'basicSalary',
  'housing',
  'transportation',
  'food',
  'otherAllowance',
];

const PAGE_SIZE = 25;

function parseNumericAmount(raw: string): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[^0-9.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function getStatusBadgeClass(value: string): string {
  const v = (value || '').trim().toLowerCase();
  if (!v) return '';
  if (
    v.includes('accept') ||
    v.includes('shortlist') ||
    v.includes('pass') ||
    v.includes('select') ||
    v.includes('mobiliz') ||
    v.includes('yes') ||
    v.includes('hired') ||
    v.includes('approv')
  ) {
    return 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]';
  }
  if (
    v.includes('reject') ||
    v.includes('declin') ||
    v.includes('drop') ||
    v.includes('cancel') ||
    v.includes('backout') ||
    v.includes('fail') ||
    v === 'no'
  ) {
    return 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]';
  }
  if (
    v.includes('urgent') ||
    v.includes('high') ||
    v.includes('critical') ||
    v.includes('hold') ||
    v.includes('pending')
  ) {
    return 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
  }
  return 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]';
}

export function CVTrackerModule({
  initialSelectedId,
  onClearInitialSelection,
  onNavigateToUnderprocess,
}: CVTrackerModuleProps) {
  const {
    cvTracker,
    candidates,
    profile,
    permissions,
    notify,
    getDropdownOptions,
  } = useAppData();

  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [hiringStatusFilter, setHiringStatusFilter] = useState('');
  const [interviewStatusDeptFilter, setInterviewStatusDeptFilter] = useState('');
  const [interviewStatusClientFilter, setInterviewStatusClientFilter] = useState('');
  const [offerStatusFilter, setOfferStatusFilter] = useState('');
  const [mobilizationFilter, setMobilizationFilter] = useState('');
  const [page, setPage] = useState(1);

  const [visibleKeys, setVisibleKeys] = useState<Set<keyof CVTrackerBaseFields>>(
    () => new Set(CV_TRACKER_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.key))
  );
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const columnMenuRef = useRef<HTMLDivElement>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<CVTrackerRecord | null>(null);
  const [activeSection, setActiveSection] = useState<CVTrackerEditSection>('Edit Candidate Info');
  const [showAllSections, setShowAllSections] = useState(false);
  const [formState, setFormState] = useState<CVTrackerBaseFields>(EMPTY_CV_TRACKER_FIELDS);
  const [saving, setSaving] = useState(false);
  const [confirmMobilize, setConfirmMobilize] = useState(false);
  const [mobilizing, setMobilizing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Close columns popover on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (columnMenuRef.current && !columnMenuRef.current.contains(e.target as Node)) {
        setColumnMenuOpen(false);
      }
    }
    if (columnMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [columnMenuOpen]);

  // Handle cross-module search deep-link selection
  useEffect(() => {
    if (!initialSelectedId) return;
    const found = cvTracker.find((r) => r.id === initialSelectedId);
    if (found) {
      openEditModal(found);
      onClearInitialSelection?.();
    }
  }, [initialSelectedId, cvTracker, onClearInitialSelection]);

  // Reset pagination when filters change
  useEffect(() => {
    setPage(1);
  }, [
    searchQuery,
    deptFilter,
    priorityFilter,
    hiringStatusFilter,
    interviewStatusDeptFilter,
    interviewStatusClientFilter,
    offerStatusFilter,
    mobilizationFilter,
  ]);

  // Dynamic filter option lists
  const departmentOptions = useMemo(() => {
    const set = new Set<string>(getDropdownOptions('departments'));
    cvTracker.forEach((r) => {
      if (r.departments) set.add(r.departments);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [cvTracker, getDropdownOptions]);

  const priorityOptions = useMemo(() => {
    const set = new Set<string>(['Urgent', 'High', 'Medium', 'Low']);
    cvTracker.forEach((r) => {
      if (r.priority) set.add(r.priority);
    });
    return Array.from(set);
  }, [cvTracker]);

  const hiringStatusOptions = useMemo(() => {
    const set = new Set<string>();
    cvTracker.forEach((r) => {
      if (r.statusOfHiringProcess) set.add(r.statusOfHiringProcess);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [cvTracker]);

  const offerStatusOptions = useMemo(() => {
    const set = new Set<string>();
    cvTracker.forEach((r) => {
      if (r.offerStatus) set.add(r.offerStatus);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [cvTracker]);

  const interviewStatusDeptSummary = useMemo(() => {
    const counts = new Map<string, number>();
    let blankCount = 0;

    for (const r of cvTracker) {
      const val = (r.interviewStatusDept || '').trim();
      if (!val) {
        blankCount += 1;
      } else {
        counts.set(val, (counts.get(val) ?? 0) + 1);
      }
    }

    const standardOrder = [
      'Pending for Interview',
      'Accepted for Mobilization',
      'Accepted for Client Interview',
      'Rejected',
    ];
    for (const std of standardOrder) {
      if (!counts.has(std)) counts.set(std, 0);
    }

    const options = Array.from(counts.entries())
      .map(([status, count]) => ({ status, count }))
      .sort((a, b) => b.count - a.count || a.status.localeCompare(b.status));

    return { options, blankCount };
  }, [cvTracker]);

  const interviewStatusClientSummary = useMemo(() => {
    const counts = new Map<string, number>();
    let blankCount = 0;

    for (const r of cvTracker) {
      const val = (r.interviewStatusClient || '').trim();
      if (!val) {
        blankCount += 1;
      } else {
        counts.set(val, (counts.get(val) ?? 0) + 1);
      }
    }

    const standardOrder = [
      'Pending for Interview',
      'Scheduled',
      'Selected',
      'Rejected',
    ];
    for (const std of standardOrder) {
      if (!counts.has(std)) counts.set(std, 0);
    }

    const options = Array.from(counts.entries())
      .map(([status, count]) => ({ status, count }))
      .sort((a, b) => b.count - a.count || a.status.localeCompare(b.status));

    return { options, blankCount };
  }, [cvTracker]);

  // KPI metrics derived strictly from live cvTracker records
  const kpis = useMemo(() => {
    let interviewing = 0;
    let offers = 0;
    let mobilized = 0;

    for (const r of cvTracker) {
      const review = (r.recruitmentCvReviewResult || '').toLowerCase();
      const deptEval = (r.departmentEvaluationResult || '').toLowerCase();
      const deptInt = (r.interviewStatusDept || '').toLowerCase();
      const clientInt = (r.interviewStatusClient || '').toLowerCase();
      const hiring = (r.statusOfHiringProcess || '').toLowerCase();
      const offerSt = (r.offerStatus || '').toLowerCase();
      const offerAcc = (r.offerAcceptance || '').toLowerCase();
      const proceed = (r.proceedToMobilization || '').toLowerCase();

      if (
        r.mobilizedCandidateId ||
        proceed === 'yes' ||
        proceed.includes('proceed') ||
        proceed.includes('mobiliz')
      ) {
        mobilized++;
      }

      if (
        r.jobOfferIssuedDate ||
        offerSt.includes('issued') ||
        offerSt.includes('accept') ||
        offerSt.includes('sent') ||
        offerAcc.includes('accept') ||
        offerAcc === 'yes'
      ) {
        offers++;
      }

      if (
        review.includes('shortlist') ||
        review.includes('suit') ||
        deptEval.includes('shortlist') ||
        deptInt.includes('sched') ||
        deptInt.includes('shortlist') ||
        deptInt.includes('pass') ||
        clientInt.includes('sched') ||
        clientInt.includes('shortlist') ||
        hiring.includes('interview') ||
        hiring.includes('shortlist')
      ) {
        interviewing++;
      }
    }

    return {
      total: cvTracker.length,
      interviewing,
      offers,
      mobilized,
    };
  }, [cvTracker]);

  // Filtered & sorted rows
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cvTracker
      .filter((r) => {
        if (deptFilter && r.departments !== deptFilter) return false;
        if (priorityFilter && r.priority !== priorityFilter) return false;
        if (hiringStatusFilter && r.statusOfHiringProcess !== hiringStatusFilter) return false;
        if (interviewStatusDeptFilter) {
          const val = (r.interviewStatusDept || '').trim();
          if (interviewStatusDeptFilter === '__blank__') {
            if (val) return false;
          } else if (val.toLowerCase() !== interviewStatusDeptFilter.toLowerCase()) {
            return false;
          }
        }
        if (interviewStatusClientFilter) {
          const val = (r.interviewStatusClient || '').trim();
          if (interviewStatusClientFilter === '__blank__') {
            if (val) return false;
          } else if (val.toLowerCase() !== interviewStatusClientFilter.toLowerCase()) {
            return false;
          }
        }
        if (offerStatusFilter && r.offerStatus !== offerStatusFilter) return false;
        if (mobilizationFilter) {
          if (mobilizationFilter === '__mobilized__') {
            if (!r.mobilizedCandidateId) return false;
          } else if (mobilizationFilter === '__ready__') {
            const p = (r.proceedToMobilization || '').toLowerCase();
            if (r.mobilizedCandidateId || !(p === 'yes' || p.includes('proceed') || p.includes('ready'))) {
              return false;
            }
          } else if (r.proceedToMobilization !== mobilizationFilter) {
            return false;
          }
        }
        if (q) {
          const hay = [
            String(r.srNo || ''),
            r.saltNumber,
            r.candidateName,
            r.positionApplied,
            r.departments,
            r.nationality,
            r.email,
            r.contactNumber,
            r.recruiter,
            r.sourceAgent,
            r.coordinator,
            r.processingAgent,
            r.candidateFinalStatus,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.srNo || 0) - (a.srNo || 0));
  }, [
    cvTracker,
    searchQuery,
    deptFilter,
    priorityFilter,
    hiringStatusFilter,
    interviewStatusDeptFilter,
    interviewStatusClientFilter,
    offerStatusFilter,
    mobilizationFilter,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = useMemo(
    () => filteredRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredRows, safePage]
  );

  const visibleColumns = useMemo(
    () => CV_TRACKER_COLUMNS.filter((c) => visibleKeys.has(c.key)),
    [visibleKeys]
  );

  const hasActiveFilters = Boolean(
    searchQuery ||
      deptFilter ||
      priorityFilter ||
      hiringStatusFilter ||
      interviewStatusDeptFilter ||
      interviewStatusClientFilter ||
      offerStatusFilter ||
      mobilizationFilter
  );

  function clearFilters() {
    setSearchQuery('');
    setDeptFilter('');
    setPriorityFilter('');
    setHiringStatusFilter('');
    setInterviewStatusDeptFilter('');
    setInterviewStatusClientFilter('');
    setOfferStatusFilter('');
    setMobilizationFilter('');
  }

  function toggleColumn(key: keyof CVTrackerBaseFields) {
    setVisibleKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        if (next.size > 1) next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  function toggleSectionColumns(section: CVTrackerEditSection) {
    const sectionKeys = CV_TRACKER_COLUMNS.filter((c) => c.section === section).map((c) => c.key);
    setVisibleKeys((prev) => {
      const next = new Set(prev);
      const allSelected = sectionKeys.every((k) => next.has(k));
      if (allSelected) {
        sectionKeys.forEach((k) => {
          if (next.size > 1) next.delete(k);
        });
      } else {
        sectionKeys.forEach((k) => next.add(k));
      }
      return next;
    });
  }

  function openAddModal() {
    const nextSr =
      cvTracker.reduce((max, r) => (r.srNo > max ? r.srNo : max), 0) + 1;
    setEditingRecord(null);
    setFormState({
      ...EMPTY_CV_TRACKER_FIELDS,
      srNo: nextSr,
      submissionDate: new Date().toISOString().slice(0, 10),
    });
    setActiveSection('Edit Candidate Info');
    setShowAllSections(false);
    setConfirmMobilize(false);
    setConfirmDelete(false);
    setModalOpen(true);
  }

  function openEditModal(record: CVTrackerRecord, initialSection?: CVTrackerEditSection) {
    setEditingRecord(record);
    const { id: _id, createdBy: _cb, updatedBy: _ub, createdAt: _ca, updatedAt: _ua, ...base } =
      record;
    setFormState(base);
    setActiveSection(initialSection || 'Edit Candidate Info');
    setShowAllSections(false);
    setConfirmMobilize(false);
    setConfirmDelete(false);
    setModalOpen(true);
  }

  function closeModal() {
    if (saving || mobilizing || deleting) return;
    setModalOpen(false);
    setEditingRecord(null);
    setConfirmMobilize(false);
    setConfirmDelete(false);
  }

  function handleFieldChange(key: keyof CVTrackerBaseFields, value: string) {
    setFormState((prev) => ({
      ...prev,
      [key]: key === 'srNo' ? Math.max(0, Number(value) || 0) : value,
    }));
  }

  async function handleSave() {
    if (!profile) return;
    if (!formState.candidateName.trim()) {
      notify('error', 'Candidate Name is required.');
      return;
    }
    setSaving(true);
    try {
      if (editingRecord) {
        await updateCVTrackerRecord(
          profile,
          editingRecord,
          formState,
          showAllSections ? 'All Sections' : activeSection
        );
        notify('success', `Updated CV Tracker record for ${formState.candidateName}.`);
      } else {
        await createCVTrackerRecord(profile, formState);
        notify('success', `Added ${formState.candidateName} to CV Tracker.`);
      }
      setModalOpen(false);
      setEditingRecord(null);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleMobilize(record: CVTrackerRecord) {
    if (!profile) return;
    if (record.mobilizedCandidateId) {
      onNavigateToUnderprocess?.(record.mobilizedCandidateId);
      return;
    }
    setMobilizing(true);
    try {
      const nextCandSrNo =
        candidates.reduce((max, c) => (c.srNo > max ? c.srNo : max), 0) + 1;
      const newCandId = await mobilizeCVTrackerToUnderprocess(profile, record, nextCandSrNo);
      notify(
        'success',
        `${record.candidateName} mobilized to Underprocess (SR #${nextCandSrNo}).`
      );
      setModalOpen(false);
      setEditingRecord(null);
      setConfirmMobilize(false);
      onNavigateToUnderprocess?.(newCandId);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setMobilizing(false);
    }
  }

  async function handleDelete() {
    if (!profile || !editingRecord) return;
    setDeleting(true);
    try {
      await deleteCVTrackerRecord(profile, editingRecord);
      notify('success', `Deleted CV Tracker record for ${editingRecord.candidateName}.`);
      setModalOpen(false);
      setEditingRecord(null);
      setConfirmDelete(false);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setDeleting(false);
    }
  }

  async function handleExport() {
    if (!profile) return;
    exportCVTrackerToExcel(filteredRows, 'cv-tracker-export');
    try {
      await recordActivityLog(profile, {
        action: 'CV Tracker Exported',
        module: 'CV Tracker',
        recordId: 'export',
        recordRef: `${filteredRows.length} rows`,
        previousValue: '',
        updatedValue: 'Exported 47-column CV Tracker Excel sheet',
      });
    } catch {
      // Non-blocking audit log on client download
    }
    notify('success', `Exported ${filteredRows.length} CV Tracker records (.xlsx).`);
  }

  // Computed package total for Final Offer section
  const totalMonthlyPackage = useMemo(
    () => SALARY_FIELDS.reduce((sum, key) => sum + parseNumericAmount(String(formState[key] || '')), 0),
    [formState]
  );

  // Datalist options for smooth standardized data entry without restricting custom values
  const datalistMap = useMemo(() => {
    return {
      departments: getDropdownOptions('departments'),
      nationality: getDropdownOptions('nationalities'),
      positionApplied: getDropdownOptions('positions'),
      sourceAgent: getDropdownOptions('sources'),
      processingAgent: getDropdownOptions('processing_agents'),
      priority: ['Urgent', 'High', 'Medium', 'Low'],
      driverLicense: ['Valid UAE', 'Valid KSA', 'Valid GCC', 'Home Country', 'International', 'None'],
      recruitmentCvReviewResult: ['Shortlisted', 'Suitable', 'On Hold', 'Rejected', 'Pending Review'],
      offerAcceptance: ['Accepted', 'Pending', 'Declined', 'Negotiating'],
      statusOfHiringProcess: [
        'CV Review',
        'Recruitment Interview',
        'Department Shortlisting',
        'Department Interview',
        'Client Interview',
        'Offer Stage',
        'Mobilization',
        'Closed / Rejected',
      ],
      recruitmentInterviewResult: ['Recommended', 'Shortlisted', 'On Hold', 'Not Suitable'],
      departmentEvaluationResult: ['Shortlisted', 'Selected', 'On Hold', 'Rejected'],
      interviewStatusDept: ['Scheduled', 'Completed - Passed', 'Completed - Failed', 'No Show', 'Rescheduled'],
      interviewStatusClient: ['Scheduled', 'Selected', 'On Hold', 'Rejected', 'Pending Feedback'],
      offerStatus: ['Issued', 'Accepted', 'Declined', 'Revised', 'Pending Approval'],
      proceedToMobilization: ['Yes', 'No', 'Pending', 'On Hold'],
      candidateFinalStatus: ['Mobilizing', 'Offer Accepted', 'In Process', 'Backed Out', 'Rejected', 'Joined'],
    } as Partial<Record<keyof CVTrackerBaseFields, string[]>>;
  }, [getDropdownOptions]);

  function renderFieldInput(col: (typeof CV_TRACKER_COLUMNS)[number]) {
    const val = formState[col.key];
    const listId = datalistMap[col.key] ? `cvt-list-${col.key}` : undefined;
    const isRequired = col.key === 'candidateName';

    if (TEXTAREA_FIELDS.has(col.key)) {
      return (
        <div key={col.key} className="sm:col-span-2">
          <label
            htmlFor={`cvt-field-${col.key}`}
            className="block text-[11px] font-semibold text-[#334155] mb-1"
          >
            {col.header}
          </label>
          <textarea
            id={`cvt-field-${col.key}`}
            rows={3}
            value={String(val ?? '')}
            onChange={(e) => handleFieldChange(col.key, e.target.value)}
            disabled={!permissions.canEditCandidate && Boolean(editingRecord)}
            className="w-full px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8] disabled:bg-[#F8FAFC]"
          />
        </div>
      );
    }

    const strVal = String(val ?? '');
    const isIsoDateOrEmpty = strVal === '' || /^\d{4}-\d{2}-\d{2}$/.test(strVal);
    const inputType =
      col.key === 'srNo'
        ? 'number'
        : DATE_FIELDS.has(col.key) && isIsoDateOrEmpty
          ? 'date'
          : col.key === 'email'
            ? 'email'
            : 'text';

    return (
      <div key={col.key}>
        <label
          htmlFor={`cvt-field-${col.key}`}
          className="block text-[11px] font-semibold text-[#334155] mb-1"
        >
          {col.header}
          {isRequired && <span className="text-[#DC2626] ml-0.5">*</span>}
        </label>
        <input
          id={`cvt-field-${col.key}`}
          type={inputType}
          list={listId}
          value={col.key === 'srNo' ? String(val ?? 0) : String(val ?? '')}
          onChange={(e) => handleFieldChange(col.key, e.target.value)}
          disabled={!permissions.canEditCandidate && Boolean(editingRecord)}
          placeholder={
            col.key === 'timeStart'
              ? 'e.g. 09:00 AM'
              : col.key === 'timeEnd'
                ? 'e.g. 10:00 AM'
                : SALARY_FIELDS.includes(col.key)
                  ? '0.00'
                  : ''
          }
          className={`w-full px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8] disabled:bg-[#F8FAFC] ${
            col.key === 'srNo' || SALARY_FIELDS.includes(col.key) ? 'font-mono tabular-nums' : ''
          }`}
        />
        {listId && datalistMap[col.key] && (
          <datalist id={listId}>
            {datalistMap[col.key]!.map((opt) => (
              <option key={opt} value={opt} />
            ))}
          </datalist>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Module Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-extrabold text-[#0F172A] tracking-tight">
            CV Tracker
          </h2>
          <p className="text-xs text-[#64748B] mt-1">
            47-column recruitment pipeline from CV submission through interviews, final offer, and
            mobilization handoff.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Column Visibility Selector */}
          <div className="relative" ref={columnMenuRef}>
            <button
              type="button"
              onClick={() => setColumnMenuOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#334155] bg-white border border-[#DCE2EC] hover:bg-[#F8FAFC] rounded-lg cursor-pointer"
            >
              <Columns3 className="w-3.5 h-3.5 text-[#1D4ED8]" />
              Columns ({visibleColumns.length}/{CV_TRACKER_COLUMNS.length})
            </button>

            {columnMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-80 sm:w-96 bg-white border border-[#DCE2EC] rounded-xl shadow-xl z-40 overflow-hidden">
                <div className="px-4 py-3 bg-[#F8FAFC] border-b border-[#DCE2EC] flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0F172A]">
                    Visible Columns ({visibleColumns.length} / 47)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setVisibleKeys(
                          new Set(
                            CV_TRACKER_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.key)
                          )
                        )
                      }
                      className="text-[11px] font-semibold text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                    >
                      Default
                    </button>
                    <span className="text-[#CBD5E1]">|</span>
                    <button
                      type="button"
                      onClick={() =>
                        setVisibleKeys(new Set(CV_TRACKER_COLUMNS.map((c) => c.key)))
                      }
                      className="text-[11px] font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                    >
                      Show All 47
                    </button>
                  </div>
                </div>

                <div className="max-h-96 overflow-y-auto p-3 space-y-3">
                  {CV_TRACKER_EDIT_SECTIONS.map((section) => {
                    const secCols = CV_TRACKER_COLUMNS.filter((c) => c.section === section);
                    const allChecked = secCols.every((c) => visibleKeys.has(c.key));
                    return (
                      <div key={section} className="border-b border-[#F1F5F9] pb-2.5 last:border-b-0">
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[#475569]">
                            {section}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleSectionColumns(section)}
                            className="text-[10px] font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                          >
                            {allChecked ? 'Hide group' : 'Show group'}
                          </button>
                        </div>
                        <div className="grid grid-cols-1 gap-1">
                          {secCols.map((col) => {
                            const checked = visibleKeys.has(col.key);
                            return (
                              <label
                                key={col.key}
                                className="flex items-center gap-2 px-2 py-1 rounded hover:bg-[#F8FAFC] cursor-pointer text-xs text-[#334155]"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleColumn(col.key)}
                                  className="rounded border-[#CBD5E1] text-[#1D4ED8] focus:ring-[#1D4ED8]"
                                />
                                <span className="truncate">{col.header}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {permissions.canExportExcel && (
            <button
              type="button"
              onClick={() => void handleExport()}
              disabled={filteredRows.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#334155] bg-white border border-[#DCE2EC] hover:bg-[#F8FAFC] rounded-lg cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel
            </button>
          )}

          {permissions.canCreateCandidate && (
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add New Candidate
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-[#DCE2EC] rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
            Total CVs Tracked
          </p>
          <p className="mt-1.5 font-mono text-2xl font-extrabold text-[#0F172A] tabular-nums">
            {kpis.total}
          </p>
        </div>
        <div className="bg-white border border-[#DCE2EC] rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
            Shortlisted / Interviewing
          </p>
          <p className="mt-1.5 font-mono text-2xl font-extrabold text-[#1D4ED8] tabular-nums">
            {kpis.interviewing}
          </p>
        </div>
        <div className="bg-white border border-[#DCE2EC] rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
            Offers Issued / Accepted
          </p>
          <p className="mt-1.5 font-mono text-2xl font-extrabold text-[#B45309] tabular-nums">
            {kpis.offers}
          </p>
        </div>
        <div className="bg-white border border-[#DCE2EC] rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
            Ready / Mobilized
          </p>
          <p className="mt-1.5 font-mono text-2xl font-extrabold text-[#15803D] tabular-nums">
            {kpis.mobilized}
          </p>
        </div>
      </div>

      {/* Search & Filter Bar */}
      <div className="bg-white border border-[#DCE2EC] rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="relative sm:col-span-2">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Name, SALT Number, SR No, Position, Recruiter..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#F8FAFC] border border-[#DCE2EC] rounded-lg focus:outline-none focus:bg-white focus:border-[#1D4ED8]"
            />
          </div>

          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            aria-label="Filter by Departments"
            className="px-2.5 py-2 text-xs bg-[#F8FAFC] border border-[#DCE2EC] rounded-lg text-[#334155] focus:outline-none focus:border-[#1D4ED8]"
          >
            <option value="">All Departments</option>
            {departmentOptions.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            aria-label="Filter by Priority"
            className="px-2.5 py-2 text-xs bg-[#F8FAFC] border border-[#DCE2EC] rounded-lg text-[#334155] focus:outline-none focus:border-[#1D4ED8]"
          >
            <option value="">All Priorities</option>
            {priorityOptions.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>

          <select
            value={interviewStatusDeptFilter}
            onChange={(e) => setInterviewStatusDeptFilter(e.target.value)}
            aria-label="Filter by Interview Status (Dept)"
            className="px-2.5 py-2 text-xs bg-[#F8FAFC] border border-[#DCE2EC] rounded-lg text-[#334155] focus:outline-none focus:border-[#1D4ED8]"
          >
            <option value="">All Interview Status (Dept)</option>
            {interviewStatusDeptSummary.options.map((opt) => (
              <option key={opt.status} value={opt.status}>
                {opt.status} ({opt.count})
              </option>
            ))}
            {interviewStatusDeptSummary.blankCount > 0 && (
              <option value="__blank__">
                Blank / Not Set ({interviewStatusDeptSummary.blankCount})
              </option>
            )}
          </select>

          <select
            value={interviewStatusClientFilter}
            onChange={(e) => setInterviewStatusClientFilter(e.target.value)}
            aria-label="Filter by Interview Status (Client)"
            className="px-2.5 py-2 text-xs bg-[#F8FAFC] border border-[#DCE2EC] rounded-lg text-[#334155] focus:outline-none focus:border-[#1D4ED8]"
          >
            <option value="">All Interview Status (Client)</option>
            {interviewStatusClientSummary.options.map((opt) => (
              <option key={opt.status} value={opt.status}>
                {opt.status} ({opt.count})
              </option>
            ))}
            {interviewStatusClientSummary.blankCount > 0 && (
              <option value="__blank__">
                Blank / Not Set ({interviewStatusClientSummary.blankCount})
              </option>
            )}
          </select>

          <select
            value={hiringStatusFilter}
            onChange={(e) => setHiringStatusFilter(e.target.value)}
            aria-label="Filter by Status of Hiring Process"
            className="px-2.5 py-2 text-xs bg-[#F8FAFC] border border-[#DCE2EC] rounded-lg text-[#334155] focus:outline-none focus:border-[#1D4ED8]"
          >
            <option value="">All Hiring Statuses</option>
            {hiringStatusOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={mobilizationFilter}
            onChange={(e) => setMobilizationFilter(e.target.value)}
            aria-label="Filter by Mobilization Status"
            className="px-2.5 py-2 text-xs bg-[#F8FAFC] border border-[#DCE2EC] rounded-lg text-[#334155] focus:outline-none focus:border-[#1D4ED8]"
          >
            <option value="">All Mobilization</option>
            <option value="__mobilized__">Already Mobilized</option>
            <option value="__ready__">Ready to Mobilize (Pending Handoff)</option>
            <option value="Yes">Proceed to Mobilization: Yes</option>
            <option value="No">Proceed to Mobilization: No</option>
            {offerStatusOptions.length > 0 && (
              <optgroup label="Filter Offer Status Separately Below" />
            )}
          </select>
        </div>

        <div className="flex flex-col gap-2 pt-2 border-t border-[#F1F5F9] text-xs text-[#64748B]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#334155]">
                <Filter className="w-3.5 h-3.5 text-[#64748B]" />
                Showing <strong className="font-mono tabular-nums">{filteredRows.length}</strong> of{' '}
                <strong className="font-mono tabular-nums">{cvTracker.length}</strong> records
              </span>

              {offerStatusOptions.length > 0 && (
                <select
                  value={offerStatusFilter}
                  onChange={(e) => setOfferStatusFilter(e.target.value)}
                  aria-label="Filter by Offer Status"
                  className="px-2 py-1 text-[11px] bg-[#F8FAFC] border border-[#DCE2EC] rounded text-[#334155]"
                >
                  <option value="">Offer Status: All</option>
                  {offerStatusOptions.map((o) => (
                    <option key={o} value={o}>
                      Offer: {o}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
              >
                Reset Filters
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[#475569]">Dept:</span>
              {interviewStatusDeptSummary.options.slice(0, 4).map((opt) => {
                const active =
                  interviewStatusDeptFilter.toLowerCase() === opt.status.toLowerCase();
                return (
                  <button
                    key={opt.status}
                    type="button"
                    onClick={() =>
                      setInterviewStatusDeptFilter(active ? '' : opt.status)
                    }
                    className={`px-2 py-0.5 text-[11px] font-semibold rounded border transition-colors cursor-pointer tabular-nums ${
                      active
                        ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                        : 'bg-[#F8FAFC] text-[#334155] border-[#DCE2EC] hover:border-[#1D4ED8]'
                    }`}
                  >
                    {opt.status}: {opt.count}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[#475569]">Client:</span>
              {interviewStatusClientSummary.options.slice(0, 4).map((opt) => {
                const active =
                  interviewStatusClientFilter.toLowerCase() === opt.status.toLowerCase();
                return (
                  <button
                    key={opt.status}
                    type="button"
                    onClick={() =>
                      setInterviewStatusClientFilter(active ? '' : opt.status)
                    }
                    className={`px-2 py-0.5 text-[11px] font-semibold rounded border transition-colors cursor-pointer tabular-nums ${
                      active
                        ? 'bg-[#0F766E] text-white border-[#0F766E]'
                        : 'bg-[#F8FAFC] text-[#334155] border-[#DCE2EC] hover:border-[#0F766E]'
                    }`}
                  >
                    {opt.status}: {opt.count}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Main 47-Column Data Table */}
      <div className="bg-white border border-[#DCE2EC] rounded-xl overflow-hidden">
        {filteredRows.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <p className="font-display text-sm font-bold text-[#0F172A]">
              {cvTracker.length === 0
                ? 'No CV Tracker records yet'
                : 'No CV records match the current filters'}
            </p>
            <p className="text-xs text-[#64748B] mt-1 max-w-md mx-auto">
              {cvTracker.length === 0
                ? 'Add a new candidate manually or use Import Excel in the top bar to migrate your CV Tracker worksheet with all 47 columns.'
                : 'Try adjusting your search keywords or resetting the active dropdown filters.'}
            </p>
            {cvTracker.length === 0 && permissions.canCreateCandidate && (
              <button
                type="button"
                onClick={openAddModal}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add First Candidate
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#DCE2EC] text-[#475569]">
                    {visibleColumns.map((col) => (
                      <th
                        key={col.key}
                        className="text-left font-semibold px-3.5 py-2.5 whitespace-nowrap border-r border-[#EEF2F7] last:border-r-0"
                      >
                        {col.header}
                      </th>
                    ))}
                    <th className="sticky right-0 bg-[#F8FAFC] text-right font-semibold px-3.5 py-2.5 whitespace-nowrap border-l border-[#DCE2EC] shadow-[-4px_0_8px_-4px_rgba(15,23,42,0.08)]">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F7]">
                  {paginatedRows.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => openEditModal(row)}
                      className="hover:bg-[#F8FAFC] cursor-pointer transition-colors"
                    >
                      {visibleColumns.map((col) => {
                        const raw = row[col.key];
                        const str = raw === undefined || raw === null ? '' : String(raw);
                        const isBadgeCol =
                          col.key === 'priority' ||
                          col.key === 'offerStatus' ||
                          col.key === 'proceedToMobilization' ||
                          col.key === 'candidateFinalStatus' ||
                          col.key === 'recruitmentCvReviewResult';
                        const isMonoCol =
                          col.key === 'srNo' ||
                          col.key === 'saltNumber' ||
                          DATE_FIELDS.has(col.key) ||
                          SALARY_FIELDS.includes(col.key);

                        return (
                          <td
                            key={col.key}
                            className={`px-3.5 py-2.5 whitespace-nowrap border-r border-[#F1F5F9] max-w-[240px] truncate ${
                              col.key === 'candidateName'
                                ? 'font-semibold text-[#0F172A]'
                                : isMonoCol
                                  ? 'font-mono tabular-nums text-[#334155]'
                                  : 'text-[#334155]'
                            }`}
                            title={str}
                          >
                            {isBadgeCol && str ? (
                              <span
                                className={`inline-block px-2 py-0.5 text-[11px] font-semibold border rounded ${getStatusBadgeClass(
                                  str
                                )}`}
                              >
                                {str}
                              </span>
                            ) : (
                              str || <span className="text-[#CBD5E1]">—</span>
                            )}
                          </td>
                        );
                      })}

                      <td
                        className="sticky right-0 bg-white px-3.5 py-2 whitespace-nowrap text-right border-l border-[#DCE2EC] shadow-[-4px_0_8px_-4px_rgba(15,23,42,0.06)]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(row)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#334155] bg-[#F8FAFC] hover:bg-[#EFF6FF] hover:text-[#1D4ED8] border border-[#DCE2EC] rounded cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            Edit
                          </button>

                          {row.mobilizedCandidateId ? (
                            <button
                              type="button"
                              onClick={() => onNavigateToUnderprocess?.(row.mobilizedCandidateId)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#15803D] bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#BBF7D0] rounded cursor-pointer"
                              title="Open mobilized candidate in Underprocess"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              Mobilized
                            </button>
                          ) : (
                            permissions.canTransferCandidate && (
                              <button
                                type="button"
                                onClick={() => openEditModal(row, 'Mobilization Status')}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#BFDBFE] rounded cursor-pointer"
                                title="Open Mobilization Status & transfer to Underprocess"
                              >
                                <ArrowRightCircle className="w-3 h-3" />
                                Mobilize
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            {totalPages > 1 && (
              <div className="px-4 py-3 border-t border-[#DCE2EC] bg-[#F8FAFC] flex items-center justify-between text-xs text-[#64748B]">
                <span>
                  Page <strong className="font-mono text-[#0F172A]">{safePage}</strong> of{' '}
                  <strong className="font-mono text-[#0F172A]">{totalPages}</strong> (
                  <span className="font-mono tabular-nums">{filteredRows.length}</span> records)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-[#DCE2EC] rounded-lg text-[#334155] hover:bg-[#F1F5F9] disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-[#DCE2EC] rounded-lg text-[#334155] hover:bg-[#F1F5F9] disabled:opacity-40 cursor-pointer"
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Add / Edit 9-Section CV Tracker Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#0B1629]/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cv-tracker-modal-title"
        >
          <div className="w-full max-w-4xl bg-white border border-[#DCE2EC] rounded-xl shadow-2xl my-auto flex flex-col max-h-[92vh] overflow-hidden">
            {/* Modal Header */}
            <div className="px-6 py-4 bg-[#0B1629] text-white flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h3
                    id="cv-tracker-modal-title"
                    className="font-display text-base sm:text-lg font-bold truncate"
                  >
                    {editingRecord
                      ? `${editingRecord.candidateName}`
                      : 'Add New Candidate — CV Tracker'}
                  </h3>
                  {editingRecord?.saltNumber && (
                    <span className="px-2 py-0.5 text-[11px] font-mono bg-white/10 text-slate-200 rounded">
                      SALT: {editingRecord.saltNumber}
                    </span>
                  )}
                  {editingRecord?.mobilizedCandidateId && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-[#16A34A]/20 text-[#86EFAC] border border-[#16A34A]/40 rounded">
                      <Check className="w-3 h-3" />
                      Mobilized to Underprocess
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  {editingRecord
                    ? `SR #${editingRecord.srNo || '—'} · Select any of the 9 Control Dashboard Edit Actions below to update fields`
                    : 'Enter candidate submission details across the 9 operational workflow sections (47 fields total).'}
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Close modal"
                className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* 9 Edit Action Tabs (Exact VBA Control Dashboard Sections) */}
            <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-[#DCE2EC] flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {CV_TRACKER_EDIT_SECTIONS.map((sec) => {
                  const isActive = !showAllSections && activeSection === sec;
                  return (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => {
                        setShowAllSections(false);
                        setActiveSection(sec);
                      }}
                      className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#1D4ED8] text-white'
                          : 'bg-white text-[#475569] border border-[#DCE2EC] hover:bg-[#EFF6FF] hover:text-[#1D4ED8]'
                      }`}
                    >
                      {sec}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setShowAllSections((v) => !v)}
                className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-md whitespace-nowrap cursor-pointer border ${
                  showAllSections
                    ? 'bg-[#0F172A] text-white border-[#0F172A]'
                    : 'bg-white text-[#334155] border-[#CBD5E1] hover:bg-[#F1F5F9]'
                }`}
              >
                {showAllSections ? 'Showing All 47 Fields' : 'View All 47 Fields'}
              </button>
            </div>

            {/* Modal Form Body */}
            <div className="p-6 overflow-y-auto flex-1 space-y-6">
              {(showAllSections ? CV_TRACKER_EDIT_SECTIONS : [activeSection]).map((section) => {
                const sectionCols = CV_TRACKER_COLUMNS.filter((c) => c.section === section);
                return (
                  <section key={section} className="space-y-3">
                    <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
                      <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[#0F172A]">
                        {section}
                      </h4>
                      <span className="text-[11px] text-[#64748B] font-mono">
                        {sectionCols.length} fields
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                      {sectionCols.map((col) => renderFieldInput(col))}
                    </div>

                    {/* Auto-Summed Package Helper for Final Offer */}
                    {section === 'Final Offer' && (
                      <div className="p-3.5 bg-[#F8FAFC] border border-[#DCE2EC] rounded-lg flex items-center justify-between">
                        <div>
                          <p className="text-xs font-semibold text-[#0F172A]">
                            Calculated Total Monthly Package
                          </p>
                          <p className="text-[11px] text-[#64748B]">
                            Basic Salary + Housing + Transportation + Food + Other Allowance
                          </p>
                        </div>
                        <p className="font-mono text-lg font-extrabold text-[#1D4ED8] tabular-nums">
                          {totalMonthlyPackage.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </p>
                      </div>
                    )}

                    {/* Mobilization Handoff Panel for Mobilization Status */}
                    {section === 'Mobilization Status' && editingRecord && (
                      <div className="p-4 bg-[#F8FAFC] border border-[#DCE2EC] rounded-lg space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                          <div>
                            <p className="text-xs font-bold text-[#0F172A]">
                              Mobilization Handoff to Underprocess
                            </p>
                            <p className="text-[11px] text-[#64748B] mt-0.5">
                              {editingRecord.mobilizedCandidateId
                                ? 'This candidate has already been mobilized into the Underprocess pipeline.'
                                : 'Creates a linked Underprocess candidate record atomically and stamps Proceed to Mobilization + Process Date.'}
                            </p>
                          </div>

                          {editingRecord.mobilizedCandidateId ? (
                            <button
                              type="button"
                              onClick={() => {
                                setModalOpen(false);
                                onNavigateToUnderprocess?.(editingRecord.mobilizedCandidateId);
                              }}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] hover:bg-[#DCFCE7] rounded-lg cursor-pointer shrink-0"
                            >
                              Open in Underprocess
                              <ExternalLink className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            permissions.canTransferCandidate &&
                            !confirmMobilize && (
                              <button
                                type="button"
                                onClick={() => setConfirmMobilize(true)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg cursor-pointer shrink-0"
                              >
                                <ArrowRightCircle className="w-4 h-4" />
                                Mobilize to Underprocess
                              </button>
                            )
                          )}
                        </div>

                        {confirmMobilize && !editingRecord.mobilizedCandidateId && (
                          <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                            <p className="text-xs text-[#92400E] font-medium">
                              Confirm mobilization of <strong>{editingRecord.candidateName}</strong>{' '}
                              into Underprocess? (Save any unsaved field edits first if needed.)
                            </p>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={mobilizing}
                                onClick={() => setConfirmMobilize(false)}
                                className="px-3 py-1.5 text-xs font-semibold text-[#475569] bg-white border border-[#CBD5E1] rounded-md cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={mobilizing}
                                onClick={() => void handleMobilize(editingRecord)}
                                className="px-3 py-1.5 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md cursor-pointer disabled:opacity-60"
                              >
                                {mobilizing ? 'Mobilizing...' : 'Confirm Mobilize'}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3.5 bg-[#F8FAFC] border-t border-[#DCE2EC] flex flex-wrap items-center justify-between gap-3">
              <div>
                {editingRecord && permissions.canDeleteRecords && (
                  <>
                    {!confirmDelete ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Record
                      </button>
                    ) : (
                      <div className="inline-flex items-center gap-2 bg-[#FEF2F2] border border-[#FECACA] px-3 py-1.5 rounded-lg">
                        <span className="text-xs font-semibold text-[#991B1B]">
                          Delete permanently?
                        </span>
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => void handleDelete()}
                          className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded cursor-pointer disabled:opacity-60"
                        >
                          {deleting ? 'Deleting...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => setConfirmDelete(false)}
                          className="px-2 py-1 text-[11px] font-semibold text-[#475569] hover:text-[#0F172A] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={saving || mobilizing || deleting}
                  className="px-4 py-2 text-xs font-semibold text-[#475569] bg-white border border-[#CBD5E1] hover:bg-[#F1F5F9] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                {(editingRecord ? permissions.canEditCandidate : permissions.canCreateCandidate) && (
                  <button
                    type="button"
                    disabled={saving || mobilizing || deleting}
                    onClick={() => void handleSave()}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    {saving
                      ? 'Saving...'
                      : editingRecord
                        ? 'Save Changes'
                        : 'Create CV Record'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
