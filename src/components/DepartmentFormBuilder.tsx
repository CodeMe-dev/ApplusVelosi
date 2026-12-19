import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  Pencil,
  Plus,
  Save,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { isDepartmentOnlyUserProfile } from '../config/departmentModules';
import { useAppData } from '../context/AppDataContext';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import {
  deleteRequestFormTemplate,
  saveRequestFormTemplate,
} from '../services/firestoreService';
import { matchesDepartmentScope } from '../utils/textFormat';
import {
  REQUEST_FORM_FIELD_TYPES,
  type EmployeeRequestType,
  type RequestFormFieldDef,
  type RequestFormFieldType,
  type RequestFormRoutingFlow,
  type RequestFormTemplateRecord,
} from '../types/mobilization';

interface EditableField extends RequestFormFieldDef {
  optionsText: string;
}

function createBlankField(type: RequestFormFieldType = 'text', index = 1): EditableField {
  return {
    id: `field_${Date.now().toString(36)}_${index}`,
    label: '',
    type,
    required: true,
    placeholder: '',
    options: type === 'select' ? ['Option 1', 'Option 2'] : [],
    optionsText: type === 'select' ? 'Option 1, Option 2' : '',
  };
}

function suggestFormCode(dept: string, title: string): string {
  const d = dept
    .replace(/[^a-zA-Z]/g, '')
    .slice(0, 3)
    .toUpperCase() || 'DEP';
  const t = title
    .replace(/[^a-zA-Z]/g, '')
    .slice(0, 3)
    .toUpperCase() || 'FRM';
  return `${d}-${t}-01`;
}

interface DepartmentFormBuilderProps {
  initialCreateDept?: string | null;
  onClearInitialCreateDept?: () => void;
  onOpenFormTable?: (ownerDept: string, templateId: string) => void;
}

