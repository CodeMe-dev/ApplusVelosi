import { useMemo, useRef, useState } from 'react';
import { Building2, Plus, Users } from 'lucide-react';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import type { DepartmentDirectoryRecord, UserProfile } from '../types/mobilization';
import { normalizeProbationDepartment } from '../utils/probationReminders';

export interface DirectoryContactOption {
  name: string;
  email: string;
  department: string;
  formatted: string;
}

export function buildDirectoryContactOptions(
  departmentDirectory: DepartmentDirectoryRecord[],
  usersList: UserProfile[] = []
): DirectoryContactOption[] {
  const liveKeys = new Set(
    departmentDirectory.map(
      (d) =>
        `${(d.department || '').trim().toLowerCase()}::${(d.email || '').trim().toLowerCase()}`
    )
  );
  const seedFallback = DEPARTMENT_DIRECTORY_SEED.filter(
    (row) =>
      !liveKeys.has(
        `${(row.department || '').trim().toLowerCase()}::${(row.email || '').trim().toLowerCase()}`
      )
  ).map((row) => ({
    ...row,
    id: `dd_seed_${row.rowOrder}`,
    createdBy: 'seed',
    updatedBy: 'seed',
    createdAt: '',
    updatedAt: '',
  }));

  const mergedDirectory = [...departmentDirectory, ...seedFallback];
  const byEmail = new Map<string, DirectoryContactOption>();
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const addOption = (rawName: string, rawEmail: string, rawDept: string) => {
    const cleanEmail = (rawEmail || '').trim();
    const emailKey = cleanEmail.toLowerCase();
    if (!emailPattern.test(emailKey)) return;
    const cleanName = (rawName || '').trim().replace(/[<>"]/g, '') || cleanEmail.split('@')[0];
    const cleanDept = normalizeProbationDepartment(rawDept || '');
    const formatted = `${cleanName} <${cleanEmail}>`;
    if (!byEmail.has(emailKey)) {
      byEmail.set(emailKey, {
        name: cleanName,
        email: cleanEmail,
        department: cleanDept === 'Unassigned' ? '' : cleanDept,
        formatted,
      });
    }
  };

  for (const row of mergedDirectory) {
    addOption(row.name, row.email, row.department);
  }
  for (const u of usersList) {
    if (u.status !== 'Active') continue;
    addOption(u.displayName, u.email, u.department || u.role);
  }

  return Array.from(byEmail.values()).sort((a, b) => a.name.localeCompare(b.name));
}

interface RecipientDirectoryInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  contacts: DirectoryContactOption[];
  preferredDepartments?: string[];
  placeholder?: string;
  className?: string;
}

function extractEmail(raw: string): string {
  const angleMatch = raw.match(/<([^>]+)>/);
  const candidate = (angleMatch ? angleMatch[1] : raw).trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate) ? candidate : '';
}

function collectAlreadyAddedEmails(prefix: string): Set<string> {
  const set = new Set<string>();
  for (const part of prefix.split(/[;,]/)) {
    const email = extractEmail(part);
    if (email) set.add(email);
  }
  return set;
}

