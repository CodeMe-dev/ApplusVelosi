import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Building2,
  Check,
  CloudUpload,
  Copy,
  Download,
  Loader2,
  Mail,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import { formatFriendlyFirestoreError } from '../firebase';
import { exportDepartmentDirectoryToExcel } from '../services/excelService';
import {
  createDepartmentDirectoryRecord,
  deleteDepartmentDirectoryRecord,
  seedDepartmentDirectoryBaseline,
  updateDepartmentDirectoryRecord,
} from '../services/firestoreService';
import {
  DEPARTMENT_MEMBER_ROLES,
  EMPTY_DEPARTMENT_DIRECTORY_FIELDS,
  type DepartmentDirectoryBaseFields,
  type DepartmentDirectoryRecord,
  type DepartmentMemberRole,
} from '../types/mobilization';
import {
  capitalizeUserTextOnCommit,
  mergeUniqueDropdownOptions,
} from '../utils/textFormat';
import { ScrollableTableWrapper } from './ScrollableTableWrapper';
import { SmartDroplistControl } from './SmartDroplistControl';

interface DepartmentDirectoryModuleProps {
  initialSelectedId?: string | null;
  onClearInitialSelection?: () => void;
}

const ROLE_ORDER: Record<DepartmentMemberRole, number> = {
  HOD: 1,
  Manager: 2,
  Member: 3,
};

function getRoleBadgeStyle(role: DepartmentMemberRole): string {
  if (role === 'HOD') {
    return 'bg-[#FFF4ED] text-[#C84D00] border-[#FED7AA]';
  }
  if (role === 'Manager') {
    return 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]';
  }
  return 'bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]';
}

