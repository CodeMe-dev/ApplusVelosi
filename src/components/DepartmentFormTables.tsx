import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  BellRing,
  Building2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Plus,
  Search,
  Table2,
  Users,
} from 'lucide-react';
import { isDepartmentOnlyUserProfile } from '../config/departmentModules';
import { useAppData } from '../context/AppDataContext';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import type {
  EmployeeRequestRecord,
  EmployeeRequestStatus,
  RequestFormFieldDef,
  RequestFormTemplateRecord,
} from '../types/mobilization';
import { matchesDepartmentScope } from '../utils/textFormat';

interface DepartmentFormTablesProps {
  initialDepartment?: string;
  initialTemplateId?: string;
  onSelectRequest: (requestId: string) => void;
  onFollowUpRequest?: (requestId: string) => void;
  onCreateFormForDepartment?: (department: string) => void;
  onOpenPortal?: () => void;
}

type TableScopeMode = 'dept_forms' | 'member_requests';

const STATUS_OPTIONS: EmployeeRequestStatus[] = [
  'Pending Department Review',
  'Sent to Concerned Department',
  'In Progress',
  'Revise Requested',
  'Returned to Department (Done)',
  'Completed',
  'Rejected',
];

function formatDateCompact(val: string): string {
  if (!val) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
    const [y, m, d] = val.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }
  const parsed = new Date(val);
  if (Number.isNaN(parsed.getTime())) return val;
  return parsed.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatDateTimeCompact(val: string): string {
  if (!val) return '—';
  const parsed = new Date(val);
  if (Number.isNaN(parsed.getTime())) return val;
  return parsed.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getStatusTextTone(status: EmployeeRequestStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'Pending Department Review':
      return { label: 'Dept Review', className: 'text-amber-700 font-semibold' };
    case 'Sent to Concerned Department':
      return { label: 'Sent to Concerned', className: 'text-[#C24E00] font-semibold' };
    case 'In Progress':
      return { label: 'On Process', className: 'text-blue-700 font-semibold' };
    case 'Revise Requested':
      return { label: 'Revise Requested', className: 'text-orange-700 font-semibold' };
    case 'Returned to Department (Done)':
      return { label: 'Done · Returned', className: 'text-teal-700 font-semibold' };
    case 'Completed':
      return { label: 'Completed', className: 'text-emerald-700 font-semibold' };
    case 'Rejected':
      return { label: 'Rejected', className: 'text-red-700 font-semibold' };
  }
}

/**
 * Matches whether a submitted EmployeeRequestRecord belongs to a specific RequestFormTemplateRecord.
 */
function requestMatchesTemplate(
  req: EmployeeRequestRecord,
  tpl: RequestFormTemplateRecord
): boolean {
  if (req.formTemplateId && req.formTemplateId === tpl.id) return true;
  if (
    req.formTitle &&
    req.formTitle.trim().toLowerCase() === tpl.title.trim().toLowerCase()
  ) {
    return true;
  }
  // Legacy built-in request fallback when formTemplateId was not recorded
  if (!req.formTemplateId && tpl.isBuiltIn && tpl.category !== 'Custom') {
    return req.requestType === tpl.category;
  }
  return false;
}

/**
 * Resolves the cell value for a dynamic form field on an EmployeeRequestRecord,
 * checking `customFields` first (by fieldId or label) and falling back to built-in
 * fields for Vacation / Accommodation / Vehicle forms.
 */