export function DepartmentFormBuilder({
  initialCreateDept,
  onClearInitialCreateDept,
  onOpenFormTable,
}: DepartmentFormBuilderProps = {}) {
  const {
    profile,
    permissions,
    employeeRequests,
    requestFormTemplates,
    departmentDirectory,
    notify,
  } = useAppData();

  const isDepartmentOnlyUser = isDepartmentOnlyUserProfile(profile);
  const userDept = (profile?.department || '').trim();

  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  // Official reference departments from the Department Nav directory (preserving directory order)
  const referenceDepartments = useMemo(() => {
    const dir =
      departmentDirectory.length > 0 ? departmentDirectory : DEPARTMENT_DIRECTORY_SEED;
    const list: string[] = [];
    const seen = new Set<string>();
    dir.forEach((c) => {
      const name = c.department.trim();
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        list.push(name);
      }
    });
    return list;
  }, [departmentDirectory]);

  // Canonical casing for the logged-in department user
  const resolvedUserDept = useMemo(() => {
    if (!userDept) return '';
    return (
      referenceDepartments.find((d) => matchesDepartmentScope(d, userDept)) || userDept
    );
  }, [referenceDepartments, userDept]);

  // Editor state
  const [ownerDepartment, setOwnerDepartment] = useState('');
  const [title, setTitle] = useState('');
  const [formCode, setFormCode] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<EmployeeRequestType>('Custom');
  const [routingFlow, setRoutingFlow] = useState<RequestFormRoutingFlow>('standard');
  const [active, setActive] = useState(true);
  const [fields, setFields] = useState<EditableField[]>([]);

  // Options shown in the Form Owner Department dropdown (strictly Department Nav;
  // keeps an existing template's legacy owner visible only while editing that template)
  const ownerDepartmentChoices = useMemo(() => {
    if (
      editingId &&
      ownerDepartment.trim() &&
      !referenceDepartments.some(
        (d) => d.toLowerCase() === ownerDepartment.trim().toLowerCase()
      )
    ) {
      return [...referenceDepartments, ownerDepartment.trim()];
    }
    return referenceDepartments;
  }, [referenceDepartments, editingId, ownerDepartment]);

  // Department users only see forms owned/created by their own department; Recruitment (Owner) sees all
  const scopedTemplates = useMemo(() => {
    if (!isDepartmentOnlyUser || !userDept) return requestFormTemplates;
    return requestFormTemplates.filter((t) =>
      matchesDepartmentScope(t.ownerDepartment, userDept)
    );
  }, [requestFormTemplates, isDepartmentOnlyUser, userDept]);

  // Distinct departments that currently have templates
  const templateDepartments = useMemo(() => {
    const counts = new Map<string, number>();
    scopedTemplates.forEach((t) => {
      const key = t.ownerDepartment.trim() || 'General';
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [scopedTemplates]);

  const filteredTemplates = useMemo(() => {
    const list =
      isDepartmentOnlyUser || deptFilter === 'ALL'
        ? scopedTemplates
        : scopedTemplates.filter((t) => matchesDepartmentScope(t.ownerDepartment, deptFilter));
    return [...list].sort((a, b) => {
      if (a.ownerDepartment !== b.ownerDepartment) {
        return a.ownerDepartment.localeCompare(b.ownerDepartment);
      }
      return a.title.localeCompare(b.title);
    });
  }, [scopedTemplates, deptFilter, isDepartmentOnlyUser]);

  // Live response count per template so users see how many rows are in each Form Table
  const submissionCountByTemplate = useMemo(() => {
    const counts = new Map<string, number>();
    scopedTemplates.forEach((tpl) => {
      const n = employeeRequests.filter((req) => {
        if (req.formTemplateId && req.formTemplateId === tpl.id) return true;
        if (
          req.formTitle &&
          req.formTitle.trim().toLowerCase() === tpl.title.trim().toLowerCase()
        ) {
          return true;
        }
        if (!req.formTemplateId && tpl.isBuiltIn && tpl.category !== 'Custom') {
          return req.requestType === tpl.category;
        }
        return false;
      }).length;
      counts.set(tpl.id, n);
    });
    return counts;
  }, [scopedTemplates, employeeRequests]);

  // If navigated from Form Tables "New Department Form", immediately open modal for that department
  useEffect(() => {
    if (initialCreateDept !== null && initialCreateDept !== undefined) {
      openCreateModal(initialCreateDept || 'ALL');
      onClearInitialCreateDept?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCreateDept]);

  const openCreateModal = (presetDept?: string) => {
    const matchedPreset =
      isDepartmentOnlyUser && resolvedUserDept
        ? resolvedUserDept
        : presetDept && presetDept !== 'ALL'
        ? referenceDepartments.find(
            (d) => d.toLowerCase() === presetDept.trim().toLowerCase()
          )
        : undefined;
    const dept = matchedPreset || referenceDepartments[0] || '';
    setEditingId(null);
    setOwnerDepartment(dept);
    setTitle('');
    setFormCode('');
    setDescription('');
    setCategory('Custom');
    setRoutingFlow('standard');
    setActive(true);
    setFields([
      {
        id: `field_${Date.now().toString(36)}_1`,
        label: 'Request Subject / Item',
        type: 'text',
        required: true,
        placeholder: 'Describe what is needed',
        options: [],
        optionsText: '',
      },
      {
        id: `field_${Date.now().toString(36)}_2`,
        label: 'Required Date',
        type: 'date',
        required: true,
        placeholder: '',
        options: [],
        optionsText: '',
      },
      {
        id: `field_${Date.now().toString(36)}_3`,
        label: 'Details / Specifications',
        type: 'textarea',
        required: false,
        placeholder: 'Provide full information required by the department...',
        options: [],
        optionsText: '',
      },
    ]);
    setShowPreview(false);
    setEditorOpen(true);
  };

  const openEditModal = (tpl: RequestFormTemplateRecord) => {
    if (isDepartmentOnlyUser && userDept && !matchesDepartmentScope(tpl.ownerDepartment, userDept)) {
      notify('error', `You can only edit forms created by ${userDept}.`);
      return;
    }
    setEditingId(tpl.id);
    const matchedRef = referenceDepartments.find(
      (d) => d.toLowerCase() === tpl.ownerDepartment.trim().toLowerCase()
    );
    setOwnerDepartment(
      isDepartmentOnlyUser && resolvedUserDept
        ? resolvedUserDept
        : matchedRef || tpl.ownerDepartment.trim() || referenceDepartments[0] || ''
    );
    setTitle(tpl.title);
    setFormCode(tpl.formCode);
    setDescription(tpl.description);
    setCategory(tpl.category);
    setRoutingFlow(tpl.routingFlow === 'internal' ? 'internal' : 'standard');
    setActive(tpl.active);
    setFields(
      tpl.fields.map((f) => ({
        ...f,
        optionsText: (f.options || []).join(', '),
      }))
    );
    setShowPreview(false);
    setEditorOpen(true);
  };

  const addField = (type: RequestFormFieldType = 'text') => {
    if (fields.length >= 25) {
      notify('error', 'Maximum of 25 fields per request form.');
      return;
    }
    setFields((prev) => [...prev, createBlankField(type, prev.length + 1)]);
  };

  const updateField = (index: number, patch: Partial<EditableField>) => {
    setFields((prev) =>
      prev.map((f, idx) => {
        if (idx !== index) return f;
        const next = { ...f, ...patch };
        if (patch.optionsText !== undefined) {
          next.options = patch.optionsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 20);
        }
        return next;
      })
    );
  };

  const moveField = (index: number, dir: -1 | 1) => {
    setFields((prev) => {
      const target = index + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const removeField = (index: number) => {
    setFields((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSaveTemplate = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;

    const resolvedDept =
      isDepartmentOnlyUser && resolvedUserDept ? resolvedUserDept : ownerDepartment.trim();
    if (!resolvedDept) {
      notify('error', 'Please select the Form Owner Department from the Department directory.');
      return;
    }
    if (title.trim().length < 2) {
      notify('error', 'Please enter a Form Title (e.g. Accommodation Form, Leave Form).');
      return;
    }

    const cleanedFields: RequestFormFieldDef[] = fields
      .map((f, idx) => ({
        id:
          f.id.trim() ||
          f.label
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_|_$/g, '')
            .slice(0, 40) ||
          `field_${idx + 1}`,
        label: f.label.trim(),
        type: f.type,
        required: f.required,
        placeholder: f.placeholder.trim(),
        options:
          f.type === 'select'
            ? f.optionsText
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
                .slice(0, 20)
            : [],
      }))
      .filter((f) => f.label.length > 0);

    if (cleanedFields.length === 0) {
      notify('error', 'Please add at least one field with a label.');
      return;
    }

    const invalidSelect = cleanedFields.find(
      (f) => f.type === 'select' && f.options.length === 0
    );
    if (invalidSelect) {
      notify(
        'error',
        `Dropdown field "${invalidSelect.label}" needs at least one option (comma-separated).`
      );
      return;
    }

    const resolvedCode = formCode.trim() || suggestFormCode(resolvedDept, title.trim());

    setSaving(true);
    try {
      await saveRequestFormTemplate(
        profile,
        {
          formCode: resolvedCode,
          title: title.trim(),
          description: description.trim(),
          ownerDepartment: resolvedDept,
          category,
          routingFlow,
          active,
          fields: cleanedFields,
        },
        editingId || undefined
      );
      notify(
        'success',
        `${resolvedDept} form "${title.trim()}" saved — its dedicated live table is ready${
          active ? ' and published to Employee Portal' : ' (hidden from portal)'
        }.`
      );
      setEditorOpen(false);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save department form.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (tpl: RequestFormTemplateRecord) => {
    if (!profile) return;
    try {
      await saveRequestFormTemplate(
        profile,
        {
          formCode: tpl.formCode,
          title: tpl.title,
          description: tpl.description,
          ownerDepartment: tpl.ownerDepartment,
          category: tpl.category,
          routingFlow: tpl.routingFlow || 'standard',
          active: !tpl.active,
          fields: tpl.fields,
        },
        tpl.id
      );
      notify(
        'success',
        `"${tpl.title}" is now ${!tpl.active ? 'visible on Employee Portal' : 'hidden from employees'}.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update visibility.');
    }
  };

  const handleDeleteTemplate = async (tpl: RequestFormTemplateRecord) => {
    if (!profile) return;
    try {
      await deleteRequestFormTemplate(profile, tpl);
      setConfirmDeleteId(null);
      notify('success', `"${tpl.title}" removed.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to delete form.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h3 className="font-display text-base font-bold text-[#1E1E22]">
            {isDepartmentOnlyUser && userDept
              ? `${userDept} Request Form Builder`
              : 'Department Request Form Builder'}
          </h3>
          <p className="text-xs text-[#616164] mt-0.5 max-w-2xl">
            {isDepartmentOnlyUser && userDept
              ? `Create and manage request forms created by ${userDept}. Only forms owned by ${userDept} appear on your page, and each form automatically generates its own live table.`
              : 'Every department (HR, Admin, IT, Finance, HSE, etc.) can create custom request forms with the exact fields they need. Published forms automatically appear on the Employee Online Request Portal grouped by department.'}
          </p>
        </div>
        {permissions.canEditCandidate && (
          <button
            type="button"
            onClick={() => openCreateModal(isDepartmentOnlyUser ? resolvedUserDept : deptFilter)}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold bg-[#FF6900] hover:bg-[#E05A00] text-white rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            {isDepartmentOnlyUser && userDept ? `Create ${userDept} Form` : 'Create Department Form'}
          </button>
        )}
      </div>

      {/* Department Filter Strip (Recruitment Owner Only) */}
      {!isDepartmentOnlyUser && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setDeptFilter('ALL')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
              deptFilter === 'ALL'
                ? 'bg-[#1E1E22] text-white border-[#1E1E22]'
                : 'bg-white text-[#323233] border-[#E3E3E3] hover:bg-[#F6F6F6]'
            }`}
          >
            All Departments ({scopedTemplates.length})
          </button>
          {templateDepartments.map(([dept, count]) => (
            <button
              key={dept}
              type="button"
              onClick={() => setDeptFilter(dept)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                deptFilter === dept
                  ? 'bg-[#FF6900] text-white border-[#FF6900]'
                  : 'bg-white text-[#323233] border-[#E3E3E3] hover:bg-[#F6F6F6]'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              {dept} ({count})
            </button>
          ))}
        </div>
      )}

      {/* Forms Grid or Empty State */}
      {filteredTemplates.length === 0 ? (
        <div className="bg-white border border-[#E3E3E3] rounded-xl px-6 py-12 text-center">
          <div className="w-11 h-11 rounded-xl bg-[#F6F6F6] border border-[#E3E3E3] flex items-center justify-center mx-auto mb-3 text-[#746661]">
            <FileText className="w-5 h-5" />
          </div>
          <h4 className="font-display text-sm font-bold text-[#1E1E22]">
            {isDepartmentOnlyUser && userDept
              ? `No request forms created yet for ${userDept}`
              : 'No request forms found'}
          </h4>
          <p className="text-xs text-[#616164] max-w-md mx-auto mt-1">
            {isDepartmentOnlyUser && userDept
              ? `Create your first ${userDept} request form with the exact fields your team needs. Only forms created by ${userDept} will appear here.`
              : 'Create a new department request form to publish it to the Employee Portal and generate its live table.'}
          </p>
          {permissions.canEditCandidate && (
            <button
              type="button"
              onClick={() => openCreateModal(isDepartmentOnlyUser ? resolvedUserDept : deptFilter)}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#FF6900] hover:bg-[#E05A00] text-white rounded-lg transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {isDepartmentOnlyUser && userDept
                ? `Create First ${userDept} Form`
                : 'Create Department Form'}
            </button>
          )}
        </div>
      ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredTemplates.map((tpl) => (
          <div
            key={tpl.id}
            className={`bg-white border rounded-xl p-4 flex flex-col justify-between gap-4 transition-colors ${
              tpl.active ? 'border-[#E3E3E3]' : 'border-dashed border-[#D4D4D8] opacity-75'
            }`}
          >
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] font-bold text-[#FF6900]">
                      {tpl.formCode}
                    </span>
                    <span className="text-[11px] text-[#746661]">·</span>
                    <span className="text-[11px] font-semibold text-[#1E1E22]">
                      {tpl.ownerDepartment}
                    </span>
                  </div>
                  <h4 className="font-display text-sm font-bold text-[#1E1E22] mt-1">
                    {tpl.title}
                  </h4>
                </div>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 ${
                    tpl.active ? 'text-emerald-700' : 'text-[#746661]'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      tpl.active ? 'bg-emerald-500' : 'bg-[#BDBDBD]'
                    }`}
                  />
                  {tpl.active ? 'Active' : 'Hidden'}
                </span>
              </div>

              {tpl.description && (
                <p className="text-xs text-[#616164] leading-relaxed">{tpl.description}</p>
              )}

              {/* Field List Preview */}
              <div className="pt-2 border-t border-[#F2F2F2]">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#746661] mb-1.5">
                  Form Fields ({tpl.fields.length})
                </div>
                <ul className="space-y-1">
                  {tpl.fields.slice(0, 5).map((f) => (
                    <li
                      key={f.id}
                      className="text-[11px] text-[#323233] flex items-center justify-between gap-2"
                    >
                      <span className="truncate">
                        {f.label}
                        {f.required && <span className="text-[#FF6900] ml-0.5">*</span>}
                      </span>
                      <span className="font-mono text-[10px] text-[#746661] shrink-0">
                        {f.type}
                      </span>
                    </li>
                  ))}
                  {tpl.fields.length > 5 && (
                    <li className="text-[11px] text-[#746661] italic">
                      +{tpl.fields.length - 5} more field(s)
                    </li>
                  )}
                </ul>
              </div>
            </div>

            <div className="pt-3 border-t border-[#EFEFEF] flex items-center justify-between gap-2 flex-wrap">
              {confirmDeleteId === tpl.id && permissions.canEditCandidate ? (
                <div className="flex items-center gap-2 w-full justify-between text-xs">
                  <span className="text-red-700 font-semibold">
                    {tpl.isBuiltIn ? 'Hide built-in form?' : 'Delete form?'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleDeleteTemplate(tpl)}
                      className="px-2.5 py-1 text-[11px] font-semibold bg-red-600 text-white rounded-md cursor-pointer"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-2 py-1 text-[11px] text-[#555558] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {onOpenFormTable && (
                      <button
                        type="button"
                        onClick={() => onOpenFormTable(tpl.ownerDepartment, tpl.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-[#FFF4EC] hover:bg-[#FF6900] text-[#C24E00] hover:text-white border border-[#FFD8BD] hover:border-[#FF6900] rounded-lg transition-colors cursor-pointer"
                      >
                        <Table2 className="w-3 h-3" />
                        View Table ({submissionCountByTemplate.get(tpl.id) || 0})
                      </button>
                    )}
                    {permissions.canEditCandidate && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditModal(tpl)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-[#1E1E22] hover:bg-[#323233] text-white rounded-lg cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleActive(tpl)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-[#E3E3E3] text-[#323233] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
                        >
                          {tpl.active ? (
                            <>
                              <EyeOff className="w-3 h-3" />
                              Hide
                            </>
                          ) : (
                            <>
                              <Eye className="w-3 h-3" />
                              Publish
                            </>
                          )}
                        </button>
                      </>
                    )}
                  </div>
                  {permissions.canEditCandidate && (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(tpl.id)}
                      aria-label={`Delete ${tpl.title}`}
                      className="p-1.5 text-[#746661] hover:text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        ))}
      </div>
      )}

      {/* ================================================================= */}
      {/* CREATE / EDIT DEPARTMENT REQUEST FORM MODAL                       */}
      {/* ================================================================= */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setEditorOpen(false)}
        >
          <div
            className="bg-white border border-[#E3E3E3] rounded-xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-6 py-4 bg-[#1E1E22] text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <FileText className="w-5 h-5 text-[#FF6900]" />
                <div>
                  <h3 className="font-display text-base font-bold">
                    {editingId ? 'Edit Department Request Form' : 'Create Department Request Form'}
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    Define the owning department and exact information fields employees must fill
                    out.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowPreview((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white rounded-lg cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  {showPreview ? 'Back to Editor' : 'Preview Form'}
                </button>
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  aria-label="Close form builder"
                  className="p-1.5 text-zinc-400 hover:text-white rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <form onSubmit={handleSaveTemplate} className="flex-1 flex flex-col overflow-hidden">
              <div className="flex-1 overflow-y-auto p-6 space-y-6">
                {showPreview ? (
                  /* LIVE EMPLOYEE VIEW PREVIEW */
                  <div className="space-y-4">
                    <div className="p-4 bg-[#FFF8F2] border border-[#FFD8BD] rounded-xl">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <span className="font-mono text-xs font-bold text-[#FF6900]">
                            {formCode || suggestFormCode(ownerDepartment, title)}
                          </span>
                          <h4 className="font-display text-base font-bold text-[#1E1E22] mt-0.5">
                            {title || 'Untitled Department Request Form'}
                          </h4>
                          <p className="text-xs text-[#616164] mt-0.5">
                            Owned &amp; Processed By:{' '}
                            <strong className="text-[#1E1E22]">
                              {ownerDepartment || 'Department'}
                            </strong>
                            {description ? ` · ${description}` : ''}
                          </p>
                        </div>
                        <span className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1">
                          <CheckCircle2 className="w-4 h-4" />
                          Employee Portal Preview
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 border border-[#E3E3E3] rounded-xl bg-white">
                      {fields.map((f) => (
                        <div
                          key={f.id}
                          className={f.type === 'textarea' ? 'md:col-span-2' : undefined}
                        >
                          <label className="block text-xs font-semibold text-[#323233] mb-1">
                            {f.label || 'Untitled Field'}
                            {f.required && <span className="text-[#FF6900] ml-0.5">*</span>}
                          </label>
                          {f.type === 'textarea' ? (
                            <textarea
                              disabled
                              rows={3}
                              placeholder={f.placeholder}
                              className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg"
                            />
                          ) : f.type === 'select' ? (
                            <select
                              disabled
                              className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg"
                            >
                              {f.options.length > 0 ? (
                                f.options.map((opt) => <option key={opt}>{opt}</option>)
                              ) : (
                                <option>No options yet</option>
                              )}
                            </select>
                          ) : f.type === 'checkbox' ? (
                            <label className="inline-flex items-center gap-2 text-xs text-[#555558]">
                              <input type="checkbox" disabled />
                              <span>{f.placeholder || 'Yes'}</span>
                            </label>
                          ) : (
                            <input
                              type={f.type}
                              disabled
                              placeholder={f.placeholder}
                              className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg"
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  /* BUILDER CONFIGURATION */
                  <>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-xs font-semibold text-[#323233]">
                            Form Owner Department <span className="text-[#FF6900]">*</span>
                          </label>
                          <span className="text-[10px] font-medium text-[#746661]">
                            {isDepartmentOnlyUser ? 'Your department' : 'Ref: Department Nav'}
                          </span>
                        </div>
                        {isDepartmentOnlyUser && resolvedUserDept ? (
                          <div className="w-full px-3 py-2 text-xs font-semibold text-[#1E1E22] bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg flex items-center gap-1.5">
                            <Building2 className="w-3.5 h-3.5 text-[#FF6900] shrink-0" />
                            <span>{resolvedUserDept}</span>
                          </div>
                        ) : (
                          <select
                            required
                            value={ownerDepartment}
                            onChange={(e) => {
                              setOwnerDepartment(e.target.value);
                              if (!editingId && title.trim()) {
                                setFormCode(suggestFormCode(e.target.value, title));
                              }
                            }}
                            className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                          >
                            {ownerDepartmentChoices.length === 0 ? (
                              <option value="">No departments in Department Nav</option>
                            ) : (
                              ownerDepartmentChoices.map((d) => (
                                <option key={d} value={d}>
                                  {d}
                                </option>
                              ))
                            )}
                          </select>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#323233] mb-1">
                          Form Title <span className="text-[#FF6900]">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={title}
                          onChange={(e) => {
                            const val = e.target.value;
                            setTitle(val);
                            if (!editingId && !formCode) {
                              setFormCode(suggestFormCode(ownerDepartment, val));
                            }
                          }}
                          placeholder="e.g. Accommodation Form, Car Request Form"
                          className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#323233] mb-1">
                          Form Code <span className="text-[#FF6900]">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={formCode}
                          onChange={(e) => setFormCode(e.target.value.toUpperCase())}
                          placeholder="e.g. ADM-ACC-01"
                          className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                        />
                      </div>

                      <div className="md:col-span-2">
                        <label className="block text-xs font-semibold text-[#323233] mb-1">
                          Short Description / Instructions for Employees
                        </label>
                        <input
                          type="text"
                          value={description}
                          onChange={(e) => setDescription(e.target.value)}
                          placeholder="Explain when employees should use this form..."
                          className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                        />
                      </div>

                      <div className="flex items-end pb-1.5">
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#1E1E22] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={active}
                            onChange={(e) => setActive(e.target.checked)}
                            className="rounded accent-[#FF6900]"
                          />
                          Publish on Employee Portal
                        </label>
                      </div>

                      {/* Department Routing Flow Option */}
                      <div className="md:col-span-2 lg:col-span-3 pt-2 border-t border-[#EFEFEF]">
                        <label className="block text-xs font-semibold text-[#323233] mb-2">
                          Department Routing Flow <span className="text-[#FF6900]">*</span>
                        </label>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          <button
                            type="button"
                            onClick={() => setRoutingFlow('internal')}
                            className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                              routingFlow === 'internal'
                                ? 'bg-[#FFF8F2] border-[#FF6900] ring-1 ring-[#FF6900]/20'
                                : 'bg-white border-[#E3E3E3] hover:bg-[#FAFAFA]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-[#1E1E22]">
                                Internal — Direct to Employee&apos;s Department
                              </span>
                              <span
                                className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${
                                  routingFlow === 'internal'
                                    ? 'border-[#FF6900] bg-[#FF6900]'
                                    : 'border-[#CBD5E1]'
                                }`}
                              />
                            </div>
                            <p className="text-[11px] text-[#616164] mt-1 leading-relaxed">
                              Once an employee applies, the request goes directly to his own
                              department for direct review, approval, and completion (no forwarding
                              to another department).
                            </p>
                          </button>

                          <button
                            type="button"
                            onClick={() => setRoutingFlow('standard')}
                            className={`text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                              routingFlow === 'standard'
                                ? 'bg-[#FFF8F2] border-[#FF6900] ring-1 ring-[#FF6900]/20'
                                : 'bg-white border-[#E3E3E3] hover:bg-[#FAFAFA]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-[#1E1E22]">
                                Cross-Department — Forward to Concerned Dept
                              </span>
                              <span
                                className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${
                                  routingFlow === 'standard'
                                    ? 'border-[#FF6900] bg-[#FF6900]'
                                    : 'border-[#CBD5E1]'
                                }`}
                              />
                            </div>
                            <p className="text-[11px] text-[#616164] mt-1 leading-relaxed">
                              Employee submits to their department first → Department approves and
                              forwards to{' '}
                              <strong className="text-[#1E1E22]">
                                {ownerDepartment || 'Concerned Department'}
                              </strong>{' '}
                              for processing.
                            </p>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Dynamic Field List */}
                    <div className="space-y-3 pt-2 border-t border-[#EFEFEF]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="font-display text-sm font-bold text-[#1E1E22]">
                            Form Information Fields ({fields.length}/25)
                          </h4>
                          <p className="text-[11px] text-[#616164]">
                            Employee details (Name, Badge ID, Email, Employee Department) are
                            included automatically. Add the specific fields your department needs
                            below.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => addField('text')}
                            className="px-2.5 py-1.5 text-[11px] font-semibold bg-[#F6F6F6] hover:bg-[#EFEFEF] border border-[#E3E3E3] text-[#1E1E22] rounded-lg cursor-pointer"
                          >
                            + Text
                          </button>
                          <button
                            type="button"
                            onClick={() => addField('select')}
                            className="px-2.5 py-1.5 text-[11px] font-semibold bg-[#F6F6F6] hover:bg-[#EFEFEF] border border-[#E3E3E3] text-[#1E1E22] rounded-lg cursor-pointer"
                          >
                            + Dropdown
                          </button>
                          <button
                            type="button"
                            onClick={() => addField('date')}
                            className="px-2.5 py-1.5 text-[11px] font-semibold bg-[#F6F6F6] hover:bg-[#EFEFEF] border border-[#E3E3E3] text-[#1E1E22] rounded-lg cursor-pointer"
                          >
                            + Date
                          </button>
                          <button
                            type="button"
                            onClick={() => addField('textarea')}
                            className="px-2.5 py-1.5 text-[11px] font-semibold bg-[#F6F6F6] hover:bg-[#EFEFEF] border border-[#E3E3E3] text-[#1E1E22] rounded-lg cursor-pointer"
                          >
                            + Long Notes
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        {fields.map((field, idx) => (
                          <div
                            key={field.id}
                            className="p-3.5 bg-[#FAFAFA] border border-[#E3E3E3] rounded-xl space-y-2.5"
                          >
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                              <div className="sm:col-span-5">
                                <label className="block text-[11px] font-semibold text-[#555558] mb-1">
                                  Field #{idx + 1} Label <span className="text-[#FF6900]">*</span>
                                </label>
                                <input
                                  type="text"
                                  value={field.label}
                                  onChange={(e) => updateField(idx, { label: e.target.value })}
                                  placeholder="e.g. Check-In Date, Vehicle Type, Destination"
                                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                                />
                              </div>

                              <div className="sm:col-span-3">
                                <label className="block text-[11px] font-semibold text-[#555558] mb-1">
                                  Field Type
                                </label>
                                <select
                                  value={field.type}
                                  onChange={(e) =>
                                    updateField(idx, {
                                      type: e.target.value as RequestFormFieldType,
                                    })
                                  }
                                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                                >
                                  {REQUEST_FORM_FIELD_TYPES.map((t) => (
                                    <option key={t.value} value={t.value}>
                                      {t.label}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div className="sm:col-span-2 pb-1">
                                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[#323233] cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={field.required}
                                    onChange={(e) =>
                                      updateField(idx, { required: e.target.checked })
                                    }
                                    className="rounded accent-[#FF6900]"
                                  />
                                  Required
                                </label>
                              </div>

                              <div className="sm:col-span-2 flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => moveField(idx, -1)}
                                  className="p-1.5 text-[#555558] hover:bg-white border border-transparent hover:border-[#E3E3E3] disabled:opacity-30 rounded-md cursor-pointer"
                                  aria-label="Move field up"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === fields.length - 1}
                                  onClick={() => moveField(idx, 1)}
                                  className="p-1.5 text-[#555558] hover:bg-white border border-transparent hover:border-[#E3E3E3] disabled:opacity-30 rounded-md cursor-pointer"
                                  aria-label="Move field down"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeField(idx)}
                                  className="p-1.5 text-red-600 hover:bg-red-50 rounded-md cursor-pointer"
                                  aria-label="Remove field"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {field.type === 'select' ? (
                              <div>
                                <label className="block text-[11px] font-semibold text-[#555558] mb-1">
                                  Dropdown Options (comma-separated){' '}
                                  <span className="text-[#FF6900]">*</span>
                                </label>
                                <input
                                  type="text"
                                  value={field.optionsText}
                                  onChange={(e) =>
                                    updateField(idx, { optionsText: e.target.value })
                                  }
                                  placeholder="e.g. Single Room, Shared Room, Camp, Family Unit"
                                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                                />
                              </div>
                            ) : (
                              <div>
                                <label className="block text-[11px] font-semibold text-[#555558] mb-1">
                                  Helper / Placeholder Text (Optional)
                                </label>
                                <input
                                  type="text"
                                  value={field.placeholder}
                                  onChange={(e) =>
                                    updateField(idx, { placeholder: e.target.value })
                                  }
                                  placeholder="Hint shown inside the input field..."
                                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                                />
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Modal Footer */}
              <div className="px-6 py-4 bg-[#FAFAFA] border-t border-[#E3E3E3] flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#555558] hover:text-[#1E1E22] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold bg-[#FF6900] hover:bg-[#E05A00] disabled:opacity-50 text-white rounded-lg cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving
                    ? 'Saving Form...'
                    : editingId
                    ? 'Save Changes'
                    : 'Create & Publish Form'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
