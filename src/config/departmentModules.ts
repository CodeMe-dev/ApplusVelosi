import type { ModuleKey, UserProfile } from '../types/mobilization';

/**
 * Single source of truth for navigation modules assigned to non-Recruitment departments.
 * Adding or removing a ModuleKey here automatically synchronizes:
 *   1. Department sidebar navigation (AppShell)
 *   2. Active route access guard (App)
 *   3. Dynamic Department Dashboard KPIs & core highlight panels (DepartmentDashboardModule)
 */
export const DEPARTMENT_ASSIGNED_MODULES: ReadonlyArray<ModuleKey> = [
  'dashboard',
  'cv_tracker',
  'recruitment_plan',
  'underprocess',
  'newly_joined',
  'closed_applicant',
];

export function isDepartmentOnlyUserProfile(profile: UserProfile | null | undefined): boolean {
  const userDept = (profile?.department || '').trim().toLowerCase();
  return Boolean(
    userDept &&
      userDept !== 'recruitment' &&
      profile?.role !== 'Super Admin'
  );
}

export function isDepartmentAssignedModule(moduleKey: ModuleKey): boolean {
  return DEPARTMENT_ASSIGNED_MODULES.includes(moduleKey);
}
