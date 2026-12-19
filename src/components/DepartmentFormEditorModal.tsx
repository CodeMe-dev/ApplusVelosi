import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Building2,
  CheckCircle2,
  Eye,
  FileText,
  Save,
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
import {
  REQUEST_FORM_FIELD_TYPES,
  type EmployeeRequestType,
  type RequestFormFieldDef,
  type RequestFormFieldType,
  type RequestFormRoutingFlow,
  type RequestFormTemplateRecord,
} from '../types/mobilization';
import { matchesDepartmentScope } from '../utils/textFormat';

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
  const d =
    dept
      .replace(/[^a-zA-Z]/g, '')
      .slice(0, 3)
      .toUpperCase() || 'DEP';
  const t =
    title
      .replace(/[^a-zA-Z]/g, '')
      .slice(0, 3)
      .toUpperCase() || 'FRM';
  return `${d}-${t}-01`;
}

export interface DepartmentFormEditorModalProps {
  open: boolean;
  editingTemplate: RequestFormTemplateRecord | null;
  presetDepartment?: string;
  onClose: () => void;
  onSaved?: (savedTemplateId: string, ownerDepartment: string) => void;
  onDeleted?: (deletedTemplateId: string) => void;
}

export function DepartmentFormEditorModal({
  open,
  editingTemplate,
  presetDepartment,
  onClose,
  onSaved,
  onDeleted,
}: DepartmentFormEditorModalProps) {
  const { profile, departmentDirectory, notify } = useAppData();
  const isDepartmentOnlyUser = isDepartmentOnlyUserProfile(profile);
  const userDept = (profile?.department || '').trim();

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

  const resolvedUserDept = useMemo(() => {
    if (!userDept) return '';
    return (
      referenceDepartments.find((d) => matchesDepartmentScope(d, userDept)) || userDept
    );
  }, [referenceDepartments, userDept]);

  const [ownerDepartment, setOwnerDepartment] = useState('');
  const [title, setTitle] = useState('');
  const [formCode, setFormCode] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<EmployeeRequestType>('Custom');
  const [routingFlow, setRoutingFlow] = useState<RequestFormRoutingFlow>('standard');
  const [active, setActive] = useState(true);
  const [fields, setFields] = useState<EditableField[]>([]);
  const [showPreview, setShowPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Initialize form state whenever modal opens or target template changes
  useEffect(() => {
    if (!open) return;
    if (editingTemplate) {
      const matchedRef = referenceDepartments.find(
        (d) => d.toLowerCase() === editingTemplate.ownerDepartment.trim().toLowerCase()
      );
      setOwnerDepartment(
        isDepartmentOnlyUser && resolvedUserDept
          ? resolvedUserDept
          : matchedRef ||
              editingTemplate.ownerDepartment.trim() ||
              referenceDepartments[0] ||
              ''
      );
      setTitle(editingTemplate.title);
      setFormCode(editingTemplate.formCode);
      setDescription(editingTemplate.description);
      setCategory(editingTemplate.category);
      setRoutingFlow(editingTemplate.routingFlow === 'internal' ? 'internal' : 'standard');
      setActive(editingTemplate.active);
      setFields(
        editingTemplate.fields.map((f) => ({
          ...f,
          optionsText: (f.options || []).join(', '),
        }))
      );
    } else {
      const matchedPreset =
        isDepartmentOnlyUser && resolvedUserDept
          ? resolvedUserDept
          : presetDepartment && presetDepartment !== 'ALL'
          ? referenceDepartments.find(
              (d) => d.toLowerCase() === presetDepartment.trim().toLowerCase()
            )
          : undefined;
      const dept = matchedPreset || referenceDepartments[0] || '';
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
    }
    setShowPreview(false);
    setConfirmDelete(false);
    setDeleting(false);
  }, [
    open,
    editingTemplate,
    presetDepartment,
    isDepartmentOnlyUser,
    resolvedUserDept,
    referenceDepartments,
  ]);

  const ownerDepartmentChoices = useMemo(() => {
    if (
      editingTemplate &&
      ownerDepartment.trim() &&
      !referenceDepartments.some(
        (d) => d.toLowerCase() === ownerDepartment.trim().toLowerCase()
      )
    ) {
      return [...referenceDepartments, ownerDepartment.trim()];
    }
    return referenceDepartments;
  }, [referenceDepartments, editingTemplate, ownerDepartment]);

  if (!open) return null;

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
      const { id } = await saveRequestFormTemplate(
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
        editingTemplate?.id || undefined
      );
      notify(
        'success',
        `${resolvedDept} form "${title.trim()}" saved (${
          routingFlow === 'internal' ? 'Internal — Direct to Dept' : 'Cross-Dept Routing'
        })${active ? ' and published to Employee Portal' : ' (hidden from portal)'}.`
      );
      onSaved?.(id, resolvedDept);
      onClose();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save department form.');
    } finally {
      setSaving(false);
    }
  };

  const canDeleteEditingTemplate = Boolean(
    editingTemplate &&
      (!isDepartmentOnlyUser ||
        !userDept ||
        matchesDepartmentScope(editingTemplate.ownerDepartment, userDept))
  );

  const handleDeleteTemplate = async () => {
    if (!profile || !editingTemplate) return;
    if (
      isDepartmentOnlyUser &&
      userDept &&
      !matchesDepartmentScope(editingTemplate.ownerDepartment, userDept)
    ) {
      notify('error', `You can only delete tables created by ${userDept}.`);
      return;
    }
    setDeleting(true);
    try {
      await deleteRequestFormTemplate(profile, editingTemplate);
      notify(
        'success',
        editingTemplate.isBuiltIn
          ? `"${editingTemplate.title}" hidden from tables.`
          : `"${editingTemplate.title}" table deleted.`
      );
      onDeleted?.(editingTemplate.id);
      onClose();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to delete table.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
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
                {editingTemplate
                  ? 'Edit Department Request Form'
                  : 'Create Department Request Form'}
              </h3>
              <p className="text-[11px] text-zinc-400">
                Define the owning department, routing flow, and exact information fields employees
                must fill out.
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
              onClick={onClose}
              aria-label="Close form editor"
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
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <span className="font-mono text-xs font-bold text-[#FF6900]">
                        {formCode || suggestFormCode(ownerDepartment, title)}
                      </span>
                      <h4 className="font-display text-base font-bold text-[#1E1E22] mt-0.5">
                        {title || 'Untitled Department Request Form'}
                      </h4>
                      <p className="text-xs text-[#616164] mt-0.5">
                        {routingFlow === 'internal' ? (
                          <>
                            Routing:{' '}
                            <strong className="text-[#C24E00]">
                              Internal — Direct to Employee&apos;s Department
                            </strong>
                          </>
                        ) : (
                          <>
                            Owned &amp; Processed By:{' '}
                            <strong className="text-[#1E1E22]">
                              {ownerDepartment || 'Department'}
                            </strong>
                          </>
                        )}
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
                          if (!editingTemplate && title.trim()) {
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
                        if (!editingTemplate && !formCode) {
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

                  {/* Department Routing Flow Selector */}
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
                        Employee details (Name, Badge ID, Email, Employee Department) are included
                        automatically. Add the specific fields your department needs below.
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
          <div className="px-6 py-4 bg-[#FAFAFA] border-t border-[#E3E3E3] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              {canDeleteEditingTemplate && editingTemplate && (
                confirmDelete ? (
                  <div className="inline-flex flex-wrap items-center gap-2 px-2.5 py-1.5 bg-red-50 border border-red-200 rounded-lg text-xs">
                    <span className="font-semibold text-red-700">
                      {editingTemplate.isBuiltIn
                        ? 'Hide this built-in table?'
                        : 'Delete this table permanently?'}
                    </span>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => void handleDeleteTemplate()}
                      className="px-2.5 py-1 text-[11px] font-semibold bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white rounded-md cursor-pointer"
                    >
                      {deleting ? 'Deleting...' : 'Confirm Delete'}
                    </button>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => setConfirmDelete(false)}
                      className="px-2 py-1 text-[11px] font-medium text-[#555558] hover:text-[#1E1E22] cursor-pointer"
                    >
                      Keep
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={saving || deleting}
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-600 bg-white border border-red-200 hover:bg-red-50 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete Table
                  </button>
                )
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={saving || deleting}
                onClick={onClose}
                className="px-4 py-2 text-xs font-semibold text-[#555558] hover:text-[#1E1E22] disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || deleting}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold bg-[#FF6900] hover:bg-[#E05A00] disabled:opacity-50 text-white rounded-lg cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {saving
                  ? 'Saving Form...'
                  : editingTemplate
                  ? 'Save Changes'
                  : 'Create & Publish Form'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