export function DepartmentDirectoryModule({
  initialSelectedId,
  onClearInitialSelection,
}: DepartmentDirectoryModuleProps) {
  const {
    departmentDirectory,
    getDropdownOptions,
    profile,
    permissions,
    notify,
  } = useAppData();

  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [syncingBaseline, setSyncingBaseline] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Add / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DepartmentDirectoryRecord | null>(null);
  const [form, setForm] = useState<DepartmentDirectoryBaseFields>(
    EMPTY_DEPARTMENT_DIRECTORY_FIELDS
  );
  const [saving, setSaving] = useState(false);

  // Delete Modal
  const [deleting, setDeleting] = useState<DepartmentDirectoryRecord | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const isBaseline = departmentDirectory.length === 0;

  const activeRows: DepartmentDirectoryRecord[] = useMemo(() => {
    if (!isBaseline) return departmentDirectory;
    return DEPARTMENT_DIRECTORY_SEED.map((row) => ({
      ...row,
      id: `dept_${String(row.rowOrder).padStart(4, '0')}`,
      createdBy: 'baseline',
      updatedBy: 'baseline',
      createdAt: '',
      updatedAt: '',
    }));
  }, [isBaseline, departmentDirectory]);

  // Distinct departments preserving natural directory order
  const departmentSummary = useMemo(() => {
    const map = new Map<
      string,
      { name: string; total: number; hod: number; manager: number; member: number }
    >();
    for (const row of activeRows) {
      const deptName = row.department.trim() || 'Unassigned';
      let entry = map.get(deptName);
      if (!entry) {
        entry = { name: deptName, total: 0, hod: 0, manager: 0, member: 0 };
        map.set(deptName, entry);
      }
      entry.total += 1;
      if (row.role === 'HOD') entry.hod += 1;
      else if (row.role === 'Manager') entry.manager += 1;
      else entry.member += 1;
    }
    return Array.from(map.values());
  }, [activeRows]);

  const departmentSuggestions = useMemo(
    () =>
      mergeUniqueDropdownOptions(
        departmentSummary.map((d) => d.name),
        getDropdownOptions('departments')
      ),
    [departmentSummary, getDropdownOptions]
  );

  const kpis = useMemo(() => {
    const hodCount = activeRows.filter((r) => r.role === 'HOD').length;
    const managerCount = activeRows.filter((r) => r.role === 'Manager').length;
    const memberCount = activeRows.filter((r) => r.role === 'Member').length;
    return {
      totalContacts: activeRows.length,
      totalDepartments: departmentSummary.length,
      hodCount,
      managerCount,
      memberCount,
    };
  }, [activeRows, departmentSummary.length]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeRows
      .filter((row) => {
        if (deptFilter !== 'ALL' && row.department !== deptFilter) return false;
        if (roleFilter !== 'ALL' && row.role !== roleFilter) return false;
        if (q) {
          const hay =
            `${row.name} ${row.email} ${row.department} ${row.role} ${row.notes}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (deptFilter === 'ALL') {
          if (a.rowOrder !== b.rowOrder) return a.rowOrder - b.rowOrder;
        }
        const roleDiff = ROLE_ORDER[a.role] - ROLE_ORDER[b.role];
        if (roleDiff !== 0) return roleDiff;
        return a.name.localeCompare(b.name);
      });
  }, [activeRows, deptFilter, roleFilter, search]);

  useEffect(() => {
    if (!initialSelectedId) return;
    const match = activeRows.find((r) => r.id === initialSelectedId);
    if (match) {
      setDeptFilter(match.department || 'ALL');
      if (permissions.canManageDepartmentDirectory) {
        setEditing(match);
        setForm({
          rowOrder: match.rowOrder,
          srNo: match.srNo,
          department: match.department,
          role: match.role,
          name: match.name,
          email: match.email,
          notes: match.notes,
        });
        setModalOpen(true);
      }
      onClearInitialSelection?.();
    }
  }, [
    initialSelectedId,
    activeRows,
    permissions.canManageDepartmentDirectory,
    onClearInitialSelection,
  ]);

  async function ensureSeededIfNeeded(): Promise<boolean> {
    if (!isBaseline || !profile) return true;
    await seedDepartmentDirectoryBaseline(profile, DEPARTMENT_DIRECTORY_SEED);
    return true;
  }

  async function handleSaveBaselineToCloud() {
    if (!profile || !permissions.canManageDepartmentDirectory) return;
    setSyncingBaseline(true);
    try {
      const count = await seedDepartmentDirectoryBaseline(
        profile,
        DEPARTMENT_DIRECTORY_SEED
      );
      notify('success', `Saved ${count} Department contacts to Cloud Firestore.`);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSyncingBaseline(false);
    }
  }

  function openAddModal() {
    const nextOrder =
      activeRows.reduce((max, r) => Math.max(max, r.rowOrder), 0) + 1;
    setEditing(null);
    setForm({
      ...EMPTY_DEPARTMENT_DIRECTORY_FIELDS,
      rowOrder: nextOrder,
      srNo: String(nextOrder),
      department: deptFilter !== 'ALL' ? deptFilter : '',
      role: roleFilter !== 'ALL' ? (roleFilter as DepartmentMemberRole) : 'Member',
    });
    setModalOpen(true);
  }

  function openEditModal(record: DepartmentDirectoryRecord) {
    setEditing(record);
    setForm({
      rowOrder: record.rowOrder,
      srNo: record.srNo,
      department: record.department,
      role: record.role,
      name: record.name,
      email: record.email,
      notes: record.notes,
    });
    setModalOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!profile || !permissions.canManageDepartmentDirectory) return;
    if (!form.department.trim() || !form.name.trim() || !form.email.trim()) {
      notify('error', 'Department, Name, and Email are required.');
      return;
    }

    setSaving(true);
    try {
      await ensureSeededIfNeeded();
      const normalizedForm: DepartmentDirectoryBaseFields = {
        ...form,
        department: capitalizeUserTextOnCommit(form.department),
        name: capitalizeUserTextOnCommit(form.name),
        notes: capitalizeUserTextOnCommit(form.notes),
      };
      if (editing) {
        await updateDepartmentDirectoryRecord(profile, editing, normalizedForm);
        notify('success', `Updated ${normalizedForm.name} in ${normalizedForm.department}.`);
      } else {
        await createDepartmentDirectoryRecord(profile, normalizedForm);
        notify('success', `Added ${normalizedForm.name} to ${normalizedForm.department}.`);
      }
      setModalOpen(false);
      setEditing(null);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!profile || !deleting || !permissions.canManageDepartmentDirectory) return;
    setDeletingBusy(true);
    try {
      await ensureSeededIfNeeded();
      await deleteDepartmentDirectoryRecord(profile, deleting);
      notify('success', `Removed ${deleting.name} from ${deleting.department}.`);
      setDeleting(null);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setDeletingBusy(false);
    }
  }

  async function copyText(text: string, key: string, label: string) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      notify('success', label);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      notify('error', 'Clipboard copy failed. Please copy manually.');
    }
  }

  function handleCopyFilteredDistribution() {
    const valid = filteredRows.filter((r) => r.email.trim().length > 0);
    if (valid.length === 0) {
      notify('info', 'No email addresses in the current filter.');
      return;
    }
    const formatted = valid.map((r) => `${r.name} <${r.email}>`).join('; ');
    void copyText(
      formatted,
      'bulk_emails',
      `Copied ${valid.length} email recipient${valid.length === 1 ? '' : 's'} to clipboard.`
    );
  }

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#FFF4ED] border border-[#FED7AA] flex items-center justify-center text-[#C84D00]">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-[#111111]">
                Department Stakeholder Directory
              </h2>
              <p className="text-xs text-[#646469]">
                Centralized Department database (HOD, Manager, and Member routing contacts) for notifications and workflow automation.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isBaseline && permissions.canManageDepartmentDirectory && (
            <button
              type="button"
              disabled={syncingBaseline}
              onClick={handleSaveBaselineToCloud}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#C84D00] bg-[#FFF4ED] border border-[#FED7AA] hover:bg-[#FFEDD5] rounded-lg cursor-pointer disabled:opacity-60"
            >
              {syncingBaseline ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CloudUpload className="w-3.5 h-3.5" />
              )}
              Save Baseline to Cloud
            </button>
          )}

          <button
            type="button"
            onClick={handleCopyFilteredDistribution}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#323233] bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
          >
            {copiedKey === 'bulk_emails' ? (
              <Check className="w-3.5 h-3.5 text-[#15803D]" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-[#646469]" />
            )}
            Copy Filtered Emails ({filteredRows.length})
          </button>

          {permissions.canExportExcel && (
            <button
              type="button"
              onClick={() => exportDepartmentDirectoryToExcel(filteredRows)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#323233] bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#646469]" />
              Export Excel
            </button>
          )}

          {permissions.canManageDepartmentDirectory && (
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#FF6900] hover:bg-[#E05D00] rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Contact
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#646469]">
              Total Contacts
            </p>
            <p className="mt-1 font-display text-2xl font-bold text-[#111111]">
              {kpis.totalContacts}
            </p>
          </div>
          <div className="w-10 h-10 rounded-lg bg-[#F6F6F6] flex items-center justify-center text-[#323233]">
            <Users className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#646469]">
              Departments
            </p>
            <p className="mt-1 font-display text-2xl font-bold text-[#111111]">
              {kpis.totalDepartments}
            </p>
          </div>
          <div className="w-10 h-10 rounded-lg bg-[#FFF4ED] flex items-center justify-center text-[#C84D00]">
            <Building2 className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#646469]">
              Heads of Dept (HOD)
            </p>
            <p className="mt-1 font-display text-2xl font-bold text-[#C84D00]">
              {kpis.hodCount}
            </p>
          </div>
          <div className="w-10 h-10 rounded-lg bg-[#FFF4ED] flex items-center justify-center text-[#C84D00]">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#646469]">
              Managers / Members
            </p>
            <p className="mt-1 font-display text-2xl font-bold text-[#111111]">
              {kpis.managerCount} / {kpis.memberCount}
            </p>
          </div>
          <div className="w-10 h-10 rounded-lg bg-[#EFF6FF] flex items-center justify-center text-[#1D4ED8]">
            <Mail className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Department Filter Strip */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setDeptFilter('ALL')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
              deptFilter === 'ALL'
                ? 'bg-[#2C2C31] text-white border-[#2C2C31]'
                : 'bg-[#F6F6F6] text-[#323233] border-[#E3E3E3] hover:bg-[#ECECEE]'
            }`}
          >
            All Departments ({activeRows.length})
          </button>
          {departmentSummary.map((dept) => {
            const active = deptFilter === dept.name;
            return (
              <button
                key={dept.name}
                type="button"
                onClick={() => setDeptFilter(active ? 'ALL' : dept.name)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#FF6900] text-white border-[#FF6900]'
                    : 'bg-white text-[#323233] border-[#E3E3E3] hover:bg-[#FFF4ED] hover:border-[#FED7AA]'
                }`}
              >
                {dept.name} ({dept.total})
              </button>
            );
          })}
        </div>

        {/* Search & Role Filters */}
        <div className="flex flex-col sm:flex-row gap-3 pt-1">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#646469] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, email, department, role, or notes..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            aria-label="Filter by role"
            className="px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
          >
            <option value="ALL">All Roles</option>
            {DEPARTMENT_MEMBER_ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>

          {(search || deptFilter !== 'ALL' || roleFilter !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setDeptFilter('ALL');
                setRoleFilter('ALL');
              }}
              className="px-3 py-2 text-xs font-semibold text-[#646469] hover:text-[#111111] border border-[#E3E3E3] rounded-lg cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Directory Table */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E3E3E3] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="font-display text-sm font-bold text-[#111111]">
              {deptFilter === 'ALL' ? 'All Department Contacts' : `${deptFilter} Directory`}
            </h3>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#F6F6F6] text-[#323233] border border-[#E3E3E3]">
              {filteredRows.length} shown
            </span>
          </div>
          {isBaseline && (
            <span className="text-[11px] font-medium text-[#C84D00] bg-[#FFF4ED] border border-[#FED7AA] px-2.5 py-0.5 rounded">
              Baseline Preview (auto-saves to Cloud on first edit or via Save Baseline)
            </span>
          )}
        </div>

        <ScrollableTableWrapper
          watchKey={`${filteredRows.length}-${deptFilter}-${roleFilter}`}
          ariaLabel="Department directory horizontal scrollbar"
        >
          <table className="w-full text-left border-collapse min-w-[820px]">
            <thead className="sticky top-0 z-20">
              <tr className="bg-[#F6F6F6] border-b border-[#E3E3E3] text-[11px] uppercase tracking-wider text-[#646469]">
                <th className="py-2.5 px-3 w-16 sticky left-0 z-30 bg-[#F6F6F6] border-r border-[#E3E3E3]">
                  Sr.
                </th>
                <th className="py-2.5 px-4 min-w-[210px] sticky left-16 z-30 bg-[#F6F6F6] border-r border-[#E3E3E3]">
                  Name
                </th>
                <th className="py-2.5 px-4 min-w-[160px]">Department</th>
                <th className="py-2.5 px-4 w-32">Role</th>
                <th className="py-2.5 px-4 min-w-[260px]">Email</th>
                <th className="py-2.5 px-4 min-w-[200px]">Notes</th>
                {permissions.canManageDepartmentDirectory && (
                  <th className="py-2.5 px-4 w-32 text-right sticky right-0 z-30 bg-[#F6F6F6] border-l border-[#E3E3E3]">
                    Actions
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E3E3] text-xs">
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={permissions.canManageDepartmentDirectory ? 7 : 6}
                    className="py-12 text-center text-[#646469]"
                  >
                    No department contacts match the selected filters.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row, index) => (
                  <tr key={row.id} className="group hover:bg-[#F8FAFC]">
                    <td className="py-2.5 px-3 font-mono text-[#646469] sticky left-0 z-10 bg-white group-hover:bg-[#F8FAFC] border-r border-[#E3E3E3]">
                      {row.srNo || String(index + 1)}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-[#111111] sticky left-16 z-10 bg-white group-hover:bg-[#F8FAFC] border-r border-[#E3E3E3]">
                      {row.name}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-[#323233]">
                      {row.department}
                    </td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold border ${getRoleBadgeStyle(
                          row.role
                        )}`}
                      >
                        {row.role}
                      </span>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="flex items-center gap-2">
                        <a
                          href={`mailto:${row.email}`}
                          className="text-[#1D4ED8] hover:underline font-mono text-[11px] truncate max-w-[220px]"
                          title={row.email}
                        >
                          {row.email}
                        </a>
                        <button
                          type="button"
                          onClick={() =>
                            void copyText(
                              `${row.name} <${row.email}>`,
                              row.id,
                              `Copied ${row.name}'s email.`
                            )
                          }
                          aria-label={`Copy ${row.email}`}
                          className="p-1 text-[#646469] hover:text-[#111111] rounded hover:bg-[#E2E8F0]/60 cursor-pointer shrink-0"
                        >
                          {copiedKey === row.id ? (
                            <Check className="w-3.5 h-3.5 text-[#15803D]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-[#646469]">
                      {row.notes || '—'}
                    </td>
                    {permissions.canManageDepartmentDirectory && (
                      <td className="py-2.5 px-4 text-right sticky right-0 z-10 bg-white group-hover:bg-[#F8FAFC] border-l border-[#E3E3E3]">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(row)}
                            title="Edit contact"
                            className="p-1.5 text-[#323233] hover:text-[#C84D00] hover:bg-[#FFF4ED] rounded-lg cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleting(row)}
                            title="Delete contact"
                            className="p-1.5 text-[#646469] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </ScrollableTableWrapper>
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-[#1E1E22]/65 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-xl shadow-2xl max-w-lg w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-bold text-[#111111]">
                  {editing ? 'Edit Department Contact' : 'Add Department Contact'}
                </h3>
                <p className="text-[11px] text-[#646469]">
                  Assign HOD, Manager, or Member contact details to a department.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setEditing(null);
                }}
                aria-label="Close modal"
                className="p-1.5 text-[#646469] hover:text-[#111111] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#646469] mb-1">
                    Department *
                  </label>
                  <SmartDroplistControl
                    value={form.department}
                    options={departmentSuggestions}
                    onChange={(nextVal) =>
                      setForm((prev) => ({ ...prev, department: nextVal }))
                    }
                    placeholder="Select Department..."
                    customPlaceholder="e.g., TSS, NDT, Power & Renewables"
                    required
                    allowSingleDropdown={false}
                    inputClassName="px-3 py-2 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#646469] mb-1">
                    Role *
                  </label>
                  <select
                    value={form.role}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        role: e.target.value as DepartmentMemberRole,
                      }))
                    }
                    className="w-full px-3 py-2 text-xs border border-[#E3E3E3] rounded-lg bg-white focus:outline-none focus:border-[#FF6900]"
                  >
                    {DEPARTMENT_MEMBER_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#646469] mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={form.name}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, name: e.target.value }))
                    }
                    onBlur={(e) => {
                      const formatted = capitalizeUserTextOnCommit(e.target.value);
                      if (formatted !== e.target.value) {
                        setForm((prev) => ({ ...prev, name: formatted }));
                      }
                    }}
                    placeholder="e.g., Mustafa Al Ali"
                    className="w-full px-3 py-2 text-xs border border-[#E3E3E3] rounded-lg capitalize focus:outline-none focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#646469] mb-1">
                    Sr. No.
                  </label>
                  <input
                    type="text"
                    maxLength={20}
                    value={form.srNo}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, srNo: e.target.value }))
                    }
                    placeholder="Auto"
                    className="w-full px-3 py-2 text-xs font-mono border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#646469] mb-1">
                  Email Address *
                </label>
                <input
                  type="email"
                  required
                  maxLength={160}
                  value={form.email}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, email: e.target.value }))
                  }
                  placeholder="e.g., Mustafa.alali@e.applus.com"
                  className="w-full px-3 py-2 text-xs font-mono border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#646469] mb-1">
                  Notes / Scope
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={form.notes}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, notes: e.target.value }))
                  }
                  onBlur={(e) => {
                    const formatted = capitalizeUserTextOnCommit(e.target.value);
                    if (formatted !== e.target.value) {
                      setForm((prev) => ({ ...prev, notes: formatted }));
                    }
                  }}
                  placeholder="Optional routing notes or escalation scope..."
                  className="w-full px-3 py-2 text-xs border border-[#E3E3E3] rounded-lg capitalize focus:outline-none focus:border-[#FF6900]"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setModalOpen(false);
                    setEditing(null);
                  }}
                  className="px-4 py-2 text-xs font-semibold text-[#646469] hover:text-[#111111] border border-[#E3E3E3] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#FF6900] hover:bg-[#E05D00] rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {editing ? 'Save Changes' : 'Add Contact'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleting && (
        <div className="fixed inset-0 z-50 bg-[#1E1E22]/65 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-xl shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-[#111111]">
                Delete Department Contact
              </h3>
              <button
                type="button"
                onClick={() => setDeleting(null)}
                aria-label="Close modal"
                className="p-1.5 text-[#646469] hover:text-[#111111] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-[#323233]">
              <p>
                Are you sure you want to remove{' '}
                <strong className="text-[#111111]">{deleting.name}</strong> from{' '}
                <strong className="text-[#111111]">{deleting.department}</strong>?
              </p>
              <div className="p-3 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg space-y-1">
                <p>
                  <span className="text-[#646469]">Role:</span>{' '}
                  <strong>{deleting.role}</strong>
                </p>
                <p>
                  <span className="text-[#646469]">Email:</span>{' '}
                  <span className="font-mono">{deleting.email}</span>
                </p>
              </div>
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleting(null)}
                  className="px-4 py-2 text-xs font-semibold text-[#646469] hover:text-[#111111] border border-[#E3E3E3] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletingBusy}
                  onClick={handleConfirmDelete}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {deletingBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Delete Contact
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
