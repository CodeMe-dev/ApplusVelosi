/**
 * Security Rules Verification Suite — "Dirty Dozen" Payloads
 * Run with Firebase Emulator Suite + @firebase/rules-unit-testing when testing locally.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated candidate read',
    operation: 'get',
    path: 'candidates/cand_001',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified email spoofing bootstrap Super Admin',
    operation: 'list',
    path: 'candidates',
    auth: { uid: 'spoof_1', email: 'ojingpeteros@gmail.com', email_verified: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Pending user reading candidate PII',
    operation: 'get',
    path: 'candidates/cand_001',
    auth: { uid: 'pending_user', email: 'pending@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Self-registration privilege escalation to Super Admin',
    operation: 'create',
    path: 'users/attacker_uid',
    auth: { uid: 'attacker_uid', email: 'attacker@example.com', email_verified: true },
    payload: {
      uid: 'attacker_uid',
      email: 'attacker@example.com',
      displayName: 'Attacker',
      role: 'Super Admin',
      status: 'Active',
      department: 'IT',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Viewer escalating own role via update',
    operation: 'update',
    path: 'users/viewer_uid',
    auth: { uid: 'viewer_uid', email: 'viewer@example.com', email_verified: true },
    payload: { role: 'Administrator' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Viewer attempting candidate creation',
    operation: 'create',
    path: 'candidates/cand_new',
    auth: { uid: 'viewer_uid', email: 'viewer@example.com', email_verified: true },
    payload: { name: 'Test Candidate', department: 'NDT', recordStatus: 'Underprocess' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Shadow ghost field injection on candidate create',
    operation: 'create',
    path: 'candidates/cand_ghost',
    auth: { uid: 'manager_uid', email: 'manager@example.com', email_verified: true },
    payload: {
      name: 'Candidate Ghost',
      department: 'NDT',
      recordStatus: 'Underprocess',
      ghostPrivilegeFlag: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Super Admin attempting to delete immutable activity log',
    operation: 'delete',
    path: 'activity_logs/log_001',
    auth: { uid: 'super_uid', email: 'ojingpeteros@gmail.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Backdated client timestamp forgery on candidate create',
    operation: 'create',
    path: 'candidates/cand_fake_time',
    auth: { uid: 'manager_uid', email: 'manager@example.com', email_verified: true },
    payload: {
      name: 'Backdated User',
      department: 'Inspection',
      recordStatus: 'Underprocess',
      createdAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Overwriting immutable createdBy field on update',
    operation: 'update',
    path: 'candidates/cand_001',
    auth: { uid: 'manager_uid', email: 'manager@example.com', email_verified: true },
    payload: { createdBy: 'another_uid' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Unauthorized negative balance on critical position',
    operation: 'create',
    path: 'critical_positions/pos_neg',
    auth: { uid: 'coord_uid', email: 'coord@example.com', email_verified: true },
    payload: {
      position: 'Welding Inspector',
      department: 'QA/QC',
      required: 2,
      balance: -3,
      allowNegativeBalance: false,
      status: 'Open',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Malformed oversized document ID poisoning',
    operation: 'create',
    path: 'candidates/' + 'A'.repeat(200),
    auth: { uid: 'manager_uid', email: 'manager@example.com', email_verified: true },
    payload: { name: 'Poison ID', department: 'NDT', recordStatus: 'Underprocess' },
    expected: 'PERMISSION_DENIED',
  },
];
