import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  BellRing,
  Building2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Pencil,
  Plus,
  Save,
  Search,
  Table2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { isDepartmentOnlyUserProfile } from '../config/departmentModules';
import { useAppData } from '../context/AppDataContext';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import {
  deleteRequestFormTemplate,
  saveRequestFormTemplate,
  updateEmployeeRequest,
} from '../services/firestoreService';
import {
  REQUEST_URGENCIES,
  type EmployeeRequestCustomFieldEntry,
  type EmployeeRequestRecord,
  type EmployeeRequestStatus,
  type RequestFormFieldDef,
  type RequestFormTemplateRecord,
  type RequestUrgency,
} from '../types/mobilization';
import { matchesDepartmentScope } from '../utils/textFormat';
import { DepartmentFormEditorModal } from './DepartmentFormEditorModal';

interface DepartmentFormTablesProps {
  initialDepartment?: string;
  initialTemplateId?: string;
  onSelectRequest: (requestId: string) => void;
  onFollowUpRequest?: (requestId: string) => void;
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
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const hours24 = parsed.getHours();
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 || 12;
  const minutes = String(parsed.getMinutes()).padStart(2, '0');
  return `${parsed.getDate()} ${months[parsed.getMonth()]} ${parsed.getFullYear()}, ${hours12}:${minutes} ${period}`;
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

/**
 * Resolves the raw editable value (unformatted dates, empty string instead of '—')
 * for populating the Edit Table Row modal.
 */
function resolveRawFieldValue(
  req: EmployeeRequestRecord,
  field: RequestFormFieldDef
): string {
  const lowerLabel = field.label.trim().toLowerCase();
  if (req.customFields && req.customFields.length > 0) {
    const byLabel = req.customFields.find(
      (cf) => cf.label.trim().toLowerCase() === lowerLabel
    );
    if (byLabel && byLabel.value && byLabel.value !== '—') {
      return byLabel.value;
    }
  }
  const idLower = field.id.toLowerCase();
  if (idLower.includes('leave') || lowerLabel.includes('leave type')) return req.leaveType || '';
  if (idLower === 'startdate' || idLower === 'start_date' || lowerLabel.includes('start date')) {
    return req.startDate || '';
  }
  if (idLower === 'enddate' || idLower === 'end_date' || lowerLabel.includes('end date')) {
    return req.endDate || '';
  }
  if (idLower.includes('return') || lowerLabel.includes('return')) {
    return req.returnToWorkDate || '';
  }
  if (idLower.includes('totaldays') || lowerLabel.includes('total days')) {
    return req.totalDays ? String(req.totalDays) : '';
  }
  if (idLower.includes('flight') || lowerLabel.includes('flight')) {
    return req.flightTicketRequired || '';
  }
  if (idLower.includes('destination') || lowerLabel.includes('destination')) {
    return req.destinationCountry || '';
  }
  if (idLower.includes('reliever') || lowerLabel.includes('reliever')) {
    return req.relieverName || '';
  }
  if (idLower.includes('acc_type') || idLower === 'accommodationtype' || lowerLabel.includes('accommodation type')) {
    return req.accommodationType || '';
  }
  if (idLower.includes('location') || lowerLabel.includes('preferred location')) {
    return req.preferredLocation || '';
  }
  if (idLower.includes('checkin') || idLower.includes('check_in') || lowerLabel.includes('check-in')) {
    return req.checkInDate || '';
  }
  if (idLower.includes('checkout') || idLower.includes('check_out') || lowerLabel.includes('check-out')) {
    return req.checkOutDate || '';
  }
  if (idLower.includes('occupants') || lowerLabel.includes('occupant')) {
    return req.occupantsCount ? String(req.occupantsCount) : '';
  }
  if (idLower.includes('veh_type') || idLower === 'vehicletype' || lowerLabel.includes('vehicle type')) {
    return req.vehicleType || '';
  }
  if (idLower.includes('driver') || lowerLabel.includes('driver')) {
    return req.driverRequired || '';
  }
  if (idLower.includes('pickup') || lowerLabel.includes('pickup')) {
    return req.pickupLocation || '';
  }
  if (idLower.includes('dropoff') || idLower.includes('drop_off') || lowerLabel.includes('drop')) {
    return req.dropOffLocation || '';
  }
  if (idLower.includes('license') || lowerLabel.includes('license')) {
    return req.drivingLicenseNo || '';
  }
  return '';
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

  // Integrated Form Builder modal & quick management state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<RequestFormTemplateRecord | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Inline Table Row Editor modal state
  const [editingRow, setEditingRow] = useState<EmployeeRequestRecord | null>(null);
  const [rowTemplateFields, setRowTemplateFields] = useState<RequestFormFieldDef[]>([]);
  const [rowExtraCustomFields, setRowExtraCustomFields] = useState<{ key: string; label: string }[]>([]);
  const [rowCoreForm, setRowCoreForm] = useState<{
    employeeName: string;
    badgeNo: string;
    position: string;
    projectName: string;
    urgency: RequestUrgency;
    accommodationAssigned: string;
    departmentRemarks: string;
    reason: string;
  }>({
    employeeName: '',
    badgeNo: '',
    position: '',
    projectName: '',
    urgency: 'Normal',
    accommodationAssigned: '',
    departmentRemarks: '',
    reason: '',
  });
  const [rowCustomValues, setRowCustomValues] = useState<Record<string, string>>({});
  const [savingRow, setSavingRow] = useState(false);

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

  const openCreateFormModal = () => {
    setEditingTemplate(null);
    setEditorOpen(true);
  };

  const openEditFormModal = (tpl: RequestFormTemplateRecord) => {
    if (isDepartmentOnlyUser && userDept && !matchesDepartmentScope(tpl.ownerDepartment, userDept)) {
      notify('error', `You can only edit forms created by ${userDept}.`);
      return;
    }
    setEditingTemplate(tpl);
    setEditorOpen(true);
  };

  const handleToggleFormActive = async (tpl: RequestFormTemplateRecord) => {
    if (!profile) return;
    setTogglingId(tpl.id);
    try {
      await saveRequestFormTemplate(
        profile,
        {
          formCode: tpl.formCode,
          title: tpl.title,
          description: tpl.description,
          ownerDepartment: tpl.ownerDepartment,
          category: tpl.category,
          routingFlow: tpl.routingFlow || 'standard',
          active: !tpl.active,
          fields: tpl.fields,
        },
        tpl.id
      );
      notify(
        'success',
        `"${tpl.title}" is now ${!tpl.active ? 'published on Employee Portal' : 'hidden from employees'}.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update form visibility.');
    } finally {
      setTogglingId(null);
    }
  };

  const canEditTemplate = (tpl: RequestFormTemplateRecord): boolean => {
    if (!permissions.canEditCandidate) return false;
    if (!isDepartmentOnlyUser || !userDept) return true;
    return matchesDepartmentScope(tpl.ownerDepartment, userDept);
  };

  const canEditRow = (req: EmployeeRequestRecord): boolean => {
    if (!permissions.canEditCandidate) return false;
    if (!isDepartmentOnlyUser || !userDept) return true;
    return (
      matchesDepartmentScope(req.employeeDepartment, userDept) ||
      matchesDepartmentScope(req.requestedServiceDepartment, userDept) ||
      matchesDepartmentScope(req.concernedDepartment, userDept)
    );
  };

  const openEditRowModal = (req: EmployeeRequestRecord) => {
    if (!canEditRow(req)) {
      notify('error', `You can only edit rows belonging to ${userDept || 'your department'}.`);
      return;
    }
    const matchedTemplate =
      requestFormTemplates.find((tpl) => requestMatchesTemplate(req, tpl)) || null;
    const tplFields = matchedTemplate?.fields || [];
    const tplLabelsLower = new Set(tplFields.map((f) => f.label.trim().toLowerCase()));

    const nextValues: Record<string, string> = {};
    tplFields.forEach((f) => {
      nextValues[f.id] = resolveRawFieldValue(req, f);
    });

    const extraFields: { key: string; label: string }[] = [];
    (req.customFields || []).forEach((cf, idx) => {
      const lower = cf.label.trim().toLowerCase();
      if (!tplLabelsLower.has(lower)) {
        const key = `extra_${idx}`;
        extraFields.push({ key, label: cf.label });
        nextValues[key] = cf.value === '—' ? '' : cf.value;
      }
    });

    setRowTemplateFields(tplFields);
    setRowExtraCustomFields(extraFields);
    setRowCustomValues(nextValues);
    setRowCoreForm({
      employeeName: req.employeeName || '',
      badgeNo: req.badgeNo || '',
      position: req.position || '',
      projectName: req.projectName || '',
      urgency: req.urgency || 'Normal',
      accommodationAssigned: req.accommodationAssigned || '',
      departmentRemarks: req.departmentRemarks || '',
      reason: req.reason || '',
    });
    setEditingRow(req);
  };

  const handleSaveRowEdit = async () => {
    if (!profile || !editingRow) return;
    if (!rowCoreForm.employeeName.trim()) {
      notify('error', 'Employee name cannot be empty.');
      return;
    }

    const updatedCustomFields: EmployeeRequestCustomFieldEntry[] = [
      ...rowTemplateFields.map((f) => ({
        label: f.label,
        value: (rowCustomValues[f.id] ?? '').trim() || '—',
      })),
      ...rowExtraCustomFields.map((cf) => ({
        label: cf.label,
        value: (rowCustomValues[cf.key] ?? '').trim() || '—',
      })),
    ];

    setSavingRow(true);
    try {
      await updateEmployeeRequest(
        profile,
        editingRow,
        {
          employeeName: rowCoreForm.employeeName.trim(),
          badgeNo: rowCoreForm.badgeNo.trim(),
          position: rowCoreForm.position.trim(),
          projectName: rowCoreForm.projectName.trim(),
          urgency: rowCoreForm.urgency,
          accommodationAssigned: rowCoreForm.accommodationAssigned.trim(),
          departmentRemarks: rowCoreForm.departmentRemarks.trim(),
          reason: rowCoreForm.reason.trim(),
          customFields: updatedCustomFields,
        },
        'Table Row Edited',
        `Updated table entry for ${editingRow.requestCode}`
      );
      notify('success', `Updated ${editingRow.requestCode} in table.`);
      setEditingRow(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save row changes.');
    } finally {
      setSavingRow(false);
    }
  };

  const handleDeleteForm = async (tpl: RequestFormTemplateRecord) => {
    if (!profile) return;
    try {
      await deleteRequestFormTemplate(profile, tpl);
      setConfirmDeleteId(null);
      if (selectedFormKey === tpl.id) {
        setSelectedFormKey('ALL');
      }
      notify('success', `"${tpl.title}" removed.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to delete form.');
    }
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
                  ? `${userDept} Forms & Tables`
                  : 'Department Forms & Tables'}
              </h3>
              <span className="text-xs text-[#746661]">
                {isDepartmentOnlyUser && userDept
                  ? `· ${userDept} Department · Build Forms & View Live Tables`
                  : '· Recruitment Full Access · Build Forms & View Live Tables'}
              </span>
            </div>
            <p className="text-xs text-[#616164] mt-0.5">
              {isDepartmentOnlyUser && userDept
                ? `Create, edit, publish, and view live response tables for ${userDept} forms in one place. Select any form below to manage its fields or inspect submissions.`
                : 'Create and manage department request forms and inspect each form’s auto-generated live submission table in one unified workspace.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {permissions.canEditCandidate && (
              <button
                type="button"
                onClick={openCreateFormModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#FF6900] hover:bg-[#E05A00] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                {isDepartmentOnlyUser && userDept ? `Create ${userDept} Form` : 'Create Department Form'}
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
              const isInternal = item.template?.routingFlow === 'internal';
              const isHidden = item.template ? !item.template.active : false;
              const editableTpl =
                scopeMode === 'dept_forms' && item.template && canEditTemplate(item.template)
                  ? item.template
                  : null;
              return (
                <div
                  key={item.key}
                  className={`inline-flex items-stretch rounded-lg border overflow-hidden transition-colors shrink-0 ${
                    isActive
                      ? 'bg-[#FF6900] text-white border-[#FF6900]'
                      : isHidden
                      ? 'bg-[#F6F6F6] text-[#746661] border-dashed border-[#D4D4D8] hover:border-[#BDBDBD]'
                      : 'bg-white text-[#323233] border-[#E3E3E3] hover:border-[#BDBDBD]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFormKey(item.key);
                      setConfirmDeleteId(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 opacity-80" />
                    <span>{item.label}</span>
                    {isInternal && (
                      <span
                        className={`text-[10px] font-bold uppercase ${
                          isActive ? 'text-white/90' : 'text-[#C24E00]'
                        }`}
                      >
                        · Internal
                      </span>
                    )}
                    {isHidden && (
                      <span
                        className={`text-[10px] italic ${
                          isActive ? 'text-white/80' : 'text-[#746661]'
                        }`}
                      >
                        (Hidden)
                      </span>
                    )}
                    <span
                      className={`font-mono tabular-nums text-[11px] ${
                        isActive ? 'text-white/90' : 'text-[#746661]'
                      }`}
                    >
                      ({item.count})
                    </span>
                  </button>
                  {editableTpl && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditFormModal(editableTpl);
                      }}
                      title={`Edit "${item.label}" table columns & settings`}
                      aria-label={`Edit ${item.label} table`}
                      className={`inline-flex items-center justify-center px-2 border-l transition-colors cursor-pointer ${
                        isActive
                          ? 'border-white/25 text-white hover:bg-black/15'
                          : 'border-[#E3E3E3] text-[#746661] hover:text-[#1E1E22] hover:bg-[#F3F3F3]'
                      }`}
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Inline Selected Form Management Bar (Edit / Hide-Publish / Delete) */}
          {scopeMode === 'dept_forms' && activeFormItem?.template && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2 bg-white border border-[#E3E3E3] rounded-lg">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                <span className="font-mono font-bold text-[#FF6900]">
                  {activeFormItem.template.formCode}
                </span>
                <span className="text-[#BDBDBD]">·</span>
                <span className="font-semibold text-[#1E1E22]">
                  {activeFormItem.template.ownerDepartment}
                </span>
                <span className="text-[#BDBDBD]">·</span>
                <span
                  className={`font-semibold ${
                    activeFormItem.template.routingFlow === 'internal'
                      ? 'text-[#C24E00]'
                      : 'text-[#555558]'
                  }`}
                >
                  {activeFormItem.template.routingFlow === 'internal'
                    ? 'Internal (Direct to Employee Dept)'
                    : 'Cross-Department Routing'}
                </span>
                <span className="text-[#BDBDBD]">·</span>
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    activeFormItem.template.active ? 'text-emerald-700' : 'text-[#746661]'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      activeFormItem.template.active ? 'bg-emerald-500' : 'bg-[#BDBDBD]'
                    }`}
                  />
                  {activeFormItem.template.active ? 'Published' : 'Hidden'}
                </span>
              </div>

              {permissions.canEditCandidate &&
                (!isDepartmentOnlyUser ||
                  !userDept ||
                  matchesDepartmentScope(activeFormItem.template.ownerDepartment, userDept)) && (
                  <div className="flex items-center gap-1.5">
                    {confirmDeleteId === activeFormItem.template.id ? (
                      <div className="inline-flex items-center gap-1.5 text-xs">
                        <span className="text-red-700 font-semibold">
                          {activeFormItem.template.isBuiltIn ? 'Hide built-in form?' : 'Delete form?'}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleDeleteForm(activeFormItem.template!)}
                          className="px-2.5 py-1 text-[11px] font-semibold bg-red-600 hover:bg-red-700 text-white rounded-md cursor-pointer"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 text-[11px] text-[#555558] hover:text-[#1E1E22] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditFormModal(activeFormItem.template!)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-[#1E1E22] hover:bg-[#323233] text-white rounded-md cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          Edit Table &amp; Fields
                        </button>
                        <button
                          type="button"
                          disabled={togglingId === activeFormItem.template.id}
                          onClick={() => void handleToggleFormActive(activeFormItem.template!)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border border-[#E3E3E3] text-[#323233] hover:bg-[#F6F6F6] rounded-md cursor-pointer disabled:opacity-50"
                        >
                          {activeFormItem.template.active ? (
                            <>
                              <EyeOff className="w-3 h-3" />
                              Hide
                            </>
                          ) : (
                            <>
                              <Eye className="w-3 h-3" />
                              Publish
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(activeFormItem.template!.id)}
                          aria-label={`Delete ${activeFormItem.template.title}`}
                          className="p-1.5 text-[#746661] hover:text-red-600 hover:bg-red-50 rounded-md cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                )}
            </div>
          )}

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
            {permissions.canEditCandidate && (
              <button
                type="button"
                onClick={openCreateFormModal}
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
                            {canEditRow(req) && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openEditRowModal(req);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold border border-[#E3E3E3] text-[#323233] hover:border-[#1E1E22] hover:bg-[#F6F6F6] rounded-lg transition-colors cursor-pointer"
                                title="Edit this table row"
                              >
                                <Pencil className="w-3 h-3" />
                                Edit
                              </button>
                            )}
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

      {/* Inline Table Row Editor Modal */}
      {editingRow && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => !savingRow && setEditingRow(null)}
        >
          <div
            className="bg-white border border-[#E3E3E3] rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E3E3E3] bg-[#FAFAFA]">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-[#FF6900]">
                    {editingRow.requestCode}
                  </span>
                  <h4 className="font-display text-sm font-bold text-[#1E1E22]">
                    Edit Table Row
                  </h4>
                </div>
                <p className="text-xs text-[#616164] mt-0.5">
                  {editingRow.formTitle || editingRow.requestType} · {editingRow.employeeDepartment}
                </p>
              </div>
              <button
                type="button"
                disabled={savingRow}
                onClick={() => setEditingRow(null)}
                className="p-1.5 text-[#746661] hover:text-[#1E1E22] rounded-lg cursor-pointer"
                aria-label="Close edit row modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {/* Employee & Request Details */}
              <div className="space-y-3">
                <h5 className="text-[11px] font-bold uppercase tracking-wider text-[#746661]">
                  Employee &amp; Request Details
                </h5>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#323233] mb-1">
                      Employee Name *
                    </label>
                    <input
                      type="text"
                      value={rowCoreForm.employeeName}
                      onChange={(e) =>
                        setRowCoreForm((prev) => ({ ...prev, employeeName: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#323233] mb-1">
                      Badge No.
                    </label>
                    <input
                      type="text"
                      value={rowCoreForm.badgeNo}
                      onChange={(e) =>
                        setRowCoreForm((prev) => ({ ...prev, badgeNo: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#323233] mb-1">
                      Position
                    </label>
                    <input
                      type="text"
                      value={rowCoreForm.position}
                      onChange={(e) =>
                        setRowCoreForm((prev) => ({ ...prev, position: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#323233] mb-1">
                      Project / Site
                    </label>
                    <input
                      type="text"
                      value={rowCoreForm.projectName}
                      onChange={(e) =>
                        setRowCoreForm((prev) => ({ ...prev, projectName: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#323233] mb-1">
                      Urgency
                    </label>
                    <select
                      value={rowCoreForm.urgency}
                      onChange={(e) =>
                        setRowCoreForm((prev) => ({
                          ...prev,
                          urgency: e.target.value as RequestUrgency,
                        }))
                      }
                      className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    >
                      {REQUEST_URGENCIES.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#323233] mb-1">
                      Fulfillment / Reference
                    </label>
                    <input
                      type="text"
                      value={rowCoreForm.accommodationAssigned}
                      onChange={(e) =>
                        setRowCoreForm((prev) => ({
                          ...prev,
                          accommodationAssigned: e.target.value,
                        }))
                      }
                      placeholder="Ref #, room, plate, ticket..."
                      className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>
                </div>
              </div>

              {/* Dynamic Form Table Columns */}
              {(rowTemplateFields.length > 0 || rowExtraCustomFields.length > 0) && (
                <div className="space-y-3 pt-3 border-t border-[#EFEFEF]">
                  <h5 className="text-[11px] font-bold uppercase tracking-wider text-[#746661]">
                    Form Table Columns
                  </h5>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {rowTemplateFields.map((field) => {
                      const val = rowCustomValues[field.id] ?? '';
                      const isFullWidth = field.type === 'textarea';
                      return (
                        <div key={field.id} className={isFullWidth ? 'sm:col-span-2' : ''}>
                          <label className="block text-xs font-semibold text-[#323233] mb-1">
                            {field.label}
                            {field.required && <span className="text-[#FF6900] ml-0.5">*</span>}
                          </label>
                          {field.type === 'textarea' ? (
                            <textarea
                              rows={2}
                              value={val}
                              onChange={(e) =>
                                setRowCustomValues((prev) => ({
                                  ...prev,
                                  [field.id]: e.target.value,
                                }))
                              }
                              className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                            />
                          ) : field.type === 'select' && (field.options || []).length > 0 ? (
                            <select
                              value={val}
                              onChange={(e) =>
                                setRowCustomValues((prev) => ({
                                  ...prev,
                                  [field.id]: e.target.value,
                                }))
                              }
                              className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                            >
                              <option value="">Select...</option>
                              {val && !(field.options || []).includes(val) && (
                                <option value={val}>{val}</option>
                              )}
                              {(field.options || []).map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          ) : field.type === 'checkbox' ? (
                            <select
                              value={val}
                              onChange={(e) =>
                                setRowCustomValues((prev) => ({
                                  ...prev,
                                  [field.id]: e.target.value,
                                }))
                              }
                              className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                            >
                              <option value="">—</option>
                              <option value="Yes">Yes</option>
                              <option value="No">No</option>
                            </select>
                          ) : (
                            <input
                              type={
                                field.type === 'date'
                                  ? 'date'
                                  : field.type === 'number'
                                  ? 'number'
                                  : 'text'
                              }
                              value={val}
                              onChange={(e) =>
                                setRowCustomValues((prev) => ({
                                  ...prev,
                                  [field.id]: e.target.value,
                                }))
                              }
                              className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                            />
                          )}
                        </div>
                      );
                    })}

                    {rowExtraCustomFields.map((cf) => (
                      <div key={cf.key}>
                        <label className="block text-xs font-semibold text-[#323233] mb-1">
                          {cf.label}
                        </label>
                        <input
                          type="text"
                          value={rowCustomValues[cf.key] ?? ''}
                          onChange={(e) =>
                            setRowCustomValues((prev) => ({
                              ...prev,
                              [cf.key]: e.target.value,
                            }))
                          }
                          className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Notes & Department Remarks */}
              <div className="space-y-3 pt-3 border-t border-[#EFEFEF]">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#323233] mb-1">
                      Reason / Notes
                    </label>
                    <textarea
                      rows={2}
                      value={rowCoreForm.reason}
                      onChange={(e) =>
                        setRowCoreForm((prev) => ({ ...prev, reason: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#323233] mb-1">
                      Department Remarks
                    </label>
                    <textarea
                      rows={2}
                      value={rowCoreForm.departmentRemarks}
                      onChange={(e) =>
                        setRowCoreForm((prev) => ({ ...prev, departmentRemarks: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-[#E3E3E3] bg-[#FAFAFA]">
              <button
                type="button"
                disabled={savingRow}
                onClick={() => setEditingRow(null)}
                className="px-3.5 py-2 text-xs font-semibold border border-[#E3E3E3] text-[#323233] hover:bg-[#F3F3F3] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingRow}
                onClick={() => void handleSaveRowEdit()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#FF6900] hover:bg-[#E05A00] disabled:opacity-50 text-white rounded-lg cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {savingRow ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Integrated Create / Edit Department Request Form Modal */}
      <DepartmentFormEditorModal
        open={editorOpen}
        editingTemplate={editingTemplate}
        presetDepartment={effectiveSelectedDept === 'ALL' ? '' : effectiveSelectedDept}
        onClose={() => {
          setEditorOpen(false);
          setEditingTemplate(null);
        }}
        onSaved={(savedId, savedOwnerDept) => {
          if (!isDepartmentOnlyUser && savedOwnerDept) {
            setSelectedDept(savedOwnerDept);
          }
          setScopeMode('dept_forms');
          setSelectedFormKey(savedId);
        }}
        onDeleted={(deletedId) => {
          if (selectedFormKey === deletedId) {
            setSelectedFormKey('ALL');
          }
          setConfirmDeleteId(null);
        }}
      />
    </div>
  );
}
