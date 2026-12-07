import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { formatFriendlyFirestoreError } from '../firebase';
import {
  downloadWorkbookTemplate,
  parseExcelWorkbook,
  type WorkbookParsePreview,
} from '../services/excelService';
import { commitConfirmedExcelImport } from '../services/firestoreService';
import { ScrollableTableWrapper } from './ScrollableTableWrapper';

interface ExcelImportModalProps {
  onClose: () => void;
}

export function ExcelImportModal({ onClose }: ExcelImportModalProps) {
  const {
    profile,
    permissions,
    cvTracker,
    candidates,
    newlyJoined,
    closedApplicants,
    criticalPositions,
    masterData,
    settings,
    notify,
  } = useAppData();

  const [parsing, setParsing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [preview, setPreview] = useState<WorkbookParsePreview | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [resultSummary, setResultSummary] = useState<{
    importedCount: number;
    updatedCount: number;
    skippedDuplicates: number;
    errorCount: number;
  } | null>(null);

  async function handleFileSelect(file: File | null) {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.xlsm')) {
      setParseError('Please upload an Excel workbook with .xlsx or .xlsm extension.');
      return;
    }
    setParseError(null);
    setResultSummary(null);
    setParsing(true);
    try {
      const parsed = await parseExcelWorkbook(file, {
        existingCVTracker: cvTracker,
        existingCandidates: candidates,
        existingNewlyJoined: newlyJoined,
        existingClosed: closedApplicants,
        existingCriticalPositions: criticalPositions,
        existingMasterData: masterData,
        settings,
      });
      setPreview(parsed);
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'Unable to parse the selected Excel workbook.'
      );
    } finally {
      setParsing(false);
    }
  }

  function toggleOverwrite(
    bucket:
      | 'cvTrackerRows'
      | 'underprocessRows'
      | 'newlyJoinedRows'
      | 'closedRows'
      | 'criticalPositionRows',
    rowNumber: number
  ) {
    setPreview((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        [bucket]: prev[bucket].map((row) =>
          row.rowNumber === rowNumber
            ? { ...row, overwriteApproved: !row.overwriteApproved }
            : row
        ),
      };
    });
  }

  async function handleConfirmImport() {
    if (!preview || !profile) return;
    setCommitting(true);
    setParseError(null);

    const allRowBuckets = [
      ...preview.cvTrackerRows,
      ...preview.underprocessRows,
      ...preview.newlyJoinedRows,
      ...preview.closedRows,
      ...preview.criticalPositionRows,
    ];
    const skippedDuplicates = allRowBuckets.filter(
      (r) => r.duplicateOfId && !r.overwriteApproved
    ).length;
    const errorCount = allRowBuckets.filter((r) => r.errors.length > 0).length;

    try {
      const res = await commitConfirmedExcelImport(
        profile,
        {
          fileName: preview.fileName,
          cvTrackerRows: preview.cvTrackerRows
            .filter((r) => r.errors.length === 0)
            .map((r) => ({
              data: r.data,
              existingId: r.duplicateOfId,
              overwriteApproved: r.overwriteApproved,
            })),
          underprocessRows: preview.underprocessRows
            .filter((r) => r.errors.length === 0)
            .map((r) => ({
              data: r.data,
              existingId: r.duplicateOfId,
              overwriteApproved: r.overwriteApproved,
            })),
          newlyJoinedRows: preview.newlyJoinedRows
            .filter((r) => r.errors.length === 0)
            .map((r) => ({
              data: r.data,
              existingId: r.duplicateOfId,
              overwriteApproved: r.overwriteApproved,
            })),
          closedRows: preview.closedRows
            .filter((r) => r.errors.length === 0)
            .map((r) => ({
              data: r.data,
              existingId: r.duplicateOfId,
              overwriteApproved: r.overwriteApproved,
            })),
          criticalPositionRows: preview.criticalPositionRows
            .filter((r) => r.errors.length === 0)
            .map((r) => ({
              data: r.data,
              existingId: r.duplicateOfId,
              overwriteApproved: r.overwriteApproved,
            })),
          masterDataRows: preview.masterDataRows.map((m) => ({
            category: m.category,
            value: m.value,
          })),
          skippedDuplicates,
          errorCount,
        },
        permissions.canManageMasterData
      );

      setResultSummary({
        importedCount: res.importedCount,
        updatedCount: res.updatedCount,
        skippedDuplicates,
        errorCount,
      });
      notify(
        'success',
        `Imported ${res.importedCount} new record(s) and updated ${res.updatedCount} approved duplicate(s).`
      );
    } catch (err) {
      setParseError(formatFriendlyFirestoreError(err));
    } finally {
      setCommitting(false);
    }
  }

  const allDuplicates = preview
    ? [
        ...preview.cvTrackerRows
          .filter((r) => r.duplicateOfId)
          .map((r) => ({ bucket: 'cvTrackerRows' as const, label: 'CV Tracker', name: r.data.candidateName || '—', row: r })),
        ...preview.underprocessRows
          .filter((r) => r.duplicateOfId)
          .map((r) => ({ bucket: 'underprocessRows' as const, label: 'Underprocess', name: r.data.name || '—', row: r })),
        ...preview.newlyJoinedRows
          .filter((r) => r.duplicateOfId)
          .map((r) => ({ bucket: 'newlyJoinedRows' as const, label: 'Newly Joined', name: r.data.name || '—', row: r })),
        ...preview.closedRows
          .filter((r) => r.duplicateOfId)
          .map((r) => ({ bucket: 'closedRows' as const, label: 'Closed Applicant', name: r.data.name || '—', row: r })),
        ...preview.criticalPositionRows
          .filter((r) => r.duplicateOfId)
          .map((r) => ({ bucket: 'criticalPositionRows' as const, label: 'Critical Position', name: r.data.position || '—', row: r })),
      ]
    : [];

  const totalErrors = preview
    ? [
        ...preview.cvTrackerRows,
        ...preview.underprocessRows,
        ...preview.newlyJoinedRows,
        ...preview.closedRows,
        ...preview.criticalPositionRows,
      ].filter((r) => r.errors.length > 0).length
    : 0;

  const totalValidReady = preview
    ? [
        ...preview.cvTrackerRows,
        ...preview.underprocessRows,
        ...preview.newlyJoinedRows,
        ...preview.closedRows,
        ...preview.criticalPositionRows,
      ].filter((r) => r.errors.length === 0 && (!r.duplicateOfId || r.overwriteApproved)).length +
      (permissions.canManageMasterData ? preview.masterDataRows.length : 0)
    : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1E1E22]/65 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="excel-import-title"
    >
      <div className="w-full max-w-4xl bg-white border border-[#E3E3E3] rounded-xl shadow-2xl my-auto flex flex-col max-h-[90vh] overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E3E3E3] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <FileSpreadsheet className="w-5 h-5 text-[#C84D00]" />
            <div>
              <h2 id="excel-import-title" className="font-display text-lg font-bold text-[#111111]">
                Excel Workbook Migration (.xlsx / .xlsm)
              </h2>
              <p className="text-xs text-[#646469]">
                Supports CV Tracker (47 columns), Underprocess, Newly Joined, Closed Applicant,
                Critical Position, _CV_Dropdown_Data, and Helper sheets
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Excel import dialog"
            className="p-2 text-[#646469] hover:text-[#111111] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          {parseError && (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]"
            >
              {parseError}
            </div>
          )}

          {resultSummary ? (
            <div className="py-6 max-w-xl mx-auto">
              <div className="flex items-center gap-2 text-[#16A34A] text-sm font-semibold">
                <CheckCircle2 className="w-5 h-5" />
                Workbook Migration Completed
              </div>
              <h3 className="font-display text-xl font-bold text-[#0F172A] mt-2">
                {preview?.fileName} imported into Cloud Firestore
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-5 p-4 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg">
                <div>
                  <p className="text-xs text-[#646469]">New Records</p>
                  <p className="font-mono text-2xl font-bold text-[#111111] tabular-nums mt-1">
                    {resultSummary.importedCount}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#646469]">Updated</p>
                  <p className="font-mono text-2xl font-bold text-[#C84D00] tabular-nums mt-1">
                    {resultSummary.updatedCount}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#646469]">Duplicates Skipped</p>
                  <p className="font-mono text-2xl font-bold text-[#B45309] tabular-nums mt-1">
                    {resultSummary.skippedDuplicates}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#646469]">Row Errors</p>
                  <p className="font-mono text-2xl font-bold text-[#DC2626] tabular-nums mt-1">
                    {resultSummary.errorCount}
                  </p>
                </div>
              </div>
            </div>
          ) : !preview ? (
            <div className="space-y-4">
              <label
                htmlFor="workbook-file-input"
                className="flex flex-col items-center justify-center p-10 border-2 border-dashed border-[#D1D5DB] hover:border-[#FF6900] bg-[#F6F6F6] rounded-xl cursor-pointer transition-colors text-center"
              >
                <Upload className="w-8 h-8 text-[#C84D00] mb-3" />
                <p className="font-display text-sm font-bold text-[#111111]">
                  {parsing
                    ? 'Inspecting workbook sheets and mapping columns...'
                    : 'Upload Mobilization(3).xlsm or .xlsx workbook'}
                </p>
                <p className="text-xs text-[#646469] mt-1.5 max-w-md">
                  Macros are safely ignored. Records are previewed, validated for duplicates, and
                  never written to Firestore until you explicitly confirm.
                </p>
                <input
                  id="workbook-file-input"
                  type="file"
                  accept=".xlsx,.xlsm"
                  disabled={parsing}
                  onChange={(e) => void handleFileSelect(e.target.files?.[0] ?? null)}
                  className="sr-only"
                />
              </label>

              <div className="flex items-center justify-between p-4 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg">
                <div>
                  <p className="text-xs font-semibold text-[#111111]">
                    Need a clean workbook structure?
                  </p>
                  <p className="text-xs text-[#646469] mt-0.5">
                    Download a multi-sheet .xlsx template with exact column headers matching all
                    system modules.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={downloadWorkbookTemplate}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#111111] bg-white border border-[#E3E3E3] hover:bg-[#EEEEEE] rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Template
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Sheet Inspection Table */}
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <h3 className="font-display text-sm font-bold text-[#111111]">
                    1. Detected Worksheets — {preview.fileName}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setPreview(null)}
                    className="text-xs font-semibold text-[#C84D00] hover:underline cursor-pointer"
                  >
                    Choose Another File
                  </button>
                </div>
                <div className="border border-[#E3E3E3] rounded-lg overflow-hidden">
                  <ScrollableTableWrapper
                    scrollClassName="overflow-auto max-h-[280px]"
                    watchKey={preview.sheets.length}
                    ariaLabel="Detected worksheets horizontal scrollbar"
                  >
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 z-20">
                      <tr className="bg-[#F6F6F6] border-b border-[#E3E3E3] text-[#646469]">
                        <th className="text-left font-semibold px-4 py-2.5">Excel Sheet</th>
                        <th className="text-left font-semibold px-4 py-2.5">Target Module</th>
                        <th className="text-right font-semibold px-4 py-2.5">Rows Found</th>
                        <th className="text-right font-semibold px-4 py-2.5">Mapped Columns</th>
                        <th className="text-left font-semibold px-4 py-2.5">Unmapped Headers</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E3E3E3]">
                      {preview.sheets.map((s) => (
                        <tr key={s.sheetName}>
                          <td className="px-4 py-2.5 font-semibold text-[#111111]">{s.sheetName}</td>
                          <td className="px-4 py-2.5 text-[#C84D00] font-medium">
                            {s.module === 'cv_tracker'
                              ? 'CV Tracker'
                              : s.module === 'underprocess'
                                ? 'Underprocess'
                                : s.module === 'newly_joined'
                                  ? 'Newly Joined'
                                  : s.module === 'closed_applicant'
                                    ? 'Closed Applicant'
                                    : s.module === 'critical_position'
                                      ? 'Critical Position'
                                      : s.module === 'master_data'
                                        ? 'Master Data'
                                        : s.module === 'dashboard_reference'
                                          ? 'Reference Only (Skipped)'
                                          : 'Unrecognized (Skipped)'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {s.rowCount}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                            {s.mappedCount} / {s.detectedHeaders.length}
                          </td>
                          <td className="px-4 py-2.5 text-[#646469] max-w-xs truncate">
                            {s.unmappedHeaders.length > 0 ? s.unmappedHeaders.join(', ') : 'None'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </ScrollableTableWrapper>
                </div>
              </div>

              {/* Validation & Preview Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 p-4 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg">
                <div>
                  <p className="text-[11px] text-[#646469]">CV Tracker</p>
                  <p className="font-mono text-lg font-bold text-[#C84D00] tabular-nums">
                    {preview.cvTrackerRows.length}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#646469]">Underprocess</p>
                  <p className="font-mono text-lg font-bold text-[#111111] tabular-nums">
                    {preview.underprocessRows.length}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#646469]">Newly Joined</p>
                  <p className="font-mono text-lg font-bold text-[#111111] tabular-nums">
                    {preview.newlyJoinedRows.length}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#646469]">Closed Applicant</p>
                  <p className="font-mono text-lg font-bold text-[#111111] tabular-nums">
                    {preview.closedRows.length}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#646469]">Critical Positions</p>
                  <p className="font-mono text-lg font-bold text-[#111111] tabular-nums">
                    {preview.criticalPositionRows.length}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#646469]">New Master Options</p>
                  <p className="font-mono text-lg font-bold text-[#C84D00] tabular-nums">
                    {preview.masterDataRows.length}
                  </p>
                </div>
              </div>

              {/* Duplicate Resolution Table */}
              {allDuplicates.length > 0 && (
                <div>
                  <div className="flex items-center gap-2 text-[#B45309] mb-2">
                    <AlertTriangle className="w-4 h-4" />
                    <h3 className="font-display text-sm font-bold">
                      2. Duplicate Records Detected ({allDuplicates.length}) — Skipped by Default
                    </h3>
                  </div>
                  <p className="text-xs text-[#64748B] mb-2">
                    Existing database records will never be overwritten unless you explicitly check
                    Approve Overwrite below.
                  </p>
                  <div className="border border-[#FDE68A] rounded-lg overflow-hidden">
                    <ScrollableTableWrapper
                      scrollClassName="overflow-auto max-h-48"
                      watchKey={allDuplicates.length}
                      ariaLabel="Duplicate records horizontal scrollbar"
                    >
                    <table className="w-full text-xs">
                      <thead className="sticky top-0 z-20">
                        <tr className="bg-[#FFFBEB] border-b border-[#FDE68A] text-[#92400E]">
                          <th className="text-left font-semibold px-3 py-2">Module</th>
                          <th className="text-left font-semibold px-3 py-2">Row</th>
                          <th className="text-left font-semibold px-3 py-2">Record</th>
                          <th className="text-left font-semibold px-3 py-2">Match Reason</th>
                          <th className="text-right font-semibold px-3 py-2">Approve Overwrite</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#FEF3C7]">
                        {allDuplicates.map((d) => (
                          <tr key={`${d.bucket}-${d.row.rowNumber}`}>
                            <td className="px-3 py-2 font-medium">{d.label}</td>
                            <td className="px-3 py-2 font-mono tabular-nums">#{d.row.rowNumber}</td>
                            <td className="px-3 py-2 font-semibold text-[#0F172A]">{d.name}</td>
                            <td className="px-3 py-2 text-[#92400E]">{d.row.duplicateReason}</td>
                            <td className="px-3 py-2 text-right">
                              <input
                                type="checkbox"
                                checked={Boolean(d.row.overwriteApproved)}
                                onChange={() => toggleOverwrite(d.bucket, d.row.rowNumber)}
                                aria-label={`Approve overwrite for ${d.name}`}
                                className="w-4 h-4 accent-[#FF6900] cursor-pointer"
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    </ScrollableTableWrapper>
                  </div>
                </div>
              )}

              {/* Sample Row Preview */}
              {preview.underprocessRows.length > 0 && (
                <div>
                  <h3 className="font-display text-sm font-bold text-[#0F172A] mb-2">
                    Preview (First 5 Underprocess Rows)
                  </h3>
                  <div className="border border-[#DCE2EC] rounded-lg overflow-hidden">
                    <ScrollableTableWrapper
                      scrollClassName="overflow-auto max-h-[260px]"
                      watchKey={preview.underprocessRows.length}
                      ariaLabel="Underprocess preview horizontal scrollbar"
                    >
                    <table className="w-full text-xs">
                      <thead className="sticky top-0 z-20">
                        <tr className="bg-[#F8FAFC] border-b border-[#DCE2EC] text-[#64748B]">
                          <th className="text-left px-3 py-2">Row</th>
                          <th className="text-left px-3 py-2">Name</th>
                          <th className="text-left px-3 py-2">Department</th>
                          <th className="text-left px-3 py-2">Position Disc</th>
                          <th className="text-left px-3 py-2">SALT</th>
                          <th className="text-left px-3 py-2">Validation</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DCE2EC]">
                        {preview.underprocessRows.slice(0, 5).map((r) => (
                          <tr key={r.rowNumber}>
                            <td className="px-3 py-2 font-mono tabular-nums">#{r.rowNumber}</td>
                            <td className="px-3 py-2 font-semibold">{r.data.name || '—'}</td>
                            <td className="px-3 py-2">{r.data.department || '—'}</td>
                            <td className="px-3 py-2">{r.data.positionDisc || '—'}</td>
                            <td className="px-3 py-2 font-mono">{r.data.salt || '—'}</td>
                            <td className="px-3 py-2">
                              {r.errors.length > 0 ? (
                                <span className="text-[#DC2626] font-semibold">
                                  {r.errors.join(', ')}
                                </span>
                              ) : r.duplicateOfId ? (
                                <span className="text-[#B45309]">
                                  {r.overwriteApproved ? 'Will Update' : 'Duplicate (Skip)'}
                                </span>
                              ) : (
                                <span className="text-[#16A34A] font-medium">Ready</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    </ScrollableTableWrapper>
                  </div>
                </div>
              )}

              {totalErrors > 0 && (
                <p className="text-xs text-[#DC2626]">
                  {totalErrors} row(s) have missing mandatory fields and will be skipped
                  automatically.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#E3E3E3] bg-[#F6F6F6] flex items-center justify-between gap-4">
          <p className="text-xs text-[#646469] tabular-nums">
            {preview && !resultSummary
              ? `${totalValidReady} validated record(s) queued for Firestore write.`
              : 'All imports are logged to Activity Logs & Import History.'}
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-[#323233] hover:text-[#111111] cursor-pointer"
            >
              {resultSummary ? 'Done' : 'Cancel'}
            </button>
            {preview && !resultSummary && (
              <button
                type="button"
                disabled={committing || totalValidReady === 0}
                onClick={() => void handleConfirmImport()}
                className="px-5 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                {committing
                  ? 'Importing into Firestore...'
                  : `Confirm Import (${totalValidReady})`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
