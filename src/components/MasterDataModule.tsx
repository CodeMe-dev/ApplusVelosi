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
import { capitalizeUserTextOnCommit } from '../utils/textFormat';
import { ScrollableTableWrapper } from './ScrollableTableWrapper';

const MIRRORED_CATEGORIES = new Set<MasterDataCategory>([
  'departments',
  'positions',
  'projects',
  'processing_agents',
]);

export function MasterDataModule() {
  const { masterData, getDropdownOptions, profile, permissions, notify } = useAppData();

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

    const trimmed = capitalizeUserTextOnCommit(formValue);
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
          <h2 className="font-display text-lg font-bold text-[#111111]">
            Master Data & Dropdown Lists
          </h2>
          <p className="text-xs text-[#646469] mt-0.5">
            Centralized reference lists replacing _CV_Dropdown_Data and Helper sheets. Deactivating an item hides it from new entries while preserving historical candidate records.
          </p>
        </div>

        {permissions.canManageMasterData && (
          <div className="flex flex-wrap items-center gap-2">
            {!confirmInit ? (
              <button
                type="button"
                onClick={() => setConfirmInit(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1E1E22] bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#C84D00]" />
                Initialize Standard Catalog
              </button>
            ) : (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-[#FFF4ED] border border-[#FFD2B3] rounded-lg text-xs">
                <span className="text-[#7C2D12] font-medium">
                  Add standard baseline dropdowns?
                </span>
                <button
                  type="button"
                  disabled={initializing}
                  onClick={handleInitStandardCatalog}
                  className="px-2.5 py-1 bg-[#FF6900] text-[#18181B] font-bold rounded cursor-pointer disabled:opacity-50"
                >
                  {initializing ? 'Adding...' : 'Confirm'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmInit(false)}
                  className="px-2 py-1 text-[#646469] hover:text-[#111111] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            {selectedCategory !== 'departments' && (
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Option
              </button>
            )}
          </div>
        )}
      </div>

      {/* Split Layout: Categories Left, Options Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 xl:col-span-3 bg-white border border-[#E3E3E3] rounded-xl overflow-hidden self-start">
          <div className="px-4 py-3 border-b border-[#E3E3E3] bg-[#F6F6F6] flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#646469]">
              22 Dropdown Categories
            </span>
            <span className="font-mono text-[11px] text-[#646469] tabular-nums">
              {masterData.length} total
            </span>
          </div>
          <div className="max-h-[600px] overflow-y-auto divide-y divide-[#F0F0F0]">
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
                      ? 'bg-[#FFF4ED] text-[#C84D00] font-semibold border-l-2 border-[#FF6900]'
                      : 'text-[#323233] hover:bg-[#F6F6F6]'
                  }`}
                >
                  <span className="truncate">{cat.label}</span>
                  <span className="font-mono text-[11px] tabular-nums text-[#646469]">
                    {cat.key === 'departments'
                      ? `${getDropdownOptions('departments').length} synced`
                      : `${counts.active}/${counts.total}`}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-8 xl:col-span-9 bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E3E3E3] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-bold text-[#111111]">
                {activeCategoryMeta.label}
              </h3>
              <p className="text-[11px] text-[#646469] mt-0.5">
                {selectedCategory === 'departments'
                  ? 'Synced live from the Departments nav. Add or update departments there so changes apply everywhere across the system.'
                  : MIRRORED_CATEGORIES.has(selectedCategory)
                    ? `Synced automatically to the normalized "${selectedCategory}" Firestore collection.`
                    : 'Stored in centralized master_data collection for dropdown validation.'}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#646469] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter options..."
                  className="pl-8 pr-3 py-1.5 text-xs border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                />
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs text-[#646469] cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={showInactive}
                  onChange={(e) => setShowInactive(e.target.checked)}
                  className="accent-[#FF6900]"
                />
                Show inactive
              </label>
            </div>
          </div>

          {selectedCategory === 'departments' ? (
            <div className="p-5 space-y-3">
              <div className="px-3.5 py-2.5 rounded-lg bg-[#FFF4ED] border border-[#FFD2B3] text-xs text-[#7C2D12]">
                Departments are managed exclusively in the <strong>Departments</strong> navigation tab so every dropdown across the app stays in sync.
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                {getDropdownOptions('departments')
                  .filter((name) => !search.trim() || name.toLowerCase().includes(search.trim().toLowerCase()))
                  .map((deptName, idx) => (
                    <div
                      key={deptName}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[#E3E3E3] bg-[#FAFAFA] text-xs"
                    >
                      <span className="font-semibold text-[#111111] truncate">{deptName}</span>
                      <span className="font-mono text-[10px] text-[#646469]">#{idx + 1}</span>
                    </div>
                  ))}
              </div>
            </div>
          ) : (
          <ScrollableTableWrapper
            watchKey={`${selectedCategory}-${currentItems.length}`}
            ariaLabel="Master data table horizontal scrollbar"
          >
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-20">
                <tr className="bg-[#F6F6F6] border-b border-[#E3E3E3] text-[11px] uppercase tracking-wider text-[#646469]">
                  <th className="py-2.5 px-4 w-16">Order</th>
                  <th className="py-2.5 px-4">Option Value</th>
                  <th className="py-2.5 px-4">Code</th>
                  <th className="py-2.5 px-4">Status</th>
                  {permissions.canManageMasterData && (
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E3E3] text-xs">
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
                            item.active ? 'text-[#15803D]' : 'text-[#64648B]'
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
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#C84D00] hover:bg-[#FFF4ED] rounded cursor-pointer"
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
          </ScrollableTableWrapper>
          )}
        </div>
      </div>

      {/* Add / Edit Option Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-[#1E1E22]/65 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-xl shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-bold text-[#111111]">
                  {editingItem ? 'Edit Dropdown Option' : 'Add Dropdown Option'}
                </h3>
                <p className="text-[11px] text-[#646469]">{activeCategoryMeta.label}</p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="p-1.5 text-[#646469] hover:text-[#111111] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#323233] mb-1">
                  Display Value <span className="text-[#DC2626]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formValue}
                  onChange={(e) => setFormValue(e.target.value)}
                  onBlur={(e) => {
                    const formatted = capitalizeUserTextOnCommit(e.target.value);
                    if (formatted !== e.target.value) setFormValue(formatted);
                  }}
                  placeholder={`Enter ${activeCategoryMeta.label.toLowerCase()} value`}
                  className="w-full px-3 py-2 text-xs border border-[#E3E3E3] rounded-lg capitalize focus:outline-none focus:border-[#FF6900]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#323233] mb-1">
                    Short Code (Optional)
                  </label>
                  <input
                    type="text"
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    placeholder="e.g. NDT"
                    className="w-full px-3 py-2 text-xs border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#323233] mb-1">
                    Sort Order
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={formSortOrder}
                    onChange={(e) => setFormSortOrder(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 text-xs border border-[#E3E3E3] rounded-lg font-mono focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-[#323233] cursor-pointer">
                <input
                  type="checkbox"
                  checked={formActive}
                  onChange={(e) => setFormActive(e.target.checked)}
                  className="accent-[#FF6900]"
                />
                Active (available for selection in new records)
              </label>

              <div className="pt-2 flex justify-end gap-2 border-t border-[#E3E3E3]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#646469] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-50"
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