function resolveFieldValue(
  req: EmployeeRequestRecord,
  field: RequestFormFieldDef
): string {
  const lowerLabel = field.label.trim().toLowerCase();
  if (req.customFields && req.customFields.length > 0) {
    const byLabel = req.customFields.find(
      (cf) => cf.label.trim().toLowerCase() === lowerLabel
    );
    if (byLabel && byLabel.value && byLabel.value !== '—') {
      return field.type === 'date' ? formatDateCompact(byLabel.value) : byLabel.value;
    }
  }

  // Fallback mapping for legacy Vacation / Accommodation / Vehicle records without customFields
  const idLower = field.id.toLowerCase();
  if (idLower.includes('leave') || lowerLabel.includes('leave type')) return req.leaveType || '—';
  if (idLower === 'startdate' || idLower === 'start_date' || lowerLabel.includes('start date')) {
    return formatDateCompact(req.startDate);
  }
  if (idLower === 'enddate' || idLower === 'end_date' || lowerLabel.includes('end date')) {
    return formatDateCompact(req.endDate);
  }
  if (idLower.includes('return') || lowerLabel.includes('return')) {
    return formatDateCompact(req.returnToWorkDate);
  }
  if (idLower.includes('totaldays') || lowerLabel.includes('total days')) {
    return req.totalDays ? `${req.totalDays} days` : '—';
  }
  if (idLower.includes('flight') || lowerLabel.includes('flight')) {
    return req.flightTicketRequired || '—';
  }
  if (idLower.includes('destination') || lowerLabel.includes('destination')) {
    return req.destinationCountry || '—';
  }
  if (idLower.includes('reliever') || lowerLabel.includes('reliever')) {
    return req.relieverName || '—';
  }
  if (idLower.includes('acc_type') || idLower === 'accommodationtype' || lowerLabel.includes('accommodation type')) {
    return req.accommodationType || '—';
  }
  if (idLower.includes('location') || lowerLabel.includes('preferred location')) {
    return req.preferredLocation || '—';
  }
  if (idLower.includes('checkin') || idLower.includes('check_in') || lowerLabel.includes('check-in')) {
    return formatDateCompact(req.checkInDate);
  }
  if (idLower.includes('checkout') || idLower.includes('check_out') || lowerLabel.includes('check-out')) {
    return formatDateCompact(req.checkOutDate);
  }
  if (idLower.includes('occupants') || lowerLabel.includes('occupant')) {
    return req.occupantsCount ? String(req.occupantsCount) : '—';
  }
  if (idLower.includes('veh_type') || idLower === 'vehicletype' || lowerLabel.includes('vehicle type')) {
    return req.vehicleType || '—';
  }
  if (idLower.includes('driver') || lowerLabel.includes('driver')) {
    return req.driverRequired || '—';
  }
  if (idLower.includes('pickup') || lowerLabel.includes('pickup')) {
    return req.pickupLocation || '—';
  }
  if (idLower.includes('dropoff') || idLower.includes('drop_off') || lowerLabel.includes('drop')) {
    return req.dropOffLocation || '—';
  }
  if (idLower.includes('license') || lowerLabel.includes('license')) {
    return req.drivingLicenseNo || '—';
  }
  return '—';
}

