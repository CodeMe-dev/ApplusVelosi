import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BedDouble,
  Building2,
  Car,
  CheckCircle2,
  FileText,
  KeyRound,
  MailCheck,
  Plane,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { isDepartmentOnlyUserProfile } from '../config/departmentModules';
import { useAppData } from '../context/AppDataContext';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import {
  MASTER_HR_EMPLOYEES_SEED,
  MASTER_HR_TEMP_IDS_SEED,
} from '../data/masterHrSeed';
import { formatFriendlyFirestoreError } from '../firebase';
import { matchesDepartmentScope } from '../utils/textFormat';
import { createEmployeeRequest } from '../services/firestoreService';
import {
  EMPTY_EMPLOYEE_REQUEST_FIELDS,
  REQUEST_URGENCIES,
  type AccommodationType,
  type DriverRequirement,
  type EmployeeRequestBaseFields,
  type EmployeeRequestCustomFieldEntry,
  type RequestFormTemplateRecord,
  type RequestUrgency,
  type VacationLeaveType,
  type VehicleRequestType,
} from '../types/mobilization';
import { ApplusLogo } from './ApplusLogo';

interface EmployeeRequestPortalProps {
  /** Standalone full-page web portal mode (when visiting ?portal=request) */
  standalone?: boolean;
  /** Optional callback to return to HR workspace from standalone preview */
  onExitStandalone?: () => void;
  /** Optional callback when user wants to jump straight to tracking a submitted request */
  onTrackRequest?: (requestId: string) => void;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const APPLUS_EMAIL_REGEX = /^[^\s@]+@([a-z0-9-]+\.)*applus(global)?\.(com|[a-z]{2})$/i;
const APPLUS_EMAIL_ERROR =
  'Only official Applus email addresses (@applus.com, @e.applus.com, or @applusglobal.com) are accepted.';

function generateSixDigitCode(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function getTemplateIcon(tpl: RequestFormTemplateRecord) {
  if (tpl.category === 'Vacation') return Plane;
  if (tpl.category === 'Accommodation') return BedDouble;
  if (tpl.category === 'Vehicle') return Car;
  return FileText;
}

export function EmployeeRequestPortal({
  standalone = false,
  onExitStandalone,
  onTrackRequest,
}: EmployeeRequestPortalProps) {
  const {
    profile,
    employeeRequests,
    requestFormTemplates,
    departmentDirectory,
    masterHrEmployees,
    masterHrTempIds,
    notify,
    toasts,
    dismissToast,
    settings,
  } = useAppData();

  const isDepartmentOnlyUser = isDepartmentOnlyUserProfile(profile);
  const userDept = (profile?.department || '').trim();
  const isScopedEmbeddedDept = !standalone && isDepartmentOnlyUser && Boolean(userDept);

  // Step 1: Employee Identity Gate state
  const [selectedDept, setSelectedDept] = useState(isScopedEmbeddedDept ? userDept : '');
  const [employeeEmail, setEmployeeEmail] = useState('');
  const [gateError, setGateError] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [generatedCode, setGeneratedCode] = useState('');
  const [enteredCode, setEnteredCode] = useState('');
  const [identityConfirmed, setIdentityConfirmed] = useState(false);
  const [emailVerified, setEmailVerified] = useState(false);

  // Step 2: Service Department & Form Template Selection
  const [selectedServiceDept, setSelectedServiceDept] = useState<string>(
    isScopedEmbeddedDept ? 'ALL' : ''
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);

  useEffect(() => {
    if (isScopedEmbeddedDept && userDept) {
      setSelectedDept(userDept);
      setSelectedServiceDept('ALL');
    }
  }, [isScopedEmbeddedDept, userDept]);

  // Step 3: Employee Info + Dynamic Field Values
  const [employeeInfo, setEmployeeInfo] = useState({
    employeeName: '',
    badgeNo: '',
    position: '',
    nationality: '',
    contactNumber: '',
    projectName: '',
    urgency: 'Normal' as RequestUrgency,
    reason: '',
  });
  const [dynamicValues, setDynamicValues] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const receiptRef = useRef<HTMLDivElement | null>(null);
  const [receipt, setReceipt] = useState<{
    id: string;
    requestCode: string;
    formTitle: string;
    employeeName: string;
    email: string;
    employeeDepartment: string;
    serviceDepartment: string;
    isInternal: boolean;
  } | null>(null);

  // Status check lookup (standalone portal)
  const [statusLookupQuery, setStatusLookupQuery] = useState('');
  const [showStatusCheck, setShowStatusCheck] = useState(false);

  // Active published forms: embedded department page shows only forms created by that department;
  // standalone web page and Recruitment owner see all active published forms.
  const activeTemplates = useMemo(() => {
    const published = requestFormTemplates.filter((t) => t.active);
    if (!isScopedEmbeddedDept) return published;
    return published.filter((t) => matchesDepartmentScope(t.ownerDepartment, userDept));
  }, [requestFormTemplates, isScopedEmbeddedDept, userDept]);

  // Group active forms by owning Service Department (e.g. Admin, HR, IT, Finance)
  const serviceDepartments = useMemo(() => {
    const map = new Map<string, RequestFormTemplateRecord[]>();
    activeTemplates.forEach((tpl) => {
      const dept = tpl.ownerDepartment.trim() || 'General';
      const arr = map.get(dept) || [];
      arr.push(tpl);
      map.set(dept, arr);
    });
    return Array.from(map.entries())
      .map(([department, forms]) => ({
        department,
        forms: [...forms].sort((a, b) => a.title.localeCompare(b.title)),
      }))
      .sort((a, b) => a.department.localeCompare(b.department));
  }, [activeTemplates]);

  const visibleForms = useMemo(() => {
    if (isScopedEmbeddedDept || !selectedServiceDept || selectedServiceDept === 'ALL') {
      return activeTemplates;
    }
    return activeTemplates.filter((t) => t.ownerDepartment === selectedServiceDept);
  }, [activeTemplates, selectedServiceDept, isScopedEmbeddedDept]);

  const selectedTemplate = useMemo(
    () => activeTemplates.find((t) => t.id === selectedTemplateId) ?? null,
    [activeTemplates, selectedTemplateId]
  );

  // Keep dynamicValues synced with any fields added/updated on selectedTemplate
  useEffect(() => {
    if (!selectedTemplate) return;
    setDynamicValues((prev) => {
      let changed = false;
      const next = { ...prev };
      selectedTemplate.fields.forEach((f) => {
        if (next[f.id] === undefined) {
          changed = true;
          if (f.type === 'select' && f.options.length > 0) {
            next[f.id] = f.options[0];
          } else if (f.type === 'checkbox') {
            next[f.id] = 'No';
          } else {
            next[f.id] = '';
          }
        }
      });
      return changed ? next : prev;
    });
  }, [selectedTemplate]);

  // Resolved directories for Step 1 "Your Department"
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

  // Official reference departments strictly from the Department Nav directory
  const departmentOptions = useMemo(() => {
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

  // Match employee in Master HR / Temp ID / Directory by email
  const matchedEmployeeByEmail = useMemo(() => {
    const clean = employeeEmail.trim().toLowerCase();
    if (!clean || !APPLUS_EMAIL_REGEX.test(clean)) return null;

    const emps =
      masterHrEmployees.length > 0 ? masterHrEmployees : MASTER_HR_EMPLOYEES_SEED;
    for (const e of emps) {
      if (
        e.email.trim().toLowerCase() === clean ||
        e.companyEmail.trim().toLowerCase() === clean
      ) {
        return {
          name: e.name.trim(),
          badgeNo: e.badgeNo.trim(),
          department: e.department.trim(),
          position: e.position.trim(),
          nationality: e.nationality.trim(),
          project: e.location.trim(),
          source: 'Master HR Directory',
        };
      }
    }

    const temps =
      masterHrTempIds.length > 0 ? masterHrTempIds : MASTER_HR_TEMP_IDS_SEED;
    for (const t of temps) {
      if (t.email.trim().toLowerCase() === clean) {
        return {
          name: t.name.trim(),
          badgeNo: t.badgeNo.trim(),
          department: t.department.trim(),
          position: t.position.trim(),
          nationality: '',
          project: t.project.trim(),
          source: 'Master HR Temp ID',
        };
      }
    }

    const dirMatch = directoryContacts.find(
      (c) => c.email.trim().toLowerCase() === clean
    );
    if (dirMatch) {
      return {
        name: dirMatch.name.trim(),
        badgeNo: '',
        department: dirMatch.department.trim(),
        position: dirMatch.role,
        nationality: '',
        project: '',
        source: 'Department Directory',
      };
    }

    return null;
  }, [employeeEmail, masterHrEmployees, masterHrTempIds, directoryContacts]);

  // Matched HOD / Manager for the employee's department
  const deptApprover = useMemo(() => {
    const target = selectedDept.trim().toLowerCase();
    if (!target) return null;
    const matches = directoryContacts.filter(
      (c) =>
        c.department.trim().toLowerCase() === target &&
        (c.role === 'HOD' || c.role === 'Manager')
    );
    return matches.find((m) => m.role === 'HOD') || matches[0] || null;
  }, [selectedDept, directoryContacts]);

  // Status check results
  const statusCheckResults = useMemo(() => {
    const q = statusLookupQuery.trim().toLowerCase();
    if (q.length < 3) return [];
    return employeeRequests
      .filter(
        (r) =>
          r.requestCode.toLowerCase().includes(q) ||
          r.email.toLowerCase().includes(q) ||
          r.badgeNo.toLowerCase() === q
      )
      .slice(0, 8);
  }, [statusLookupQuery, employeeRequests]);

  // Step 1a: Generate email confirmation code
  const handleSendConfirmation = () => {
    setGateError('');
    const trimmedEmail = employeeEmail.trim();
    if (!selectedDept.trim()) {
      setGateError('Please select your Department first.');
      return;
    }
    if (!trimmedEmail || !EMAIL_REGEX.test(trimmedEmail)) {
      setGateError(
        'Please enter a valid Employee Email Address. Requests cannot proceed without a confirmed email.'
      );
      return;
    }
    if (!APPLUS_EMAIL_REGEX.test(trimmedEmail)) {
      setGateError(APPLUS_EMAIL_ERROR);
      return;
    }

    const code = generateSixDigitCode();
    setGeneratedCode(code);
    setEnteredCode('');
    setCodeSent(true);
    notify('info', `Confirmation code generated for ${trimmedEmail}.`);
  };

  // Step 1b: Confirm identity
  const handleVerifyIdentity = () => {
    setGateError('');
    if (enteredCode.trim() !== generatedCode) {
      setGateError('Confirmation code does not match. Please enter the 6-digit code shown above.');
      return;
    }
    if (!identityConfirmed) {
      setGateError('Please tick the confirmation box to verify your identity.');
      return;
    }

    setEmailVerified(true);
    setReceipt(null);
    setEmployeeInfo((prev) => ({
      ...prev,
      employeeName: matchedEmployeeByEmail?.name || prev.employeeName || '',
      badgeNo: matchedEmployeeByEmail?.badgeNo || prev.badgeNo || '',
      position: matchedEmployeeByEmail?.position || prev.position || '',
      nationality: matchedEmployeeByEmail?.nationality || prev.nationality || '',
      projectName: matchedEmployeeByEmail?.project || prev.projectName || '',
    }));

    notify(
      'success',
      `Identity confirmed for ${employeeEmail.trim()}. Choose a service department and form below.`
    );
  };

  const handleResetVerification = () => {
    setEmailVerified(false);
    setCodeSent(false);
    setGeneratedCode('');
    setEnteredCode('');
    setIdentityConfirmed(false);
    setSelectedServiceDept('');
    setSelectedTemplateId(null);
    setDynamicValues({});
    setReceipt(null);
    setGateError('');
  };

  const handleSelectTemplate = (tpl: RequestFormTemplateRecord) => {
    setSelectedTemplateId(tpl.id);
    setSelectedServiceDept(tpl.ownerDepartment);
    setReceipt(null);
    setSubmitError('');
    const initialVals: Record<string, string> = {};
    tpl.fields.forEach((f) => {
      if (f.type === 'select' && f.options.length > 0) {
        initialVals[f.id] = f.options[0];
      } else if (f.type === 'checkbox') {
        initialVals[f.id] = 'No';
      } else {
        initialVals[f.id] = '';
      }
    });
    setDynamicValues(initialVals);
  };

  const handleSubmitRequest = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError('');

    const fail = (message: string) => {
      setSubmitError(message);
      notify('error', message);
    };

    if (!profile) {
      fail('Workspace session is initializing. Please wait a moment and try again.');
      return;
    }
    if (!emailVerified || !employeeEmail.trim() || !EMAIL_REGEX.test(employeeEmail.trim())) {
      fail('Verified Employee Email Address is mandatory before submitting.');
      return;
    }
    if (!APPLUS_EMAIL_REGEX.test(employeeEmail.trim())) {
      fail(APPLUS_EMAIL_ERROR);
      return;
    }
    if (!selectedDept.trim()) {
      fail('Please select your Department in Step 1 before submitting.');
      return;
    }
    if (!selectedTemplate) {
      fail('Please select a department request form.');
      return;
    }
    if (!employeeInfo.employeeName.trim()) {
      fail('Please enter your Full Name in section 1 (Employee Details).');
      return;
    }

    // Resolve and validate required dynamic fields (falling back to first option for required selects)
    const resolvedDynamicValues: Record<string, string> = { ...dynamicValues };
    for (const f of selectedTemplate.fields) {
      let val = (resolvedDynamicValues[f.id] ?? '').trim();
      if (!val && f.type === 'select' && f.required && f.options.length > 0) {
        val = f.options[0].trim();
        resolvedDynamicValues[f.id] = val;
      }
      if (!val && f.type === 'checkbox') {
        val = 'No';
        resolvedDynamicValues[f.id] = val;
      }
      if (f.required && !val) {
        fail(`Please fill out "${f.label}" before submitting.`);
        return;
      }
    }

    const customFields: EmployeeRequestCustomFieldEntry[] = selectedTemplate.fields.map((f) => ({
      label: f.label,
      value: (resolvedDynamicValues[f.id] ?? '').trim() || '—',
    }));

    // Also map standard fields for rich summary display if template uses starter field IDs
    const payload: Omit<EmployeeRequestBaseFields, 'requestCode' | 'status'> = {
      ...EMPTY_EMPLOYEE_REQUEST_FIELDS,
      requestType: selectedTemplate.category,
      urgency: employeeInfo.urgency,
      emailVerified: true,
      employeeName: employeeInfo.employeeName.trim(),
      badgeNo: employeeInfo.badgeNo.trim(),
      position: employeeInfo.position.trim(),
      nationality: employeeInfo.nationality.trim(),
      contactNumber: employeeInfo.contactNumber.trim(),
      email: employeeEmail.trim(),
      employeeDepartment: selectedDept.trim(),
      projectName: employeeInfo.projectName.trim(),
      // Legacy field mappings when present on starter templates
      accommodationType: (resolvedDynamicValues.accommodation_type as AccommodationType) || '',
      preferredLocation: resolvedDynamicValues.preferred_location || '',
      checkInDate: resolvedDynamicValues.checkin_date || '',
      checkOutDate: resolvedDynamicValues.checkout_date || '',
      durationNotes: resolvedDynamicValues.duration_notes || '',
      occupantsCount: Number(resolvedDynamicValues.occupants_count) || 0,
      leaveType: (resolvedDynamicValues.leave_type as VacationLeaveType) || '',
      startDate: resolvedDynamicValues.start_date || resolvedDynamicValues.required_date || '',
      endDate: resolvedDynamicValues.end_date || resolvedDynamicValues.return_date || '',
      returnToWorkDate: resolvedDynamicValues.return_date || '',
      totalDays: Number(resolvedDynamicValues.total_days) || 0,
      flightTicketRequired: resolvedDynamicValues.flight_ticket?.startsWith('Yes')
        ? 'Yes'
        : resolvedDynamicValues.flight_ticket === 'No'
        ? 'No'
        : '',
      destinationCountry: resolvedDynamicValues.destination || '',
      relieverName: resolvedDynamicValues.reliever || '',
      emergencyContact: resolvedDynamicValues.emergency_contact || '',
      vehicleType: (resolvedDynamicValues.vehicle_type as VehicleRequestType) || '',
      pickupLocation: resolvedDynamicValues.pickup_location || '',
      dropOffLocation: resolvedDynamicValues.dropoff_location || '',
      driverRequired: (resolvedDynamicValues.driver_option as DriverRequirement) || '',
      passengersCount: Number(resolvedDynamicValues.passengers_count) || 0,
      drivingLicenseNo: resolvedDynamicValues.license_no || '',
      reason: employeeInfo.reason.trim(),
      departmentHODName: deptApprover?.name || '',
      departmentHODEmail: deptApprover?.email || '',
      // Employee's department handles directly for internal forms, or approves & forwards for cross-dept forms
      concernedDepartment: '',
      formTemplateId: selectedTemplate.id,
      formTitle: selectedTemplate.title,
      requestedServiceDepartment:
        selectedTemplate.routingFlow === 'internal'
          ? selectedDept.trim()
          : selectedTemplate.ownerDepartment,
      customFields,
    };

    const isInternalForm = selectedTemplate.routingFlow === 'internal';

    setSubmitting(true);
    try {
      const { id, requestCode } = await createEmployeeRequest(
        profile,
        payload,
        employeeRequests.length
      );

      setReceipt({
        id,
        requestCode,
        formTitle: selectedTemplate.title,
        employeeName: employeeInfo.employeeName.trim(),
        email: employeeEmail.trim(),
        employeeDepartment: selectedDept.trim(),
        serviceDepartment: isInternalForm
          ? selectedDept.trim()
          : selectedTemplate.ownerDepartment,
        isInternal: isInternalForm,
      });

      // Reset dynamic fields while keeping verified identity active
      const cleared: Record<string, string> = {};
      selectedTemplate.fields.forEach((f) => {
        cleared[f.id] =
          f.type === 'select' && f.options.length > 0
            ? f.options[0]
            : f.type === 'checkbox'
            ? 'No'
            : '';
      });
      setDynamicValues(cleared);
      setEmployeeInfo((p) => ({ ...p, reason: '' }));
      setSubmitError('');

      notify(
        'success',
        isInternalForm
          ? `${selectedTemplate.title} (${requestCode}) submitted directly to ${selectedDept.trim()} (Internal).`
          : `${selectedTemplate.title} (${requestCode}) submitted to ${selectedDept.trim()}.`
      );

      setTimeout(() => {
        receiptRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 60);
    } catch (err) {
      fail(formatFriendlyFirestoreError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const portalContent = (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Workflow Guide Banner */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="flex items-start gap-2.5">
            <span className="w-6 h-6 rounded-md bg-[#FF6900] text-white font-mono text-xs font-bold flex items-center justify-center shrink-0">
              1
            </span>
            <div>
              <div className="text-xs font-bold text-[#1E1E22]">Verify &amp; Choose Form</div>
              <p className="text-[11px] text-[#616164] mt-0.5">
                Confirm your department &amp; email, pick the service dept (e.g. Admin / HR), and
                fill its form.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <span className="w-6 h-6 rounded-md bg-[#1E1E22] text-white font-mono text-xs font-bold flex items-center justify-center shrink-0">
              2
            </span>
            <div>
              <div className="text-xs font-bold text-[#1E1E22]">Your Dept Receives</div>
              <p className="text-[11px] text-[#616164] mt-0.5">
                Your department reviews, approves, and submits it to the concerned department.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <span className="w-6 h-6 rounded-md bg-[#F6F6F6] border border-[#D4D4D8] text-[#1E1E22] font-mono text-xs font-bold flex items-center justify-center shrink-0">
              3
            </span>
            <div>
              <div className="text-xs font-bold text-[#1E1E22]">Status &amp; Follow-Up</div>
              <p className="text-[11px] text-[#616164] mt-0.5">
                Your department tracks live status and can follow up with Admin / HR anytime.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-2.5">
            <span className="w-6 h-6 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 font-mono text-xs font-bold flex items-center justify-center shrink-0">
              4
            </span>
            <div>
              <div className="text-xs font-bold text-[#1E1E22]">Sent Back Done</div>
              <p className="text-[11px] text-[#616164] mt-0.5">
                Concerned dept completes and returns confirmation to your department.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* =================================================================== */}
      {/* STEP 1: EMPLOYEE DEPARTMENT & EMAIL CONFIRMATION GATE               */}
      {/* =================================================================== */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
        <div className="px-6 py-4 bg-[#1E1E22] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#FF6900]" />
            <div>
              <h3 className="font-display text-base font-bold tracking-tight">
                Step 1 · Employee Identity Confirmation
              </h3>
              <p className="text-[11px] text-zinc-400">
                Select your own department (e.g. TSS) and confirm your email address before browsing
                department forms.
              </p>
            </div>
          </div>
          {emailVerified && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
              <CheckCircle2 className="w-4 h-4" />
              Identity Confirmed
            </span>
          )}
        </div>

        <div className="p-6">
          {!emailVerified ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#323233] mb-1.5">
                    Your Department <span className="text-[#FF6900]">*</span>
                  </label>
                  <select
                    value={selectedDept}
                    disabled={codeSent}
                    onChange={(e) => {
                      setSelectedDept(e.target.value);
                      setGateError('');
                    }}
                    className="w-full px-3 py-2.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6] disabled:text-[#616164]"
                  >
                    <option value="">Choose your department (e.g. TSS)...</option>
                    {departmentOptions.map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#323233] mb-1.5">
                    Employee Email Address <span className="text-[#FF6900]">*</span>
                  </label>
                  <input
                    type="email"
                    value={employeeEmail}
                    disabled={codeSent}
                    onChange={(e) => {
                      setEmployeeEmail(e.target.value);
                      setGateError('');
                    }}
                    placeholder="e.g. firstname.lastname@applus.com or @applusglobal.com"
                    className={`w-full px-3 py-2.5 text-xs bg-white border rounded-lg focus:outline-none disabled:bg-[#F6F6F6] disabled:text-[#616164] ${
                      employeeEmail.includes('@') &&
                      EMAIL_REGEX.test(employeeEmail.trim()) &&
                      !APPLUS_EMAIL_REGEX.test(employeeEmail.trim())
                        ? 'border-red-400 focus:border-red-500'
                        : 'border-[#E3E3E3] focus:border-[#FF6900]'
                    }`}
                  />
                  {employeeEmail.includes('@') &&
                  EMAIL_REGEX.test(employeeEmail.trim()) &&
                  !APPLUS_EMAIL_REGEX.test(employeeEmail.trim()) ? (
                    <p className="mt-1 text-[11px] font-medium text-red-600">
                      {APPLUS_EMAIL_ERROR}
                    </p>
                  ) : (
                    <p className="mt-1 text-[11px] text-[#746661]">
                      Accepted domains: <span className="font-mono">@applus.com</span>,{' '}
                      <span className="font-mono">@e.applus.com</span>, or{' '}
                      <span className="font-mono">@applusglobal.com</span>
                    </p>
                  )}
                </div>
              </div>

              {matchedEmployeeByEmail && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-emerald-950">
                    <User className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      Record recognized: <strong>{matchedEmployeeByEmail.name}</strong>
                      {matchedEmployeeByEmail.badgeNo
                        ? ` · Badge ${matchedEmployeeByEmail.badgeNo}`
                        : ''}
                      {matchedEmployeeByEmail.position
                        ? ` · ${matchedEmployeeByEmail.position}`
                        : ''}
                    </span>
                  </div>
                  <span className="text-[11px] text-emerald-700">
                    {matchedEmployeeByEmail.source}
                  </span>
                </div>
              )}

              {selectedDept && deptApprover && (
                <div className="p-3 bg-[#FAFAFA] border border-[#E3E3E3] rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-[#1E1E22]">
                    <Building2 className="w-4 h-4 text-[#FF6900] shrink-0" />
                    <span>
                      Department Reviewer for <strong>{selectedDept}</strong>:{' '}
                      <strong>{deptApprover.name}</strong> ({deptApprover.role})
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-[#746661]">
                    {deptApprover.email}
                  </span>
                </div>
              )}

              {gateError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 font-medium">
                  {gateError}
                </div>
              )}

              {!codeSent ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <p className="text-[11px] text-[#616164]">
                    A valid employee email confirmation is mandatory before accessing department
                    forms.
                  </p>
                  <button
                    type="button"
                    onClick={handleSendConfirmation}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-[#FF6900] hover:bg-[#E05A00] text-white rounded-lg transition-colors cursor-pointer shrink-0"
                  >
                    <MailCheck className="w-4 h-4" />
                    Get Email Confirmation Code
                  </button>
                </div>
              ) : (
                <div className="p-4 bg-[#FFF8F2] border border-[#FFD8BD] rounded-xl space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <KeyRound className="w-4 h-4 text-[#FF6900] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-xs font-bold text-[#1E1E22]">
                          Confirmation Code Sent to {employeeEmail.trim()}
                        </p>
                        <p className="text-[11px] text-[#616164] mt-0.5">
                          Enter the 6-digit verification code below to confirm your identity and
                          access department forms.
                        </p>
                      </div>
                    </div>
                    <div className="px-3 py-1.5 bg-white border border-[#FFD8BD] rounded-lg text-right shrink-0">
                      <div className="text-[10px] uppercase tracking-wider text-[#746661]">
                        Confirmation Code
                      </div>
                      <div className="font-mono tabular-nums text-base font-bold tracking-widest text-[#1E1E22]">
                        {generatedCode}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                    <div>
                      <label className="block text-xs font-semibold text-[#323233] mb-1">
                        Enter 6-Digit Confirmation Code <span className="text-[#FF6900]">*</span>
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={enteredCode}
                        onChange={(e) => {
                          setEnteredCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                          setGateError('');
                        }}
                        placeholder="Enter 6-digit code"
                        className="w-full px-3 py-2 text-sm font-mono tracking-widest bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                      />
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleSendConfirmation}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-[#E3E3E3] bg-white hover:bg-[#F6F6F6] text-[#323233] rounded-lg cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Resend
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCodeSent(false);
                          setEnteredCode('');
                          setGateError('');
                        }}
                        className="px-3 py-2 text-xs font-medium text-[#616164] hover:text-[#1E1E22] cursor-pointer"
                      >
                        Edit Email
                      </button>
                    </div>
                  </div>

                  <label className="flex items-start gap-2.5 text-xs text-[#323233] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={identityConfirmed}
                      onChange={(e) => {
                        setIdentityConfirmed(e.target.checked);
                        setGateError('');
                      }}
                      className="mt-0.5 rounded border-[#BDBDBD] accent-[#FF6900]"
                    />
                    <span>
                      I confirm that <strong>{employeeEmail.trim()}</strong> is my email address and
                      I belong to <strong>{selectedDept}</strong>.
                    </span>
                  </label>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleVerifyIdentity}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-[#1E1E22] hover:bg-[#323233] text-white rounded-lg transition-colors cursor-pointer"
                    >
                      <ShieldCheck className="w-4 h-4 text-[#FF6900]" />
                      Confirm Identity &amp; Browse Forms
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0">
                  <MailCheck className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-bold text-[#1E1E22]">
                    {selectedDept} · <span className="font-mono">{employeeEmail.trim()}</span>
                  </div>
                  <p className="text-[11px] text-[#616164] mt-0.5">
                    Verified employee email attached · Requests go to{' '}
                    <strong>{selectedDept}</strong> first for review
                    {deptApprover ? ` (${deptApprover.name})` : ''}.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleResetVerification}
                className="px-3 py-1.5 text-xs font-semibold border border-[#E3E3E3] text-[#323233] hover:bg-[#F6F6F6] rounded-lg cursor-pointer shrink-0"
              >
                Change Dept / Email
              </button>
            </div>
          )}
        </div>
      </div>

      {/* =================================================================== */}
      {/* SUBMISSION CONFIRMATION RECEIPT                                     */}
      {/* =================================================================== */}
      {receipt && (
        <div
          ref={receiptRef}
          className="bg-emerald-50 border border-emerald-200 rounded-xl p-5 space-y-3"
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <h4 className="font-display text-sm font-bold text-emerald-950">
                  {receipt.formTitle} Submitted ·{' '}
                  <span className="font-mono">{receipt.requestCode}</span>
                </h4>
                <p className="text-xs text-emerald-800 mt-1">
                  {receipt.isInternal ? (
                    <>
                      Submitted for <strong>{receipt.employeeName}</strong> ({receipt.email}) and
                      routed <strong>directly to {receipt.employeeDepartment}</strong> (Internal) for
                      review and completion inside your department.
                    </>
                  ) : (
                    <>
                      Submitted for <strong>{receipt.employeeName}</strong> ({receipt.email}) and
                      received by <strong>{receipt.employeeDepartment}</strong>. Once{' '}
                      <strong>{receipt.employeeDepartment}</strong> approves, they will submit it to{' '}
                      <strong>{receipt.serviceDepartment}</strong> for processing and can track status
                      or follow up directly from their Department Status board.
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onTrackRequest && (
                <button
                  type="button"
                  onClick={() => onTrackRequest(receipt.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg cursor-pointer"
                >
                  Open in Status Tracker
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setReceipt(null);
                  setSelectedTemplateId(null);
                }}
                className="px-3.5 py-2 text-xs font-semibold bg-white border border-emerald-300 text-emerald-900 hover:bg-emerald-100 rounded-lg cursor-pointer"
              >
                New Request
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* STEP 2: SELECT SERVICE DEPARTMENT -> CHOOSE FORM                    */}
      {/* =================================================================== */}
      {emailVerified && (
        <div className="bg-white border border-[#E3E3E3] rounded-xl p-6 space-y-5">
          <div>
            <h3 className="font-display text-sm font-bold text-[#1E1E22]">
              {isScopedEmbeddedDept
                ? `Step 2 · Select ${userDept} Request Form`
                : 'Step 2 · Select Department Service & Form'}
            </h3>
            <p className="text-xs text-[#616164] mt-0.5">
              {isScopedEmbeddedDept
                ? `Showing published forms created by ${userDept}. Use the standalone Employee Web Page to submit requests to other departments.`
                : 'Choose the department that provides the service you need (for example, click Admin for Accommodation or Car Request, or HR for Leave / Certificate forms).'}
            </p>
          </div>

          {/* 2A. Service Department Selector (hidden when scoped to a single department's own page) */}
          {!isScopedEmbeddedDept && (
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#746661]">
                1. Which Department&apos;s Form Do You Need?
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {serviceDepartments.map(({ department, forms }) => {
                  const isSelected = selectedServiceDept === department;
                  return (
                    <button
                      key={department}
                      type="button"
                      onClick={() => {
                        setSelectedServiceDept(department);
                        if (selectedTemplate && selectedTemplate.ownerDepartment !== department) {
                          setSelectedTemplateId(null);
                        }
                      }}
                      className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#FF6900] text-white border-[#FF6900]'
                          : 'bg-[#FAFAFA] text-[#1E1E22] border-[#E3E3E3] hover:border-[#BDBDBD] hover:bg-white'
                      }`}
                    >
                      <Building2 className="w-4 h-4" />
                      <span>{department}</span>
                      <span
                        className={`font-mono text-[11px] ${
                          isSelected ? 'text-white/85' : 'text-[#746661]'
                        }`}
                      >
                        ({forms.length})
                      </span>
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => setSelectedServiceDept('ALL')}
                  className={`px-3.5 py-2.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    selectedServiceDept === 'ALL'
                      ? 'bg-[#1E1E22] text-white border-[#1E1E22]'
                      : 'bg-white text-[#555558] border-[#E3E3E3] hover:bg-[#F6F6F6]'
                  }`}
                >
                  Show All Forms ({activeTemplates.length})
                </button>
              </div>
            </div>
          )}

          {/* 2B. Available Forms under the Selected Service Department */}
          {(isScopedEmbeddedDept || selectedServiceDept) && (
            <div className="space-y-2.5 pt-2 border-t border-[#EFEFEF]">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#746661]">
                {isScopedEmbeddedDept
                  ? `${userDept} Published Forms (${visibleForms.length})`
                  : selectedServiceDept === 'ALL'
                  ? '2. All Available Department Forms'
                  : `2. ${selectedServiceDept} Department Forms`}
              </div>

              {visibleForms.length === 0 ? (
                <p className="text-xs text-[#746661] py-4">
                  {isScopedEmbeddedDept
                    ? `No published forms created yet for ${userDept}. Create and publish a form in Forms & Tables first.`
                    : `No published forms found under ${selectedServiceDept}.`}
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {visibleForms.map((tpl) => {
                    const Icon = getTemplateIcon(tpl);
                    const isSelected = selectedTemplateId === tpl.id;
                    const isInternal = tpl.routingFlow === 'internal';
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleSelectTemplate(tpl)}
                        className={`text-left p-4 rounded-xl border transition-colors cursor-pointer bg-white flex flex-col justify-between ${
                          isSelected
                            ? 'border-[#FF6900] ring-2 ring-[#FF6900]/15'
                            : 'border-[#E3E3E3] hover:border-[#BDBDBD]'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <div
                              className={`w-9 h-9 rounded-lg flex items-center justify-center ${
                                isSelected
                                  ? 'bg-[#FF6900] text-white'
                                  : 'bg-[#F6F6F6] text-[#1E1E22]'
                              }`}
                            >
                              <Icon className="w-5 h-5" />
                            </div>
                            <span className="font-mono text-[10px] font-semibold text-[#746661]">
                              {tpl.formCode}
                            </span>
                          </div>
                          <div className="font-display text-sm font-bold text-[#1E1E22] mt-3">
                            {tpl.title}
                          </div>
                          {tpl.description && (
                            <p className="text-[11px] text-[#616164] mt-1 leading-relaxed">
                              {tpl.description}
                            </p>
                          )}
                        </div>
                        <div className="mt-3 pt-2 border-t border-[#F2F2F2] flex items-center justify-between text-[11px] text-[#746661]">
                          <span>
                            {isInternal ? (
                              <>
                                Routing:{' '}
                                <strong className="text-[#C24E00]">Internal (Your Dept)</strong>
                              </>
                            ) : (
                              <>
                                Service Dept:{' '}
                                <strong className="text-[#1E1E22]">{tpl.ownerDepartment}</strong>
                              </>
                            )}
                          </span>
                          <span>{tpl.fields.length} fields</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* STEP 3: DYNAMIC REQUEST FORM                                        */}
      {/* =================================================================== */}
      {emailVerified && selectedTemplate && (
        <form
          onSubmit={handleSubmitRequest}
          noValidate
          className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden"
        >
          {/* Form Banner */}
          <div className="px-6 py-4 bg-[#1E1E22] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold tracking-tight">
                Step 3 · {selectedTemplate.title}
              </h3>
              <p className="text-[11px] text-zinc-400">
                {settings.organizationName} · Your Dept ({selectedDept}) receives first → Submits to{' '}
                {selectedTemplate.ownerDepartment} for processing
              </p>
            </div>
            <span className="font-mono text-[11px] text-[#FF6900]">
              {selectedTemplate.formCode} · {selectedTemplate.ownerDepartment}
            </span>
          </div>

          <div className="p-6 space-y-6">
            {/* Section 1: Verified Employee Details */}
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-[#EFEFEF]">
                <h4 className="font-display text-sm font-bold text-[#1E1E22]">
                  1. Employee Details
                </h4>
                <span className="text-[11px] text-emerald-700 font-semibold">
                  Verified Email Attached
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2">
                  <label className="block text-xs font-semibold text-[#323233] mb-1">
                    Full Name <span className="text-[#FF6900]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={employeeInfo.employeeName}
                    onChange={(e) =>
                      setEmployeeInfo((p) => ({ ...p, employeeName: e.target.value }))
                    }
                    placeholder="Enter your full name"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#323233] mb-1">
                    Badge / Employee ID
                  </label>
                  <input
                    type="text"
                    value={employeeInfo.badgeNo}
                    onChange={(e) =>
                      setEmployeeInfo((p) => ({ ...p, badgeNo: e.target.value }))
                    }
                    placeholder="e.g. 10482"
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#323233] mb-1">
                    Verified Employee Email <span className="text-[#FF6900]">*</span>
                  </label>
                  <input
                    type="email"
                    required
                    readOnly
                    value={employeeEmail.trim()}
                    className="w-full px-3 py-2 text-xs font-mono bg-[#F6F6F6] border border-[#E3E3E3] text-[#323233] rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#323233] mb-1">
                    Your Department <span className="text-[#FF6900]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    readOnly
                    value={selectedDept}
                    className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] text-[#323233] rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#323233] mb-1">
                    Mobile / Contact Number
                  </label>
                  <input
                    type="text"
                    value={employeeInfo.contactNumber}
                    onChange={(e) =>
                      setEmployeeInfo((p) => ({ ...p, contactNumber: e.target.value }))
                    }
                    placeholder="+966 5X XXX XXXX"
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#323233] mb-1">
                    Position / Designation
                  </label>
                  <input
                    type="text"
                    value={employeeInfo.position}
                    onChange={(e) =>
                      setEmployeeInfo((p) => ({ ...p, position: e.target.value }))
                    }
                    placeholder="e.g. NDT Inspector"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#323233] mb-1">
                    Project / Site
                  </label>
                  <input
                    type="text"
                    value={employeeInfo.projectName}
                    onChange={(e) =>
                      setEmployeeInfo((p) => ({ ...p, projectName: e.target.value }))
                    }
                    placeholder="e.g. Aramco Inspection Services"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#323233] mb-1">
                    Nationality
                  </label>
                  <input
                    type="text"
                    value={employeeInfo.nationality}
                    onChange={(e) =>
                      setEmployeeInfo((p) => ({ ...p, nationality: e.target.value }))
                    }
                    placeholder="e.g. Philippines, India, Saudi Arabia"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
              </div>
            </div>

            {/* Section 2: Dynamic Department Form Fields */}
            <div className="space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-[#EFEFEF]">
                <h4 className="font-display text-sm font-bold text-[#1E1E22]">
                  2. {selectedTemplate.ownerDepartment} Form Details ({selectedTemplate.title})
                </h4>
                <span className="text-[11px] text-[#746661]">
                  Created for {selectedTemplate.ownerDepartment}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {selectedTemplate.fields.map((field) => {
                  const val = dynamicValues[field.id] ?? '';
                  const isWide = field.type === 'textarea';
                  return (
                    <div
                      key={field.id}
                      className={isWide ? 'md:col-span-2 lg:col-span-3' : undefined}
                    >
                      <label className="block text-xs font-semibold text-[#323233] mb-1">
                        {field.label}
                        {field.required && <span className="text-[#FF6900] ml-0.5">*</span>}
                      </label>

                      {field.type === 'textarea' ? (
                        <textarea
                          rows={3}
                          required={field.required}
                          value={val}
                          onChange={(e) =>
                            setDynamicValues((p) => ({ ...p, [field.id]: e.target.value }))
                          }
                          placeholder={field.placeholder}
                          className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                        />
                      ) : field.type === 'select' ? (
                        <select
                          required={field.required}
                          value={val}
                          onChange={(e) =>
                            setDynamicValues((p) => ({ ...p, [field.id]: e.target.value }))
                          }
                          className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                        >
                          {!field.required && <option value="">Select...</option>}
                          {field.options.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      ) : field.type === 'checkbox' ? (
                        <label className="inline-flex items-center gap-2 py-2 text-xs text-[#323233] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={val === 'Yes'}
                            onChange={(e) =>
                              setDynamicValues((p) => ({
                                ...p,
                                [field.id]: e.target.checked ? 'Yes' : 'No',
                              }))
                            }
                            className="rounded accent-[#FF6900]"
                          />
                          <span>{field.placeholder || 'Yes'}</span>
                        </label>
                      ) : (
                        <input
                          type={field.type}
                          required={field.required}
                          value={val}
                          onChange={(e) =>
                            setDynamicValues((p) => ({ ...p, [field.id]: e.target.value }))
                          }
                          placeholder={field.placeholder}
                          className={`w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900] ${
                            field.type === 'date' || field.type === 'number' ? 'font-mono' : ''
                          }`}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Section 3: Priority, Routing Summary & Remarks */}
            <div className="space-y-4">
              <div className="pb-2 border-b border-[#EFEFEF]">
                <h4 className="font-display text-sm font-bold text-[#1E1E22]">
                  3. Priority &amp; Additional Remarks
                </h4>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#323233] mb-1">
                    Priority / Urgency
                  </label>
                  <select
                    value={employeeInfo.urgency}
                    onChange={(e) =>
                      setEmployeeInfo((p) => ({
                        ...p,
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
                    Department Routing Flow
                  </label>
                  <div className="px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg text-[#555558]">
                    {selectedTemplate.routingFlow === 'internal' ? (
                      <>
                        <strong className="text-[#C24E00]">Internal Routing</strong> — Goes directly
                        to <strong className="text-[#1E1E22]">{selectedDept}</strong> for direct
                        review, approval, and completion inside your department.
                      </>
                    ) : (
                      <>
                        Received by <strong className="text-[#1E1E22]">{selectedDept}</strong> first →
                        Approved &amp; forwarded to{' '}
                        <strong className="text-[#1E1E22]">{selectedTemplate.ownerDepartment}</strong>{' '}
                        → Status visible in {selectedDept}.
                      </>
                    )}
                  </div>
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-[#323233] mb-1">
                    Additional Notes / Justification (Optional)
                  </label>
                  <textarea
                    rows={3}
                    value={employeeInfo.reason}
                    onChange={(e) =>
                      setEmployeeInfo((p) => ({ ...p, reason: e.target.value }))
                    }
                    placeholder="Add any extra context, urgency reason, or special instructions..."
                    className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Inline Validation / Save Error Banner */}
          {submitError && (
            <div className="mx-6 mb-4 p-3 bg-red-50 border border-red-200 rounded-lg flex items-start justify-between gap-2 text-xs text-red-800">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span className="font-medium leading-relaxed">{submitError}</span>
              </div>
              <button
                type="button"
                onClick={() => setSubmitError('')}
                className="text-red-500 hover:text-red-800 shrink-0 cursor-pointer"
                aria-label="Dismiss error"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Submit Footer */}
          <div className="px-6 py-4 bg-[#FAFAFA] border-t border-[#E3E3E3] flex flex-wrap items-center justify-between gap-3">
            <div className="text-[11px] text-[#616164]">
              {selectedTemplate.routingFlow === 'internal' ? (
                <>
                  Submitting <strong className="text-[#1E1E22]">{selectedTemplate.title}</strong>{' '}
                  directly to <strong className="text-[#1E1E22]">{selectedDept}</strong> (Internal)
                </>
              ) : (
                <>
                  Submitting <strong className="text-[#1E1E22]">{selectedTemplate.title}</strong> to{' '}
                  <strong className="text-[#1E1E22]">{selectedDept}</strong> (for{' '}
                  {selectedTemplate.ownerDepartment})
                </>
              )}
            </div>
            <button
              type="submit"
              disabled={submitting || !emailVerified}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-[#FF6900] hover:bg-[#E05A00] disabled:opacity-50 text-white rounded-lg transition-colors cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              {submitting
                ? 'Submitting Request...'
                : selectedTemplate.routingFlow === 'internal'
                ? `Submit Directly to ${selectedDept}`
                : `Submit to ${selectedDept}`}
            </button>
          </div>
        </form>
      )}

      {/* Standalone Track My Request Lookup Drawer */}
      {standalone && (
        <div className="bg-white border border-[#E3E3E3] rounded-xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-display text-sm font-bold text-[#1E1E22]">
                Track Submitted Request
              </h4>
              <p className="text-[11px] text-[#616164]">
                Enter your email address or request code to check live progress.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowStatusCheck((v) => !v)}
              className="text-xs font-semibold text-[#FF6900] hover:underline cursor-pointer"
            >
              {showStatusCheck ? 'Hide Tracker' : 'Check Status'}
            </button>
          </div>

          {showStatusCheck && (
            <div className="space-y-3 pt-1">
              <div className="relative">
                <Search className="w-4 h-4 text-[#746661] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={statusLookupQuery}
                  onChange={(e) => setStatusLookupQuery(e.target.value)}
                  placeholder="Enter your email or request code..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:bg-white focus:border-[#FF6900]"
                />
              </div>

              {statusLookupQuery.trim().length >= 3 && statusCheckResults.length === 0 && (
                <p className="text-xs text-[#746661]">No requests found matching that reference.</p>
              )}

              {statusCheckResults.length > 0 && (
                <div className="divide-y divide-[#EFEFEF] border border-[#E3E3E3] rounded-lg">
                  {statusCheckResults.map((req) => (
                    <div
                      key={req.id}
                      className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-[#1E1E22]">
                          <span className="font-mono">{req.requestCode}</span> ·{' '}
                          {req.formTitle || `${req.requestType} Form`}
                        </div>
                        <div className="text-[11px] text-[#616164] mt-0.5">
                          {req.concernedDepartment
                            ? `${req.employeeDepartment} → ${req.concernedDepartment}`
                            : `Submitted to ${req.employeeDepartment}${
                                req.requestedServiceDepartment
                                  ? ` (Target: ${req.requestedServiceDepartment})`
                                  : ''
                              }`}
                          {req.accommodationAssigned ? ` · Result: ${req.accommodationAssigned}` : ''}
                        </div>
                      </div>
                      <div className="font-semibold text-[#1E1E22] shrink-0">{req.status}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );

  if (!standalone) {
    return portalContent;
  }

  return (
    <div className="min-h-screen bg-[#F6F6F6] text-[#222222] flex flex-col">
      <header className="bg-[#1E1E22] text-white border-b border-[#323233]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
            <ApplusLogo variant="dark" className="h-6 w-auto" />
            <span className="font-display text-sm font-bold tracking-tight text-white">
              Employee Request Portal
            </span>
          </div>

          <div className="hidden md:flex items-center gap-5 text-xs text-zinc-300">
            {serviceDepartments.slice(0, 4).map(({ department }) => (
              <span key={department} className="whitespace-nowrap">
                {department} Forms
              </span>
            ))}
          </div>

          {onExitStandalone ? (
            <button
              type="button"
              onClick={onExitStandalone}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              HR Workspace
            </button>
          ) : (
            <span className="text-xs text-zinc-400 whitespace-nowrap shrink-0">
              {settings.organizationName}
            </span>
          )}
        </div>
      </header>

      <main className="flex-1 px-4 sm:px-6 py-8">{portalContent}</main>

      <footer className="border-t border-[#E3E3E3] bg-white py-4 text-center text-[11px] text-[#746661]">
        {settings.organizationName} · Online Employee Service Request Portal
      </footer>

      {/* Standalone Toast Notifications */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`pointer-events-auto px-4 py-3 rounded-lg border shadow-lg text-xs font-medium flex items-start justify-between gap-3 ${
                toast.type === 'success'
                  ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                  : toast.type === 'error'
                  ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                  : 'bg-white border-[#E3E3E3] text-[#111111]'
              }`}
            >
              <span className="leading-relaxed">{toast.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Dismiss notification"
                className="text-current opacity-60 hover:opacity-100 shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
