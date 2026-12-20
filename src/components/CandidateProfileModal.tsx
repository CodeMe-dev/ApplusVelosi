import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRightCircle,
  Check,
  Clock,
  Copy,
  ExternalLink,
  FolderOpen,
  Save,
  UserMinus,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import { formatFriendlyFirestoreError } from '../firebase';
import {
  closeCandidateApplicant,
  createCandidate,
  fetchCandidateHistory,
  STANDARD_MASTER_DATA_CATALOG,
  transferCandidateToNewlyJoined,
  updateCandidate,
} from '../services/firestoreService';
import {
  buildPositionAppliedLookup,
  computeBaselineEta,
  computeDaysPassed,
  computeHiringProgress,
  computeRemainingSuggestedEta,
  deriveMobilizationStage,
  EMPTY_CANDIDATE_FIELDS,
  ETA_REVISION_REASON_PRESETS,
  getCandidateOverdueActionItems,
  getEtaHealthStatus,
  getMissingRecruitmentProfileFields,
  getMissingTransferMandatoryFields,
  getTransferMandatoryChecklist,
  isLocalTransferCandidate,
  MOBILIZATION_STAGES,
  RECRUITMENT_REQUIRED_PROFILE_FIELDS,
  resolveCandidatePositionApplied,
  type CandidateBaseFields,
  type CandidateHistoryEntry,
  type CandidateModalTabKey,
  type CandidateRecord,
  type MasterDataCategory,
} from '../types/mobilization';
import {
  UNDERPROCESS_CANDIDATE_SUBFOLDERS,
  buildCVPipelineFolderPath,
  buildCandidateFolderPath,
  buildCandidateFolderProtocolUrl,
  buildCandidateFolderTransferProtocolUrl,
  buildJoinedCandidateFolderPath,
  buildRejectedCandidateFolderPath,
  WINDOWS_FOLDER_OPENER_SETUP_COMMAND,
} from '../utils/candidateFolder';
import {
  ensureDirPermission,
  getCandidateLocalFiles,
  resolveConnectedStageBaseHandle,
  transferCandidateStageFolder,
} from '../utils/localCandidateDocs';
import {
  capitalizeUserText,
  capitalizeUserTextOnCommit,
  mergeUniqueDropdownOptions,
} from '../utils/textFormat';
import { SmartDroplistControl } from './SmartDroplistControl';

interface CandidateProfileModalProps {
  candidate: CandidateRecord | null; // null = Add new candidate
  initialTab?: CandidateModalTabKey;
  highlightFields?: Array<keyof CandidateBaseFields>;
  onClose: () => void;
}

type TabKey = CandidateModalTabKey;