function summarizeRequestHighlights(req: EmployeeRequestRecord): string {
  if (req.customFields && req.customFields.length > 0) {
    const filled = req.customFields.filter((cf) => cf.value && cf.value !== '—');
    if (filled.length > 0) {
      return filled
        .slice(0, 3)
        .map((cf) => `${cf.label}: ${cf.value}`)
        .join(' · ');
    }
  }
  if (req.requestType === 'Vacation') {
    return [
      req.leaveType,
      req.totalDays ? `${req.totalDays}d` : '',
      req.startDate ? formatDateCompact(req.startDate) : '',
      req.destinationCountry,
    ]
      .filter(Boolean)
      .join(' · ');
  }
  if (req.requestType === 'Accommodation') {
    return [
      req.accommodationType,
      req.preferredLocation,
      req.checkInDate ? `Check-in ${formatDateCompact(req.checkInDate)}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }
  if (req.requestType === 'Vehicle') {
    return [
      req.vehicleType,
      req.driverRequired,
      req.pickupLocation && req.dropOffLocation
        ? `${req.pickupLocation} → ${req.dropOffLocation}`
        : req.pickupLocation || req.dropOffLocation,
    ]
      .filter(Boolean)
      .join(' · ');
  }
  return req.reason || '—';
}

export function DepartmentFormTables({
  initialDepartment,
  initialTemplateId,
  onSelectRequest,
  onFollowUpRequest,
  onCreateFormForDepartment,
  onOpenPortal,
}: DepartmentFormTablesProps) {
  const {
    profile,
    permissions,
    employeeRequests,
    requestFormTemplates,
    departmentDirectory,
    notify,
  } = useAppData();
  const isDepartmentOnlyUser = isDepartmentOnlyUserProfile(profile);
  const userDept = (profile?.department || '').trim();

  // Official reference departments strictly from Department Nav first,
  // plus any department that owns a form template or has existing requests
  const allDepartments = useMemo(() => {
    const list: string[] = [];
    const seen = new Set<string>();
    const addDept = (raw: string) => {
      const name = raw.trim();
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        list.push(name);
      }
    };
    const dir =
      departmentDirectory.length > 0 ? departmentDirectory : DEPARTMENT_DIRECTORY_SEED;
    dir.forEach((c) => addDept(c.department));
    requestFormTemplates.forEach((t) => addDept(t.ownerDepartment));
    employeeRequests.forEach((r) => {
      addDept(r.employeeDepartment);
      addDept(r.requestedServiceDepartment);
      addDept(r.concernedDepartment);
    });
    return list;
  }, [departmentDirectory, requestFormTemplates, employeeRequests]);

  const [selectedDept, setSelectedDept] = useState<string>(
    isDepartmentOnlyUser && userDept ? userDept : initialDepartment || 'ALL'
  );
  const [scopeMode, setScopeMode] = useState<TableScopeMode>('dept_forms');
  const [selectedFormKey, setSelectedFormKey] = useState<string>(initialTemplateId || 'ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | EmployeeRequestStatus>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const effectiveSelectedDept = isDepartmentOnlyUser && userDept ? userDept : selectedDept;

  // Keep selectedDept locked when switching into or between department views
  useEffect(() => {
    if (isDepartmentOnlyUser && userDept) {
      setSelectedDept(userDept);
      setSelectedFormKey((prev) => prev);
    }
  }, [isDepartmentOnlyUser, userDept]);

  // Sync when navigated from Form Builder "View Table" button
  useEffect(() => {
    if (initialDepartment && !isDepartmentOnlyUser) {
      setSelectedDept(initialDepartment);
      setScopeMode('dept_forms');
    }
    if (initialTemplateId) {
      setSelectedFormKey(initialTemplateId);
      setScopeMode('dept_forms');
    }
  }, [initialDepartment, initialTemplateId, isDepartmentOnlyUser]);

  // Forms owned by the currently selected department (or all forms when effectiveSelectedDept === 'ALL')
  const ownedTemplates = useMemo(() => {
    const list =
      effectiveSelectedDept === 'ALL'
        ? requestFormTemplates
        : requestFormTemplates.filter((t) =>
            matchesDepartmentScope(t.ownerDepartment, effectiveSelectedDept)
          );
    return [...list].sort((a, b) => {
      if (a.ownerDepartment !== b.ownerDepartment) {
        return a.ownerDepartment.localeCompare(b.ownerDepartment);
      }
      return a.title.localeCompare(b.title);
    });
  }, [requestFormTemplates, effectiveSelectedDept]);

  // Requests scoped by current department & mode (BEFORE form filter)
  const baseScopedRequests = useMemo(() => {
    if (effectiveSelectedDept === 'ALL') return employeeRequests;
    if (scopeMode === 'dept_forms') {
      // Requests directed TO this department (via its forms or concernedDepartment routing)
      return employeeRequests.filter((r) => {
        const matchesOwnedTemplate = ownedTemplates.some((tpl) =>
          requestMatchesTemplate(r, tpl)
        );
        return (
          matchesOwnedTemplate ||
          matchesDepartmentScope(r.requestedServiceDepartment, effectiveSelectedDept) ||
          matchesDepartmentScope(r.concernedDepartment, effectiveSelectedDept)
        );
      });
    }
    // Member Requests: requests submitted BY members of this department
    return employeeRequests.filter((r) =>
      matchesDepartmentScope(r.employeeDepartment, effectiveSelectedDept)
    );
  }, [employeeRequests, effectiveSelectedDept, scopeMode, ownedTemplates]);

  // Available Form Table filters for the current scope
  const formFilterItems = useMemo(() => {
    if (scopeMode === 'dept_forms') {
      return ownedTemplates.map((tpl) => {
        const count = baseScopedRequests.filter((r) => requestMatchesTemplate(r, tpl)).length;
        return {
          key: tpl.id,
          label: tpl.title,
          ownerDepartment: tpl.ownerDepartment,
          formCode: tpl.formCode,
          template: tpl,
          count,
        };
      });
    }

    // Member Requests mode: include every published/existing form template + any ad-hoc form title on member requests
    const items: Array<{
      key: string;
      label: string;
      ownerDepartment: string;
      formCode: string;
      template: RequestFormTemplateRecord | null;
      count: number;
    }> = [];
    const matchedRequestIds = new Set<string>();

    requestFormTemplates.forEach((tpl) => {
      const matching = baseScopedRequests.filter((r) => requestMatchesTemplate(r, tpl));
      matching.forEach((r) => matchedRequestIds.add(r.id));
      // For department users, only show forms they created or forms their members actually submitted
      if (
        isDepartmentOnlyUser &&
        userDept &&
        matching.length === 0 &&
        !matchesDepartmentScope(tpl.ownerDepartment, userDept)
      ) {
        return;
      }
      items.push({
        key: tpl.id,
        label: tpl.title,
        ownerDepartment: tpl.ownerDepartment,
        formCode: tpl.formCode,
        template: tpl,
        count: matching.length,
      });
    });

    // Any unmatched legacy/deleted-form requests grouped by their formTitle/requestType
    const extraGroups = new Map<string, EmployeeRequestRecord[]>();
    baseScopedRequests.forEach((r) => {
      if (matchedRequestIds.has(r.id)) return;
      const label = r.formTitle || `${r.requestType} Request`;
      const arr = extraGroups.get(label) || [];
      arr.push(r);
      extraGroups.set(label, arr);
    });
    extraGroups.forEach((reqs, label) => {
      items.push({
        key: `adhoc:${label}`,
        label,
        ownerDepartment: reqs[0]?.requestedServiceDepartment || '',
        formCode: '',
        template: null,
        count: reqs.length,
      });
    });

    // Sort: forms with member submissions first, then alphabetical
    return items.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.label.localeCompare(b.label);
    });
  }, [
    scopeMode,
    ownedTemplates,
    requestFormTemplates,
    baseScopedRequests,
    isDepartmentOnlyUser,
    userDept,
  ]);

  // If the selected form key doesn't exist in the current scope's form list, fall back safely
  const activeFormItem = useMemo(() => {
    if (selectedFormKey === 'ALL') return null;
    return formFilterItems.find((item) => item.key === selectedFormKey) || null;
  }, [selectedFormKey, formFilterItems]);

  const activeTemplate: RequestFormTemplateRecord | null = activeFormItem?.template ?? null;

  // Dynamic columns when a specific form table is active
  const dynamicColumns: RequestFormFieldDef[] = useMemo(() => {
    if (activeTemplate) {
      return activeTemplate.fields;
    }
    return [];
  }, [activeTemplate]);

  // Final filtered table rows
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return baseScopedRequests.filter((req) => {
      if (activeFormItem) {
        if (activeFormItem.template) {
          if (!requestMatchesTemplate(req, activeFormItem.template)) return false;
        } else if (activeFormItem.key.startsWith('adhoc:')) {
          const targetLabel = activeFormItem.key.slice('adhoc:'.length);
          const reqLabel = req.formTitle || `${req.requestType} Request`;
          if (reqLabel !== targetLabel) return false;
        }
      }
      if (statusFilter !== 'ALL' && req.status !== statusFilter) return false;
      if (q) {
        const customText = (req.customFields || [])
          .map((cf) => `${cf.label} ${cf.value}`)
          .join(' ');
        const haystack = [
          req.requestCode,
          req.employeeName,
          req.badgeNo,
          req.email,
          req.employeeDepartment,
          req.formTitle,
          req.requestType,
          req.requestedServiceDepartment,
          req.concernedDepartment,
          req.accommodationAssigned,
          req.reason,
          customText,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [baseScopedRequests, activeFormItem, statusFilter, searchQuery]);

  // Quick per-department metrics for the department switcher
  const deptCounts = useMemo(() => {
    const formCount = new Map<string, number>();
    const reqCount = new Map<string, number>();
    requestFormTemplates.forEach((t) => {
      const k = t.ownerDepartment.trim().toLowerCase();
      formCount.set(k, (formCount.get(k) || 0) + 1);
    });
    employeeRequests.forEach((r) => {
      const empKey = r.employeeDepartment.trim().toLowerCase();
      const svcKey = (r.concernedDepartment || r.requestedServiceDepartment).trim().toLowerCase();
      if (empKey) reqCount.set(empKey, (reqCount.get(empKey) || 0) + 1);
      if (svcKey && svcKey !== empKey) reqCount.set(svcKey, (reqCount.get(svcKey) || 0) + 1);
    });
    return { formCount, reqCount };
  }, [requestFormTemplates, employeeRequests]);

  // Export current filtered table (including all dynamic form columns!) to Excel (.xlsx)
  const handleExportExcel = () => {
    const rowsToExport = filteredRows.map((req) => {
      const baseRow: Record<string, string> = {
        'Ref Code': req.requestCode,
        Form: req.formTitle || `${req.requestType} Form`,
        'Owner Dept': req.requestedServiceDepartment || req.concernedDepartment || '—',
        'Employee Name': req.employeeName,
        'Badge No.': req.badgeNo || '—',
        Email: req.email,
        'Employee Dept': req.employeeDepartment,
        Position: req.position || '—',
        Urgency: req.urgency,
        Status: req.status,
      };

      if (dynamicColumns.length > 0) {
        dynamicColumns.forEach((col) => {
          baseRow[col.label] = resolveFieldValue(req, col);
        });
      } else {
        baseRow['Request Summary'] = summarizeRequestHighlights(req);
      }

      baseRow['Concerned Dept'] = req.concernedDepartment || '—';
      baseRow['Fulfillment / Ref'] = req.accommodationAssigned || '—';
      const latestComment =
        req.statusComments && req.statusComments.length > 0
          ? req.statusComments[req.statusComments.length - 1]
          : null;
      baseRow['Latest Comment'] = latestComment
        ? `${latestComment.authorName}: ${latestComment.comment}`
        : req.revisionNotes || req.concernedDeptRemarks || '—';
      baseRow['Follow-Up Count'] = req.followUpCount > 0 ? String(req.followUpCount) : '0';
      baseRow['Last Follow-Up Date & Time'] = req.lastFollowUpAt
        ? formatDateTimeCompact(req.lastFollowUpAt)
        : '—';
      baseRow['Last Follow-Up Note'] = req.lastFollowUpNote || '—';
      baseRow['Submitted Date'] = formatDateCompact(req.createdAt);
      return baseRow;
    });

    if (rowsToExport.length === 0) {
      notify('info', 'No rows to export for the current table filter.');
      return;
    }

    const ws = XLSX.utils.json_to_sheet(rowsToExport);
    const wb = XLSX.utils.book_new();
    const sheetTitle = (
      activeFormItem
        ? activeFormItem.label
        : `${effectiveSelectedDept === 'ALL' ? 'All' : effectiveSelectedDept} Requests`
    )
      .replace(/[\\/?*[\]:]/g, '')
      .slice(0, 31);
    XLSX.utils.book_append_sheet(wb, ws, sheetTitle || 'Form Table');
    const fileSlug = `${effectiveSelectedDept === 'ALL' ? 'All_Depts' : effectiveSelectedDept}_${
      activeFormItem ? activeFormItem.label : scopeMode === 'dept_forms' ? 'Dept_Forms' : 'Member_Requests'
    }`
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
    XLSX.writeFile(wb, `${fileSlug}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    notify('success', `Exported ${rowsToExport.length} row(s) to Excel.`);
  };

  // Summary counts for current table
  const tableSummary = useMemo(() => {
    let pending = 0;
    let active = 0;
    let revise = 0;
    let done = 0;
    filteredRows.forEach((r) => {
      if (r.status === 'Pending Department Review') pending++;
      else if (r.status === 'Revise Requested') revise++;
      else if (r.status === 'Sent to Concerned Department' || r.status === 'In Progress') active++;
      else if (r.status === 'Returned to Department (Done)' || r.status === 'Completed') done++;
    });
    return { total: filteredRows.length, pending, active, revise, done };
  }, [filteredRows]);

  const handleSelectDepartment = (dept: string) => {
    setSelectedDept(dept);
    setSelectedFormKey('ALL');
  };

  const handleSwitchScope = (nextScope: TableScopeMode) => {
    setScopeMode(nextScope);
    setSelectedFormKey('ALL');
  };

  return (
    <div className="space-y-4">
      {/* Top Department Workspace Strip */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-display text-base font-bold text-[#1E1E22]">
                {isDepartmentOnlyUser && userDept
                  ? `${userDept} Form Tables`
                  : 'Department & Form Tables'}
              </h3>
              <span className="text-xs text-[#746661]">
                {isDepartmentOnlyUser && userDept
                  ? `· ${userDept} Department · Auto-generated from Form Builder`
                  : '· Recruitment Full Access · Auto-generated from Form Builder'}
              </span>
            </div>
            <p className="text-xs text-[#616164] mt-0.5">
              {isDepartmentOnlyUser && userDept
                ? `Only forms created by ${userDept} generate live tables here. Switch to ${userDept} Member Requests to review requests submitted by your team.`
                : "Every form created by a department automatically gets its own live table with exact form columns. Switch between Department Form Tables and Member Requests to filter your team's Vacation, Accommodation, Vehicle, or custom requests."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onCreateFormForDepartment && (
              <button
                type="button"
                onClick={() =>
                  onCreateFormForDepartment(
                    effectiveSelectedDept === 'ALL' ? '' : effectiveSelectedDept
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#FF6900] hover:bg-[#E05A00] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                {isDepartmentOnlyUser && userDept ? `New ${userDept} Form` : 'New Department Form'}
              </button>
            )}
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={filteredRows.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] disabled:opacity-45 text-[#1E1E22] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-[#746661]" />
              Export Excel
            </button>
          </div>
        </div>

        {/* Department Selector Row (Recruitment Owner only) & Scope Toggle */}
        <div className="pt-3 border-t border-[#EFEFEF] flex flex-col md:flex-row md:items-center justify-between gap-3">
          {!isDepartmentOnlyUser ? (
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => handleSelectDepartment('ALL')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  effectiveSelectedDept === 'ALL'
                    ? 'bg-[#1E1E22] text-white border-[#1E1E22]'
                    : 'bg-[#F6F6F6] text-[#323233] border-transparent hover:border-[#D4D4D8]'
                }`}
              >
                All Departments ({employeeRequests.length})
              </button>

              {allDepartments.map((dept) => {
                const lower = dept.toLowerCase();
                const formsN = deptCounts.formCount.get(lower) || 0;
                const reqsN = deptCounts.reqCount.get(lower) || 0;
                const isSelected = effectiveSelectedDept.toLowerCase() === lower;
                return (
                  <button
                    key={dept}
                    type="button"
                    onClick={() => handleSelectDepartment(dept)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-[#FF6900] text-white border-[#FF6900]'
                        : 'bg-white text-[#323233] border-[#E3E3E3] hover:bg-[#F6F6F6]'
                    }`}
                  >
                    <Building2 className="w-3.5 h-3.5 opacity-80" />
                    <span>{dept}</span>
                    {(formsN > 0 || reqsN > 0) && (
                      <span
                        className={`font-mono tabular-nums text-[11px] ${
                          isSelected ? 'text-white/85' : 'text-[#746661]'
                        }`}
                      >
                        · {formsN}f / {reqsN}r
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="inline-flex items-center gap-2 text-xs text-[#616164]">
              <Building2 className="w-3.5 h-3.5 text-[#FF6900] shrink-0" />
              <span>
                Department workspace:{' '}
                <strong className="text-[#1E1E22]">{userDept}</strong>
                <span className="text-[#746661]"> · {ownedTemplates.length} created form{ownedTemplates.length === 1 ? '' : 's'}</span>
              </span>
            </div>
          )}

          {/* Scope Toggle: Forms Owned BY Dept vs Member Requests FILED BY Dept */}
          <div className="inline-flex items-center bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg p-0.5 shrink-0 self-start md:self-auto">
            <button
              type="button"
              onClick={() => handleSwitchScope('dept_forms')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                scopeMode === 'dept_forms'
                  ? 'bg-[#1E1E22] text-white'
                  : 'text-[#555558] hover:text-[#1E1E22]'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              {effectiveSelectedDept === 'ALL' ? 'Form Tables' : `${effectiveSelectedDept} Form Tables`}
            </button>
            <button
              type="button"
              onClick={() => handleSwitchScope('member_requests')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                scopeMode === 'member_requests'
                  ? 'bg-[#1E1E22] text-white'
                  : 'text-[#555558] hover:text-[#1E1E22]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              {effectiveSelectedDept === 'ALL'
                ? 'Member Requests'
                : `${effectiveSelectedDept} Member Requests`}
            </button>
          </div>
        </div>
      </div>

      {/* Main Dedicated Table Card */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
        {/* Form-Specific Table Selector Bar */}
        <div className="px-4 py-3 bg-[#FAFAFA] border-b border-[#E3E3E3] space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedFormKey('ALL')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                selectedFormKey === 'ALL'
                  ? 'bg-[#1E1E22] text-white border-[#1E1E22]'
                  : 'bg-white text-[#323233] border-[#E3E3E3] hover:bg-[#F3F3F3]'
              }`}
            >
              {scopeMode === 'dept_forms'
                ? effectiveSelectedDept === 'ALL'
                  ? `All Form Submissions (${baseScopedRequests.length})`
                  : `All ${effectiveSelectedDept} Forms (${baseScopedRequests.length})`
                : effectiveSelectedDept === 'ALL'
                ? `All Member Requests (${baseScopedRequests.length})`
                : `All ${effectiveSelectedDept} Member Requests (${baseScopedRequests.length})`}
            </button>

            {formFilterItems.map((item) => {
              const isActive = activeFormItem?.key === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setSelectedFormKey(item.key)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-[#FF6900] text-white border-[#FF6900]'
                      : 'bg-white text-[#323233] border-[#E3E3E3] hover:border-[#BDBDBD]'
                  }`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 opacity-80" />
                  <span>{item.label}</span>
                  <span
                    className={`font-mono tabular-nums text-[11px] ${
                      isActive ? 'text-white/90' : 'text-[#746661]'
                    }`}
                  >
                    ({item.count})
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search, Status Filter, and Live Column Metadata */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 pt-2 border-t border-[#EAEAEA]">
            <div className="text-xs text-[#616164] flex flex-wrap items-center gap-x-2 gap-y-1">
              <strong className="text-[#1E1E22]">
                {activeFormItem
                  ? `${activeFormItem.label} Table`
                  : scopeMode === 'dept_forms'
                  ? `${effectiveSelectedDept === 'ALL' ? 'All Departments' : effectiveSelectedDept} Form Responses`
                  : `${effectiveSelectedDept === 'ALL' ? 'All Departments' : effectiveSelectedDept} Member Requests`}
              </strong>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {tableSummary.total} row{tableSummary.total === 1 ? '' : 's'}
              </span>
              {dynamicColumns.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {dynamicColumns.length} custom form column
                    {dynamicColumns.length === 1 ? '' : 's'}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {tableSummary.pending} pending · {tableSummary.active} on process
                {tableSummary.revise > 0 ? ` · ${tableSummary.revise} revise` : ''} ·{' '}
                {tableSummary.done} done
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#746661] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search ref, employee, or field value..."
                  className="pl-8 pr-3 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900] w-60"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'ALL' | EmployeeRequestStatus)
                }
                aria-label="Filter by request status"
                className="px-2.5 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
              >
                <option value="ALL">All Statuses</option>
                {STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st === 'In Progress' ? 'On Process' : st}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Empty State when a selected department has no forms yet */}
        {scopeMode === 'dept_forms' && effectiveSelectedDept !== 'ALL' && ownedTemplates.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-[#1E1E22]">
              No forms created yet for {effectiveSelectedDept}
            </p>
            <p className="text-xs text-[#616164] max-w-md mx-auto">
              Create a request form owned by {effectiveSelectedDept} (for example, a Hiring
              Requirement or Service Request form) and its dedicated live table will be generated
              here automatically with all your form fields as columns.
            </p>
            {onCreateFormForDepartment && (
              <button
                type="button"
                onClick={() => onCreateFormForDepartment(effectiveSelectedDept)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#FF6900] hover:bg-[#E05A00] text-white rounded-lg transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Create First {effectiveSelectedDept} Form
              </button>
            )}
          </div>
        ) : (
          /* Dynamic Live Data Table (always shows generated header columns even before first submission!) */
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F6F6F6] border-b border-[#E3E3E3] text-[11px] font-semibold text-[#555558]">
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Ref #</th>
                  {!activeFormItem && (
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Request Form</th>
                  )}
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Employee</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Employee Dept</th>

                  {/* Auto-generated columns straight from the form's fields */}
                  {dynamicColumns.length > 0 ? (
                    dynamicColumns.map((col) => (
                      <th
                        key={col.id}
                        className="py-2.5 px-3.5 whitespace-nowrap text-[#1E1E22]"
                      >
                        {col.label}
                      </th>
                    ))
                  ) : (
                    <>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Target / Service Dept</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Submitted Details</th>
                    </>
                  )}

                  <th className="py-2.5 px-3.5 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Follow-Up (Date &amp; Time)</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Fulfillment / Ref</th>
                  <th className="py-2.5 px-3.5 whitespace-nowrap">Submitted</th>
                  <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-[#EFEFEF] text-xs">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={
                        (dynamicColumns.length > 0 ? dynamicColumns.length : 2) +
                        (activeFormItem ? 8 : 9)
                      }
                      className="py-10 px-6 text-center"
                    >
                      <div className="max-w-lg mx-auto space-y-2">
                        <p className="text-sm font-semibold text-[#1E1E22]">
                          {activeFormItem
                            ? `${activeFormItem.label} table is ready — no submissions match yet`
                            : 'No requests match the current filter'}
                        </p>
                        <p className="text-xs text-[#616164]">
                          {activeFormItem
                            ? 'All columns above are synced live from this form template. As soon as an employee submits this form on the Employee Portal, each response appears here automatically.'
                            : 'Try switching the department, form filter, or status dropdown above.'}
                        </p>
                        {onOpenPortal && activeFormItem && (
                          <button
                            type="button"
                            onClick={onOpenPortal}
                            className="inline-flex items-center gap-1.5 mt-1 px-3.5 py-1.5 text-xs font-semibold bg-[#1E1E22] hover:bg-[#323233] text-white rounded-lg transition-colors cursor-pointer"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            Open Employee Portal to Submit
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((req) => {
                    const statusTone = getStatusTextTone(req.status);
                    const canFollowUp =
                      Boolean(onFollowUpRequest) &&
                      permissions.canEditCandidate &&
                      req.status !== 'Completed' &&
                      req.status !== 'Rejected';
                    return (
                      <tr
                        key={req.id}
                        onClick={() => onSelectRequest(req.id)}
                        className="hover:bg-[#FFF9F5] transition-colors cursor-pointer"
                      >
                        <td className="py-3 px-3.5 align-top whitespace-nowrap">
                          <div className="font-mono tabular-nums font-bold text-[#1E1E22]">
                            {req.requestCode}
                          </div>
                          {req.urgency !== 'Normal' && (
                            <div
                              className={`text-[10px] font-semibold mt-0.5 ${
                                req.urgency === 'Emergency'
                                  ? 'text-red-700'
                                  : 'text-[#C24E00]'
                              }`}
                            >
                              {req.urgency}
                            </div>
                          )}
                        </td>

                        {!activeFormItem && (
                          <td className="py-3 px-3.5 align-top max-w-[200px]">
                            <div className="font-semibold text-[#1E1E22] truncate">
                              {req.formTitle || `${req.requestType} Form`}
                            </div>
                            {req.requestedServiceDepartment && (
                              <div className="text-[11px] text-[#746661] truncate">
                                Owner: {req.requestedServiceDepartment}
                              </div>
                            )}
                          </td>
                        )}

                        <td className="py-3 px-3.5 align-top whitespace-nowrap">
                          <div className="font-semibold text-[#1E1E22]">{req.employeeName}</div>
                          <div className="text-[11px] text-[#746661]">
                            {req.badgeNo ? `${req.badgeNo} · ` : ''}
                            {req.email}
                          </div>
                        </td>

                        <td className="py-3 px-3.5 align-top whitespace-nowrap font-medium text-[#323233]">
                          {req.employeeDepartment || '—'}
                        </td>

                        {dynamicColumns.length > 0 ? (
                          dynamicColumns.map((col) => {
                            const val = resolveFieldValue(req, col);
                            return (
                              <td
                                key={col.id}
                                className={`py-3 px-3.5 align-top max-w-[220px] ${
                                  col.type === 'number' || col.type === 'date'
                                    ? 'font-mono tabular-nums whitespace-nowrap text-[#1E1E22]'
                                    : 'text-[#222222]'
                                }`}
                              >
                                <span className="line-clamp-2" title={val}>
                                  {val}
                                </span>
                              </td>
                            );
                          })
                        ) : (
                          <>
                            <td className="py-3 px-3.5 align-top whitespace-nowrap text-[#323233]">
                              {req.concernedDepartment || req.requestedServiceDepartment || '—'}
                            </td>
                            <td className="py-3 px-3.5 align-top max-w-[280px] text-[#454548]">
                              <span
                                className="line-clamp-2"
                                title={summarizeRequestHighlights(req)}
                              >
                                {summarizeRequestHighlights(req)}
                              </span>
                            </td>
                          </>
                        )}

                        <td className="py-3 px-3.5 align-top whitespace-nowrap">
                          <div className={statusTone.className}>{statusTone.label}</div>
                        </td>

                        <td className="py-3 px-3.5 align-top max-w-[200px]">
                          {(req.followUpCount || 0) > 0 ? (
                            <div className="space-y-0.5">
                              <div className="inline-flex items-center gap-1 font-semibold text-[#C24E00] whitespace-nowrap">
                                <BellRing className="w-3 h-3 text-[#FF6900]" />
                                Follow-Up #{req.followUpCount}
                              </div>
                              <div className="font-mono tabular-nums text-[11px] text-[#1E1E22] whitespace-nowrap">
                                {formatDateTimeCompact(req.lastFollowUpAt)}
                              </div>
                              {req.lastFollowUpNote && (
                                <div
                                  className="text-[11px] text-[#616164] truncate"
                                  title={req.lastFollowUpNote}
                                >
                                  {req.lastFollowUpNote}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-[#746661]">—</span>
                          )}
                        </td>

                        <td className="py-3 px-3.5 align-top max-w-[180px] text-[#323233]">
                          <span className="line-clamp-2" title={req.accommodationAssigned || '—'}>
                            {req.accommodationAssigned || '—'}
                          </span>
                        </td>

                        <td className="py-3 px-3.5 align-top whitespace-nowrap font-mono tabular-nums text-[11px] text-[#616164]">
                          {formatDateCompact(req.createdAt)}
                        </td>

                        <td className="py-3 px-3.5 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {canFollowUp && onFollowUpRequest && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onFollowUpRequest(req.id);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold border border-[#FF6900] text-[#C24E00] hover:bg-[#FFF4EC] rounded-lg transition-colors cursor-pointer"
                              >
                                <BellRing className="w-3 h-3 text-[#FF6900]" />
                                Follow Up
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectRequest(req.id);
                              }}
                              className="px-2.5 py-1 text-xs font-semibold border border-[#E3E3E3] hover:border-[#1E1E22] hover:bg-[#1E1E22] hover:text-white text-[#1E1E22] rounded-lg transition-colors cursor-pointer"
                            >
                              Open
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
