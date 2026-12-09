import { useEffect, useMemo, useRef, useState } from 'react';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import { renderAsync } from 'docx-preview';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Database,
  Download,
  FileText,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Printer,
  Search,
  Sparkles,
  Table2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  findAutoMatchingColumn,
  inspectDocxPlaceholders,
  populateDocxBuffer,
  replacePlaceholdersInText,
} from '../utils/docxTemplateEngine';
import { useAppData } from '../context/AppDataContext';
import { formatFriendlyFirestoreError } from '../firebase';
import {
  bulkImportSampleRows,
  createSampleRow,
  createSampleStarterExample,
  createSampleTable,
  deleteSampleRow,
  deleteSampleTable,
  updateSampleRow,
  updateSampleTable,
  saveSampleDocumentTemplate,
  deleteSampleDocumentTemplate,
} from '../services/firestoreService';
import type {
  SampleColumnDef,
  SampleColumnType,
  SampleTableKind,
  SampleTableRecord,
  SampleTableRowRecord,
} from '../types/mobilization';
import { isDepartmentOnlyUserProfile } from '../config/departmentModules';
import { matchesDepartmentScope } from '../utils/textFormat';
import { ScrollableTableWrapper } from './ScrollableTableWrapper';

const COLUMN_TYPE_LABELS: Record<SampleColumnType, string> = {
  text: 'Text',
  number: 'Number',
  date: 'Date',
  link: 'Pick from Main Table',
  lookup: 'Auto-Lookup from Main',
};

function makeColumnId(index: number): string {
  return `col_${Date.now().toString(36)}_${index}_${Math.random().toString(36).slice(2, 5)}`;
}

