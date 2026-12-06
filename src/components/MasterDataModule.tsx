import { useMemo, useState, type FormEvent } from 'react';
import { Database, Pencil, Plus, Power, Save, Search, Sparkles, X } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { formatFriendlyFirestoreError } from '../firebase';
import {
  initializeStandardMasterData,
  saveMasterDataItem,
} from '../services/firestoreService';
import {
  MASTER_DATA_CATEGORIES,
  type MasterDataCategory,
  type MasterDataItem,
} from '../types/mobilization';

const MIRRORED_CATEGORIES = new Set<MasterDataCategory>([
  'departments',
  'positions',
  'projects',
  'processing_agents',
]);

export function MasterDataModule() {
  const { masterData, profile, permissions, notify } = useAppData();

  const [selectedCategory, setSelectedCategory] = useState<MasterDataCategory>('departments');
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MasterDataItem | null>(null);
  const [formValue, setFormValue] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formSortOrder, setFormSortOrder] = useState(0);
  const [formActive, setFormActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const [confirmInit, setConfirmInit] = useState(false);
  const [initializing, setInitializing] = useState(false);

  const countByCategory = useMemo(() => {
    const map: Record<string, { total: number; active: number }> = {};
    for (const cat of MASTER_DATA_CATEGORIES) {
      map[cat.key] = { total: 0, active: 0 };
    }
    for (const item of masterData) {
      if (!map[item.category]) map[item.category] = { total: 0, active: 0 };
      map[item.category].total += 1;
      if (item.active) map[item.category].active += 1;
    }
    return map;
  }, [masterData]);

  const currentItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return masterData.filter((item) => {
      if (item.category !== selectedCategory) return false;
      if (!showInactive && !item.active) return false;
      if (q) {
        const hay = `${item.value} ${item.code}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [masterData, selectedCategory, search, showInactive]);

  const activeCategoryMeta = MASTER_DATA_CATEGORIES.find((c) => c.key === selectedCategory)!;

  function openAddModal() {
    setEditingItem(null);
    setFormValue('');
    setFormCode('');
    setFormSortOrder(currentItems.length + 1);
    setFormActive(true);
    setModalOpen(true);
  }

  function openEditModal(item: MasterDataItem) {
    setEditingItem(item);
    setFormValue(item.value);
    setFormCode(item.code);
    setFormSortOrder(item.sortOrder);
    setFormActive(item.active);
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!profile || !permissions.canManageMasterData) return;

    const trimmed = formValue.trim();
    if (!trimmed) {
      notify('error', 'Option value is required.');
      return;
    }

    const duplicate = masterData.find(
      (m) =>
        m.category === selectedCategory &&
        m.value.trim().toLowerCase() === trimmed.toLowerCase() &&
        m.id !== editingItem?.id
    );
    if (duplicate) {
      notify('error', `"${trimmed}" already exists in ${activeCategoryMeta.label}.`);
      return;
    }

    setSaving(true);
    try {
      await saveMasterDataItem(profile, {
        id: editingItem?.id,
        category: selectedCategory,
        value: trimmed,
        code: formCode.trim(),
        active: formActive,
        sortOrder: formSortOrder,
      });
      notify(
        'success',
        editingItem
          ? `Updated "${trimmed}" in ${activeCategoryMeta.label}.`
          : `Added "${trimmed}" to ${activeCategoryMeta.label}.`
      );
      setModalOpen(false);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(item: MasterDataItem) {
    if (!profile || !permissions.canManageMasterData) return;
    try {
      await saveMasterDataItem(profile, {
        id: item.id,
        category: item.category,
        value: item.value,
        code: item.code,
        active: !item.active,
        sortOrder: item.sortOrder,
      });
      notify(
        'info',
        `${item.active ? 'Deactivated' : 'Activated'} "${item.value}". Existing candidate records preserve historical values.`
      );
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    }
  }

  async function handleInitStandardCatalog() {
    if (!profile || !permissions.canManageMasterData) return;
    setInitializing(true);
    try {
      const added = await initializeStandardMasterData(profile, masterData);
      if (added === 0) {
        notify('info', 'All standard dropdown values are already present in Master Data.');
      } else {
        notify('success', `Initialized ${added} standard dropdown options across all categories.`);
      }
      setConfirmInit(false);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setInitializing(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-[#0F172A]">
            Master Data & Dropdown Lists
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Centralized reference lists replacing _CV_Dropdown_Data and Helper sheets. Deactivating an item hides it from new entries while preserving historical candidate records.
          </p>
        </div>

        {permissions.canManageMasterData && (
          <div className="flex flex-wrap items-center gap-2">
            {!confirmInit ? (
              <button
                type="button"
                onClick={() => setConfirmInit(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0F1E36] bg-white border border-[#DCE2EC] hover:bg-[#F8FAFC] rounded-lg cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#1D4ED8]" />
                Initialize Standard Catalog
              </button>
            ) : (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-[#EFF6FF] border border-[#BFDBFE] rounded-lg text-xs">
                <span className="text-[#1E3A8A] font-medium">
                  Add standard baseline dropdowns?
                </span>
                <button
                  type="button"
                  disabled={initializing}
                  onClick={handleInitStandardCatalog}
                  className="px-2.5 py-1 bg-[#1D4ED8] text-white font-semibold rounded cursor-pointer disabled:opacity-50"
                >
                  {initializing ? 'Adding...' : 'Confirm'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmInit(false)}
                  className="px-2 py-1 text-[#475569] hover:text-[#0F172A] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Option
            </button>
          </div>
        )}
      </div>

      {/* Split Layout: Categories Left, Options Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 xl:col-span-3 bg-white border border-[#DCE2EC] rounded-xl overflow-hidden self-start">
          <div className="px-4 py-3 border-b border-[#DCE2EC] bg-[#F8FAFC] flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#475569]">
              22 Dropdown Categories
            </span>
            <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
              {masterData.length} total
            </span>
          </div>
          <div className="max-h-[600px] overflow-y-auto divide-y divide-[#F1F5F9]">
            {MASTER_DATA_CATEGORIES.map((cat) => {
              const active = cat.key === selectedCategory;
              const counts = countByCategory[cat.key] || { total: 0, active: 0 };
              return (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => setSelectedCategory(cat.key)}
                  className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#EFF6FF] text-[#1D4ED8] font-semibold border-l-2 border-[#1D4ED8]'
                      : 'text-[#334155] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <span className="truncate">{cat.label}</span>
                  <span className="font-mono text-[11px] tabular-nums text-[#64748B]">
                    {counts.active}/{counts.total}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-8 xl:col-span-9 bg-white border border-[#DCE2EC] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#DCE2EC] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-bold text-[#0F172A]">
                {activeCategoryMeta.label}
              </h3>
              <p className="text-[11px] text-[#64748B] mt-0.5">
                {MIRRORED_CATEGORIES.has(selectedCategory)
                  ? `Synced automatically to the normalized "${selectedCategory}" Firestore collection.`
                  : 'Stored in centralized master_data collection for dropdown validation.'}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter options..."
                  className="pl-8 pr-3 py-1.5 text-xs border border-[#DCE2EC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs text-[#475569] cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={showInactive}
                  onChange={(e) => setShowInactive(e.target.checked)}
                />
                Show inactive
              </label>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#DCE2EC] text-[11px] uppercase tracking-wider text-[#64748B]">
                  <th className="py-2.5 px-4 w-16">Order</th>
                  <th className="py-2.5 px-4">Option Value</th>
                  <th className="py-2.5 px-4">Code</th>
                  <th className="py-2.5 px-4">Status</th>
                  {permissions.canManageMasterData && (
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7] text-xs">
                {currentItems.length === 0 ? (
                  <tr>
                    <td
                      colSpan={permissions.canManageMasterData ? 5 : 4}
                      className="py-12 text-center text-[#64748B]"
                    >
                      <Database className="w-6 h-6 text-[#CBD5E1] mx-auto mb-2" />
                      No dropdown values configured for {activeCategoryMeta.label}.
                      {permissions.canManageMasterData &&
                        ' Add options manually, import _CV_Dropdown_Data from Excel, or initialize the standard catalog.'}
                    </td>
                  </tr>
                ) : (
                  currentItems.map((item) => (
                    <tr
                      key={item.id}
                      className={`hover:bg-[#F8FAFC] ${!item.active ? 'opacity-60' : ''}`}
                    >
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#64748B]">
                        {item.sortOrder}
                      </td>
                      <td className="py-2.5 px-4 font-semibold text-[#0F172A]">{item.value}</td>
                      <td className="py-2.5 px-4 font-mono text-[#64748B]">{item.code || '—'}</td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`font-semibold ${
                            item.active ? 'text-[#15803D]' : 'text-[#64748B]'
                          }`}
                        >
                          {item.active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      {permissions.canManageMasterData && (
                        <td className="py-2.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#1D4ED8] hover:bg-[#EFF6FF] rounded cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleActive(item)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded cursor-pointer ${
                                item.active
                                  ? 'text-[#B45309] hover:bg-[#FFFBEB]'
                                  : 'text-[#15803D] hover:bg-[#F0FDF4]'
                              }`}
                            >
                              <Power className="w-3 h-3" />
                              {item.active ? 'Deactivate' : 'Activate'}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Add / Edit Option Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-[#0B1629]/60 flex items-center justify-center p-4">
          <div className="bg-white border border-[#DCE2EC] rounded-xl shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-[#DCE2EC] flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-bold text-[#0F172A]">
                  {editingItem ? 'Edit Dropdown Option' : 'Add Dropdown Option'}
                </h3>
                <p className="text-[11px] text-[#64748B]">{activeCategoryMeta.label}</p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="p-1.5 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  Display Value <span className="text-[#DC2626]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formValue}
                  onChange={(e) => setFormValue(e.target.value)}
                  placeholder={`Enter ${activeCategoryMeta.label.toLowerCase()} value`}
                  className="w-full px-3 py-2 text-xs border border-[#DCE2EC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Short Code (Optional)
                  </label>
                  <input
                    type="text"
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    placeholder="e.g. NDT"
                    className="w-full px-3 py-2 text-xs border border-[#DCE2EC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Sort Order
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={formSortOrder}
                    onChange={(e) => setFormSortOrder(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 text-xs border border-[#DCE2EC] rounded-lg font-mono focus:outline-none focus:border-[#1D4ED8]"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-[#334155] cursor-pointer">
                <input
                  type="checkbox"
                  checked={formActive}
                  onChange={(e) => setFormActive(e.target.checked)}
                />
                Active (available for selection in new records)
              </label>

              <div className="pt-2 flex justify-end gap-2 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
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
                  {saving ? 'Saving...' : 'Save Option'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