export function RecipientDirectoryInput({
  value,
  onChange,
  contacts,
  preferredDepartments = [],
  placeholder = 'candidate@email.com; type name to add dept members',
  className = '',
}: RecipientDirectoryInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(0);

  const lastSepIdx = Math.max(value.lastIndexOf(';'), value.lastIndexOf(','));
  const hasSeparator = lastSepIdx >= 0;
  const prefixBeforeSep = hasSeparator ? value.slice(0, lastSepIdx + 1) : '';
  const trailingFragment = hasSeparator ? value.slice(lastSepIdx + 1) : value;
  const query = trailingFragment.trim().toLowerCase();

  const preferredSet = useMemo(
    () => new Set(preferredDepartments.map((d) => d.trim().toLowerCase()).filter(Boolean)),
    [preferredDepartments]
  );

  // Exclude contacts whose email already appears in completed tokens before the active token
  const addedEmails = useMemo(
    () => collectAlreadyAddedEmails(hasSeparator ? prefixBeforeSep : ''),
    [hasSeparator, prefixBeforeSep]
  );

  const availableContacts = useMemo(() => {
    const filtered = contacts.filter((c) => !addedEmails.has(c.email.toLowerCase()));
    if (!query) {
      return [...filtered]
        .sort((a, b) => {
          const aPref = preferredSet.has(a.department.toLowerCase()) ? 0 : 1;
          const bPref = preferredSet.has(b.department.toLowerCase()) ? 0 : 1;
          if (aPref !== bPref) return aPref - bPref;
          return a.name.localeCompare(b.name);
        })
        .slice(0, 30);
    }

    return filtered
      .filter((c) => {
        const hay = `${c.name} ${c.email} ${c.department}`.toLowerCase();
        return hay.includes(query);
      })
      .sort((a, b) => {
        const aStarts = a.name.toLowerCase().startsWith(query) ? 0 : 1;
        const bStarts = b.name.toLowerCase().startsWith(query) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        const aPref = preferredSet.has(a.department.toLowerCase()) ? 0 : 1;
        const bPref = preferredSet.has(b.department.toLowerCase()) ? 0 : 1;
        if (aPref !== bPref) return aPref - bPref;
        return a.name.localeCompare(b.name);
      })
      .slice(0, 25);
  }, [contacts, addedEmails, query, preferredSet]);

  // Offer bulk "Add all <Dept> members" when query matches a department name with 2+ remaining members
  const deptBulkMatches = useMemo(() => {
    if (!query || query.length < 2) return [];
    const byDept = new Map<string, DirectoryContactOption[]>();
    for (const c of contacts) {
      if (addedEmails.has(c.email.toLowerCase())) continue;
      if (!c.department) continue;
      if (!c.department.toLowerCase().includes(query)) continue;
      const list = byDept.get(c.department) ?? [];
      list.push(c);
      byDept.set(c.department, list);
    }
    return Array.from(byDept.entries())
      .filter(([, members]) => members.length >= 2)
      .slice(0, 2)
      .map(([department, members]) => ({ department, members }));
  }, [contacts, addedEmails, query]);

  // Determine whether the trailing token is already a completed "Name <email>" or full email
  const trailingIsCompleted =
    trailingFragment.includes('>') || extractEmail(trailingFragment) !== '';

  const showDropdown =
    focused &&
    !dismissed &&
    !trailingIsCompleted &&
    (hasSeparator || (query.length >= 1 && availableContacts.length > 0)) &&
    (availableContacts.length > 0 || deptBulkMatches.length > 0);

  const totalSelectableCount = deptBulkMatches.length + availableContacts.length;
  const clampedHighlight =
    totalSelectableCount > 0 ? Math.min(highlightIndex, totalSelectableCount - 1) : 0;

  function insertFormattedList(items: DirectoryContactOption[]) {
    if (items.length === 0) return;
    const basePrefix = hasSeparator ? prefixBeforeSep.trimEnd() : '';
    const existingAll = collectAlreadyAddedEmails(basePrefix);
    const toAppend = items
      .filter((item) => !existingAll.has(item.email.toLowerCase()))
      .map((item) => item.formatted);

    if (toAppend.length === 0) {
      setDismissed(true);
      return;
    }

    const joinedNew = toAppend.join('; ');
    const nextValue = basePrefix ? `${basePrefix} ${joinedNew}; ` : `${joinedNew}; `;
    onChange(nextValue);
    setHighlightIndex(0);
    setDismissed(false);
    window.requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextValue.length, nextValue.length);
      }
    });
  }

  return (
    <div className="relative">
      <input
        ref={inputRef}
        type="text"
        value={value}
        placeholder={placeholder}
        className={className}
        onFocus={() => {
          setFocused(true);
          setDismissed(false);
        }}
        onBlur={() => {
          setFocused(false);
          setDismissed(false);
        }}
        onChange={(e) => {
          onChange(e.target.value);
          setHighlightIndex(0);
          setDismissed(false);
        }}
        onKeyDown={(e) => {
          if (!showDropdown || totalSelectableCount === 0) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlightIndex((prev) => (prev + 1) % totalSelectableCount);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlightIndex((prev) => (prev - 1 + totalSelectableCount) % totalSelectableCount);
          } else if (e.key === 'Enter' || e.key === 'Tab') {
            e.preventDefault();
            if (clampedHighlight < deptBulkMatches.length) {
              insertFormattedList(deptBulkMatches[clampedHighlight].members);
            } else {
              const contactIdx = clampedHighlight - deptBulkMatches.length;
              const picked = availableContacts[contactIdx];
              if (picked) insertFormattedList([picked]);
            }
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setDismissed(true);
          }
        }}
      />

      {showDropdown && (
        <div
          className="absolute left-0 right-0 top-full mt-1 z-50 bg-white border border-[#CBD5E1] rounded-xl shadow-xl max-h-60 overflow-y-auto divide-y divide-[#F1F5F9]"
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="px-3 py-1.5 bg-[#F8FAFC] flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#64748B] sticky top-0 border-b border-[#E2E8F0]">
            <span className="inline-flex items-center gap-1">
              <Users className="w-3 h-3 text-[#C84D00]" />
              Department &amp; Team Members
            </span>
            <span>Enter / Click to add</span>
          </div>

          {deptBulkMatches.map((bulk, idx) => {
            const active = clampedHighlight === idx;
            return (
              <button
                key={`bulk_${bulk.department}`}
                type="button"
                onClick={() => insertFormattedList(bulk.members)}
                className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                  active ? 'bg-[#FFF4ED] text-[#9A3412]' : 'bg-[#FFFBF7] hover:bg-[#FFF4ED] text-[#111111]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 font-bold">
                  <Plus className="w-3.5 h-3.5 text-[#C84D00]" />
                  Add all {bulk.department} members ({bulk.members.length})
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#FFEDD5] text-[#C84D00]">
                  <Building2 className="w-3 h-3" />
                  Entire Dept
                </span>
              </button>
            );
          })}

          {availableContacts.map((contact, cIdx) => {
            const itemIndex = deptBulkMatches.length + cIdx;
            const active = clampedHighlight === itemIndex;
            return (
              <button
                key={`${contact.email}::${contact.department}`}
                type="button"
                onClick={() => insertFormattedList([contact])}
                className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                  active ? 'bg-[#FFF4ED]' : 'hover:bg-[#F8FAFC]'
                }`}
              >
                <div className="min-w-0">
                  <p className="font-semibold text-[#111111] truncate">{contact.name}</p>
                  <p className="text-[11px] font-mono text-[#64748B] truncate">{contact.email}</p>
                </div>
                {contact.department && (
                  <span className="px-2 py-0.5 text-[10px] font-semibold rounded bg-[#F1F5F9] text-[#334155] border border-[#E2E8F0] shrink-0">
                    {contact.department}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
