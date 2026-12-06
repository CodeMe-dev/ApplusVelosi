import { useEffect, useState, type FormEvent } from 'react';
import { Calendar, MapPin, Search } from 'lucide-react';
import { formatDateTime, formatShortDate, trackApplicationStatus } from '../lib/api';
import type { ApplicationStage, TrackedApplication } from '../types/recruitment';

interface ApplicationTrackerProps {
  prefillCode?: string;
  prefillEmail?: string;
}

const PROGRESS_STEPS: ApplicationStage[] = [
  'Applied',
  'Screening',
  'Technical Interview',
  'Final Review',
  'Offer',
];

function getStepIndex(stage: ApplicationStage): number {
  if (stage === 'Hired') return PROGRESS_STEPS.length - 1;
  const idx = PROGRESS_STEPS.indexOf(stage);
  return idx >= 0 ? idx : 0;
}

export function ApplicationTracker({ prefillCode, prefillEmail }: ApplicationTrackerProps) {
  const [referenceCode, setReferenceCode] = useState(prefillCode || '');
  const [email, setEmail] = useState(prefillEmail || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TrackedApplication | null>(null);

  useEffect(() => {
    if (prefillCode && prefillEmail) {
      setReferenceCode(prefillCode);
      setEmail(prefillEmail);
      void lookup(prefillCode, prefillEmail);
    }
  }, [prefillCode, prefillEmail]);

  async function lookup(code: string, mail: string) {
    setError(null);
    setLoading(true);
    try {
      const data = await trackApplicationStatus(code, mail);
      setResult(data.application);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : 'Unable to retrieve application status.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void lookup(referenceCode, email);
  }

  const activeIdx = result ? getStepIndex(result.stage) : 0;
  const isRejected = result?.stage === 'Rejected';

  return (
    <section id="track" className="py-20 border-t border-[#E2E6EC] bg-white">
      <div className="max-w-[1280px] mx-auto px-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Left Explanation & Form */}
          <div className="lg:col-span-5">
            <p className="text-xs font-semibold text-[#FF6900]">Candidate Self-Service</p>
            <h2 className="font-display text-3xl font-bold tracking-tight text-[#111315] mt-2 [text-wrap:balance]">
              Track your application status
            </h2>
            <p className="text-sm text-[#4A5360] mt-3 leading-relaxed">
              Enter the reference code issued when you applied along with your registered email
              address to view real-time hiring progress and scheduled interviews.
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="track-code"
                  className="block text-xs font-semibold text-[#111315] mb-1.5"
                >
                  Reference Code
                </label>
                <input
                  id="track-code"
                  type="text"
                  required
                  value={referenceCode}
                  onChange={(e) => setReferenceCode(e.target.value.toUpperCase())}
                  placeholder="APP-2026-1042"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#F7F8FA] border border-[#D4DAE3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                />
              </div>
              <div>
                <label
                  htmlFor="track-email"
                  className="block text-xs font-semibold text-[#111315] mb-1.5"
                >
                  Registered Email
                </label>
                <input
                  id="track-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="candidate@example.com"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F7F8FA] border border-[#D4DAE3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                />
              </div>

              {error && (
                <p role="alert" className="text-sm text-[#B91C1C]">
                  {error}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#111315] hover:bg-[#242930] disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Search className="w-4 h-4" />
                  {loading ? 'Checking...' : 'Check Status'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReferenceCode('APP-2026-1042');
                    setEmail('hendrik.vdberg@example.com');
                    void lookup('APP-2026-1042', 'hendrik.vdberg@example.com');
                  }}
                  className="text-xs font-medium text-[#5B6472] hover:text-[#111315] underline underline-offset-4 cursor-pointer"
                >
                  Try sample record (APP-2026-1042)
                </button>
              </div>
            </form>
          </div>

          {/* Right Status Display */}
          <div className="lg:col-span-7">
            {result ? (
              <div className="p-6 sm:p-8 bg-[#F7F8FA] border border-[#E2E6EC] rounded-xl">
                <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#E2E6EC]">
                  <div>
                    <p className="font-mono text-xs text-[#5B6472] tabular-nums">
                      {result.referenceCode} · {result.jobRequisitionCode} · {result.jobDivision}
                    </p>
                    <h3 className="font-display text-xl font-bold text-[#111315] mt-1">
                      {result.jobTitle}
                    </h3>
                    <p className="text-sm text-[#4A5360] mt-1">
                      Applicant: {result.fullName} · {result.jobLocation}
                    </p>
                  </div>
                  <div className="text-left sm:text-right">
                    <p className="text-xs text-[#5B6472]">Current Stage</p>
                    <p
                      className={`font-display text-base font-bold mt-0.5 ${
                        isRejected
                          ? 'text-[#B91C1C]'
                          : result.stage === 'Hired' || result.stage === 'Offer'
                            ? 'text-[#15803D]'
                            : 'text-[#FF6900]'
                      }`}
                    >
                      {result.stage}
                    </p>
                  </div>
                </div>

                {/* Progress Steps */}
                {!isRejected && (
                  <div className="py-6 border-b border-[#E2E6EC]">
                    <div className="grid grid-cols-5 gap-2">
                      {PROGRESS_STEPS.map((step, idx) => {
                        const completed = idx <= activeIdx;
                        const label =
                          idx === PROGRESS_STEPS.length - 1 && result.stage === 'Hired'
                            ? 'Hired'
                            : step;
                        return (
                          <div key={step} className="space-y-2">
                            <div
                              className={`h-1.5 rounded-full transition-colors ${
                                completed ? 'bg-[#FF6900]' : 'bg-[#D8DEE8]'
                              }`}
                            />
                            <p
                              className={`text-xs leading-tight ${
                                completed
                                  ? 'font-semibold text-[#111315]'
                                  : 'text-[#6B7482]'
                              }`}
                            >
                              {label}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Interview Details if Scheduled */}
                {result.interviewDate && (
                  <div className="py-5 border-b border-[#E2E6EC] grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="flex items-start gap-2.5">
                      <Calendar className="w-4 h-4 text-[#FF6900] mt-0.5 shrink-0" />
                      <div>
                        <p className="text-xs font-semibold text-[#111315]">Scheduled Interview</p>
                        <p className="text-sm text-[#3A424D] mt-0.5 tabular-nums">
                          {formatDateTime(result.interviewDate)}
                        </p>
                      </div>
                    </div>
                    {result.interviewLocation && (
                      <div className="flex items-start gap-2.5">
                        <MapPin className="w-4 h-4 text-[#FF6900] mt-0.5 shrink-0" />
                        <div>
                          <p className="text-xs font-semibold text-[#111315]">Location / Link</p>
                          <p className="text-sm text-[#3A424D] mt-0.5">
                            {result.interviewLocation}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Message from Recruiting Team */}
                <div className="pt-5">
                  <p className="text-xs font-semibold text-[#111315]">
                    Update from Talent Acquisition
                  </p>
                  <p className="text-sm text-[#3A424D] mt-1.5 leading-relaxed">
                    {result.candidateMessage ||
                      'Your application is active in our hiring review process.'}
                  </p>
                  <p className="text-xs text-[#6B7482] mt-4 tabular-nums">
                    Submitted {formatShortDate(result.submittedAt)} · Last updated{' '}
                    {formatShortDate(result.updatedAt)}
                  </p>
                </div>
              </div>
            ) : (
              <div className="p-8 bg-[#F7F8FA] border border-[#E2E6EC] rounded-xl h-full flex flex-col justify-center">
                <p className="font-display text-base font-bold text-[#111315]">
                  Transparent, direct hiring milestones
                </p>
                <p className="text-sm text-[#4A5360] mt-2 leading-relaxed">
                  Every submitted application receives a unique local tracking reference. Whenever
                  an Applus+ recruiter updates your stage or schedules a technical panel interview,
                  changes appear here immediately.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 mt-6 pt-6 border-t border-[#E2E6EC]">
                  <div>
                    <p className="font-mono text-xs text-[#FF6900]">01</p>
                    <p className="text-sm font-semibold text-[#111315] mt-1">Initial Screening</p>
                    <p className="text-xs text-[#5B6472] mt-1">
                      Credentials and safety certifications reviewed by regional HR.
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-xs text-[#FF6900]">02</p>
                    <p className="text-sm font-semibold text-[#111315] mt-1">Technical Panel</p>
                    <p className="text-xs text-[#5B6472] mt-1">
                      Structured assessment with division engineering or laboratory leads.
                    </p>
                  </div>
                  <div>
                    <p className="font-mono text-xs text-[#FF6900]">03</p>
                    <p className="text-sm font-semibold text-[#111315] mt-1">Offer & Onboarding</p>
                    <p className="text-xs text-[#5B6472] mt-1">
                      Formal contract alignment and Applus+ safety induction planning.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