export function SampleTablesModule() {
  const { sampleTables, sampleRows, sampleDocumentTemplates, profile, permissions, notify } = useAppData();

  const userDept = (profile?.department || '').trim() || 'Recruitment';
  const isDepartmentOnlyUser = isDepartmentOnlyUserProfile(profile);
  const [ownerDeptFilter, setOwnerDeptFilter] = useState<string>('');

  const availableOwnerDepartments = useMemo(() => {
    const set = new Set<string>();
    for (const t of sampleTables) {
      set.add((t.department || '').trim() || 'Recruitment');
    }
    for (const tmpl of sampleDocumentTemplates) {
      set.add((tmpl.department || '').trim() || 'Recruitment');
    }
    return Array.from(set).sort((a, b) => {
      if (a.toLowerCase() === 'recruitment') return -1;
      if (b.toLowerCase() === 'recruitment') return 1;
      return a.localeCompare(b);
    });
  }, [sampleTables, sampleDocumentTemplates]);

  const visibleTables = useMemo(() => {
    if (isDepartmentOnlyUser) {
      return sampleTables.filter((t) =>
        matchesDepartmentScope(t.department || 'Recruitment', userDept)
      );
    }
    if (ownerDeptFilter) {
      return sampleTables.filter((t) =>
        matchesDepartmentScope(t.department || 'Recruitment', ownerDeptFilter)
      );
    }
    return sampleTables;
  }, [sampleTables, isDepartmentOnlyUser, userDept, ownerDeptFilter]);

  const visibleTableIds = useMemo(
    () => new Set(visibleTables.map((t) => t.id)),
    [visibleTables]
  );

  const visibleRows = useMemo(
    () => sampleRows.filter((r) => visibleTableIds.has(r.tableId)),
    [sampleRows, visibleTableIds]
  );

  const visibleDocumentTemplates = useMemo(() => {
    if (isDepartmentOnlyUser) {
      return sampleDocumentTemplates.filter((tmpl) =>
        matchesDepartmentScope(tmpl.department || 'Recruitment', userDept)
      );
    }
    if (ownerDeptFilter) {
      return sampleDocumentTemplates.filter((tmpl) =>
        matchesDepartmentScope(tmpl.department || 'Recruitment', ownerDeptFilter)
      );
    }
    return sampleDocumentTemplates;
  }, [sampleDocumentTemplates, isDepartmentOnlyUser, userDept, ownerDeptFilter]);

  const [selectedTableId, setSelectedTableId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingExample, setLoadingExample] = useState(false);

  // Table Builder Modal state
  const [tableModalOpen, setTableModalOpen] = useState(false);
  const [editingTable, setEditingTable] = useState<SampleTableRecord | null>(null);
  const [tableName, setTableName] = useState('');
  const [tableKind, setTableKind] = useState<SampleTableKind>('main');
  const [parentTableId, setParentTableId] = useState('');
  const [tableDescription, setTableDescription] = useState('');
  const [columnsDraft, setColumnsDraft] = useState<SampleColumnDef[]>([]);
  const [savingTable, setSavingTable] = useState(false);

  // Row Editor Modal state
  const [rowModalOpen, setRowModalOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<SampleTableRowRecord | null>(null);
  const [rowCellsDraft, setRowCellsDraft] = useState<Record<string, string>>({});
  const [savingRow, setSavingRow] = useState(false);

  // Delete Confirmation Modal state
  const [confirmDeleteTable, setConfirmDeleteTable] = useState<SampleTableRecord | null>(null);
  const [confirmDeleteRow, setConfirmDeleteRow] = useState<SampleTableRowRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Print Document Modal state
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [printTableId, setPrintTableId] = useState('');
  const [printRowId, setPrintRowId] = useState('');
  const [customPrintContent, setCustomPrintContent] = useState(
    'Employee Name: {{Name}}\nDepartment: {{Department}}\nID / Number: {{Number}}'
  );
  const [uploadingDocx, setUploadingDocx] = useState(false);
  const [docxFileName, setDocxFileName] = useState<string>('');
  const [docxBuffer, setDocxBuffer] = useState<ArrayBuffer | null>(null);
  const [docxBase64, setDocxBase64] = useState<string>('');
  const [docxPlaceholders, setDocxPlaceholders] = useState<string[]>([]);
  const [placeholderOverrides, setPlaceholderOverrides] = useState<
    Record<string, { mode: 'auto' | 'column' | 'custom'; columnId?: string; customValue?: string }>
  >({});
  const [populatedDocxBuffer, setPopulatedDocxBuffer] = useState<ArrayBuffer | null>(null);
  const [renderingDocx, setRenderingDocx] = useState(false);
  const docxPreviewRef = useRef<HTMLDivElement>(null);
  const previewAreaRef = useRef<HTMLDivElement>(null);
  const [previewZoomMode, setPreviewZoomMode] = useState<'fit' | 'actual'>('fit');
  const [fitZoom, setFitZoom] = useState(1);
  const [customFileName, setCustomFileName] = useState<string>('Employee_Document');
  const [employeeSearchQuery, setEmployeeSearchQuery] = useState('');
  const [saveTemplateName, setSaveTemplateName] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [deletingTemplate, setDeletingTemplate] = useState(false);
  const [confirmDeleteTemplateId, setConfirmDeleteTemplateId] = useState<string | null>(null);
  const wordInputRef = useRef<HTMLInputElement>(null);
  const [excelImportedRowsDraft, setExcelImportedRowsDraft] = useState<Record<string, string>[]>([]);
  const [excelColIdxByColId, setExcelColIdxByColId] = useState<Record<string, number>>({});
  const [excelHeaderRowIndex, setExcelHeaderRowIndex] = useState<number>(0);
  const [excelRowPreviews, setExcelRowPreviews] = useState<string[]>([]);
  const [uploadingTableExcel, setUploadingTableExcel] = useState(false);
  const [excelWorkbook, setExcelWorkbook] = useState<any | null>(null);
  const [excelSheetNames, setExcelSheetNames] = useState<string[]>([]);
  const [selectedExcelSheet, setSelectedExcelSheet] = useState<string>('');
  const excelTableInputRef = useRef<HTMLInputElement>(null);

  // AI Prompt Table Generator state (aiInterpreter)
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiPromptInput, setAiPromptInput] = useState('');
  const [generatingTableWithAi, setGeneratingTableWithAi] = useState(false);

  async function handleGenerateTableWithAi() {
    const prompt = aiPromptInput.trim();
    if (!prompt) {
      notify('error', 'Please describe the table you want to create.');
      return;
    }
    setGeneratingTableWithAi(true);
    try {
      const res = await fetch('/api/ai/interpret-table', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          existingTables: visibleTables.map((t) => ({
            id: t.id,
            name: t.name,
            columns: t.columns.map((c) => ({ id: c.id, label: c.label })),
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate table with aiInterpreter.');
      }
      const interpreted = data.table;
      if (!interpreted || !interpreted.name || !Array.isArray(interpreted.columns)) {
        throw new Error('aiInterpreter returned an invalid table structure.');
      }

      setEditingTable(null);
      setExcelImportedRowsDraft([]);
      setExcelColIdxByColId({});
      setExcelHeaderRowIndex(0);
      setExcelRowPreviews([]);
      setExcelWorkbook(null);
      setExcelSheetNames([]);
      setSelectedExcelSheet('');
      setTableName(interpreted.name);
      setTableKind(interpreted.tableKind === 'sub' ? 'sub' : 'main');
      setParentTableId(interpreted.parentTableId || mainTables[0]?.id || '');
      setTableDescription(interpreted.description || '');

      const newCols: SampleColumnDef[] = interpreted.columns.map((c: any, i: number) => ({
        id: makeColumnId(i + 1),
        label: c.label || `Column ${i + 1}`,
        type: ['text', 'number', 'date', 'link', 'lookup'].includes(c.type) ? c.type : 'text',
        sourceTableId: c.sourceTableId || interpreted.parentTableId || mainTables[0]?.id || '',
        sourceColId: c.sourceColId || '',
        localMatchColId: c.localMatchColId || '',
        sourceMatchColId: c.sourceMatchColId || '',
        sourceReturnColId: c.sourceReturnColId || '',
      }));

      setColumnsDraft(newCols);
      setAiModalOpen(false);
      setAiPromptInput('');
      setTableModalOpen(true);
      notify('success', `aiInterpreter successfully generated table "${interpreted.name}"!`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'aiInterpreter failed.');
    } finally {
      setGeneratingTableWithAi(false);
    }
  }



  function formatExcelCellValue(val: unknown): string {
    if (val === null || val === undefined || val === '') return '';
    if (val instanceof Date && !Number.isNaN(val.getTime())) {
      return val.toISOString().slice(0, 10);
    }
    return String(val).replace(/\s+/g, ' ').trim();
  }

  function getEffectiveHeaderCell(
    matrix: unknown[][],
    merges: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }>,
    rowIdx: number,
    colIdx: number
  ): string {
    const direct = formatExcelCellValue(matrix[rowIdx]?.[colIdx]);
    if (direct) return direct;
    // Check if this cell is part of a vertical merge whose label sits in an upper row
    for (const m of merges) {
      if (colIdx >= m.s.c && colIdx <= m.e.c && rowIdx > m.s.r && rowIdx <= m.e.r) {
        const mergedVal = formatExcelCellValue(matrix[m.s.r]?.[m.s.c]);
        if (mergedVal) return mergedVal;
      }
    }
    return '';
  }

  function detectExcelHeaderRowIndex(
    matrix: unknown[][],
    merges: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }>
  ): number {
    const COMMON_HEADER_TOKENS = new Set([
      'sr', 'sr no', 's no', 'sl no', 'no', 'id', 'emp id', 'employee id',
      'name', 'employee name', 'full name', 'candidate', 'candidate name',
      'badge', 'badge no', 'salt', 'salt no', 'salt number',
      'department', 'dept', 'division', 'section',
      'position', 'designation', 'job title', 'role', 'discipline',
      'nationality', 'country', 'passport', 'passport no', 'iqama', 'iqama no',
      'visa', 'visa no', 'email', 'company email', 'contact', 'phone', 'mobile',
      'date', 'joining date', 'doj', 'status', 'remarks', 'project', 'location',
      'salary', 'basic salary', 'agent', 'source', 'grade',
    ]);

    let bestIndex = 0;
    let bestScore = -999;
    const maxScan = Math.min(matrix.length, 25);

    for (let i = 0; i < maxScan; i++) {
      const row = matrix[i] || [];
      let nonEmpty = 0;
      let textCount = 0;
      let keywordHits = 0;

      for (let c = 0; c < row.length; c++) {
        const cell = row[c];
        const str = getEffectiveHeaderCell(matrix, merges, i, c);
        if (!str) continue;
        nonEmpty++;
        const isPureNumber = /^-?\d+(\.\d+)?$/.test(str);
        if (!isPureNumber && !(cell instanceof Date)) {
          textCount++;
        }
        const norm = str.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        if (COMMON_HEADER_TOKENS.has(norm)) {
          keywordHits++;
        }
      }

      if (nonEmpty === 0) continue;

      let score = nonEmpty + textCount * 2 + keywordHits * 12;
      // Title / banner rows usually have only 1 populated cell or wide horizontal merges
      if (nonEmpty === 1 && maxScan > i + 1) {
        score -= 50;
      }
      const hasWideHorizontalMerge = merges.some(
        (m) => m.s.r <= i && i <= m.e.r && m.e.c - m.s.c >= 2
      );
      if (hasWideHorizontalMerge) {
        score -= 30;
      }
      // Bonus if next row looks like a real row with multiple cells
      const nextRow = matrix[i + 1] || [];
      const nextNonEmpty = nextRow.filter((c) => formatExcelCellValue(c) !== '').length;
      if (nextNonEmpty >= 2) {
        score += 4;
      }

      if (score > bestScore) {
        bestScore = score;
        bestIndex = i;
      }
    }

    return bestIndex;
  }

  function parseExcelSheet(workbook: any, sheetName: string, explicitHeaderRowIdx?: number) {
    const worksheet = workbook.Sheets[sheetName];
    if (!worksheet) return;

    const matrix = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
      header: 1,
      defval: '',
      raw: false,
    });
    if (matrix.length === 0) {
      setColumnsDraft([]);
      setExcelImportedRowsDraft([]);
      setExcelColIdxByColId({});
      setExcelRowPreviews([]);
      notify('error', `Sheet "${sheetName}" contains no data rows.`);
      return;
    }

    const merges: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }> =
      Array.isArray(worksheet['!merges']) ? worksheet['!merges'] : [];

    const scanLimit = Math.min(matrix.length, 25);
    const previews: string[] = [];
    for (let r = 0; r < scanLimit; r++) {
      const cells = (matrix[r] || [])
        .map((c) => formatExcelCellValue(c))
        .filter(Boolean)
        .slice(0, 4);
      previews.push(cells.length > 0 ? cells.join(', ') : '(blank row)');
    }
    setExcelRowPreviews(previews);

    const headerRowIdx =
      explicitHeaderRowIdx !== undefined
        ? Math.max(0, Math.min(explicitHeaderRowIdx, matrix.length - 1))
        : detectExcelHeaderRowIndex(matrix, merges);

    setExcelHeaderRowIndex(headerRowIdx);

    const rawHeaderRow = matrix[headerRowIdx] || [];
    const rawDataRows = matrix
      .slice(headerRowIdx + 1)
      .filter((row) => row.some((cell) => formatExcelCellValue(cell) !== ''));

    if (rawDataRows.length === 0 && rawHeaderRow.every((c) => formatExcelCellValue(c) === '')) {
      notify('error', `No column headers or data found in sheet "${sheetName}".`);
      return;
    }

    let maxCols = rawHeaderRow.length;
    for (const r of rawDataRows) {
      if (r.length > maxCols) maxCols = r.length;
    }

    // Keep only columns that have either a non-empty header OR non-empty data in at least one row
    const activeColIndices: number[] = [];
    for (let c = 0; c < maxCols; c++) {
      const hasHeader = getEffectiveHeaderCell(matrix, merges, headerRowIdx, c) !== '';
      const hasData = rawDataRows.some((r) => formatExcelCellValue(r[c]) !== '');
      if (hasHeader || hasData) {
        activeColIndices.push(c);
      }
    }

    if (activeColIndices.length === 0) {
      notify('error', `No populated columns found in sheet "${sheetName}".`);
      return;
    }

    const cappedIndices = activeColIndices.slice(0, 30);
    const usedLabels = new Map<string, number>();
    const newCols: SampleColumnDef[] = [];
    const colIdxMap: Record<string, number> = {};

    cappedIndices.forEach((excelColIdx, i) => {
      const rawLabel = getEffectiveHeaderCell(matrix, merges, headerRowIdx, excelColIdx);
      const baseLabel = rawLabel || `Column ${XLSX.utils.encode_col(excelColIdx)}`;
      const lowerKey = baseLabel.toLowerCase();
      const count = (usedLabels.get(lowerKey) ?? 0) + 1;
      usedLabels.set(lowerKey, count);
      const finalLabel = count > 1 ? `${baseLabel} (${count})` : baseLabel;

      const hasDateObj = rawDataRows.slice(0, 20).some((r) => r[excelColIdx] instanceof Date);
      const colId = makeColumnId(i + 1);
      newCols.push({
        id: colId,
        label: finalLabel,
        type: hasDateObj ? 'date' : 'text',
      });
      colIdxMap[colId] = excelColIdx;
    });

    const parsedRows: Record<string, string>[] = rawDataRows.map((r) => {
      const obj: Record<string, string> = {};
      for (const col of newCols) {
        const idx = colIdxMap[col.id];
        obj[`__idx_${idx}`] = formatExcelCellValue(r[idx]);
        obj[col.label] = formatExcelCellValue(r[idx]);
      }
      return obj;
    });

    setColumnsDraft(newCols);
    setExcelColIdxByColId(colIdxMap);
    setExcelImportedRowsDraft(parsedRows);

    const truncatedNotice =
      activeColIndices.length > 30
        ? ` (first 30 of ${activeColIndices.length} columns kept)`
        : '';
    notify(
      'success',
      `Detected ${newCols.length} columns on Row ${headerRowIdx + 1} and ${parsedRows.length} rows from "${sheetName}"${truncatedNotice}.`
    );
  }

  async function handleTableExcelUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (excelTableInputRef.current) excelTableInputRef.current.value = '';
    setUploadingTableExcel(true);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
      const sheetNames = workbook.SheetNames || [];
      if (sheetNames.length === 0) {
        notify('error', 'No sheets found in Excel file.');
        return;
      }
      setExcelWorkbook(workbook);
      setExcelSheetNames(sheetNames);
      const firstSheet = sheetNames[0];
      setSelectedExcelSheet(firstSheet);

      const baseName = file.name.replace(/\.[^/.]+$/, '');
      if (!tableName.trim()) {
        setTableName(baseName);
      }

      parseExcelSheet(workbook, firstSheet);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to read Excel file.');
    } finally {
      setUploadingTableExcel(false);
    }
  }

  async function handleSaveTemplatePermanently() {
    if (!profile) return;
    const name = saveTemplateName.trim();
    if (!name) {
      notify('error', 'Please enter a name for your saved template.');
      return;
    }
    const content = customPrintContent.trim() || (docxFileName ? `Word Template: ${docxFileName}` : '');
    if (!content && !docxBase64) {
      notify('error', 'Please upload a Word form or enter template content before saving.');
      return;
    }
    if (docxBase64 && docxBase64.length > 900000) {
      notify(
        'error',
        'This Word file is too large to store permanently in Firestore (max ~650 KB). You can still preview and print it right now.'
      );
      return;
    }
    setSavingTemplate(true);
    try {
      const existingMatch = visibleDocumentTemplates.find(
        (t) => t.name.trim().toLowerCase() === name.toLowerCase()
      );
      await saveSampleDocumentTemplate(
        profile,
        {
          name,
          content: content || `Word Template: ${docxFileName || name}`,
          department: existingMatch?.department || userDept,
          ...(docxBase64 ? { docxBase64 } : {}),
          ...(docxFileName ? { fileName: docxFileName } : {}),
        },
        existingMatch?.id
      );
      notify(
        'success',
        existingMatch
          ? `Updated saved template "${name}" with original formatting.`
          : `Saved template "${name}" permanently with original formatting.`
      );
      setSaveTemplateName('');
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSavingTemplate(false);
    }
  }

  async function handleDeleteSavedTemplate(templateId: string, templateName: string) {
    if (!profile) {
      notify('error', 'Please sign in before deleting templates.');
      return;
    }
    setDeletingTemplate(true);
    try {
      await deleteSampleDocumentTemplate(profile, templateId);
      setConfirmDeleteTemplateId((prev) => (prev === templateId ? null : prev));
      notify('success', `Deleted template "${templateName}".`);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setDeletingTemplate(false);
    }
  }

  async function handleWordTemplateUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (wordInputRef.current) wordInputRef.current.value = '';
    setUploadingDocx(true);
    try {
      const buffer = await file.arrayBuffer();
      const b64 = arrayBufferToBase64(buffer);
      const [placeholders, rawResult] = await Promise.all([
        inspectDocxPlaceholders(buffer),
        mammoth.extractRawText({ arrayBuffer: buffer }).catch(() => ({ value: '' })),
      ]);
      const text = (rawResult.value || '').trim();

      setDocxBuffer(buffer);
      setDocxBase64(b64);
      setDocxFileName(file.name);
      setDocxPlaceholders(placeholders);
      setPlaceholderOverrides({});
      setCustomPrintContent(text || `Word Form: ${file.name}`);
      const baseDocName = file.name.replace(/\.docx$/i, '');
      setCustomFileName(baseDocName);

      notify(
        'success',
        placeholders.length > 0
          ? `Loaded "${file.name}" (${placeholders.length} placeholder${placeholders.length === 1 ? '' : 's'} detected) with exact Word formatting.`
          : `Loaded "${file.name}" with exact Word formatting.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to read Word document.');
    } finally {
      setUploadingDocx(false);
    }
  }

  async function handleLoadSavedTemplate(tmpl: {
    id: string;
    name: string;
    content: string;
    docxBase64?: string;
    fileName?: string;
  }) {
    setCustomFileName(tmpl.name.replace(/\s+/g, '_'));
    setCustomPrintContent(tmpl.content);
    setPlaceholderOverrides({});
    if (tmpl.docxBase64) {
      try {
        const buffer = base64ToArrayBuffer(tmpl.docxBase64);
        const placeholders = await inspectDocxPlaceholders(buffer);
        setDocxBuffer(buffer);
        setDocxBase64(tmpl.docxBase64);
        setDocxFileName(tmpl.fileName || `${tmpl.name}.docx`);
        setDocxPlaceholders(placeholders);
        notify('success', `Loaded saved Word form "${tmpl.name}" with original formatting.`);
        return;
      } catch {
        notify('error', 'Saved Word binary could not be decoded; showing text fallback.');
      }
    }
    setDocxBuffer(null);
    setDocxBase64('');
    setDocxFileName('');
    setDocxPlaceholders([]);
    notify(
      'info',
      `"${tmpl.name}" is a legacy text-only template. Upload your .docx file above and save with the same name to keep exact Word formatting.`
    );
  }

  const canEdit = permissions.canCreateCandidate || permissions.canEditCandidate;

  const mainTables = useMemo(
    () => visibleTables.filter((t) => t.tableKind === 'main'),
    [visibleTables]
  );

  const tableById = useMemo(() => {
    const map = new Map<string, SampleTableRecord>();
    for (const t of visibleTables) {
      map.set(t.id, t);
    }
    return map;
  }, [visibleTables]);

  const rowsByTableId = useMemo(() => {
    const map = new Map<string, SampleTableRowRecord[]>();
    for (const r of visibleRows) {
      const list = map.get(r.tableId);
      if (list) {
        list.push(r);
      } else {
        map.set(r.tableId, [r]);
      }
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.rowOrder - b.rowOrder);
    }
    return map;
  }, [visibleRows]);

  const filteredPrintRows = useMemo(() => {
    const rows = rowsByTableId.get(printTableId) ?? [];
    const q = employeeSearchQuery.trim().toLowerCase();
    if (!q) return [];
    const targetTbl = tableById.get(printTableId);
    if (!targetTbl) return [];
    return rows.filter((row) => {
      const resolved = computeResolvedCells(targetTbl, row.cells);
      return targetTbl.columns.some((col) => (resolved[col.id] || '').toLowerCase().includes(q));
    });
  }, [rowsByTableId, printTableId, employeeSearchQuery, tableById]);

  // Keep selectedTableId and printTableId synced with visible tables for the active department
  useEffect(() => {
    if (visibleTables.length === 0) {
      if (selectedTableId) setSelectedTableId('');
      if (printTableId) {
        setPrintTableId('');
        setPrintRowId('');
      }
      return;
    }
    if (!selectedTableId || !tableById.has(selectedTableId)) {
      setSelectedTableId(visibleTables[0].id);
    }
    if (printTableId && !tableById.has(printTableId)) {
      setPrintTableId(visibleTables[0].id);
      setPrintRowId('');
    }
  }, [visibleTables, selectedTableId, printTableId, tableById]);

  const activeTable = selectedTableId ? tableById.get(selectedTableId) ?? null : null;

  // Ordered table navigation list: each Main table followed by its Sub-tables, plus any unlinked Sub-tables
  const orderedTables = useMemo(() => {
    const result: SampleTableRecord[] = [];
    const placed = new Set<string>();
    for (const main of mainTables) {
      result.push(main);
      placed.add(main.id);
      for (const sub of visibleTables) {
        if (sub.tableKind === 'sub' && sub.parentTableId === main.id && !placed.has(sub.id)) {
          result.push(sub);
          placed.add(sub.id);
        }
      }
    }
    for (const t of visibleTables) {
      if (!placed.has(t.id)) {
        result.push(t);
      }
    }
    return result;
  }, [mainTables, visibleTables]);

  /**
   * Resolves a lookup column value dynamically from its source Main table
   * based on the current row's cell values.
   */
  function resolveLookupValue(
    col: SampleColumnDef,
    rowCells: Record<string, string>,
    fallbackParentId?: string
  ): { value: string; matched: boolean; sourceTableName?: string; sourceColLabel?: string } {
    if (col.type !== 'lookup') {
      return { value: rowCells[col.id] ?? '', matched: false };
    }
    const sourceTableId = col.sourceTableId || fallbackParentId || '';
    const sourceTable = tableById.get(sourceTableId);
    if (!sourceTable || !col.localMatchColId || !col.sourceMatchColId || !col.sourceReturnColId) {
      return { value: rowCells[col.id] ?? '', matched: false };
    }

    const localKey = (rowCells[col.localMatchColId] || '').trim().toLowerCase();
    const targetCol = sourceTable.columns.find((c) => c.id === col.sourceReturnColId);

    if (!localKey) {
      return {
        value: '',
        matched: false,
        sourceTableName: sourceTable.name,
        sourceColLabel: targetCol?.label,
      };
    }

    const sourceRows = rowsByTableId.get(sourceTable.id) ?? [];
    const matchedRow = sourceRows.find((sr) => {
      const candidateVal = (sr.cells[col.sourceMatchColId!] || '').trim().toLowerCase();
      return candidateVal === localKey;
    });

    if (!matchedRow) {
      return {
        value: '',
        matched: false,
        sourceTableName: sourceTable.name,
        sourceColLabel: targetCol?.label,
      };
    }

    return {
      value: matchedRow.cells[col.sourceReturnColId] ?? '',
      matched: true,
      sourceTableName: sourceTable.name,
      sourceColLabel: targetCol?.label,
    };
  }

  /**
   * Computes all resolved cell values for a row (updating lookup cells from live Main table data).
   */
  function computeResolvedCells(
    table: SampleTableRecord,
    rawCells: Record<string, string>
  ): Record<string, string> {
    const resolved: Record<string, string> = { ...rawCells };
    for (const col of table.columns) {
      if (col.type === 'lookup') {
        const res = resolveLookupValue(col, resolved, table.parentTableId);
        resolved[col.id] = res.value;
      }
    }
    return resolved;
  }

  const activeTableRows = useMemo(() => {
    if (!activeTable) return [];
    const rawRows = rowsByTableId.get(activeTable.id) ?? [];
    const q = searchQuery.trim().toLowerCase();

    return rawRows
      .map((row) => ({
        row,
        resolvedCells: computeResolvedCells(activeTable, row.cells),
      }))
      .filter(({ resolvedCells }) => {
        if (!q) return true;
        return activeTable.columns.some((col) =>
          (resolvedCells[col.id] || '').toLowerCase().includes(q)
        );
      });
  }, [activeTable, rowsByTableId, searchQuery, tableById]);

  const selectedPrintTable = printTableId ? tableById.get(printTableId) ?? null : null;
  const selectedPrintRow = useMemo(() => {
    if (!printTableId || !printRowId) return null;
    return (rowsByTableId.get(printTableId) ?? []).find((r) => r.id === printRowId) ?? null;
  }, [rowsByTableId, printTableId, printRowId]);

  const selectedPrintResolvedCells = useMemo(() => {
    if (!selectedPrintTable || !selectedPrintRow) return {};
    return computeResolvedCells(selectedPrintTable, selectedPrintRow.cells);
  }, [selectedPrintTable, selectedPrintRow, rowsByTableId, tableById]);

  const valuesByLowerKey = useMemo(() => {
    const map: Record<string, string> = {};

    if (selectedPrintTable && selectedPrintRow) {
      for (const col of selectedPrintTable.columns) {
        const key = col.label.trim().toLowerCase();
        if (key) {
          map[key] = selectedPrintResolvedCells[col.id] ?? '';
        }
      }
    }

    const activePlaceholders = new Set<string>(docxPlaceholders);
    if (!docxBuffer && customPrintContent) {
      const textRegex = /\{\{\s*([^{}\n\r\t]{1,60}?)\s*\}\}|\{\s*([^{}\n\r\t]{1,60}?)\s*\}/g;
      let m: RegExpExecArray | null;
      while ((m = textRegex.exec(customPrintContent)) !== null) {
        const key = (m[1] ?? m[2] ?? '').trim();
        if (key) activePlaceholders.add(key);
      }
    }

    for (const ph of activePlaceholders) {
      const lower = ph.trim().toLowerCase();
      if (!lower) continue;
      const override = placeholderOverrides[ph];
      if (override?.mode === 'custom') {
        map[lower] = override.customValue ?? '';
      } else if (override?.mode === 'column' && override.columnId) {
        if (selectedPrintRow) {
          map[lower] = selectedPrintResolvedCells[override.columnId] ?? '';
        }
      } else if (selectedPrintTable && selectedPrintRow) {
        if (!Object.prototype.hasOwnProperty.call(map, lower)) {
          const matchedCol = findAutoMatchingColumn(ph, selectedPrintTable.columns);
          if (matchedCol) {
            map[lower] = selectedPrintResolvedCells[matchedCol.id] ?? '';
          }
        }
      }
    }

    return map;
  }, [
    selectedPrintTable,
    selectedPrintRow,
    selectedPrintResolvedCells,
    docxPlaceholders,
    docxBuffer,
    customPrintContent,
    placeholderOverrides,
  ]);

  function recomputeFitZoom() {
    const area = previewAreaRef.current;
    const preview = docxPreviewRef.current;
    if (!area || !preview) return;
    const firstSection = preview.querySelector('section.docx') as HTMLElement | null;
    if (!firstSection) return;
    const pageWidth = firstSection.offsetWidth;
    const availableWidth = Math.max(240, area.clientWidth - 44);
    if (pageWidth > 0) {
      const ratio = Math.min(1, Math.max(0.35, availableWidth / pageWidth));
      setFitZoom(Number(ratio.toFixed(3)));
    }
  }

  useEffect(() => {
    if (!printModalOpen || !docxBuffer) return;
    const area = previewAreaRef.current;
    if (!area || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      recomputeFitZoom();
    });
    ro.observe(area);
    return () => ro.disconnect();
  }, [printModalOpen, docxBuffer]);

  useEffect(() => {
    if (!printModalOpen || !docxBuffer || !docxPreviewRef.current) {
      setPopulatedDocxBuffer(null);
      return;
    }

    let cancelled = false;
    const container = docxPreviewRef.current;

    async function renderPreview() {
      setRenderingDocx(true);
      try {
        const hasDataToInject =
          Boolean(selectedPrintRow) || Object.keys(valuesByLowerKey).length > 0;
        const outBuffer = hasDataToInject
          ? await populateDocxBuffer(docxBuffer!, valuesByLowerKey)
          : docxBuffer!;

        if (cancelled) return;
        setPopulatedDocxBuffer(outBuffer);

        container.innerHTML = '';
        await renderAsync(outBuffer, container, undefined, {
          className: 'docx',
          inWrapper: true,
          hideWrapperOnPrint: true,
          ignoreWidth: false,
          ignoreHeight: false,
          ignoreFonts: false,
          breakPages: true,
          ignoreLastRenderedPageBreak: false,
          renderHeaders: true,
          renderFooters: true,
          renderFootnotes: true,
          renderEndnotes: true,
          useBase64URL: true,
          experimental: true,
        });

        if (!cancelled) {
          requestAnimationFrame(() => recomputeFitZoom());
        }
      } catch (err) {
        if (!cancelled) {
          notify(
            'error',
            err instanceof Error ? err.message : 'Failed to render Word document preview.'
          );
        }
      } finally {
        if (!cancelled) {
          setRenderingDocx(false);
        }
      }
    }

    void renderPreview();

    return () => {
      cancelled = true;
    };
  }, [printModalOpen, docxBuffer, selectedPrintRow, valuesByLowerKey]);

  function handlePrintDocument() {
    const origTitle = document.title;
    const safeName = customFileName.trim() || 'Employee_Document';
    document.title = safeName;
    document.body.classList.add('printing-sample-doc');

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      document.body.classList.remove('printing-sample-doc');
      document.title = origTitle;
      window.removeEventListener('afterprint', cleanup);
    };

    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 1500);
  }

  function handleDownloadPopulatedDocx() {
    const bufferToSave = populatedDocxBuffer || docxBuffer;
    if (!bufferToSave) return;
    const blob = new Blob([bufferToSave], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const rawName =
      customFileName.trim() ||
      docxFileName.replace(/\.docx$/i, '') ||
      'Employee_Document';
    const baseName = rawName.replace(/\.docx$/i, '');
    a.href = url;
    a.download = `${baseName}.docx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Helper: get pickable options for a 'link' column from its source Main table
  function getLinkColumnOptions(col: SampleColumnDef, fallbackParentId?: string): string[] {
    const srcId = col.sourceTableId || fallbackParentId || '';
    const srcColId = col.sourceColId || '';
    if (!srcId || !srcColId) return [];
    const rows = rowsByTableId.get(srcId) ?? [];
    const seen = new Map<string, string>();
    for (const r of rows) {
      const val = (r.cells[srcColId] || '').trim();
      if (!val) continue;
      const key = val.toLowerCase();
      if (!seen.has(key)) seen.set(key, val);
    }
    return Array.from(seen.values());
  }

  function openCreateTableModal(kind: SampleTableKind) {
    setEditingTable(null);
    setExcelImportedRowsDraft([]);
    setExcelColIdxByColId({});
    setExcelHeaderRowIndex(0);
    setExcelRowPreviews([]);
    setExcelWorkbook(null);
    setExcelSheetNames([]);
    setSelectedExcelSheet('');
    setTableKind(kind);
    const defaultParentId = kind === 'sub' ? mainTables[0]?.id || '' : '';
    setParentTableId(defaultParentId);

    if (kind === 'main') {
      setTableName('');
      setTableDescription('');
      setColumnsDraft([
        { id: makeColumnId(1), label: 'Name', type: 'text' },
        { id: makeColumnId(2), label: 'Department', type: 'text' },
        { id: makeColumnId(3), label: 'Number', type: 'number' },
      ]);
    } else {
      const parent = tableById.get(defaultParentId);
      const firstParentCol = parent?.columns[0];
      const valueParentCol = parent?.columns[parent.columns.length > 1 ? parent.columns.length - 1 : 0];
      const subKeyColId = makeColumnId(1);
      setTableName('');
      setTableDescription('');
      setColumnsDraft([
        {
          id: subKeyColId,
          label: firstParentCol ? firstParentCol.label : 'Name',
          type: firstParentCol ? 'link' : 'text',
          sourceTableId: parent?.id || '',
          sourceColId: firstParentCol?.id || '',
        },
        {
          id: makeColumnId(2),
          label: valueParentCol ? `${valueParentCol.label} (Auto)` : 'Number',
          type: parent && firstParentCol && valueParentCol ? 'lookup' : 'number',
          sourceTableId: parent?.id || '',
          localMatchColId: subKeyColId,
          sourceMatchColId: firstParentCol?.id || '',
          sourceReturnColId: valueParentCol?.id || '',
        },
      ]);
    }
    setTableModalOpen(true);
  }

  function openEditTableModal(table: SampleTableRecord) {
    setEditingTable(table);
    setExcelImportedRowsDraft([]);
    setExcelColIdxByColId({});
    setExcelHeaderRowIndex(0);
    setExcelRowPreviews([]);
    setExcelWorkbook(null);
    setExcelSheetNames([]);
    setSelectedExcelSheet('');
    setTableName(table.name);
    setTableKind(table.tableKind);
    setParentTableId(table.parentTableId || '');
    setTableDescription(table.description || '');
    setColumnsDraft(table.columns.map((c) => ({ ...c })));
    setTableModalOpen(true);
  }

  function handleParentTableChange(nextParentId: string) {
    setParentTableId(nextParentId);
    const nextParent = tableById.get(nextParentId);
    if (!nextParent) return;
    const firstCol = nextParent.columns[0];
    const lastCol = nextParent.columns[nextParent.columns.length - 1] || firstCol;
    setColumnsDraft((prev) =>
      prev.map((col) => {
        if (col.type === 'link') {
          return {
            ...col,
            sourceTableId: nextParentId,
            sourceColId:
              nextParent.columns.some((pc) => pc.id === col.sourceColId)
                ? col.sourceColId
                : firstCol?.id || '',
          };
        }
        if (col.type === 'lookup') {
          return {
            ...col,
            sourceTableId: nextParentId,
            sourceMatchColId:
              nextParent.columns.some((pc) => pc.id === col.sourceMatchColId)
                ? col.sourceMatchColId
                : firstCol?.id || '',
            sourceReturnColId:
              nextParent.columns.some((pc) => pc.id === col.sourceReturnColId)
                ? col.sourceReturnColId
                : lastCol?.id || '',
          };
        }
        return col;
      })
    );
  }

  function addColumnDraft(colType: SampleColumnType = 'text') {
    const index = columnsDraft.length + 1;
    const activeParent = tableById.get(parentTableId) || mainTables[0];
    const firstParentCol = activeParent?.columns[0];
    const secondParentCol =
      activeParent?.columns[activeParent.columns.length > 1 ? activeParent.columns.length - 1 : 0];
    const defaultLocalCol = columnsDraft[0];

    const newCol: SampleColumnDef = {
      id: makeColumnId(index),
      label:
        colType === 'lookup' && secondParentCol
          ? `${secondParentCol.label} (Lookup)`
          : colType === 'link' && firstParentCol
            ? firstParentCol.label
            : `Column ${String.fromCharCode(64 + Math.min(index, 26))}`,
      type: colType,
    };

    if (colType === 'link' && activeParent) {
      newCol.sourceTableId = activeParent.id;
      newCol.sourceColId = firstParentCol?.id || '';
    } else if (colType === 'lookup' && activeParent) {
      newCol.sourceTableId = activeParent.id;
      newCol.localMatchColId = defaultLocalCol?.id || '';
      newCol.sourceMatchColId = firstParentCol?.id || '';
      newCol.sourceReturnColId = secondParentCol?.id || '';
    }

    setColumnsDraft((prev) => [...prev, newCol]);
  }

  function updateColumnDraft(index: number, patch: Partial<SampleColumnDef>) {
    setColumnsDraft((prev) =>
      prev.map((col, idx) => {
        if (idx !== index) return col;
        const updated = { ...col, ...patch };
        if (patch.type === 'link' && !updated.sourceTableId) {
          const fallbackMain = tableById.get(parentTableId) || mainTables[0];
          if (fallbackMain) {
            updated.sourceTableId = fallbackMain.id;
            updated.sourceColId = fallbackMain.columns[0]?.id || '';
          }
        }
        if (patch.type === 'lookup' && !updated.sourceTableId) {
          const fallbackMain = tableById.get(parentTableId) || mainTables[0];
          if (fallbackMain) {
            updated.sourceTableId = fallbackMain.id;
            updated.localMatchColId = prev[0]?.id || '';
            updated.sourceMatchColId = fallbackMain.columns[0]?.id || '';
            updated.sourceReturnColId =
              fallbackMain.columns[fallbackMain.columns.length > 1 ? 1 : 0]?.id || '';
          }
        }
        return updated;
      })
    );
  }

  function moveColumnDraft(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= columnsDraft.length) return;
    setColumnsDraft((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  }

  function removeColumnDraft(index: number) {
    if (columnsDraft.length <= 1) return;
    setColumnsDraft((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleSaveTable() {
    if (!profile) return;
    const cleanName = tableName.trim();
    if (!cleanName) {
      notify('error', 'Please enter a table name.');
      return;
    }
    const validCols = columnsDraft.filter((c) => c.label.trim().length > 0);
    if (validCols.length === 0) {
      notify('error', 'Add at least one column with a name.');
      return;
    }
    if (tableKind === 'sub') {
      for (const col of validCols) {
        if (col.type === 'lookup') {
          const srcId = col.sourceTableId || parentTableId;
          if (!srcId || !col.localMatchColId || !col.sourceMatchColId || !col.sourceReturnColId) {
            notify(
              'error',
              `Configure the lookup mapping for column "${col.label}" (Local column, Main match column, and Return column).`
            );
            return;
          }
        }
        if (col.type === 'link') {
          const srcId = col.sourceTableId || parentTableId;
          if (!srcId || !col.sourceColId) {
            notify(
              'error',
              `Select the Main Table column to pick from for column "${col.label}".`
            );
            return;
          }
        }
      }
    }

    setSavingTable(true);
    try {
      const payload = {
        name: cleanName,
        tableKind,
        parentTableId: tableKind === 'sub' ? parentTableId : '',
        description: tableDescription.trim(),
        department: editingTable
          ? editingTable.department || userDept
          : isDepartmentOnlyUser
            ? userDept
            : ownerDeptFilter || userDept,
        columns: validCols.map((c) => ({
          ...c,
          label: c.label.trim(),
        })),
      };

      let newId = '';
      if (editingTable) {
        await updateSampleTable(profile, editingTable, payload);
        newId = editingTable.id;
        notify('success', `Updated table "${cleanName}".`);
      } else {
        newId = await createSampleTable(profile, payload);
        setSelectedTableId(newId);
        notify('success', `Created ${tableKind === 'main' ? 'Main' : 'Sub'} table "${cleanName}".`);
      }

      if (excelImportedRowsDraft.length > 0) {
        const currentCols = validCols;
        const rowsToImport = excelImportedRowsDraft.map((rawRow, rIdx) => {
          const cellRecord: Record<string, string> = {};
          for (const col of currentCols) {
            const mappedIdx = excelColIdxByColId[col.id];
            if (mappedIdx !== undefined && Object.prototype.hasOwnProperty.call(rawRow, `__idx_${mappedIdx}`)) {
              cellRecord[col.id] = String(rawRow[`__idx_${mappedIdx}`] ?? '');
            } else {
              const matchedKey = Object.keys(rawRow).find(
                (k) => !k.startsWith('__idx_') && k.trim().toLowerCase() === col.label.trim().toLowerCase()
              );
              cellRecord[col.id] = matchedKey !== undefined ? String(rawRow[matchedKey] ?? '') : '';
            }
          }
          return {
            rowOrder: rIdx + 1,
            cells: cellRecord,
          };
        });

        const existingRows = editingTable ? (rowsByTableId.get(editingTable.id) ?? []) : [];
        const importedCount = await bulkImportSampleRows(
          profile,
          newId,
          rowsToImport,
          existingRows
        );
        setSearchQuery('');
        notify('success', `Imported ${importedCount} rows from Excel into "${cleanName}".`);
      }
      setExcelImportedRowsDraft([]);
      setExcelColIdxByColId({});
      setExcelRowPreviews([]);
      setTableModalOpen(false);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSavingTable(false);
    }
  }

  function openAddRowModal() {
    if (!activeTable) return;
    setEditingRow(null);
    const initialCells: Record<string, string> = {};
    for (const col of activeTable.columns) {
      initialCells[col.id] = '';
    }
    setRowCellsDraft(initialCells);
    setRowModalOpen(true);
  }

  function openEditRowModal(row: SampleTableRowRecord) {
    if (!activeTable) return;
    setEditingRow(row);
    const initialCells: Record<string, string> = {};
    for (const col of activeTable.columns) {
      initialCells[col.id] = row.cells[col.id] ?? '';
    }
    setRowCellsDraft(computeResolvedCells(activeTable, initialCells));
    setRowModalOpen(true);
  }

  function handleRowCellChange(colId: string, nextValue: string) {
    if (!activeTable) return;
    setRowCellsDraft((prev) => {
      const updated = { ...prev, [colId]: nextValue };
      return computeResolvedCells(activeTable, updated);
    });
  }

  async function handleSaveRow() {
    if (!profile || !activeTable) return;
    const resolved = computeResolvedCells(activeTable, rowCellsDraft);
    const hasAnyValue = activeTable.columns.some((c) => (resolved[c.id] || '').trim().length > 0);
    if (!hasAnyValue) {
      notify('error', 'Please fill in at least one field before saving.');
      return;
    }

    setSavingRow(true);
    try {
      if (editingRow) {
        await updateSampleRow(profile, editingRow, { cells: resolved });
        notify('success', 'Row updated.');
      } else {
        const currentRows = rowsByTableId.get(activeTable.id) ?? [];
        const maxOrder = currentRows.reduce((max, r) => Math.max(max, r.rowOrder), 0);
        await createSampleRow(profile, {
          tableId: activeTable.id,
          rowOrder: maxOrder + 1,
          cells: resolved,
        });
        notify('success', 'Row added.');
      }
      setRowModalOpen(false);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSavingRow(false);
    }
  }

  async function handleConfirmDeleteTable() {
    if (!profile || !confirmDeleteTable) return;
    setDeleting(true);
    try {
      const rows = rowsByTableId.get(confirmDeleteTable.id) ?? [];
      await deleteSampleTable(profile, confirmDeleteTable, rows);
      notify('success', `Deleted table "${confirmDeleteTable.name}".`);
      setConfirmDeleteTable(null);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setDeleting(false);
    }
  }

  async function handleConfirmDeleteRow() {
    if (!profile || !confirmDeleteRow || !activeTable) return;
    setDeleting(true);
    try {
      await deleteSampleRow(profile, confirmDeleteRow, activeTable.name);
      notify('success', 'Row deleted.');
      setConfirmDeleteRow(null);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setDeleting(false);
    }
  }

  async function handleLoadStarterExample() {
    if (!profile) return;
    setLoadingExample(true);
    try {
      const { mainTableId } = await createSampleStarterExample(profile);
      setSelectedTableId(mainTableId);
      notify('success', 'Loaded Main Table & linked Sub Table example.');
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setLoadingExample(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header & Action Bar */}
      <div className="sample-print-hide bg-white border border-[#E3E3E3] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-[#111111]">
            Customize Table &amp; Form · {isDepartmentOnlyUser ? `${userDept} Department` : 'Custom Tables & Sub-Table Lookups'}
          </h2>
          <p className="text-xs text-[#646469] mt-1 max-w-2xl">
            {isDepartmentOnlyUser
              ? `Showing only custom tables and form templates created by ${userDept} Department. Tables from other departments remain private.`
              : 'Create Main tables with custom columns (Name, Date, Number, etc.), then create Sub-tables that match a column and automatically pull values from any Main table.'}
          </p>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isDepartmentOnlyUser && availableOwnerDepartments.length > 1 && (
              <select
                value={ownerDeptFilter}
                onChange={(e) => setOwnerDeptFilter(e.target.value)}
                aria-label="Filter tables by department"
                className="px-3 py-2 text-xs font-semibold text-[#323233] bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
              >
                <option value="">All Departments ({sampleTables.length})</option>
                {availableOwnerDepartments.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            )}

            {visibleTables.length === 0 && (
              <button
                type="button"
                disabled={loadingExample}
                onClick={handleLoadStarterExample}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-lg transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                {loadingExample ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-[#FF6900]" />
                )}
                Load Sample Example
              </button>
            )}

            <button
              type="button"
              onClick={() => setAiModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-gradient-to-r from-[#FF6900] to-[#C84D00] hover:from-[#E55E00] hover:to-[#CC5200] rounded-lg transition-colors cursor-pointer whitespace-nowrap shadow-xs"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Generate Table with AI (aiInterpreter)
            </button>

            <button
              type="button"
              onClick={() => openCreateTableModal('main')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2C2C31] hover:bg-[#1E1E22] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 text-[#FF6900]" />
              New Main Table
            </button>

            <button
              type="button"
              disabled={mainTables.length === 0}
              title={
                mainTables.length === 0
                  ? 'Create a Main Table first before creating a linked Sub Table'
                  : 'Create a Sub Table linked to a Main Table'
              }
              onClick={() => openCreateTableModal('sub')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Link2 className="w-3.5 h-3.5" />
              New Sub Table
            </button>

            <button
              type="button"
              onClick={() => {
                setPrintTableId(activeTable?.id || mainTables[0]?.id || visibleTables[0]?.id || '');
                setPrintModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#18181B] bg-white hover:bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5 text-[#C84D00]" />
              Print Employee Document
            </button>
          </div>
        )}
      </div>

      {/* Empty State when no tables exist yet */}
      {visibleTables.length === 0 ? (
        <div className="sample-print-hide bg-white border border-[#E3E3E3] rounded-xl p-10 text-center">
          <div className="w-11 h-11 rounded-xl bg-[#F6F6F6] border border-[#E3E3E3] flex items-center justify-center mx-auto text-[#FF6900]">
            <Table2 className="w-5 h-5" />
          </div>
          <h3 className="mt-4 font-display text-base font-bold text-[#111111]">
            {isDepartmentOnlyUser
              ? `No custom tables created by ${userDept} yet`
              : 'No custom tables created yet'}
          </h3>
          <p className="mt-1.5 text-xs text-[#646469] max-w-md mx-auto leading-relaxed">
            Start by creating a <strong>Main Table</strong> (for example: Column A = Name, Column B =
            Department, Column C = Number), or load the ready-to-test example with a linked Sub-Table.
          </p>
          {canEdit && (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => openCreateTableModal('main')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2C2C31] hover:bg-[#1E1E22] rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#FF6900]" />
                Create Main Table
              </button>
              <button
                type="button"
                disabled={loadingExample}
                onClick={handleLoadStarterExample}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-60"
              >
                {loadingExample ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                Load Sample Main + Sub Table
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="sample-print-hide grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Table Directory Panel */}
          <div className="lg:col-span-4 xl:col-span-3 bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E3E3E3] flex items-center justify-between">
              <span className="text-xs font-bold text-[#111111]">
                {isDepartmentOnlyUser ? `${userDept} Tables` : 'Saved Tables'} ({visibleTables.length})
              </span>
              <span className="text-[11px] font-mono tabular-nums text-[#646469]">
                {visibleRows.length} rows
              </span>
            </div>

            <div className="divide-y divide-[#EFEFEF]">
              {orderedTables.map((tbl) => {
                const isSelected = tbl.id === activeTable?.id;
                const rowCount = (rowsByTableId.get(tbl.id) ?? []).length;
                const parent = tbl.parentTableId ? tableById.get(tbl.parentTableId) : undefined;
                const lookupCount = tbl.columns.filter((c) => c.type === 'lookup').length;
                const tblOwnerDept = (tbl.department || '').trim() || 'Recruitment';

                return (
                  <button
                    key={tbl.id}
                    type="button"
                    onClick={() => {
                      setSelectedTableId(tbl.id);
                      setSearchQuery('');
                    }}
                    className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                      isSelected ? 'bg-[#FFF4ED]' : 'hover:bg-[#F6F6F6]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 min-w-0">
                        {tbl.tableKind === 'main' ? (
                          <Database
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isSelected ? 'text-[#C84D00]' : 'text-[#2C2C31]'
                            }`}
                          />
                        ) : (
                          <Link2
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isSelected ? 'text-[#C84D00]' : 'text-[#646469]'
                            }`}
                          />
                        )}
                        <span
                          className={`text-xs font-bold truncate ${
                            isSelected ? 'text-[#C84D00]' : 'text-[#111111]'
                          }`}
                        >
                          {tbl.name}
                        </span>
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-[#646469] shrink-0">
                        {rowCount}
                      </span>
                    </div>

                    <p className="mt-1 text-[11px] text-[#646469] truncate">
                      {!isDepartmentOnlyUser ? `${tblOwnerDept} · ` : ''}
                      {tbl.tableKind === 'main' ? 'Main Table' : 'Sub Table'} ·{' '}
                      {tbl.columns.length} cols
                      {parent ? ` · Linked to ${parent.name}` : ''}
                      {lookupCount > 0 ? ` · ${lookupCount} auto-lookup` : ''}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Active Table Workspace */}
          {activeTable && (
            <div className="lg:col-span-8 xl:col-span-9 bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
              {/* Active Table Header & Actions */}
              <div className="p-4 sm:p-5 border-b border-[#E3E3E3] flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[11px] font-semibold text-[#646469]">
                    <span className="text-[#C84D00]">
                      {activeTable.tableKind === 'main' ? 'Main Table' : 'Sub Table'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{(activeTable.department || '').trim() || 'Recruitment'}</span>
                    {activeTable.parentTableId && tableById.get(activeTable.parentTableId) && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          Parent: {tableById.get(activeTable.parentTableId)?.name}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {activeTable.columns.length} columns
                    </span>
                  </div>
                  <h3 className="font-display text-base font-bold text-[#111111] truncate mt-0.5">
                    {activeTable.name}
                  </h3>
                  {activeTable.description && (
                    <p className="text-xs text-[#646469] mt-0.5">{activeTable.description}</p>
                  )}
                </div>

                {canEdit && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditTableModal(activeTable)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Edit Columns
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteTable(activeTable)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete Table
                    </button>
                    <button
                      type="button"
                      onClick={openAddRowModal}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Row
                    </button>
                  </div>
                )}
              </div>

              {/* Search Toolbar */}
              <div className="px-4 sm:px-5 py-3 border-b border-[#EFEFEF] flex flex-wrap items-center justify-between gap-3 bg-[#FAFAFA]">
                <div className="relative flex-1 min-w-[220px] max-w-sm">
                  <Search className="w-3.5 h-3.5 text-[#646469] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={`Search inside ${activeTable.name}...`}
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
                <span className="text-xs text-[#646469] font-mono tabular-nums">
                  {activeTableRows.length} of{' '}
                  {(rowsByTableId.get(activeTable.id) ?? []).length} rows
                </span>
              </div>

              {/* Data Grid */}
              {activeTableRows.length === 0 ? (
                <div className="py-12 px-6 text-center">
                  <p className="font-display text-sm font-bold text-[#111111]">
                    {(rowsByTableId.get(activeTable.id) ?? []).length === 0
                      ? 'No rows in this table yet'
                      : 'No rows match your search'}
                  </p>
                  <p className="text-xs text-[#646469] mt-1">
                    {(rowsByTableId.get(activeTable.id) ?? []).length === 0
                      ? 'Click "Add Row" to insert your first record.'
                      : 'Try clearing the search query.'}
                  </p>
                </div>
              ) : (
                <ScrollableTableWrapper>
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#F6F6F6] border-b border-[#E3E3E3] text-[#323233]">
                        <th className="py-2.5 px-3 font-semibold w-12 text-center">#</th>
                        {activeTable.columns.map((col) => {
                          const srcTbl = col.sourceTableId
                            ? tableById.get(col.sourceTableId)
                            : activeTable.parentTableId
                              ? tableById.get(activeTable.parentTableId)
                              : undefined;
                          const srcRetCol =
                            srcTbl && col.sourceReturnColId
                              ? srcTbl.columns.find((c) => c.id === col.sourceReturnColId)
                              : undefined;
                          const srcLinkCol =
                            srcTbl && col.sourceColId
                              ? srcTbl.columns.find((c) => c.id === col.sourceColId)
                              : undefined;

                          return (
                            <th key={col.id} className="py-2.5 px-3 font-semibold whitespace-nowrap">
                              <div>{col.label}</div>
                              {col.type === 'lookup' && srcTbl && srcRetCol && (
                                <div className="text-[10px] font-normal text-[#C84D00]">
                                  Auto from {srcTbl.name} · {srcRetCol.label}
                                </div>
                              )}
                              {col.type === 'link' && srcTbl && srcLinkCol && (
                                <div className="text-[10px] font-normal text-[#646469]">
                                  Linked to {srcTbl.name} · {srcLinkCol.label}
                                </div>
                              )}
                            </th>
                          );
                        })}
                        {canEdit && (
                          <th className="py-2.5 px-3 font-semibold text-right w-24">Actions</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFEFEF]">
                      {activeTableRows.map(({ row, resolvedCells }, idx) => (
                        <tr key={row.id} className="hover:bg-[#FAFAFA] transition-colors">
                          <td className="py-2.5 px-3 font-mono tabular-nums text-[#646469] text-center">
                            {idx + 1}
                          </td>
                          {activeTable.columns.map((col) => {
                            const val = resolvedCells[col.id] || '';
                            const isNum = col.type === 'number';
                            return (
                              <td
                                key={col.id}
                                className={`py-2.5 px-3 text-[#111111] ${
                                  isNum ? 'font-mono tabular-nums' : ''
                                } ${col.type === 'lookup' ? 'font-medium text-[#15803D]' : ''}`}
                              >
                                {val || <span className="text-[#9CA3AF]">—</span>}
                              </td>
                            );
                          })}
                          {canEdit && (
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => openEditRowModal(row)}
                                aria-label="Edit row"
                                className="p-1.5 text-[#323233] hover:text-[#C84D00] hover:bg-[#FFF4ED] rounded cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteRow(row)}
                                aria-label="Delete row"
                                className="p-1.5 text-[#646469] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded cursor-pointer ml-1"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollableTableWrapper>
              )}
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Table & Columns Modal */}
      {tableModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#1E1E22]/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#111111]">
                  {editingTable
                    ? `Edit Table · ${editingTable.name}`
                    : tableKind === 'main'
                      ? 'Create New Main Table'
                      : 'Create New Sub Table'}
                </h3>
                <p className="text-xs text-[#646469] mt-0.5">
                  Define columns and optional Main-table lookup links.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTableModalOpen(false)}
                aria-label="Close modal"
                className="p-1.5 text-[#646469] hover:text-[#111111] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#323233] mb-1">
                    Table Name *
                  </label>
                  <input
                    type="text"
                    value={tableName}
                    onChange={(e) => setTableName(e.target.value)}
                    placeholder={
                      tableKind === 'main' ? 'e.g. Main Employee Table' : 'e.g. Sub Assignment Table'
                    }
                    className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:bg-white focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#323233] mb-1">
                    Table Type
                  </label>
                  <select
                    value={tableKind}
                    onChange={(e) => {
                      const next = e.target.value as SampleTableKind;
                      setTableKind(next);
                      if (next === 'sub' && !parentTableId && mainTables[0]) {
                        handleParentTableChange(mainTables[0].id);
                      }
                    }}
                    className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:bg-white focus:border-[#FF6900]"
                  >
                    <option value="main">Main Table</option>
                    <option value="sub" disabled={mainTables.length === 0}>
                      Sub Table (Links to Main Table)
                    </option>
                  </select>
                </div>

                {tableKind === 'sub' && (
                  <div>
                    <label className="block text-xs font-semibold text-[#323233] mb-1">
                      Default Main Table
                    </label>
                    <select
                      value={parentTableId}
                      onChange={(e) => handleParentTableChange(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:bg-white focus:border-[#FF6900]"
                    >
                      <option value="">Select Main Table...</option>
                      {mainTables
                        .filter((m) => m.id !== editingTable?.id)
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                <div className={tableKind === 'sub' ? '' : 'sm:col-span-2'}>
                  <label className="block text-xs font-semibold text-[#323233] mb-1">
                    Description (Optional)
                  </label>
                  <input
                    type="text"
                    value={tableDescription}
                    onChange={(e) => setTableDescription(e.target.value)}
                    placeholder="Short note about what this table tracks"
                    className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:bg-white focus:border-[#FF6900]"
                  />
                </div>
              </div>

              {/* Excel Upload for Table / Sub-table */}
              <div className="p-3.5 bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h5 className="text-xs font-bold text-[#1E293B] flex items-center gap-1.5">
                      <Upload className="w-3.5 h-3.5 text-[#0284C7]" />
                      Upload Excel File (.xlsx, .xls, .csv) to Auto-Extract Table &amp; Rows
                    </h5>
                    <p className="text-[11px] text-[#64748B] mt-0.5">
                      {excelImportedRowsDraft.length > 0
                        ? `Loaded ${excelImportedRowsDraft.length} rows from sheet "${selectedExcelSheet || 'Sheet1'}".`
                        : 'Upload an Excel sheet to automatically create columns and import all data rows.'}
                    </p>
                  </div>
                  <input
                    ref={excelTableInputRef}
                    type="file"
                    accept=".xlsx, .xls, .csv"
                    className="hidden"
                    onChange={(e) => void handleTableExcelUpload(e)}
                  />
                  <button
                    type="button"
                    disabled={uploadingTableExcel}
                    onClick={() => excelTableInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0284C7] hover:bg-[#02699C] rounded-lg cursor-pointer disabled:opacity-60 shrink-0 shadow-xs"
                  >
                    {uploadingTableExcel && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Upload Excel
                  </button>
                </div>

                {excelWorkbook && (
                  <div className="pt-2.5 border-t border-[#CBD5E1] grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {excelSheetNames.length > 1 && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[#1E293B]">
                          Sheet ({excelSheetNames.length}):
                        </span>
                        <select
                          value={selectedExcelSheet}
                          onChange={(e) => {
                            const nextSheet = e.target.value;
                            setSelectedExcelSheet(nextSheet);
                            if (excelWorkbook) {
                              parseExcelSheet(excelWorkbook, nextSheet);
                            }
                          }}
                          className="flex-1 min-w-0 px-2.5 py-1 text-xs bg-white border border-[#CBD5E1] rounded-md font-medium text-[#1E293B] focus:outline-none focus:border-[#0284C7]"
                        >
                          {excelSheetNames.map((sName) => (
                            <option key={sName} value={sName}>
                              {sName}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[#1E293B] shrink-0">
                        Header Row:
                      </span>
                      <select
                        value={excelHeaderRowIndex}
                        onChange={(e) => {
                          const nextRow = Number(e.target.value);
                          if (excelWorkbook && selectedExcelSheet) {
                            parseExcelSheet(excelWorkbook, selectedExcelSheet, nextRow);
                          }
                        }}
                        className="flex-1 min-w-0 px-2.5 py-1 text-xs bg-white border border-[#CBD5E1] rounded-md font-medium text-[#1E293B] focus:outline-none focus:border-[#0284C7]"
                      >
                        {excelRowPreviews.map((previewText, idx) => (
                          <option key={idx} value={idx}>
                            Row {idx + 1} — {previewText.slice(0, 48)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {excelImportedRowsDraft.length > 0 && columnsDraft.length > 0 && (
                  <div className="pt-2.5 border-t border-[#CBD5E1] space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-[#0F172A]">
                        Data Preview (showing {Math.min(3, excelImportedRowsDraft.length)} of {excelImportedRowsDraft.length} rows)
                      </span>
                      {editingTable && (
                        <span className="text-[#C84D00] font-medium">
                          Saving will replace existing rows in this table
                        </span>
                      )}
                    </div>
                    <div className="overflow-x-auto bg-white border border-[#E2E8F0] rounded-lg">
                      <table className="w-full text-left border-collapse text-[11px]">
                        <thead>
                          <tr className="bg-[#F1F5F9] border-b border-[#E2E8F0] text-[#334155]">
                            {columnsDraft.slice(0, 6).map((c) => (
                              <th key={c.id} className="px-2 py-1.5 font-semibold whitespace-nowrap">
                                {c.label}
                              </th>
                            ))}
                            {columnsDraft.length > 6 && (
                              <th className="px-2 py-1.5 font-normal text-[#64748B] whitespace-nowrap">
                                +{columnsDraft.length - 6} more
                              </th>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F1F5F9]">
                          {excelImportedRowsDraft.slice(0, 3).map((row, idx) => (
                            <tr key={idx}>
                              {columnsDraft.slice(0, 6).map((c) => {
                                const mappedIdx = excelColIdxByColId[c.id];
                                const val =
                                  mappedIdx !== undefined
                                    ? row[`__idx_${mappedIdx}`] ?? ''
                                    : row[c.label] ?? '';
                                return (
                                  <td
                                    key={c.id}
                                    className="px-2 py-1 text-[#0F172A] max-w-[140px] truncate whitespace-nowrap"
                                  >
                                    {val || <span className="text-[#94A3B8]">—</span>}
                                  </td>
                                );
                              })}
                              {columnsDraft.length > 6 && (
                                <td className="px-2 py-1 text-[#94A3B8]">...</td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>

              {/* Columns Configuration */}
              <div className="space-y-3 pt-2 border-t border-[#EFEFEF]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-[#111111]">
                      Columns ({columnsDraft.length})
                    </h4>
                    <p className="text-[11px] text-[#646469]">
                      Use <strong>Pick from Main Table</strong> for the match key (e.g. Name), and{' '}
                      <strong>Auto-Lookup from Main</strong> to pull values like Number or Date.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => addColumnDraft('text')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-md cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      Add Column
                    </button>
                    {tableKind === 'sub' && mainTables.length > 0 && (
                      <button
                        type="button"
                        onClick={() => addColumnDraft('lookup')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE8D6] border border-[#FFD2B3] rounded-md cursor-pointer"
                      >
                        <Link2 className="w-3 h-3" />
                        Add Auto-Lookup Column
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-2.5">
                  {columnsDraft.map((col, idx) => {
                    const effectiveSourceId = col.sourceTableId || parentTableId || mainTables[0]?.id || '';
                    const sourceMain = tableById.get(effectiveSourceId);
                    const otherLocalCols = columnsDraft.filter((c) => c.id !== col.id);

                    return (
                      <div
                        key={col.id}
                        className="p-3 bg-[#F9FAFB] border border-[#E3E3E3] rounded-lg space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[11px] font-mono font-semibold text-[#646469] w-6 text-center">
                            {String.fromCharCode(65 + idx)}
                          </span>

                          <input
                            type="text"
                            value={col.label}
                            onChange={(e) => updateColumnDraft(idx, { label: e.target.value })}
                            placeholder="Column Header"
                            className="flex-1 min-w-[140px] px-2.5 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-md focus:outline-none focus:border-[#FF6900]"
                          />

                          <select
                            value={col.type}
                            onChange={(e) =>
                              updateColumnDraft(idx, { type: e.target.value as SampleColumnType })
                            }
                            className="px-2.5 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-md focus:outline-none focus:border-[#FF6900]"
                          >
                            <option value="text">{COLUMN_TYPE_LABELS.text}</option>
                            <option value="number">{COLUMN_TYPE_LABELS.number}</option>
                            <option value="date">{COLUMN_TYPE_LABELS.date}</option>
                            {mainTables.length > 0 && (
                              <>
                                <option value="link">{COLUMN_TYPE_LABELS.link}</option>
                                <option value="lookup">{COLUMN_TYPE_LABELS.lookup}</option>
                              </>
                            )}
                          </select>

                          <div className="flex items-center gap-1 ml-auto">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveColumnDraft(idx, -1)}
                              aria-label="Move column up"
                              className="p-1 text-[#646469] hover:text-[#111111] disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === columnsDraft.length - 1}
                              onClick={() => moveColumnDraft(idx, 1)}
                              aria-label="Move column down"
                              className="p-1 text-[#646469] hover:text-[#111111] disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={columnsDraft.length <= 1}
                              onClick={() => removeColumnDraft(idx)}
                              aria-label="Remove column"
                              className="p-1 text-[#646469] hover:text-[#B91C1C] disabled:opacity-30 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Link Configuration */}
                        {col.type === 'link' && (
                          <div className="pl-8 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                            <div>
                              <label className="block text-[#646469] mb-1">
                                Source Main Table
                              </label>
                              <select
                                value={effectiveSourceId}
                                onChange={(e) => {
                                  const nextTbl = tableById.get(e.target.value);
                                  updateColumnDraft(idx, {
                                    sourceTableId: e.target.value,
                                    sourceColId: nextTbl?.columns[0]?.id || '',
                                  });
                                }}
                                className="w-full px-2 py-1.5 bg-white border border-[#E3E3E3] rounded-md"
                              >
                                {mainTables.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[#646469] mb-1">
                                Main Column to Pick From
                              </label>
                              <select
                                value={col.sourceColId || ''}
                                onChange={(e) =>
                                  updateColumnDraft(idx, { sourceColId: e.target.value })
                                }
                                className="w-full px-2 py-1.5 bg-white border border-[#E3E3E3] rounded-md"
                              >
                                <option value="">Select column...</option>
                                {(sourceMain?.columns ?? []).map((sc) => (
                                  <option key={sc.id} value={sc.id}>
                                    {sc.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        )}

                        {/* Lookup Configuration */}
                        {col.type === 'lookup' && (
                          <div className="pl-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
                            <div>
                              <label className="block text-[#646469] mb-1">
                                1. Match Local Column
                              </label>
                              <select
                                value={col.localMatchColId || ''}
                                onChange={(e) =>
                                  updateColumnDraft(idx, { localMatchColId: e.target.value })
                                }
                                className="w-full px-2 py-1.5 bg-white border border-[#E3E3E3] rounded-md"
                              >
                                <option value="">Select local column...</option>
                                {otherLocalCols.map((lc) => (
                                  <option key={lc.id} value={lc.id}>
                                    {lc.label}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label className="block text-[#646469] mb-1">
                                2. Main Table
                              </label>
                              <select
                                value={effectiveSourceId}
                                onChange={(e) => {
                                  const nextTbl = tableById.get(e.target.value);
                                  updateColumnDraft(idx, {
                                    sourceTableId: e.target.value,
                                    sourceMatchColId: nextTbl?.columns[0]?.id || '',
                                    sourceReturnColId:
                                      nextTbl?.columns[nextTbl.columns.length > 1 ? 1 : 0]?.id || '',
                                  });
                                }}
                                className="w-full px-2 py-1.5 bg-white border border-[#E3E3E3] rounded-md"
                              >
                                {mainTables.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.name}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label className="block text-[#646469] mb-1">
                                3. Match Main Column
                              </label>
                              <select
                                value={col.sourceMatchColId || ''}
                                onChange={(e) =>
                                  updateColumnDraft(idx, { sourceMatchColId: e.target.value })
                                }
                                className="w-full px-2 py-1.5 bg-white border border-[#E3E3E3] rounded-md"
                              >
                                <option value="">Select column...</option>
                                {(sourceMain?.columns ?? []).map((sc) => (
                                  <option key={sc.id} value={sc.id}>
                                    {sc.label}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label className="block text-[#646469] mb-1">
                                4. Get Value From
                              </label>
                              <select
                                value={col.sourceReturnColId || ''}
                                onChange={(e) =>
                                  updateColumnDraft(idx, { sourceReturnColId: e.target.value })
                                }
                                className="w-full px-2 py-1.5 bg-white border border-[#E3E3E3] rounded-md"
                              >
                                <option value="">Select column...</option>
                                {(sourceMain?.columns ?? []).map((sc) => (
                                  <option key={sc.id} value={sc.id}>
                                    {sc.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-[#E3E3E3] bg-[#FAFAFA] flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setTableModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-[#323233] bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingTable}
                onClick={handleSaveTable}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-60"
              >
                {savingTable && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {editingTable ? 'Save Table Changes' : 'Create Table'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Row Modal */}
      {rowModalOpen && activeTable && (
        <div className="fixed inset-0 z-50 bg-[#1E1E22]/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-xl w-full max-w-lg max-h-[90vh] flex flex-col shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#111111]">
                  {editingRow ? 'Edit Row' : 'Add New Row'} · {activeTable.name}
                </h3>
                <p className="text-xs text-[#646469] mt-0.5">
                  Auto-lookup columns fill automatically when a matching value is entered or selected.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRowModalOpen(false)}
                aria-label="Close modal"
                className="p-1.5 text-[#646469] hover:text-[#111111] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3.5">
              {activeTable.columns.map((col) => {
                const value = rowCellsDraft[col.id] ?? '';

                if (col.type === 'lookup') {
                  const lookupRes = resolveLookupValue(
                    col,
                    rowCellsDraft,
                    activeTable.parentTableId
                  );
                  return (
                    <div key={col.id}>
                      <label className="flex items-center justify-between text-xs font-semibold text-[#323233] mb-1">
                        <span>{col.label}</span>
                        <span className="text-[10px] font-normal text-[#C84D00] flex items-center gap-1">
                          <ArrowRight className="w-3 h-3" />
                          {lookupRes.sourceTableName || 'Main Table'}
                          {lookupRes.sourceColLabel ? ` · ${lookupRes.sourceColLabel}` : ''}
                        </span>
                      </label>
                      <input
                        type="text"
                        readOnly
                        value={lookupRes.value}
                        placeholder="Auto-filled when match found"
                        className="w-full px-3 py-2 text-xs bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D] font-semibold rounded-lg focus:outline-none"
                      />
                    </div>
                  );
                }

                if (col.type === 'link') {
                  const linkOpts = getLinkColumnOptions(col, activeTable.parentTableId);
                  const datalistId = `sample_link_${col.id}`;
                  return (
                    <div key={col.id}>
                      <label className="flex items-center justify-between text-xs font-semibold text-[#323233] mb-1">
                        <span>{col.label}</span>
                        <span className="text-[10px] font-normal text-[#646469]">
                          Select or type from Main Table ({linkOpts.length})
                        </span>
                      </label>
                      {linkOpts.length > 0 ? (
                        <div className="space-y-1.5">
                          <select
                            value={linkOpts.includes(value) ? value : '__custom__'}
                            onChange={(e) => {
                              if (e.target.value !== '__custom__') {
                                handleRowCellChange(col.id, e.target.value);
                              }
                            }}
                            className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:bg-white focus:border-[#FF6900]"
                          >
                            <option value="__custom__">Select value or type below...</option>
                            {linkOpts.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            list={datalistId}
                            value={value}
                            onChange={(e) => handleRowCellChange(col.id, e.target.value)}
                            placeholder={`Type or pick ${col.label}...`}
                            className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                          />
                          <datalist id={datalistId}>
                            {linkOpts.map((opt) => (
                              <option key={opt} value={opt} />
                            ))}
                          </datalist>
                        </div>
                      ) : (
                        <input
                          type="text"
                          value={value}
                          onChange={(e) => handleRowCellChange(col.id, e.target.value)}
                          placeholder={`Enter ${col.label}...`}
                          className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:bg-white focus:border-[#FF6900]"
                        />
                      )}
                    </div>
                  );
                }

                return (
                  <div key={col.id}>
                    <label className="block text-xs font-semibold text-[#323233] mb-1">
                      {col.label}
                    </label>
                    <input
                      type={col.type === 'date' ? 'date' : col.type === 'number' ? 'number' : 'text'}
                      value={value}
                      onChange={(e) => handleRowCellChange(col.id, e.target.value)}
                      placeholder={`Enter ${col.label}`}
                      className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:bg-white focus:border-[#FF6900]"
                    />
                  </div>
                );
              })}
            </div>

            <div className="px-5 py-3.5 border-t border-[#E3E3E3] bg-[#FAFAFA] flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setRowModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-[#323233] bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingRow}
                onClick={handleSaveRow}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-60"
              >
                {savingRow && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {editingRow ? 'Save Row' : 'Add Row'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Table Modal */}
      {confirmDeleteTable && (
        <div className="fixed inset-0 z-50 bg-[#1E1E22]/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-xl w-full max-w-md p-5 space-y-4 shadow-xl">
            <h3 className="font-display text-base font-bold text-[#111111]">
              Delete &ldquo;{confirmDeleteTable.name}&rdquo;?
            </h3>
            <p className="text-xs text-[#646469] leading-relaxed">
              This will permanently delete the table and all{' '}
              <strong className="text-[#111111]">
                {(rowsByTableId.get(confirmDeleteTable.id) ?? []).length}
              </strong>{' '}
              rows inside it.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteTable(null)}
                className="px-4 py-2 text-xs font-semibold text-[#323233] bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDeleteTable}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer disabled:opacity-60"
              >
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Delete Table
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Row Modal */}
      {confirmDeleteRow && (
        <div className="fixed inset-0 z-50 bg-[#1E1E22]/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-xl w-full max-w-md p-5 space-y-4 shadow-xl">
            <h3 className="font-display text-base font-bold text-[#111111]">
              Delete Row?
            </h3>
            <p className="text-xs text-[#646469] leading-relaxed">
              Are you sure you want to permanently remove this row from{' '}
              <strong className="text-[#111111]">{activeTable?.name}</strong>?
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteRow(null)}
                className="px-4 py-2 text-xs font-semibold text-[#323233] bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDeleteRow}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer disabled:opacity-60"
              >
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Delete Row
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Print Employee Document Modal */}
      {printModalOpen && (
        <div className="sample-print-modal-overlay fixed inset-0 z-50 bg-[#1E1E22]/60 flex items-center justify-center p-4">
          <div className="sample-print-modal-card bg-white border border-[#E3E3E3] rounded-xl w-full max-w-6xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="sample-print-hide px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-display text-base font-bold text-[#111111] flex items-center gap-2">
                  <Printer className="w-4 h-4 text-[#C84D00]" />
                  Print Employee Document &amp; Form Generator
                </h3>
                <p className="text-xs text-[#646469] mt-0.5">
                  Upload your Word (.docx) form and pick an employee record. Your exact Word layout, tables, fonts, and logos are preserved during preview and printing.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPrintModalOpen(false)}
                aria-label="Close modal"
                className="p-1.5 text-[#646469] hover:text-[#111111] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="sample-print-grid flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#E3E3E3] overflow-hidden">
              {/* Left Column: Selection & Template Options */}
              <div className="sample-print-hide lg:col-span-4 p-5 space-y-4 bg-[#FAFAFA] overflow-y-auto">
                <div>
                  <label className="block text-xs font-semibold text-[#323233] mb-1">
                    1. Select Source Table
                  </label>
                  <select
                    value={printTableId}
                    onChange={(e) => {
                      setPrintTableId(e.target.value);
                      setPrintRowId('');
                    }}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  >
                    <option value="">Choose table...</option>
                    {visibleTables.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.tableKind === 'main' ? 'Main' : 'Sub'})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#323233] mb-1">
                    2. Search &amp; Select Employee / Record
                  </label>
                  <div className="relative mb-2">
                    <Search className="w-3 h-3 text-[#646469] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={employeeSearchQuery}
                      onChange={(e) => setEmployeeSearchQuery(e.target.value)}
                      placeholder="Type name, email, or number to search..."
                      className="w-full pl-7 pr-2.5 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-md focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>

                  {printTableId ? (
                    <div className="max-h-48 overflow-y-auto border border-[#E3E3E3] rounded-lg bg-white divide-y divide-[#EFEFEF]">
                      {!employeeSearchQuery.trim() ? (
                        <div className="p-4 text-center text-xs text-[#646469]">
                          Type a name, email, or number above to search matching employees...
                        </div>
                      ) : filteredPrintRows.length === 0 ? (
                        <div className="p-3 text-center text-xs text-[#646469]">
                          No employee records match your search query.
                        </div>
                      ) : (
                        filteredPrintRows.map((row, rIdx) => {
                          const targetTbl = tableById.get(printTableId);
                          const resolved = targetTbl ? computeResolvedCells(targetTbl, row.cells) : row.cells;
                          const isSelected = row.id === printRowId;
                          const summaryText = targetTbl
                            ? targetTbl.columns.map((c) => `${c.label}: ${resolved[c.id] || '—'}`).join(' · ')
                            : '';

                          return (
                            <button
                              key={row.id}
                              type="button"
                              onClick={() => setPrintRowId(row.id)}
                              className={`w-full text-left p-2.5 text-xs transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                                isSelected ? 'bg-[#FFF4ED] border-l-2 border-[#FF6900]' : 'hover:bg-[#F6F6F6]'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="font-bold text-[#111111] truncate">
                                  Row #{rIdx + 1} · {targetTbl && targetTbl.columns[0] ? resolved[targetTbl.columns[0].id] || 'Unnamed' : 'Row'}
                                </div>
                                <div className="text-[11px] text-[#646469] truncate mt-0.5">
                                  {summaryText}
                                </div>
                              </div>
                              {isSelected && (
                                <span className="text-[10px] font-bold text-[#C84D00] bg-[#FFD2B3]/40 px-1.5 py-0.5 rounded shrink-0">
                                  Selected
                                </span>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  ) : (
                    <div className="p-3 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg text-center text-xs text-[#646469]">
                      Select a Source Table first in Step 1.
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#323233] mb-1">
                    Document File Name (for Save/Print PDF)
                  </label>
                  <input
                    type="text"
                    value={customFileName}
                    onChange={(e) => setCustomFileName(e.target.value)}
                    placeholder="e.g. Employee_Joining_Form"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#323233] mb-1">
                    3. Upload Word Form (.docx) or Pick Saved Template
                  </label>
                  <input
                    ref={wordInputRef}
                    type="file"
                    accept=".docx"
                    className="hidden"
                    onChange={(e) => void handleWordTemplateUpload(e)}
                  />
                  <div className="flex items-center gap-2 mb-2.5">
                    <button
                      type="button"
                      disabled={uploadingDocx}
                      onClick={() => wordInputRef.current?.click()}
                      className="flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#18181B] bg-white hover:bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg cursor-pointer disabled:opacity-60 shadow-xs"
                    >
                      {uploadingDocx ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FF6900] shrink-0" />
                      ) : (
                        <Upload className="w-3.5 h-3.5 text-[#FF6900] shrink-0" />
                      )}
                      <span className="truncate">
                        {docxFileName ? docxFileName : 'Upload Word Form (.docx)'}
                      </span>
                    </button>
                    {docxBuffer && (
                      <button
                        type="button"
                        onClick={() => {
                          setDocxBuffer(null);
                          setDocxBase64('');
                          setDocxFileName('');
                          setDocxPlaceholders([]);
                          setPlaceholderOverrides({});
                          setPopulatedDocxBuffer(null);
                        }}
                        title="Clear uploaded Word file"
                        className="px-2.5 py-2 text-xs font-semibold text-[#646469] hover:text-[#DC2626] bg-white border border-[#E3E3E3] rounded-lg cursor-pointer shrink-0"
                      >
                        Clear
                      </button>
                    )}
                  </div>

                  {docxBuffer && docxPlaceholders.length > 0 && (
                    <div className="p-3 bg-white border border-[#E3E3E3] rounded-lg space-y-2 mb-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-[#111111]">
                          Detected Word Placeholders ({docxPlaceholders.length})
                        </span>
                        <span className="text-[10px] text-[#646469]">Auto-mapped</span>
                      </div>
                      <div className="max-h-44 overflow-y-auto space-y-2 pr-1">
                        {docxPlaceholders.map((ph) => {
                          const override = placeholderOverrides[ph];
                          const autoCol = selectedPrintTable
                            ? findAutoMatchingColumn(ph, selectedPrintTable.columns)
                            : undefined;
                          const selectVal =
                            override?.mode === 'custom'
                              ? '__custom__'
                              : override?.mode === 'column' && override.columnId
                                ? override.columnId
                                : '__auto__';
                          const currentResolved = valuesByLowerKey[ph.trim().toLowerCase()];

                          return (
                            <div
                              key={ph}
                              className="p-2 bg-[#FAFAFA] border border-[#EFEFEF] rounded-md space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[11px] font-bold text-[#C84D00] truncate">
                                  {`{${ph}}`}
                                </span>
                                <span className="text-[10px] text-[#646469] truncate max-w-[130px]">
                                  {currentResolved !== undefined
                                    ? currentResolved || '(empty)'
                                    : 'Unmatched'}
                                </span>
                              </div>
                              <select
                                value={selectVal}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setPlaceholderOverrides((prev) => {
                                    const next = { ...prev };
                                    if (v === '__auto__') {
                                      delete next[ph];
                                    } else if (v === '__custom__') {
                                      next[ph] = {
                                        mode: 'custom',
                                        customValue: prev[ph]?.customValue ?? '',
                                      };
                                    } else {
                                      next[ph] = { mode: 'column', columnId: v };
                                    }
                                    return next;
                                  });
                                }}
                                className="w-full px-2 py-1 text-[11px] bg-white border border-[#E3E3E3] rounded focus:outline-none focus:border-[#FF6900]"
                              >
                                <option value="__auto__">
                                  Auto-match {autoCol ? `(${autoCol.label})` : '(No match)'}
                                </option>
                                {selectedPrintTable?.columns.map((col) => (
                                  <option key={col.id} value={col.id}>
                                    Column: {col.label}
                                  </option>
                                ))}
                                <option value="__custom__">Enter Custom Value...</option>
                              </select>
                              {override?.mode === 'custom' && (
                                <input
                                  type="text"
                                  value={override.customValue ?? ''}
                                  onChange={(e) =>
                                    setPlaceholderOverrides((prev) => ({
                                      ...prev,
                                      [ph]: { mode: 'custom', customValue: e.target.value },
                                    }))
                                  }
                                  placeholder={`Type value for {${ph}}...`}
                                  className="w-full px-2 py-1 text-[11px] bg-white border border-[#E3E3E3] rounded focus:outline-none focus:border-[#FF6900]"
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {visibleDocumentTemplates.length > 0 && (
                    <div className="space-y-1.5 mb-3">
                      <span className="text-[11px] font-semibold text-[#646469]">
                        Saved Templates (Forever Stored):
                      </span>
                      <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                        {visibleDocumentTemplates.map((tmpl) => (
                          <div
                            key={tmpl.id}
                            className="flex items-center justify-between gap-2 p-2 bg-white border border-[#E3E3E3] rounded-lg hover:border-[#FF6900] transition-colors"
                          >
                            <button
                              type="button"
                              onClick={() => void handleLoadSavedTemplate(tmpl)}
                              className="text-left text-xs font-semibold text-[#111111] truncate flex-1 hover:text-[#C84D00] cursor-pointer flex items-center gap-1.5 min-w-0"
                            >
                              <FileText className="w-3.5 h-3.5 text-[#FF6900] shrink-0" />
                              <span className="truncate">{tmpl.name}</span>
                              {tmpl.docxBase64 ? (
                                <span className="text-[9px] font-bold uppercase text-[#C84D00] bg-[#FFF4ED] px-1.5 py-0.5 rounded shrink-0">
                                  Word
                                </span>
                              ) : (
                                <span className="text-[9px] font-medium text-[#646469] bg-[#F3F4F6] px-1.5 py-0.5 rounded shrink-0">
                                  Text only
                                </span>
                              )}
                            </button>
                            {confirmDeleteTemplateId === tmpl.id ? (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={deletingTemplate}
                                  onClick={() => void handleDeleteSavedTemplate(tmpl.id, tmpl.name)}
                                  className="px-2 py-0.5 text-[10px] font-bold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded cursor-pointer disabled:opacity-50"
                                >
                                  {deletingTemplate ? '...' : 'Delete'}
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingTemplate}
                                  onClick={() => setConfirmDeleteTemplateId(null)}
                                  className="px-1.5 py-0.5 text-[10px] font-semibold text-[#646469] hover:text-[#111111] bg-[#F3F4F6] rounded cursor-pointer"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTemplateId(tmpl.id)}
                                disabled={deletingTemplate}
                                aria-label="Delete template"
                                className="p-1 text-[#646469] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded cursor-pointer shrink-0"
                                title="Delete saved template"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="p-3 bg-white border border-[#E3E3E3] rounded-lg space-y-2 mt-2">
                    <span className="text-[11px] font-bold text-[#111111] block">
                      Save Current Template Permanently
                    </span>
                    <input
                      type="text"
                      value={saveTemplateName}
                      onChange={(e) => setSaveTemplateName(e.target.value)}
                      placeholder="Template Name (e.g. Joining Letter Form)"
                      className="w-full px-2.5 py-1.5 text-xs bg-[#FAFAFA] border border-[#E3E3E3] rounded-md focus:outline-none focus:border-[#FF6900]"
                    />
                    <button
                      type="button"
                      disabled={savingTemplate || !saveTemplateName.trim()}
                      onClick={() => void handleSaveTemplatePermanently()}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-md cursor-pointer disabled:opacity-50"
                    >
                      {savingTemplate && <Loader2 className="w-3 h-3 animate-spin" />}
                      Save Template Forever
                    </button>
                  </div>
                </div>

                {!docxBuffer && (
                  <div>
                    <label className="block text-xs font-semibold text-[#323233] mb-1">
                      Plain Text Template (if no .docx uploaded — use {'{{Column}}'} or {'{Column}'})
                    </label>
                    <textarea
                      rows={5}
                      value={customPrintContent}
                      onChange={(e) => setCustomPrintContent(e.target.value)}
                      placeholder="Upload a Word (.docx) form above to preserve exact formatting, or type plain template text here..."
                      className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>
                )}
              </div>

              {/* Right Column: Live Exact Word Preview & Print Action */}
              <div className="sample-print-right-col lg:col-span-8 p-5 bg-white flex flex-col min-h-0 overflow-hidden">
                <div className="sample-print-hide flex items-center justify-between gap-2 pb-3 border-b border-[#E3E3E3] shrink-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[#111111]">
                      {docxBuffer ? 'Word Document Preview (Exact Format)' : 'Document Preview'}
                    </span>
                    {renderingDocx && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#C84D00]">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Updating...
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {docxBuffer && (
                      <div className="inline-flex rounded-md border border-[#E3E3E3] overflow-hidden text-[11px]">
                        <button
                          type="button"
                          onClick={() => setPreviewZoomMode('fit')}
                          className={`px-2 py-0.5 font-semibold cursor-pointer ${
                            previewZoomMode === 'fit'
                              ? 'bg-[#2C2C31] text-white'
                              : 'bg-white text-[#646469] hover:bg-[#F6F6F6]'
                          }`}
                        >
                          Fit Page
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewZoomMode('actual')}
                          className={`px-2 py-0.5 font-semibold cursor-pointer ${
                            previewZoomMode === 'actual'
                              ? 'bg-[#2C2C31] text-white'
                              : 'bg-white text-[#646469] hover:bg-[#F6F6F6]'
                          }`}
                        >
                          100%
                        </button>
                      </div>
                    )}
                    <span className="text-[11px] font-mono text-[#646469]">
                      {selectedPrintRow ? 'Data Inserted · Ready to Print' : 'Select Employee on Left'}
                    </span>
                  </div>
                </div>

                <div
                  ref={previewAreaRef}
                  className="sample-print-preview-area flex-1 min-h-0 overflow-auto mt-3 rounded-lg border border-[#E3E3E3] bg-[#F3F4F6]"
                >
                  {docxBuffer ? (
                    <div>
                      {!selectedPrintRow && (
                        <div className="sample-print-hide bg-[#FFF4ED] border-b border-[#FFD2B3] px-4 py-2 text-[11px] text-[#A23B00]">
                          Previewing your original Word layout. Search and select an employee on the left to automatically insert their data into the form.
                        </div>
                      )}
                      <div
                        ref={docxPreviewRef}
                        className="sample-docx-preview"
                        style={{ zoom: previewZoomMode === 'fit' ? fitZoom : 1 }}
                      />
                    </div>
                  ) : !selectedPrintTable || !selectedPrintRow ? (
                    <div className="py-20 px-6 text-center text-xs text-[#646469]">
                      Upload a Word (.docx) form on the left to preserve your exact Word formatting, or select an employee record to preview text template output.
                    </div>
                  ) : (
                    <div className="sample-text-doc-sheet bg-white m-4 p-8 border border-[#E5E7EB] shadow-xs text-xs leading-relaxed whitespace-pre-wrap text-[#111111] font-sans">
                      {replacePlaceholdersInText(customPrintContent, valuesByLowerKey)}
                    </div>
                  )}
                </div>

                <div className="sample-print-hide pt-4 mt-4 border-t border-[#E3E3E3] flex flex-wrap items-center justify-end gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPrintModalOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                  {docxBuffer && (
                    <button
                      type="button"
                      disabled={renderingDocx}
                      onClick={handleDownloadPopulatedDocx}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#111111] bg-white hover:bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      <Download className="w-4 h-4 text-[#C84D00]" />
                      Download Word (.docx)
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!docxBuffer && (!printTableId || !printRowId)}
                    onClick={handlePrintDocument}
                    className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    <Printer className="w-4 h-4" />
                    Print / Export PDF
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* AI Prompt Table Generator Modal (aiInterpreter) */}
      {aiModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#1E1E22]/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-xl w-full max-w-lg overflow-hidden shadow-2xl flex flex-col">
            <div className="px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#FF6900] to-[#C84D00] flex items-center justify-center text-white shadow-xs">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-display text-base font-bold text-[#111111]">
                    Generate Table &amp; Lookup with aiInterpreter
                  </h3>
                  <p className="text-xs text-[#646469] mt-0.5">
                    Describe what table you want in natural language. aiInterpreter will interpret it and build the columns and lookup functions for you.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAiModalOpen(false)}
                aria-label="Close modal"
                className="p-1.5 text-[#646469] hover:text-[#111111] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#323233] mb-1.5">
                  Describe Your Table &amp; Requirements
                </label>
                <textarea
                  rows={4}
                  value={aiPromptInput}
                  onChange={(e) => setAiPromptInput(e.target.value)}
                  placeholder="e.g. Create a sub-table for Employee Bonuses that links to the Main Employee Table by Name and auto-lookups Department and Salary number..."
                  className="w-full px-3.5 py-2.5 text-xs bg-[#FAFAFA] border border-[#E3E3E3] rounded-lg focus:outline-none focus:bg-white focus:border-[#FF6900] leading-relaxed resize-none"
                />
              </div>

              <div className="p-3 bg-[#FFF4ED] border border-[#FFD2B3] rounded-lg text-[11px] text-[#A23B00] space-y-1">
                <p className="font-bold flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  aiInterpreter Intelligence Features:
                </p>
                <ul className="list-disc list-inside space-y-0.5 text-[#643200]">
                  <li>Automatically detects whether it should be a Main or Sub table</li>
                  <li>Sets up cross-table linking and live auto-lookups from your Main tables</li>
                  <li>Generates clean column headers (Text, Number, Date, Link, Lookup)</li>
                </ul>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-[#E3E3E3] bg-[#FAFAFA] flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setAiModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-[#323233] bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={generatingTableWithAi || !aiPromptInput.trim()}
                onClick={() => void handleGenerateTableWithAi()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-50 shadow-xs"
              >
                {generatingTableWithAi ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {generatingTableWithAi ? 'Interpreting Prompt...' : 'Generate with aiInterpreter'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
