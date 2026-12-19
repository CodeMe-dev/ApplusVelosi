import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Loader2, Plus, X } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { formatFriendlyFirestoreError } from '../firebase';
import {
  addClientProjectOption,
  normalizeClientProjectKey,
} from '../services/firestoreService';

interface ClientProjectSelectInputProps {
  id?: string;
  value: string;
  options: string[];
  onChange: (nextVal: string) => void;
  placeholder?: string;
  disabled?: boolean;
}

/**
 * Searchable Client / Project Name combobox for ALL active users (Department & Recruitment):
 * - Enforces ALL CAPS (UPPERCASE) live while typing and on save.
 * - Suggests matching available clients live as you type (starts-with prioritized).
 * - Detects duplicates (case/space/apostrophe-insensitive): if a match already exists,
 *   it does NOT save a duplicate and instead selects the existing entry.
 * - If no match exists, lets any user save the new client to the shared list in one click.
 */
export function ClientProjectSelectInput({
  id,
  value,
  options,
  onChange,
  placeholder = 'Type or select Client / Project...',
  disabled = false,
}: ClientProjectSelectInputProps) {
  const { profile, notify } = useAppData();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  // Deduplicated uppercase list of all available clients
  const availableClients = useMemo(() => {
    const seen = new Map<string, string>();
    for (const raw of options) {
      const cleaned = (raw || '').trim().replace(/\s+/g, ' ').toUpperCase();
      if (!cleaned || cleaned === '—' || cleaned === '-') continue;
      const key = normalizeClientProjectKey(cleaned);
      if (!seen.has(key)) {
        seen.set(key, cleaned);
      }
    }
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
  }, [options]);

  const upperValue = (value || '').toUpperCase();
  const trimmedClean = upperValue.trim().replace(/\s+/g, ' ');
  const typedKey = normalizeClientProjectKey(trimmedClean);

  // Exact / normalized duplicate match in available clients
  const existingMatch = useMemo(() => {
    if (!typedKey) return null;
    return (
      availableClients.find((opt) => normalizeClientProjectKey(opt) === typedKey) ?? null
    );
  }, [availableClients, typedKey]);

  // Live filtered suggestions while typing (starts-with first, then contains)
  const suggestions = useMemo(() => {
    if (!trimmedClean) return availableClients;
    const startsWith: string[] = [];
    const includes: string[] = [];
    for (const opt of availableClients) {
      const optKey = normalizeClientProjectKey(opt);
      if (opt.startsWith(trimmedClean) || optKey.startsWith(typedKey)) {
        startsWith.push(opt);
      } else if (opt.includes(trimmedClean) || optKey.includes(typedKey)) {
        includes.push(opt);
      }
    }
    return [...startsWith, ...includes];
  }, [availableClients, trimmedClean, typedKey]);

  // Close dropdown on outside click
  useEffect(() => {
    if (!open) return;
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        // If user typed a duplicate and clicked away, snap to existing canonical value
        if (existingMatch && value !== existingMatch) {
          onChange(existingMatch);
        }
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open, existingMatch, value, onChange]);

  // Reset highlighted index when suggestions change
  useEffect(() => {
    setHighlightedIndex(0);
  }, [trimmedClean, open]);

  function handleSelectExisting(client: string) {
    onChange(client);
    setOpen(false);
  }

  async function handleAddNewClient() {
    if (!trimmedClean) {
      notify('error', 'Please type a Client / Project Name first.');
      return;
    }

    // Client-side duplicate guard: use existing without saving
    if (existingMatch) {
      onChange(existingMatch);
      setOpen(false);
      notify('info', `Using existing Client / Project "${existingMatch}" (duplicate avoided).`);
      return;
    }

    if (!profile) {
      onChange(trimmedClean);
      setOpen(false);
      return;
    }

    setSaving(true);
    try {
      const result = await addClientProjectOption(profile, trimmedClean);
      onChange(result.value);
      setOpen(false);
      if (result.alreadyExists) {
        notify('info', `Using existing Client / Project "${result.value}" (duplicate avoided).`);
      } else {
        notify('success', `Client / Project "${result.value}" added to the shared list.`);
      }
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSaving(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else if (suggestions.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % suggestions.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (open && suggestions.length > 0) {
        setHighlightedIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (existingMatch) {
        handleSelectExisting(existingMatch);
      } else if (open && suggestions.length > 0 && highlightedIndex < suggestions.length && !trimmedClean) {
        handleSelectExisting(suggestions[highlightedIndex]);
      } else if (trimmedClean) {
        void handleAddNewClient();
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  }

  const canAddNew = Boolean(trimmedClean && !existingMatch);

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center gap-1.5">
        <div className="relative flex-1 min-w-0">
          <input
            ref={inputRef}
            id={id}
            type="text"
            autoComplete="off"
            value={upperValue}
            disabled={disabled || saving}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              onChange(e.target.value.toUpperCase());
              setOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            className="w-full pl-3 pr-14 py-2 text-xs uppercase bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900] disabled:opacity-60"
          />

          <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
            {upperValue && !disabled && !saving && (
              <button
                type="button"
                tabIndex={-1}
                onClick={() => {
                  onChange('');
                  setOpen(true);
                  inputRef.current?.focus();
                }}
                title="Clear"
                className="p-1 text-[#71717A] hover:text-[#111111] rounded cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              tabIndex={-1}
              disabled={disabled || saving}
              onClick={() => {
                setOpen((prev) => !prev);
                inputRef.current?.focus();
              }}
              title="Show available clients"
              className="p-1 text-[#71717A] hover:text-[#111111] rounded cursor-pointer disabled:opacity-50"
            >
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`}
              />
            </button>
          </div>
        </div>

        {/* Inline Add button only when typed value is genuinely new (not a duplicate) */}
        {canAddNew && (
          <button
            type="button"
            disabled={disabled || saving}
            onClick={() => void handleAddNewClient()}
            title={`Save "${trimmedClean}" to shared Client / Project list`}
            className="inline-flex items-center gap-1 px-2.5 py-2 text-[11px] font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Plus className="w-3.5 h-3.5" />
            )}
            Add
          </button>
        )}
      </div>

      {/* Duplicate detected hint — uses existing value instead of creating a duplicate */}
      {existingMatch && trimmedClean && (
        <p className="mt-1 text-[10px] text-[#15803D] flex items-center gap-1">
          <Check className="w-3 h-3 shrink-0" />
          <span>
            Existing client selected: <strong>{existingMatch}</strong> (no duplicate will be created)
          </span>
        </p>
      )}

      {/* Live Typeahead Suggestions Dropdown */}
      {open && !disabled && (
        <div className="absolute left-0 right-0 z-50 mt-1 bg-white border border-[#E3E3E3] rounded-xl shadow-xl overflow-hidden">
          <div className="max-h-48 overflow-y-auto py-1">
            {suggestions.length > 0 ? (
              <>
                <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#71717A] bg-[#FAFAFA] border-b border-[#F1F1F1]">
                  {trimmedClean
                    ? `Matching Clients (${suggestions.length})`
                    : `Available Clients (${suggestions.length})`}
                </div>
                {suggestions.map((opt, idx) => {
                  const isExact = existingMatch === opt;
                  const isHighlighted = idx === highlightedIndex;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectExisting(opt);
                      }}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        isExact
                          ? 'bg-[#F0FDF4] text-[#15803D] font-semibold'
                          : isHighlighted
                          ? 'bg-[#FFF4ED] text-[#111111] font-medium'
                          : 'text-[#18181B] hover:bg-[#F6F6F6]'
                      }`}
                    >
                      <span className="truncate uppercase">{opt}</span>
                      {isExact && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#15803D] shrink-0">
                          <Check className="w-3 h-3" />
                          Existing
                        </span>
                      )}
                    </button>
                  );
                })}
              </>
            ) : (
              <div className="px-3 py-2.5 text-[11px] text-[#71717A]">
                No existing client matches &ldquo;{trimmedClean}&rdquo;.
              </div>
            )}
          </div>

          {/* Footer action inside dropdown: add new OR show duplicate prevention notice */}
          {canAddNew && (
            <div className="border-t border-[#E3E3E3] bg-[#FFF8F3] p-1.5">
              <button
                type="button"
                disabled={saving}
                onMouseDown={(e) => {
                  e.preventDefault();
                  void handleAddNewClient();
                }}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-2 text-xs font-bold text-[#C84D00] hover:bg-[#FFEBD9] rounded-lg cursor-pointer disabled:opacity-50"
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  {saving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="truncate">ADD &amp; SAVE &ldquo;{trimmedClean}&rdquo;</span>
                </span>
                <span className="text-[10px] font-medium text-[#71717A] shrink-0">New Client</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
