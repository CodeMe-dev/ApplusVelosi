import type { ModuleKey, UserProfile } from '../types/mobilization';

/**
 * Default navigation modules assigned to non-Recruitment departments
 * when no custom override has been saved for that department.
 */
export const DEPARTMENT_ASSIGNED_MODULES: ReadonlyArray<ModuleKey> = [
  'dashboard',
  'cv_tracker',
  'candidate_interview',
  'recruitment_plan',
  'underprocess',
  'newly_joined',
  'closed_applicant',
  'pdf_tools',
];

export interface ControllableNavItem {
  key: ModuleKey;
  label: string;
  description: string;
  departmentAssignable: boolean;
  ownerLocked?: boolean;
}

export const CONTROLLABLE_NAV_ITEMS: ReadonlyArray<ControllableNavItem> = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    description: 'Dynamic summary dashboard synced with assigned modules',
    departmentAssignable: true,
  },
  {
    key: 'cv_tracker',
    label: 'CV Tracker',
    description: 'Candidate screening, CV review & interview line-up pool',
    departmentAssignable: true,
  },
  {
    key: 'candidate_interview',
    label: 'Candidate for Interview',
    description: 'Internal & Client interview schedule, arrangement & outcomes',
    departmentAssignable: true,
  },
  {
    key: 'recruitment_plan',
    label: 'SALT Status',
    description: 'Allocated SALT slots, fill progress & mobilization status',
    departmentAssignable: true,
  },
  {
    key: 'manpower_request',
    label: 'Manpower Request',
    description: 'Department manpower requisitions, SALT file upload, approval & live hiring progress',
    departmentAssignable: true,
  },
  {
    key: 'underprocess',
    label: 'Underprocess',
    description: 'Active candidates currently undergoing mobilization',
    departmentAssignable: true,
  },
  {
    key: 'newly_joined',
    label: 'Newly Joined',
    description: 'Onboarded employees & joining documentation status',
    departmentAssignable: true,
  },
  {
    key: 'closed_applicant',
    label: 'Closed Applicant',
    description: 'Archived and withdrawn candidate records',
    departmentAssignable: true,
  },
  {
    key: 'critical_position',
    label: 'Critical Position',
    description: 'Priority headcount requirements & open balances',
    departmentAssignable: true,
  },
  {
    key: 'request_forms',
    label: 'Request Form',
    description: 'Employee and department operational service requests',
    departmentAssignable: true,
  },
  {
    key: 'department_directory',
    label: 'Department',
    description: 'Department contacts & HOD / Manager directory',
    departmentAssignable: true,
  },
  {
    key: 'master_hr_record',
    label: 'Master HR Record',
    description: 'All employees & temporary ID master registers',
    departmentAssignable: true,
  },
  {
    key: 'sample',
    label: 'Customize Table & Form',
    description: 'Custom tables and Word document template builder',
    departmentAssignable: true,
  },
  {
    key: 'pdf_tools',
    label: 'PDF Tools',
    description: 'PDF editor, e-signature, merge, split, compress, and Word/Image/Excel converters',
    departmentAssignable: true,
  },
  {
    key: 'reports',
    label: 'Reports & Analytics',
    description: 'Owner cross-department recruitment analytics',
    departmentAssignable: false,
  },
  {
    key: 'master_data',
    label: 'Master Data',
    description: 'Centralized dropdown catalogs and system lists',
    departmentAssignable: false,
  },
  {
    key: 'activity_logs',
    label: 'Activity Logs',
    description: 'Immutable operational audit trail',
    departmentAssignable: false,
  },
  {
    key: 'settings',
    label: 'Settings',
    description: 'Global thresholds, duplicate rules & balance formulas',
    departmentAssignable: false,
  },
  {
    key: 'users',
    label: 'User Management',
    description: 'Account roles & navigation visibility control (Always visible to Owner)',
    departmentAssignable: false,
    ownerLocked: true,
  },
];

export const DEFAULT_CONTROLLABLE_DEPARTMENTS: ReadonlyArray<string> = [
  'HR',
  'Admin',
  'TSS',
  'VID',
  'NDT',
  'Power & Renewables',
  'BD',
  'Rig Services',
];

const VALID_MODULE_KEYS = new Set<ModuleKey>(CONTROLLABLE_NAV_ITEMS.map((i) => i.key));
const DEPARTMENT_ASSIGNABLE_KEYS = new Set<ModuleKey>(
  CONTROLLABLE_NAV_ITEMS.filter((i) => i.departmentAssignable).map((i) => i.key)
);

export interface NavAccessConfig {
  /** Modules hidden from Recruitment (Owner) sidebar. 'users' can never be hidden. */
  ownerHiddenModules: ModuleKey[];
  /** Per-department allowed modules, keyed by lowercase department name. */
  departmentModules: Record<string, ModuleKey[]>;
}

export const DEFAULT_NAV_ACCESS_CONFIG: NavAccessConfig = {
  ownerHiddenModules: [],
  departmentModules: {},
};

