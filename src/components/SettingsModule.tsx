import { useEffect, useState, type FormEvent } from 'react';
import { Download, FileSpreadsheet, Save, Server } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import {
  BOOTSTRAP_SUPER_ADMIN_EMAIL,
  FIREBASE_DATABASE_ID,
  FIREBASE_PROJECT_ID,
  formatFriendlyFirestoreError,
} from '../firebase';
import { downloadWorkbookTemplate } from '../services/excelService';
import { saveSystemSettings } from '../services/firestoreService';
import type { SystemSettings } from '../types/mobilization';

interface SettingsModuleProps {
  onOpenImportModal: () => void;
}

export function SettingsModule({ onOpenImportModal }: SettingsModuleProps) {
  const { settings, profile, permissions, notify } = useAppData();

  const [form, setForm] = useState<SystemSettings>(settings);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!profile || !permissions.canEditSettings) return;
    setSaving(true);
    try {
      await saveSystemSettings(profile, form);
      notify('success', 'System settings updated and synchronized across all active sessions.');
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5 max-w-4xl">
      <div>
        <h2 className="font-display text-lg font-bold text-[#0F172A]">System Settings</h2>
        <p className="text-xs text-[#64748B] mt-0.5">
          Configure operational thresholds, duplicate detection rules, and Critical Position balance formulas.
        </p>
      </div>

      {/* Operational Configuration Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-[#DCE2EC] rounded-xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[#DCE2EC]">
          <h3 className="font-display text-sm font-bold text-[#0F172A]">
            Operational Rules & Thresholds
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">
            {permissions.canEditSettings
              ? 'Changes apply immediately to dashboards, overdue alerts, and Excel import validation.'
              : 'Read-only view. Only Administrators and Super Admins can modify system settings.'}
          </p>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              Organization Name
            </label>
            <input
              type="text"
              required
              disabled={!permissions.canEditSettings}
              value={form.organizationName}
              onChange={(e) => setForm((f) => ({ ...f, organizationName: e.target.value }))}
              className="w-full px-3 py-2 text-xs border border-[#DCE2EC] rounded-lg focus:outline-none focus:border-[#1D4ED8] disabled:bg-[#F8FAFC] disabled:text-[#64748B]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                Overdue Alert Threshold (Days Elapsed)
              </label>
              <input
                type="number"
                min={1}
                max={365}
                required
                disabled={!permissions.canEditSettings}
                value={form.overdueDaysThreshold}
                onChange={(e) =>
                  setForm((f) => ({ ...f, overdueDaysThreshold: Number(e.target.value) || 30 }))
                }
                className="w-full px-3 py-2 text-xs font-mono border border-[#DCE2EC] rounded-lg focus:outline-none focus:border-[#1D4ED8] disabled:bg-[#F8FAFC]"
              />
              <p className="text-[11px] text-[#64748B] mt-1">
                Candidates in Underprocess exceeding this number of days since interview result are flagged overdue.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">
                Excel Import Duplicate Detection Rule
              </label>
              <select
                disabled={!permissions.canEditSettings}
                value={form.duplicateMatchRule}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    duplicateMatchRule: e.target.value as SystemSettings['duplicateMatchRule'],
                  }))
                }
                className="w-full px-3 py-2 text-xs border border-[#DCE2EC] rounded-lg bg-white focus:outline-none focus:border-[#1D4ED8] disabled:bg-[#F8FAFC]"
              >
                <option value="name_and_salt">Match by SALT Number or Candidate Name</option>
                <option value="name_and_position">Match by Candidate Name + Position</option>
                <option value="salt_only">Match by SALT Number Only</option>
              </select>
              <p className="text-[11px] text-[#64748B] mt-1">
                Duplicates are never overwritten automatically without explicit user approval.
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#334155] mb-1">
              Critical Position Balance Formula
            </label>
            <select
              disabled={!permissions.canEditSettings}
              value={form.balanceFormula}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  balanceFormula: e.target.value as SystemSettings['balanceFormula'],
                }))
              }
              className="w-full px-3 py-2 text-xs border border-[#DCE2EC] rounded-lg bg-white focus:outline-none focus:border-[#1D4ED8] disabled:bg-[#F8FAFC]"
            >
              <option value="required_minus_joined">
                Balance = Required − Arrived/Joined
              </option>
              <option value="required_minus_joined_and_under_hiring">
                Balance = Required − (Arrived/Joined + Under Hiring)
              </option>
            </select>
          </div>

          <label className="flex items-start gap-2.5 text-xs text-[#334155] cursor-pointer">
            <input
              type="checkbox"
              disabled={!permissions.canEditSettings}
              checked={form.allowNegativeBalanceDefault}
              onChange={(e) =>
                setForm((f) => ({ ...f, allowNegativeBalanceDefault: e.target.checked }))
              }
              className="mt-0.5"
            />
            <span>
              Allow negative Critical Position balances by default for authorized Managers and Administrators
            </span>
          </label>
        </div>

        {permissions.canEditSettings && (
          <div className="px-5 py-3.5 bg-[#F8FAFC] border-t border-[#DCE2EC] flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving Settings...' : 'Save Configuration'}
            </button>
          </div>
        )}
      </form>

      {/* Data Migration & Workbook Tools */}
      <div className="bg-white border border-[#DCE2EC] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="font-display text-sm font-bold text-[#0F172A]">
            Excel Workbook Migration (Mobilization(3).xlsm)
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">
            Import live candidate sheets, Critical Positions, and _CV_Dropdown_Data directly into Cloud Firestore or download a clean multi-sheet template.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={downloadWorkbookTemplate}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F1E36] border border-[#DCE2EC] hover:bg-[#F8FAFC] rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download Template
          </button>
          {permissions.canImportExcel && (
            <button
              type="button"
              onClick={onOpenImportModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F1E36] hover:bg-[#182C4D] rounded-lg cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Open Import Wizard
            </button>
          )}
        </div>
      </div>

      {/* Infrastructure Reference */}
      <div className="bg-white border border-[#DCE2EC] rounded-xl p-5">
        <div className="flex items-center gap-2 mb-3">
          <Server className="w-4 h-4 text-[#1D4ED8]" />
          <h3 className="font-display text-sm font-bold text-[#0F172A]">
            Cloud Database & Authentication Environment
          </h3>
        </div>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg">
            <dt className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
              Firebase Project ID
            </dt>
            <dd className="mt-1 font-mono text-[#0F172A] break-all">{FIREBASE_PROJECT_ID}</dd>
          </div>
          <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg">
            <dt className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
              Firestore Database ID
            </dt>
            <dd className="mt-1 font-mono text-[#0F172A] break-all">{FIREBASE_DATABASE_ID}</dd>
          </div>
          <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg">
            <dt className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
              Authentication Mode
            </dt>
            <dd className="mt-1 text-[#0F172A] font-medium">
              Direct Workspace Access (Login Disabled)
            </dd>
          </div>
          <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg">
            <dt className="text-[11px] uppercase tracking-wider text-[#64748B] font-semibold">
              Bootstrap Super Admin
            </dt>
            <dd className="mt-1 font-mono text-[#0F172A] break-all">
              {BOOTSTRAP_SUPER_ADMIN_EMAIL}
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
