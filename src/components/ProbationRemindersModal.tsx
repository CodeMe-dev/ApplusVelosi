import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Mail,
  MailCheck,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import { formatFriendlyFirestoreError } from '../firebase';
import {
  markMasterHRProbationSentBatch,
  updateMasterHRProbationRenewed,
} from '../services/firestoreService';
import {
  createMicrosoftOutlookMessage,
  fetchMicrosoftAuthUrl,
  fetchMicrosoftStatus,
} from '../services/microsoftGraphClient';
import type { DepartmentDirectoryRecord, MasterHREmployeeRecord } from '../types/mobilization';
import {
  buildProbationEmailHtml,
  buildProbationEmailPlainText,
  buildProbationEmailSubject,
  buildProbationMailtoUrl,
  buildProbationOutlookWebUrl,
  copyProbationEmailRichHtml,
  downloadProbationEmailEml,
  extractPlainEmailsString,
  formatSentTimestamp,
  resolveProbationRecipients,
  type ProbationAlertItem,
  type ProbationAlertsSummary,
} from '../utils/probationReminders';
import { copyTextReliably } from '../utils/requestPrintAndEmail';
import {
  RecipientDirectoryInput,
  buildDirectoryContactOptions,
} from './RecipientDirectoryInput';

type ModalTab = 'due' | 'upcoming' | 'sent' | 'passed' | 'renewed';

interface ProbationRemindersModalProps {
  summary: ProbationAlertsSummary;
  isBaseline: boolean;
  onClose: () => void;
}

const MS_SESSION_STORAGE_KEY = 'applus_ms_graph_session';

