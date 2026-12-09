import { useMemo, useState, type ReactNode } from 'react';
import {
  Activity,
  BarChart3,
  Briefcase,
  Building2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Database,
  FileCheck2,
  FileSpreadsheet,
  FolderKanban,
  IdCard,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Settings,
  Shield,
  Table2,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import {
  MASTER_HR_EMPLOYEES_SEED,
  MASTER_HR_TEMP_IDS_SEED,
} from '../data/masterHrSeed';
import { RECRUITMENT_PLAN_SEED_ROWS } from '../data/recruitmentPlanSeed';
import {
  isDepartmentOnlyUserProfile,
  isModuleVisibleForProfile,
} from '../config/departmentModules';
import type { ModuleKey } from '../types/mobilization';
import {
  matchesDepartmentListScope,
  matchesDepartmentScope,
} from '../utils/textFormat';
import { ApplusLogo, ApplusMark } from './ApplusLogo';

interface AppShellProps {
  activeModule: ModuleKey;
  onSelectModule: (mod: ModuleKey) => void;
  onOpenImportModal: () => void;
  onQuickSelectCandidate: (module: ModuleKey, id: string) => void;
  children: ReactNode;
}

const NAV_ITEMS: Array<{
  key: ModuleKey;
  label: string;
  icon: typeof LayoutDashboard;
  adminOnly?: boolean;
  managerLogsOnly?: boolean;
}> = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'cv_tracker', label: 'CV Tracker', icon: ClipboardList },
  { key: 'recruitment_plan', label: 'SALT Status', icon: FolderKanban },
  { key: 'underprocess', label: 'Underprocess', icon: Users },
  { key: 'newly_joined', label: 'Newly Joined', icon: UserCheck },
  { key: 'closed_applicant', label: 'Closed Applicant', icon: UserMinus },
  { key: 'critical_position', label: 'Critical Position', icon: Briefcase },
  { key: 'master_hr_record', label: 'Master HR Record', icon: IdCard },
  { key: 'department_directory', label: 'Department', icon: Building2 },
  { key: 'sample', label: 'Customize Table & Form', icon: Table2 },
  { key: 'request_forms', label: 'Request Form', icon: FileCheck2 },
  { key: 'reports', label: 'Reports & Analytics', icon: BarChart3 },
  { key: 'users', label: 'User Management', icon: Shield, adminOnly: true },
  { key: 'master_data', label: 'Master Data', icon: Database },
  { key: 'activity_logs', label: 'Activity Logs', icon: Activity, managerLogsOnly: true },
  { key: 'settings', label: 'Settings', icon: Settings },
];

