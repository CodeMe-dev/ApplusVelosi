import { useMemo, useState, type FormEvent } from 'react';
import { Check, Pencil, Save, Search, Shield, X } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { formatFriendlyFirestoreError } from '../firebase';
import { updateUserRoleAndStatus } from '../services/firestoreService';
import {
  getRolePermissions,
  USER_ROLES,
  type UserProfile,
  type UserRole,
  type UserStatus,
} from '../types/mobilization';
import { ScrollableTableWrapper } from './ScrollableTableWrapper';

const STATUS_OPTIONS: UserStatus[] = ['Active', 'Pending', 'Suspended'];

export function UserManagementModule() {
  const { usersList, profile, permissions, getDropdownOptions, notify } = useAppData();

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editDept, setEditDept] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('Viewer');
  const [editStatus, setEditStatus] = useState<UserStatus>('Pending');
  const [saving, setSaving] = useState(false);

  const summary = useMemo(
    () => ({
      total: usersList.length,
      active: usersList.filter((u) => u.status === 'Active').length,
      pending: usersList.filter((u) => u.status === 'Pending').length,
      suspended: usersList.filter((u) => u.status === 'Suspended').length,
    }),
    [usersList]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return usersList.filter((u) => {
      if (roleFilter && u.role !== roleFilter) return false;
      if (statusFilter && u.status !== statusFilter) return false;
      if (q) {
        const hay = `${u.displayName} ${u.email} ${u.department} ${u.role}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [usersList, search, roleFilter, statusFilter]);

  if (!permissions.canManageUsers) {
    return (
      <div className="bg-white border border-[#DCE2EC] rounded-xl p-8 text-center">
        <Shield className="w-8 h-8 text-[#94A3B8] mx-auto mb-2" />
        <h2 className="font-display text-base font-bold text-[#0F172A]">
          Administrator Access Required
        </h2>
        <p className="text-xs text-[#64748B] mt-1">
          Only Super Admins and Administrators can manage system user accounts and roles.
        </p>
      </div>
    );
  }

  function openEdit(target: UserProfile) {
    setEditing(target);
    setEditName(target.displayName);
    setEditDept(target.department || '');
    setEditRole(target.role);
    setEditStatus(target.status);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!profile || !editing) return;

    if (editing.uid === profile.uid && editStatus !== 'Active') {
      notify('error', 'You cannot suspend or deactivate your own active session.');
      return;
    }
    if (
      !permissions.canAssignSuperAdmin &&
      (editing.role === 'Super Admin' || editRole === 'Super Admin')
    ) {
      notify('error', 'Only a Super Admin can modify or assign the Super Admin role.');
      return;
    }

    setSaving(true);
    try {
      await updateUserRoleAndStatus(profile, editing, {
        displayName: editName.trim() || editing.displayName,
        department: editDept.trim(),
        role: editRole,
        status: editStatus,
      });
      notify('success', `Updated access permissions for ${editing.email}.`);
      setEditing(null);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSaving(false);
    }
  }

  const departmentChoices = getDropdownOptions('departments', editDept);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-lg font-bold text-[#0F172A]">
          User Management & Access Control
        </h2>
        <p className="text-xs text-[#64748B] mt-0.5">
          New users who sign in with Google start in Pending status until approved and assigned an operational role.
        </p>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E3E3E3] rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#646469]">
            Total Registered Users
          </p>
          <p className="mt-1 font-display text-2xl font-bold text-[#111111] tabular-nums">
            {summary.total}
          </p>
        </div>
        <div className="bg-white border border-[#E3E3E3] rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#646469]">
            Active Accounts
          </p>
          <p className="mt-1 font-display text-2xl font-bold text-[#15803D] tabular-nums">
            {summary.active}
          </p>
        </div>
        <div className="bg-white border border-[#E3E3E3] rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#646469]">
            Pending Approval
          </p>
          <p className="mt-1 font-display text-2xl font-bold text-[#C84D00] tabular-nums">
            {summary.pending}
          </p>
        </div>
        <div className="bg-white border border-[#E3E3E3] rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#646469]">
            Suspended
          </p>
          <p className="mt-1 font-display text-2xl font-bold text-[#DC2626] tabular-nums">
            {summary.suspended}
          </p>
        </div>
      </div>

      {/* Search & Filter */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#646469] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, email, or department..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-[#E3E3E3] rounded-lg bg-white focus:outline-none focus:border-[#FF6900]"
        >
          <option value="">All Roles</option>
          {USER_ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-[#E3E3E3] rounded-lg bg-white focus:outline-none focus:border-[#FF6900]"
        >
          <option value="">All Statuses</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {/* Users Table */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
        <ScrollableTableWrapper
          watchKey={filtered.length}
          ariaLabel="Users table horizontal scrollbar"
        >
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-20">
              <tr className="bg-[#F6F6F6] border-b border-[#E3E3E3] text-[11px] uppercase tracking-wider text-[#646469]">
                <th className="py-3 px-4">User</th>
                <th className="py-3 px-4">Department</th>
                <th className="py-3 px-4">Assigned Role</th>
                <th className="py-3 px-4">Account Status</th>
                <th className="py-3 px-4">Last Updated</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E3E3] text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[#646469]">
                    No user accounts match your filter criteria.
                  </td>
                </tr>
              ) : (
                filtered.map((u) => {
                  const lockedForAdmin =
                    !permissions.canAssignSuperAdmin && u.role === 'Super Admin';
                  return (
                    <tr key={u.uid} className="hover:bg-[#F6F6F6]">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[#111111]">
                          {u.displayName}
                          {u.uid === profile?.uid && (
                            <span className="ml-1.5 text-[11px] font-medium text-[#C84D00]">
                              (You)
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-[#646469]">{u.email}</p>
                      </td>
                      <td className="py-3 px-4 text-[#646469]">{u.department || '—'}</td>
                      <td className="py-3 px-4 font-semibold text-[#1E1E22]">{u.role}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`font-semibold ${
                            u.status === 'Active'
                              ? 'text-[#15803D]'
                              : u.status === 'Pending'
                                ? 'text-[#C84D00]'
                                : 'text-[#DC2626]'
                          }`}
                        >
                          {u.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-[#646469]">
                        {u.updatedAt ? new Date(u.updatedAt).toLocaleString() : '—'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={lockedForAdmin}
                          onClick={() => openEdit(u)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#C84D00] hover:bg-[#FFF4ED] rounded-lg cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Manage
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </ScrollableTableWrapper>
      </div>

      {/* Role Permissions Matrix */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E3E3E3]">
          <h3 className="font-display text-sm font-bold text-[#111111]">
            Database-Enforced Role Permissions Matrix
          </h3>
          <p className="text-xs text-[#646469] mt-0.5">
            Permissions are enforced at both the interface layer and Cloud Firestore security rules.
          </p>
        </div>
        <ScrollableTableWrapper
          watchKey={USER_ROLES.length}
          ariaLabel="Role permissions matrix horizontal scrollbar"
        >
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-20">
              <tr className="bg-[#F6F6F6] border-b border-[#E3E3E3] text-[11px] uppercase tracking-wider text-[#646469]">
                <th className="py-2.5 px-4">Role</th>
                <th className="py-2.5 px-3 text-center">Edit Candidates</th>
                <th className="py-2.5 px-3 text-center">Transfer / Close</th>
                <th className="py-2.5 px-3 text-center">Reopen Closed</th>
                <th className="py-2.5 px-3 text-center">Critical Pos.</th>
                <th className="py-2.5 px-3 text-center">Excel Import</th>
                <th className="py-2.5 px-3 text-center">Master Data</th>
                <th className="py-2.5 px-3 text-center">Department</th>
                <th className="py-2.5 px-3 text-center">Audit Logs</th>
                <th className="py-2.5 px-3 text-center">Users & Settings</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E3E3] text-xs">
              {USER_ROLES.map((role) => {
                const p = getRolePermissions(role);
                const cell = (allowed: boolean) =>
                  allowed ? (
                    <Check className="w-4 h-4 text-[#15803D] mx-auto" />
                  ) : (
                    <span className="text-[#CBD5E1]">—</span>
                  );
                return (
                  <tr key={role}>
                    <td className="py-2.5 px-4 font-semibold text-[#111111]">{role}</td>
                    <td className="py-2.5 px-3 text-center">{cell(p.canEditCandidate)}</td>
                    <td className="py-2.5 px-3 text-center">{cell(p.canTransferCandidate)}</td>
                    <td className="py-2.5 px-3 text-center">{cell(p.canReopenCandidate)}</td>
                    <td className="py-2.5 px-3 text-center">
                      {cell(p.canManageCriticalPositions)}
                    </td>
                    <td className="py-2.5 px-3 text-center">{cell(p.canImportExcel)}</td>
                    <td className="py-2.5 px-3 text-center">{cell(p.canManageMasterData)}</td>
                    <td className="py-2.5 px-3 text-center">
                      {cell(p.canManageDepartmentDirectory)}
                    </td>
                    <td className="py-2.5 px-3 text-center">{cell(p.canViewActivityLogs)}</td>
                    <td className="py-2.5 px-3 text-center">{cell(p.canManageUsers)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </ScrollableTableWrapper>
      </div>

      {/* Edit User Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-[#1E1E22]/65 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-xl shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-bold text-[#111111]">
                  Manage User Permissions
                </h3>
                <p className="text-[11px] text-[#646469]">{editing.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label="Close modal"
                className="p-1.5 text-[#646469] hover:text-[#111111] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#323233] mb-1">
                  Display Name
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#323233] mb-1">
                  Department
                </label>
                <input
                  type="text"
                  list="user-dept-suggestions"
                  value={editDept}
                  onChange={(e) => setEditDept(e.target.value)}
                  placeholder="e.g. Recruitment, HR, TSS"
                  className="w-full px-3 py-2 text-xs border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                />
                <datalist id="user-dept-suggestions">
                  {departmentChoices.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#323233] mb-1">Role</label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 text-xs border border-[#E3E3E3] rounded-lg bg-white focus:outline-none focus:border-[#FF6900]"
                  >
                    {USER_ROLES.filter(
                      (r) => permissions.canAssignSuperAdmin || r !== 'Super Admin'
                    ).map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#323233] mb-1">Status</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as UserStatus)}
                    className="w-full px-3 py-2 text-xs border border-[#E3E3E3] rounded-lg bg-white focus:outline-none focus:border-[#FF6900]"
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2 border-t border-[#E3E3E3]">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 text-xs font-semibold text-[#646469] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Saving...' : 'Save Permissions'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
