import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Lock,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import { ApplusLogo } from './components/ApplusLogo';
import {
  getAllowedModulesForProfile,
  isDepartmentOnlyUserProfile,
} from './config/departmentModules';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppDataProvider, useAppData } from './context/AppDataContext';
import { BOOTSTRAP_SUPER_ADMIN_EMAIL } from './firebase';
import type {
  CandidateBaseFields,
  CandidateModalTabKey,
  ModuleKey,
} from './types/mobilization';

const AppShell = lazy(() =>
  import('./components/AppShell').then((m) => ({ default: m.AppShell }))
);

const ActivityLogsModule = lazy(() =>
  import('./components/ActivityLogsModule').then((m) => ({ default: m.ActivityLogsModule }))
);
const CandidateApplicationPortal = lazy(() =>
  import('./components/CandidateApplicationPortal').then((m) => ({
    default: m.CandidateApplicationPortal,
  }))
);
const CandidateInterviewModule = lazy(() =>
  import('./components/CandidateInterviewModule').then((m) => ({
    default: m.CandidateInterviewModule,
  }))
);
const ClosedApplicantModule = lazy(() =>
  import('./components/ClosedApplicantModule').then((m) => ({ default: m.ClosedApplicantModule }))
);
const CriticalPositionModule = lazy(() =>
  import('./components/CriticalPositionModule').then((m) => ({ default: m.CriticalPositionModule }))
);
const CVTrackerModule = lazy(() =>
  import('./components/CVTrackerModule').then((m) => ({ default: m.CVTrackerModule }))
);
const DashboardModule = lazy(() =>
  import('./components/DashboardModule').then((m) => ({ default: m.DashboardModule }))
);
const DepartmentDashboardModule = lazy(() =>
  import('./components/DepartmentDashboardModule').then((m) => ({
    default: m.DepartmentDashboardModule,
  }))
);
const DepartmentDirectoryModule = lazy(() =>
  import('./components/DepartmentDirectoryModule').then((m) => ({
    default: m.DepartmentDirectoryModule,
  }))
);
const EmployeeRequestPortal = lazy(() =>
  import('./components/EmployeeRequestPortal').then((m) => ({ default: m.EmployeeRequestPortal }))
);
const ExcelImportModal = lazy(() =>
  import('./components/ExcelImportModal').then((m) => ({ default: m.ExcelImportModal }))
);
const ManpowerRequestModule = lazy(() =>
  import('./components/ManpowerRequestModule').then((m) => ({ default: m.ManpowerRequestModule }))
);
const MasterDataModule = lazy(() =>
  import('./components/MasterDataModule').then((m) => ({ default: m.MasterDataModule }))
);
const MasterHRRecordModule = lazy(() =>
  import('./components/MasterHRRecordModule').then((m) => ({ default: m.MasterHRRecordModule }))
);
const NewlyJoinedModule = lazy(() =>
  import('./components/NewlyJoinedModule').then((m) => ({ default: m.NewlyJoinedModule }))
);
const PdfToolsModule = lazy(() =>
  import('./components/PdfToolsModule').then((m) => ({ default: m.PdfToolsModule }))
);
const RecruitmentPlanModule = lazy(() =>
  import('./components/RecruitmentPlanModule').then((m) => ({ default: m.RecruitmentPlanModule }))
);
const ReportsModule = lazy(() =>
  import('./components/ReportsModule').then((m) => ({ default: m.ReportsModule }))
);
const RequestFormModule = lazy(() =>
  import('./components/RequestFormModule').then((m) => ({ default: m.RequestFormModule }))
);
const SampleTablesModule = lazy(() =>
  import('./components/SampleTablesModule').then((m) => ({ default: m.SampleTablesModule }))
);
const SettingsModule = lazy(() =>
  import('./components/SettingsModule').then((m) => ({ default: m.SettingsModule }))
);
const UnderprocessModule = lazy(() =>
  import('./components/UnderprocessModule').then((m) => ({ default: m.UnderprocessModule }))
);
const UserManagementModule = lazy(() =>
  import('./components/UserManagementModule').then((m) => ({ default: m.UserManagementModule }))
);