export function normalizeDeptAccessKey(deptName: string | undefined | null): string {
  const norm = (deptName || '').trim().toLowerCase();
  if (norm === 'lifting' || norm === 'rig' || norm === 'rig services') {
    return 'rig services';
  }
  return norm;
}

export function parseNavAccessConfig(navAccessJson?: string): NavAccessConfig {
  if (!navAccessJson || !navAccessJson.trim()) {
    return { ownerHiddenModules: [], departmentModules: {} };
  }
  try {
    const parsed = JSON.parse(navAccessJson) as Partial<NavAccessConfig>;
    const ownerHiddenModules = Array.isArray(parsed.ownerHiddenModules)
      ? Array.from(
          new Set(
            parsed.ownerHiddenModules.filter(
              (k): k is ModuleKey =>
                typeof k === 'string' && VALID_MODULE_KEYS.has(k as ModuleKey) && k !== 'users'
            )
          )
        )
      : [];

    const departmentModules: Record<string, ModuleKey[]> = {};
    if (parsed.departmentModules && typeof parsed.departmentModules === 'object') {
      for (const [rawDept, rawList] of Object.entries(parsed.departmentModules)) {
        const key = normalizeDeptAccessKey(rawDept);
        if (!key || !Array.isArray(rawList)) continue;
        departmentModules[key] = Array.from(
          new Set(
            rawList.filter(
              (k): k is ModuleKey =>
                typeof k === 'string' && DEPARTMENT_ASSIGNABLE_KEYS.has(k as ModuleKey)
            )
          )
        );
      }
    }

    return { ownerHiddenModules, departmentModules };
  } catch {
    return { ownerHiddenModules: [], departmentModules: {} };
  }
}

export function serializeNavAccessConfig(config: NavAccessConfig): string {
  const sanitized: NavAccessConfig = {
    ownerHiddenModules: Array.from(
      new Set(
        config.ownerHiddenModules.filter((k) => VALID_MODULE_KEYS.has(k) && k !== 'users')
      )
    ),
    departmentModules: {},
  };

  for (const [rawDept, list] of Object.entries(config.departmentModules)) {
    const key = normalizeDeptAccessKey(rawDept);
    if (!key) continue;
    sanitized.departmentModules[key] = Array.from(
      new Set(list.filter((k) => DEPARTMENT_ASSIGNABLE_KEYS.has(k)))
    );
  }

  return JSON.stringify(sanitized);
}

export function isDepartmentOnlyUserProfile(profile: UserProfile | null | undefined): boolean {
  const userDept = (profile?.department || '').trim().toLowerCase();
  return Boolean(
    userDept &&
      userDept !== 'recruitment' &&
      profile?.role !== 'Super Admin'
  );
}

export function getAllowedModulesForDepartment(
  deptName: string | undefined | null,
  navAccessJson?: string
): ModuleKey[] {
  const key = normalizeDeptAccessKey(deptName);
  const config = parseNavAccessConfig(navAccessJson);
  if (key && Object.prototype.hasOwnProperty.call(config.departmentModules, key)) {
    return config.departmentModules[key];
  }
  return [...DEPARTMENT_ASSIGNED_MODULES];
}

export function isOwnerModuleVisible(moduleKey: ModuleKey, navAccessJson?: string): boolean {
  if (moduleKey === 'users') return true;
  const config = parseNavAccessConfig(navAccessJson);
  return !config.ownerHiddenModules.includes(moduleKey);
}

export function isModuleVisibleForProfile(
  moduleKey: ModuleKey,
  profile: UserProfile | null | undefined,
  navAccessJson?: string
): boolean {
  if (isDepartmentOnlyUserProfile(profile)) {
    return getAllowedModulesForDepartment(profile?.department, navAccessJson).includes(moduleKey);
  }
  return isOwnerModuleVisible(moduleKey, navAccessJson);
}

export function getAllowedModulesForProfile(
  profile: UserProfile | null | undefined,
  navAccessJson?: string
): ModuleKey[] {
  if (isDepartmentOnlyUserProfile(profile)) {
    return getAllowedModulesForDepartment(profile?.department, navAccessJson);
  }
  return CONTROLLABLE_NAV_ITEMS.map((i) => i.key).filter((k) =>
    isOwnerModuleVisible(k, navAccessJson)
  );
}

export function isDepartmentAssignedModule(
  moduleKey: ModuleKey,
  deptName?: string | null,
  navAccessJson?: string
): boolean {
  return getAllowedModulesForDepartment(deptName, navAccessJson).includes(moduleKey);
}

export function getControllableDepartmentList(
  directoryDepartments: ReadonlyArray<string>
): string[] {
  const list: string[] = [...DEFAULT_CONTROLLABLE_DEPARTMENTS];
  const seen = new Set(list.map((d) => normalizeDeptAccessKey(d)));
  seen.add('recruitment');
  seen.add('lifting');

  for (const raw of directoryDepartments) {
    const trimmed = (raw || '').trim();
    if (!trimmed) continue;
    const norm = normalizeDeptAccessKey(trimmed);
    if (!seen.has(norm)) {
      seen.add(norm);
      list.push(trimmed);
    }
  }
  return list;
}
