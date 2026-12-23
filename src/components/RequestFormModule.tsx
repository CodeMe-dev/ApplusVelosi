import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BedDouble,
  BellRing,
  Calendar,
  Car,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  Mail,
  MailCheck,
  MapPin,
  MessageSquare,
  MessageSquarePlus,
  Plane,
  Play,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Send,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { isDepartmentOnlyUserProfile } from '../config/departmentModules';
import { useAppData } from '../context/AppDataContext';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import {
  addEmployeeRequestComment,
  deleteEmployeeRequest,
  sendEmployeeRequestFollowUp,
  updateEmployeeRequest,
} from '../services/firestoreService';
import {
  DEFAULT_CONCERNED_DEPT_BY_TYPE,
  EMPLOYEE_REQUEST_TYPES,
  type EmployeeRequestCommentEntry,
  type EmployeeRequestRecord,
  type EmployeeRequestStatus,
  type EmployeeRequestType,
} from '../types/mobilization';
import { matchesDepartmentScope } from '../utils/textFormat';
import {
  buildCompletedRequestEmailHtml,
  buildOutlookWebComposeUrl,
  buildSafeMailtoUrl,
  copyTextReliably,
  downloadCompletedRequestEml,
  downloadPrintableRequestHtml,
  printRequestDocument,
} from '../utils/requestPrintAndEmail';
import { DepartmentFormTables } from './DepartmentFormTables';
import { DepartmentStatusTracker } from './DepartmentStatusTracker';
import { extractPlainEmailsString } from '../utils/probationReminders';
import {
  RecipientDirectoryInput,
  buildDirectoryContactOptions,
} from './RecipientDirectoryInput';

interface RequestFormModuleProps {
  initialSelectedId?: string | null;
  onClearInitialSelection?: () => void;
  onOpenStandalonePortal?: () => void;
}

type ActiveViewTab = 'queue' | 'tables' | 'dept_status';

function formatDateTimeShort(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const hours24 = d.getHours();
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 || 12;
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}, ${hours12}:${minutes} ${period}`;
}

function toLocalDateTimeInputValue(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function formatDateOnly(val: string): string {
  if (!val) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(val)) {
    const [y, m, day] = val.split('-').map(Number);
    const d = new Date(y, m - 1, day);
    return d.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return val;
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function getStatusVisual(status: EmployeeRequestStatus): {
  dot: string;
  text: string;
  shortLabel: string;
  stepIndex: number;
} {
  switch (status) {
    case 'Pending Department Review':
      return {
        dot: 'bg-amber-500',
        text: 'text-amber-800',
        shortLabel: 'Pending Dept Review',
        stepIndex: 1,
      };
    case 'Sent to Concerned Department':
      return {
        dot: 'bg-[#FF6900]',
        text: 'text-[#C24E00]',
        shortLabel: 'Sent to Concerned Dept',
        stepIndex: 2,
      };
    case 'In Progress':
      return {
        dot: 'bg-blue-600',
        text: 'text-blue-800',
        shortLabel: 'On Process',
        stepIndex: 2,
      };
    case 'Revise Requested':
      return {
        dot: 'bg-orange-500',
        text: 'text-orange-700',
        shortLabel: 'Revise Requested',
        stepIndex: 1,
      };
    case 'Returned to Department (Done)':
      return {
        dot: 'bg-teal-600',
        text: 'text-teal-800',
        shortLabel: 'Done · Returned to Dept',
        stepIndex: 3,
      };
    case 'Completed':
      return {
        dot: 'bg-emerald-600',
        text: 'text-emerald-800',
        shortLabel: 'Completed',
        stepIndex: 4,
      };
    case 'Rejected':
      return {
        dot: 'bg-red-600',
        text: 'text-red-700',
        shortLabel: 'Rejected',
        stepIndex: 0,
      };
  }
}

function buildStatusCommentsWithEntry(
  existing: EmployeeRequestRecord,
  authorName: string,
  department: string,
  actionStatus: EmployeeRequestStatus,
  comment: string
): EmployeeRequestCommentEntry[] {
  const cleanComment = comment.trim();
  const base = existing.statusComments || [];
  if (!cleanComment) return base;
  const entry: EmployeeRequestCommentEntry = {
    id: `cmt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    authorName: authorName.trim() || 'Team Member',
    department: department.trim() || 'General',
    actionStatus,
    comment: cleanComment.slice(0, 600),
    createdAt: new Date().toISOString(),
  };
  return [...base, entry].slice(-30);
}

function getFormTypeSummary(req: EmployeeRequestRecord): {
  headline: string;
  subline: string;
} {
  if (req.customFields && req.customFields.length > 0) {
    const filled = req.customFields.filter((f) => f.value && f.value !== '—');
    const first = filled[0] ? `${filled[0].label}: ${filled[0].value}` : req.formTitle || 'Custom Form';
    const rest = filled
      .slice(1, 3)
      .map((f) => `${f.label}: ${f.value}`)
      .join(' · ');
    return {
      headline: first,
      subline: rest || (req.requestedServiceDepartment ? `Form by ${req.requestedServiceDepartment}` : '—'),
    };
  }
  if (req.requestType === 'Vacation') {
    return {
      headline: `${req.leaveType || 'Leave'}${req.totalDays ? ` · ${req.totalDays}d` : ''}`,
      subline: `${formatDateOnly(req.startDate)}${req.endDate ? ` → ${formatDateOnly(req.endDate)}` : ''}${
        req.flightTicketRequired === 'Yes' ? ' · Flight Ticket' : ''
      }`,
    };
  }
  if (req.requestType === 'Vehicle') {
    return {
      headline: `${req.vehicleType || 'Vehicle'}${req.driverRequired ? ` · ${req.driverRequired}` : ''}`,
      subline: `${formatDateOnly(req.startDate)}${
        req.pickupLocation || req.dropOffLocation
          ? ` · ${req.pickupLocation || 'Origin'} → ${req.dropOffLocation || 'Destination'}`
          : ''
      }`,
    };
  }
  return {
    headline: `${req.accommodationType || 'Accommodation'}${
      req.preferredLocation ? ` · ${req.preferredLocation}` : ''
    }`,
    subline: `Check-in ${formatDateOnly(req.checkInDate)}${
      req.checkOutDate ? ` → ${formatDateOnly(req.checkOutDate)}` : ''
    }${req.occupantsCount > 1 ? ` · ${req.occupantsCount} pax` : ''}`,
  };
}

function getFulfillmentFieldLabel(type: EmployeeRequestType): {
  label: string;
  placeholder: string;
} {
  if (type === 'Vacation') {
    return {
      label: 'Leave Approval / Flight Ticket Ref',
      placeholder: 'e.g. Leave Approved · Exit Re-Entry #ERE-8821 · Ticket Confirmed',
    };
  }
  if (type === 'Vehicle') {
    return {
      label: 'Assigned Vehicle / Plate No. / Driver',
      placeholder: 'e.g. Toyota Prado · Plate ABC-4412 · Driver: Khalid',
    };
  }
  if (type === 'Accommodation') {
    return {
      label: 'Assigned Camp / Building / Room No.',
      placeholder: 'e.g. Jubail Camp · Block B · Room 204',
    };
  }
  return {
    label: 'Completion / Delivery Reference',
    placeholder: 'e.g. Document Issued #HR-402 / Asset Tag #IT-221 / Approved Ref',
  };
}

