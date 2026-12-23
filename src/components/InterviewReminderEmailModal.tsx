import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Mail,
  MailCheck,
  MapPin,
  Send,
  ShieldCheck,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import { formatFriendlyFirestoreError } from '../firebase';
import { markInterviewReminder2hSent } from '../services/firestoreService';
import {
  createMicrosoftOutlookMessage,
  fetchMicrosoftAuthUrl,
  fetchMicrosoftStatus,
} from '../services/microsoftGraphClient';
import type { DepartmentDirectoryRecord } from '../types/mobilization';
import {
  buildInterviewReminderHtml,
  buildInterviewReminderMailtoUrl,
  buildInterviewReminderOutlookWebUrl,
  buildInterviewReminderPlainText,
  buildInterviewReminderSubject,
  copyInterviewReminderRichHtml,
  downloadInterviewReminderEml,
  extractPlainEmailsString,
  resolveInterviewReminderRecipients,
  type Interview2hAlertItem,
  type Interview2hAlertsSummary,
} from '../utils/interviewReminders';
import { formatSentTimestamp } from '../utils/probationReminders';
import { copyTextReliably } from '../utils/requestPrintAndEmail';
import { parseDepartmentList } from '../utils/textFormat';
import {
  RecipientDirectoryInput,
  buildDirectoryContactOptions,
} from './RecipientDirectoryInput';

type ModalTab = 'due' | 'upcoming' | 'sent';

interface InterviewReminderEmailModalProps {
  summary: Interview2hAlertsSummary;
  initialTargetId?: string | null;
  onClose: () => void;
}

const MS_SESSION_STORAGE_KEY = 'applus_ms_graph_session';