export function AppShell({
  activeModule,
  onSelectModule,
  onOpenImportModal,
  onQuickSelectCandidate,
  children,
}: AppShellProps) {
  const {
    firebaseUser,
    profile,
    permissions,
    cvTracker,
    recruitmentPlan,
    activeUnderprocess,
    newlyJoined,
    closedApplicants,
    criticalPositions,
    masterHrEmployees,
    masterHrTempIds,
    departmentDirectory,
    sampleTables,
    employeeRequests,
    settings,
    signInWithGoogle,
    signOutUser,
    switchDepartmentRole,
    toasts,
    dismissToast,
  } = useAppData();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  const userDept = (profile?.department || '').trim();
  const isDepartmentOnlyUser = isDepartmentOnlyUserProfile(profile);

  const visibleNavItems = useMemo(() => {
    return NAV_ITEMS.filter((item) => {
      if (!isModuleVisibleForProfile(item.key, profile, settings.navAccessJson)) {
        return false;
      }
      if (isDepartmentOnlyUser) {
        return true;
      }
      if (item.adminOnly && !permissions.canManageUsers) return false;
      if (item.managerLogsOnly && !permissions.canViewActivityLogs) return false;
      return true;
    });
  }, [permissions, isDepartmentOnlyUser, profile, settings.navAccessJson]);

  const switchableDepartments = useMemo(() => {
    const list: Array<{
      name: string;
      label: string;
      role: 'Super Admin' | 'Mobilization Officer';
      displayName: string;
    }> = [
      { name: 'Recruitment', label: 'Recruitment (Owner)', role: 'Super Admin', displayName: 'Recruitment Manager' },
      { name: 'HR', label: 'HR Department', role: 'Mobilization Officer', displayName: 'HR Department Head' },
      { name: 'Admin', label: 'Admin', role: 'Mobilization Officer', displayName: 'Admin Department Head' },
      { name: 'TSS', label: 'TSS Department', role: 'Mobilization Officer', displayName: 'TSS Department Head' },
      { name: 'VID', label: 'VID Department', role: 'Mobilization Officer', displayName: 'VID Department Head' },
      { name: 'NDT', label: 'NDT Department', role: 'Mobilization Officer', displayName: 'NDT Department Head' },
      { name: 'Power & Renewables', label: 'Power & Renewables', role: 'Mobilization Officer', displayName: 'Power Department Head' },
      { name: 'BD', label: 'Business Development (BD)', role: 'Mobilization Officer', displayName: 'BD Department Head' },
      { name: 'Rig Services', label: 'Rig Services', role: 'Mobilization Officer', displayName: 'Rig Services Head' },
    ];
    const source = departmentDirectory.length > 0 ? departmentDirectory : DEPARTMENT_DIRECTORY_SEED;
    const existingNames = new Set(list.map((d) => d.name.toLowerCase()));
    existingNames.add('lifting');
    for (const row of source) {
      const dName = (row.department || '').trim();
      if (!dName) continue;
      if (!existingNames.has(dName.toLowerCase())) {
        existingNames.add(dName.toLowerCase());
        list.push({
          name: dName,
          label: `${dName} Department`,
          role: 'Mobilization Officer',
          displayName: `${dName} Department Head`,
        });
      }
    }
    return list;
  }, [departmentDirectory]);

  const globalResults = useMemo(() => {
    const q = globalQuery.trim().toLowerCase();
    if (q.length < 2) return [];
    const results: Array<{
      id: string;
      module: ModuleKey;
      moduleLabel: string;
      title: string;
      subtitle: string;
    }> = [];

    for (const cv of cvTracker) {
      if (
        cv.candidateName.toLowerCase().includes(q) ||
        cv.saltNumber.toLowerCase().includes(q) ||
        cv.departments.toLowerCase().includes(q) ||
        cv.positionApplied.toLowerCase().includes(q) ||
        cv.email.toLowerCase().includes(q)
      ) {
        results.push({
          id: cv.id,
          module: 'cv_tracker',
          moduleLabel: 'CV Tracker',
          title: cv.candidateName,
          subtitle: `${cv.departments || '—'} · ${cv.positionApplied || 'Applicant'}${cv.saltNumber ? ` · ${cv.saltNumber}` : ''}`,
        });
      }
      if (results.length >= 5) break;
    }

    for (const c of activeUnderprocess) {
      if (
        c.name.toLowerCase().includes(q) ||
        c.salt.toLowerCase().includes(q) ||
        c.department.toLowerCase().includes(q) ||
        c.positionDisc.toLowerCase().includes(q)
      ) {
        results.push({
          id: c.id,
          module: 'underprocess',
          moduleLabel: 'Underprocess',
          title: c.name,
          subtitle: `${c.department} · ${c.positionDisc || 'Candidate'}${c.salt ? ` · ${c.salt}` : ''}`,
        });
      }
      if (results.length >= 10) break;
    }

    for (const n of newlyJoined) {
      if (n.name.toLowerCase().includes(q) || n.salt.toLowerCase().includes(q)) {
        results.push({
          id: n.id,
          module: 'newly_joined',
          moduleLabel: 'Newly Joined',
          title: n.name,
          subtitle: `${n.department} · Joined ${n.joinedDate || '—'}`,
        });
      }
      if (results.length >= 13) break;
    }

    for (const cl of closedApplicants) {
      if (cl.name.toLowerCase().includes(q) || cl.salt.toLowerCase().includes(q)) {
        results.push({
          id: cl.id,
          module: 'closed_applicant',
          moduleLabel: 'Closed Applicant',
          title: cl.name,
          subtitle: `${cl.department} · ${cl.closureReason}`,
        });
      }
      if (results.length >= 16) break;
    }

    for (const p of criticalPositions) {
      if (
        p.position.toLowerCase().includes(q) ||
        p.department.toLowerCase().includes(q) ||
        p.project.toLowerCase().includes(q)
      ) {
        results.push({
          id: p.id,
          module: 'critical_position',
          moduleLabel: 'Critical Position',
          title: p.position,
          subtitle: `${p.department} · Req ${p.required} / Bal ${p.balance}`,
        });
      }
      if (results.length >= 19) break;
    }

    const planSource =
      recruitmentPlan.length > 0
        ? recruitmentPlan
        : RECRUITMENT_PLAN_SEED_ROWS.map((r) => ({
            ...r,
            id: `rp_${String(r.rowOrder).padStart(4, '0')}`,
          }));

    for (const rp of planSource) {
      if (
        rp.name.toLowerCase().includes(q) ||
        rp.saltNo.toLowerCase().includes(q) ||
        rp.contractNo.toLowerCase().includes(q) ||
        rp.department.toLowerCase().includes(q) ||
        rp.actualPosition.toLowerCase().includes(q) ||
        rp.badgeNo.toLowerCase().includes(q)
      ) {
        results.push({
          id: rp.id,
          module: 'recruitment_plan',
          moduleLabel: 'Recruitment Plan',
          title: rp.name || rp.contractNo || `Slot #${rp.rowOrder}`,
          subtitle: `${rp.department} · ${rp.actualPosition || rp.saltPosition || 'Contract Slot'}${rp.contractNo ? ` · ${rp.contractNo}` : ''}`,
        });
      }
      if (results.length >= 23) break;
    }

    const empSource =
      masterHrEmployees.length > 0
        ? masterHrEmployees
        : MASTER_HR_EMPLOYEES_SEED.map((r) => ({
            ...r,
            id: `mhemp_${String(r.rowOrder).padStart(5, '0')}`,
          }));

    for (const emp of empSource) {
      if (
        emp.name.toLowerCase().includes(q) ||
        emp.badgeNo.toLowerCase().includes(q) ||
        emp.saltNumber.toLowerCase().includes(q) ||
        emp.visaNumber.toLowerCase().includes(q) ||
        emp.agent.toLowerCase().includes(q) ||
        emp.iqamaNumber.toLowerCase().includes(q) ||
        emp.department.toLowerCase().includes(q) ||
        emp.position.toLowerCase().includes(q) ||
        emp.email.toLowerCase().includes(q) ||
        emp.companyEmail.toLowerCase().includes(q)
      ) {
        results.push({
          id: emp.id,
          module: 'master_hr_record',
          moduleLabel: 'Master HR · All Employees',
          title: emp.name || emp.badgeNo || `Sr. ${emp.srNo}`,
          subtitle: `${emp.department || '—'} · ${emp.position || 'Employee'}${emp.badgeNo ? ` · Badge ${emp.badgeNo}` : ''}`,
        });
      }
      if (results.length >= 27) break;
    }

    const tempSource =
      masterHrTempIds.length > 0
        ? masterHrTempIds
        : MASTER_HR_TEMP_IDS_SEED.map((r) => ({
            ...r,
            id: `mhtemp_${String(r.rowOrder).padStart(5, '0')}`,
          }));

    for (const tmp of tempSource) {
      if (
        tmp.name.toLowerCase().includes(q) ||
        tmp.badgeNo.toLowerCase().includes(q) ||
        tmp.department.toLowerCase().includes(q) ||
        tmp.position.toLowerCase().includes(q) ||
        tmp.project.toLowerCase().includes(q) ||
        tmp.email.toLowerCase().includes(q)
      ) {
        results.push({
          id: tmp.id,
          module: 'master_hr_record',
          moduleLabel: 'Master HR · Temporary ID',
          title: tmp.name || tmp.badgeNo || `Sr. ${tmp.srNo}`,
          subtitle: `${tmp.department || '—'} · ${tmp.position || 'Temp ID'}${tmp.badgeNo ? ` · Badge ${tmp.badgeNo}` : ''}`,
        });
      }
      if (results.length >= 30) break;
    }

    const deptSource =
      departmentDirectory.length > 0
        ? departmentDirectory
        : DEPARTMENT_DIRECTORY_SEED.map((r) => ({
            ...r,
            id: `dept_${String(r.rowOrder).padStart(4, '0')}`,
          }));

    for (const d of deptSource) {
      if (
        d.name.toLowerCase().includes(q) ||
        d.email.toLowerCase().includes(q) ||
        d.department.toLowerCase().includes(q) ||
        d.role.toLowerCase().includes(q)
      ) {
        results.push({
          id: d.id,
          module: 'department_directory',
          moduleLabel: 'Department',
          title: d.name,
          subtitle: `${d.department} · ${d.role} · ${d.email}`,
        });
      }
      if (results.length >= 34) break;
    }

    for (const req of employeeRequests) {
      if (
        req.requestCode.toLowerCase().includes(q) ||
        req.requestType.toLowerCase().includes(q) ||
        req.formTitle.toLowerCase().includes(q) ||
        req.requestedServiceDepartment.toLowerCase().includes(q) ||
        req.employeeName.toLowerCase().includes(q) ||
        req.email.toLowerCase().includes(q) ||
        req.badgeNo.toLowerCase().includes(q) ||
        req.employeeDepartment.toLowerCase().includes(q) ||
        req.concernedDepartment.toLowerCase().includes(q) ||
        req.preferredLocation.toLowerCase().includes(q)
      ) {
        results.push({
          id: req.id,
          module: 'request_forms',
          moduleLabel: req.formTitle || `Request Form · ${req.requestType}`,
          title: `${req.requestCode} · ${req.employeeName}`,
          subtitle: `${
            req.concernedDepartment
              ? `${req.employeeDepartment} → ${req.concernedDepartment}`
              : req.employeeDepartment
          } · ${req.status}`,
        });
      }
      if (results.length >= 38) break;
    }

    return results;
  }, [
    globalQuery,
    cvTracker,
    recruitmentPlan,
    activeUnderprocess,
    newlyJoined,
    closedApplicants,
    criticalPositions,
    masterHrEmployees,
    masterHrTempIds,
    departmentDirectory,
    employeeRequests,
  ]);

  const countsByModule: Partial<Record<ModuleKey, number>> = useMemo(() => {
    const planSource =
      recruitmentPlan.length > 0 ? recruitmentPlan : RECRUITMENT_PLAN_SEED_ROWS;

    if (isDepartmentOnlyUser) {
      let lastDept = '';
      let saltCount = 0;
      for (const row of planSource) {
        const effDept = (row.department || '').trim() || lastDept;
        if ((row.department || '').trim()) lastDept = row.department.trim();
        if (matchesDepartmentScope(effDept, userDept)) {
          saltCount += 1;
        }
      }

      const cvCount = cvTracker.filter((r) => {
        const deptSt = (r.interviewStatusDept || '').trim().toLowerCase();
        const clientSt = (r.interviewStatusClient || '').trim().toLowerCase();
        if (deptSt.includes('reject') || clientSt.includes('reject')) return false;
        return matchesDepartmentListScope(r.departments, userDept);
      }).length;

      const dirSource =
        departmentDirectory.length > 0 ? departmentDirectory : DEPARTMENT_DIRECTORY_SEED;
      const empSource =
        masterHrEmployees.length > 0 ? masterHrEmployees : MASTER_HR_EMPLOYEES_SEED;
      const tmpSource =
        masterHrTempIds.length > 0 ? masterHrTempIds : MASTER_HR_TEMP_IDS_SEED;

      return {
        cv_tracker: cvCount,
        recruitment_plan: saltCount,
        underprocess: activeUnderprocess.filter((c) =>
          matchesDepartmentScope(c.department, userDept)
        ).length,
        newly_joined: newlyJoined.filter((n) =>
          matchesDepartmentScope(n.department, userDept)
        ).length,
        closed_applicant: closedApplicants.filter(
          (c) => !c.isReopened && matchesDepartmentScope(c.department, userDept)
        ).length,
        critical_position: criticalPositions.filter(
          (p) => p.status.toLowerCase() !== 'closed' && matchesDepartmentScope(p.department, userDept)
        ).length,
        department_directory: dirSource.filter((d) =>
          matchesDepartmentScope(d.department, userDept)
        ).length,
        master_hr_record:
          empSource.filter((e) => matchesDepartmentScope(e.department, userDept)).length +
          tmpSource.filter((t) => matchesDepartmentScope(t.department, userDept)).length,
        sample: sampleTables.filter((t) =>
          matchesDepartmentScope(t.department || 'Recruitment', userDept)
        ).length,
        request_forms: employeeRequests.filter(
          (r) =>
            r.status !== 'Completed' &&
            r.status !== 'Rejected' &&
            (matchesDepartmentScope(r.employeeDepartment, userDept) ||
              matchesDepartmentScope(r.concernedDepartment, userDept) ||
              matchesDepartmentScope(r.requestedServiceDepartment, userDept))
        ).length,
      };
    }

    return {
      cv_tracker: cvTracker.length,
      recruitment_plan: planSource.length,
      underprocess: activeUnderprocess.length,
      newly_joined: newlyJoined.length,
      closed_applicant: closedApplicants.filter((c) => !c.isReopened).length,
      critical_position: criticalPositions.filter((p) => p.status.toLowerCase() !== 'closed').length,
      master_hr_record:
        (masterHrEmployees.length > 0 ? masterHrEmployees.length : MASTER_HR_EMPLOYEES_SEED.length) +
        (masterHrTempIds.length > 0 ? masterHrTempIds.length : MASTER_HR_TEMP_IDS_SEED.length),
      department_directory:
        departmentDirectory.length > 0
          ? departmentDirectory.length
          : DEPARTMENT_DIRECTORY_SEED.length,
      sample: sampleTables.length,
      request_forms: employeeRequests.filter(
        (r) => r.status !== 'Completed' && r.status !== 'Rejected'
      ).length,
    };
  }, [
    isDepartmentOnlyUser,
    userDept,
    cvTracker,
    recruitmentPlan,
    activeUnderprocess,
    newlyJoined,
    closedApplicants,
    criticalPositions,
    masterHrEmployees,
    masterHrTempIds,
    departmentDirectory,
    sampleTables,
    employeeRequests,
  ]);

  const activeNavTitle =
    NAV_ITEMS.find((i) => i.key === activeModule)?.label ?? 'Dashboard';

  return (
    <div className="min-h-screen bg-[#F6F6F6] text-[#222222] flex">
      {/* Desktop Dark Charcoal Collapsible Sidebar */}
      <aside
        className={`sample-print-hide hidden lg:flex flex-col bg-[#1E1E22] text-white border-r border-[#323233] transition-[width] duration-200 shrink-0 ${
          collapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-white/10">
          {!collapsed ? (
            <div className="min-w-0 pr-2">
              <div className="flex items-center gap-2">
                <ApplusLogo variant="dark" className="h-5 w-auto shrink-0" />
                <span className="font-display text-xs font-semibold tracking-wide text-zinc-300 truncate">
                  Velosi
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                Recruitment & Mobilization
              </p>
            </div>
          ) : (
            <ApplusMark className="w-5 h-5 shrink-0" />
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 text-zinc-300 hover:text-white hover:bg-white/10 rounded-md cursor-pointer shrink-0"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        <nav aria-label="Main modules" className="flex-1 p-2.5 space-y-1 overflow-y-auto">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeModule === item.key;
            const count = countsByModule[item.key];
            return (
              <button
                key={item.key}
                type="button"
                title={collapsed ? item.label : undefined}
                onClick={() => onSelectModule(item.key)}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-sm transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#FF6900] text-[#18181B] font-bold'
                    : 'text-zinc-300 hover:bg-white/10 hover:text-white font-medium'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!collapsed && typeof count === 'number' && (
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      active ? 'text-[#18181B]/80 font-semibold' : 'text-zinc-400'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {!collapsed && (
          <div className="p-4 border-t border-white/10 text-xs text-zinc-400">
            <p className="font-medium text-zinc-200 truncate">{settings.organizationName}</p>
            <p className="mt-0.5 text-[11px] text-zinc-400">Cloud Firestore Live Sync</p>
          </div>
        )}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="sample-print-hide fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#1E1E22]/70"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 bg-[#1E1E22] text-white flex flex-col h-full border-r border-[#323233]">
            <div className="h-16 px-4 flex items-center justify-between border-b border-white/10">
              <div className="flex items-center gap-2 min-w-0 pr-2">
                <ApplusLogo variant="dark" className="h-5 w-auto shrink-0" />
                <span className="font-display text-xs font-semibold text-zinc-300 truncate">
                  Velosi
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 text-zinc-300 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-2.5 space-y-1 overflow-y-auto">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = activeModule === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      onSelectModule(item.key);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm cursor-pointer ${
                      active
                        ? 'bg-[#FF6900] text-[#18181B] font-bold'
                        : 'text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="sample-print-hide h-16 bg-white border-b border-[#E3E3E3] px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 text-[#323233] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline font-display font-bold text-[#111111] truncate">
                Recruitment & Mobilization Management System
              </span>
              <span className="hidden sm:inline text-[#D1D5DB] shrink-0" aria-hidden="true">
                /
              </span>
              <h1 className="font-display font-semibold text-[#C84D00] truncate shrink-0">
                {activeNavTitle}
              </h1>
            </div>
          </div>

          {/* Global Cross-Module Search */}
          <div className="relative flex-1 max-w-md hidden md:block">
            <Search className="w-4 h-4 text-[#746661] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              placeholder="Global search: candidate, SALT, department, position..."
              aria-label="Global search across all modules"
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
            />
            {globalResults.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-[#E3E3E3] rounded-xl shadow-lg overflow-hidden z-50 max-h-80 overflow-y-auto">
                {globalResults.map((res) => (
                  <button
                    key={`${res.module}-${res.id}`}
                    type="button"
                    onClick={() => {
                      onQuickSelectCandidate(res.module, res.id);
                      setGlobalQuery('');
                    }}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#F6F6F6] border-b border-[#EFEFEF] last:border-b-0 cursor-pointer"
                  >
                    <p className="text-xs font-semibold text-[#111111]">{res.title}</p>
                    <p className="text-[11px] text-[#64748B] mt-0.5">
                      <span className="font-semibold text-[#C84D00]">{res.moduleLabel}</span> ·{' '}
                      {res.subtitle}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right Actions: Import Excel & User Profile */}
          <div className="flex items-center gap-3 shrink-0">
            {permissions.canImportExcel && (
              <button
                type="button"
                onClick={onOpenImportModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2C2C31] hover:bg-[#1E1E22] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#FF6900]" />
                Import Excel
              </button>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setProfileMenuOpen((o) => !o)}
                className="flex items-center gap-2.5 pl-2.5 pr-3 py-1.5 rounded-lg border border-[#E3E3E3] hover:bg-[#F6F6F6] transition-colors cursor-pointer"
              >
                <span className="w-7 h-7 rounded-md bg-[#2C2C31] text-white font-display text-xs font-bold flex items-center justify-center shrink-0">
                  {(profile?.displayName || 'U').slice(0, 2).toUpperCase()}
                </span>
                <span className="hidden sm:block text-left leading-tight">
                  <span className="block text-xs font-semibold text-[#0F172A] max-w-[130px] truncate">
                    {profile?.displayName || 'User'}
                  </span>
                  <span className="block text-[11px] text-[#64748B]">
                    {profile?.role || 'Viewer'}
                  </span>
                </span>
              </button>

              {profileMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-60 bg-white border border-[#E3E3E3] rounded-xl shadow-lg p-3 z-50">
                  <p className="text-xs font-semibold text-[#111111] truncate">
                    {profile?.displayName}
                  </p>
                  <p className="text-[11px] text-[#64748B] truncate">{profile?.email}</p>
                  <p className="text-[11px] text-[#C84D00] font-semibold mt-1">
                    {profile?.role}
                    {profile?.department ? ` · ${profile.department}` : ''}
                  </p>
                  <div className="mt-3 pt-2.5 border-t border-[#E3E3E3]">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] mb-1.5">
                      Switch Department / Role
                    </p>
                    <div className="space-y-1 mb-2.5 max-h-96 overflow-y-auto pr-1">
                      {switchableDepartments.map((dept) => {
                        const isCurrent =
                          (profile?.department || '').trim().toLowerCase() === dept.name.toLowerCase();
                        return (
                          <button
                            key={dept.name}
                            type="button"
                            onClick={() => {
                              setProfileMenuOpen(false);
                              switchDepartmentRole(dept.name, dept.role, dept.displayName);
                            }}
                            className="w-full text-left px-2 py-1.5 text-xs rounded hover:bg-[#FFF4ED] hover:text-[#C84D00] transition-colors flex items-center justify-between cursor-pointer"
                          >
                            <span className="truncate">{dept.label}</span>
                            {isCurrent && <span className="text-[#FF6900] font-bold shrink-0">✓</span>}
                          </button>
                        );
                      })}
                    </div>

                    {firebaseUser ? (
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          void signOutUser();
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-semibold text-[#DC2626] hover:bg-[#FEF2F2] rounded-md cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        Sign Out
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setProfileMenuOpen(false);
                          void signInWithGoogle();
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-semibold text-[#C84D00] hover:bg-[#FFF4ED] rounded-md cursor-pointer"
                      >
                        <Shield className="w-3.5 h-3.5" />
                        Sign in with Google (Optional)
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Active Module Content */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="sample-print-hide fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none"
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
                className="opacity-70 hover:opacity-100 cursor-pointer shrink-0"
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
