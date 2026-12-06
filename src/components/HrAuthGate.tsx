import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Lock, ShieldCheck } from 'lucide-react';
import { fetchAuthStatus, loginHrAdmin, setupHrAdmin } from '../lib/api';
import type { AuthStatus, HrUser } from '../types/recruitment';

interface HrAuthGateProps {
  onAuthenticated: (token: string, user: HrUser) => void;
  onBackToCareers: () => void;
}

export function HrAuthGate({ onAuthenticated, onBackToCareers }: HrAuthGateProps) {
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchAuthStatus()
      .then((res) => {
        if (!active) return;
        setStatus(res);
        if (res.adminEmailHint) {
          setEmail(res.adminEmailHint);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to reach recruitment server.');
      })
      .finally(() => {
        if (active) setLoadingStatus(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (status?.mode === 'needs_setup') {
      if (password.length < 8) {
        setError('Please choose a password with at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await setupHrAdmin({
          name: name.trim(),
          email: email.trim(),
          password,
        });
        onAuthenticated(res.token, res.user);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to initialize HR administrator.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      const res = await loginHrAdmin({
        email: status?.mode === 'claimed' ? email.trim() : undefined,
        password,
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F8FA] flex flex-col">
      <header className="bg-white border-b border-[#E2E6EC]">
        <div className="max-w-[1280px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <span className="font-display text-lg font-extrabold tracking-tight text-[#111315] whitespace-nowrap shrink-0">
            Applus<span className="text-[#FF6900]">+</span> Recruitment
          </span>
          <button
            type="button"
            onClick={onBackToCareers}
            className="inline-flex items-center gap-2 text-sm font-medium text-[#3A424D] hover:text-[#111315] cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Careers Site
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-[#E2E6EC] rounded-xl p-8">
          {loadingStatus ? (
            <div className="space-y-4">
              <div className="h-5 w-36 bg-[#F1F3F6] rounded animate-pulse" />
              <div className="h-8 w-64 bg-[#F1F3F6] rounded animate-pulse" />
              <div className="h-24 bg-[#F1F3F6] rounded animate-pulse" />
            </div>
          ) : status?.mode === 'needs_setup' ? (
            <>
              <div className="flex items-center gap-2 text-xs font-semibold text-[#FF6900]">
                <ShieldCheck className="w-4 h-4" />
                First-Run Local Setup
              </div>
              <h1 className="font-display text-2xl font-bold text-[#111315] mt-2">
                Claim HR Administrator Access
              </h1>
              <p className="text-sm text-[#4A5360] mt-2 leading-relaxed">
                Create the initial Talent Acquisition administrator account for this locally hosted
                Recruitment System. Your password is salted and hashed in the local SQLite database.
              </p>

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                {error && (
                  <div
                    role="alert"
                    className="p-3 text-sm text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-lg"
                  >
                    {error}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="setup-name"
                    className="block text-xs font-semibold text-[#111315] mb-1.5"
                  >
                    Full Name
                  </label>
                  <input
                    id="setup-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Maria Torres"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F7F8FA] border border-[#D4DAE3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="setup-email"
                    className="block text-xs font-semibold text-[#111315] mb-1.5"
                  >
                    Work Email
                  </label>
                  <input
                    id="setup-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="hr.admin@applus.com"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F7F8FA] border border-[#D4DAE3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="setup-password"
                    className="block text-xs font-semibold text-[#111315] mb-1.5"
                  >
                    Administrator Password (min 8 characters)
                  </label>
                  <input
                    id="setup-password"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F7F8FA] border border-[#D4DAE3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="setup-confirm"
                    className="block text-xs font-semibold text-[#111315] mb-1.5"
                  >
                    Confirm Password
                  </label>
                  <input
                    id="setup-confirm"
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F7F8FA] border border-[#D4DAE3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#FF6900] hover:bg-[#DC5500] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                >
                  {submitting ? 'Creating Account...' : 'Create HR Admin & Open Dashboard'}
                </button>
              </form>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 text-xs font-semibold text-[#FF6900]">
                <Lock className="w-4 h-4" />
                Restricted HR Access
              </div>
              <h1 className="font-display text-2xl font-bold text-[#111315] mt-2">
                HR Recruitment Portal
              </h1>
              <p className="text-sm text-[#4A5360] mt-2 leading-relaxed">
                {status?.mode === 'env_passcode'
                  ? 'Sign in with the server-configured HR administrator passcode to manage job requisitions and candidate evaluations.'
                  : 'Sign in with your local HR administrator credentials to manage requisitions, review applicants, and schedule interviews.'}
              </p>

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                {error && (
                  <div
                    role="alert"
                    className="p-3 text-sm text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-lg"
                  >
                    {error}
                  </div>
                )}

                {status?.mode === 'claimed' && (
                  <div>
                    <label
                      htmlFor="login-email"
                      className="block text-xs font-semibold text-[#111315] mb-1.5"
                    >
                      HR Email Address
                    </label>
                    <input
                      id="login-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm bg-[#F7F8FA] border border-[#D4DAE3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-semibold text-[#111315] mb-1.5"
                  >
                    {status?.mode === 'env_passcode' ? 'HR Passcode' : 'Password'}
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F7F8FA] border border-[#D4DAE3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#111315] hover:bg-[#242930] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                >
                  {submitting ? 'Signing In...' : 'Sign In to HR Dashboard'}
                </button>
              </form>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
