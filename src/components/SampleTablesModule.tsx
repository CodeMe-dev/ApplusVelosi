import { useEffect, useMemo, useRef, useState } from 'react';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Database,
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
import { useAppData } from '../context/AppDataContext';
import { formatFriendlyFirestoreError } from '../firebase';
import {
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
  const [printTemplateKind, setPrintTemplateKind] = useState<string>('memo');
  const [customPrintContent, setCustomPrintContent] = useState(
    'OFFICIAL EMPLOYMENT RECORD & VERIFICATION\n\nEmployee Name: {{Name}}\nDepartment: {{Department}}\nID / Number: {{Number}}\n\nThis document confirms the official records and active status of the employee listed above within the organization.\n\nAuthorized Signature: _______________________\nDate: _______________________'
  );
  const [uploadingDocx, setUploadingDocx] = useState(false);
  const [docxFileName, setDocxFileName] = useState<string>('');
  const [customFileName, setCustomFileName] = useState<string>('Employee_Joining_Form');
  const [employeeSearchQuery, setEmployeeSearchQuery] = useState('');
  const [saveTemplateName, setSaveTemplateName] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [deletingTemplate, setDeletingTemplate] = useState(false);
  const wordInputRef = useRef<HTMLInputElement>(null);
  const [excelImportedRowsDraft, setExcelImportedRowsDraft] = useState<Record<string, any>[]>([]);
  const [uploadingTableExcel, setUploadingTableExcel] = useState(false);
  const [excelWorkbook, setExcelWorkbook] = useState<any | null>(null);
  const [excelSheetNames, setExcelSheetNames] = useState<string[]>([]);
  const [selectedExcelSheet, setSelectedExcelSheet] = useState<string>('');
  const excelTableInputRef = useRef<HTMLInputElement>(null);

  function parseExcelSheet(workbook: any, sheetName: string) {
    const worksheet = workbook.Sheets[sheetName];
    if (!worksheet) return;
    const jsonData = XLSX.utils.sheet_to_json<Record<string, any>>(worksheet, { defval: '' });
    if (jsonData.length === 0) {
      notify('error', `Sheet "${sheetName}" contains no data rows.`);
      return;
    }
    const firstRow = jsonData[0];
    const headers = Object.keys(firstRow);
    if (headers.length === 0) {
      notify('error', `No column headers found in sheet "${sheetName}".`);
      return;
    }

    const newCols: SampleColumnDef[] = headers.map((h, i) => ({
      id: makeColumnId(i + 1),
      label: h.trim() || `Column ${i + 1}`,
      type: 'text',
    }));

    setColumnsDraft(newCols);
    setExcelImportedRowsDraft(jsonData);
    notify('success', `Switched to sheet "${sheetName}" (${newCols.length} columns, ${jsonData.length} rows).`);
  }

  async function handleTableExcelUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (excelTableInputRef.current) excelTableInputRef.current.value = '';
    setUploadingTableExcel(true);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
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
    const content = customPrintContent.trim();
    if (!content) {
      notify('error', 'Template content cannot be empty.');
      return;
    }
    setSavingTemplate(true);
    try {
      await saveSampleDocumentTemplate(profile, { name, content });
      notify('success', `Saved template "${name}" permanently.`);
      setSaveTemplateName('');
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSavingTemplate(false);
    }
  }

  async function handleDeleteSavedTemplate(templateId: string, templateName: string) {
    if (!profile) return;
    if (!window.confirm(`Are you sure you want to permanently delete saved template "${templateName}"?`)) {
      return;
    }
    setDeletingTemplate(true);
    try {
      await deleteSampleDocumentTemplate(profile, templateId);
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
      const result = await mammoth.extractRawText({ arrayBuffer: buffer });
      const text = (result.value || '').trim();
      if (text) {
        setDocxFileName(file.name);
        setCustomPrintContent(text);
        setPrintTemplateKind('memo');
        notify('success', `Loaded Word form template "${file.name}".`);
      } else {
        notify('error', 'No text extracted from Word document.');
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to read Word document.');
    } finally {
      setUploadingDocx(false);
    }
  }

  const canEdit = permissions.canCreateCandidate || permissions.canEditCandidate;

  const mainTables = useMemo(
    () => sampleTables.filter((t) => t.tableKind === 'main'),
    [sampleTables]
  );

  const tableById = useMemo(() => {
    const map = new Map<string, SampleTableRecord>();
    for (const t of sampleTables) {
      map.set(t.id, t);
    }
    return map;
  }, [sampleTables]);

  const rowsByTableId = useMemo(() => {
    const map = new Map<string, SampleTableRowRecord[]>();
    for (const r of sampleRows) {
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
  }, [sampleRows]);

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

  // Keep selectedTableId synced with available tables
  useEffect(() => {
    if (sampleTables.length === 0) {
      if (selectedTableId) setSelectedTableId('');
      return;
    }
    if (!selectedTableId || !tableById.has(selectedTableId)) {
      setSelectedTableId(sampleTables[0].id);
    }
  }, [sampleTables, selectedTableId, tableById]);

  const activeTable = selectedTableId ? tableById.get(selectedTableId) ?? null : null;

  // Ordered table navigation list: each Main table followed by its Sub-tables, plus any unlinked Sub-tables
  const orderedTables = useMemo(() => {
    const result: SampleTableRecord[] = [];
    const placed = new Set<string>();
    for (const main of mainTables) {
      result.push(main);
      placed.add(main.id);
      for (const sub of sampleTables) {
        if (sub.tableKind === 'sub' && sub.parentTableId === main.id && !placed.has(sub.id)) {
          result.push(sub);
          placed.add(sub.id);
        }
      }
    }
    for (const t of sampleTables) {
      if (!placed.has(t.id)) {
        result.push(t);
      }
    }
    return result;
  }, [mainTables, sampleTables]);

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

      if (excelImportedRowsDraft.length > 0 && !editingTable) {
        const currentCols = validCols;
        for (let rIdx = 0; rIdx < excelImportedRowsDraft.length; rIdx++) {
          const rawRow = excelImportedRowsDraft[rIdx];
          const cellRecord: Record<string, string> = {};
          for (const col of currentCols) {
            const matchedKey = Object.keys(rawRow).find(
              (k) => k.trim().toLowerCase() === col.label.trim().toLowerCase()
            );
            cellRecord[col.id] = matchedKey !== undefined ? String(rawRow[matchedKey] ?? '') : '';
          }
          await createSampleRow(profile, {
            tableId: newId,
            rowOrder: rIdx + 1,
            cells: cellRecord,
          });
        }
        notify('success', `Imported ${excelImportedRowsDraft.length} rows from Excel into "${cleanName}".`);
      }
      setExcelImportedRowsDraft([]);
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
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-bold text-[#111111]">
            Customize Table &amp; Form · Custom Tables &amp; Sub-Table Lookups
          </h2>
          <p className="text-xs text-[#646469] mt-1 max-w-2xl">
            Create Main tables with custom columns (Name, Date, Number, etc.), then create Sub-tables
            that match a column and automatically pull values from any Main table. Everything saves
            and updates live.
          </p>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {sampleTables.length === 0 && (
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
                setPrintTableId(activeTable?.id || mainTables[0]?.id || sampleTables[0]?.id || '');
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
      {sampleTables.length === 0 ? (
        <div className="bg-white border border-[#E3E3E3] rounded-xl p-10 text-center">
          <div className="w-11 h-11 rounded-xl bg-[#F6F6F6] border border-[#E3E3E3] flex items-center justify-center mx-auto text-[#FF6900]">
            <Table2 className="w-5 h-5" />
          </div>
          <h3 className="mt-4 font-display text-base font-bold text-[#111111]">
            No custom tables created yet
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Table Directory Panel */}
          <div className="lg:col-span-4 xl:col-span-3 bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E3E3E3] flex items-center justify-between">
              <span className="text-xs font-bold text-[#111111]">
                Saved Tables ({sampleTables.length})
              </span>
              <span className="text-[11px] font-mono tabular-nums text-[#646469]">
                {sampleRows.length} rows
              </span>
            </div>

            <div className="divide-y divide-[#EFEFEF]">
              {orderedTables.map((tbl) => {
                const isSelected = tbl.id === activeTable?.id;
                const rowCount = (rowsByTableId.get(tbl.id) ?? []).length;
                const parent = tbl.parentTableId ? tableById.get(tbl.parentTableId) : undefined;
                const lookupCount = tbl.columns.filter((c) => c.type === 'lookup').length;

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

                {excelSheetNames.length > 1 && (
                  <div className="pt-2.5 border-t border-[#CBD5E1] flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#1E293B]">
                      Multiple Sheets Detected ({excelSheetNames.length}): Select Sheet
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
                      className="px-2.5 py-1 text-xs bg-white border border-[#CBD5E1] rounded-md font-medium text-[#1E293B] focus:outline-none focus:border-[#0284C7]"
                    >
                      {excelSheetNames.map((sName) => (
                        <option key={sName} value={sName}>
                          {sName}
                        </option>
                      ))}
                    </select>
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
        <div className="fixed inset-0 z-50 bg-[#1E1E22]/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-display text-base font-bold text-[#111111] flex items-center gap-2">
                  <Printer className="w-4 h-4 text-[#C84D00]" />
                  Print Employee Document &amp; Form Generator
                </h3>
                <p className="text-xs text-[#646469] mt-0.5">
                  Select an employee record from your tables to automatically populate official document templates for printing.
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

            <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-[#E3E3E3] overflow-y-auto">
              {/* Left Column: Selection & Template Options */}
              <div className="md:col-span-5 p-5 space-y-4 bg-[#FAFAFA]">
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
                    {sampleTables.map((t) => (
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
                    <div className="max-h-52 overflow-y-auto border border-[#E3E3E3] rounded-lg bg-white divide-y divide-[#EFEFEF]">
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
                  <button
                    type="button"
                    disabled={uploadingDocx}
                    onClick={() => wordInputRef.current?.click()}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#18181B] bg-white hover:bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg cursor-pointer disabled:opacity-60 mb-2.5 shadow-xs"
                  >
                    {uploadingDocx ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FF6900]" />
                    ) : (
                      <Upload className="w-3.5 h-3.5 text-[#FF6900]" />
                    )}
                    {docxFileName ? `Word Template: ${docxFileName}` : 'Upload Word Form (.docx)'}
                  </button>

                  {sampleDocumentTemplates.length > 0 && (
                    <div className="space-y-1.5 mb-3">
                      <span className="text-[11px] font-semibold text-[#646469]">
                        Saved Templates (Forever Stored):
                      </span>
                      <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                        {sampleDocumentTemplates.map((tmpl) => (
                          <div
                            key={tmpl.id}
                            className="flex items-center justify-between gap-2 p-2 bg-white border border-[#E3E3E3] rounded-lg hover:border-[#FF6900] transition-colors"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setCustomPrintContent(tmpl.content);
                                setCustomFileName(tmpl.name.replace(/\s+/g, '_'));
                                notify('success', `Loaded saved template "${tmpl.name}".`);
                              }}
                              className="text-left text-xs font-semibold text-[#111111] truncate flex-1 hover:text-[#C84D00] cursor-pointer"
                            >
                              📁 {tmpl.name}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteSavedTemplate(tmpl.id, tmpl.name)}
                              disabled={deletingTemplate}
                              aria-label="Delete template"
                              className="p-1 text-[#646469] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded cursor-pointer shrink-0"
                              title="Delete saved template"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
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

                {printTemplateKind === 'memo' && (
                  <div>
                    <label className="block text-xs font-semibold text-[#323233] mb-1">
                      Custom Template Content (use {'{{Column Name}}'})
                    </label>
                    <textarea
                      rows={5}
                      value={customPrintContent}
                      onChange={(e) => setCustomPrintContent(e.target.value)}
                      placeholder="Enter custom template text with placeholders like {{Name}}, {{Department}}, etc."
                      className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>
                )}
              </div>

              {/* Right Column: Live Preview & Print Action */}
              <div className="md:col-span-7 p-6 bg-white flex flex-col justify-between">
                <div className="space-y-4">
                  <div className="flex items-center justify-between pb-3 border-b border-[#E3E3E3]">
                    <span className="text-xs font-bold text-[#111111]">Document Preview</span>
                    <span className="text-[11px] font-mono text-[#646469]">
                      Ready for Print / PDF Export
                    </span>
                  </div>

                  {/* Printable Document Sheet */}
                  <div className="bg-[#FCFCFD] border border-[#D1D5DB] rounded-xl p-8 shadow-sm space-y-6 font-sans text-[#111111]">
                    <div className="text-center space-y-1 pb-4 border-b border-[#E5E7EB]">
                      <h4 className="font-display font-bold text-base uppercase tracking-wider text-[#1F2937]">
                        APPLUS RECRUITMENT &amp; MOBILIZATION OOK
                      </h4>
                      <p className="text-[11px] text-[#4B5563]">
                        HR &amp; Recruitment Division · Official Employee Record
                      </p>
                    </div>

                    {(() => {
                      const targetTbl = tableById.get(printTableId);
                      const targetRow = (rowsByTableId.get(printTableId) ?? []).find(
                        (r) => r.id === printRowId
                      );
                      if (!targetTbl || !targetRow) {
                        return (
                          <div className="py-16 text-center text-xs text-[#646469]">
                            Please select a table and an employee record row on the left to preview populated data.
                          </div>
                        );
                      }
                      const resolved = computeResolvedCells(targetTbl, targetRow.cells);
                      const cellMap = new Map<string, string>();
                      for (const col of targetTbl.columns) {
                        cellMap.set(col.label.trim().toLowerCase(), resolved[col.id] || '');
                      }

                      let title = 'OFFICIAL EMPLOYEE JOINING FORM';
                      let bodyHtml = '';

                      if (printTemplateKind === 'joining') {
                        title = 'EMPLOYEE ONBOARDING & JOINING RECORD';
                        bodyHtml = `This document certifies the official joining and onboarding verification for the candidate listed below under the organization's recruitment guidelines.\n\n` +
                          `• Employee Name: ${cellMap.get('name') || cellMap.get(targetTbl.columns[0]?.label.toLowerCase() || '') || 'N/A'}\n` +
                          `• Department: ${cellMap.get('department') || cellMap.get('dept') || 'N/A'}\n` +
                          `• ID / Number: ${cellMap.get('number') || cellMap.get('salt') || cellMap.get('id') || 'N/A'}\n` +
                          `• Date / Status: ${cellMap.get('date') || new Date().toISOString().slice(0, 10)}\n\n` +
                          `All credentials, assessments, medical reports, and mobilization documents have been verified and transferred to the department HR file.`;
                      } else if (printTemplateKind === 'certificate') {
                        title = 'CERTIFICATE OF EMPLOYMENT VERIFICATION';
                        bodyHtml = `This is to certify that ${cellMap.get('name') || 'the employee'} is officially registered in our recruitment and mobilization database under Department: ${cellMap.get('department') || 'N/A'} (Record ID: ${cellMap.get('number') || 'N/A'}).\n\n` +
                          `This certificate is issued upon request for official verification and record purposes.`;
                      } else if (printTemplateKind === 'clearance') {
                        title = 'MOBILIZATION & CLEARANCE MEMORANDUM';
                        bodyHtml = `MEMORANDUM\n\nTo: HR Mobilization Department\nSubject: Clearance & Transfer for ${cellMap.get('name') || 'Employee'}\n\n` +
                          `The candidate associated with Department: ${cellMap.get('department') || 'N/A'} and Reference ID: ${cellMap.get('number') || 'N/A'} has successfully completed all pre-mobilization assessments, background checks (BI), and contract formalities.\n\n` +
                          `Status: APPROVED FOR DEPLOYMENT.`;
                      } else {
                        title = 'CUSTOM EMPLOYEE DOCUMENT';
                        let parsed = customPrintContent;
                        for (const col of targetTbl.columns) {
                          const regex = new RegExp(`\\{\\{\\s*${col.label}\\s*\\}\\}`, 'gi');
                          parsed = parsed.replace(regex, resolved[col.id] || '');
                        }
                        bodyHtml = parsed;
                      }

                      return (
                        <div className="space-y-4">
                          <h5 className="font-display font-bold text-sm text-center text-[#111111] underline">
                            {title}
                          </h5>
                          <div className="p-4 bg-white border border-[#E5E7EB] rounded-lg text-xs leading-relaxed whitespace-pre-wrap font-mono text-[#374151]">
                            {bodyHtml}
                          </div>

                          <div className="grid grid-cols-2 gap-6 pt-8 text-xs">
                            <div>
                              <p className="text-[#646469]">Prepared by HR Officer:</p>
                              <p className="font-semibold mt-4 border-b border-[#D1D5DB] pb-1">
                                {profile?.displayName || 'HR Department'}
                              </p>
                            </div>
                            <div>
                              <p className="text-[#646469]">Authorized Approval:</p>
                              <p className="font-semibold mt-4 border-b border-[#D1D5DB] pb-1">
                                Recruitment Manager
                              </p>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>

                <div className="pt-5 mt-5 border-t border-[#E3E3E3] flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setPrintModalOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!printTableId || !printRowId}
                    onClick={() => {
                      const origTitle = document.title;
                      const safeName = customFileName.trim() || 'Employee_Document';
                      document.title = safeName;
                      window.print();
                      setTimeout(() => {
                        document.title = origTitle;
                      }, 1000);
                    }}
                    className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    <Printer className="w-4 h-4" />
                    Print / Export Document
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