export function ProbationRemindersModal({
  summary,
  isBaseline,
  onClose,
}: ProbationRemindersModalProps) {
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
    if (summary.due.length > 0) return 'due';
    if (summary.upcoming.length > 0) return 'upcoming';
    if (summary.sent.length > 0) return 'sent';
    return 'passed';
  });

  const activeDirectory: DepartmentDirectoryRecord[] = useMemo(() => {
    if (departmentDirectory.length > 0) return departmentDirectory;
    return DEPARTMENT_DIRECTORY_SEED.map((row) => ({
      ...row,
      id: `dd_seed_${row.rowOrder}`,
      createdBy: 'seed',
      updatedBy: 'seed',
      createdAt: '',
      updatedAt: '',
    }));
  }, [departmentDirectory]);

  const directoryContactOptions = useMemo(
    () => buildDirectoryContactOptions(departmentDirectory, usersList),
    [departmentDirectory, usersList]
  );

  // Distinct departments with currently due (unsent, unrenewed) 0–15 day employees
  const dueByDept = useMemo(() => {
    const map = new Map<string, ProbationAlertItem[]>();
    for (const item of summary.due) {
      const list = map.get(item.normalizedDept);
      if (list) list.push(item);
      else map.set(item.normalizedDept, [item]);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [summary.due]);

  const [selectedDeptKey, setSelectedDeptKey] = useState<string>(() => {
    if (dueByDept.length > 0) return dueByDept[0][0];
    return 'ALL';
  });

  useEffect(() => {
    if (selectedDeptKey === 'ALL') return;
    const stillExists = dueByDept.some(([dept]) => dept === selectedDeptKey);
    if (!stillExists) {
      setSelectedDeptKey(dueByDept.length > 0 ? dueByDept[0][0] : 'ALL');
    }
  }, [dueByDept, selectedDeptKey]);

  const activeItems = useMemo(() => {
    if (selectedDeptKey === 'ALL') return summary.due;
    const match = dueByDept.find(([dept]) => dept === selectedDeptKey);
    return match ? match[1] : [];
  }, [selectedDeptKey, summary.due, dueByDept]);

  // Editable draft fields (re-seeded whenever selected department changes)
  const [toAddr, setToAddr] = useState('');
  const [ccAddr, setCcAddr] = useState('');
  const [subject, setSubject] = useState('');
  const [copiedText, setCopiedText] = useState(false);
  const [copiedCc, setCopiedCc] = useState(false);
  const [markingSent, setMarkingSent] = useState(false);
  const [updatingRenewedId, setUpdatingRenewedId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState('');

  // Optional Microsoft 365 Outlook Graph status (lights up when env vars are set later)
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
  const [sendingGraph, setSendingGraph] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchMicrosoftStatus(msSessionToken)
      .then((status) => {
        if (!active) return;
        setMsConfigured(status.configured);
        setMsConnected(status.connected);
        setMsSenderEmail(status.user?.email || '');
        if (!status.connected && msSessionToken) {
          setMsSessionToken(null);
          try {
            window.sessionStorage.removeItem(MS_SESSION_STORAGE_KEY);
          } catch {
            // Ignore storage errors
          }
        }
      })
      .catch(() => {
        // Silent — standard draft/copy/eml/Outlook Web actions remain available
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
          // Ignore storage errors
        }
        notify('success', `Connected Outlook mailbox: ${event.data.user?.email || 'Microsoft 365'}`);
      } else if (event.data?.type === 'MICROSOFT_OAUTH_ERROR') {
        notify('error', String(event.data?.error || 'Microsoft 365 sign-in failed.'));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [notify]);

  const effectiveSenderEmail = msSenderEmail || profile?.email || '';

  useEffect(() => {
    if (activeItems.length === 0) {
      setToAddr('');
      setCcAddr('');
      setSubject('');
      return;
    }
    const recipients = resolveProbationRecipients({
      deptKey: selectedDeptKey,
      items: activeItems,
      directory: activeDirectory,
      senderEmail: effectiveSenderEmail,
    });
    setToAddr(recipients.toAddr);
    setCcAddr(recipients.ccAddr);
    setSubject(buildProbationEmailSubject(selectedDeptKey));
    setActionFeedback('');
    setCopiedText(false);
  }, [selectedDeptKey, activeItems.length, activeDirectory, effectiveSenderEmail]);

  const plainBody = useMemo(
    () => (activeItems.length > 0 ? buildProbationEmailPlainText(selectedDeptKey, activeItems) : ''),
    [selectedDeptKey, activeItems]
  );

  const htmlBody = useMemo(
    () => (activeItems.length > 0 ? buildProbationEmailHtml(selectedDeptKey, activeItems) : ''),
    [selectedDeptKey, activeItems]
  );

  const hasValidTo = extractPlainEmailsString(toAddr).length > 0;
  const mailtoUrl = hasValidTo
    ? buildProbationMailtoUrl(toAddr, ccAddr, subject, plainBody)
    : '#';
  const outlookWebUrl = hasValidTo
    ? buildProbationOutlookWebUrl(toAddr, ccAddr, subject, plainBody)
    : '#';

  async function handleCopyCc() {
    const cleanCc = extractPlainEmailsString(ccAddr);
    if (!cleanCc) return;
    const ok = await copyTextReliably(cleanCc);
    if (ok) {
      setCopiedCc(true);
      setActionFeedback('Copied all CC email addresses — paste (Ctrl+V) into the CC field in Outlook Web.');
      window.setTimeout(() => setCopiedCc(false), 2500);
    } else {
      notify('error', 'Could not copy CC emails. Please select and copy them from the CC box.');
    }
  }

  async function handleCopyEmailText() {
    const htmlStatus = await copyProbationEmailRichHtml(htmlBody, plainBody);
    if (htmlStatus === 'html') {
      setCopiedText(true);
      setActionFeedback(
        'Copied formatted email with styled table. Press Ctrl+V inside the Outlook email body to replace with the exact blue-header table.'
      );
      window.setTimeout(() => setCopiedText(false), 3000);
      return;
    }

    const fullText = [
      `To: ${toAddr}`,
      ccAddr ? `CC: ${ccAddr}` : '',
      `Subject: ${subject}`,
      '',
      plainBody,
    ]
      .filter((line, idx) => idx !== 1 || Boolean(line))
      .join('\n');

    const ok = await copyTextReliably(fullText);
    if (ok) {
      setCopiedText(true);
      setActionFeedback('Copied recipient list, subject, and summary text to clipboard.');
      window.setTimeout(() => setCopiedText(false), 2500);
    } else {
      notify('error', 'Could not copy automatically. Please select and copy the preview text.');
    }
  }

  function handleDownloadEml() {
    if (!hasValidTo) {
      notify('error', 'Please enter at least one valid recipient email in To.');
      return;
    }
    const fileName = downloadProbationEmailEml({
      to: toAddr,
      cc: ccAddr,
      subject,
      plainBody,
      htmlBody,
      deptKey: selectedDeptKey,
    });
    setActionFeedback(
      `Downloaded ${fileName}. Double-click it to open in Desktop Outlook with the full formatted table, then click "Mark as Sent" below after sending.`
    );
    notify('success', `Outlook draft downloaded (${fileName}).`);
  }

  async function handleMarkAsSent(channelLabel: string) {
    if (!profile) return;
    if (activeItems.length === 0) return;
    if (!permissions.canEditCandidate) {
      notify('error', 'You do not have permission to update Master HR employee records.');
      return;
    }
    if (isBaseline) {
      notify(
        'info',
        'Please click "Save Employees to Cloud" in Master HR Record first so 15-day sent stamps are saved permanently.'
      );
      return;
    }

    setMarkingSent(true);
    try {
      const records: MasterHREmployeeRecord[] = activeItems.map((i) => i.record);
      await markMasterHRProbationSentBatch(profile, records, {
        departmentLabel: selectedDeptKey === 'ALL' ? 'All Departments' : selectedDeptKey,
        toAddr: extractPlainEmailsString(toAddr),
        ccAddr: extractPlainEmailsString(ccAddr),
        channelLabel,
      });
      notify(
        'success',
        `Marked ${records.length} employee${records.length === 1 ? '' : 's'} as 15-Day Sent. They will not trigger alerts again.`
      );
      setActionFeedback(
        `Stamped ${records.length} record${records.length === 1 ? '' : 's'} as 15-Day Sent and logged in Activity Logs.`
      );
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setMarkingSent(false);
    }
  }

  async function handleConnectOutlook() {
    try {
      const { url } = await fetchMicrosoftAuthUrl();
      window.open(url, 'ms_outlook_oauth', 'width=540,height=680');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not start Microsoft 365 sign-in.');
    }
  }

  async function handleGraphAction(sendImmediately: boolean) {
    if (!msSessionToken || !hasValidTo || activeItems.length === 0) return;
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
        if (!isBaseline && profile && permissions.canEditCandidate) {
          await markMasterHRProbationSentBatch(
            profile,
            activeItems.map((i) => i.record),
            {
              departmentLabel: selectedDeptKey === 'ALL' ? 'All Departments' : selectedDeptKey,
              toAddr: extractPlainEmailsString(toAddr),
              ccAddr: extractPlainEmailsString(ccAddr),
              channelLabel: `Outlook 365 Direct Send (${result.senderEmail})`,
            }
          );
        }
        notify('success', `Email sent via Outlook 365 (${result.senderEmail}) and stamped as Sent.`);
        setActionFeedback(`Email sent via ${result.senderEmail} and logged.`);
      } else {
        notify('success', `Draft created in your Outlook 365 Drafts folder (${result.senderEmail}).`);
        setActionFeedback(
          `Saved draft in Outlook 365 Drafts folder. Once you send it in Outlook, click "Mark as Sent".`
        );
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Outlook 365 action failed.');
    } finally {
      setSendingGraph(false);
    }
  }

  async function handleToggleRenewed(record: MasterHREmployeeRecord, markRenewed: boolean) {
    if (!profile) return;
    if (!permissions.canEditCandidate) {
      notify('error', 'You do not have permission to update Master HR employee records.');
      return;
    }
    if (isBaseline) {
      notify(
        'info',
        'Please click "Save Employees to Cloud" in Master HR Record first to save renewal status.'
      );
      return;
    }
    setUpdatingRenewedId(record.id);
    try {
      const stamp = markRenewed
        ? `Renewed (${new Date().toISOString().slice(0, 10)})`
        : '';
      await updateMasterHRProbationRenewed(profile, record, stamp);
      notify(
        'success',
        markRenewed
          ? `${record.name} marked Renewed — excluded from probation alerts.`
          : `Cleared renewal flag for ${record.name}.`
      );
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setUpdatingRenewedId(null);
    }
  }

  const tabs: Array<{ key: ModalTab; label: string; count: number; badgeClass: string }> = [
    {
      key: 'due',
      label: 'Due (0–15 Days)',
      count: summary.due.length,
      badgeClass:
        summary.due.length > 0
          ? 'bg-[#DC2626] text-white'
          : 'bg-[#E2E8F0] text-[#475569]',
    },
    {
      key: 'upcoming',
      label: 'Upcoming (16–45 Days)',
      count: summary.upcoming.length,
      badgeClass: 'bg-[#FEF3C7] text-[#92400E]',
    },
    {
      key: 'sent',
      label: 'Sent Once',
      count: summary.sent.length,
      badgeClass: 'bg-[#DCFCE7] text-[#166534]',
    },
    {
      key: 'passed',
      label: 'Passed (Skipped)',
      count: summary.passed.length,
      badgeClass: 'bg-[#F1F5F9] text-[#475569]',
    },
    {
      key: 'renewed',
      label: 'Renewed',
      count: summary.renewed.length,
      badgeClass: 'bg-[#EFF6FF] text-[#1D4ED8]',
    },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="bg-white border border-[#E3E3E3] rounded-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 bg-[#1E1E22] text-white flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#FF6900] text-[#18181B] flex items-center justify-center shrink-0">
              <Mail className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-base font-bold truncate">
                SRACO &amp; MAWRD — 15-Day Probation Alerts &amp; Email Drafts
              </h3>
              <p className="text-xs text-zinc-300 truncate">
                Tracking {summary.totalTrackedAgents} employees · 3-month probation · Sends once at 0–15 days left · Expired &amp; renewed skipped
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close probation reminders"
            className="p-1.5 text-zinc-400 hover:text-white rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Baseline Notice */}
        {isBaseline && (
          <div className="px-6 py-2.5 bg-[#FFF4ED] border-b border-[#FFD2B3] text-xs text-[#9A3412] flex items-center gap-2 shrink-0">
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#C84D00]" />
            <span>
              Viewing Baseline Preview. You can draft and download emails now; click{' '}
              <strong>Save Employees to Cloud</strong> in Master HR Record to save <strong>15-Day Sent</strong> and <strong>Renewed</strong> stamps permanently.
            </span>
          </div>
        )}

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
          {tab === 'due' && (
            <>
              {summary.due.length === 0 ? (
                <div className="bg-white border border-[#E3E3E3] rounded-xl p-10 text-center space-y-2">
                  <CheckCircle2 className="w-9 h-9 text-emerald-600 mx-auto" />
                  <p className="font-display text-sm font-bold text-[#111111]">
                    All Clear — No Pending 15-Day Probation Alerts Today
                  </p>
                  <p className="text-xs text-[#64748B] max-w-md mx-auto">
                    Every eligible SRACO &amp; MAWRD employee within 0–15 days of completing 3 months has already been notified or renewed. Check <strong>Upcoming (16–45 Days)</strong> to preview who is next.
                  </p>
                </div>
              ) : (
                <>
                  {/* Department Selector */}
                  <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#111111]">
                        Select Department Draft
                      </span>
                      {msConfigured && (
                        <div className="flex items-center gap-2">
                          {msConnected ? (
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md">
                              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                              Outlook 365 Connected: {msSenderEmail}
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleConnectOutlook()}
                              className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#BFDBFE] px-2.5 py-1 rounded-md cursor-pointer"
                            >
                              <Mail className="w-3.5 h-3.5" />
                              Connect Outlook 365 for Direct Send
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {dueByDept.map(([dept, rows]) => {
                        const active = selectedDeptKey === dept;
                        return (
                          <button
                            key={dept}
                            type="button"
                            onClick={() => setSelectedDeptKey(dept)}
                            className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#1E1E22] text-white border-[#1E1E22]'
                                : 'bg-[#F8FAFC] text-[#334155] border-[#E2E8F0] hover:border-[#FF6900]'
                            }`}
                          >
                            <span>{dept}</span>
                            <span
                              className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                                active
                                  ? 'bg-[#FF6900] text-[#18181B]'
                                  : 'bg-[#FEE2E2] text-[#B91C1C]'
                              }`}
                            >
                              {rows.length}
                            </span>
                          </button>
                        );
                      })}
                      {dueByDept.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setSelectedDeptKey('ALL')}
                          className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                            selectedDeptKey === 'ALL'
                              ? 'bg-[#1E1E22] text-white border-[#1E1E22]'
                              : 'bg-[#FFF4ED] text-[#C84D00] border-[#FFD2B3] hover:bg-[#FFE6D5]'
                          }`}
                        >
                          <span>All Combined</span>
                          <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-white text-[#C84D00]">
                            {summary.due.length}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Recipients & Subject Editor */}
                  <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                          To <span className="text-[#DC2626]">*</span>
                        </label>
                        <RecipientDirectoryInput
                          value={toAddr}
                          onChange={setToAddr}
                          contacts={directoryContactOptions}
                          preferredDepartments={[
                            ...(selectedDeptKey !== 'ALL' ? [selectedDeptKey] : []),
                            'Recruitment',
                            'HR',
                          ]}
                          placeholder="manager@applus.com; type name to add dept members"
                          className="w-full px-3 py-1.5 text-xs font-mono bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                        />
                        <p className="mt-1 text-[10px] text-[#64748B]">
                          Tip: Add <code className="font-mono font-bold text-[#111111]">;</code> and type a name or department to insert team members.
                        </p>
                      </div>
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label className="block text-[11px] font-semibold text-[#334155]">
                            CC (Global HR + Department Team)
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
                            ...(selectedDeptKey !== 'ALL' ? [selectedDeptKey] : []),
                            'Recruitment',
                            'HR',
                          ]}
                          placeholder="ali.alzaki@applus.com; type name to add dept members"
                          className="w-full px-3 py-1.5 text-xs font-mono bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                        />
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

                  {/* Email Body & Employee Table Preview */}
                  <div className="bg-white border border-[#E3E3E3] rounded-xl p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F1F5F9] pb-2.5">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
                        Email Preview ({activeItems.length} Employee{activeItems.length === 1 ? '' : 's'})
                      </span>
                      <span className="text-[11px] text-[#64748B]">
                        Best option: <strong>Outlook Draft (.eml)</strong> keeps To, CC, Subject &amp; this exact blue table automatically.
                      </span>
                    </div>

                    <div className="text-xs text-[#333333] space-y-2 leading-relaxed">
                      <p>
                        Dear{' '}
                        <strong>
                          {selectedDeptKey === 'ALL'
                            ? 'Department Managers'
                            : `${selectedDeptKey} Manager`}
                        </strong>
                        ,
                      </p>
                      <p>
                        Please be advised that the probationary period for the employee(s) listed in the table below will be ending within the days{' '}
                        <strong className="text-[#FF6900]">indicated</strong>.
                      </p>
                      <p>
                        Kindly inform HR (<strong>Hussain AlMusalli</strong>) whether you wish to confirm the employee(s) for continued employment upon successful completion of the probation period or if you do not intend to proceed with his/their employment after the probation period ends.
                      </p>
                    </div>

                    <div className="overflow-x-auto border border-[#CBD5E1] rounded-lg">
                      <table className="w-full text-[11px] border-collapse">
                        <thead>
                          <tr className="bg-[#1F4E79] text-white">
                            <th className="px-2.5 py-2 text-left whitespace-nowrap">Sr.</th>
                            <th className="px-2.5 py-2 text-left whitespace-nowrap">Employee Name</th>
                            <th className="px-2.5 py-2 text-left whitespace-nowrap">Department</th>
                            <th className="px-2.5 py-2 text-left whitespace-nowrap">Position</th>
                            <th className="px-2.5 py-2 text-left whitespace-nowrap">Badge No.</th>
                            <th className="px-2.5 py-2 text-left whitespace-nowrap">Location</th>
                            <th className="px-2.5 py-2 text-left whitespace-nowrap">DOJ</th>
                            <th className="px-2.5 py-2 text-left whitespace-nowrap">Probation End</th>
                            <th className="px-2.5 py-2 text-left whitespace-nowrap">Nationality</th>
                            <th className="px-2.5 py-2 text-left whitespace-nowrap">Agent</th>
                            <th className="px-2.5 py-2 text-center whitespace-nowrap">Days Left</th>
                            <th className="px-2.5 py-2 text-center whitespace-nowrap">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E8F0]">
                          {activeItems.map((item, idx) => (
                            <tr key={item.record.id} className="hover:bg-[#F8FAFC]">
                              <td className="px-2.5 py-2 font-mono">{idx + 1}</td>
                              <td className="px-2.5 py-2 font-semibold text-[#111111] whitespace-nowrap">
                                {item.record.name}
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap">{item.normalizedDept}</td>
                              <td className="px-2.5 py-2 whitespace-nowrap">{item.record.position || '—'}</td>
                              <td className="px-2.5 py-2 font-mono whitespace-nowrap">
                                {item.record.badgeNo || '—'}
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap">{item.record.location || '—'}</td>
                              <td className="px-2.5 py-2 font-mono whitespace-nowrap">{item.dojFormatted}</td>
                              <td className="px-2.5 py-2 font-mono whitespace-nowrap">
                                {item.probationEndFormatted}
                              </td>
                              <td className="px-2.5 py-2 whitespace-nowrap">
                                {item.record.nationality || '—'}
                              </td>
                              <td className="px-2.5 py-2 font-semibold whitespace-nowrap">
                                {item.normalizedAgent}
                              </td>
                              <td className="px-2.5 py-2 font-mono font-bold text-center text-[#EA580C]">
                                {item.daysLeft}
                              </td>
                              <td className="px-2.5 py-2 text-center whitespace-nowrap">
                                <button
                                  type="button"
                                  disabled={updatingRenewedId === item.record.id}
                                  onClick={() => void handleToggleRenewed(item.record, true)}
                                  className="px-2 py-0.5 text-[10px] font-semibold bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] border border-[#BFDBFE] rounded cursor-pointer disabled:opacity-50"
                                  title="Mark employee as Renewed / Confirmed so no email is needed"
                                >
                                  {updatingRenewedId === item.record.id ? '...' : 'Mark Renewed'}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {actionFeedback && (
                      <div className="px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900 font-medium flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>{actionFeedback}</span>
                      </div>
                    )}

                    {/* Action Buttons — single centered row matching Request Form style */}
                    <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        disabled={!hasValidTo}
                        onClick={handleDownloadEml}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 text-[#18181B] rounded-lg cursor-pointer whitespace-nowrap shadow-xs"
                        title="Recommended: Downloads draft with To, CC, Subject & exact blue HTML table"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Outlook Draft (.eml)
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleCopyEmailText()}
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
                            notify('error', 'Please enter a valid recipient email in To.');
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] text-[#1E1E22] rounded-lg whitespace-nowrap ${
                          !hasValidTo ? 'opacity-50 pointer-events-none' : ''
                        }`}
                        title="Opens default mail app with To, CC, Subject & plain text"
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
                            notify('error', 'Please enter a valid recipient email in To.');
                            return;
                          }
                          setActionFeedback(
                            'Opened Outlook Web with To, Subject & plain text (Microsoft ignores CC and HTML tables in web links). Click Copy CC List or use Outlook Draft (.eml) for the full table and CC.'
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
                          onClick={() => void handleGraphAction(true)}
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

                    <p className="text-[11px] text-center text-[#64748B]">
                      Note: Microsoft&apos;s Outlook Web link only accepts <strong>To</strong>, <strong>Subject</strong>, and plain text (it blocks <strong>CC</strong> and HTML tables). Use <strong>Outlook Draft (.eml)</strong> for everything pre-filled automatically.
                    </p>
                  </div>
                </>
              )}
            </>
          )}

          {tab === 'upcoming' && (
            <StatusListTable
              items={summary.upcoming}
              emptyText="No SRACO or MAWRD employees are between 16 and 45 days remaining."
              mode="upcoming"
              updatingRenewedId={updatingRenewedId}
              onToggleRenewed={(rec, val) => void handleToggleRenewed(rec, val)}
            />
          )}

          {tab === 'sent' && (
            <StatusListTable
              items={summary.sent}
              emptyText="No 15-day probation alerts have been stamped as Sent yet."
              mode="sent"
              updatingRenewedId={updatingRenewedId}
              onToggleRenewed={(rec, val) => void handleToggleRenewed(rec, val)}
            />
          )}

          {tab === 'passed' && (
            <StatusListTable
              items={summary.passed}
              emptyText="No recently passed (last 45 days) SRACO or MAWRD probation records."
              mode="passed"
              updatingRenewedId={updatingRenewedId}
              onToggleRenewed={(rec, val) => void handleToggleRenewed(rec, val)}
            />
          )}

          {tab === 'renewed' && (
            <StatusListTable
              items={summary.renewed}
              emptyText="No SRACO or MAWRD employees are marked Renewed yet."
              mode="renewed"
              updatingRenewedId={updatingRenewedId}
              onToggleRenewed={(rec, val) => void handleToggleRenewed(rec, val)}
            />
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-white border-t border-[#E3E3E3] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-[11px] text-[#64748B]">
            <Clock className="w-3.5 h-3.5 text-[#FF6900] shrink-0" />
            <span>
              Send-once tracking ready for automated daily sending later.
            </span>
          </div>

          <div className="flex items-center gap-2">
            {tab === 'due' && activeItems.length > 0 && (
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
                Mark {activeItems.length} as Sent (15-Day Stamp)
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

function StatusListTable({
  items,
  emptyText,
  mode,
  updatingRenewedId,
  onToggleRenewed,
}: {
  items: ProbationAlertItem[];
  emptyText: string;
  mode: 'upcoming' | 'sent' | 'passed' | 'renewed';
  updatingRenewedId: string | null;
  onToggleRenewed: (record: MasterHREmployeeRecord, markRenewed: boolean) => void;
}) {
  if (items.length === 0) {
    return (
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-10 text-center text-xs text-[#64748B]">
        {emptyText}
      </div>
    );
  }

  return (
    <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-[#1E1E22] text-white text-[11px] uppercase tracking-wider">
              <th className="px-3.5 py-2.5 text-left">Employee Name</th>
              <th className="px-3.5 py-2.5 text-left">Department</th>
              <th className="px-3.5 py-2.5 text-left">Position</th>
              <th className="px-3.5 py-2.5 text-left">Agent</th>
              <th className="px-3.5 py-2.5 text-left">DOJ</th>
              <th className="px-3.5 py-2.5 text-left">Probation End</th>
              <th className="px-3.5 py-2.5 text-center">
                {mode === 'sent' ? 'Sent Timestamp' : mode === 'renewed' ? 'Status' : 'Days Left'}
              </th>
              <th className="px-3.5 py-2.5 text-center">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0]">
            {items.map((item) => {
              const isBusy = updatingRenewedId === item.record.id;
              return (
                <tr key={item.record.id} className="hover:bg-[#F8FAFC]">
                  <td className="px-3.5 py-2.5 font-semibold text-[#111111] whitespace-nowrap">
                    {item.record.name}
                    {item.record.badgeNo && (
                      <span className="ml-2 font-mono text-[10px] font-normal text-[#64748B]">
                        #{item.record.badgeNo}
                      </span>
                    )}
                  </td>
                  <td className="px-3.5 py-2.5 whitespace-nowrap">{item.normalizedDept}</td>
                  <td className="px-3.5 py-2.5 whitespace-nowrap">{item.record.position || '—'}</td>
                  <td className="px-3.5 py-2.5 font-semibold whitespace-nowrap">{item.normalizedAgent}</td>
                  <td className="px-3.5 py-2.5 font-mono whitespace-nowrap">{item.dojFormatted}</td>
                  <td className="px-3.5 py-2.5 font-mono whitespace-nowrap">
                    {item.probationEndFormatted}
                  </td>
                  <td className="px-3.5 py-2.5 text-center whitespace-nowrap">
                    {mode === 'sent' ? (
                      <span className="font-mono text-[11px] text-emerald-700 font-semibold">
                        {formatSentTimestamp(item.record.probation15DaySentAt || '')}
                      </span>
                    ) : mode === 'renewed' ? (
                      <span className="text-[11px] font-semibold text-[#1D4ED8]">
                        {item.record.probationRenewed}
                      </span>
                    ) : mode === 'passed' ? (
                      <span className="font-mono text-[11px] text-[#64748B]">
                        Passed ({Math.abs(item.daysLeft)}d ago · skipped)
                      </span>
                    ) : (
                      <span className="font-mono text-[11px] font-bold text-[#B45309]">
                        {item.daysLeft}d
                      </span>
                    )}
                  </td>
                  <td className="px-3.5 py-2.5 text-center whitespace-nowrap">
                    {mode === 'renewed' ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onToggleRenewed(item.record, false)}
                        className="px-2 py-0.5 text-[10px] font-semibold text-[#64748B] hover:text-[#111111] bg-[#F1F5F9] border border-[#E2E8F0] rounded cursor-pointer disabled:opacity-50"
                      >
                        {isBusy ? '...' : 'Clear'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onToggleRenewed(item.record, true)}
                        className="px-2 py-0.5 text-[10px] font-semibold text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#BFDBFE] rounded cursor-pointer disabled:opacity-50"
                      >
                        {isBusy ? '...' : 'Mark Renewed'}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
