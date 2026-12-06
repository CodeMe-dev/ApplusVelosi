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
        <div className="bg-white border border-[#DCE2EC] rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
            Total Registered Users
          </p>
          <p className="mt-1 font-display text-2xl font-bold text-[#0F172A] tabular-nums">
            {summary.total}
          </p>
        </div>
        <div className="bg-white border border-[#DCE2EC] rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
            Active Accounts
          </p>
          <p className="mt-1 font-display text-2xl font-bold text-[#15803D] tabular-nums">
            {summary.active}
          </p>
        </div>
        <div className="bg-white border border-[#DCE2EC] rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
            Pending Approval
          </p>
          <p className="mt-1 font-display text-2xl font-bold text-[#B45309] tabular-nums">
            {summary.pending}
          </p>
        </div>
        <div className="bg-white border border-[#DCE2EC] rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
            Suspended
          </p>
          <p className="mt-1 font-display text-2xl font-bold text-[#DC2626] tabular-nums">
            {summary.suspended}
          </p>
        </div>
      </div>

      {/* Search & Filter */}
      <div className="bg-white border border-[#DCE2EC] rounded-xl p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, email, or department..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-[#DCE2EC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-[#DCE2EC] rounded-lg bg-white"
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
          className="px-3 py-2 text-xs border border-[#DCE2EC] rounded-lg bg-white"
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
      <div className="bg-white border border-[#DCE2EC] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#DCE2EC] text-[11px] uppercase tracking-wider text-[#64748B]">
                <th className="py-3 px-4">User</th>
                <th className="py-3 px-4">Department</th>
                <th className="py-3 px-4">Assigned Role</th>
                <th className="py-3 px-4">Account Status</th>
                <th className="py-3 px-4">Last Updated</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F7] text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-[#64748B]">
                    No user accounts match your filter criteria.
                  </td>
                </tr>
              ) : (
                filtered.map((u) => {
                  const lockedForAdmin =
                    !permissions.canAssignSuperAdmin && u.role === 'Super Admin';
                  return (
                    <tr key={u.uid} className="hover:bg-[#F8FAFC]">
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[#0F172A]">
                          {u.displayName}
                          {u.uid === profile?.uid && (
                            <span className="ml-1.5 text-[11px] font-medium text-[#1D4ED8]">
                              (You)
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-[#64748B]">{u.email}</p>
                      </td>
                      <td className="py-3 px-4 text-[#475569]">{u.department || '—'}</td>
                      <td className="py-3 px-4 font-semibold text-[#0F1E36]">{u.role}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`font-semibold ${
                            u.status === 'Active'
                              ? 'text-[#15803D]'
                              : u.status === 'Pending'
                                ? 'text-[#B45309]'
                                : 'text-[#DC2626]'
                          }`}
                        >
                          {u.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-[#64748B]">
                        {u.updatedAt ? new Date(u.updatedAt).toLocaleString() : '—'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={lockedForAdmin}
                          onClick={() => openEdit(u)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1D4ED8] hover:bg-[#EFF6FF] rounded-lg cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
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
        </div>
      </div>

      {/* Role Permissions Matrix */}
      <div className="bg-white border border-[#DCE2EC] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#DCE2EC]">
          <h3 className="font-display text-sm font-bold text-[#0F172A]">
            Database-Enforced Role Permissions Matrix
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">
            Permissions are enforced at both the interface layer and Cloud Firestore security rules.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#DCE2EC] text-[11px] uppercase tracking-wider text-[#64748B]">
                <th className="py-2.5 px-4">Role</th>
                <th className="py-2.5 px-3 text-center">Edit Candidates</th>
                <th className="py-2.5 px-3 text-center">Transfer / Close</th>
                <th className="py-2.5 px-3 text-center">Reopen Closed</th>
                <th className="py-2.5 px-3 text-center">Critical Pos.</th>
                <th className="py-2.5 px-3 text-center">Excel Import</th>
                <th className="py-2.5 px-3 text-center">Master Data</th>
                <th className="py-2.5 px-3 text-center">Audit Logs</th>
                <th className="py-2.5 px-3 text-center">Users & Settings</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F7] text-xs">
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
                    <td className="py-2.5 px-4 font-semibold text-[#0F172A]">{role}</td>
                    <td className="py-2.5 px-3 text-center">{cell(p.canEditCandidate)}</td>
                    <td className="py-2.5 px-3 text-center">{cell(p.canTransferCandidate)}</td>
                    <td className="py-2.5 px-3 text-center">{cell(p.canReopenCandidate)}</td>
                    <td className="py-2.5 px-3 text-center">
                      {cell(p.canManageCriticalPositions)}
                    </td>
                    <td className="py-2.5 px-3 text-center">{cell(p.canImportExcel)}</td>
                    <td className="py-2.5 px-3 text-center">{cell(p.canManageMasterData)}</td>
                    <td className="py-2.5 px-3 text-center">{cell(p.canViewActivityLogs)}</td>
                    <td className="py-2.5 px-3 text-center">{cell(p.canManageUsers)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit User Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-[#0B1629]/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#DCE2EC] rounded-xl shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-[#DCE2EC] flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-bold text-[#0F172A]">
                  Manage User Permissions
                </h3>
                <p className="text-[11px] text-[#64748B]">{editing.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label="Close modal"
                className="p-1.5 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  Display Name
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[#DCE2EC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  Department
                </label>
                <input
                  type="text"
                  list="user-dept-suggestions"
                  value={editDept}
                  onChange={(e) => setEditDept(e.target.value)}
                  placeholder="e.g. HR & Mobilization"
                  className="w-full px-3 py-2 text-xs border border-[#DCE2EC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                />
                <datalist id="user-dept-suggestions">
                  {departmentChoices.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">Role</label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 text-xs border border-[#DCE2EC] rounded-lg bg-white focus:outline-none focus:border-[#1D4ED8]"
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
                  <label className="block text-xs font-semibold text-[#334155] mb-1">Status</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as UserStatus)}
                    className="w-full px-3 py-2 text-xs border border-[#DCE2EC] rounded-lg bg-white focus:outline-none focus:border-[#1D4ED8]"
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 text-xs font-semibold text-[#475569] hover:bg-[#F1F5F9] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer disabled:opacity-50"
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
