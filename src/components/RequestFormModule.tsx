import { useEffect, useMemo, useState } from 'react';
import {
  BedDouble,
  BellRing,
  Calendar,
  Car,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileCheck2,
  FileText,
  MailCheck,
  MapPin,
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
import { useAppData } from '../context/AppDataContext';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import {
  deleteEmployeeRequest,
  sendEmployeeRequestFollowUp,
  updateEmployeeRequest,
} from '../services/firestoreService';
import {
  DEFAULT_CONCERNED_DEPT_BY_TYPE,
  EMPLOYEE_REQUEST_TYPES,
  type EmployeeRequestRecord,
  type EmployeeRequestStatus,
  type EmployeeRequestType,
} from '../types/mobilization';
import { DepartmentFormBuilder } from './DepartmentFormBuilder';
import { DepartmentFormTables } from './DepartmentFormTables';
import { DepartmentStatusTracker } from './DepartmentStatusTracker';
import { EmployeeRequestPortal } from './EmployeeRequestPortal';

interface RequestFormModuleProps {
  initialSelectedId?: string | null;
  onClearInitialSelection?: () => void;
  onOpenStandalonePortal?: () => void;
}

type ActiveViewTab = 'queue' | 'tables' | 'dept_status' | 'builder' | 'portal';

function formatDateTimeShort(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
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
        shortLabel: 'In Progress',
        stepIndex: 2,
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
    notify,
    settings,
  } = useAppData();

  const [activeTab, setActiveTab] = useState<ActiveViewTab>('queue');
  const [tableTarget, setTableTarget] = useState<{
    dept?: string;
    templateId?: string;
  } | null>(null);
  const [builderCreateDept, setBuilderCreateDept] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<'ALL' | EmployeeRequestType>('ALL');
  const [stageFilter, setStageFilter] = useState<'ALL' | EmployeeRequestStatus>('ALL');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Selected request modal state
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [rejectMode, setRejectMode] = useState(false);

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
  const [followUpMessage, setFollowUpMessage] = useState('');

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

  const departmentOptions = useMemo(() => {
    const list = [...referenceDepartments];
    const seen = new Set(list.map((d) => d.toLowerCase()));
    employeeRequests.forEach((r) => {
      const name = r.employeeDepartment.trim();
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        list.push(name);
      }
    });
    return list;
  }, [referenceDepartments, employeeRequests]);

  const findDepartmentApprovers = (deptName: string) => {
    const target = deptName.trim().toLowerCase();
    if (!target) return [];
    return directoryContacts.filter(
      (c) =>
        c.department.trim().toLowerCase() === target &&
        (c.role === 'HOD' || c.role === 'Manager')
    );
  };

  const selectedRequest = useMemo(
    () => employeeRequests.find((r) => r.id === selectedRequestId) ?? null,
    [employeeRequests, selectedRequestId]
  );

  // Sync modal fields whenever selectedRequest changes
  useEffect(() => {
    if (!selectedRequest) return;
    const approvers = findDepartmentApprovers(selectedRequest.employeeDepartment);
    const defaultReviewer =
      selectedRequest.departmentReviewerName ||
      selectedRequest.departmentHODName ||
      approvers[0]?.name ||
      profile?.displayName ||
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
        selectedRequest.departmentReviewerName ||
        approvers[0]?.name ||
        profile?.displayName ||
        ''
    );
    setAckNotes(selectedRequest.deptAcknowledgmentNotes || '');
    setRejectionReason(selectedRequest.rejectionReason || '');
    setFollowUpMessage('');
    setRejectMode(false);
    setConfirmDelete(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRequest?.id, selectedRequest?.status]);

  // Summary metrics
  const metrics = useMemo(() => {
    let pendingDept = 0;
    let sentConcerned = 0;
    let inProgress = 0;
    let returnedDone = 0;
    let completed = 0;
    let rejected = 0;
    for (const r of employeeRequests) {
      if (r.status === 'Pending Department Review') pendingDept++;
      else if (r.status === 'Sent to Concerned Department') sentConcerned++;
      else if (r.status === 'In Progress') inProgress++;
      else if (r.status === 'Returned to Department (Done)') returnedDone++;
      else if (r.status === 'Completed') completed++;
      else if (r.status === 'Rejected') rejected++;
    }
    return {
      total: employeeRequests.length,
      pendingDept,
      sentConcerned,
      inProgress,
      returnedDone,
      completed,
      rejected,
    };
  }, [employeeRequests]);

  // Filtered queue rows
  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return employeeRequests.filter((r) => {
      if (typeFilter !== 'ALL' && r.requestType !== typeFilter) return false;
      if (stageFilter !== 'ALL' && r.status !== stageFilter) return false;
      if (deptFilter !== 'ALL' && r.employeeDepartment !== deptFilter) return false;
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
  }, [employeeRequests, typeFilter, stageFilter, deptFilter, searchQuery]);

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
      await updateEmployeeRequest(
        profile,
        selectedRequest,
        {
          status: 'Sent to Concerned Department',
          departmentReviewerName: reviewerName.trim() || profile.displayName,
          departmentReviewedAt: new Date().toISOString(),
          departmentRemarks: deptRemarks.trim(),
          concernedDepartment: destinationDept,
          rejectionReason: '',
        },
        'Department Approved & Sent to Concerned Dept',
        `Approved by ${reviewerName.trim() || profile.displayName} (${selectedRequest.employeeDepartment}) → Sent to ${destinationDept}`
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

  // Stage 3a: Concerned Department starts processing
  const handleConcernedStart = async () => {
    if (!profile || !selectedRequest) return;
    setActionBusy(true);
    try {
      await updateEmployeeRequest(
        profile,
        selectedRequest,
        {
          status: 'In Progress',
          assignedTo: assignedTo.trim() || profile.displayName,
          concernedDeptStartedAt: new Date().toISOString(),
          concernedDeptRemarks: concernedRemarks.trim(),
        },
        'Concerned Department Started Process',
        `Started by ${assignedTo.trim() || profile.displayName} (${selectedRequest.concernedDepartment})`
      );
      notify(
        'success',
        `${selectedRequest.requestCode} started by ${selectedRequest.concernedDepartment}.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to start process.');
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
      const doneNote =
        concernedRemarks.trim() ||
        `Done — ${selectedRequest.requestType} request fulfilled and sent back to ${selectedRequest.employeeDepartment}.`;
      await updateEmployeeRequest(
        profile,
        selectedRequest,
        {
          status: 'Returned to Department (Done)',
          assignedTo: assignedTo.trim() || selectedRequest.assignedTo || profile.displayName,
          concernedDeptStartedAt: selectedRequest.concernedDeptStartedAt || nowIso,
          concernedDeptCompletedAt: nowIso,
          accommodationAssigned: fulfillmentRef.trim(),
          concernedDeptRemarks: doneNote,
        },
        'Concerned Dept Marked Done & Sent Back to Department',
        `Done (${fulfillmentRef.trim()}) → Sent back to ${selectedRequest.employeeDepartment}`
      );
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

  // Stage 4 -> Closed: Employee Department acknowledges Done and closes request
  const handleDepartmentAcknowledgeClose = async () => {
    if (!profile || !selectedRequest) return;
    setActionBusy(true);
    try {
      await updateEmployeeRequest(
        profile,
        selectedRequest,
        {
          status: 'Completed',
          deptAcknowledgedBy: ackByName.trim() || profile.displayName,
          deptAcknowledgedAt: new Date().toISOString(),
          deptAcknowledgmentNotes:
            ackNotes.trim() || 'Acknowledged by department and communicated to employee.',
        },
        'Department Acknowledged & Closed Request',
        `Acknowledged by ${ackByName.trim() || profile.displayName} (${selectedRequest.employeeDepartment})`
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
    if (!rejectionReason.trim()) {
      notify('error', 'Please enter a rejection reason.');
      return;
    }
    setActionBusy(true);
    try {
      const isDeptStage = selectedRequest.status === 'Pending Department Review';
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
          rejectionReason: rejectionReason.trim(),
        },
        isDeptStage ? 'Rejected by Employee Department' : 'Rejected by Concerned Department',
        `Rejected: ${rejectionReason.trim()}`
      );
      setRejectMode(false);
      notify('info', `${selectedRequest.requestCode} marked Rejected.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to reject request.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleReopenRequest = async () => {
    if (!profile || !selectedRequest) return;
    setActionBusy(true);
    try {
      await updateEmployeeRequest(
        profile,
        selectedRequest,
        {
          status: 'Pending Department Review',
          rejectionReason: '',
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
    setActionBusy(true);
    try {
      await sendEmployeeRequestFollowUp(profile, selectedRequest, note);
      setFollowUpMessage('');
      notify(
        'success',
        `Follow-up sent from ${selectedRequest.employeeDepartment} to ${targetDept}.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to send follow-up.');
    } finally {
      setActionBusy(false);
    }
  };

  const handlePrintRequest = () => {
    document.body.classList.add('printing-sample-doc');
    window.print();
    setTimeout(() => {
      document.body.classList.remove('printing-sample-doc');
    }, 300);
  };

  const selectedApprovers = useMemo(
    () => (selectedRequest ? findDepartmentApprovers(selectedRequest.employeeDepartment) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedRequest?.employeeDepartment, directoryContacts]
  );

  return (
    <div className="space-y-5">
      {/* Top Page Header */}
      <div className="sample-print-hide flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="font-display text-xl font-bold text-[#1E1E22] tracking-tight">
              Request Form
            </h2>
            <span className="text-xs font-medium text-[#746661]">
              · Department Form Builder · Live Status &amp; Follow-Up
            </span>
          </div>
          <p className="text-xs text-[#616164] mt-1">
            Departments build their own forms (HR, Admin, IT, etc.) → Employee selects service form
            &amp; submits to their Department → Department submits to Concerned Dept &amp; tracks
            status with follow-up.
          </p>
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
              Form Tables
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
            <button
              type="button"
              onClick={() => setActiveTab('builder')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'builder'
                  ? 'bg-[#1E1E22] text-white'
                  : 'text-[#555558] hover:text-[#1E1E22]'
              }`}
            >
              Form Builder ({requestFormTemplates.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('portal')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'portal'
                  ? 'bg-[#1E1E22] text-white'
                  : 'text-[#555558] hover:text-[#1E1E22]'
              }`}
            >
              Employee Portal
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopyPortalLink}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] text-[#1E1E22] rounded-lg transition-colors cursor-pointer"
            title="Copy standalone employee request page link"
          >
            <Copy className="w-3.5 h-3.5 text-[#746661]" />
            Copy Link
          </button>

          {onOpenStandalonePortal && (
            <button
              type="button"
              onClick={onOpenStandalonePortal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#FF6900] hover:bg-[#E05A00] text-white rounded-lg transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Employee Web Page
            </button>
          )}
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
              {metrics.sentConcerned} new · {metrics.inProgress} active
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
          {/* Toolbar */}
          <div className="p-4 border-b border-[#E3E3E3] space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Stage Filter Tabs */}
              <div className="flex flex-wrap items-center gap-1.5">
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
                    { key: 'In Progress', label: `In Progress (${metrics.inProgress})` },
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
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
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
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#746661] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search ref #, name, email..."
                    className="pl-8 pr-3 py-1.5 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:bg-white focus:border-[#FF6900] w-52"
                  />
                </div>

                <select
                  value={typeFilter}
                  onChange={(e) =>
                    setTypeFilter(e.target.value as 'ALL' | EmployeeRequestType)
                  }
                  aria-label="Filter by Request Type"
                  className="px-2.5 py-1.5 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:bg-white focus:border-[#FF6900]"
                >
                  <option value="ALL">All Forms</option>
                  {EMPLOYEE_REQUEST_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t} Form
                    </option>
                  ))}
                </select>

                <select
                  value={deptFilter}
                  onChange={(e) => setDeptFilter(e.target.value)}
                  aria-label="Filter by Employee Department"
                  className="px-2.5 py-1.5 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:bg-white focus:border-[#FF6900]"
                >
                  <option value="ALL">All Departments</option>
                  {departmentOptions.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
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
                {employeeRequests.length === 0
                  ? 'No employee requests submitted yet'
                  : 'No requests match the selected filters'}
              </h3>
              <p className="text-xs text-[#616164] max-w-md mx-auto mt-1.5">
                {employeeRequests.length === 0
                  ? 'Employees can verify their department and email in the Online Request Portal, choose Vacation, Accommodation, or Vehicle Form, and submit directly to their department.'
                  : 'Try clearing the search query or switching to another workflow stage or form type.'}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                {employeeRequests.length > 0 && (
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
                <button
                  type="button"
                  onClick={() => setActiveTab('portal')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#FF6900] hover:bg-[#E05A00] text-white rounded-lg cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Open Online Request Portal
                </button>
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
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFEFEF] text-xs">
                  {filteredRequests.map((req) => {
                    const visual = getStatusVisual(req.status);
                    const summary = getFormTypeSummary(req);
                    const nextActionLabel =
                      req.status === 'Pending Department Review'
                        ? 'Dept Review'
                        : req.status === 'Sent to Concerned Department'
                        ? 'Start Process'
                        : req.status === 'In Progress'
                        ? 'Mark Done'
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
                          {(req.followUpCount || 0) > 0 && (
                            <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800 mt-1">
                              <BellRing className="w-3 h-3 text-[#FF6900]" />
                              Follow-up #{req.followUpCount}
                            </div>
                          )}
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

                        <td className="py-3.5 px-4 align-top whitespace-nowrap">
                          <div className={`font-semibold ${visual.text}`}>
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
                        </td>

                        <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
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
                                : req.status === 'Returned to Department (Done)'
                                ? 'bg-teal-700 hover:bg-teal-800 text-white'
                                : 'border border-[#E3E3E3] text-[#323233] hover:bg-[#F6F6F6]'
                            }`}
                          >
                            {nextActionLabel}
                          </button>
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
      {/* TAB 2: DEPARTMENT & FORM-SPECIFIC LIVE TABLES                       */}
      {/* =================================================================== */}
      {activeTab === 'tables' && (
        <div className="sample-print-hide">
          <DepartmentFormTables
            initialDepartment={tableTarget?.dept}
            initialTemplateId={tableTarget?.templateId}
            onSelectRequest={(id) => setSelectedRequestId(id)}
            onCreateFormForDepartment={(dept) => {
              setBuilderCreateDept(dept);
              setActiveTab('builder');
            }}
            onOpenPortal={() => setActiveTab('portal')}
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
      {/* TAB 4: DEPARTMENT FORM BUILDER                                      */}
      {/* =================================================================== */}
      {activeTab === 'builder' && (
        <div className="sample-print-hide">
          <DepartmentFormBuilder
            initialCreateDept={builderCreateDept}
            onClearInitialCreateDept={() => setBuilderCreateDept(null)}
            onOpenFormTable={(ownerDept, templateId) => {
              setTableTarget({ dept: ownerDept, templateId });
              setActiveTab('tables');
            }}
          />
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: EMBEDDED EMPLOYEE ONLINE REQUEST PORTAL                      */}
      {/* =================================================================== */}
      {activeTab === 'portal' && (
        <div className="sample-print-hide">
          <EmployeeRequestPortal
            onTrackRequest={(id) => {
              setSelectedRequestId(id);
              setActiveTab('dept_status');
            }}
          />
        </div>
      )}

      {/* =================================================================== */}
      {/* REQUEST DETAIL & 4-STAGE CLOSED-LOOP ROUTING MODAL                  */}
      {/* =================================================================== */}
      {selectedRequest && (
        <div
          className="sample-print-modal-overlay fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setSelectedRequestId(null)}
        >
          <div
            className="sample-print-modal-card bg-white border border-[#E3E3E3] rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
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
                {/* Step 1 */}
                <div className="p-3 rounded-lg border border-[#E3E3E3] bg-[#FAFAFA]">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono font-bold uppercase text-[#746661]">
                      1 · Employee
                    </span>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  </div>
                  <div className="text-xs font-bold text-[#1E1E22] mt-1">Verified &amp; Filed</div>
                  <div className="text-[11px] text-[#616164] mt-0.5 tabular-nums">
                    {formatDateOnly(selectedRequest.createdAt)}
                  </div>
                </div>

                {/* Step 2 */}
                <div
                  className={`p-3 rounded-lg border ${
                    selectedRequest.status === 'Pending Department Review'
                      ? 'border-amber-400 bg-amber-50/50'
                      : selectedRequest.status === 'Rejected' &&
                        !selectedRequest.concernedDeptStartedAt
                      ? 'border-red-300 bg-red-50/50'
                      : 'border-[#E3E3E3] bg-[#FAFAFA]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono font-bold uppercase text-[#746661] truncate pr-1">
                      2 · {selectedRequest.employeeDepartment}
                    </span>
                    {selectedRequest.status === 'Pending Department Review' ? (
                      <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                    ) : selectedRequest.status === 'Rejected' &&
                      !selectedRequest.concernedDeptStartedAt ? (
                      <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                  </div>
                  <div className="text-xs font-bold text-[#1E1E22] mt-1">
                    {selectedRequest.status === 'Pending Department Review'
                      ? 'Pending Review'
                      : selectedRequest.departmentReviewerName || 'Approved'}
                  </div>
                  <div className="text-[11px] text-[#616164] mt-0.5 tabular-nums">
                    {selectedRequest.departmentReviewedAt
                      ? formatDateOnly(selectedRequest.departmentReviewedAt)
                      : 'Awaiting approval'}
                  </div>
                </div>

                {/* Step 3 */}
                <div
                  className={`p-3 rounded-lg border ${
                    selectedRequest.status === 'Sent to Concerned Department'
                      ? 'border-[#FF6900] bg-[#FFF8F2]'
                      : selectedRequest.status === 'In Progress'
                      ? 'border-blue-400 bg-blue-50/50'
                      : selectedRequest.status === 'Returned to Department (Done)' ||
                        selectedRequest.status === 'Completed'
                      ? 'border-emerald-300 bg-emerald-50/40'
                      : 'border-[#E3E3E3] bg-[#FAFAFA]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono font-bold uppercase text-[#746661] truncate pr-1">
                      3 · {selectedRequest.concernedDepartment || 'Concerned Dept'}
                    </span>
                    {selectedRequest.status === 'Returned to Department (Done)' ||
                    selectedRequest.status === 'Completed' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : selectedRequest.status === 'In Progress' ? (
                      <Play className="w-4 h-4 text-blue-600 shrink-0" />
                    ) : selectedRequest.status === 'Sent to Concerned Department' ? (
                      <Send className="w-4 h-4 text-[#FF6900] shrink-0" />
                    ) : (
                      <Clock className="w-4 h-4 text-[#BDBDBD] shrink-0" />
                    )}
                  </div>
                  <div className="text-xs font-bold text-[#1E1E22] mt-1">
                    {selectedRequest.status === 'Returned to Department (Done)' ||
                    selectedRequest.status === 'Completed'
                      ? 'Done & Sent Back'
                      : selectedRequest.status === 'In Progress'
                      ? 'In Progress'
                      : selectedRequest.status === 'Sent to Concerned Department'
                      ? 'Ready to Start'
                      : 'Waiting'}
                  </div>
                  <div className="text-[11px] text-[#616164] mt-0.5 tabular-nums">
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
                      ? 'border-teal-400 bg-teal-50/60'
                      : selectedRequest.status === 'Completed'
                      ? 'border-emerald-400 bg-emerald-50/60'
                      : 'border-[#E3E3E3] bg-[#FAFAFA]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono font-bold uppercase text-[#746661] truncate pr-1">
                      4 · Back to Dept
                    </span>
                    {selectedRequest.status === 'Completed' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : selectedRequest.status === 'Returned to Department (Done)' ? (
                      <RotateCcw className="w-4 h-4 text-teal-700 shrink-0" />
                    ) : (
                      <Clock className="w-4 h-4 text-[#BDBDBD] shrink-0" />
                    )}
                  </div>
                  <div className="text-xs font-bold text-[#1E1E22] mt-1">
                    {selectedRequest.status === 'Completed'
                      ? 'Dept Acknowledged'
                      : selectedRequest.status === 'Returned to Department (Done)'
                      ? 'Done · Confirm Closure'
                      : 'Pending Completion'}
                  </div>
                  <div className="text-[11px] text-[#616164] mt-0.5 tabular-nums">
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
              {permissions.canEditCandidate && (
                <div className="sample-print-hide border-t border-[#E3E3E3] pt-5">
                  {/* STAGE 2: EMPLOYEE DEPARTMENT REVIEW */}
                  {selectedRequest.status === 'Pending Department Review' && (
                    <div className="bg-[#FFF9F5] border border-[#FFD8BD] rounded-xl p-4 space-y-3.5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <h4 className="font-display text-sm font-bold text-[#1E1E22]">
                            Step 2 · {selectedRequest.employeeDepartment} Department Review
                          </h4>
                          <p className="text-[11px] text-[#616164]">
                            Verify all employee details above. Once accepted, choose where to send
                            this request (Concerned Department) to start processing.
                          </p>
                        </div>
                        {selectedApprovers.length > 0 && (
                          <div className="text-[11px] text-[#746661] text-right">
                            Directory:{' '}
                            {selectedApprovers.map((a) => `${a.name} (${a.role})`).join(', ')}
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                            Approved By ({selectedRequest.employeeDepartment} HOD / Manager)
                          </label>
                          <input
                            type="text"
                            value={reviewerName}
                            onChange={(e) => setReviewerName(e.target.value)}
                            placeholder="Reviewer name"
                            className="w-full px-3 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                          />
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
                            Rejection Reason <span className="text-red-600">*</span>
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
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setRejectMode(true)}
                            className="px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 border border-red-200 rounded-lg cursor-pointer"
                          >
                            Reject Request
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy || !targetConcernedDept}
                            onClick={handleDepartmentApprove}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#FF6900] hover:bg-[#E05A00] disabled:opacity-50 text-white rounded-lg cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" />
                            {actionBusy
                              ? 'Forwarding...'
                              : targetConcernedDept
                              ? `Approve & Send to ${targetConcernedDept}`
                              : 'Select Destination Dept to Approve'}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* STAGE 3A: CONCERNED DEPARTMENT STARTS PROCESS */}
                  {selectedRequest.status === 'Sent to Concerned Department' && (
                    <div className="bg-[#FAFAFA] border border-[#E3E3E3] rounded-xl p-4 space-y-3.5">
                      <div>
                        <h4 className="font-display text-sm font-bold text-[#1E1E22]">
                          Step 3 · {selectedRequest.concernedDepartment} — Start Process
                        </h4>
                        <p className="text-[11px] text-[#616164]">
                          Approved by {selectedRequest.employeeDepartment}. Assign a coordinator and
                          start processing this {selectedRequest.requestType.toLowerCase()} request.
                        </p>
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
                            Initial Action Notes (Optional)
                          </label>
                          <input
                            type="text"
                            value={concernedRemarks}
                            onChange={(e) => setConcernedRemarks(e.target.value)}
                            placeholder="Processing notes..."
                            className="w-full px-3 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                          />
                        </div>
                      </div>

                      {rejectMode ? (
                        <div className="p-3 bg-white border border-red-200 rounded-lg space-y-2">
                          <label className="block text-[11px] font-semibold text-red-800">
                            Return / Rejection Reason <span className="text-red-600">*</span>
                          </label>
                          <input
                            type="text"
                            value={rejectionReason}
                            onChange={(e) => setRejectionReason(e.target.value)}
                            placeholder="Explain why this cannot be fulfilled..."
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
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setRejectMode(true)}
                            className="px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 border border-red-200 rounded-lg cursor-pointer"
                          >
                            Reject / Return
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={handleConcernedStart}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#1E1E22] hover:bg-[#323233] disabled:opacity-50 text-white rounded-lg cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5 text-[#FF6900]" />
                            {actionBusy ? 'Starting...' : 'Start Process'}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* STAGE 3B: CONCERNED DEPARTMENT MARKS DONE & SENDS BACK TO EMPLOYEE DEPT */}
                  {selectedRequest.status === 'In Progress' && (
                    <div className="bg-blue-50/50 border border-blue-200 rounded-xl p-4 space-y-3.5">
                      <div>
                        <h4 className="font-display text-sm font-bold text-[#1E1E22]">
                          Finish &amp; Send Back to {selectedRequest.employeeDepartment} ·{' '}
                          {selectedRequest.concernedDepartment}
                        </h4>
                        <p className="text-[11px] text-[#616164]">
                          Once finished, enter the reference/allocation details and send it back to{' '}
                          <strong>{selectedRequest.employeeDepartment}</strong> marked as{' '}
                          <strong>Done</strong>.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                            {getFulfillmentFieldLabel(selectedRequest.requestType).label}{' '}
                            <span className="text-[#FF6900]">*</span>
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
                        <div>
                          <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                            Completed By
                          </label>
                          <input
                            type="text"
                            value={assignedTo}
                            onChange={(e) => setAssignedTo(e.target.value)}
                            placeholder="Coordinator name"
                            className="w-full px-3 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                          Completion Message Back to {selectedRequest.employeeDepartment}
                        </label>
                        <input
                          type="text"
                          value={concernedRemarks}
                          onChange={(e) => setConcernedRemarks(e.target.value)}
                          placeholder={`Done — ${selectedRequest.requestType.toLowerCase()} arranged and ready for employee.`}
                          className="w-full px-3 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                        />
                      </div>

                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={handleConcernedSendBackDone}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white rounded-lg cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {actionBusy
                            ? 'Sending Back...'
                            : `Mark Done & Send Back to ${selectedRequest.employeeDepartment}`}
                        </button>
                      </div>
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
                          request.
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

                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={handleDepartmentAcknowledgeClose}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {actionBusy ? 'Closing...' : 'Acknowledge Done & Close Request'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* DEPARTMENT FOLLOW-UP TO CONCERNED DEPARTMENT PANEL */}
                  {(selectedRequest.status === 'Sent to Concerned Department' ||
                    selectedRequest.status === 'In Progress' ||
                    (selectedRequest.followUpHistory &&
                      selectedRequest.followUpHistory.length > 0)) && (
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
                              {selectedRequest.employeeDepartment} can follow up anytime so{' '}
                              {selectedRequest.concernedDepartment || 'the concerned department'}{' '}
                              sees the reminder immediately.
                            </p>
                          </div>
                        </div>
                        {(selectedRequest.followUpCount || 0) > 0 && (
                          <span className="font-mono text-[11px] font-bold text-[#C24E00]">
                            {selectedRequest.followUpCount} follow-up(s)
                          </span>
                        )}
                      </div>

                      {selectedRequest.followUpHistory &&
                        selectedRequest.followUpHistory.length > 0 && (
                          <div className="space-y-1.5 max-h-36 overflow-y-auto">
                            {selectedRequest.followUpHistory.map((fu) => (
                              <div
                                key={fu.id}
                                className="p-2.5 bg-white border border-[#EFEFEF] rounded-lg text-xs"
                              >
                                <div className="flex items-center justify-between gap-2 text-[11px]">
                                  <span className="font-semibold text-[#1E1E22]">
                                    {fu.fromDepartment} → {fu.toDepartment} ({fu.sentBy})
                                  </span>
                                  <span className="text-[#746661] tabular-nums">
                                    {formatDateTimeShort(fu.sentAt)}
                                  </span>
                                </div>
                                <p className="text-[#323233] mt-0.5">{fu.message}</p>
                              </div>
                            ))}
                          </div>
                        )}

                      {(selectedRequest.status === 'Sent to Concerned Department' ||
                        selectedRequest.status === 'In Progress') && (
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={followUpMessage}
                            onChange={(e) => setFollowUpMessage(e.target.value)}
                            placeholder={`Send follow-up reminder to ${
                              selectedRequest.concernedDepartment || 'Concerned Dept'
                            }...`}
                            className="flex-1 px-3 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                          />
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={handleSendFollowUpModal}
                            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#1E1E22] hover:bg-[#323233] disabled:opacity-50 text-white rounded-lg cursor-pointer shrink-0"
                          >
                            <MessageSquarePlus className="w-3.5 h-3.5 text-[#FF6900]" />
                            Send Follow-Up
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* REJECTED REOPEN OPTION */}
                  {selectedRequest.status === 'Rejected' && (
                    <div className="flex justify-end">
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

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrintRequest}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-[#E3E3E3] bg-white hover:bg-[#F6F6F6] text-[#1E1E22] rounded-lg cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Request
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
    </div>
  );
}
