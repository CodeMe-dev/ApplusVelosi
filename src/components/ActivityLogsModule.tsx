import { useMemo, useState } from 'react';
import { Activity, Download, FileSpreadsheet, Search, Shield } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { exportGenericReportToExcel } from '../services/excelService';
import { ScrollableTableWrapper } from './ScrollableTableWrapper';

export function ActivityLogsModule() {
  const { activityLogs, importJobs, permissions, notify } = useAppData();

  const [tab, setTab] = useState<'audit' | 'imports'>('audit');
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');

  const moduleOptions = useMemo(
    () => Array.from(new Set(activityLogs.map((l) => l.module).filter(Boolean))).sort(),
    [activityLogs]
  );

  const actionOptions = useMemo(
    () => Array.from(new Set(activityLogs.map((l) => l.action).filter(Boolean))).sort(),
    [activityLogs]
  );

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activityLogs.filter((l) => {
      if (moduleFilter && l.module !== moduleFilter) return false;
      if (actionFilter && l.action !== actionFilter) return false;
      if (q) {
        const hay =
          `${l.userName} ${l.userEmail} ${l.userRole} ${l.action} ${l.module} ${l.recordRef} ${l.previousValue} ${l.updatedValue}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activityLogs, search, moduleFilter, actionFilter]);

  if (!permissions.canViewActivityLogs) {
    return (
      <div className="bg-white border border-[#DCE2EC] rounded-xl p-8 text-center">
        <Shield className="w-8 h-8 text-[#94A3B8] mx-auto mb-2" />
        <h2 className="font-display text-base font-bold text-[#0F172A]">
          Management Access Required
        </h2>
        <p className="text-xs text-[#64748B] mt-1">
          Audit logs are restricted to Recruitment Managers, Administrators, and Super Admins.
        </p>
      </div>
    );
  }

  function handleExportLogs() {
    exportGenericReportToExcel(
      filteredLogs.map((l) => ({
        Timestamp: l.createdAt ? new Date(l.createdAt).toLocaleString() : '',
        User: l.userName,
        Email: l.userEmail,
        Role: l.userRole,
        Module: l.module,
        Action: l.action,
        'Record Ref': l.recordRef,
        'Previous Value': l.previousValue,
        'Updated Value': l.updatedValue,
      })),
      'Activity Logs',
      'activity-audit-logs'
    );
    notify('success', `Exported ${filteredLogs.length} audit log records to Excel.`);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-[#0F172A]">
            Activity Logs & Audit Trail
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Immutable operational history enforced by Firestore rules. Logs cannot be edited or deleted.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex bg-white border border-[#E3E3E3] rounded-lg p-1">
            <button
              type="button"
              onClick={() => setTab('audit')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                tab === 'audit' ? 'bg-[#FF6900] text-[#18181B] font-bold' : 'text-[#646469] hover:bg-[#F6F6F6]'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              System Activity ({activityLogs.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('imports')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                tab === 'imports' ? 'bg-[#FF6900] text-[#18181B] font-bold' : 'text-[#646469] hover:bg-[#F6F6F6]'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Excel Imports ({importJobs.length})
            </button>
          </div>

          {tab === 'audit' && permissions.canExportExcel && (
            <button
              type="button"
              onClick={handleExportLogs}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1E1E22] bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export
            </button>
          )}
        </div>
      </div>

      {tab === 'audit' ? (
        <>
          <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#646469] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by user, record reference, action, or changed values..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
              />
            </div>
            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              className="px-3 py-2 text-xs border border-[#E3E3E3] rounded-lg bg-white focus:outline-none focus:border-[#FF6900]"
            >
              <option value="">All Modules</option>
              {moduleOptions.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <select
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="px-3 py-2 text-xs border border-[#E3E3E3] rounded-lg bg-white focus:outline-none focus:border-[#FF6900]"
            >
              <option value="">All Actions</option>
              {actionOptions.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>

          <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
            <ScrollableTableWrapper
              watchKey={`${tab}-${filteredLogs.length}`}
              ariaLabel="Activity logs table horizontal scrollbar"
            >
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-20">
                  <tr className="bg-[#F6F6F6] border-b border-[#E3E3E3] text-[11px] uppercase tracking-wider text-[#646469]">
                    <th className="py-2.5 px-4">Timestamp</th>
                    <th className="py-2.5 px-4">User · Role</th>
                    <th className="py-2.5 px-4">Module</th>
                    <th className="py-2.5 px-4">Action</th>
                    <th className="py-2.5 px-4">Record Ref</th>
                    <th className="py-2.5 px-4">Change Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3E3E3] text-xs">
                  {filteredLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-[#646469]">
                        No activity logs recorded yet.
                      </td>
                    </tr>
                  ) : (
                    filteredLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-[#F6F6F6] align-top">
                        <td className="py-2.5 px-4 font-mono text-[11px] text-[#646469] whitespace-nowrap">
                          {log.createdAt ? new Date(log.createdAt).toLocaleString() : '—'}
                        </td>
                        <td className="py-2.5 px-4">
                          <p className="font-semibold text-[#111111]">{log.userName}</p>
                          <p className="text-[11px] text-[#646469]">{log.userRole}</p>
                        </td>
                        <td className="py-2.5 px-4 font-medium text-[#323233] whitespace-nowrap">
                          {log.module}
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-[#C84D00] whitespace-nowrap">
                          {log.action}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-[#0F172A]">{log.recordRef}</td>
                        <td className="py-2.5 px-4 text-[#475569] max-w-md">
                          {log.previousValue && (
                            <p className="text-[11px] text-[#64748B]">
                              Prev: {log.previousValue}
                            </p>
                          )}
                          {log.updatedValue && (
                            <p className="text-[11px] text-[#0F172A]">{log.updatedValue}</p>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </ScrollableTableWrapper>
          </div>
        </>
      ) : (
        <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
          <ScrollableTableWrapper
            watchKey={`${tab}-${importJobs.length}`}
            ariaLabel="Import jobs table horizontal scrollbar"
          >
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-20">
                <tr className="bg-[#F6F6F6] border-b border-[#E3E3E3] text-[11px] uppercase tracking-wider text-[#646469]">
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-4">Workbook File</th>
                  <th className="py-2.5 px-4">Imported By</th>
                  <th className="py-2.5 px-4 text-right">Imported</th>
                  <th className="py-2.5 px-4 text-right">Skipped Dup.</th>
                  <th className="py-2.5 px-4 text-right">Errors</th>
                  <th className="py-2.5 px-4">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E3E3] text-xs">
                {importJobs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-[#64748B]">
                      No Excel workbook imports have been completed yet.
                    </td>
                  </tr>
                ) : (
                  importJobs.map((job) => (
                    <tr key={job.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-4 font-mono text-[11px] text-[#64748B] whitespace-nowrap">
                        {job.createdAt ? new Date(job.createdAt).toLocaleString() : '—'}
                      </td>
                      <td className="py-2.5 px-4 font-semibold text-[#0F172A]">{job.fileName}</td>
                      <td className="py-2.5 px-4 text-[#475569]">{job.importedByName}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#15803D] font-semibold">
                        {job.importedCount}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#B45309]">
                        {job.skippedDuplicates}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#DC2626]">
                        {job.errorCount}
                      </td>
                      <td className="py-2.5 px-4 text-[#475569]">{job.summary}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </ScrollableTableWrapper>
        </div>
      )}
    </div>
  );
}