export function RequestFormModule({
  initialSelectedId,
  onClearInitialSelection,
  onOpenStandalonePortal,
}: RequestFormModuleProps) {
  const {
    profile,
    permissions,
    employeeRequests,
    requestFormTemplates,
    departmentDirectory,
    usersList,
    activateModuleData,
    notify,
    settings,
  } = useAppData();

  const directoryContactOptions = useMemo(
    () => buildDirectoryContactOptions(departmentDirectory, usersList),
    [departmentDirectory, usersList]
  );

  useEffect(() => {
    activateModuleData('department_directory');
  }, [activateModuleData]);

  const isDepartmentOnlyUser = isDepartmentOnlyUserProfile(profile);
  const userDept = (profile?.department || '').trim();
  const canProcessRequests = Boolean(profile);

  const [activeTab, setActiveTab] = useState<ActiveViewTab>('queue');
  const [typeFilter, setTypeFilter] = useState<'ALL' | EmployeeRequestType>('ALL');
  const [stageFilter, setStageFilter] = useState<'ALL' | EmployeeRequestStatus>('ALL');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (isDepartmentOnlyUser) {
      setDeptFilter('ALL');
    }
  }, [isDepartmentOnlyUser, userDept]);

  // Department users only see forms created/owned by their own department; Recruitment (Owner) sees all
  const scopedTemplates = useMemo(() => {
    if (!isDepartmentOnlyUser || !userDept) return requestFormTemplates;
    return requestFormTemplates.filter((t) =>
      matchesDepartmentScope(t.ownerDepartment, userDept)
    );
  }, [requestFormTemplates, isDepartmentOnlyUser, userDept]);

  // Department users only see requests filed by their department, routed to their department, or submitted via their own forms
  const scopedRequests = useMemo(() => {
    if (!isDepartmentOnlyUser || !userDept) return employeeRequests;
    return employeeRequests.filter((r) => {
      if (
        matchesDepartmentScope(r.employeeDepartment, userDept) ||
        matchesDepartmentScope(r.concernedDepartment, userDept) ||
        matchesDepartmentScope(r.requestedServiceDepartment, userDept)
      ) {
        return true;
      }
      return scopedTemplates.some(
        (tpl) =>
          (r.formTemplateId && r.formTemplateId === tpl.id) ||
          (r.formTitle &&
            r.formTitle.trim().toLowerCase() === tpl.title.trim().toLowerCase())
      );
    });
  }, [employeeRequests, isDepartmentOnlyUser, userDept, scopedTemplates]);

  // Selected request modal state
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [rejectMode, setRejectMode] = useState(false);
  const [reviseMode, setReviseMode] = useState(false);

  // Workflow inputs inside detail modal
  const [reviewerName, setReviewerName] = useState('');
  const [deptRemarks, setDeptRemarks] = useState('');
  const [targetConcernedDept, setTargetConcernedDept] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [fulfillmentRef, setFulfillmentRef] = useState('');
  const [concernedRemarks, setConcernedRemarks] = useState('');
  const [ackByName, setAckByName] = useState('');
  const [ackNotes, setAckNotes] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [revisionNotesInput, setRevisionNotesInput] = useState('');
  const [revisionResponseInput, setRevisionResponseInput] = useState('');
  const [newCommentText, setNewCommentText] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [followUpMessage, setFollowUpMessage] = useState('');
  const [followUpDateTime, setFollowUpDateTime] = useState(() => toLocalDateTimeInputValue());

  // Share completed request info with employee via email state
  const [shareEmailTo, setShareEmailTo] = useState('');
  const [shareEmailSubject, setShareEmailSubject] = useState('');
  const [shareEmailBody, setShareEmailBody] = useState('');
  const [sharingEmail, setSharingEmail] = useState(false);
  const [emailShareFeedback, setEmailShareFeedback] = useState('');
  const [copiedEmailText, setCopiedEmailText] = useState(false);
  const [printingRequest, setPrintingRequest] = useState(false);
  const emailShareSectionRef = useRef<HTMLDivElement | null>(null);
  const scrollToEmailShareRef = useRef(false);

  // Quick Follow-Up modal (triggered from Requests Queue or Form Tables row "Follow Up" button)
  const [quickFollowUpRequestId, setQuickFollowUpRequestId] = useState<string | null>(null);
  const [quickFollowUpNote, setQuickFollowUpNote] = useState('');
  const [quickFollowUpDateTime, setQuickFollowUpDateTime] = useState(() =>
    toLocalDateTimeInputValue()
  );
  const [quickFollowUpBusy, setQuickFollowUpBusy] = useState(false);

  // Open request if navigated from Global Search
  useEffect(() => {
    if (initialSelectedId) {
      setSelectedRequestId(initialSelectedId);
      setActiveTab('queue');
      onClearInitialSelection?.();
    }
  }, [initialSelectedId, onClearInitialSelection]);

  const directoryContacts = useMemo(() => {
    return departmentDirectory.length > 0
      ? departmentDirectory
      : DEPARTMENT_DIRECTORY_SEED.map((r) => ({
          ...r,
          id: `dept_${String(r.rowOrder).padStart(4, '0')}`,
          createdBy: '',
          updatedBy: '',
          createdAt: '',
          updatedAt: '',
        }));
  }, [departmentDirectory]);

  // Official reference departments strictly from the Department Nav directory (preserving order)
  const referenceDepartments = useMemo(() => {
    const list: string[] = [];
    const seen = new Set<string>();
    directoryContacts.forEach((c) => {
      const name = c.department.trim();
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        list.push(name);
      }
    });
    return list;
  }, [directoryContacts]);

  const departmentOptions = useMemo(() => [...referenceDepartments], [referenceDepartments]);

  const findDepartmentApprovers = (deptName: string) => {
    const target = deptName.trim().toLowerCase();
    if (!target) return [];
    return directoryContacts.filter(
      (c) =>
        c.department.trim().toLowerCase() === target &&
        (c.role === 'HOD' || c.role === 'Manager')
    );
  };

  const findDepartmentMembers = (deptName: string) => {
    const target = deptName.trim().toLowerCase();
    if (!target) return [];
    return directoryContacts.filter(
      (c) => c.department.trim().toLowerCase() === target
    );
  };

  const buildCompletedEmailDraft = (req: EmployeeRequestRecord, senderName: string) => {
    const formName = req.formTitle || `${req.requestType} Form`;
    const subject = `[${req.requestCode}] ${formName} — Completed`;
    const detailLines: string[] = [];
    if (req.customFields && req.customFields.length > 0) {
      req.customFields
        .filter((cf) => cf.value && cf.value !== '—')
        .forEach((cf) => detailLines.push(`- ${cf.label}: ${cf.value}`));
    }
    const closingNotes =
      req.deptAcknowledgmentNotes || req.concernedDeptRemarks || req.departmentRemarks || '';
    const processedByDept = req.concernedDepartment || req.employeeDepartment;
    const completedAtText = req.deptAcknowledgedAt
      ? formatDateTimeShort(req.deptAcknowledgedAt)
      : req.concernedDeptCompletedAt
      ? formatDateTimeShort(req.concernedDeptCompletedAt)
      : formatDateTimeShort(req.updatedAt);

    const lines = [
      `Dear ${req.employeeName},`,
      '',
      `Your request (${req.requestCode} — ${formName}) has been completed.`,
      '',
      'REQUEST SUMMARY',
      `- Reference Code: ${req.requestCode}`,
      `- Form: ${formName}`,
      `- Employee: ${req.employeeName}${req.badgeNo ? ` (Badge #${req.badgeNo})` : ''}`,
      `- Department: ${req.employeeDepartment}`,
      `- Processed By: ${processedByDept}`,
      `- Status: ${req.status}`,
      `- Completed On: ${completedAtText}`,
      ...(req.accommodationAssigned ? [`- Fulfillment / Reference: ${req.accommodationAssigned}`] : []),
      ...(detailLines.length > 0 ? ['', 'SUBMITTED DETAILS', ...detailLines] : []),
      ...(closingNotes ? ['', 'DEPARTMENT NOTES / INSTRUCTIONS', closingNotes] : []),
      '',
      'Best regards,',
      senderName || profile?.displayName || req.employeeDepartment,
      `${req.employeeDepartment} Department · ${settings.organizationName}`,
    ];

    return {
      to: (req.email || '').trim(),
      subject,
      body: lines.join('\n'),
    };
  };

  const selectedRequest = useMemo(
    () => scopedRequests.find((r) => r.id === selectedRequestId) ?? null,
    [scopedRequests, selectedRequestId]
  );

  // Sync modal fields whenever selectedRequest changes
  useEffect(() => {
    if (!selectedRequest) return;
    const approvers = findDepartmentApprovers(selectedRequest.employeeDepartment);
    const defaultReviewer =
      selectedRequest.departmentReviewerName ||
      profile?.displayName ||
      selectedRequest.departmentHODName ||
      approvers[0]?.name ||
      '';
    setReviewerName(defaultReviewer);
    setDeptRemarks(selectedRequest.departmentRemarks || '');
    setTargetConcernedDept(
      selectedRequest.concernedDepartment || selectedRequest.requestedServiceDepartment || ''
    );
    setAssignedTo(selectedRequest.assignedTo || profile?.displayName || '');
    setFulfillmentRef(selectedRequest.accommodationAssigned || '');
    setConcernedRemarks(selectedRequest.concernedDeptRemarks || '');
    setAckByName(
      selectedRequest.deptAcknowledgedBy ||
        profile?.displayName ||
        selectedRequest.departmentReviewerName ||
        approvers[0]?.name ||
        ''
    );
    setAckNotes(selectedRequest.deptAcknowledgmentNotes || '');
    setRejectionReason(selectedRequest.rejectionReason || '');
    setRevisionNotesInput(selectedRequest.revisionNotes || '');
    setRevisionResponseInput('');
    setNewCommentText('');
    setFollowUpMessage('');
    setFollowUpDateTime(toLocalDateTimeInputValue());
    const emailDraft = buildCompletedEmailDraft(selectedRequest, defaultReviewer);
    setShareEmailTo(emailDraft.to);
    setShareEmailSubject(emailDraft.subject);
    setShareEmailBody(emailDraft.body);
    setEmailShareFeedback('');
    setCopiedEmailText(false);
    setRejectMode(false);
    setReviseMode(false);
    setConfirmDelete(false);
    if (scrollToEmailShareRef.current) {
      scrollToEmailShareRef.current = false;
      window.setTimeout(() => {
        emailShareSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRequest?.id, selectedRequest?.status]);

  const quickFollowUpRequest = useMemo(
    () => scopedRequests.find((r) => r.id === quickFollowUpRequestId) ?? null,
    [scopedRequests, quickFollowUpRequestId]
  );

  const openQuickFollowUp = (requestId: string) => {
    setQuickFollowUpRequestId(requestId);
    setQuickFollowUpNote('');
    setQuickFollowUpDateTime(toLocalDateTimeInputValue());
  };

  // Summary metrics
  const metrics = useMemo(() => {
    let pendingDept = 0;
    let sentConcerned = 0;
    let inProgress = 0;
    let reviseRequested = 0;
    let returnedDone = 0;
    let completed = 0;
    let rejected = 0;
    for (const r of scopedRequests) {
      if (r.status === 'Pending Department Review') pendingDept++;
      else if (r.status === 'Sent to Concerned Department') sentConcerned++;
      else if (r.status === 'In Progress') inProgress++;
      else if (r.status === 'Revise Requested') reviseRequested++;
      else if (r.status === 'Returned to Department (Done)') returnedDone++;
      else if (r.status === 'Completed') completed++;
      else if (r.status === 'Rejected') rejected++;
    }
    return {
      total: scopedRequests.length,
      pendingDept,
      sentConcerned,
      inProgress,
      reviseRequested,
      returnedDone,
      completed,
      rejected,
    };
  }, [scopedRequests]);

  // Filtered queue rows
  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedRequests.filter((r) => {
      if (typeFilter !== 'ALL' && r.requestType !== typeFilter) return false;
      if (stageFilter !== 'ALL' && r.status !== stageFilter) return false;
      if (
        !isDepartmentOnlyUser &&
        deptFilter !== 'ALL' &&
        !matchesDepartmentScope(r.employeeDepartment, deptFilter)
      ) {
        return false;
      }
      if (q) {
        const hay = [
          r.requestCode,
          r.requestType,
          r.formTitle,
          r.requestedServiceDepartment,
          r.employeeName,
          r.email,
          r.badgeNo,
          r.employeeDepartment,
          r.concernedDepartment,
          r.preferredLocation,
          r.accommodationType,
          r.leaveType,
          r.vehicleType,
          r.pickupLocation,
          r.dropOffLocation,
          r.accommodationAssigned,
          r.projectName,
          ...(r.customFields || []).map((cf) => `${cf.label} ${cf.value}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedRequests, typeFilter, stageFilter, deptFilter, searchQuery, isDepartmentOnlyUser]);

  const handleCopyPortalLink = async () => {
    const url = `${window.location.origin}${window.location.pathname}?portal=request`;
    try {
      await navigator.clipboard.writeText(url);
      notify('success', 'Employee Request Web Page link copied to clipboard.');
    } catch {
      notify('info', `Portal Link: ${url}`);
    }
  };

  // Stage 2 -> Stage 3: Employee Department approves & forwards to Concerned Department
  const handleDepartmentApprove = async () => {
    if (!profile || !selectedRequest) return;
    const destinationDept = targetConcernedDept.trim();
    if (!destinationDept) {
      notify(
        'error',
        'Please select which Concerned Department to send this request to after approval.'
      );
      return;
    }
    setActionBusy(true);
    try {
      const reviewer = reviewerName.trim() || profile.displayName;
      const statusComments = buildStatusCommentsWithEntry(
        selectedRequest,
        reviewer,
        selectedRequest.employeeDepartment,
        'Sent to Concerned Department',
        deptRemarks.trim()
      );
      await updateEmployeeRequest(
        profile,
        selectedRequest,
        {
          status: 'Sent to Concerned Department',
          departmentReviewerName: reviewer,
          departmentReviewedAt: new Date().toISOString(),
          departmentRemarks: deptRemarks.trim(),
          concernedDepartment: destinationDept,
          rejectionReason: '',
          revisionNotes: '',
          statusComments,
        },
        'Department Approved & Sent to Concerned Dept',
        `Approved by ${reviewer} (${selectedRequest.employeeDepartment}) → Sent to ${destinationDept}`
      );
      notify(
        'success',
        `${selectedRequest.requestCode} approved and sent to ${destinationDept}.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to approve request.');
    } finally {
      setActionBusy(false);
    }
  };

  // Internal Direct Approval & Completion (for forms with Internal routing flow)
  const handleInternalApproveComplete = async () => {
    if (!profile || !selectedRequest) return;
    setActionBusy(true);
    try {
      const reviewer = reviewerName.trim() || profile.displayName;
      const deptName = selectedRequest.employeeDepartment || profile.department || 'Department';
      const nowIso = new Date().toISOString();
      const remarkText =
        deptRemarks.trim() || `Approved & completed directly by ${reviewer} (${deptName}).`;
      const statusComments = buildStatusCommentsWithEntry(
        selectedRequest,
        reviewer,
        deptName,
        'Completed',
        remarkText
      );
      await updateEmployeeRequest(
        profile,
        selectedRequest,
        {
          status: 'Completed',
          departmentReviewerName: reviewer,
          departmentReviewedAt: nowIso,
          departmentRemarks: deptRemarks.trim(),
          concernedDepartment: deptName,
          assignedTo: reviewer,
          concernedDeptStartedAt: nowIso,
          concernedDeptCompletedAt: nowIso,
          deptAcknowledgedBy: reviewer,
          deptAcknowledgedAt: nowIso,
          deptAcknowledgmentNotes: deptRemarks.trim(),
          rejectionReason: '',
          revisionNotes: '',
          statusComments,
        },
        'Internal Request Approved & Completed',
        `Approved & completed directly inside ${deptName} by ${reviewer}`
      );
      notify(
        'success',
        `${selectedRequest.requestCode} approved and completed directly by ${deptName}.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to complete internal request.');
    } finally {
      setActionBusy(false);
    }
  };

  // Direct Department Processing (any department member starts processing request immediately)
  const handleDepartmentProcess = async () => {
    if (!profile || !selectedRequest) return;
    setActionBusy(true);
    try {
      const processor = reviewerName.trim() || profile.displayName;
      const handlingDept =
        targetConcernedDept.trim() ||
        selectedRequest.requestedServiceDepartment ||
        selectedRequest.employeeDepartment ||
        profile.department ||
        'Department';
      const nowIso = new Date().toISOString();
      const remarkText =
        deptRemarks.trim() || `Started processing by ${processor} (${handlingDept}).`;
      const statusComments = buildStatusCommentsWithEntry(
        selectedRequest,
        processor,
        handlingDept,
        'In Progress',
        remarkText
      );
      await updateEmployeeRequest(
        profile,
        selectedRequest,
        {
          status: 'In Progress',
          departmentReviewerName: processor,
          departmentReviewedAt: selectedRequest.departmentReviewedAt || nowIso,
          departmentRemarks: deptRemarks.trim(),
          concernedDepartment: handlingDept,
          assignedTo: processor,
          concernedDeptStartedAt: selectedRequest.concernedDeptStartedAt || nowIso,
          rejectionReason: '',
          revisionNotes: '',
          statusComments,
        },
        'Department Member Started Processing',
        `Processing started by ${processor} (${handlingDept})`
      );
      setRejectMode(false);
      setReviseMode(false);
      notify(
        'success',
        `${selectedRequest.requestCode} is now On Process (${processor} · ${handlingDept}).`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to process request.');
    } finally {
      setActionBusy(false);
    }
  };

  // Validate completed email inputs
  const validateCompletedEmailInputs = (): { recipient: string; subject: string; body: string } | null => {
    if (!selectedRequest) return null;
    const recipient = extractPlainEmailsString(shareEmailTo);
    if (!recipient) {
      const msg = 'Please enter a valid employee email address.';
      setEmailShareFeedback(msg);
      notify('error', msg);
      return null;
    }
    const subject =
      shareEmailSubject.trim() ||
      `[${selectedRequest.requestCode}] ${selectedRequest.formTitle || selectedRequest.requestType} — Completed`;
    const body = shareEmailBody.trim();
    return { recipient, subject, body };
  };

  // Log completed email share in the request timeline
  const logCompletedEmailShare = async (
    channelLabel: string,
    recipient: string,
    subject: string,
    feedbackMsg: string
  ) => {
    if (!profile || !selectedRequest) return;
    setEmailShareFeedback(feedbackMsg);
    setSharingEmail(true);
    try {
      const senderDept = userDept || selectedRequest.employeeDepartment || profile.department || 'Department';
      await addEmployeeRequestComment(
        profile,
        selectedRequest,
        `Shared completed request details with employee via email (${channelLabel} · ${recipient}). Subject: "${subject}"`,
        selectedRequest.status,
        senderDept
      );
      notify('success', feedbackMsg);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Email prepared, but unable to log share note.');
    } finally {
      setSharingEmail(false);
    }
  };

  // Download ready-to-send Classic Outlook / Apple Mail .eml draft (works in all browsers & iframes)
  const handleDownloadCompletedEml = async () => {
    if (!selectedRequest) return;
    const validated = validateCompletedEmailInputs();
    if (!validated) return;
    const htmlBody = buildCompletedRequestEmailHtml(
      selectedRequest,
      settings.organizationName,
      validated.body
    );
    const fileName = downloadCompletedRequestEml({
      to: validated.recipient,
      subject: validated.subject,
      plainBody: validated.body,
      htmlBody,
      requestCode: selectedRequest.requestCode,
    });
    await copyTextReliably(
      `To: ${validated.recipient}\nSubject: ${validated.subject}\n\n${validated.body}`
    );
    await logCompletedEmailShare(
      'Outlook Draft .eml',
      validated.recipient,
      validated.subject,
      `Downloaded Outlook email draft "${fileName}" for ${validated.recipient} (double-click to open in Outlook) and copied text.`
    );
  };

  const handleCopyCompletedEmail = async () => {
    if (!selectedRequest) return;
    const fullText = `To: ${shareEmailTo.trim()}\nSubject: ${shareEmailSubject.trim()}\n\n${shareEmailBody.trim()}`;
    const ok = await copyTextReliably(fullText);
    if (ok) {
      setCopiedEmailText(true);
      setEmailShareFeedback(`Copied email message for ${shareEmailTo.trim() || selectedRequest.employeeName} to clipboard.`);
      notify('success', `Copied completed email message for ${selectedRequest.employeeName}.`);
      window.setTimeout(() => setCopiedEmailText(false), 2500);
    } else {
      setEmailShareFeedback('Select and copy the text from the message box above.');
      notify('info', 'Select and copy the email text from the message box.');
    }
  };

  // Stage 3a: Concerned Department sets request to On Process (In Progress)
  const handleConcernedStart = async () => {
    if (!profile || !selectedRequest) return;
    setActionBusy(true);
    try {
      const actorName = assignedTo.trim() || profile.displayName;
      const concernedDept =
        selectedRequest.concernedDepartment ||
        selectedRequest.requestedServiceDepartment ||
        profile.department ||
        'Concerned Department';
      const commentBody =
        concernedRemarks.trim() || `Marked On Process by ${actorName} (${concernedDept}).`;
      const statusComments = buildStatusCommentsWithEntry(
        selectedRequest,
        actorName,
        concernedDept,
        'In Progress',
        commentBody
      );
      await updateEmployeeRequest(
        profile,
        selectedRequest,
        {
          status: 'In Progress',
          concernedDepartment: concernedDept,
          assignedTo: actorName,
          concernedDeptStartedAt: selectedRequest.concernedDeptStartedAt || new Date().toISOString(),
          concernedDeptRemarks: concernedRemarks.trim(),
          revisionNotes: '',
          rejectionReason: '',
          statusComments,
        },
        'Concerned Department Set On Process',
        `On Process by ${actorName} (${concernedDept})`
      );
      setRejectMode(false);
      setReviseMode(false);
      notify(
        'success',
        `${selectedRequest.requestCode} is now On Process with ${concernedDept}.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to set request On Process.');
    } finally {
      setActionBusy(false);
    }
  };

  // Concerned Department (or Reviewer) requests revision on the request
  const handleRequestRevision = async () => {
    if (!profile || !selectedRequest) return;
    const notes = revisionNotesInput.trim() || concernedRemarks.trim();
    if (!notes) {
      notify('error', 'Please enter a comment explaining what needs to be revised.');
      return;
    }
    setActionBusy(true);
    try {
      const actorDept =
        selectedRequest.status === 'Pending Department Review'
          ? selectedRequest.employeeDepartment
          : selectedRequest.concernedDepartment ||
            selectedRequest.requestedServiceDepartment ||
            profile.department ||
            'Concerned Department';
      const actorName =
        selectedRequest.status === 'Pending Department Review'
          ? reviewerName.trim() || profile.displayName
          : assignedTo.trim() || profile.displayName;
      const statusComments = buildStatusCommentsWithEntry(
        selectedRequest,
        actorName,
        actorDept,
        'Revise Requested',
        notes
      );
      await updateEmployeeRequest(
        profile,
        selectedRequest,
        {
          status: 'Revise Requested',
          revisionNotes: notes,
          concernedDeptRemarks:
            selectedRequest.status === 'Pending Department Review'
              ? selectedRequest.concernedDeptRemarks
              : notes,
          statusComments,
        },
        'Revision Requested on Employee Request',
        `${actorDept} requested revision: ${notes}`
      );
      setReviseMode(false);
      setRejectMode(false);
      notify(
        'info',
        `${selectedRequest.requestCode} returned for revision with your comments.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to request revision.');
    } finally {
      setActionBusy(false);
    }
  };

  // Submitting Department resubmits revised request back to Concerned Department
  const handleResubmitRevisedRequest = async () => {
    if (!profile || !selectedRequest) return;
    setActionBusy(true);
    try {
      const targetDept =
        selectedRequest.concernedDepartment ||
        selectedRequest.requestedServiceDepartment ||
        'Concerned Department';
      const responseNote =
        revisionResponseInput.trim() ||
        `Revised and resubmitted by ${selectedRequest.employeeDepartment} to ${targetDept}.`;
      const statusComments = buildStatusCommentsWithEntry(
        selectedRequest,
        profile.displayName,
        selectedRequest.employeeDepartment || profile.department || 'Department',
        'Sent to Concerned Department',
        responseNote
      );
      await updateEmployeeRequest(
        profile,
        selectedRequest,
        {
          status: 'Sent to Concerned Department',
          concernedDepartment: targetDept,
          revisionNotes: '',
          rejectionReason: '',
          statusComments,
        },
        'Revised Request Resubmitted to Concerned Dept',
        `${selectedRequest.employeeDepartment} resubmitted revised request to ${targetDept}`
      );
      setRevisionResponseInput('');
      notify(
        'success',
        `${selectedRequest.requestCode} revised and resubmitted to ${targetDept}.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to resubmit revised request.');
    } finally {
      setActionBusy(false);
    }
  };

  // Stage 3b -> Stage 4: Concerned Department marks Done and sends back to Employee Department
  const handleConcernedSendBackDone = async () => {
    if (!profile || !selectedRequest) return;
    if (!fulfillmentRef.trim()) {
      const { label } = getFulfillmentFieldLabel(selectedRequest.requestType);
      notify('error', `Please enter ${label} before sending back as Done.`);
      return;
    }
    setActionBusy(true);
    try {
      const nowIso = new Date().toISOString();
      const actorName = assignedTo.trim() || selectedRequest.assignedTo || profile.displayName;
      const concernedDept =
        selectedRequest.concernedDepartment ||
        selectedRequest.requestedServiceDepartment ||
        profile.department ||
        'Concerned Department';
      const doneNote =
        concernedRemarks.trim() ||
        `Done (${fulfillmentRef.trim()}) — sent back to ${selectedRequest.employeeDepartment}.`;
      const statusComments = buildStatusCommentsWithEntry(
        selectedRequest,
        actorName,
        concernedDept,
        'Returned to Department (Done)',
        doneNote
      );
      await updateEmployeeRequest(
        profile,
        selectedRequest,
        {
          status: 'Returned to Department (Done)',
          concernedDepartment: concernedDept,
          assignedTo: actorName,
          concernedDeptStartedAt: selectedRequest.concernedDeptStartedAt || nowIso,
          concernedDeptCompletedAt: nowIso,
          accommodationAssigned: fulfillmentRef.trim(),
          concernedDeptRemarks: doneNote,
          revisionNotes: '',
          rejectionReason: '',
          statusComments,
        },
        'Concerned Dept Marked Done & Sent Back to Department',
        `Done (${fulfillmentRef.trim()}) → Sent back to ${selectedRequest.employeeDepartment}`
      );
      setRejectMode(false);
      setReviseMode(false);
      notify(
        'success',
        `${selectedRequest.requestCode} marked Done and sent back to ${selectedRequest.employeeDepartment}.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to send back as Done.');
    } finally {
      setActionBusy(false);
    }
  };

  // Concerned Department or Owner marks request Completed directly
  const handleConcernedMarkComplete = async () => {
    if (!profile || !selectedRequest) return;
    setActionBusy(true);
    try {
      const nowIso = new Date().toISOString();
      const actorName = assignedTo.trim() || profile.displayName;
      const concernedDept =
        selectedRequest.concernedDepartment ||
        selectedRequest.requestedServiceDepartment ||
        profile.department ||
        'Concerned Department';
      const finalRef = fulfillmentRef.trim() || selectedRequest.accommodationAssigned || 'Completed';
      const completionNote =
        concernedRemarks.trim() ||
        `Completed by ${concernedDept} (${finalRef}).`;
      const statusComments = buildStatusCommentsWithEntry(
        selectedRequest,
        actorName,
        concernedDept,
        'Completed',
        completionNote
      );
      await updateEmployeeRequest(
        profile,
        selectedRequest,
        {
          status: 'Completed',
          concernedDepartment: concernedDept,
          assignedTo: actorName,
          concernedDeptStartedAt: selectedRequest.concernedDeptStartedAt || nowIso,
          concernedDeptCompletedAt: selectedRequest.concernedDeptCompletedAt || nowIso,
          accommodationAssigned: finalRef,
          concernedDeptRemarks: completionNote,
          deptAcknowledgedBy: actorName,
          deptAcknowledgedAt: nowIso,
          deptAcknowledgmentNotes: completionNote,
          revisionNotes: '',
          rejectionReason: '',
          statusComments,
        },
        'Request Marked Completed',
        `Completed by ${actorName} (${concernedDept})`
      );
      setRejectMode(false);
      setReviseMode(false);
      notify('success', `${selectedRequest.requestCode} marked Completed.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to complete request.');
    } finally {
      setActionBusy(false);
    }
  };

  // Stage 4 -> Closed: Employee Department acknowledges Done and closes request
  const handleDepartmentAcknowledgeClose = async () => {
    if (!profile || !selectedRequest) return;
    setActionBusy(true);
    try {
      const ackBy = ackByName.trim() || profile.displayName;
      const note =
        ackNotes.trim() || 'Acknowledged by department and communicated to employee.';
      const statusComments = buildStatusCommentsWithEntry(
        selectedRequest,
        ackBy,
        selectedRequest.employeeDepartment,
        'Completed',
        note
      );
      await updateEmployeeRequest(
        profile,
        selectedRequest,
        {
          status: 'Completed',
          deptAcknowledgedBy: ackBy,
          deptAcknowledgedAt: new Date().toISOString(),
          deptAcknowledgmentNotes: note,
          statusComments,
        },
        'Department Acknowledged & Closed Request',
        `Acknowledged by ${ackBy} (${selectedRequest.employeeDepartment})`
      );
      notify('success', `${selectedRequest.requestCode} acknowledged and completed.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to acknowledge request.');
    } finally {
      setActionBusy(false);
    }
  };

  // Reject request
  const handleRejectRequest = async () => {
    if (!profile || !selectedRequest) return;
    const reason = rejectionReason.trim() || concernedRemarks.trim();
    if (!reason) {
      notify('error', 'Please enter a rejection reason / comment.');
      return;
    }
    setActionBusy(true);
    try {
      const isDeptStage = selectedRequest.status === 'Pending Department Review';
      const actorDept = isDeptStage
        ? selectedRequest.employeeDepartment
        : selectedRequest.concernedDepartment ||
          selectedRequest.requestedServiceDepartment ||
          profile.department ||
          'Concerned Department';
      const actorName = isDeptStage
        ? reviewerName.trim() || profile.displayName
        : assignedTo.trim() || profile.displayName;
      const statusComments = buildStatusCommentsWithEntry(
        selectedRequest,
        actorName,
        actorDept,
        'Rejected',
        reason
      );
      await updateEmployeeRequest(
        profile,
        selectedRequest,
        {
          status: 'Rejected',
          departmentReviewerName: isDeptStage
            ? reviewerName.trim() || profile.displayName
            : selectedRequest.departmentReviewerName,
          departmentReviewedAt: isDeptStage
            ? new Date().toISOString()
            : selectedRequest.departmentReviewedAt,
          rejectionReason: reason,
          revisionNotes: '',
          statusComments,
        },
        isDeptStage ? 'Rejected by Employee Department' : 'Rejected by Concerned Department',
        `Rejected by ${actorDept}: ${reason}`
      );
      setRejectMode(false);
      setReviseMode(false);
      notify('info', `${selectedRequest.requestCode} marked Rejected.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to reject request.');
    } finally {
      setActionBusy(false);
    }
  };

  // Standalone comment poster (usable at any workflow stage)
  const handlePostComment = async () => {
    if (!profile || !selectedRequest) return;
    const clean = newCommentText.trim();
    if (!clean) {
      notify('error', 'Please write a comment before posting.');
      return;
    }
    setCommentBusy(true);
    try {
      const deptLabel =
        profile.department ||
        selectedRequest.concernedDepartment ||
        selectedRequest.employeeDepartment ||
        'Department';
      await addEmployeeRequestComment(
        profile,
        selectedRequest,
        clean,
        selectedRequest.status,
        deptLabel
      );
      setNewCommentText('');
      notify('success', `Comment posted on ${selectedRequest.requestCode}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to post comment.');
    } finally {
      setCommentBusy(false);
    }
  };

  const handleReopenRequest = async () => {
    if (!profile || !selectedRequest) return;
    setActionBusy(true);
    try {
      const statusComments = buildStatusCommentsWithEntry(
        selectedRequest,
        profile.displayName,
        profile.department || selectedRequest.employeeDepartment || 'Department',
        'Pending Department Review',
        'Request reopened and returned to Employee Department for review.'
      );
      await updateEmployeeRequest(
        profile,
        selectedRequest,
        {
          status: 'Pending Department Review',
          rejectionReason: '',
          revisionNotes: '',
          statusComments,
        },
        'Request Reopened',
        'Returned to Employee Department for review'
      );
      notify('success', `${selectedRequest.requestCode} reopened to Department Review.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to reopen request.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteRequest = async () => {
    if (!profile || !selectedRequest) return;
    setActionBusy(true);
    try {
      const code = selectedRequest.requestCode;
      await deleteEmployeeRequest(profile, selectedRequest);
      setSelectedRequestId(null);
      setConfirmDelete(false);
      notify('success', `Deleted request ${code}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to delete request.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSendFollowUpModal = async () => {
    if (!profile || !selectedRequest) return;
    const targetDept =
      selectedRequest.concernedDepartment ||
      selectedRequest.requestedServiceDepartment ||
      'Concerned Dept';
    const note =
      followUpMessage.trim() ||
      `${selectedRequest.employeeDepartment} following up on ${
        selectedRequest.formTitle || selectedRequest.requestType
      } (${selectedRequest.requestCode}) — please advise status.`;
    const followUpAtIso = followUpDateTime
      ? new Date(followUpDateTime).toISOString()
      : new Date().toISOString();
    setActionBusy(true);
    try {
      await sendEmployeeRequestFollowUp(
        profile,
        selectedRequest,
        note,
        undefined,
        followUpAtIso
      );
      setFollowUpMessage('');
      setFollowUpDateTime(toLocalDateTimeInputValue());
      notify(
        'success',
        `Follow-up recorded (${selectedRequest.employeeDepartment} → ${targetDept}) at ${formatDateTimeShort(followUpAtIso)}.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to send follow-up.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRecordQuickFollowUp = async () => {
    if (!profile || !quickFollowUpRequest) return;
    const targetDept =
      quickFollowUpRequest.concernedDepartment ||
      quickFollowUpRequest.requestedServiceDepartment ||
      'Concerned Dept';
    const note =
      quickFollowUpNote.trim() ||
      `${quickFollowUpRequest.employeeDepartment} following up with ${targetDept} on ${
        quickFollowUpRequest.formTitle || quickFollowUpRequest.requestType
      } (${quickFollowUpRequest.requestCode}) — please advise status.`;
    const followUpAtIso = quickFollowUpDateTime
      ? new Date(quickFollowUpDateTime).toISOString()
      : new Date().toISOString();
    setQuickFollowUpBusy(true);
    try {
      await sendEmployeeRequestFollowUp(
        profile,
        quickFollowUpRequest,
        note,
        undefined,
        followUpAtIso
      );
      setQuickFollowUpNote('');
      setQuickFollowUpDateTime(toLocalDateTimeInputValue());
      notify(
        'success',
        `Follow-up recorded (${quickFollowUpRequest.employeeDepartment} → ${targetDept}) at ${formatDateTimeShort(followUpAtIso)}.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to record follow-up.');
    } finally {
      setQuickFollowUpBusy(false);
    }
  };

  const handlePrintRequest = async () => {
    if (!selectedRequest || printingRequest) return;
    setPrintingRequest(true);
    try {
      const result = await printRequestDocument(selectedRequest, settings.organizationName);
      if (!result.ok) {
        const fileName = downloadPrintableRequestHtml(selectedRequest, settings.organizationName);
        notify(
          'info',
          `Print dialog was blocked by browser preview. Downloaded "${fileName}" — open it to print or save as PDF.`
        );
      } else if (result.inIframe) {
        notify(
          'info',
          `Print triggered for ${selectedRequest.requestCode}. If your browser preview blocks the print popup, click "Download Printable Copy".`
        );
      }
    } finally {
      setPrintingRequest(false);
    }
  };

  const handleDownloadPrintableRequest = () => {
    if (!selectedRequest) return;
    const fileName = downloadPrintableRequestHtml(selectedRequest, settings.organizationName);
    notify(
      'success',
      `Downloaded printable sheet "${fileName}". Open it in your browser to print or Save as PDF.`
    );
  };

  const selectedApprovers = useMemo(
    () => (selectedRequest ? findDepartmentApprovers(selectedRequest.employeeDepartment) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedRequest?.employeeDepartment, directoryContacts]
  );

  const selectedDeptMembers = useMemo(
    () => (selectedRequest ? findDepartmentMembers(selectedRequest.employeeDepartment) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedRequest?.employeeDepartment, directoryContacts]
  );

  return (
    <div className="space-y-5">
      {/* Top Page Header */}
      <div className="sample-print-hide flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h2 className="font-display text-xl font-bold text-[#1E1E22] tracking-tight">
            {isDepartmentOnlyUser && userDept ? `${userDept} Request Form` : 'Request Form'}
          </h2>
          <span className="text-xs font-medium text-[#746661]">
            {isDepartmentOnlyUser && userDept
              ? `· ${userDept} Forms & Requests Only`
              : '· Department Form Builder · Live Status & Follow-Up'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Segmented View Switcher */}
          <div className="inline-flex flex-wrap items-center bg-white border border-[#E3E3E3] rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setActiveTab('queue')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'queue'
                  ? 'bg-[#1E1E22] text-white'
                  : 'text-[#555558] hover:text-[#1E1E22]'
              }`}
            >
              Requests Queue ({metrics.total})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('tables')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'tables'
                  ? 'bg-[#1E1E22] text-white'
                  : 'text-[#555558] hover:text-[#1E1E22]'
              }`}
            >
              Forms &amp; Tables ({scopedTemplates.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('dept_status')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'dept_status'
                  ? 'bg-[#1E1E22] text-white'
                  : 'text-[#555558] hover:text-[#1E1E22]'
              }`}
            >
              Department Status
            </button>
          </div>

          {onOpenStandalonePortal && (
            <button
              type="button"
              onClick={onOpenStandalonePortal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#FF6900] hover:bg-[#E05A00] text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Employee Web Page
            </button>
          )}

          <button
            type="button"
            onClick={handleCopyPortalLink}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] text-[#1E1E22] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            title="Copy standalone employee request page link"
          >
            <Copy className="w-3.5 h-3.5 text-[#746661]" />
            Copy Link
          </button>
        </div>
      </div>

      {/* 4-Card Closed-Loop KPI Strip */}
      <div className="sample-print-hide grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setActiveTab('queue');
            setStageFilter(
              stageFilter === 'Pending Department Review' ? 'ALL' : 'Pending Department Review'
            );
          }}
          className={`text-left bg-white border rounded-xl px-4 py-3.5 transition-colors cursor-pointer ${
            activeTab === 'queue' && stageFilter === 'Pending Department Review'
              ? 'border-[#FF6900] ring-1 ring-[#FF6900]/20'
              : 'border-[#E3E3E3] hover:border-[#BDBDBD]'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#746661]">
            Step 2 · Dept Review
          </div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="font-mono tabular-nums text-2xl font-bold text-[#1E1E22]">
              {metrics.pendingDept}
            </span>
            <span className="text-[11px] text-amber-700 font-medium">Awaiting HOD</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('queue');
            setStageFilter(
              stageFilter === 'Sent to Concerned Department'
                ? 'In Progress'
                : stageFilter === 'In Progress'
                ? 'ALL'
                : 'Sent to Concerned Department'
            );
          }}
          className={`text-left bg-white border rounded-xl px-4 py-3.5 transition-colors cursor-pointer ${
            activeTab === 'queue' &&
            (stageFilter === 'Sent to Concerned Department' || stageFilter === 'In Progress')
              ? 'border-[#FF6900] ring-1 ring-[#FF6900]/20'
              : 'border-[#E3E3E3] hover:border-[#BDBDBD]'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#746661]">
            Step 3 · Concerned Dept
          </div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="font-mono tabular-nums text-2xl font-bold text-[#1E1E22]">
              {metrics.sentConcerned + metrics.inProgress}
            </span>
            <span className="text-[11px] text-[#746661] tabular-nums">
              {metrics.sentConcerned} new · {metrics.inProgress} on process
              {metrics.reviseRequested > 0 ? ` · ${metrics.reviseRequested} revise` : ''}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('queue');
            setStageFilter(
              stageFilter === 'Returned to Department (Done)'
                ? 'ALL'
                : 'Returned to Department (Done)'
            );
          }}
          className={`text-left bg-white border rounded-xl px-4 py-3.5 transition-colors cursor-pointer ${
            activeTab === 'queue' && stageFilter === 'Returned to Department (Done)'
              ? 'border-[#FF6900] ring-1 ring-[#FF6900]/20'
              : metrics.returnedDone > 0
              ? 'border-teal-300 bg-teal-50/30 hover:border-teal-400'
              : 'border-[#E3E3E3] hover:border-[#BDBDBD]'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-teal-800">
            Step 4 · Returned Done
          </div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="font-mono tabular-nums text-2xl font-bold text-[#1E1E22]">
              {metrics.returnedDone}
            </span>
            <span className="text-[11px] text-teal-700 font-medium">Sent back to Dept</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('queue');
            setStageFilter(stageFilter === 'Completed' ? 'ALL' : 'Completed');
          }}
          className={`text-left bg-white border rounded-xl px-4 py-3.5 transition-colors cursor-pointer ${
            activeTab === 'queue' && stageFilter === 'Completed'
              ? 'border-[#FF6900] ring-1 ring-[#FF6900]/20'
              : 'border-[#E3E3E3] hover:border-[#BDBDBD]'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#746661]">
            Closed / Completed
          </div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="font-mono tabular-nums text-2xl font-bold text-[#1E1E22]">
              {metrics.completed}
            </span>
            <span className="text-[11px] text-emerald-700 font-medium">Acknowledged</span>
          </div>
        </button>
      </div>

      {/* =================================================================== */}
      {/* TAB 1: REQUESTS QUEUE & ROUTING TRACKER                             */}
      {/* =================================================================== */}
      {activeTab === 'queue' && (
        <div className="sample-print-hide bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
          {/* Toolbar (Responsive Single-Line Bar) */}
          <div className="px-3.5 py-2.5 border-b border-[#E3E3E3]">
            <div className="flex flex-nowrap items-center justify-between gap-2 overflow-x-auto pb-0.5">
              {/* Stage Filter Tabs */}
              <div className="flex flex-nowrap items-center gap-1 shrink-0">
                {(
                  [
                    { key: 'ALL', label: `All (${metrics.total})` },
                    {
                      key: 'Pending Department Review',
                      label: `Dept Review (${metrics.pendingDept})`,
                    },
                    {
                      key: 'Sent to Concerned Department',
                      label: `Sent to Concerned (${metrics.sentConcerned})`,
                    },
                    { key: 'In Progress', label: `On Process (${metrics.inProgress})` },
                    {
                      key: 'Revise Requested',
                      label: `Revise (${metrics.reviseRequested})`,
                    },
                    {
                      key: 'Returned to Department (Done)',
                      label: `Done · Back to Dept (${metrics.returnedDone})`,
                    },
                    { key: 'Completed', label: `Completed (${metrics.completed})` },
                    { key: 'Rejected', label: `Rejected (${metrics.rejected})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setStageFilter(tab.key)}
                    className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      stageFilter === tab.key
                        ? 'bg-[#1E1E22] text-white'
                        : 'bg-[#F6F6F6] text-[#454548] hover:bg-[#EAEAEA]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Search, Form Type, and Department Filters */}
              <div className="flex flex-nowrap items-center gap-1.5 shrink-0">
                <div className="relative shrink-0">
                  <Search className="w-3.5 h-3.5 text-[#746661] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search ref #, name, email..."
                    className="pl-7 pr-2.5 py-1 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-md focus:outline-none focus:bg-white focus:border-[#FF6900] w-40 xl:w-48"
                  />
                </div>

                <select
                  value={typeFilter}
                  onChange={(e) =>
                    setTypeFilter(e.target.value as 'ALL' | EmployeeRequestType)
                  }
                  aria-label="Filter by Request Type"
                  className="px-2 py-1 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-md focus:outline-none focus:bg-white focus:border-[#FF6900] whitespace-nowrap shrink-0"
                >
                  <option value="ALL">All Forms</option>
                  {EMPLOYEE_REQUEST_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t} Form
                    </option>
                  ))}
                </select>

                {!isDepartmentOnlyUser && (
                  <select
                    value={deptFilter}
                    onChange={(e) => setDeptFilter(e.target.value)}
                    aria-label="Filter by Employee Department"
                    className="px-2 py-1 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-md focus:outline-none focus:bg-white focus:border-[#FF6900] max-w-[140px] whitespace-nowrap shrink-0"
                  >
                    <option value="ALL">All Departments</option>
                    {departmentOptions.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          </div>

          {/* Table or Empty State */}
          {filteredRequests.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <div className="w-12 h-12 rounded-xl bg-[#F6F6F6] border border-[#E3E3E3] flex items-center justify-center mx-auto mb-3 text-[#746661]">
                <FileCheck2 className="w-6 h-6" />
              </div>
              <h3 className="font-display text-base font-bold text-[#1E1E22]">
                {scopedRequests.length === 0
                  ? isDepartmentOnlyUser && userDept
                    ? `No employee requests for ${userDept} yet`
                    : 'No employee requests submitted yet'
                  : 'No requests match the selected filters'}
              </h3>
              <p className="text-xs text-[#616164] max-w-md mx-auto mt-1.5">
                {scopedRequests.length === 0
                  ? isDepartmentOnlyUser && userDept
                    ? `Create a ${userDept} form in Forms & Tables or submit requests from the Employee Portal to see them here.`
                    : 'Employees can verify their department and email in the Online Request Portal, choose Vacation, Accommodation, or Vehicle Form, and submit directly to their department.'
                  : 'Try clearing the search query or switching to another workflow stage or form type.'}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                {scopedRequests.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setTypeFilter('ALL');
                      setStageFilter('ALL');
                      setDeptFilter('ALL');
                      setSearchQuery('');
                    }}
                    className="px-3.5 py-2 text-xs font-semibold border border-[#E3E3E3] text-[#323233] rounded-lg hover:bg-[#F6F6F6] cursor-pointer"
                  >
                    Clear Filters
                  </button>
                )}
                {onOpenStandalonePortal && (
                  <button
                    type="button"
                    onClick={onOpenStandalonePortal}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#FF6900] hover:bg-[#E05A00] text-white rounded-lg cursor-pointer"
                  >
                    <ExternalLink className="w-4 h-4" />
                    Open Employee Web Page
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E3E3E3] bg-[#FAFAFA] text-[11px] font-semibold uppercase tracking-wider text-[#746661]">
                    <th className="py-3 px-4">Ref # &amp; Form</th>
                    <th className="py-3 px-4">Verified Employee</th>
                    <th className="py-3 px-4">Employee Dept</th>
                    <th className="py-3 px-4">Request Details</th>
                    <th className="py-3 px-4">Concerned Dept</th>
                    <th className="py-3 px-4">Workflow Stage</th>
                    <th className="py-3 px-4">Follow-Up (Date &amp; Time)</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEFEF] text-xs">
                  {filteredRequests.map((req) => {
                    const visual = getStatusVisual(req.status);
                    const summary = getFormTypeSummary(req);
                    const canFollowUp =
                      canProcessRequests &&
                      req.status !== 'Completed' &&
                      req.status !== 'Rejected';
                    const nextActionLabel =
                      req.status === 'Pending Department Review'
                        ? 'Dept Review'
                        : req.status === 'Sent to Concerned Department'
                        ? 'Concerned Action'
                        : req.status === 'In Progress'
                        ? 'On Process'
                        : req.status === 'Revise Requested'
                        ? 'Revise / Action'
                        : req.status === 'Returned to Department (Done)'
                        ? 'Dept Confirm'
                        : 'View';

                    return (
                      <tr
                        key={req.id}
                        onClick={() => setSelectedRequestId(req.id)}
                        className="hover:bg-[#FFF9F5] transition-colors cursor-pointer"
                      >
                        <td className="py-3.5 px-4 align-top whitespace-nowrap">
                          <div className="font-mono tabular-nums font-semibold text-[#1E1E22]">
                            {req.requestCode}
                          </div>
                          <div className="text-[11px] font-semibold text-[#FF6900] mt-0.5 max-w-[180px] truncate">
                            {req.formTitle || `${req.requestType} Form`}
                          </div>
                          <div className="text-[11px] text-[#746661] tabular-nums">
                            {formatDateOnly(req.createdAt)}
                            {req.urgency !== 'Normal' ? ` · ${req.urgency}` : ''}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 align-top">
                          <div className="font-semibold text-[#1E1E22]">{req.employeeName}</div>
                          <div className="text-[11px] text-[#616164] mt-0.5 flex items-center gap-1">
                            {req.emailVerified && (
                              <MailCheck className="w-3 h-3 text-emerald-600 shrink-0" />
                            )}
                            <span className="truncate max-w-[180px]">{req.email || '—'}</span>
                          </div>
                          {req.badgeNo && (
                            <div className="text-[11px] text-[#746661] font-mono">
                              ID {req.badgeNo}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 align-top">
                          <div className="font-medium text-[#1E1E22]">
                            {req.employeeDepartment}
                          </div>
                          <div className="text-[11px] text-[#746661] mt-0.5">
                            {req.departmentReviewerName
                              ? `Approved: ${req.departmentReviewerName}`
                              : req.departmentHODName
                              ? `HOD: ${req.departmentHODName}`
                              : 'Pending review'}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 align-top">
                          <div className="font-medium text-[#1E1E22]">{summary.headline}</div>
                          <div className="text-[11px] text-[#616164] mt-0.5 tabular-nums">
                            {summary.subline}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 align-top">
                          <div
                            className={
                              req.concernedDepartment
                                ? 'font-medium text-[#1E1E22]'
                                : 'text-[#746661] italic'
                            }
                          >
                            {req.concernedDepartment ||
                              (req.requestedServiceDepartment
                                ? `Target: ${req.requestedServiceDepartment}`
                                : 'Chosen on Dept Approval')}
                          </div>
                          <div className="text-[11px] text-[#746661] mt-0.5">
                            {req.accommodationAssigned
                              ? `Done: ${req.accommodationAssigned}`
                              : req.assignedTo
                              ? `PIC: ${req.assignedTo}`
                              : req.concernedDepartment
                              ? 'Awaiting handoff'
                              : `Waiting for ${req.employeeDepartment}`}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 align-top max-w-[210px]">
                          <div className={`font-semibold whitespace-nowrap ${visual.text}`}>
                            {visual.shortLabel}
                          </div>
                          {/* 4-Step Closed-Loop Mini Progress Bar */}
                          <div className="mt-1.5 flex items-center gap-1 w-32">
                            <span
                              className={`h-1 flex-1 rounded-full ${
                                req.status === 'Rejected' ? 'bg-red-300' : 'bg-[#1E1E22]'
                              }`}
                            />
                            <span
                              className={`h-1 flex-1 rounded-full ${
                                visual.stepIndex >= 2
                                  ? 'bg-[#FF6900]'
                                  : req.status === 'Revise Requested'
                                  ? 'bg-orange-400'
                                  : req.status === 'Pending Department Review'
                                  ? 'bg-amber-400'
                                  : 'bg-[#E3E3E3]'
                              }`}
                            />
                            <span
                              className={`h-1 flex-1 rounded-full ${
                                visual.stepIndex >= 3
                                  ? 'bg-teal-600'
                                  : req.status === 'In Progress'
                                  ? 'bg-blue-500'
                                  : 'bg-[#E3E3E3]'
                              }`}
                            />
                            <span
                              className={`h-1 flex-1 rounded-full ${
                                visual.stepIndex >= 4 ? 'bg-emerald-600' : 'bg-[#E3E3E3]'
                              }`}
                            />
                          </div>
                          {(() => {
                            const commentsCount = req.statusComments?.length || 0;
                            const latestComment =
                              commentsCount > 0 ? req.statusComments[commentsCount - 1] : null;
                            const preview =
                              latestComment?.comment ||
                              (req.status === 'Revise Requested' ? req.revisionNotes : '') ||
                              '';
                            if (!preview && commentsCount === 0) return null;
                            return (
                              <div
                                className="mt-1 text-[11px] text-[#616164] truncate"
                                title={preview}
                              >
                                {commentsCount > 0 ? `${commentsCount} comment${commentsCount === 1 ? '' : 's'} · ` : ''}
                                {preview}
                              </div>
                            );
                          })()}
                        </td>

                        <td className="py-3.5 px-4 align-top max-w-[200px]">
                          {(req.followUpCount || 0) > 0 ? (
                            <div className="space-y-0.5">
                              <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#C24E00] whitespace-nowrap">
                                <BellRing className="w-3 h-3 text-[#FF6900]" />
                                Follow-Up #{req.followUpCount}
                              </div>
                              <div className="font-mono tabular-nums text-[11px] text-[#1E1E22] whitespace-nowrap">
                                {formatDateTimeShort(req.lastFollowUpAt)}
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
                            <span className="text-[11px] text-[#746661]">No follow-up yet</span>
                          )}
                        </td>

                        <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {canFollowUp && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openQuickFollowUp(req.id);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-[#FF6900] text-[#C24E00] hover:bg-[#FFF4EC] rounded-lg transition-colors cursor-pointer"
                              >
                                <BellRing className="w-3.5 h-3.5 text-[#FF6900]" />
                                Follow Up
                              </button>
                            )}
                            {canProcessRequests && req.status === 'Completed' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  scrollToEmailShareRef.current = true;
                                  setSelectedRequestId(req.id);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-emerald-600 text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors cursor-pointer"
                                title="Share completed info with employee via email"
                              >
                                <Mail className="w-3.5 h-3.5" />
                                Email Employee
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedRequestId(req.id);
                              }}
                              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                                req.status === 'Pending Department Review' ||
                                req.status === 'Sent to Concerned Department'
                                  ? 'bg-[#1E1E22] hover:bg-[#323233] text-white'
                                  : req.status === 'In Progress'
                                  ? 'bg-[#FF6900] hover:bg-[#E05A00] text-white'
                                  : req.status === 'Revise Requested'
                                  ? 'bg-orange-600 hover:bg-orange-700 text-white'
                                  : req.status === 'Returned to Department (Done)'
                                  ? 'bg-teal-700 hover:bg-teal-800 text-white'
                                  : 'border border-[#E3E3E3] text-[#323233] hover:bg-[#F6F6F6]'
                              }`}
                            >
                              {nextActionLabel}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: UNIFIED FORMS & TABLES (CREATE/EDIT + LIVE TABLES)           */}
      {/* =================================================================== */}
      {activeTab === 'tables' && (
        <div className="sample-print-hide">
          <DepartmentFormTables
            onSelectRequest={(id) => setSelectedRequestId(id)}
            onFollowUpRequest={(id) => openQuickFollowUp(id)}
            onOpenPortal={onOpenStandalonePortal}
          />
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: DEPARTMENT STATUS & FOLLOW-UP BOARD                          */}
      {/* =================================================================== */}
      {activeTab === 'dept_status' && (
        <div className="sample-print-hide">
          <DepartmentStatusTracker onSelectRequest={(id) => setSelectedRequestId(id)} />
        </div>
      )}

      {/* =================================================================== */}
      {/* REQUEST DETAIL & 4-STAGE CLOSED-LOOP ROUTING MODAL                  */}
      {/* =================================================================== */}
      {selectedRequest && (
        <div className="sample-print-modal-overlay fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="sample-print-modal-card bg-white border border-[#E3E3E3] rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="sample-print-hide px-6 py-4 bg-[#1E1E22] text-white flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-[#FF6900]">
                    {selectedRequest.requestCode}
                  </span>
                  <span className="text-xs text-zinc-400">·</span>
                  <span className="text-xs text-zinc-300 truncate">
                    {selectedRequest.formTitle || `${selectedRequest.requestType} Request Form`}
                  </span>
                </div>
                <h3 className="font-display text-base font-bold truncate mt-0.5">
                  {selectedRequest.employeeName}{' '}
                  <span className="text-xs font-normal text-zinc-400">
                    ({selectedRequest.employeeDepartment})
                  </span>
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRequestId(null)}
                aria-label="Close request details"
                className="p-1.5 text-zinc-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body (Also clean print sheet) */}
            <div className="sample-text-doc-sheet flex-1 overflow-y-auto p-6 space-y-6">
              {/* Print-only Letterhead */}
              <div className="hidden print:block pb-4 border-b-2 border-[#1E1E22]">
                <div className="flex items-baseline justify-between">
                  <div>
                    <h1 className="font-display text-xl font-bold text-[#1E1E22]">
                      {settings.organizationName}
                    </h1>
                    <p className="text-xs text-[#616164] mt-0.5 uppercase">
                      OFFICIAL EMPLOYEE {selectedRequest.requestType.toUpperCase()} REQUEST FORM
                    </p>
                  </div>
                  <div className="text-right font-mono text-xs">
                    <div className="font-bold">{selectedRequest.requestCode}</div>
                    <div className="text-[#616164]">
                      Filed: {formatDateTimeShort(selectedRequest.createdAt)}
                    </div>
                  </div>
                </div>
              </div>

              {/* 4-Step Closed-Loop Routing Stepper */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {/* Step 1: Employee Filed */}
                <div className="p-3 rounded-lg border border-sky-200 bg-sky-50">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono font-bold uppercase text-sky-800">
                      1 · Employee
                    </span>
                    <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0" />
                  </div>
                  <div className="text-xs font-bold text-sky-950 mt-1">Verified &amp; Filed</div>
                  <div className="text-[11px] text-sky-800/80 mt-0.5 tabular-nums">
                    {formatDateOnly(selectedRequest.createdAt)}
                  </div>
                </div>

                {/* Step 2: Department Review */}
                <div
                  className={`p-3 rounded-lg border ${
                    selectedRequest.status === 'Pending Department Review'
                      ? 'border-amber-300 bg-amber-50'
                      : selectedRequest.status === 'Rejected' &&
                        !selectedRequest.concernedDeptStartedAt
                      ? 'border-red-300 bg-red-50'
                      : 'border-indigo-200 bg-indigo-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-[10px] font-mono font-bold uppercase truncate pr-1 ${
                        selectedRequest.status === 'Pending Department Review'
                          ? 'text-amber-800'
                          : selectedRequest.status === 'Rejected' &&
                            !selectedRequest.concernedDeptStartedAt
                          ? 'text-red-800'
                          : 'text-indigo-800'
                      }`}
                    >
                      2 · {selectedRequest.employeeDepartment}
                    </span>
                    {selectedRequest.status === 'Pending Department Review' ? (
                      <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                    ) : selectedRequest.status === 'Rejected' &&
                      !selectedRequest.concernedDeptStartedAt ? (
                      <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-indigo-600 shrink-0" />
                    )}
                  </div>
                  <div
                    className={`text-xs font-bold mt-1 ${
                      selectedRequest.status === 'Pending Department Review'
                        ? 'text-amber-950'
                        : selectedRequest.status === 'Rejected' &&
                          !selectedRequest.concernedDeptStartedAt
                        ? 'text-red-950'
                        : 'text-indigo-950'
                    }`}
                  >
                    {selectedRequest.status === 'Pending Department Review'
                      ? 'Pending Review'
                      : selectedRequest.departmentReviewerName || 'Approved'}
                  </div>
                  <div
                    className={`text-[11px] mt-0.5 tabular-nums ${
                      selectedRequest.status === 'Pending Department Review'
                        ? 'text-amber-800/80'
                        : selectedRequest.status === 'Rejected' &&
                          !selectedRequest.concernedDeptStartedAt
                        ? 'text-red-800/80'
                        : 'text-indigo-800/80'
                    }`}
                  >
                    {selectedRequest.departmentReviewedAt
                      ? formatDateOnly(selectedRequest.departmentReviewedAt)
                      : 'Awaiting approval'}
                  </div>
                </div>

                {/* Step 3: Concerned Dept Processing */}
                <div
                  className={`p-3 rounded-lg border ${
                    selectedRequest.status === 'Sent to Concerned Department'
                      ? 'border-[#FF9B52] bg-[#FFF3E8]'
                      : selectedRequest.status === 'In Progress'
                      ? 'border-blue-300 bg-blue-50'
                      : selectedRequest.status === 'Revise Requested'
                      ? 'border-orange-300 bg-orange-50'
                      : selectedRequest.status === 'Rejected' &&
                        selectedRequest.concernedDeptStartedAt
                      ? 'border-red-300 bg-red-50'
                      : selectedRequest.status === 'Returned to Department (Done)' ||
                        selectedRequest.status === 'Completed'
                      ? 'border-teal-200 bg-teal-50'
                      : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-[10px] font-mono font-bold uppercase truncate pr-1 ${
                        selectedRequest.status === 'Sent to Concerned Department'
                          ? 'text-[#B84700]'
                          : selectedRequest.status === 'In Progress'
                          ? 'text-blue-800'
                          : selectedRequest.status === 'Revise Requested'
                          ? 'text-orange-800'
                          : selectedRequest.status === 'Rejected' &&
                            selectedRequest.concernedDeptStartedAt
                          ? 'text-red-800'
                          : selectedRequest.status === 'Returned to Department (Done)' ||
                            selectedRequest.status === 'Completed'
                          ? 'text-teal-800'
                          : 'text-slate-600'
                      }`}
                    >
                      3 · {selectedRequest.concernedDepartment || 'Concerned Dept'}
                    </span>
                    {selectedRequest.status === 'Returned to Department (Done)' ||
                    selectedRequest.status === 'Completed' ? (
                      <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
                    ) : selectedRequest.status === 'Rejected' &&
                      selectedRequest.concernedDeptStartedAt ? (
                      <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                    ) : selectedRequest.status === 'Revise Requested' ? (
                      <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0" />
                    ) : selectedRequest.status === 'In Progress' ? (
                      <Play className="w-4 h-4 text-blue-600 shrink-0" />
                    ) : selectedRequest.status === 'Sent to Concerned Department' ? (
                      <Send className="w-4 h-4 text-[#FF6900] shrink-0" />
                    ) : (
                      <Clock className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                  </div>
                  <div
                    className={`text-xs font-bold mt-1 ${
                      selectedRequest.status === 'Sent to Concerned Department'
                        ? 'text-[#7A2F00]'
                        : selectedRequest.status === 'In Progress'
                        ? 'text-blue-950'
                        : selectedRequest.status === 'Revise Requested'
                        ? 'text-orange-950'
                        : selectedRequest.status === 'Rejected' &&
                          selectedRequest.concernedDeptStartedAt
                        ? 'text-red-950'
                        : selectedRequest.status === 'Returned to Department (Done)' ||
                          selectedRequest.status === 'Completed'
                        ? 'text-teal-950'
                        : 'text-slate-700'
                    }`}
                  >
                    {selectedRequest.status === 'Returned to Department (Done)' ||
                    selectedRequest.status === 'Completed'
                      ? 'Done & Sent Back'
                      : selectedRequest.status === 'Rejected' &&
                        selectedRequest.concernedDeptStartedAt
                      ? 'Rejected'
                      : selectedRequest.status === 'Revise Requested'
                      ? 'Revise Requested'
                      : selectedRequest.status === 'In Progress'
                      ? 'On Process'
                      : selectedRequest.status === 'Sent to Concerned Department'
                      ? 'Awaiting Action'
                      : 'Waiting'}
                  </div>
                  <div
                    className={`text-[11px] mt-0.5 tabular-nums ${
                      selectedRequest.status === 'Sent to Concerned Department'
                        ? 'text-[#B84700]/80'
                        : selectedRequest.status === 'In Progress'
                        ? 'text-blue-800/80'
                        : selectedRequest.status === 'Revise Requested'
                        ? 'text-orange-800/80'
                        : selectedRequest.status === 'Rejected' &&
                          selectedRequest.concernedDeptStartedAt
                        ? 'text-red-800/80'
                        : selectedRequest.status === 'Returned to Department (Done)' ||
                          selectedRequest.status === 'Completed'
                        ? 'text-teal-800/80'
                        : 'text-slate-500'
                    }`}
                  >
                    {selectedRequest.concernedDeptCompletedAt
                      ? formatDateOnly(selectedRequest.concernedDeptCompletedAt)
                      : selectedRequest.concernedDeptStartedAt
                      ? `Started ${formatDateOnly(selectedRequest.concernedDeptStartedAt)}`
                      : 'Not started'}
                  </div>
                </div>

                {/* Step 4: Back to Employee's Department */}
                <div
                  className={`p-3 rounded-lg border ${
                    selectedRequest.status === 'Returned to Department (Done)'
                      ? 'border-amber-300 bg-amber-50'
                      : selectedRequest.status === 'Completed'
                      ? 'border-emerald-300 bg-emerald-50'
                      : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-[10px] font-mono font-bold uppercase truncate pr-1 ${
                        selectedRequest.status === 'Returned to Department (Done)'
                          ? 'text-amber-800'
                          : selectedRequest.status === 'Completed'
                          ? 'text-emerald-800'
                          : 'text-slate-600'
                      }`}
                    >
                      4 · Back to Dept
                    </span>
                    {selectedRequest.status === 'Completed' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : selectedRequest.status === 'Returned to Department (Done)' ? (
                      <RotateCcw className="w-4 h-4 text-amber-600 shrink-0" />
                    ) : (
                      <Clock className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                  </div>
                  <div
                    className={`text-xs font-bold mt-1 ${
                      selectedRequest.status === 'Returned to Department (Done)'
                        ? 'text-amber-950'
                        : selectedRequest.status === 'Completed'
                        ? 'text-emerald-950'
                        : 'text-slate-700'
                    }`}
                  >
                    {selectedRequest.status === 'Completed'
                      ? 'Dept Acknowledged'
                      : selectedRequest.status === 'Returned to Department (Done)'
                      ? 'Done · Confirm Closure'
                      : 'Pending Completion'}
                  </div>
                  <div
                    className={`text-[11px] mt-0.5 tabular-nums ${
                      selectedRequest.status === 'Returned to Department (Done)'
                        ? 'text-amber-800/80'
                        : selectedRequest.status === 'Completed'
                        ? 'text-emerald-800/80'
                        : 'text-slate-500'
                    }`}
                  >
                    {selectedRequest.deptAcknowledgedAt
                      ? formatDateOnly(selectedRequest.deptAcknowledgedAt)
                      : selectedRequest.status === 'Returned to Department (Done)'
                      ? 'Waiting for Dept'
                      : '—'}
                  </div>
                </div>
              </div>

              {/* Request Details Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-1">
                {/* Employee Info */}
                <div className="space-y-2.5">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#746661] border-b border-[#EFEFEF] pb-1.5">
                    Employee Information
                  </h4>
                  <dl className="grid grid-cols-2 gap-y-2 gap-x-3 text-xs">
                    <dt className="text-[#746661]">Full Name</dt>
                    <dd className="font-semibold text-[#1E1E22]">{selectedRequest.employeeName}</dd>

                    <dt className="text-[#746661]">Employee Email</dt>
                    <dd className="font-mono text-[#1E1E22] break-all flex items-center gap-1">
                      {selectedRequest.emailVerified && (
                        <MailCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      )}
                      {selectedRequest.email || '—'}
                    </dd>

                    <dt className="text-[#746661]">Badge / ID No.</dt>
                    <dd className="font-mono text-[#1E1E22]">{selectedRequest.badgeNo || '—'}</dd>

                    <dt className="text-[#746661]">Department</dt>
                    <dd className="font-medium text-[#1E1E22]">
                      {selectedRequest.employeeDepartment}
                    </dd>

                    <dt className="text-[#746661]">Position</dt>
                    <dd className="text-[#1E1E22]">{selectedRequest.position || '—'}</dd>

                    <dt className="text-[#746661]">Project / Site</dt>
                    <dd className="text-[#1E1E22]">{selectedRequest.projectName || '—'}</dd>

                    <dt className="text-[#746661]">Nationality</dt>
                    <dd className="text-[#1E1E22]">{selectedRequest.nationality || '—'}</dd>

                    <dt className="text-[#746661]">Contact</dt>
                    <dd className="font-mono text-[#1E1E22]">
                      {selectedRequest.contactNumber || '—'}
                    </dd>
                  </dl>
                </div>

                {/* Form-Type-Specific OR Dynamic Department Form Specifications */}
                <div className="space-y-2.5">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#746661] border-b border-[#EFEFEF] pb-1.5 flex items-center gap-1.5">
                    {selectedRequest.requestType === 'Vacation' ? (
                      <Plane className="w-3.5 h-3.5 text-[#FF6900]" />
                    ) : selectedRequest.requestType === 'Vehicle' ? (
                      <Car className="w-3.5 h-3.5 text-[#FF6900]" />
                    ) : selectedRequest.requestType === 'Accommodation' ? (
                      <BedDouble className="w-3.5 h-3.5 text-[#FF6900]" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-[#FF6900]" />
                    )}
                    {selectedRequest.formTitle || `${selectedRequest.requestType} Specifications`}
                  </h4>

                  {selectedRequest.customFields && selectedRequest.customFields.length > 0 ? (
                    <dl className="grid grid-cols-2 gap-y-2 gap-x-3 text-xs">
                      {selectedRequest.requestedServiceDepartment && (
                        <>
                          <dt className="text-[#746661]">Form Owner Dept</dt>
                          <dd className="font-semibold text-[#1E1E22]">
                            {selectedRequest.requestedServiceDepartment}
                          </dd>
                        </>
                      )}
                      {selectedRequest.customFields.map((entry, idx) => (
                        <div key={`${entry.label}_${idx}`} className="contents">
                          <dt className="text-[#746661]">{entry.label}</dt>
                          <dd className="font-medium text-[#1E1E22] break-words">
                            {entry.value || '—'}
                          </dd>
                        </div>
                      ))}
                      <dt className="text-[#746661]">Priority</dt>
                      <dd className="font-semibold text-[#1E1E22]">{selectedRequest.urgency}</dd>
                      <dt className="text-[#746661]">Concerned Dept</dt>
                      <dd
                        className={
                          selectedRequest.concernedDepartment
                            ? 'font-semibold text-[#1E1E22]'
                            : 'text-[#746661] italic'
                        }
                      >
                        {selectedRequest.concernedDepartment || 'Selected on Dept Approval'}
                      </dd>
                    </dl>
                  ) : (
                    <>
                      {selectedRequest.requestType === 'Vacation' && (
                    <dl className="grid grid-cols-2 gap-y-2 gap-x-3 text-xs">
                      <dt className="text-[#746661]">Leave Type</dt>
                      <dd className="font-semibold text-[#1E1E22]">
                        {selectedRequest.leaveType || '—'}
                      </dd>

                      <dt className="text-[#746661]">Start Date</dt>
                      <dd className="font-mono tabular-nums font-semibold text-[#1E1E22]">
                        {formatDateOnly(selectedRequest.startDate)}
                      </dd>

                      <dt className="text-[#746661]">End Date</dt>
                      <dd className="font-mono tabular-nums text-[#1E1E22]">
                        {formatDateOnly(selectedRequest.endDate)}
                      </dd>

                      <dt className="text-[#746661]">Total Days</dt>
                      <dd className="font-mono tabular-nums text-[#1E1E22]">
                        {selectedRequest.totalDays || '—'}
                      </dd>

                      <dt className="text-[#746661]">Return to Work</dt>
                      <dd className="font-mono tabular-nums text-[#1E1E22]">
                        {formatDateOnly(selectedRequest.returnToWorkDate)}
                      </dd>

                      <dt className="text-[#746661]">Flight Ticket</dt>
                      <dd className="text-[#1E1E22]">
                        {selectedRequest.flightTicketRequired || 'No'}
                      </dd>

                      <dt className="text-[#746661]">Destination</dt>
                      <dd className="text-[#1E1E22]">
                        {selectedRequest.destinationCountry || '—'}
                      </dd>

                      <dt className="text-[#746661]">Reliever</dt>
                      <dd className="text-[#1E1E22]">{selectedRequest.relieverName || '—'}</dd>

                      <dt className="text-[#746661]">Emergency Contact</dt>
                      <dd className="text-[#1E1E22]">
                        {selectedRequest.emergencyContact || '—'}
                      </dd>

                      <dt className="text-[#746661]">Concerned Dept</dt>
                      <dd
                        className={
                          selectedRequest.concernedDepartment
                            ? 'font-semibold text-[#1E1E22]'
                            : 'text-[#746661] italic'
                        }
                      >
                        {selectedRequest.concernedDepartment || 'Selected on Dept Approval'}
                      </dd>
                    </dl>
                  )}

                  {selectedRequest.requestType === 'Accommodation' && (
                    <dl className="grid grid-cols-2 gap-y-2 gap-x-3 text-xs">
                      <dt className="text-[#746661]">Type</dt>
                      <dd className="font-semibold text-[#1E1E22]">
                        {selectedRequest.accommodationType || '—'}
                      </dd>

                      <dt className="text-[#746661]">Urgency</dt>
                      <dd className="font-semibold text-[#1E1E22]">{selectedRequest.urgency}</dd>

                      <dt className="text-[#746661]">Preferred Site</dt>
                      <dd className="text-[#1E1E22] flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-[#746661] shrink-0" />
                        {selectedRequest.preferredLocation || '—'}
                      </dd>

                      <dt className="text-[#746661]">Check-In Date</dt>
                      <dd className="font-mono tabular-nums font-semibold text-[#1E1E22] flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-[#746661] shrink-0" />
                        {formatDateOnly(selectedRequest.checkInDate)}
                      </dd>

                      <dt className="text-[#746661]">Check-Out Date</dt>
                      <dd className="font-mono tabular-nums text-[#1E1E22]">
                        {selectedRequest.checkOutDate
                          ? formatDateOnly(selectedRequest.checkOutDate)
                          : 'Ongoing / Open'}
                      </dd>

                      <dt className="text-[#746661]">Occupants</dt>
                      <dd className="font-mono tabular-nums text-[#1E1E22]">
                        {selectedRequest.occupantsCount || 1}
                      </dd>

                      <dt className="text-[#746661]">Duration Notes</dt>
                      <dd className="text-[#1E1E22]">{selectedRequest.durationNotes || '—'}</dd>

                      <dt className="text-[#746661]">Concerned Dept</dt>
                      <dd
                        className={
                          selectedRequest.concernedDepartment
                            ? 'font-semibold text-[#1E1E22]'
                            : 'text-[#746661] italic'
                        }
                      >
                        {selectedRequest.concernedDepartment || 'Selected on Dept Approval'}
                      </dd>
                    </dl>
                  )}

                  {selectedRequest.requestType === 'Vehicle' && (
                    <dl className="grid grid-cols-2 gap-y-2 gap-x-3 text-xs">
                      <dt className="text-[#746661]">Vehicle Type</dt>
                      <dd className="font-semibold text-[#1E1E22]">
                        {selectedRequest.vehicleType || '—'}
                      </dd>

                      <dt className="text-[#746661]">Driver Option</dt>
                      <dd className="text-[#1E1E22]">{selectedRequest.driverRequired || '—'}</dd>

                      <dt className="text-[#746661]">Required Date</dt>
                      <dd className="font-mono tabular-nums font-semibold text-[#1E1E22]">
                        {formatDateOnly(selectedRequest.startDate)}
                      </dd>

                      <dt className="text-[#746661]">Return Date</dt>
                      <dd className="font-mono tabular-nums text-[#1E1E22]">
                        {selectedRequest.endDate ? formatDateOnly(selectedRequest.endDate) : '—'}
                      </dd>

                      <dt className="text-[#746661]">Pickup Location</dt>
                      <dd className="text-[#1E1E22]">{selectedRequest.pickupLocation || '—'}</dd>

                      <dt className="text-[#746661]">Destination</dt>
                      <dd className="text-[#1E1E22]">{selectedRequest.dropOffLocation || '—'}</dd>

                      <dt className="text-[#746661]">Passengers</dt>
                      <dd className="font-mono tabular-nums text-[#1E1E22]">
                        {selectedRequest.passengersCount || 1}
                      </dd>

                      <dt className="text-[#746661]">License No.</dt>
                      <dd className="font-mono text-[#1E1E22]">
                        {selectedRequest.drivingLicenseNo || '—'}
                      </dd>

                      <dt className="text-[#746661]">Concerned Dept</dt>
                      <dd
                        className={
                          selectedRequest.concernedDepartment
                            ? 'font-semibold text-[#1E1E22]'
                            : 'text-[#746661] italic'
                        }
                      >
                        {selectedRequest.concernedDepartment || 'Selected on Dept Approval'}
                      </dd>
                    </dl>
                  )}
                    </>
                  )}
                </div>
              </div>

              {/* Reason / Justification */}
              {selectedRequest.reason && (
                <div className="p-3.5 bg-[#FAFAFA] border border-[#E3E3E3] rounded-lg">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#746661] mb-1">
                    Reason / Justification &amp; Special Notes
                  </div>
                  <p className="text-xs text-[#222222] whitespace-pre-wrap">
                    {selectedRequest.reason}
                  </p>
                </div>
              )}

              {/* Routing History Trail Notes */}
              {(selectedRequest.departmentRemarks ||
                selectedRequest.accommodationAssigned ||
                selectedRequest.deptAcknowledgedAt ||
                selectedRequest.revisionNotes ||
                selectedRequest.rejectionReason) && (
                <div className="space-y-2.5">
                  {selectedRequest.departmentRemarks && (
                    <div className="p-3 bg-[#FAFAFA] border border-[#E3E3E3] rounded-lg text-xs">
                      <div className="font-semibold text-[#1E1E22]">
                        Department Approval Remarks (
                        {selectedRequest.departmentReviewerName ||
                          selectedRequest.employeeDepartment}
                        )
                      </div>
                      <p className="text-[#555558] mt-0.5">{selectedRequest.departmentRemarks}</p>
                    </div>
                  )}

                  {selectedRequest.revisionNotes && (
                    <div className="p-3.5 bg-orange-50 border border-orange-200 rounded-lg text-xs">
                      <div className="font-bold text-orange-900 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-orange-600 shrink-0" />
                        Revision Requested by{' '}
                        {selectedRequest.concernedDepartment ||
                          selectedRequest.requestedServiceDepartment ||
                          'Concerned Department'}
                      </div>
                      <p className="text-orange-950 mt-1 whitespace-pre-wrap">
                        {selectedRequest.revisionNotes}
                      </p>
                    </div>
                  )}

                  {selectedRequest.accommodationAssigned && (
                    <div className="p-3.5 bg-teal-50 border border-teal-200 rounded-lg text-xs">
                      <div className="font-bold text-teal-950 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-teal-600 shrink-0" />
                        Done by {selectedRequest.concernedDepartment} ·{' '}
                        {selectedRequest.accommodationAssigned}
                      </div>
                      {selectedRequest.concernedDeptRemarks && (
                        <p className="text-teal-900 mt-1">
                          {selectedRequest.concernedDeptRemarks}
                        </p>
                      )}
                      {selectedRequest.concernedDeptCompletedAt && (
                        <p className="text-[11px] text-teal-700 mt-1 tabular-nums">
                          Sent back to {selectedRequest.employeeDepartment} on{' '}
                          {formatDateTimeShort(selectedRequest.concernedDeptCompletedAt)}
                          {selectedRequest.assignedTo ? ` by ${selectedRequest.assignedTo}` : ''}
                        </p>
                      )}
                    </div>
                  )}

                  {selectedRequest.deptAcknowledgedAt && (
                    <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs">
                      <div className="font-bold text-emerald-950">
                        Department Closure Acknowledged by {selectedRequest.deptAcknowledgedBy}
                      </div>
                      {selectedRequest.deptAcknowledgmentNotes && (
                        <p className="text-emerald-800 mt-0.5">
                          {selectedRequest.deptAcknowledgmentNotes}
                        </p>
                      )}
                      <p className="text-[11px] text-emerald-700 mt-1 tabular-nums">
                        Closed on {formatDateTimeShort(selectedRequest.deptAcknowledgedAt)}
                      </p>
                    </div>
                  )}

                  {selectedRequest.status === 'Rejected' && selectedRequest.rejectionReason && (
                    <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs">
                      <div className="font-bold text-red-900">Rejection Reason</div>
                      <p className="text-red-800 mt-0.5">{selectedRequest.rejectionReason}</p>
                    </div>
                  )}
                </div>
              )}

              {/* ========================================================= */}
              {/* INTERACTIVE 4-STAGE ACTION PANEL (HIDDEN ON PRINT)        */}
              {/* ========================================================= */}
              {canProcessRequests && (
                <div className="sample-print-hide border-t border-[#E3E3E3] pt-5">
                  {/* STAGE 2: EMPLOYEE DEPARTMENT REVIEW */}
                  {selectedRequest.status === 'Pending Department Review' && (
                    <div className="bg-[#FFF9F5] border border-[#FFD8BD] rounded-xl p-4 space-y-3.5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <h4 className="font-display text-sm font-bold text-[#1E1E22]">
                            Step 2 · {selectedRequest.employeeDepartment} Department Review &amp; Processing
                          </h4>
                          <p className="text-[11px] text-[#616164]">
                            Any member of {selectedRequest.employeeDepartment} can process, forward,
                            revise, or reject this request.
                          </p>
                        </div>
                        {selectedDeptMembers.length > 0 && (
                          <div className="text-[11px] text-[#746661] text-right">
                            {selectedDeptMembers.length} dept member
                            {selectedDeptMembers.length === 1 ? '' : 's'} authorized
                            {selectedApprovers.length > 0
                              ? ` · Lead: ${selectedApprovers[0].name}`
                              : ''}
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                            Processed / Reviewed By ({selectedRequest.employeeDepartment} Member)
                          </label>
                          <input
                            type="text"
                            list="dept-member-reviewers"
                            value={reviewerName}
                            onChange={(e) => setReviewerName(e.target.value)}
                            placeholder="Department member name"
                            className="w-full px-3 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                          />
                          {selectedDeptMembers.length > 0 && (
                            <datalist id="dept-member-reviewers">
                              {selectedDeptMembers.map((m) => (
                                <option key={m.id} value={m.name}>
                                  {m.name} ({m.role})
                                </option>
                              ))}
                            </datalist>
                          )}
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                            Send to Concerned Department (Where to Go After Approval){' '}
                            <span className="text-[#FF6900]">*</span>
                          </label>
                          <select
                            value={targetConcernedDept}
                            onChange={(e) => setTargetConcernedDept(e.target.value)}
                            className="w-full px-3 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                          >
                            <option value="">Select destination department...</option>
                            {referenceDepartments.map((dept) => (
                              <option key={dept} value={dept}>
                                {dept}
                              </option>
                            ))}
                            {[
                              selectedRequest.requestedServiceDepartment,
                              selectedRequest.concernedDepartment,
                              targetConcernedDept,
                            ]
                              .filter(
                                (val, idx, arr): val is string =>
                                  Boolean(val && val.trim()) &&
                                  arr.findIndex(
                                    (x) => x?.trim().toLowerCase() === val.trim().toLowerCase()
                                  ) === idx &&
                                  !referenceDepartments.some(
                                    (d) => d.toLowerCase() === val.trim().toLowerCase()
                                  )
                              )
                              .map((legacyDept) => (
                                <option key={legacyDept} value={legacyDept}>
                                  {legacyDept}
                                </option>
                              ))}
                          </select>
                          {!targetConcernedDept && (() => {
                            const suggestedDept =
                              selectedRequest.requestedServiceDepartment ||
                              referenceDepartments.find((d) => {
                                const lower = d.toLowerCase();
                                if (
                                  selectedRequest.requestType === 'Accommodation' ||
                                  selectedRequest.requestType === 'Vehicle'
                                ) {
                                  return lower === 'admin' || lower.includes('admin');
                                }
                                if (selectedRequest.requestType === 'Vacation') {
                                  return lower === 'hr' || lower.includes('hr');
                                }
                                return false;
                              }) ||
                              DEFAULT_CONCERNED_DEPT_BY_TYPE[selectedRequest.requestType];
                            if (!suggestedDept) return null;
                            return (
                              <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[#746661]">
                                <span>Suggested:</span>
                                <button
                                  type="button"
                                  onClick={() => setTargetConcernedDept(suggestedDept)}
                                  className="font-semibold text-[#FF6900] hover:underline cursor-pointer"
                                >
                                  {suggestedDept}
                                </button>
                              </div>
                            );
                          })()}
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                          Department Remarks (Optional)
                        </label>
                        <input
                          type="text"
                          value={deptRemarks}
                          onChange={(e) => setDeptRemarks(e.target.value)}
                          placeholder="Information verified — approved to proceed..."
                          className="w-full px-3 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                        />
                      </div>

                      {rejectMode ? (
                        <div className="p-3 bg-white border border-red-200 rounded-lg space-y-2">
                          <label className="block text-[11px] font-semibold text-red-800">
                            Rejection Reason / Comment <span className="text-red-600">*</span>
                          </label>
                          <input
                            type="text"
                            value={rejectionReason}
                            onChange={(e) => setRejectionReason(e.target.value)}
                            placeholder="Enter reason for rejecting..."
                            className="w-full px-3 py-1.5 text-xs bg-white border border-red-200 rounded-lg focus:outline-none focus:border-red-500"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={handleRejectRequest}
                              className="px-3 py-1.5 text-xs font-semibold bg-red-600 hover:bg-red-700 text-white rounded-lg cursor-pointer"
                            >
                              Confirm Reject
                            </button>
                            <button
                              type="button"
                              onClick={() => setRejectMode(false)}
                              className="px-3 py-1.5 text-xs font-semibold text-[#555558] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : reviseMode ? (
                        <div className="p-3 bg-white border border-orange-200 rounded-lg space-y-2">
                          <label className="block text-[11px] font-semibold text-orange-800">
                            Revision Instructions / Comment <span className="text-orange-600">*</span>
                          </label>
                          <input
                            type="text"
                            value={revisionNotesInput}
                            onChange={(e) => setRevisionNotesInput(e.target.value)}
                            placeholder="Explain what needs to be revised on this request..."
                            className="w-full px-3 py-1.5 text-xs bg-white border border-orange-200 rounded-lg focus:outline-none focus:border-orange-500"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={handleRequestRevision}
                              className="px-3 py-1.5 text-xs font-semibold bg-orange-600 hover:bg-orange-700 text-white rounded-lg cursor-pointer"
                            >
                              Confirm Revise Request
                            </button>
                            <button
                              type="button"
                              onClick={() => setReviseMode(false)}
                              className="px-3 py-1.5 text-xs font-semibold text-[#555558] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setReviseMode(false);
                                setRejectMode(true);
                              }}
                              className="px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 border border-red-200 rounded-lg cursor-pointer"
                            >
                              Reject
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRejectMode(false);
                                setReviseMode(true);
                              }}
                              className="px-3 py-2 text-xs font-semibold text-orange-700 hover:bg-orange-50 border border-orange-200 rounded-lg cursor-pointer"
                            >
                              Revise the Request
                            </button>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {(() => {
                              const matchedTpl = requestFormTemplates.find(
                                (t) =>
                                  (selectedRequest.formTemplateId &&
                                    t.id === selectedRequest.formTemplateId) ||
                                  (selectedRequest.formTitle &&
                                    t.title.trim().toLowerCase() ===
                                      selectedRequest.formTitle.trim().toLowerCase())
                              );
                              const isInternalRequest =
                                matchedTpl?.routingFlow === 'internal' ||
                                Boolean(
                                  selectedRequest.requestedServiceDepartment &&
                                    matchesDepartmentScope(
                                      selectedRequest.requestedServiceDepartment,
                                      selectedRequest.employeeDepartment
                                    )
                                );
                              return (
                                <>
                                  <button
                                    type="button"
                                    disabled={actionBusy}
                                    onClick={handleDepartmentProcess}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#1E1E22] hover:bg-[#323233] disabled:opacity-50 text-white rounded-lg cursor-pointer"
                                  >
                                    <Play className="w-3.5 h-3.5 text-[#FF6900]" />
                                    {actionBusy ? 'Starting...' : 'Process Request'}
                                  </button>
                                  {isInternalRequest && (
                                    <button
                                      type="button"
                                      disabled={actionBusy}
                                      onClick={handleInternalApproveComplete}
                                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-lg cursor-pointer"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      {actionBusy
                                        ? 'Completing...'
                                        : `Approve & Complete (${selectedRequest.employeeDepartment} Internal)`}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={actionBusy || !targetConcernedDept}
                                    onClick={handleDepartmentApprove}
                                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold disabled:opacity-50 rounded-lg cursor-pointer ${
                                      isInternalRequest
                                        ? 'bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] text-[#1E1E22]'
                                        : 'bg-[#FF6900] hover:bg-[#E05A00] text-white'
                                    }`}
                                  >
                                    <Send className="w-3.5 h-3.5" />
                                    {actionBusy
                                      ? 'Forwarding...'
                                      : targetConcernedDept
                                      ? `Approve & Send to ${targetConcernedDept}`
                                      : 'Select Destination Dept to Forward'}
                                  </button>
                                </>
                              );
                            })()}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* REVISE REQUESTED PANEL: RESUBMIT REVISED REQUEST OR CONCERNED ACTION */}
                  {selectedRequest.status === 'Revise Requested' && (
                    <div className="space-y-4">
                      <div className="bg-orange-50/70 border border-orange-300 rounded-xl p-4 space-y-3">
                        <div>
                          <h4 className="font-display text-sm font-bold text-orange-950 flex items-center gap-1.5">
                            <AlertTriangle className="w-4 h-4 text-orange-600" />
                            Revision Requested — Resubmit to{' '}
                            {selectedRequest.concernedDepartment ||
                              selectedRequest.requestedServiceDepartment ||
                              'Concerned Department'}
                          </h4>
                          <p className="text-[11px] text-orange-900 mt-0.5">
                            {selectedRequest.employeeDepartment} can add a revision response below
                            and send the request back to{' '}
                            <strong>
                              {selectedRequest.concernedDepartment ||
                                selectedRequest.requestedServiceDepartment ||
                                'the concerned department'}
                            </strong>
                            .
                          </p>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                            Revision Update / Response Comment
                          </label>
                          <textarea
                            rows={2}
                            value={revisionResponseInput}
                            onChange={(e) => setRevisionResponseInput(e.target.value)}
                            placeholder="Explain what was updated or corrected..."
                            className="w-full px-3 py-1.5 text-xs bg-white border border-orange-200 rounded-lg focus:outline-none focus:border-[#FF6900]"
                          />
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => {
                                setReviseMode(false);
                                setRejectMode(true);
                              }}
                              className="px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 bg-white border border-red-200 rounded-lg cursor-pointer"
                            >
                              Reject
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={handleConcernedStart}
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-lg cursor-pointer"
                            >
                              <Play className="w-3.5 h-3.5" />
                              Move to On Process
                            </button>
                          </div>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={handleResubmitRevisedRequest}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#FF6900] hover:bg-[#E05A00] disabled:opacity-50 text-white rounded-lg cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" />
                            {actionBusy
                              ? 'Resubmitting...'
                              : `Submit Revised Request to ${
                                  selectedRequest.concernedDepartment ||
                                  selectedRequest.requestedServiceDepartment ||
                                  'Concerned Dept'
                                }`}
                          </button>
                        </div>

                        {rejectMode && (
                          <div className="p-3 bg-white border border-red-200 rounded-lg space-y-2">
                            <label className="block text-[11px] font-semibold text-red-800">
                              Rejection Reason / Comment <span className="text-red-600">*</span>
                            </label>
                            <input
                              type="text"
                              value={rejectionReason}
                              onChange={(e) => setRejectionReason(e.target.value)}
                              placeholder="Explain why this request is rejected..."
                              className="w-full px-3 py-1.5 text-xs bg-white border border-red-200 rounded-lg focus:outline-none focus:border-red-500"
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={handleRejectRequest}
                                className="px-3 py-1.5 text-xs font-semibold bg-red-600 hover:bg-red-700 text-white rounded-lg cursor-pointer"
                              >
                                Confirm Reject
                              </button>
                              <button
                                type="button"
                                onClick={() => setRejectMode(false)}
                                className="px-3 py-1.5 text-xs font-semibold text-[#555558] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* STAGE 3: CONCERNED DEPARTMENT FULL STATUS & ACTION CONTROL PANEL */}
                  {(selectedRequest.status === 'Sent to Concerned Department' ||
                    selectedRequest.status === 'In Progress') && (
                    <div
                      className={`border rounded-xl p-4 space-y-3.5 ${
                        selectedRequest.status === 'In Progress'
                          ? 'bg-blue-50/40 border-blue-200'
                          : 'bg-[#FAFAFA] border-[#E3E3E3]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="font-display text-sm font-bold text-[#1E1E22]">
                            Step 3 ·{' '}
                            {selectedRequest.concernedDepartment ||
                              selectedRequest.requestedServiceDepartment ||
                              'Concerned Department'}{' '}
                            — Status &amp; Actions
                          </h4>
                          <p className="text-[11px] text-[#616164]">
                            Update status ({selectedRequest.status === 'In Progress' ? 'currently On Process' : 'awaiting action'}): set{' '}
                            <strong>On Process</strong>, ask to <strong>Revise the Request</strong>,{' '}
                            <strong>Reject</strong>, mark <strong>Done</strong>, or{' '}
                            <strong>Complete</strong> with your comment.
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                            Assigned Coordinator / PIC
                          </label>
                          <input
                            type="text"
                            value={assignedTo}
                            onChange={(e) => setAssignedTo(e.target.value)}
                            placeholder="Coordinator name"
                            className="w-full px-3 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                            {getFulfillmentFieldLabel(selectedRequest.requestType).label}{' '}
                            <span className="text-[10px] font-normal text-[#746661]">
                              (Required for Done)
                            </span>
                          </label>
                          <input
                            type="text"
                            value={fulfillmentRef}
                            onChange={(e) => setFulfillmentRef(e.target.value)}
                            placeholder={
                              getFulfillmentFieldLabel(selectedRequest.requestType).placeholder
                            }
                            className="w-full px-3 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                          Concerned Department Comment / Action Remarks
                        </label>
                        <textarea
                          rows={2}
                          value={concernedRemarks}
                          onChange={(e) => setConcernedRemarks(e.target.value)}
                          placeholder="Add comment for On Process update, revision request, rejection reason, or completion details..."
                          className="w-full px-3 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                        />
                      </div>

                      {rejectMode ? (
                        <div className="p-3 bg-white border border-red-200 rounded-lg space-y-2">
                          <label className="block text-[11px] font-semibold text-red-800">
                            Rejection Reason / Comment <span className="text-red-600">*</span>
                          </label>
                          <input
                            type="text"
                            value={rejectionReason}
                            onChange={(e) => setRejectionReason(e.target.value)}
                            placeholder="Explain why this request is rejected..."
                            className="w-full px-3 py-1.5 text-xs bg-white border border-red-200 rounded-lg focus:outline-none focus:border-red-500"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={handleRejectRequest}
                              className="px-3 py-1.5 text-xs font-semibold bg-red-600 hover:bg-red-700 text-white rounded-lg cursor-pointer"
                            >
                              Confirm Reject
                            </button>
                            <button
                              type="button"
                              onClick={() => setRejectMode(false)}
                              className="px-3 py-1.5 text-xs font-semibold text-[#555558] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : reviseMode ? (
                        <div className="p-3 bg-white border border-orange-200 rounded-lg space-y-2">
                          <label className="block text-[11px] font-semibold text-orange-800">
                            What Needs to Be Revised? <span className="text-orange-600">*</span>
                          </label>
                          <input
                            type="text"
                            value={revisionNotesInput}
                            onChange={(e) => setRevisionNotesInput(e.target.value)}
                            placeholder="Specify missing details, wrong dates, or documents needed..."
                            className="w-full px-3 py-1.5 text-xs bg-white border border-orange-200 rounded-lg focus:outline-none focus:border-orange-500"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={handleRequestRevision}
                              className="px-3 py-1.5 text-xs font-semibold bg-orange-600 hover:bg-orange-700 text-white rounded-lg cursor-pointer"
                            >
                              Confirm Revise Request
                            </button>
                            <button
                              type="button"
                              onClick={() => setReviseMode(false)}
                              className="px-3 py-1.5 text-xs font-semibold text-[#555558] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => {
                                setReviseMode(false);
                                if (!rejectionReason && concernedRemarks.trim()) {
                                  setRejectionReason(concernedRemarks.trim());
                                }
                                setRejectMode(true);
                              }}
                              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 bg-white border border-red-200 rounded-lg cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Reject
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => {
                                setRejectMode(false);
                                if (!revisionNotesInput && concernedRemarks.trim()) {
                                  setRevisionNotesInput(concernedRemarks.trim());
                                }
                                setReviseMode(true);
                              }}
                              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-orange-700 hover:bg-orange-50 bg-white border border-orange-200 rounded-lg cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Revise the Request
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={handleConcernedStart}
                              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold disabled:opacity-50 rounded-lg cursor-pointer ${
                                selectedRequest.status === 'In Progress'
                                  ? 'bg-blue-700 hover:bg-blue-800 text-white'
                                  : 'bg-[#1E1E22] hover:bg-[#323233] text-white'
                              }`}
                            >
                              <Play className="w-3.5 h-3.5 text-[#FF6900]" />
                              {selectedRequest.status === 'In Progress'
                                ? 'Save On Process Update'
                                : 'On Process'}
                            </button>

                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={handleConcernedSendBackDone}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white rounded-lg cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" />
                              Done · Send Back
                            </button>

                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={handleConcernedMarkComplete}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Complete
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* STAGE 4: EMPLOYEE DEPARTMENT ACKNOWLEDGES DONE & CLOSES */}
                  {selectedRequest.status === 'Returned to Department (Done)' && (
                    <div className="bg-teal-50/70 border border-teal-300 rounded-xl p-4 space-y-3.5">
                      <div>
                        <h4 className="font-display text-sm font-bold text-teal-950">
                          Step 4 · Returned as Done to {selectedRequest.employeeDepartment}
                        </h4>
                        <p className="text-[11px] text-teal-900">
                          {selectedRequest.concernedDepartment} has finished this request and sent
                          it back saying <strong>Done</strong>. Confirm receipt to close the
                          request, or request a revision if anything still needs correction.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                            Acknowledged By ({selectedRequest.employeeDepartment})
                          </label>
                          <input
                            type="text"
                            value={ackByName}
                            onChange={(e) => setAckByName(e.target.value)}
                            placeholder="Department representative"
                            className="w-full px-3 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                            Closing Note (Optional)
                          </label>
                          <input
                            type="text"
                            value={ackNotes}
                            onChange={(e) => setAckNotes(e.target.value)}
                            placeholder="e.g. Received and notified employee via email."
                            className="w-full px-3 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                          />
                        </div>
                      </div>

                      {reviseMode ? (
                        <div className="p-3 bg-white border border-orange-200 rounded-lg space-y-2">
                          <label className="block text-[11px] font-semibold text-orange-800">
                            Revision Comment <span className="text-orange-600">*</span>
                          </label>
                          <input
                            type="text"
                            value={revisionNotesInput}
                            onChange={(e) => setRevisionNotesInput(e.target.value)}
                            placeholder="Explain what still needs revision..."
                            className="w-full px-3 py-1.5 text-xs bg-white border border-orange-200 rounded-lg focus:outline-none focus:border-orange-500"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={handleRequestRevision}
                              className="px-3 py-1.5 text-xs font-semibold bg-orange-600 hover:bg-orange-700 text-white rounded-lg cursor-pointer"
                            >
                              Confirm Revise Request
                            </button>
                            <button
                              type="button"
                              onClick={() => setReviseMode(false)}
                              className="px-3 py-1.5 text-xs font-semibold text-[#555558] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => setReviseMode(true)}
                            className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-orange-700 hover:bg-orange-50 bg-white border border-orange-200 rounded-lg cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Revise the Request
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={handleDepartmentAcknowledgeClose}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {actionBusy ? 'Closing...' : 'Acknowledge Done & Complete'}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* SHARE COMPLETED INFO WITH EMPLOYEE VIA EMAIL */}
                  {selectedRequest.status === 'Completed' && (() => {
                    const lastEmailShare = [...(selectedRequest.statusComments || [])]
                      .reverse()
                      .find((c) =>
                        c.comment.toLowerCase().includes('shared completed request details with employee via email')
                      );
                    const cleanTo = extractPlainEmailsString(shareEmailTo);
                    const isValidRecipient = cleanTo.length > 0;
                    const effectiveSubject =
                      shareEmailSubject.trim() ||
                      `[${selectedRequest.requestCode}] ${selectedRequest.formTitle || selectedRequest.requestType} — Completed`;
                    const effectiveBody = shareEmailBody.trim();
                    const outlookWebUrl = isValidRecipient
                      ? buildOutlookWebComposeUrl(cleanTo, effectiveSubject, effectiveBody)
                      : '#';
                    const safeMailtoUrl = isValidRecipient
                      ? buildSafeMailtoUrl(cleanTo, effectiveSubject, effectiveBody)
                      : '#';

                    return (
                      <div
                        ref={emailShareSectionRef}
                        className="sample-print-hide bg-emerald-50/70 border border-emerald-200 rounded-xl p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                              <Mail className="w-4 h-4" />
                            </div>
                            <h4 className="font-display text-sm font-bold text-emerald-950">
                              Share Completed Info with Employee via Email
                            </h4>
                          </div>
                          {lastEmailShare && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 bg-white border border-emerald-200 px-2.5 py-1 rounded-md">
                              <MailCheck className="w-3.5 h-3.5 text-emerald-600" />
                              Shared {formatDateTimeShort(lastEmailShare.createdAt)}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                              Employee Email (To) <span className="text-[#FF6900]">*</span>
                            </label>
                            <RecipientDirectoryInput
                              value={shareEmailTo}
                              onChange={(nextVal) => {
                                setShareEmailTo(nextVal);
                                setEmailShareFeedback('');
                              }}
                              contacts={directoryContactOptions}
                              preferredDepartments={[
                                selectedRequest.employeeDepartment || '',
                                selectedRequest.concernedDepartment || '',
                                'HR',
                              ]}
                              placeholder="firstname.lastname@applus.com; type name to add team member"
                              className="w-full px-3 py-1.5 text-xs font-mono bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                            />
                            <p className="mt-1 text-[10px] text-[#64748B]">
                              Tip: Add <code className="font-mono font-bold text-[#111111]">;</code> and type a name or department to insert team members.
                            </p>
                          </div>
                          <div>
                            <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                              Email Subject
                            </label>
                            <input
                              type="text"
                              value={shareEmailSubject}
                              onChange={(e) => setShareEmailSubject(e.target.value)}
                              className="w-full px-3 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                            Completed Request Information to Share
                          </label>
                          <textarea
                            rows={6}
                            value={shareEmailBody}
                            onChange={(e) => setShareEmailBody(e.target.value)}
                            className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900] leading-relaxed"
                          />
                        </div>

                        {emailShareFeedback && (
                          <div className="px-3 py-2 bg-white border border-emerald-300 rounded-lg text-xs text-emerald-900 font-medium flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span>{emailShareFeedback}</span>
                          </div>
                        )}

                        <div className="flex flex-nowrap items-center justify-center gap-2 pt-1 overflow-x-auto">
                          <button
                            type="button"
                            onClick={() => void handleCopyCompletedEmail()}
                            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-[11px] sm:text-xs font-semibold bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] text-[#1E1E22] rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                          >
                            {copiedEmailText ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5 text-[#746661]" />
                            )}
                            {copiedEmailText ? 'Copied!' : 'Copy Email Text'}
                          </button>
                          <a
                            href={safeMailtoUrl}
                            target="_top"
                            onClick={(e) => {
                              if (!isValidRecipient) {
                                e.preventDefault();
                                validateCompletedEmailInputs();
                                return;
                              }
                              void logCompletedEmailShare(
                                'Set Mail',
                                cleanTo,
                                effectiveSubject,
                                `Opened Set Mail for ${cleanTo} and logged on ${selectedRequest.requestCode}.`
                              );
                            }}
                            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-[11px] sm:text-xs font-semibold bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] text-[#1E1E22] rounded-lg whitespace-nowrap shrink-0 ${
                              !isValidRecipient ? 'opacity-50 pointer-events-none' : ''
                            }`}
                          >
                            <Mail className="w-3.5 h-3.5 text-[#746661]" />
                            Set Mail
                          </a>
                          <button
                            type="button"
                            disabled={sharingEmail || !isValidRecipient}
                            onClick={() => void handleDownloadCompletedEml()}
                            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-[11px] sm:text-xs font-semibold bg-[#1E1E22] hover:bg-[#323233] disabled:opacity-50 text-white rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                            title="Downloads a ready-to-send .eml email file for Classic Desktop Outlook"
                          >
                            <Download className="w-3.5 h-3.5 text-[#FF6900]" />
                            Outlook Draft (.eml)
                          </button>
                          <a
                            href={outlookWebUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => {
                              if (!isValidRecipient) {
                                e.preventDefault();
                                validateCompletedEmailInputs();
                                return;
                              }
                              void logCompletedEmailShare(
                                'Outlook Web',
                                cleanTo,
                                effectiveSubject,
                                `Opened Outlook Web compose for ${cleanTo} and logged on ${selectedRequest.requestCode}.`
                              );
                            }}
                            className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-[11px] sm:text-xs font-semibold bg-[#FF6900] hover:bg-[#E05A00] text-white rounded-lg whitespace-nowrap shrink-0 ${
                              !isValidRecipient ? 'opacity-50 pointer-events-none' : ''
                            }`}
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            Open in Outlook Web
                          </a>
                        </div>
                      </div>
                    );
                  })()}

                  {/* DEPARTMENT FOLLOW-UP TO CONCERNED DEPARTMENT PANEL */}
                  {(selectedRequest.status !== 'Completed' &&
                    selectedRequest.status !== 'Rejected') ||
                  (selectedRequest.followUpHistory &&
                    selectedRequest.followUpHistory.length > 0) ? (
                    <div className="mt-4 bg-[#FFFBF7] border border-[#FFE0C7] rounded-xl p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <BellRing className="w-4 h-4 text-[#FF6900]" />
                          <div>
                            <h4 className="font-display text-xs font-bold text-[#1E1E22]">
                              {selectedRequest.employeeDepartment} Follow-Up to{' '}
                              {selectedRequest.concernedDepartment ||
                                selectedRequest.requestedServiceDepartment ||
                                'Concerned Department'}
                            </h4>
                            <p className="text-[11px] text-[#616164]">
                              Record every follow-up with date and time so{' '}
                              {selectedRequest.concernedDepartment ||
                                selectedRequest.requestedServiceDepartment ||
                                'the concerned department'}{' '}
                              and {selectedRequest.employeeDepartment} have a complete audit log.
                            </p>
                          </div>
                        </div>
                        {(selectedRequest.followUpCount || 0) > 0 && (
                          <span className="font-mono text-[11px] font-bold text-[#C24E00]">
                            {selectedRequest.followUpCount} follow-up
                            {selectedRequest.followUpCount === 1 ? '' : 's'}
                          </span>
                        )}
                      </div>

                      {selectedRequest.followUpHistory &&
                        selectedRequest.followUpHistory.length > 0 && (
                          <div className="space-y-1.5 max-h-44 overflow-y-auto">
                            {selectedRequest.followUpHistory.map((fu, idx) => (
                              <div
                                key={fu.id}
                                className="p-2.5 bg-white border border-[#EFEFEF] rounded-lg text-xs"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                  <span className="font-semibold text-[#1E1E22]">
                                    <span className="font-mono text-[#FF6900] mr-1.5">
                                      #{idx + 1}
                                    </span>
                                    {fu.fromDepartment} → {fu.toDepartment}{' '}
                                    <span className="font-normal text-[#616164]">
                                      ({fu.sentBy})
                                    </span>
                                  </span>
                                  <span className="font-mono text-[#1E1E22] font-semibold tabular-nums">
                                    {formatDateTimeShort(fu.sentAt)}
                                  </span>
                                </div>
                                <p className="text-[#323233] mt-1">{fu.message}</p>
                              </div>
                            ))}
                          </div>
                        )}

                      {selectedRequest.status !== 'Completed' &&
                        selectedRequest.status !== 'Rejected' && (
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end pt-1">
                            <div className="sm:col-span-4">
                              <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#746661] mb-1">
                                Follow-Up Date &amp; Time
                              </label>
                              <input
                                type="datetime-local"
                                value={followUpDateTime}
                                onChange={(e) => setFollowUpDateTime(e.target.value)}
                                className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                              />
                            </div>
                            <div className="sm:col-span-5">
                              <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#746661] mb-1">
                                Follow-Up Note
                              </label>
                              <input
                                type="text"
                                value={followUpMessage}
                                onChange={(e) => setFollowUpMessage(e.target.value)}
                                placeholder={`Follow up with ${
                                  selectedRequest.concernedDepartment ||
                                  selectedRequest.requestedServiceDepartment ||
                                  'Concerned Dept'
                                }...`}
                                className="w-full px-3 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                              />
                            </div>
                            <div className="sm:col-span-3">
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={handleSendFollowUpModal}
                                className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#FF6900] hover:bg-[#E05A00] disabled:opacity-50 text-white rounded-lg cursor-pointer"
                              >
                                <MessageSquarePlus className="w-3.5 h-3.5" />
                                Record Follow-Up
                              </button>
                            </div>
                          </div>
                        )}
                    </div>
                  ) : null}

                  {/* COMMENTS & STATUS UPDATES THREAD (ALWAYS AVAILABLE) */}
                  <div className="mt-4 bg-[#FAFAFA] border border-[#E3E3E3] rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <MessageSquare className="w-4 h-4 text-[#1E1E22]" />
                        <h4 className="font-display text-xs font-bold text-[#1E1E22]">
                          Comments &amp; Status Updates
                        </h4>
                      </div>
                      {(selectedRequest.statusComments?.length || 0) > 0 && (
                        <span className="font-mono text-[11px] font-bold text-[#1E1E22]">
                          {selectedRequest.statusComments.length} comment
                          {selectedRequest.statusComments.length === 1 ? '' : 's'}
                        </span>
                      )}
                    </div>

                    {selectedRequest.statusComments && selectedRequest.statusComments.length > 0 ? (
                      <div className="space-y-2 max-h-52 overflow-y-auto pr-0.5">
                        {selectedRequest.statusComments.map((entry, idx) => (
                          <div
                            key={entry.id}
                            className="p-2.5 bg-white border border-[#EAEAEA] rounded-lg text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[#746661]">#{idx + 1}</span>
                                <span className="font-semibold text-[#1E1E22]">
                                  {entry.authorName}
                                </span>
                                {entry.department && (
                                  <span className="text-[#616164]">({entry.department})</span>
                                )}
                                {entry.actionStatus && (
                                  <span className="font-semibold text-[#FF6900]">
                                    · {getStatusVisual(entry.actionStatus).shortLabel}
                                  </span>
                                )}
                              </div>
                              <span className="font-mono text-[#616164] tabular-nums">
                                {formatDateTimeShort(entry.createdAt)}
                              </span>
                            </div>
                            <p className="text-[#222222] mt-1 whitespace-pre-wrap">
                              {entry.comment}
                            </p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="p-3 bg-white border border-dashed border-[#D4D4D8] rounded-lg text-[11px] text-[#746661]">
                        No comments recorded yet. Add a comment below to update the concerned or
                        submitting department.
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-2 pt-1">
                      <input
                        type="text"
                        value={newCommentText}
                        onChange={(e) => setNewCommentText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            handlePostComment();
                          }
                        }}
                        placeholder="Write a comment or status note..."
                        className="flex-1 px-3 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                      />
                      <button
                        type="button"
                        disabled={commentBusy || !newCommentText.trim()}
                        onClick={handlePostComment}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#1E1E22] hover:bg-[#323233] disabled:opacity-45 text-white rounded-lg cursor-pointer shrink-0"
                      >
                        <Send className="w-3.5 h-3.5 text-[#FF6900]" />
                        {commentBusy ? 'Posting...' : 'Post Comment'}
                      </button>
                    </div>
                  </div>

                  {/* REJECTED REOPEN OPTION */}
                  {selectedRequest.status === 'Rejected' && (
                    <div className="mt-4 flex justify-end">
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={handleReopenRequest}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-[#E3E3E3] text-[#1E1E22] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reopen to Department Review
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Print-only Comments & Status Updates Log */}
              {selectedRequest.statusComments && selectedRequest.statusComments.length > 0 && (
                <div className="hidden print:block pt-4 border-t border-[#E3E3E3] space-y-2 text-xs">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#746661]">
                    Comments &amp; Status Updates ({selectedRequest.statusComments.length})
                  </div>
                  <div className="space-y-1.5">
                    {selectedRequest.statusComments.map((entry, idx) => (
                      <div key={entry.id} className="flex items-start justify-between gap-4">
                        <div>
                          <strong>#{idx + 1}</strong> {entry.authorName}
                          {entry.department ? ` (${entry.department})` : ''}
                          {entry.actionStatus
                            ? ` · ${getStatusVisual(entry.actionStatus).shortLabel}`
                            : ''}
                          : {entry.comment}
                        </div>
                        <div className="font-mono whitespace-nowrap">
                          {formatDateTimeShort(entry.createdAt)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Print-only Recorded Follow-Ups */}
              {selectedRequest.followUpHistory && selectedRequest.followUpHistory.length > 0 && (
                <div className="hidden print:block pt-4 border-t border-[#E3E3E3] space-y-2 text-xs">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#746661]">
                    Recorded Follow-Up Log ({selectedRequest.followUpHistory.length})
                  </div>
                  <div className="space-y-1.5">
                    {selectedRequest.followUpHistory.map((fu, idx) => (
                      <div key={fu.id} className="flex items-start justify-between gap-4">
                        <div>
                          <strong>#{idx + 1}</strong> {fu.fromDepartment} → {fu.toDepartment} (
                          {fu.sentBy}): {fu.message}
                        </div>
                        <div className="font-mono whitespace-nowrap">
                          {formatDateTimeShort(fu.sentAt)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Print-only Signature Strip */}
              <div className="hidden print:grid grid-cols-4 gap-4 pt-8 mt-8 border-t border-[#E3E3E3] text-xs">
                <div>
                  <div className="text-[10px] uppercase text-[#746661]">1. Employee</div>
                  <div className="mt-8 border-t border-[#323233] pt-1 font-semibold">
                    {selectedRequest.employeeName}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-[#746661]">2. Dept Approval</div>
                  <div className="mt-8 border-t border-[#323233] pt-1 font-semibold">
                    {selectedRequest.departmentReviewerName ||
                      selectedRequest.departmentHODName ||
                      'HOD / Manager'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-[#746661]">3. Concerned Dept</div>
                  <div className="mt-8 border-t border-[#323233] pt-1 font-semibold">
                    {selectedRequest.assignedTo ||
                      selectedRequest.concernedDepartment ||
                      'Concerned Dept'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase text-[#746661]">4. Dept Closure</div>
                  <div className="mt-8 border-t border-[#323233] pt-1 font-semibold">
                    {selectedRequest.deptAcknowledgedBy || 'Department Rep'}
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="sample-print-hide px-6 py-3.5 bg-[#FAFAFA] border-t border-[#E3E3E3] flex flex-wrap items-center justify-between gap-3">
              <div>
                {permissions.canEditCandidate &&
                  (!confirmDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  ) : (
                    <div className="inline-flex items-center gap-2">
                      <span className="text-xs font-semibold text-red-700">Delete request?</span>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={handleDeleteRequest}
                        className="px-2.5 py-1 text-xs font-semibold bg-red-600 hover:bg-red-700 text-white rounded-md cursor-pointer"
                      >
                        Yes, Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="px-2.5 py-1 text-xs font-medium text-[#555558] hover:text-[#1E1E22] cursor-pointer"
                      >
                        No
                      </button>
                    </div>
                  ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadPrintableRequest}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-[#E3E3E3] bg-white hover:bg-[#F6F6F6] text-[#1E1E22] rounded-lg cursor-pointer"
                  title="Download a formatted printable HTML copy (Print / Save as PDF)"
                >
                  <Download className="w-3.5 h-3.5 text-[#746661]" />
                  Download Printable Copy
                </button>
                <button
                  type="button"
                  disabled={printingRequest}
                  onClick={() => void handlePrintRequest()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-[#E3E3E3] bg-white hover:bg-[#F6F6F6] disabled:opacity-50 text-[#1E1E22] rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  {printingRequest ? 'Preparing Print...' : 'Print Request'}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedRequestId(null)}
                  className="px-3.5 py-1.5 text-xs font-semibold bg-[#1E1E22] hover:bg-[#323233] text-white rounded-lg cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* QUICK FOLLOW-UP MODAL (DATE, TIME & RECORDED LOG)                   */}
      {/* =================================================================== */}
      {quickFollowUpRequest && (
        <div className="sample-print-hide fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-[#E3E3E3] rounded-xl w-full max-w-xl max-h-[88vh] flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-5 py-4 bg-[#1E1E22] text-white flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs">
                  <BellRing className="w-4 h-4 text-[#FF6900] shrink-0" />
                  <span className="font-mono font-bold text-[#FF6900]">
                    {quickFollowUpRequest.requestCode}
                  </span>
                  <span className="text-zinc-400">·</span>
                  <span className="text-zinc-300 truncate">
                    {quickFollowUpRequest.formTitle || `${quickFollowUpRequest.requestType} Form`}
                  </span>
                </div>
                <h3 className="font-display text-base font-bold mt-0.5 truncate">
                  Follow Up: {quickFollowUpRequest.employeeDepartment} →{' '}
                  {quickFollowUpRequest.concernedDepartment ||
                    quickFollowUpRequest.requestedServiceDepartment ||
                    'Concerned Dept'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setQuickFollowUpRequestId(null)}
                aria-label="Close follow-up modal"
                className="p-1.5 text-zinc-400 hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Request Context Strip */}
              <div className="p-3 bg-[#FAFAFA] border border-[#E3E3E3] rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-semibold text-[#1E1E22]">
                    {quickFollowUpRequest.employeeName}{' '}
                    <span className="font-normal text-[#616164]">
                      ({quickFollowUpRequest.employeeDepartment})
                    </span>
                  </div>
                  <div className="text-[11px] text-[#746661] mt-0.5">
                    Status:{' '}
                    <strong className="text-[#1E1E22]">{quickFollowUpRequest.status}</strong>
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono text-[11px] font-bold text-[#C24E00]">
                    {quickFollowUpRequest.followUpCount || 0} Follow-Up
                    {(quickFollowUpRequest.followUpCount || 0) === 1 ? '' : 's'} Recorded
                  </div>
                  {quickFollowUpRequest.lastFollowUpAt && (
                    <div className="text-[11px] text-[#746661] font-mono tabular-nums">
                      Last: {formatDateTimeShort(quickFollowUpRequest.lastFollowUpAt)}
                    </div>
                  )}
                </div>
              </div>

              {/* New Follow-Up Form */}
              <div className="p-4 bg-[#FFFBF7] border border-[#FFE0C7] rounded-xl space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-[#1E1E22]">
                    Record Follow-Up Date &amp; Time
                  </label>
                  <button
                    type="button"
                    onClick={() => setQuickFollowUpDateTime(toLocalDateTimeInputValue())}
                    className="text-[11px] font-semibold text-[#FF6900] hover:underline cursor-pointer"
                  >
                    Set to Current Date &amp; Time
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#555558] mb-1">
                      Follow-Up Date &amp; Time <span className="text-[#FF6900]">*</span>
                    </label>
                    <input
                      type="datetime-local"
                      value={quickFollowUpDateTime}
                      onChange={(e) => setQuickFollowUpDateTime(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#555558] mb-1">
                      Target Department
                    </label>
                    <div className="w-full px-3 py-2 text-xs font-semibold text-[#1E1E22] bg-white border border-[#E3E3E3] rounded-lg">
                      {quickFollowUpRequest.concernedDepartment ||
                        quickFollowUpRequest.requestedServiceDepartment ||
                        'Concerned Department'}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#555558] mb-1">
                    Follow-Up Note / Remarks (Optional)
                  </label>
                  <textarea
                    rows={2}
                    value={quickFollowUpNote}
                    onChange={(e) => setQuickFollowUpNote(e.target.value)}
                    placeholder={`e.g. ${quickFollowUpRequest.employeeDepartment} followed up with ${
                      quickFollowUpRequest.concernedDepartment ||
                      quickFollowUpRequest.requestedServiceDepartment ||
                      'Admin'
                    } for status update...`}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={quickFollowUpBusy}
                    onClick={handleRecordQuickFollowUp}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#FF6900] hover:bg-[#E05A00] disabled:opacity-50 text-white rounded-lg cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {quickFollowUpBusy ? 'Recording...' : 'Record Follow-Up'}
                  </button>
                </div>
              </div>

              {/* Recorded Follow-Up History on this Request */}
              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#746661]">
                  Recorded Follow-Ups on This Request (
                  {quickFollowUpRequest.followUpHistory?.length || 0})
                </div>
                {quickFollowUpRequest.followUpHistory &&
                quickFollowUpRequest.followUpHistory.length > 0 ? (
                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {[...quickFollowUpRequest.followUpHistory]
                      .reverse()
                      .map((fu, revIdx, arr) => {
                        const seqNo = arr.length - revIdx;
                        return (
                          <div
                            key={fu.id}
                            className="p-3 bg-white border border-[#E3E3E3] rounded-lg text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <span className="font-semibold text-[#1E1E22]">
                                <span className="font-mono text-[#FF6900] mr-1.5">#{seqNo}</span>
                                {fu.fromDepartment} → {fu.toDepartment}{' '}
                                <span className="font-normal text-[#616164]">({fu.sentBy})</span>
                              </span>
                              <span className="font-mono font-semibold text-[#1E1E22] tabular-nums">
                                {formatDateTimeShort(fu.sentAt)}
                              </span>
                            </div>
                            <p className="text-[#323233] mt-1">{fu.message}</p>
                          </div>
                        );
                      })}
                  </div>
                ) : (
                  <div className="p-4 bg-[#FAFAFA] border border-dashed border-[#D4D4D8] rounded-lg text-center text-xs text-[#746661]">
                    No follow-ups recorded on this request yet. Click{' '}
                    <strong className="text-[#1E1E22]">Record Follow-Up</strong> above to log your
                    first follow-up with date and time.
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="px-5 py-3 bg-[#FAFAFA] border-t border-[#E3E3E3] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const id = quickFollowUpRequest.id;
                  setQuickFollowUpRequestId(null);
                  setSelectedRequestId(id);
                }}
                className="text-xs font-semibold text-[#FF6900] hover:underline cursor-pointer"
              >
                Open Full Request Details
              </button>
              <button
                type="button"
                onClick={() => setQuickFollowUpRequestId(null)}
                className="px-3.5 py-1.5 text-xs font-semibold bg-[#1E1E22] hover:bg-[#323233] text-white rounded-lg cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