export function InterviewReminderEmailModal({
  summary,
  initialTargetId,
  onClose,
}: InterviewReminderEmailModalProps) {
  const {
    profile,
    departmentDirectory,
    usersList,
    permissions,
    activateModuleData,
    notify,
  } = useAppData();

  useEffect(() => {
    activateModuleData('department_directory');
  }, [activateModuleData]);

  const [tab, setTab] = useState<ModalTab>(() => {
    if (initialTargetId) {
      if (summary.due.some((i) => i.record.id === initialTargetId)) return 'due';
      if (summary.upcoming.some((i) => i.record.id === initialTargetId)) return 'upcoming';
      if (summary.sent.some((i) => i.record.id === initialTargetId)) return 'sent';
    }
    if (summary.due.length > 0) return 'due';
    if (summary.upcoming.length > 0) return 'upcoming';
    return 'sent';
  });

  const [selectedCandidateId, setSelectedCandidateId] = useState<string>(() => {
    if (initialTargetId) return initialTargetId;
    if (summary.due.length > 0) return summary.due[0].record.id;
    if (summary.upcoming.length > 0) return summary.upcoming[0].record.id;
    return '';
  });

  const activeDirectory: DepartmentDirectoryRecord[] = useMemo(() => {
    const liveKeys = new Set(
      departmentDirectory.map(
        (d) => `${(d.department || '').trim().toLowerCase()}::${(d.email || '').trim().toLowerCase()}`
      )
    );
    const seedFallback = DEPARTMENT_DIRECTORY_SEED.filter(
      (row) =>
        !liveKeys.has(
          `${(row.department || '').trim().toLowerCase()}::${(row.email || '').trim().toLowerCase()}`
        )
    ).map((row) => ({
      ...row,
      id: `dd_seed_${row.rowOrder}`,
      createdBy: 'seed',
      updatedBy: 'seed',
      createdAt: '',
      updatedAt: '',
    }));
    return [...departmentDirectory, ...seedFallback];
  }, [departmentDirectory]);

  const directoryContactOptions = useMemo(
    () => buildDirectoryContactOptions(departmentDirectory, usersList),
    [departmentDirectory, usersList]
  );

  const activeList = useMemo(
    () => (tab === 'upcoming' ? summary.upcoming : summary.due),
    [tab, summary.due, summary.upcoming]
  );

  useEffect(() => {
    if (tab === 'sent') return;
    if (activeList.length === 0) return;
    if (!activeList.some((i) => i.record.id === selectedCandidateId)) {
      setSelectedCandidateId(activeList[0].record.id);
    }
  }, [tab, activeList, selectedCandidateId]);

  const activeItem: Interview2hAlertItem | null = useMemo(() => {
    if (tab === 'sent') return null;
    return (
      activeList.find((i) => i.record.id === selectedCandidateId) ??
      activeList[0] ??
      null
    );
  }, [tab, activeList, selectedCandidateId]);

  const [includeRecruitmentTeam, setIncludeRecruitmentTeam] = useState(true);
  const [includeDeptTeam, setIncludeDeptTeam] = useState(true);
  const [toAddr, setToAddr] = useState('');
  const [ccAddr, setCcAddr] = useState('');
  const [subject, setSubject] = useState('');
  const [recCount, setRecCount] = useState(0);
  const [deptCount, setDeptCount] = useState(0);
  const [copiedText, setCopiedText] = useState(false);
  const [copiedCc, setCopiedCc] = useState(false);
  const [markingSent, setMarkingSent] = useState(false);
  const [actionFeedback, setActionFeedback] = useState('');

  // Optional Microsoft 365 Outlook Graph status
  const [msConfigured, setMsConfigured] = useState(false);
  const [msConnected, setMsConnected] = useState(false);
  const [msSessionToken, setMsSessionToken] = useState<string | null>(() => {
    try {
      return window.sessionStorage.getItem(MS_SESSION_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [msSenderEmail, setMsSenderEmail] = useState('');
  const [msAuthUrl, setMsAuthUrl] = useState('');
  const [sendingGraph, setSendingGraph] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchMicrosoftStatus(msSessionToken)
      .then((status) => {
        if (!active) return;
        setMsConfigured(status.configured);
        setMsConnected(status.connected);
        setMsSenderEmail(status.user?.email || '');
        if (status.configured && !status.connected) {
          void fetchMicrosoftAuthUrl()
            .then((res) => {
              if (active) setMsAuthUrl(res.url);
            })
            .catch(() => {});
        }
        if (!status.connected && msSessionToken) {
          setMsSessionToken(null);
          try {
            window.sessionStorage.removeItem(MS_SESSION_STORAGE_KEY);
          } catch {
            // Ignore
          }
        }
      })
      .catch(() => {
        // Silent fallback
      });
    return () => {
      active = false;
    };
  }, [msSessionToken]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'MICROSOFT_OAUTH_SUCCESS' && event.data?.sessionToken) {
        const token = String(event.data.sessionToken);
        setMsSessionToken(token);
        setMsConnected(true);
        setMsSenderEmail(String(event.data.user?.email || ''));
        try {
          window.sessionStorage.setItem(MS_SESSION_STORAGE_KEY, token);
        } catch {
          // Ignore
        }
        notify('success', `Connected Outlook mailbox: ${event.data.user?.email || 'Microsoft 365'}`);
      } else if (event.data?.type === 'MICROSOFT_OAUTH_ERROR') {
        notify('error', String(event.data?.error || 'Microsoft 365 sign-in failed.'));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [notify]);

  useEffect(() => {
    if (!activeItem) {
      setToAddr('');
      setCcAddr('');
      setSubject('');
      setRecCount(0);
      setDeptCount(0);
      return;
    }
    const recipients = resolveInterviewReminderRecipients({
      record: activeItem.record,
      directory: activeDirectory,
      usersList,
      includeRecruitmentTeam,
      includeDeptTeam,
    });
    setToAddr(recipients.toAddr);
    setCcAddr(recipients.ccAddr);
    setRecCount(recipients.recruitmentCount);
    setDeptCount(recipients.deptCount);
    setSubject(buildInterviewReminderSubject(activeItem));
    setActionFeedback('');
    setCopiedText(false);
    setCopiedCc(false);
  }, [activeItem, activeDirectory, usersList, includeRecruitmentTeam, includeDeptTeam]);

  const plainBody = useMemo(
    () => (activeItem ? buildInterviewReminderPlainText(activeItem) : ''),
    [activeItem]
  );

  const htmlBody = useMemo(
    () => (activeItem ? buildInterviewReminderHtml(activeItem) : ''),
    [activeItem]
  );

  const hasValidTo = extractPlainEmailsString(toAddr).length > 0;
  const mailtoUrl = hasValidTo
    ? buildInterviewReminderMailtoUrl(toAddr, ccAddr, subject, plainBody)
    : '#';
  const outlookWebUrl = hasValidTo
    ? buildInterviewReminderOutlookWebUrl(toAddr, ccAddr, subject, plainBody)
    : '#';

  async function handleCopyCc() {
    const cleanCc = extractPlainEmailsString(ccAddr);
    if (!cleanCc) return;
    const ok = await copyTextReliably(cleanCc);
    if (ok) {
      setCopiedCc(true);
      setActionFeedback('Copied all team CC email addresses — paste into the CC field in Outlook Web.');
      window.setTimeout(() => setCopiedCc(false), 2500);
    } else {
      notify('error', 'Could not copy CC emails. Please copy from the CC field.');
    }
  }

  async function handleCopyEmailBody() {
    const status = await copyInterviewReminderRichHtml(htmlBody, plainBody);
    if (status === 'html') {
      setCopiedText(true);
      setActionFeedback('Copied formatted interview email with details table (paste directly into Outlook).');
      window.setTimeout(() => setCopiedText(false), 3000);
      return;
    }
    const ok = await copyTextReliably(
      [`To: ${toAddr}`, ccAddr ? `CC: ${ccAddr}` : '', `Subject: ${subject}`, '', plainBody]
        .filter(Boolean)
        .join('\n')
    );
    if (ok) {
      setCopiedText(true);
      setActionFeedback('Copied interview reminder text to clipboard.');
      window.setTimeout(() => setCopiedText(false), 2500);
    } else {
      notify('error', 'Unable to copy automatically.');
    }
  }

  function handleDownloadEml() {
    if (!activeItem) return;
    if (!hasValidTo) {
      notify('error', 'Please enter the candidate email address in To before downloading.');
      return;
    }
    const fileName = downloadInterviewReminderEml({
      to: toAddr,
      cc: ccAddr,
      subject,
      plainBody,
      htmlBody,
      candidateName: activeItem.record.candidateName,
    });
    setActionFeedback(
      `Downloaded ${fileName}. Open it in Outlook to send to Candidate + CC Team, then click "Mark Reminder Sent".`
    );
    notify('success', `Outlook draft downloaded (${fileName}).`);
  }

  async function handleMarkAsSent(channelLabel: string) {
    if (!profile || !activeItem) return;
    if (!permissions.canEditCandidate) {
      notify('error', 'You do not have permission to update interview reminder status.');
      return;
    }
    setMarkingSent(true);
    try {
      await markInterviewReminder2hSent(profile, activeItem.record, {
        slotKey: activeItem.slotKey,
        toAddr: extractPlainEmailsString(toAddr),
        ccAddr: extractPlainEmailsString(ccAddr),
        channelLabel,
      });
      notify(
        'success',
        `2-hour interview reminder marked Sent for ${activeItem.record.candidateName}.`
      );
      setActionFeedback(
        `Reminder stamped as Sent for ${activeItem.record.candidateName} (${activeItem.dateFormatted} · ${activeItem.startTimeFormatted}).`
      );
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setMarkingSent(false);
    }
  }

  async function handleGraphSend(sendImmediately: boolean) {
    if (!msSessionToken || !hasValidTo || !activeItem || !profile) return;
    setSendingGraph(true);
    try {
      const result = await createMicrosoftOutlookMessage(msSessionToken, {
        to: extractPlainEmailsString(toAddr),
        cc: extractPlainEmailsString(ccAddr),
        subject,
        htmlBody,
        sendImmediately,
      });
      if (sendImmediately) {
        if (permissions.canEditCandidate) {
          await markInterviewReminder2hSent(profile, activeItem.record, {
            slotKey: activeItem.slotKey,
            toAddr: extractPlainEmailsString(toAddr),
            ccAddr: extractPlainEmailsString(ccAddr),
            channelLabel: `Outlook 365 Direct Send (${result.senderEmail})`,
          });
        }
        notify('success', `Reminder sent via Outlook 365 (${result.senderEmail}) & marked Sent.`);
        setActionFeedback(`Email sent via ${result.senderEmail} and logged.`);
      } else {
        notify('success', `Draft created in Outlook 365 Drafts folder (${result.senderEmail}).`);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Outlook 365 action failed.');
    } finally {
      setSendingGraph(false);
    }
  }

  const tabs: Array<{ key: ModalTab; label: string; count: number; badgeClass: string }> = [
    {
      key: 'due',
      label: 'Due (≤ 2 Hours)',
      count: summary.due.length,
      badgeClass:
        summary.due.length > 0 ? 'bg-[#DC2626] text-white' : 'bg-[#E2E8F0] text-[#475569]',
    },
    {
      key: 'upcoming',
      label: 'Upcoming (> 2 Hours)',
      count: summary.upcoming.length,
      badgeClass: 'bg-[#FEF3C7] text-[#92400E]',
    },
    {
      key: 'sent',
      label: 'Reminder Sent',
      count: summary.sent.length,
      badgeClass: 'bg-[#DCFCE7] text-[#166534]',
    },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="bg-white border border-[#E3E3E3] rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 bg-[#1E1E22] text-white flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#FF6900] text-[#18181B] flex items-center justify-center shrink-0">
              <CalendarClock className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold truncate">
                2-Hour Interview Reminder — Email Candidate &amp; CC Team
              </h3>
              <p className="text-xs text-zinc-300 truncate">
                Alerts 2 hours before confirmed interviews · To: Candidate · CC: Recruitment Directory &amp; Hiring Dept Team
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close interview reminder modal"
            className="p-1.5 text-zinc-400 hover:text-white rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="px-6 pt-3 pb-0 bg-[#F8FAFC] border-b border-[#E3E3E3] flex items-center gap-1.5 overflow-x-auto shrink-0">
          {tabs.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-[#FF6900] text-[#111111] bg-white rounded-t-lg'
                    : 'border-transparent text-[#64748B] hover:text-[#111111]'
                }`}
              >
                <span>{t.label}</span>
                <span
                  className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-full tabular-nums ${t.badgeClass}`}
                >
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-[#FAFAFA]">
          {tab !== 'sent' ? (
            !activeItem ? (
              <div className="bg-white border border-[#E3E3E3] rounded-xl p-10 text-center space-y-2">
                <CheckCircle2 className="w-9 h-9 text-emerald-600 mx-auto" />
                <p className="font-display text-sm font-bold text-[#111111]">
                  {tab === 'due'
                    ? 'No Interviews Starting Within 2 Hours'
                    : 'No Upcoming Confirmed Interviews Scheduled Later'}
                </p>
                <p className="text-xs text-[#64748B] max-w-md mx-auto">
                  {tab === 'due'
                    ? 'Confirmed interviews automatically appear here 2 hours before start time so Recruitment can email the candidate and CC the team.'
                    : 'Confirm pending interview schedules to queue their 2-hour pre-interview reminders.'}
                </p>
              </div>
            ) : (
              <>
                {/* Candidate Selector & Schedule Pill Bar */}
                <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#111111]">
                      Select Candidate Draft ({activeList.length})
                    </span>
                    {msConfigured && (
                      <div>
                        {msConnected ? (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                            Outlook 365 Connected: {msSenderEmail}
                          </span>
                        ) : msAuthUrl ? (
                          <a
                            href={msAuthUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#BFDBFE] px-2.5 py-1 rounded-md"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            Connect Outlook 365
                          </a>
                        ) : null}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {activeList.map((item) => {
                      const active = item.record.id === activeItem.record.id;
                      return (
                        <button
                          key={item.record.id}
                          type="button"
                          onClick={() => setSelectedCandidateId(item.record.id)}
                          className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#1E1E22] text-white border-[#1E1E22]'
                              : 'bg-[#F8FAFC] text-[#334155] border-[#E2E8F0] hover:border-[#FF6900]'
                          }`}
                        >
                          <span>{item.record.candidateName}</span>
                          <span
                            className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                              active
                                ? 'bg-[#FF6900] text-[#18181B]'
                                : item.bucket === 'due'
                                  ? 'bg-[#FEE2E2] text-[#B91C1C]'
                                  : 'bg-[#E2E8F0] text-[#475569]'
                            }`}
                          >
                            {item.startTimeFormatted}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Highlighted Interview Slot Summary */}
                  <div className="pt-2.5 border-t border-[#F1F5F9] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold bg-[#FFF4ED] text-[#C84D00] border border-[#FFD2B3]">
                        <Clock className="w-3 h-3" />
                        {activeItem.countdownLabel}
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold text-[#111111]">
                        {activeItem.stageType === 'Client Interview' ? (
                          <Building2 className="w-3.5 h-3.5 text-[#1E1E22]" />
                        ) : (
                          <CalendarClock className="w-3.5 h-3.5 text-[#C84D00]" />
                        )}
                        {activeItem.stageType}
                      </span>
                      <span className="text-[#64748B]">·</span>
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          activeItem.mode === 'Online' ? 'text-[#1D4ED8]' : 'text-[#15803D]'
                        }`}
                      >
                        {activeItem.mode === 'Online' ? (
                          <Video className="w-3 h-3" />
                        ) : (
                          <MapPin className="w-3 h-3" />
                        )}
                        {activeItem.mode}
                      </span>
                    </div>
                    <span className="font-mono font-semibold text-[#111111]">
                      {activeItem.dateFormatted} · {activeItem.timeWindow}
                    </span>
                  </div>
                </div>

                {/* To (Candidate) & CC (All Team Members) Editor */}
                <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="block text-[11px] font-semibold text-[#334155]">
                          To (Candidate Email) <span className="text-[#DC2626]">*</span>
                        </label>
                        {!hasValidTo && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#B45309]">
                            <AlertTriangle className="w-3 h-3" />
                            Missing candidate email
                          </span>
                        )}
                      </div>
                      <RecipientDirectoryInput
                        value={toAddr}
                        onChange={setToAddr}
                        contacts={directoryContactOptions}
                        preferredDepartments={[
                          ...parseDepartmentList(activeItem.record.departments),
                          'Recruitment',
                        ]}
                        placeholder="candidate@email.com; type name to add dept members"
                        className="w-full px-3 py-1.5 text-xs font-mono bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                      />
                      <p className="mt-1 text-[10px] text-[#64748B]">
                        Tip: Add <code className="font-mono font-bold text-[#111111]">;</code> and type a name or department to insert team members.
                      </p>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#334155]">
                          <Users className="w-3 h-3 text-[#C84D00]" />
                          CC (Team Members)
                        </label>
                        {extractPlainEmailsString(ccAddr) && (
                          <button
                            type="button"
                            onClick={() => void handleCopyCc()}
                            className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#C84D00] hover:underline cursor-pointer"
                          >
                            {copiedCc ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            {copiedCc ? 'CC Copied!' : 'Copy CC List'}
                          </button>
                        )}
                      </div>
                      <RecipientDirectoryInput
                        value={ccAddr}
                        onChange={setCcAddr}
                        contacts={directoryContactOptions}
                        preferredDepartments={[
                          ...parseDepartmentList(activeItem.record.departments),
                          'Recruitment',
                        ]}
                        placeholder="team.member@applus.com; type name to add member"
                        className="w-full px-3 py-1.5 text-xs font-mono bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                      />
                      <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-[#475569]">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={includeRecruitmentTeam}
                            onChange={(e) => setIncludeRecruitmentTeam(e.target.checked)}
                            className="accent-[#FF6900] cursor-pointer"
                          />
                          <span>
                            Recruitment Team (<strong>{recCount}</strong>)
                          </span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={includeDeptTeam}
                            onChange={(e) => setIncludeDeptTeam(e.target.checked)}
                            className="accent-[#FF6900] cursor-pointer"
                          />
                          <span>
                            {activeItem.departmentLabel} Dept (<strong>{deptCount}</strong>)
                          </span>
                        </label>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      Subject
                    </label>
                    <input
                      type="text"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      className="w-full px-3 py-1.5 text-xs font-semibold bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>
                </div>

                {/* Formatted Email Preview */}
                <div className="bg-white border border-[#E3E3E3] rounded-xl p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F1F5F9] pb-2.5">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
                      Email Preview
                    </span>
                    <span className="text-[11px] text-[#64748B]">
                      Recommended: <strong>Outlook Draft (.eml)</strong> includes Candidate To, Team CC, Subject &amp; formatted table.
                    </span>
                  </div>

                  <div className="text-xs text-[#333333] space-y-2 leading-relaxed">
                    <p>
                      Dear <strong>{activeItem.record.candidateName || 'Candidate'}</strong>,
                    </p>
                    <p>
                      This is a friendly reminder regarding your upcoming{' '}
                      <strong className="text-[#FF6900]">{activeItem.stageType}</strong> scheduled for
                      today (<strong>{activeItem.dateFormatted}</strong> at{' '}
                      <strong>{activeItem.timeWindow}</strong>).
                    </p>
                    <p>
                      Please review the confirmed interview details below and join or arrive{' '}
                      <strong>10–15 minutes</strong> before the scheduled start time:
                    </p>
                  </div>

                  <div className="overflow-x-auto border border-[#CBD5E1] rounded-lg max-w-2xl">
                    <table className="w-full text-[11px] border-collapse">
                      <thead>
                        <tr className="bg-[#1F4E79] text-white">
                          <th colSpan={2} className="px-3 py-2 text-left font-bold">
                            Applus Velosi — Scheduled Interview Details
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0]">
                        <tr>
                          <th className="bg-[#F8FAFC] px-3 py-2 text-left font-semibold text-[#334155] w-40">
                            Candidate Name
                          </th>
                          <td className="px-3 py-2 font-bold text-[#111111]">
                            {activeItem.record.candidateName || '—'}
                          </td>
                        </tr>
                        <tr>
                          <th className="bg-[#F8FAFC] px-3 py-2 text-left font-semibold text-[#334155]">
                            Position Applied
                          </th>
                          <td className="px-3 py-2 text-[#111111]">
                            {activeItem.record.positionApplied || '—'}
                          </td>
                        </tr>
                        <tr>
                          <th className="bg-[#F8FAFC] px-3 py-2 text-left font-semibold text-[#334155]">
                            Department
                          </th>
                          <td className="px-3 py-2 text-[#111111]">
                            {activeItem.departmentLabel}
                          </td>
                        </tr>
                        <tr>
                          <th className="bg-[#F8FAFC] px-3 py-2 text-left font-semibold text-[#334155]">
                            Interview Type
                          </th>
                          <td className="px-3 py-2 font-bold text-[#111111]">
                            {activeItem.stageType}
                          </td>
                        </tr>
                        {activeItem.stageType === 'Client Interview' &&
                          (activeItem.record.interviewClientName ||
                            activeItem.record.recruitmentInterviewSendCvTo) && (
                            <tr>
                              <th className="bg-[#F8FAFC] px-3 py-2 text-left font-semibold text-[#334155]">
                                Client / Project
                              </th>
                              <td className="px-3 py-2 font-bold text-[#111111] uppercase">
                                {(
                                  activeItem.record.interviewClientName ||
                                  activeItem.record.recruitmentInterviewSendCvTo ||
                                  ''
                                ).toUpperCase()}
                              </td>
                            </tr>
                          )}
                        <tr>
                          <th className="bg-[#F8FAFC] px-3 py-2 text-left font-semibold text-[#334155]">
                            Interview Mode
                          </th>
                          <td className="px-3 py-2 text-[#111111]">{activeItem.mode}</td>
                        </tr>
                        <tr>
                          <th className="bg-[#F8FAFC] px-3 py-2 text-left font-semibold text-[#334155]">
                            Date &amp; Time
                          </th>
                          <td className="px-3 py-2 font-mono font-bold text-[#111111]">
                            {activeItem.dateFormatted} · {activeItem.timeWindow}
                          </td>
                        </tr>
                        <tr>
                          <th className="bg-[#F8FAFC] px-3 py-2 text-left font-semibold text-[#334155]">
                            {activeItem.mode === 'Online' ? 'Meeting Link' : 'Interview Venue'}
                          </th>
                          <td className="px-3 py-2 break-all">
                            {activeItem.record.interviewLinkOrVenue ? (
                              /^https?:\/\/\S+/i.test(
                                activeItem.record.interviewLinkOrVenue.trim()
                              ) ? (
                                <a
                                  href={activeItem.record.interviewLinkOrVenue.trim()}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[#0078D4] font-semibold underline"
                                >
                                  {activeItem.record.interviewLinkOrVenue.trim()}
                                </a>
                              ) : (
                                activeItem.record.interviewLinkOrVenue.trim()
                              )
                            ) : (
                              'To be confirmed by Recruitment'
                            )}
                          </td>
                        </tr>
                        {activeItem.record.interviewNotes && (
                          <tr>
                            <th className="bg-[#F8FAFC] px-3 py-2 text-left font-semibold text-[#334155]">
                              Notes
                            </th>
                            <td className="px-3 py-2 text-[#334155]">
                              {activeItem.record.interviewNotes}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {actionFeedback && (
                    <div className="px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 font-medium flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>{actionFeedback}</span>
                    </div>
                  )}

                  {/* Delivery Toolbar */}
                  <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      disabled={!hasValidTo}
                      onClick={handleDownloadEml}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 text-[#18181B] rounded-lg cursor-pointer whitespace-nowrap shadow-xs"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Outlook Draft (.eml)
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleCopyEmailBody()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] text-[#1E1E22] rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      {copiedText ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-[#746661]" />
                      )}
                      {copiedText ? 'Copied Table!' : 'Copy Table (HTML)'}
                    </button>

                    <a
                      href={mailtoUrl}
                      target="_top"
                      onClick={(e) => {
                        if (!hasValidTo) {
                          e.preventDefault();
                          notify('error', 'Please enter the candidate email in To.');
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] text-[#1E1E22] rounded-lg whitespace-nowrap ${
                        !hasValidTo ? 'opacity-50 pointer-events-none' : ''
                      }`}
                    >
                      <Mail className="w-3.5 h-3.5 text-[#746661]" />
                      Set Mail (To + CC)
                    </a>

                    <a
                      href={outlookWebUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => {
                        if (!hasValidTo) {
                          e.preventDefault();
                          notify('error', 'Please enter the candidate email in To.');
                          return;
                        }
                        setActionFeedback(
                          'Opened Outlook Web with To & Subject. Click Copy CC List or use Outlook Draft (.eml) for full Team CC & formatted table.'
                        );
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#0078D4] hover:bg-[#0064B1] text-white rounded-lg whitespace-nowrap ${
                        !hasValidTo ? 'opacity-50 pointer-events-none' : ''
                      }`}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open in Outlook Web
                    </a>

                    {msConfigured && msConnected && (
                      <button
                        type="button"
                        disabled={sendingGraph || !hasValidTo}
                        onClick={() => void handleGraphSend(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold bg-[#15803D] hover:bg-[#166534] disabled:opacity-50 text-white rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        {sendingGraph ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        Send via Outlook 365
                      </button>
                    )}
                  </div>
                </div>
              </>
            )
          ) : summary.sent.length === 0 ? (
            <div className="bg-white border border-[#E3E3E3] rounded-xl p-10 text-center text-xs text-[#64748B]">
              No 2-hour interview reminders have been stamped as Sent yet.
            </div>
          ) : (
            <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-[#1E1E22] text-white text-[11px] uppercase tracking-wider">
                      <th className="px-3.5 py-2.5 text-left">Candidate</th>
                      <th className="px-3.5 py-2.5 text-left">Department</th>
                      <th className="px-3.5 py-2.5 text-left">Type &amp; Mode</th>
                      <th className="px-3.5 py-2.5 text-left">Schedule</th>
                      <th className="px-3.5 py-2.5 text-left">Sent By</th>
                      <th className="px-3.5 py-2.5 text-left">Sent Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {summary.sent.map((item) => (
                      <tr key={item.record.id} className="hover:bg-[#F8FAFC]">
                        <td className="px-3.5 py-2.5 font-semibold text-[#111111] whitespace-nowrap">
                          {item.record.candidateName}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">{item.departmentLabel}</td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          {item.stageType} ({item.mode})
                        </td>
                        <td className="px-3.5 py-2.5 font-mono whitespace-nowrap">
                          {item.dateFormatted} · {item.timeWindow}
                        </td>
                        <td className="px-3.5 py-2.5 text-[#475569] whitespace-nowrap">
                          {item.record.interviewReminder2hSentBy || '—'}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-emerald-700 font-semibold whitespace-nowrap">
                          {formatSentTimestamp(item.record.interviewReminder2hSentAt || '')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-white border-t border-[#E3E3E3] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-[11px] text-[#64748B]">
            <Clock className="w-3.5 h-3.5 text-[#FF6900] shrink-0" />
            <span>
              Rescheduling automatically resets the 2-hour reminder stamp for the updated interview time.
            </span>
          </div>
          <div className="flex items-center gap-2">
            {tab !== 'sent' && activeItem && (
              <button
                type="button"
                disabled={markingSent}
                onClick={() => void handleMarkAsSent('Manual Draft Sent')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#15803D] hover:bg-[#166534] disabled:opacity-50 text-white rounded-lg cursor-pointer"
              >
                {markingSent ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <MailCheck className="w-3.5 h-3.5" />
                )}
                Mark Reminder Sent
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-[#555558] hover:text-[#111111] bg-white border border-[#E3E3E3] rounded-lg cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