function ModuleLoadFallback({ label = 'Loading workspace...' }: { label?: string }) {
  return (
    <div className="min-h-[260px] flex items-center justify-center p-8">
      <div className="bg-white border border-[#E3E3E3] rounded-xl px-6 py-5 flex items-center gap-3 shadow-xs">
        <div className="w-5 h-5 border-2 border-[#FF6900] border-t-transparent rounded-full animate-spin shrink-0" />
        <span className="text-xs font-semibold text-[#323233]">{label}</span>
      </div>
    </div>
  );
}

function AuthenticatedWorkspace() {
  const {
    loginRequired,
    authReady,
    firebaseUser,
    profile,
    settings,
    connectionError,
    signInWithGoogle,
    signOutUser,
    activateModuleData,
    exitPublicApplyPortal,
  } = useAppData();

  const [activeModule, setActiveModule] = useState<ModuleKey>('dashboard');
  const isDepartmentOnlyUser = isDepartmentOnlyUserProfile(profile);

  useEffect(() => {
    const allowed = getAllowedModulesForProfile(profile, settings.navAccessJson);
    if (allowed.length > 0 && !allowed.includes(activeModule)) {
      setActiveModule(allowed.includes('dashboard') ? 'dashboard' : allowed[0]);
    }
  }, [profile, settings.navAccessJson, activeModule]);
  const [standaloneRequestPortal, setStandaloneRequestPortal] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('portal') === 'request';
  });
  const [standaloneApplyPortal, setStandaloneApplyPortal] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('portal') === 'apply' || params.get('apply') === '1';
  });

  useEffect(() => {
    if (standaloneApplyPortal) return;
    activateModuleData(standaloneRequestPortal ? 'request_forms' : activeModule);
  }, [activeModule, standaloneRequestPortal, standaloneApplyPortal, activateModuleData]);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [selectedJumpOptions, setSelectedJumpOptions] = useState<{
    tab?: CandidateModalTabKey;
    highlightFields?: Array<keyof CandidateBaseFields>;
  } | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const handleQuickSelect = useCallback(
    (
      mod: ModuleKey,
      id: string,
      options?: {
        tab?: CandidateModalTabKey;
        highlightFields?: Array<keyof CandidateBaseFields>;
      }
    ) => {
      setActiveModule(mod);
      setSelectedRecordId(id);
      setSelectedJumpOptions(options ?? null);
    },
    []
  );

  const clearSelection = useCallback(() => {
    setSelectedRecordId(null);
    setSelectedJumpOptions(null);
  }, []);

  async function handleGoogleSignIn() {
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } finally {
      setSigningIn(false);
    }
  }

  // 1. Initial Auth Hydration
  if (loginRequired && !authReady) {
    return (
      <div className="min-h-screen bg-[#F6F6F6] flex items-center justify-center p-6">
        <div className="bg-white border border-[#E3E3E3] rounded-xl px-8 py-7 text-center max-w-sm w-full">
          <div className="w-8 h-8 border-2 border-[#FF6900] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="mt-4 font-display text-sm font-bold text-[#111111]">
            Initializing Recruitment & Mobilization System
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            Verifying authentication session and Cloud Firestore connection...
          </p>
        </div>
      </div>
    );
  }

  // 2. Unauthenticated Corporate Sign-In Screen (only when loginRequired is enabled)
  if (loginRequired && !firebaseUser) {
    return (
      <div className="min-h-screen bg-[#F6F6F6] flex flex-col lg:flex-row">
        {/* Left Charcoal Corporate Panel */}
        <div className="lg:w-[44%] bg-[#1E1E22] text-white p-8 sm:p-12 flex flex-col justify-between border-r border-[#323233]">
          <div>
            <div className="flex items-center gap-3">
              <ApplusLogo variant="dark" className="h-8 w-auto" />
              <span className="font-display text-sm font-semibold tracking-wide text-zinc-300 border-l border-white/20 pl-3">
                Velosi
              </span>
            </div>
            <h1 className="mt-6 font-display text-3xl sm:text-4xl font-bold tracking-tight leading-tight">
              Recruitment & Mobilization Management System
            </h1>
            <p className="mt-4 text-sm text-zinc-300 leading-relaxed max-w-md">
              Centralized multi-user platform for managing Underprocess candidate pipelines,
              controlled Newly Joined transfers, Closed Applicant records, Critical Position
              headcount balances, and Excel workbook migrations.
            </p>
          </div>

          <div className="mt-10 pt-8 border-t border-white/10 space-y-3 text-xs text-zinc-300">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#FF6900] shrink-0 mt-0.5" />
              <span>
                Role-based access control across Super Admin, Administrator, Recruitment Manager,
                Coordinator, Mobilization Officer, and Viewer tiers.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-[#FF6900] shrink-0 mt-0.5" />
              <span>
                All records synchronized in real time via Cloud Firestore with immutable activity
                audit trails.
              </span>
            </div>
          </div>
        </div>

        {/* Right Sign-In Form Card */}
        <div className="flex-1 flex items-center justify-center p-6 sm:p-12">
          <div className="bg-white border border-[#E3E3E3] rounded-2xl p-8 sm:p-10 max-w-md w-full shadow-sm">
            <ApplusLogo variant="light" className="h-6 w-auto mb-5" />
            <p className="text-xs font-semibold uppercase tracking-wider text-[#C84D00]">
              Authorized Personnel Only
            </p>
            <h2 className="mt-1.5 font-display text-2xl font-bold text-[#111111]">
              Sign in to continue
            </h2>
            <p className="mt-2 text-xs text-[#64748B] leading-relaxed">
              Authenticate with your corporate Google account to access live recruitment and
              mobilization workspaces.
            </p>

            {connectionError && (
              <div className="mt-4 p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs text-[#991B1B] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{connectionError}</span>
              </div>
            )}

            <button
              type="button"
              disabled={signingIn}
              onClick={handleGoogleSignIn}
              className="mt-6 w-full flex items-center justify-center gap-3 px-4 py-3 text-sm font-semibold text-white bg-[#2C2C31] hover:bg-[#1E1E22] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A12 12 0 0 0 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.29 14.3a7.21 7.21 0 0 1 0-4.6V6.6H1.29a12 12 0 0 0 0 10.8l4-3.1z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.6l4 3.1c.94-2.84 3.59-4.95 6.71-4.95z"
                />
              </svg>
              {signingIn ? 'Opening Sign-In...' : 'Sign in with Google'}
            </button>

            <div className="mt-6 pt-5 border-t border-[#E2E8F0] text-[11px] text-[#64748B] space-y-1.5">
              <p>
                New accounts are registered with <strong className="text-[#334155]">Pending</strong>{' '}
                status until an Administrator activates your profile and assigns your operational
                role.
              </p>
              <p>
                Initial Super Admin account:{' '}
                <span className="font-mono text-[#0F172A]">{BOOTSTRAP_SUPER_ADMIN_EMAIL}</span>
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 3. Authenticated but Pending Approval or Suspended Gate (only when loginRequired is enabled)
  if (loginRequired && (!profile || profile.status !== 'Active')) {
    const isSuspended = profile?.status === 'Suspended';
    return (
      <div className="min-h-screen bg-[#F6F6F6] flex items-center justify-center p-6">
        <div className="bg-white border border-[#E3E3E3] rounded-2xl p-8 max-w-md w-full text-center shadow-sm">
          <div
            className={`w-12 h-12 rounded-xl mx-auto flex items-center justify-center ${
              isSuspended ? 'bg-[#FEF2F2] text-[#DC2626]' : 'bg-[#FFF4ED] text-[#C84D00]'
            }`}
          >
            {isSuspended ? <Lock className="w-6 h-6" /> : <Clock className="w-6 h-6" />}
          </div>
          <h2 className="mt-4 font-display text-xl font-bold text-[#111111]">
            {isSuspended ? 'Account Suspended' : 'Account Pending Approval'}
          </h2>
          <p className="mt-2 text-xs text-[#646469] leading-relaxed">
            {isSuspended
              ? 'Your access to the Recruitment & Mobilization Management System has been suspended by an Administrator.'
              : 'Your profile has been registered securely. An Administrator or Super Admin must activate your account and assign your role before candidate records become accessible.'}
          </p>

          <div className="mt-5 p-3.5 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg text-left text-xs space-y-1">
            <p>
              <span className="text-[#646469]">Signed in as:</span>{' '}
              <strong className="text-[#111111]">{firebaseUser?.email}</strong>
            </p>
            <p>
              <span className="text-[#646469]">Status:</span>{' '}
              <strong className={isSuspended ? 'text-[#DC2626]' : 'text-[#C84D00]'}>
                {profile?.status || 'Pending'}
              </strong>
            </p>
            <p>
              <span className="text-[#646469]">Assigned Role:</span>{' '}
              <strong className="text-[#111111]">{profile?.role || 'Viewer'}</strong>
            </p>
          </div>

          <button
            type="button"
            onClick={() => void signOutUser()}
            className="mt-6 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#323233] border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  // 3b. Standalone Online Candidate Application Portal (?portal=apply or preview mode)
  if (standaloneApplyPortal) {
    return (
      <Suspense fallback={<ModuleLoadFallback label="Loading application portal..." />}>
        <CandidateApplicationPortal
          standalone
          onExitStandalone={() => {
            exitPublicApplyPortal();
            setStandaloneApplyPortal(false);
            setActiveModule('cv_tracker');
            if (typeof window !== 'undefined') {
              const url = new URL(window.location.href);
              if (url.searchParams.get('portal') === 'apply' || url.searchParams.has('apply')) {
                url.searchParams.delete('portal');
                url.searchParams.delete('apply');
                window.history.replaceState({}, '', url.toString());
              }
            }
          }}
        />
      </Suspense>
    );
  }

  // 3c. Standalone Employee Request Web Page (?portal=request or preview mode)
  if (standaloneRequestPortal) {
    return (
      <Suspense fallback={<ModuleLoadFallback label="Loading employee request portal..." />}>
        <EmployeeRequestPortal
          standalone
          onExitStandalone={() => {
            setStandaloneRequestPortal(false);
            setActiveModule('request_forms');
            if (typeof window !== 'undefined' && window.location.search.includes('portal=request')) {
              const url = new URL(window.location.href);
              url.searchParams.delete('portal');
              window.history.replaceState({}, '', url.toString());
            }
          }}
          onTrackRequest={(id) => {
            setStandaloneRequestPortal(false);
            setActiveModule('request_forms');
            setSelectedRecordId(id);
          }}
        />
      </Suspense>
    );
  }

  // 4. Active Enterprise Workspace
  return (
    <Suspense fallback={<ModuleLoadFallback label="Loading workspace..." />}>
      <AppShell
        activeModule={activeModule}
        onSelectModule={(mod) => {
          setActiveModule(mod);
          setSelectedRecordId(null);
        }}
        onOpenImportModal={() => setImportModalOpen(true)}
        onQuickSelectCandidate={handleQuickSelect}
      >
        {connectionError && (
          <div className="mb-4 p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-xl text-xs text-[#991B1B] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{connectionError}</span>
          </div>
        )}

        <Suspense fallback={<ModuleLoadFallback />}>
        {activeModule === 'dashboard' &&
          (isDepartmentOnlyUser ? (
            <DepartmentDashboardModule
              onNavigate={(mod) => {
                setActiveModule(mod);
                setSelectedRecordId(null);
                setSelectedJumpOptions(null);
              }}
              onSelectRecord={(mod, id, options) => handleQuickSelect(mod, id, options)}
            />
          ) : (
            <DashboardModule
              onNavigate={(mod) => {
                setActiveModule(mod);
                setSelectedRecordId(null);
                setSelectedJumpOptions(null);
              }}
              onOpenImport={() => setImportModalOpen(true)}
              onSelectCandidate={(id, options) => handleQuickSelect('underprocess', id, options)}
            />
          ))}

        {activeModule === 'cv_tracker' && (
          <CVTrackerModule
            initialSelectedId={selectedRecordId}
            onClearInitialSelection={clearSelection}
            onNavigateToUnderprocess={(candidateId) => handleQuickSelect('underprocess', candidateId)}
            onNavigateToCandidateInterview={(recordId) => {
              if (recordId) {
                handleQuickSelect('candidate_interview', recordId);
              } else {
                setActiveModule('candidate_interview');
                setSelectedRecordId(null);
              }
            }}
          />
        )}

        {activeModule === 'candidate_interview' && (
          <CandidateInterviewModule
            initialSelectedId={selectedRecordId}
            onClearInitialSelection={clearSelection}
            onNavigateToCVTracker={() => {
              setActiveModule('cv_tracker');
              setSelectedRecordId(null);
            }}
            onNavigateToUnderprocess={(candidateId) => handleQuickSelect('underprocess', candidateId)}
          />
        )}

        {activeModule === 'recruitment_plan' && (
          <RecruitmentPlanModule
            initialSelectedId={selectedRecordId}
            onClearInitialSelection={clearSelection}
          />
        )}

        {activeModule === 'manpower_request' && (
          <ManpowerRequestModule
            initialSelectedId={selectedRecordId}
            onClearInitialSelection={clearSelection}
            onNavigateToCriticalPosition={(cpId) => handleQuickSelect('critical_position', cpId)}
          />
        )}

        {activeModule === 'underprocess' && (
          <UnderprocessModule
            initialSelectedId={selectedRecordId}
            initialTab={selectedJumpOptions?.tab}
            initialHighlightFields={selectedJumpOptions?.highlightFields}
            onClearInitialSelection={clearSelection}
          />
        )}

        {activeModule === 'newly_joined' && (
          <NewlyJoinedModule
            initialSelectedId={selectedRecordId}
            onClearInitialSelection={clearSelection}
          />
        )}

        {activeModule === 'closed_applicant' && (
          <ClosedApplicantModule
            initialSelectedId={selectedRecordId}
            onClearInitialSelection={clearSelection}
          />
        )}

        {activeModule === 'critical_position' && (
          <CriticalPositionModule
            initialSelectedId={selectedRecordId}
            onClearInitialSelection={clearSelection}
          />
        )}

        {activeModule === 'master_hr_record' && (
          <MasterHRRecordModule
            initialSelectedId={selectedRecordId}
            onClearInitialSelection={clearSelection}
          />
        )}

        {activeModule === 'department_directory' && (
          <DepartmentDirectoryModule
            initialSelectedId={selectedRecordId}
            onClearInitialSelection={clearSelection}
          />
        )}

        {activeModule === 'sample' && <SampleTablesModule />}

        {activeModule === 'request_forms' && (
          <RequestFormModule
            initialSelectedId={selectedRecordId}
            onClearInitialSelection={clearSelection}
            onOpenStandalonePortal={() => setStandaloneRequestPortal(true)}
          />
        )}

        {activeModule === 'pdf_tools' && <PdfToolsModule />}

        {activeModule === 'reports' && <ReportsModule />}

        {activeModule === 'users' && <UserManagementModule />}

        {activeModule === 'master_data' && <MasterDataModule />}

        {activeModule === 'activity_logs' && <ActivityLogsModule />}

        {activeModule === 'settings' && (
          <SettingsModule onOpenImportModal={() => setImportModalOpen(true)} />
        )}
        </Suspense>
      </AppShell>

      {importModalOpen && (
        <Suspense fallback={null}>
          <ExcelImportModal onClose={() => setImportModalOpen(false)} />
        </Suspense>
      )}
    </Suspense>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppDataProvider>
        <AuthenticatedWorkspace />
      </AppDataProvider>
    </ErrorBoundary>
  );
}