export function CandidateProfileModal({
  candidate,
  initialTab,
  highlightFields,
  onClose,
}: CandidateProfileModalProps) {
  const {
    profile,
    permissions,
    candidates,
    newlyJoined,
    closedApplicants,
    cvTracker,
    criticalPositions,
    departmentDirectory,
    settings,
    getDropdownOptions,
    resolveAssignedSalt,
    notify,
  } = useAppData();

  const isEditing = Boolean(candidate);
  const canEdit = isEditing ? permissions.canEditCandidate : permissions.canCreateCandidate;

  const [activeTab, setActiveTab] = useState<TabKey>(initialTab ?? 'basic');
  const [activeHighlightFields, setActiveHighlightFields] = useState<
    Array<keyof CandidateBaseFields>
  >(highlightFields ?? []);
  const bodyScrollRef = useRef<HTMLDivElement | null>(null);
  const [form, setForm] = useState<CandidateBaseFields>(
    candidate ? { ...EMPTY_CANDIDATE_FIELDS, ...candidate } : { ...EMPTY_CANDIDATE_FIELDS }
  );
  const [etaManuallyEdited, setEtaManuallyEdited] = useState<boolean>(false);
  const [etaChangeReason, setEtaChangeReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [history, setHistory] = useState<CandidateHistoryEntry[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Controlled Transfer Confirmation State
  const [showTransferConfirm, setShowTransferConfirm] = useState(false);
  const [transferJoinedDate, setTransferJoinedDate] = useState(
    candidate?.joinedDate || new Date().toISOString().slice(0, 10)
  );
  const [transferOutstandingDocs, setTransferOutstandingDocs] = useState('');
  const [transferStatus, setTransferStatus] = useState('Joined');
  const [transferring, setTransferring] = useState(false);

  // Controlled Close Applicant Confirmation State
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [closureReason, setClosureReason] = useState('');
  const [closureFinalStatus, setClosureFinalStatus] = useState('Backed Out');
  const [closing, setClosing] = useState(false);
  const [copiedFolderPath, setCopiedFolderPath] = useState(false);
  const [copiedSetupCmd, setCopiedSetupCmd] = useState(false);

  const candidateFolderPath = useMemo(
    () => buildCandidateFolderPath(form.department, form.name),
    [form.department, form.name]
  );

  const candidateFolderProtocolUrl = useMemo(
    () => buildCandidateFolderProtocolUrl(candidateFolderPath),
    [candidateFolderPath]
  );

  const cvPipelineTransferProtocolUrl = useMemo(
    () =>
      buildCandidateFolderTransferProtocolUrl({
        fromPath: buildCVPipelineFolderPath(form.department, form.name),
        toPath: candidateFolderPath,
        subfolders: UNDERPROCESS_CANDIDATE_SUBFOLDERS,
      }),
    [form.department, form.name, candidateFolderPath]
  );

  async function handleCopyFolderPath() {
    try {
      await navigator.clipboard.writeText(candidateFolderPath);
      setCopiedFolderPath(true);
      setTimeout(() => setCopiedFolderPath(false), 2000);
      notify('success', `Copied path: ${candidateFolderPath}`);
    } catch {
      notify('error', `Clipboard blocked. Path: ${candidateFolderPath}`);
    }
  }

  async function handleCopySetupCommand() {
    try {
      await navigator.clipboard.writeText(WINDOWS_FOLDER_OPENER_SETUP_COMMAND);
      setCopiedSetupCmd(true);
      setTimeout(() => setCopiedSetupCmd(false), 2500);
      notify(
        'success',
        'Copied 1-time Folder Opener setup! Paste once in Windows PowerShell (Win + X → Terminal / PowerShell).'
      );
    } catch {
      notify('error', 'Clipboard access was blocked by the browser.');
    }
  }

  useEffect(() => {
    if (!candidate) return;
    setLoadingHistory(true);
    fetchCandidateHistory(candidate.id)
      .then(setHistory)
      .catch(() => {})
      .finally(() => setLoadingHistory(false));
  }, [candidate]);

  useEffect(() => {
    setActiveTab(initialTab ?? 'basic');
    setActiveHighlightFields(highlightFields ?? []);
    setEtaManuallyEdited(false);
    setEtaChangeReason('');
  }, [candidate?.id, initialTab, highlightFields]);

  useEffect(() => {
    if (!bodyScrollRef.current || activeHighlightFields.length === 0) return;
    const container = bodyScrollRef.current;
    const timer = window.setTimeout(() => {
      for (const field of activeHighlightFields) {
        const el = container.querySelector<HTMLElement>(`[data-field="${String(field)}"]`);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          break;
        }
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [activeTab, activeHighlightFields]);

  const MILESTONE_ETA_KEYS = new Set<keyof CandidateBaseFields>([
    'processMethod',
    'biStatus',
    'medicalStatus',
    'medicalResult',
    'visaStatus',
    'visaStampedDate',
    'ticketStatus',
    'eLearningDone',
  ]);

  function updateField<K extends keyof CandidateBaseFields>(
    key: K,
    value: CandidateBaseFields[K]
  ) {
    if (key === 'tentativeTravelDate') {
      setEtaManuallyEdited(true);
    }
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'interviewResultSentDate') {
        next.daysPassed = computeDaysPassed(String(value), prev.daysPassed);
      }
      if (key === 'joinedDate' && String(value).trim() && !next.tentativeTravelDate.trim()) {
        next.tentativeTravelDate = String(value).trim();
      }
      if (
        MILESTONE_ETA_KEYS.has(key) &&
        !etaManuallyEdited &&
        String(next.processMethod || '').trim()
      ) {
        const nextRem = computeRemainingSuggestedEta({
          ...next,
          recordStatus: candidate?.recordStatus,
        });
        if (!nextRem.isCompleted) {
          const prevRem = computeRemainingSuggestedEta({
            ...prev,
            recordStatus: candidate?.recordStatus,
          });
          // Only recalculate when remaining weeks/mode actually changed or ETA is blank
          // (protects an already-confirmed Report in Office date when editing unrelated values)
          const progressShifted =
            key === 'processMethod' ||
            prevRem.remainingWeeks !== nextRem.remainingWeeks ||
            prevRem.isReportInOfficeReady !== nextRem.isReportInOfficeReady ||
            !prev.tentativeTravelDate.trim();
          if (progressShifted) {
            next.tentativeTravelDate = nextRem.suggestedDate;
          }
        }
      }
      if (key !== 'currentStage') {
        next.currentStage = deriveMobilizationStage(next);
      }
      return next;
    });
  }

  const isLocalTransfer = useMemo(() => isLocalTransferCandidate(form), [form]);

  const hiringProgress = useMemo(
    () => computeHiringProgress({ ...form, recordStatus: candidate?.recordStatus }),
    [form, candidate?.recordStatus]
  );

  const baselineEta = useMemo(
    () => computeBaselineEta(form),
    [form.processMethod, form.interviewResultSentDate]
  );

  const remainingEta = useMemo(
    () => computeRemainingSuggestedEta({ ...form, recordStatus: candidate?.recordStatus }),
    [form, candidate?.recordStatus]
  );

  const etaHealth = useMemo(
    () => getEtaHealthStatus({ ...form, recordStatus: candidate?.recordStatus }),
    [form, candidate?.recordStatus]
  );

  const hasEtaChangedFromSaved = Boolean(
    isEditing &&
      candidate?.tentativeTravelDate &&
      form.tentativeTravelDate &&
      form.tentativeTravelDate !== candidate.tentativeTravelDate
  );

  useEffect(() => {
    if (!canEdit) return;
    if (!etaManuallyEdited && !form.tentativeTravelDate.trim() && form.processMethod.trim()) {
      setForm((prev) =>
        prev.tentativeTravelDate.trim()
          ? prev
          : {
              ...prev,
              tentativeTravelDate: computeRemainingSuggestedEta({
                ...prev,
                recordStatus: candidate?.recordStatus,
              }).suggestedDate,
            }
      );
    }
  }, [canEdit, etaManuallyEdited, form.tentativeTravelDate, form.processMethod, candidate?.recordStatus]);

  const missingProfileFields = useMemo(
    () => getMissingRecruitmentProfileFields(form),
    [form]
  );

  const recruitmentRequiredFieldSet = useMemo(
    () => new Set<keyof CandidateBaseFields>(RECRUITMENT_REQUIRED_PROFILE_FIELDS.map((f) => f.field)),
    []
  );

  const transferChecklist = useMemo(
    () => getTransferMandatoryChecklist(form),
    [form]
  );

  const missingTransferFields = useMemo(
    () => getMissingTransferMandatoryFields(form),
    [form]
  );

  const transferMandatoryFieldsMap = useMemo(
    () => new Map(transferChecklist.map((m) => [m.field, m])),
    [transferChecklist]
  );

  const allCandidatePool = useMemo(
    () => [...candidates, ...newlyJoined, ...closedApplicants],
    [candidates, newlyJoined, closedApplicants]
  );

  const resolvedFormSalt = useMemo(() => {
    const matched = resolveAssignedSalt(form.name);
    if (matched) return matched;
    const sameOriginal =
      candidate &&
      form.name.trim().toLowerCase() === candidate.name.trim().toLowerCase();
    return sameOriginal ? candidate.salt : '';
  }, [resolveAssignedSalt, form.name, candidate]);

  const positionAppliedLookup = useMemo(
    () => buildPositionAppliedLookup(cvTracker),
    [cvTracker]
  );

  const matchedCvPositionApplied = useMemo(() => {
    const resolved = resolveCandidatePositionApplied(
      {
        id: candidate?.id,
        name: form.name,
        department: form.department,
        positionDisc: '',
      },
      positionAppliedLookup
    );
    return resolved;
  }, [candidate?.id, form.name, form.department, positionAppliedLookup]);

  useEffect(() => {
    if (!canEdit) return;
    if (!form.positionDisc.trim() && matchedCvPositionApplied) {
      setForm((prev) =>
        prev.positionDisc.trim() ? prev : { ...prev, positionDisc: matchedCvPositionApplied }
      );
    }
  }, [canEdit, form.positionDisc, matchedCvPositionApplied]);

  const dynamicFieldOptions = useMemo(() => {
    const collect = (
      field: keyof CandidateBaseFields,
      category?: MasterDataCategory,
      extra: string[] = []
    ) =>
      mergeUniqueDropdownOptions(
        category ? getDropdownOptions(category) : [],
        category ? STANDARD_MASTER_DATA_CATALOG[category] : [],
        extra,
        allCandidatePool.map((item) => String(item[field] ?? '')),
        [String(form[field] ?? '')]
      );

    const deptSource =
      departmentDirectory.length > 0 ? departmentDirectory : DEPARTMENT_DIRECTORY_SEED;
    return {
      nationality: collect('nationality', 'nationalities', cvTracker.map((r) => r.nationality)),
      discipline: collect('discipline', 'disciplines'),
      department: mergeUniqueDropdownOptions(deptSource.map((d) => d.department)),
      positionDisc: collect(
        'positionDisc',
        'positions',
        [
          ...criticalPositions.map((p) => p.position),
          ...cvTracker.map((r) => r.positionApplied),
        ]
      ),
      currentLocation: collect('currentLocation'),
      source: collect('source', 'sources', cvTracker.map((r) => r.sourceAgent)),
      processMethod: collect('processMethod', 'process_methods', ['Overseas', 'Local Transfer']),
      processingAgent: collect(
        'processingAgent',
        'processing_agents',
        cvTracker.map((r) => r.processingAgent)
      ),
      biStatus: collect('biStatus', 'bi_status', ['Cleared', 'Completed']),
      medicalStatus: collect('medicalStatus', 'medical_status', ['Fit to Work', 'Medically Fit']),
      medicalResult: collect('medicalResult', 'medical_result', ['Fit to Work', 'Fit']),
      jobOfferAttestation: collect('jobOfferAttestation', 'job_offer_attestation'),
      degreeAttestation: collect('degreeAttestation', 'apostille_status'),
      biometric: collect('biometric', 'biometric_status'),
      biometricDone: collect('biometricDone', 'biometric_status'),
      skillTest: collect('skillTest', 'skill_test'),
      passportSubmittedConsulate: collect('passportSubmittedConsulate'),
      visaStatus: collect('visaStatus', 'visa_status', ['Visa Stamped']),
      ticketStatus: collect('ticketStatus', 'ticket_status', ['Ticket Issued', 'Pending']),
      oecClearance: collect('oecClearance', 'oec_clearance'),
      immigrationClearance: collect('immigrationClearance', 'immigration_clearance'),
      eLearningDone: collect('eLearningDone', 'elearning_status', ['Completed']),
      drivingLicense: collect('drivingLicense', 'driving_license', cvTracker.map((r) => r.driverLicense)),
      projectProposed: collect('projectProposed', 'projects', criticalPositions.map((p) => p.project)),
      finalStatus: collect('finalStatus', 'final_status', cvTracker.map((r) => r.candidateFinalStatus)),
    } as Partial<Record<keyof CandidateBaseFields, string[]>>;
  }, [allCandidatePool, criticalPositions, cvTracker, departmentDirectory, form, getDropdownOptions]);

  function capitalizeCandidateForm(src: CandidateBaseFields): CandidateBaseFields {
    const cap = (s: string) => capitalizeUserTextOnCommit(s);
    return {
      ...src,
      name: cap(src.name),
      nationality: cap(src.nationality),
      discipline: cap(src.discipline),
      department: cap(src.department),
      positionDisc: cap(src.positionDisc),
      currentLocation: cap(src.currentLocation),
      source: cap(src.source),
      processMethod: cap(src.processMethod),
      processingAgent: cap(src.processingAgent),
      biStatus: cap(src.biStatus),
      medicalStatus: cap(src.medicalStatus),
      medicalResult: cap(src.medicalResult),
      jobOfferAttestation: cap(src.jobOfferAttestation),
      degreeAttestation: cap(src.degreeAttestation),
      biometric: cap(src.biometric),
      biometricDone: cap(src.biometricDone),
      skillTest: cap(src.skillTest),
      passportSubmittedConsulate: cap(src.passportSubmittedConsulate),
      visaStatus: cap(src.visaStatus),
      ticketStatus: cap(src.ticketStatus),
      oecClearance: cap(src.oecClearance),
      immigrationClearance: cap(src.immigrationClearance),
      eLearningDone: cap(src.eLearningDone),
      drivingLicense: cap(src.drivingLicense),
      projectProposed: cap(src.projectProposed),
      finalStatus: cap(src.finalStatus),
      status: cap(src.status),
      finalRemarks: cap(src.finalRemarks),
    };
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!profile || !canEdit) return;
    const normalizedForm: CandidateBaseFields = {
      ...capitalizeCandidateForm(form),
      salt: resolvedFormSalt,
    };
    const missingProfile = getMissingRecruitmentProfileFields(normalizedForm);
    if (missingProfile.length > 0) {
      const firstMissing = missingProfile[0];
      setError(
        `Mandatory Recruitment fields must be updated before saving: ${missingProfile
          .map((m) => m.label)
          .join(', ')}.`
      );
      setActiveTab(firstMissing.tab);
      setActiveHighlightFields(missingProfile.map((m) => m.field));
      return;
    }

    const nextFinalLower = (normalizedForm.finalStatus || '').trim().toLowerCase();
    const isCompletingHiring =
      nextFinalLower === 'joined' ||
      nextFinalLower === 'hired' ||
      nextFinalLower === 'completed';
    const nextMissingTransfer = getMissingTransferMandatoryFields(normalizedForm);
    if (isCompletingHiring && nextMissingTransfer.length > 0) {
      const firstMissing = nextMissingTransfer[0];
      setError(
        `Cannot complete hiring (${hiringProgress.mode}) until all required milestones are satisfied: ${nextMissingTransfer
          .map((m) => (m.requirementText ? `${m.label} (${m.requirementText})` : m.label))
          .join(', ')}.`
      );
      setActiveTab(firstMissing.tab);
      setActiveHighlightFields(nextMissingTransfer.map((m) => m.field));
      return;
    }

    setError(null);
    setSaving(true);
    try {
      if (isEditing && candidate) {
        await updateCandidate(profile, candidate, normalizedForm, {
          etaChangeReason: hasEtaChangedFromSaved ? etaChangeReason : undefined,
        });
        notify('success', `Updated candidate record for ${normalizedForm.name}.`);
      } else {
        await createCandidate(profile, normalizedForm);
        notify('success', `Registered ${normalizedForm.name} in Underprocess.`);
      }
      onClose();
    } catch (err) {
      setError(formatFriendlyFirestoreError(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmTransfer() {
    if (!profile || !candidate) return;
    if (missingTransferFields.length > 0) {
      const details = missingTransferFields
        .map((m) => (m.requirementText ? `${m.label} (${m.requirementText})` : m.label))
        .join(', ');
      setError(
        isLocalTransfer
          ? `Cannot complete hiring for Local Transfer candidate. Required: ${details}.`
          : `Cannot move candidate to Newly Joined. Mandatory fields required: ${details}.`
      );
      return;
    }
    if (!transferJoinedDate.trim()) {
      setError('Actual Joining Date is required to transfer to Newly Joined.');
      return;
    }
    setError(null);
    setTransferring(true);
    try {
      const normalizedForm: CandidateBaseFields = {
        ...capitalizeCandidateForm(form),
        salt: resolvedFormSalt,
      };
      await transferCandidateToNewlyJoined(
        profile,
        { ...candidate, ...normalizedForm },
        {
          joinedDate: transferJoinedDate.trim(),
          outstandingDocs: capitalizeUserTextOnCommit(transferOutstandingDocs),
          status: capitalizeUserTextOnCommit(transferStatus) || 'Joined',
          finalStatus: 'Joined',
        }
      );

      let folderNote = '';
      try {
        const srcHandle = await resolveConnectedStageBaseHandle('underprocess', false);
        const destHandle = await resolveConnectedStageBaseHandle('newly_joined', true);
        if (destHandle && (await ensureDirPermission(destHandle, 'readwrite', false))) {
          if (srcHandle) await ensureDirPermission(srcHandle, 'readwrite', false);
          const fallbackDocs = await getCandidateLocalFiles(candidate.id);
          const res = await transferCandidateStageFolder({
            sourceBaseHandle: srcHandle,
            destBaseHandle: destHandle,
            department: normalizedForm.department || candidate.department,
            candidateName: normalizedForm.name || candidate.name,
            fallbackDocs,
            removeSourceAfterCopy: true,
          });
          if (res.status === 'transferred') {
            folderNote = ` Folder moved to 5. Joined Candidates (${res.movedFilesCount} file(s)).`;
          }
        }
      } catch {
        // Non-blocking: HR can use 1-Click Transfer from Newly Joined if browser sandbox restricts UNC write
      }

      notify(
        'success',
        `${normalizedForm.name || candidate.name} has been transferred to Newly Joined.${folderNote}`
      );
      onClose();
    } catch (err) {
      setError(formatFriendlyFirestoreError(err));
    } finally {
      setTransferring(false);
    }
  }

  async function handleConfirmClose() {
    if (!profile || !candidate) return;
    if (!closureReason.trim()) {
      setError('Please enter a closure reason before moving to Closed Applicant.');
      return;
    }
    setError(null);
    setClosing(true);
    try {
      await closeCandidateApplicant(
        profile,
        candidate,
        capitalizeUserTextOnCommit(closureReason),
        capitalizeUserTextOnCommit(closureFinalStatus)
      );

      let folderNote = '';
      try {
        const srcHandle = await resolveConnectedStageBaseHandle('underprocess', false);
        const destHandle = await resolveConnectedStageBaseHandle('closed_applicant', true);
        if (destHandle && (await ensureDirPermission(destHandle, 'readwrite', false))) {
          if (srcHandle) await ensureDirPermission(srcHandle, 'readwrite', false);
          const fallbackDocs = await getCandidateLocalFiles(candidate.id);
          const res = await transferCandidateStageFolder({
            sourceBaseHandle: srcHandle,
            destBaseHandle: destHandle,
            department: form.department || candidate.department,
            candidateName: form.name || candidate.name,
            fallbackDocs,
            removeSourceAfterCopy: true,
          });
          if (res.status === 'transferred') {
            folderNote = ` Folder moved to 6. Rejected Candidates (${res.movedFilesCount} file(s)).`;
          }
        }
      } catch {
        // Non-blocking
      }

      notify('success', `${candidate.name} moved to Closed Applicant.${folderNote}`);
      onClose();
    } catch (err) {
      setError(formatFriendlyFirestoreError(err));
    } finally {
      setClosing(false);
    }
  }

  function renderSelectOrText(
    label: string,
    field: keyof CandidateBaseFields,
    category: MasterDataCategory,
    required = false
  ) {
    const val = String(form[field] ?? '');
    const isDeptCategory = category === 'departments';
    const options =
      dynamicFieldOptions[field] ??
      mergeUniqueDropdownOptions(
        getDropdownOptions(category, val),
        isDeptCategory ? [] : STANDARD_MASTER_DATA_CATALOG[category]
      );
    const isHighlighted = activeHighlightFields.includes(field);
    const mandatoryItem = transferMandatoryFieldsMap.get(field as never);
    return (
      <div
        data-field={String(field)}
        className={
          isHighlighted
            ? 'p-2.5 -m-2.5 rounded-xl bg-[#FFFBF7] border border-[#FFD2B3]'
            : undefined
        }
      >
        <div className="flex items-center justify-between gap-2 mb-1">
          <label className="block text-[11px] font-semibold text-[#334155]">
            {label} {required && <span className="text-[#DC2626]">*</span>}
          </label>
          <div className="flex items-center gap-1 shrink-0">
            {mandatoryItem && (
              <span
                title={
                  mandatoryItem.requirementText
                    ? `Required before completing hiring: ${mandatoryItem.requirementText}`
                    : 'Mandatory before moving candidate to Newly Joined'
                }
                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                  mandatoryItem.satisfied
                    ? 'text-[#15803D] bg-[#F0FDF4] border-[#BBF7D0]'
                    : 'text-[#991B1B] bg-[#FEF2F2] border-[#FECACA]'
                }`}
              >
                {mandatoryItem.satisfied
                  ? 'Transfer Ready'
                  : mandatoryItem.requirementText
                    ? `Need: ${mandatoryItem.requirementText}`
                    : 'Mandatory for Joined'}
              </span>
            )}
            {isHighlighted && (
              <span
                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                  required || recruitmentRequiredFieldSet.has(field) || mandatoryItem
                    ? 'text-[#991B1B] bg-[#FEF2F2] border-[#FECACA]'
                    : 'text-[#C84D00] bg-[#FFF4ED] border-[#FFD2B3]'
                }`}
              >
                {required || recruitmentRequiredFieldSet.has(field) || mandatoryItem
                  ? 'Required'
                  : 'Pending (Optional)'}
              </span>
            )}
          </div>
        </div>
        <SmartDroplistControl
          value={val}
          options={options}
          placeholder={`Select ${label}...`}
          customPlaceholder={`Enter new ${label}...`}
          disabled={!canEdit}
          required={required}
          allowSingleDropdown
          allowCustom={!isDeptCategory}
          capitalize
          className={isHighlighted ? 'border-[#FF6900] ring-2 ring-[#FF6900]/20' : ''}
          onChange={(nextVal) => updateField(field, nextVal as never)}
        />
      </div>
    );
  }

  function renderInput(
    label: string,
    field: keyof CandidateBaseFields,
    type: 'text' | 'date' | 'number' = 'text',
    required = false
  ) {
    const val = form[field];
    const isHighlighted = activeHighlightFields.includes(field);
    const mandatoryItem = transferMandatoryFieldsMap.get(field as never);
    const multiOptions = dynamicFieldOptions[field] ?? [];
    const shouldCapitalize = type === 'text' && field !== 'salt';
    return (
      <div
        data-field={String(field)}
        className={
          isHighlighted
            ? 'p-2.5 -m-2.5 rounded-xl bg-[#FFFBF7] border border-[#FFD2B3]'
            : undefined
        }
      >
        <div className="flex items-center justify-between gap-2 mb-1">
          <label className="block text-[11px] font-semibold text-[#334155]">
            {label} {required && <span className="text-[#DC2626]">*</span>}
          </label>
          <div className="flex items-center gap-1 shrink-0">
            {mandatoryItem && (
              <span
                title={
                  mandatoryItem.requirementText
                    ? `Required before completing hiring: ${mandatoryItem.requirementText}`
                    : 'Mandatory before moving candidate to Newly Joined'
                }
                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                  mandatoryItem.satisfied
                    ? 'text-[#15803D] bg-[#F0FDF4] border-[#BBF7D0]'
                    : 'text-[#991B1B] bg-[#FEF2F2] border-[#FECACA]'
                }`}
              >
                {mandatoryItem.satisfied
                  ? 'Transfer Ready'
                  : mandatoryItem.requirementText
                    ? `Need: ${mandatoryItem.requirementText}`
                    : 'Mandatory for Joined'}
              </span>
            )}
            {isHighlighted && (
              <span
                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                  required || recruitmentRequiredFieldSet.has(field) || mandatoryItem
                    ? 'text-[#991B1B] bg-[#FEF2F2] border-[#FECACA]'
                    : 'text-[#C84D00] bg-[#FFF4ED] border-[#FFD2B3]'
                }`}
              >
                {required || recruitmentRequiredFieldSet.has(field) || mandatoryItem
                  ? 'Required'
                  : 'Pending (Optional)'}
              </span>
            )}
          </div>
        </div>
        {type === 'text' && multiOptions.length >= 2 ? (
          <SmartDroplistControl
            value={String(val ?? '')}
            options={multiOptions}
            placeholder={`Select ${label}...`}
            customPlaceholder={`Enter new ${label}...`}
            disabled={!canEdit}
            required={required}
            allowSingleDropdown={false}
            capitalize={shouldCapitalize}
            className={isHighlighted ? 'border-[#FF6900] ring-2 ring-[#FF6900]/20' : ''}
            onChange={(nextVal) => updateField(field, nextVal as never)}
          />
        ) : (
          <input
            type={type}
            disabled={!canEdit || field === 'salt'}
            required={required}
            value={
              field === 'salt'
                ? resolvedFormSalt
                : type === 'number'
                  ? Number(val ?? 0)
                  : String(val ?? '')
            }
            placeholder={field === 'salt' ? 'Assigned in Recruitment Plan' : undefined}
            onChange={(e) => {
              if (field === 'salt') return;
              updateField(
                field,
                (type === 'number' ? Number(e.target.value) : e.target.value) as never
              );
            }}
            onBlur={(e) => {
              if (!shouldCapitalize) return;
              const formatted = capitalizeUserTextOnCommit(e.target.value);
              if (formatted !== e.target.value) {
                updateField(field, formatted as never);
              }
            }}
            className={`w-full px-3 py-2 text-xs bg-white border rounded-lg focus:outline-none disabled:bg-[#F6F6F6] tabular-nums ${
              shouldCapitalize ? 'capitalize' : ''
            } ${
              field === 'salt'
                ? 'font-mono text-[#475569] cursor-not-allowed border-[#CBD5E1]'
                : isHighlighted
                  ? 'border-[#FF6900] ring-2 ring-[#FF6900]/20 focus:border-[#FF6900]'
                  : 'border-[#CBD5E1] focus:border-[#FF6900]'
            }`}
          />
        )}
        {field === 'salt' && (
          <p className="mt-1 text-[10px] text-[#646469]">
            {resolvedFormSalt
              ? 'Matched from Recruitment Plan by candidate name.'
              : 'Assigned only in Recruitment Plan (auto-fills when name matches).'}
          </p>
        )}
      </div>
    );
  }

  function renderEtaField(label: string) {
    const isHighlighted = activeHighlightFields.includes('tentativeTravelDate');
    const isMatchesRemaining = form.tentativeTravelDate === remainingEta.suggestedDate;
    const isMatchesBaseline = form.tentativeTravelDate === baselineEta.etaDate;
    const dynamicLabel = remainingEta.isCompleted
      ? 'ETA (Completed)'
      : remainingEta.isReportInOfficeReady
        ? 'Report in Office (ETA)'
        : label;
    const showRemainingBtn =
      canEdit &&
      !remainingEta.isCompleted &&
      form.processMethod.trim() &&
      !isMatchesRemaining;
    const showBaselineBtn =
      canEdit &&
      !remainingEta.isCompleted &&
      !remainingEta.isReportInOfficeReady &&
      form.processMethod.trim() &&
      !isMatchesBaseline &&
      baselineEta.etaDate !== remainingEta.suggestedDate;

    return (
      <div
        data-field="tentativeTravelDate"
        className={
          isHighlighted
            ? 'p-2.5 -m-2.5 rounded-xl bg-[#FFFBF7] border border-[#FFD2B3]'
            : undefined
        }
      >
        <div className="flex items-center justify-between gap-1.5 mb-1">
          <label className="block text-[11px] font-semibold text-[#334155]">
            {dynamicLabel} <span className="text-[#DC2626]">*</span>
          </label>
          <div className="flex items-center gap-1 shrink-0">
            {remainingEta.isCompleted ? (
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded border text-[#15803D] bg-[#F0FDF4] border-[#BBF7D0]">
                Completed
              </span>
            ) : remainingEta.isReportInOfficeReady ? (
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded border text-[#1D4ED8] bg-[#EFF6FF] border-[#BFDBFE]">
                Report in Office
              </span>
            ) : etaHealth.state === 'overdue' ? (
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded border text-[#991B1B] bg-[#FEF2F2] border-[#FECACA]">
                {etaHealth.label}
              </span>
            ) : form.tentativeTravelDate ? (
              <span
                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${
                  !isMatchesRemaining
                    ? 'text-[#1D4ED8] bg-[#EFF6FF] border-[#BFDBFE]'
                    : 'text-[#15803D] bg-[#F0FDF4] border-[#BBF7D0]'
                }`}
              >
                {!isMatchesRemaining
                  ? 'Manual'
                  : `Auto · ${remainingEta.remainingWeeks} wk${remainingEta.remainingWeeks === 1 ? '' : 's'}`}
              </span>
            ) : isHighlighted ? (
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded border text-[#991B1B] bg-[#FEF2F2] border-[#FECACA]">
                Required
              </span>
            ) : null}
          </div>
        </div>
        <input
          type="date"
          disabled={!canEdit}
          required
          value={form.tentativeTravelDate}
          onChange={(e) => updateField('tentativeTravelDate', e.target.value)}
          className={`w-full px-3 py-2 text-xs bg-white border rounded-lg focus:outline-none disabled:bg-[#F6F6F6] tabular-nums ${
            isHighlighted
              ? 'border-[#FF6900] ring-2 ring-[#FF6900]/20 focus:border-[#FF6900]'
              : remainingEta.isCompleted
                ? 'border-[#86EFAC] bg-[#F0FDF4]/50'
                : etaHealth.state === 'overdue'
                  ? 'border-[#F59E0B] focus:border-[#D97706]'
                  : 'border-[#CBD5E1] focus:border-[#FF6900]'
          }`}
        />
        <div className="mt-1 space-y-1">
          <p className="text-[10px] text-[#64748B]">
            {remainingEta.isCompleted
              ? `Candidate joined${form.joinedDate ? ` on ${form.joinedDate}` : ''} — completed.`
              : !form.processMethod.trim()
                ? 'Select Mode of Hiring to auto-calculate ETA.'
                : remainingEta.isReportInOfficeReady
                  ? remainingEta.mode === 'Overseas'
                    ? 'Ticket issued — update with exact Report in Office / Joining date.'
                    : 'BI, Medical & E-Learning done — update with exact Report in Office / Joining date.'
                  : `${remainingEta.remainingWeeks} wk${remainingEta.remainingWeeks === 1 ? '' : 's'} left: ${remainingEta.remainingSteps
                      .map((s) => `${s.label} (${s.weeks}w)`)
                      .join(' · ')}`}
          </p>
          {(showRemainingBtn || showBaselineBtn) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {showRemainingBtn && (
                <button
                  type="button"
                  title={`Recalculate based on remaining steps: ${remainingEta.pendingLabels.join(', ')}`}
                  onClick={() => {
                    setEtaManuallyEdited(false);
                    setForm((prev) => ({
                      ...prev,
                      tentativeTravelDate: remainingEta.suggestedDate,
                    }));
                  }}
                  className="text-[10px] font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] px-1.5 py-0.5 rounded cursor-pointer"
                >
                  Apply {remainingEta.remainingWeeks}w Est. ({remainingEta.suggestedDate})
                </button>
              )}
              {showBaselineBtn && (
                <button
                  type="button"
                  onClick={() => {
                    setEtaManuallyEdited(true);
                    setForm((prev) => ({ ...prev, tentativeTravelDate: baselineEta.etaDate }));
                  }}
                  className="text-[10px] font-semibold text-[#475569] bg-[#F1F5F9] hover:bg-[#E2E8F0] border border-[#CBD5E1] px-1.5 py-0.5 rounded cursor-pointer"
                >
                  Full Baseline ({baselineEta.etaDate})
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  const overdueActions = isEditing
    ? getCandidateOverdueActionItems(form, settings.overdueDaysThreshold)
    : [];

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1E1E22]/65 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="candidate-modal-title"
    >
      <div className="w-full max-w-5xl bg-white border border-[#E3E3E3] rounded-xl shadow-2xl my-auto flex flex-col max-h-[92vh] overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E3E3E3] flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-mono text-[#746661] tabular-nums">
              {isEditing && candidate
                ? `ID: ${candidate.id} · SALT: ${resolvedFormSalt || 'Pending'} · Days Passed: ${computeDaysPassed(form.interviewResultSentDate, form.daysPassed)}`
                : 'New Candidate Registration — Underprocess'}
            </p>
            <h2
              id="candidate-modal-title"
              className="font-display text-lg font-bold text-[#111111] mt-0.5 truncate"
            >
              {isEditing ? form.name || 'Candidate Profile' : 'Register Candidate'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close candidate modal"
            className="p-2 text-[#646469] hover:text-[#111111] hover:bg-[#F6F6F6] rounded-lg cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Live Hiring Progress & Mandatory Update Strip */}
        <div className="px-6 py-3 bg-[#F8FAFC] border-b border-[#E3E3E3] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center px-2 py-0.5 text-[11px] font-bold rounded border ${
                  hiringProgress.mode === 'Local Transfer'
                    ? 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]'
                    : 'bg-[#FFF4ED] text-[#C84D00] border-[#FFD2B3]'
                }`}
              >
                {hiringProgress.mode}
              </span>
              <span className="text-xs font-bold text-[#111111]">
                Hiring Status:
              </span>
              <div className="w-28 h-2 bg-[#E2E8F0] rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    hiringProgress.isCompleted ? 'bg-[#16A34A]' : 'bg-[#FF6900]'
                  }`}
                  style={{ width: `${hiringProgress.percent}%` }}
                />
              </div>
              <span
                className={`text-xs font-bold tabular-nums ${
                  hiringProgress.isCompleted ? 'text-[#15803D]' : 'text-[#111111]'
                }`}
              >
                {hiringProgress.isCompleted ? '100% Completed' : `${hiringProgress.percent}%`}
              </span>
              <span className="text-[11px] text-[#64748B] tabular-nums">
                ({hiringProgress.completedCount}/{hiringProgress.totalCount} milestones)
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {hiringProgress.steps.map((step) => (
                <button
                  key={step.key}
                  type="button"
                  onClick={() => {
                    setActiveTab(step.tab);
                    setActiveHighlightFields([step.field]);
                  }}
                  title={`${step.label}: ${step.currentValue} (Requires: ${step.requirementText})`}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded border cursor-pointer transition-colors ${
                    step.satisfied
                      ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                      : 'bg-white hover:bg-[#FFF4ED] text-[#64748B] border-[#CBD5E1]'
                  }`}
                >
                  {step.satisfied ? (
                    <Check className="w-3 h-3 text-[#16A34A]" />
                  ) : (
                    <Clock className="w-3 h-3 text-[#94A3B8]" />
                  )}
                  {step.shortLabel}
                </button>
              ))}
            </div>
          </div>

          {canEdit && missingProfileFields.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#E2E8F0] text-[11px]">
              <span className="font-semibold text-[#991B1B] inline-flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 text-[#DC2626]" />
                Mandatory Department fields to update:
              </span>
              {missingProfileFields.map((item) => (
                <button
                  key={String(item.field)}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.tab);
                    setActiveHighlightFields([item.field]);
                  }}
                  className="px-2 py-0.5 text-[11px] font-semibold bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#991B1B] border border-[#FECACA] rounded cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Alerts Bar */}
        {overdueActions.length > 0 && (
          <div className="px-6 py-2.5 bg-[#FFFBEB] border-b border-[#FDE68A] flex flex-wrap items-center justify-between gap-2 text-xs text-[#92400E]">
            <div className="flex flex-wrap items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0 text-[#D97706]" />
              <strong className="mr-1">Pending Actions:</strong>
              {overdueActions.map((action) => (
                <button
                  key={action.label}
                  type="button"
                  onClick={() => {
                    setActiveTab(action.tab);
                    setActiveHighlightFields(action.highlightFields);
                  }}
                  className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold bg-white hover:bg-[#FEF3C7] text-[#92400E] border border-[#FCD34D] rounded cursor-pointer transition-colors"
                >
                  {action.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-[#B45309]">
              Optional — delayed items can be updated later or left blank.
            </span>
          </div>
        )}

        {/* Candidate HR Folder Location Strip */}
        <div className="px-6 py-2.5 bg-[#FFF4ED] border-b border-[#FFD2B3] space-y-1.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <FolderOpen className="w-4 h-4 text-[#C84D00] shrink-0" />
              <span className="font-semibold text-[#7C2D12] shrink-0">Candidate Folder:</span>
              <code
                title={candidateFolderPath}
                className="px-2 py-0.5 bg-white border border-[#FFD2B3] rounded font-mono text-[11px] text-[#111111] truncate max-w-[460px]"
              >
                {candidateFolderPath}
              </code>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <a
                href={candidateFolderProtocolUrl}
                target="_top"
                className="inline-flex items-center gap-1 px-3 py-1 text-[11px] font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded"
                title={`Open directly in Windows File Explorer: ${candidateFolderPath}`}
              >
                <ExternalLink className="w-3 h-3" />
                Open Folder
              </a>
              <a
                href={cvPipelineTransferProtocolUrl}
                target="_top"
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#15803D] bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#BBF7D0] rounded"
                title="Transfer folder from CV Pipeline (%USERPROFILE%\ApplusGlobal\Recruitment Team - Documents\CV Pipeline) to 4. Mobilization and create all 9 Underprocess subfolders in Explorer"
              >
                Sync / Create 9 Subfolders
              </a>
              <button
                type="button"
                onClick={() => void handleCopyFolderPath()}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#323233] bg-white hover:bg-[#F6F6F6] border border-[#E3E3E3] rounded cursor-pointer"
              >
                {copiedFolderPath ? <Check className="w-3 h-3 text-[#15803D]" /> : <Copy className="w-3 h-3" />}
                {copiedFolderPath ? 'Copied' : 'Copy Path'}
              </button>
              <button
                type="button"
                onClick={() => void handleCopySetupCommand()}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#C84D00] hover:underline cursor-pointer"
                title="Run once in Windows PowerShell (no admin needed) so Open Folder & Transfer launch Windows File Explorer in 1 click"
              >
                {copiedSetupCmd ? 'Setup Copied (Paste in PowerShell)' : 'First time? Enable 1-Click Open'}
              </button>
            </div>
          </div>
          <p className="text-[10px] text-[#7C2D12] pl-6">
            Subfolders: <span className="font-mono">{UNDERPROCESS_CANDIDATE_SUBFOLDERS.join(' · ')}</span>
          </p>
        </div>

        {/* Tabs */}
        <div className="px-6 py-2.5 bg-[#F6F6F6] border-b border-[#E3E3E3] flex items-center gap-1.5 overflow-x-auto">
          {(
            [
              { key: 'basic', label: 'Candidate Details' },
              { key: 'bi_medical', label: 'BI and Medical' },
              { key: 'biometric_other', label: 'Biometric and Other' },
              { key: 'visa_passport', label: 'VISA and Passport' },
              { key: 'elearning_tentative', label: 'E-learning and Tentative Date' },
              { key: 'final_status', label: 'Final Status' },
              ...(isEditing ? [{ key: 'history' as TabKey, label: `History (${history.length})` }] : []),
            ] as Array<{ key: TabKey; label: string }>
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === t.key
                  ? 'bg-[#2C2C31] text-white'
                  : 'text-[#646469] hover:bg-[#E3E3E3] hover:text-[#111111]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div ref={bodyScrollRef} className="p-6 overflow-y-auto flex-1 space-y-5">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]"
            >
              {error}
            </div>
          )}

          {/* Controlled Transfer Confirmation Panel */}
          {showTransferConfirm && candidate && (
            <div
              className={`p-5 rounded-xl space-y-4 border ${
                missingTransferFields.length > 0
                  ? 'bg-[#FEF2F2] border-[#FECACA]'
                  : 'bg-[#F0FDF4] border-[#BBF7D0]'
              }`}
            >
              <div>
                <p
                  className={`text-xs font-bold ${
                    missingTransferFields.length > 0 ? 'text-[#991B1B]' : 'text-[#166534]'
                  }`}
                >
                  Confirm Controlled Transfer to Newly Joined
                </p>
                <p
                  className={`text-xs mt-1 ${
                    missingTransferFields.length > 0 ? 'text-[#B91C1C]' : 'text-[#15803D]'
                  }`}
                >
                  {missingTransferFields.length > 0
                    ? isLocalTransfer
                      ? `Local Transfer candidate requires all mandatory profile fields plus BI (not empty), Medical (Fit to Work), and E-Learning (Completed) before transferring to Newly Joined (click any incomplete item to jump directly to its field):`
                      : `Overseas candidate requires all mandatory profile fields plus BI (not empty), Medical (Fit to Work), Visa Status (Stamped), and Ticket Status (Issued) before transferring to Newly Joined (click any missing item to jump directly to its field):`
                    : `All ${transferChecklist.length} mandatory checks passed (${hiringProgress.mode} Gate). This atomic action preserves all existing processing history, prevents duplicate entries, transitions ${form.name || candidate.name} to Newly Joined, and transfers folder to ${buildJoinedCandidateFolderPath(form.department || candidate.department, form.name || candidate.name)}.`}
                </p>
              </div>

              {/* Mandatory Pre-Transfer Checklist */}
              <div className="flex flex-wrap items-center gap-1.5">
                {transferChecklist.map((item) => {
                  return (
                    <button
                      key={String(item.field)}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.tab);
                        setActiveHighlightFields([item.field]);
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded border cursor-pointer transition-colors ${
                        item.satisfied
                          ? 'bg-white text-[#15803D] border-[#86EFAC]'
                          : 'bg-white hover:bg-[#FEE2E2] text-[#991B1B] border-[#FCA5A5]'
                      }`}
                    >
                      {item.satisfied ? (
                        <Check className="w-3 h-3 text-[#16A34A]" />
                      ) : (
                        <AlertTriangle className="w-3 h-3 text-[#DC2626]" />
                      )}
                      <span>
                        {item.label}
                        {!item.satisfied
                          ? item.requirementText
                            ? ` (Needs: ${item.requirementText})`
                            : ' (Missing)'
                          : ''}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#166534] mb-1">
                    Actual Joined Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={transferJoinedDate}
                    onChange={(e) => setTransferJoinedDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#86EFAC] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#166534] mb-1">
                    Employee Status
                  </label>
                  <input
                    type="text"
                    value={transferStatus}
                    onChange={(e) => setTransferStatus(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#86EFAC] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#166534] mb-1">
                    Outstanding Documentation
                  </label>
                  <input
                    type="text"
                    value={transferOutstandingDocs}
                    onChange={(e) => setTransferOutstandingDocs(e.target.value)}
                    placeholder="e.g. Iqama copy pending"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#86EFAC] rounded-lg"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowTransferConfirm(false)}
                  className="px-3.5 py-1.5 text-xs font-medium text-[#334155] bg-white border border-[#CBD5E1] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={transferring || missingTransferFields.length > 0}
                  onClick={() => void handleConfirmTransfer()}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {transferring ? 'Transferring...' : 'Confirm Transfer to Newly Joined'}
                </button>
              </div>
            </div>
          )}

          {/* Controlled Close Applicant Panel */}
          {showCloseConfirm && candidate && (
            <div className="p-5 bg-[#FEF2F2] border border-[#FECACA] rounded-xl space-y-4">
              <div>
                <p className="text-xs font-bold text-[#991B1B]">
                  Confirm Move to Closed Applicant
                </p>
                <p className="text-xs text-[#B91C1C] mt-1">
                  The record will NOT be permanently deleted. It will be archived under Closed
                  Applicant, its folder maps to{' '}
                  <code className="font-mono text-[11px] bg-white px-1 rounded">
                    {buildRejectedCandidateFolderPath(form.department || candidate.department, form.name || candidate.name)}
                  </code>
                  , and it can be reopened later by an authorized Manager or Administrator.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#991B1B] mb-1">
                    Final Closure Status
                  </label>
                  <select
                    value={closureFinalStatus}
                    onChange={(e) => setClosureFinalStatus(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#FCA5A5] rounded-lg"
                  >
                    <option value="Backed Out">Backed Out</option>
                    <option value="Rejected">Rejected</option>
                    <option value="Medical Unfit">Medical Unfit</option>
                    <option value="Offer Declined">Offer Declined</option>
                    <option value="Position Cancelled">Position Cancelled</option>
                    <option value="Closed">Closed</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-[#991B1B] mb-1">
                    Closure Reason *
                  </label>
                  <input
                    type="text"
                    required
                    value={closureReason}
                    onChange={(e) => setClosureReason(e.target.value)}
                    placeholder="Specify detailed reason for closing this applicant..."
                    className="w-full px-3 py-2 text-xs bg-white border border-[#FCA5A5] rounded-lg"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCloseConfirm(false)}
                  className="px-3.5 py-1.5 text-xs font-medium text-[#334155] bg-white border border-[#CBD5E1] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={closing}
                  onClick={() => void handleConfirmClose()}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {closing ? 'Closing...' : 'Confirm Close Applicant'}
                </button>
              </div>
            </div>
          )}

          {activeTab === 'history' ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#111111]">
                <Clock className="w-4 h-4 text-[#C84D00]" />
                Immutable Candidate Processing Timeline
              </div>
              {loadingHistory ? (
                <p className="text-xs text-[#646469] py-6">Loading processing history...</p>
              ) : history.length === 0 ? (
                <p className="text-xs text-[#646469] py-6">
                  No historical events logged for this candidate yet.
                </p>
              ) : (
                <div className="divide-y divide-[#E3E3E3] border border-[#E3E3E3] rounded-lg">
                  {history.map((h) => (
                    <div key={h.id} className="p-3.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#0F172A]">{h.eventType}</span>
                        <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                          {h.createdAt ? new Date(h.createdAt).toLocaleString() : '—'}
                        </span>
                      </div>
                      <p className="text-xs text-[#475569] mt-1">{h.summary}</p>
                      <p className="text-[11px] text-[#64748B] mt-1">
                        By {h.performedByName || h.performedBy}
                        {h.fromModule && h.toModule ? ` · ${h.fromModule} → ${h.toModule}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <form id="candidate-profile-form" noValidate onSubmit={handleSubmit} className="space-y-4">
              {activeTab === 'basic' && (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl bg-[#FFFBF7] border border-[#FFD2B3] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#C84D00]">
                        Mandatory Profile &amp; Department Tracking Fields
                      </p>
                      <span className="text-[11px] text-[#7C2D12]">
                        Required by Recruitment so Department Underprocess displays accurate progress &amp; ETA
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      {renderInput('Name', 'name', 'text', true)}
                      {renderSelectOrText('Department', 'department', 'departments', true)}
                      <div>
                        {renderSelectOrText('Position Applied', 'positionDisc', 'positions', true)}
                        {matchedCvPositionApplied &&
                          matchedCvPositionApplied.trim().toLowerCase() !==
                            form.positionDisc.trim().toLowerCase() && (
                            <p className="mt-1 text-[10px] text-[#7C2D12] flex items-center justify-between gap-1.5">
                              <span className="truncate">
                                CV Tracker: <strong>{matchedCvPositionApplied}</strong>
                              </span>
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => updateField('positionDisc', matchedCvPositionApplied)}
                                  className="text-[#C84D00] hover:underline font-semibold shrink-0 cursor-pointer"
                                >
                                  Use
                                </button>
                              )}
                            </p>
                          )}
                      </div>
                      {renderSelectOrText('Nationality', 'nationality', 'nationalities', true)}
                      {renderSelectOrText('Project', 'projectProposed', 'projects', true)}
                      {renderSelectOrText('Driver License', 'drivingLicense', 'driving_license', true)}
                      {renderSelectOrText('Mode of Hiring', 'processMethod', 'process_methods', true)}
                      {renderEtaField('ETA (Estimated Arrival / Joining)')}
                    </div>

                    {canEdit && hasEtaChangedFromSaved && (
                      <div className="pt-2.5 border-t border-[#FFE0CC] space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="text-[11px] font-semibold text-[#7C2D12]">
                            ETA Revised ({candidate?.tentativeTravelDate} → {form.tentativeTravelDate}) — Reason (Optional, logged to history)
                          </label>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {ETA_REVISION_REASON_PRESETS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setEtaChangeReason(preset)}
                              className={`px-2 py-0.5 text-[10px] font-semibold rounded border cursor-pointer transition-colors ${
                                etaChangeReason === preset
                                  ? 'bg-[#C84D00] text-white border-[#C84D00]'
                                  : 'bg-white text-[#7C2D12] border-[#FFD2B3] hover:bg-[#FFF4ED]'
                              }`}
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                        <input
                          type="text"
                          value={etaChangeReason}
                          onChange={(e) => setEtaChangeReason(e.target.value)}
                          placeholder="Optional note on why ETA changed (e.g. candidate notice period, embassy follow-up)..."
                          className="w-full px-3 py-1.5 text-xs bg-white border border-[#FFD2B3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                        />
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {renderInput('Sr. No', 'srNo', 'number')}
                    {renderSelectOrText('Discipline', 'discipline', 'disciplines')}
                    {renderInput('SALT', 'salt')}
                    {renderSelectOrText('Source', 'source', 'sources')}
                    {renderSelectOrText('Processing Agent', 'processingAgent', 'processing_agents')}
                    {renderInput(
                      'Interview Result Sent to the candidate / SRACO',
                      'interviewResultSentDate',
                      'date'
                    )}
                    {renderInput('No. of Days Passed', 'daysPassed', 'number')}
                    {renderInput('Current Location', 'currentLocation')}

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                        Linked Critical Position Requirement
                      </label>
                    <select
                      disabled={!canEdit}
                      value={form.criticalPositionId}
                      onChange={(e) => updateField('criticalPositionId', e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6]"
                    >
                      <option value="">Not linked to a Critical Position</option>
                      {criticalPositions.map((pos) => (
                        <option key={pos.id} value={pos.id}>
                          {pos.position} — {pos.department} ({pos.project || 'General'} · Bal{' '}
                          {pos.balance})
                        </option>
                      ))}
                    </select>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'bi_medical' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {renderSelectOrText('BI Status', 'biStatus', 'bi_status')}
                  {renderInput('BI Date paid', 'biDatePaid', 'date')}
                  {renderInput('Medical Test Date', 'medicalTestDate', 'date')}
                  {renderSelectOrText('Medical Status', 'medicalStatus', 'medical_status')}
                  {renderSelectOrText('Medical Result', 'medicalResult', 'medical_result')}
                </div>
              )}

              {activeTab === 'biometric_other' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {renderSelectOrText(
                    'Job offer attestation',
                    'jobOfferAttestation',
                    'job_offer_attestation'
                  )}
                  {renderSelectOrText(
                    'Degree/Diploma Attestation / Apostile',
                    'degreeAttestation',
                    'apostille_status'
                  )}
                  {renderSelectOrText('Biometric', 'biometric', 'biometric_status')}
                  {renderInput('Biometric Date', 'biometricDate', 'date')}
                  {renderSelectOrText('Biometric Done', 'biometricDone', 'biometric_status')}
                  {renderSelectOrText('Skill Test', 'skillTest', 'skill_test')}
                </div>
              )}

              {activeTab === 'visa_passport' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {renderInput(
                    'Passport submitted to saudi consulate',
                    'passportSubmittedConsulate'
                  )}
                  {renderSelectOrText('Visa Status', 'visaStatus', 'visa_status')}
                  {renderInput('Visa Stamped Date', 'visaStampedDate', 'date')}
                  {renderSelectOrText('OEC Clearance', 'oecClearance', 'oec_clearance')}
                  {renderSelectOrText(
                    'Immigration Clearance',
                    'immigrationClearance',
                    'immigration_clearance'
                  )}
                  {renderInput('Passport Dispatch to Candidate', 'passportDispatchDate', 'date')}
                </div>
              )}

              {activeTab === 'elearning_tentative' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {renderEtaField('ETA / Tentative Date of Travel')}
                    {renderSelectOrText('Ticket Status', 'ticketStatus', 'ticket_status')}
                    {renderInput('E-Learning Sent Date', 'eLearningSentDate', 'date')}
                    {renderSelectOrText('E-Learning Done', 'eLearningDone', 'elearning_status')}
                  </div>

                  <div
                    data-field="finalRemarks"
                    className={
                      activeHighlightFields.includes('finalRemarks')
                        ? 'p-2.5 -m-2.5 rounded-xl bg-[#FFFBF7] border border-[#FFD2B3]'
                        : undefined
                    }
                  >
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      Final Remarks
                    </label>
                    <textarea
                      rows={4}
                      disabled={!canEdit}
                      value={form.finalRemarks}
                      onChange={(e) => updateField('finalRemarks', e.target.value)}
                      onBlur={(e) => {
                        const formatted = capitalizeUserText(e.target.value);
                        if (formatted !== e.target.value) {
                          updateField('finalRemarks', formatted);
                        }
                      }}
                      placeholder="Operational mobilization notes, embassy feedback, travel instructions..."
                      className={`w-full px-3 py-2 text-xs bg-white border rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6] capitalize ${
                        activeHighlightFields.includes('finalRemarks')
                          ? 'border-[#FF6900] ring-2 ring-[#FF6900]/20'
                          : 'border-[#CBD5E1]'
                      }`}
                    />
                  </div>
                </div>
              )}

              {activeTab === 'final_status' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div
                    data-field="joinedDate"
                    className={
                      activeHighlightFields.includes('joinedDate')
                        ? 'p-2.5 -m-2.5 rounded-xl bg-[#FFFBF7] border border-[#FFD2B3]'
                        : undefined
                    }
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-[11px] font-semibold text-[#334155]">
                        Joined Date
                      </label>
                      {activeHighlightFields.includes('joinedDate') && (
                        <span className="text-[10px] font-semibold text-[#C84D00] bg-[#FFF4ED] px-1.5 py-0.5 rounded border border-[#FFD2B3]">
                          Pending (Optional)
                        </span>
                      )}
                    </div>
                    <input
                      type="date"
                      disabled={!canEdit}
                      value={form.joinedDate}
                      onChange={(e) => updateField('joinedDate', e.target.value)}
                      className={`w-full px-3 py-2 text-xs bg-white border rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6] ${
                        activeHighlightFields.includes('joinedDate')
                          ? 'border-[#FF6900] ring-2 ring-[#FF6900]/20'
                          : 'border-[#CBD5E1]'
                      }`}
                    />
                    <p className="text-[10px] text-[#64748B] mt-1">
                      Entering a date does NOT auto-transfer to Newly Joined. Use Transfer button.
                    </p>
                  </div>

                  {renderSelectOrText('Driving License.', 'drivingLicense', 'driving_license')}
                  {renderSelectOrText('Project Proposed', 'projectProposed', 'projects')}
                  {renderSelectOrText('Final Status', 'finalStatus', 'final_status')}

                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      Current Processing Stage
                    </label>
                    <select
                      disabled={!canEdit}
                      value={form.currentStage}
                      onChange={(e) => updateField('currentStage', e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F6F6F6]"
                    >
                      {MOBILIZATION_STAGES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </form>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#E3E3E3] bg-[#F6F6F6] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {isEditing && candidate?.recordStatus === 'Underprocess' && permissions.canTransferCandidate && (
              <button
                type="button"
                onClick={() => {
                  setShowCloseConfirm(false);
                  setShowTransferConfirm((s) => !s);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#166534] bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#BBF7D0] rounded-lg cursor-pointer whitespace-nowrap"
              >
                <ArrowRightCircle className="w-3.5 h-3.5" />
                Transfer to Newly Joined
              </button>
            )}
            {isEditing && candidate?.recordStatus === 'Underprocess' && permissions.canCloseCandidate && (
              <button
                type="button"
                onClick={() => {
                  setShowTransferConfirm(false);
                  setShowCloseConfirm((s) => !s);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#991B1B] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-lg cursor-pointer whitespace-nowrap"
              >
                <UserMinus className="w-3.5 h-3.5" />
                Close Applicant
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-[#646469] hover:text-[#111111] cursor-pointer"
            >
              Close
            </button>
            {canEdit && activeTab !== 'history' && (
              <button
                type="submit"
                form="candidate-profile-form"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : isEditing ? 'Save Updates' : 'Register Candidate'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
