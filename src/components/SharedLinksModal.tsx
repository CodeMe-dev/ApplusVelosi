import { type ChangeEvent, type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ClipboardPaste,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FolderOpen,
  FolderSearch,
  Globe,
  Link2,
  Loader2,
  Monitor,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  collection,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { db, formatFriendlyFirestoreError } from '../firebase';
import { useAppData } from '../context/AppDataContext';
import {
  deleteSharedLink,
  getSharedLinkOwnerKey,
  mapSharedLinkDoc,
  saveSharedLink,
} from '../services/firestoreService';
import { SmartDroplistControl } from './SmartDroplistControl';
import { mergeUniqueDropdownOptions } from '../utils/textFormat';
import type { SharedLinkRecord } from '../types/mobilization';

interface SharedLinksModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function getSafeWebUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function getSafeOpenHref(item: SharedLinkRecord): string | null {
  const raw = item.linkPath.trim();
  if (!raw || /^(javascript|data|vbscript):/i.test(raw)) return null;
  if (item.linkType === 'web' || /^https?:\/\//i.test(raw)) {
    return getSafeWebUrl(raw);
  }
  if (/^file:\/\//i.test(raw)) {
    return encodeURI(raw);
  }
  // Windows UNC network path (e.g. \\KSA-VFS-01\Recruitment OOK\2. CR)
  if (raw.startsWith('\\\\') || raw.startsWith('//')) {
    const segments = raw
      .replace(/^[\\/]+/, '')
      .split(/[\\/]+/)
      .filter(Boolean)
      .map((seg) => encodeURIComponent(seg));
    if (segments.length === 0) return null;
    return `file://${segments.join('/')}`;
  }
  // Windows local / mapped drive path (e.g. Z:\Recruitment\2. CR)
  if (/^[a-zA-Z]:[\\/]/.test(raw)) {
    const segments = raw
      .split(/[\\/]+/)
      .filter(Boolean)
      .map((seg, idx) => (idx === 0 && /^[a-zA-Z]:$/.test(seg) ? seg : encodeURIComponent(seg)));
    return `file:///${segments.join('/')}`;
  }
  return null;
}

function downloadRemoveWindowsOpenerRegFile() {
  const regBody = [
    'Windows Registry Editor Version 5.00',
    '',
    '[-HKEY_CURRENT_USER\\Software\\Classes\\applusfolder]',
    '',
  ].join('\r\n');

  const bytes = new Uint8Array(2 + regBody.length * 2);
  bytes[0] = 0xff;
  bytes[1] = 0xfe;
  for (let i = 0; i < regBody.length; i += 1) {
    const code = regBody.charCodeAt(i);
    bytes[2 + i * 2] = code & 0xff;
    bytes[3 + i * 2] = (code >> 8) & 0xff;
  }

  const blob = new Blob([bytes], { type: 'application/x-ms-regedit' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Remove-Applus-Network-Folders.reg';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const SHARED_BASE_FOLDER_STORAGE_KEY = 'applus_shared_folder_base_v1';
const SHARED_ADDED_BY_STORAGE_KEY = 'applus_shared_link_added_by_v1';

const RECRUITMENT_DEPARTMENT_MEMBERS: string[] = [
  'Abdulaziz Zakaria Alherz',
  'Ahmed Abdullah Al-Mustafa',
  'Ali Abdulmajeed Al Zaki',
  'Arpan Biswas',
  'Bilal Ahmed',
  'Duaa Mohammed Abufuor',
  'Jebranuddin Khan Nadeemallah',
  'Mario S. Rodrigues',
  'Mohammed Shahid Shaikh',
  'Murtaja Ali Hussen Al Musbeh',
  'Mustafa Abduljabbar Alkhuwaildi',
  'Nabi Rasool Shaik',
  'Nitin Dahiwale',
  'Restie C. Diomangay',
  'Rizwan Shaikh',
  'Rolando Piteros',
  'Sheik Sulaiman',
  'Sonia Abad',
];

function isRecruitmentDepartment(department: string | undefined | null): boolean {
  const norm = String(department ?? '').trim().toLowerCase();
  return norm === 'recruitment' || norm === 'recuitment';
}

function cleanPastedPath(raw: string): string {
  const trimmed = raw.trim().replace(/^"+|"+$/g, '').trim();
  if (/^file:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      if (url.hostname) {
        const rest = decodeURIComponent(url.pathname).replace(/^\/+/, '').replace(/\//g, '\\');
        return rest ? `\\\\${url.hostname}\\${rest}` : `\\\\${url.hostname}`;
      }
      const local = decodeURIComponent(url.pathname).replace(/^\/+/, '').replace(/\//g, '\\');
      return local;
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

function extractParentNetworkFolder(rawPath: string): string | null {
  const clean = cleanPastedPath(rawPath).replace(/[\\/]+$/, '');
  if (!clean || /^https?:\/\//i.test(clean)) return null;
  if (clean.startsWith('\\\\') || clean.startsWith('//')) {
    const parts = clean.replace(/^[\\/]+/, '').split(/[\\/]+/).filter(Boolean);
    if (parts.length < 2) return null;
    if (parts.length === 2) {
      return `\\\\${parts[0]}\\${parts[1]}`;
    }
    return `\\\\${parts.slice(0, -1).join('\\')}`;
  }
  if (/^[a-zA-Z]:[\\/]/.test(clean)) {
    const parts = clean.split(/[\\/]+/).filter(Boolean);
    if (parts.length < 2) return null;
    if (parts.length === 2) {
      return `${parts[0]}\\${parts[1]}`;
    }
    return parts.slice(0, -1).join('\\');
  }
  return null;
}

function extractFolderTitleFromPath(rawPath: string): string {
  const clean = cleanPastedPath(rawPath).replace(/[\\/]+$/, '');
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean)) {
    try {
      const url = new URL(clean);
      const segs = url.pathname.split('/').filter(Boolean);
      const last = segs[segs.length - 1];
      return last ? decodeURIComponent(last) : url.hostname;
    } catch {
      return '';
    }
  }
  const segs = clean.split(/[\\/]+/).filter(Boolean);
  return segs[segs.length - 1] || '';
}

function getRememberedBaseFolder(currentLinkPath: string, savedLinks: SharedLinkRecord[]): string | null {
  const currentClean = cleanPastedPath(currentLinkPath);
  if (currentClean && !/^https?:\/\//i.test(currentClean)) {
    if (/[\\/]$/.test(currentClean)) {
      return currentClean.replace(/[\\/]+$/, '');
    }
    const fromCurrent = extractParentNetworkFolder(currentClean);
    if (fromCurrent) return fromCurrent;
  }
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem(SHARED_BASE_FOLDER_STORAGE_KEY);
      if (stored) return stored;
    } catch {
      // Ignore storage access errors
    }
  }
  for (const item of savedLinks) {
    if (item.linkType === 'network') {
      const parent = extractParentNetworkFolder(item.linkPath);
      if (parent) return parent;
    }
  }
  return null;
}

export function SharedLinksModal({ isOpen, onClose }: SharedLinksModalProps) {
  const {
    profile,
    firebaseUser,
    notify,
    departmentDirectory,
    activateModuleData,
    masterHrEmployees,
    masterHrTempIds,
  } = useAppData();

  const [links, setLinks] = useState<SharedLinkRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lastOpenedNetworkItem, setLastOpenedNetworkItem] = useState<SharedLinkRecord | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Add / Edit form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingTarget, setEditingTarget] = useState<SharedLinkRecord | null>(null);
  const [title, setTitle] = useState('');
  const [linkPath, setLinkPath] = useState('');
  const [category, setCategory] = useState('');
  const [notes, setNotes] = useState('');
  const [addedByName, setAddedByName] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [browseHint, setBrowseHint] = useState<string | null>(null);

  const folderPickerRef = useRef<HTMLInputElement | null>(null);
  const linkPathInputRef = useRef<HTMLInputElement | null>(null);
  const fetchedHrRecruitmentRef = useRef(false);
  const [fetchedHrRecruitmentNames, setFetchedHrRecruitmentNames] = useState<string[]>([]);
  const ownerKey = useMemo(
    () => getSharedLinkOwnerKey(firebaseUser?.uid),
    [firebaseUser?.uid]
  );

  useEffect(() => {
    if (!isOpen) return;
    activateModuleData('department_directory');
    setLoading(true);
    const q = query(collection(db, 'shared_links'), orderBy('updatedAt', 'desc'), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setLinks(snap.docs.map((d) => mapSharedLinkDoc(d.id, d.data() as Record<string, unknown>)));
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        notify('error', formatFriendlyFirestoreError(err));
      }
    );
    return () => unsub();
  }, [isOpen, activateModuleData, notify]);

  useEffect(() => {
    if (!isOpen || fetchedHrRecruitmentRef.current) return;
    const hasDirRecruitment = departmentDirectory.some((d) => isRecruitmentDepartment(d.department));
    if (hasDirRecruitment || masterHrEmployees.length > 0 || masterHrTempIds.length > 0) return;
    fetchedHrRecruitmentRef.current = true;
    let cancelled = false;

    const loadRecruitmentStaff = async () => {
      try {
        const deptFilter = where('department', 'in', ['Recruitment', 'Recuitment', 'recruitment']);
        const [empSnap, tempSnap] = await Promise.all([
          getDocs(query(collection(db, 'master_hr_employees'), deptFilter, limit(100))),
          getDocs(query(collection(db, 'master_hr_temp_ids'), deptFilter, limit(100))),
        ]);
        if (cancelled) return;
        const names: string[] = [];
        empSnap.forEach((docSnap) => {
          const d = docSnap.data() as Record<string, unknown>;
          const name = String(d.name ?? '').trim();
          if (name) names.push(name);
        });
        tempSnap.forEach((docSnap) => {
          const d = docSnap.data() as Record<string, unknown>;
          const name = String(d.name ?? '').trim();
          if (name) names.push(name);
        });
        if (names.length > 0) {
          setFetchedHrRecruitmentNames(names);
        }
      } catch {
        // Fallback silently to built-in RECRUITMENT_DEPARTMENT_MEMBERS
      }
    };

    void loadRecruitmentStaff();
    return () => {
      cancelled = true;
    };
  }, [isOpen, masterHrEmployees.length, masterHrTempIds.length]);

  useEffect(() => {
    if (!isOpen) {
      setFormOpen(false);
      setEditingTarget(null);
      setConfirmDeleteId(null);
      setFormError(null);
      setBrowseHint(null);
    }
  }, [isOpen]);

  const filteredLinks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return links;
    return links.filter((item) =>
      `${item.title} ${item.linkPath} ${item.category} ${item.notes} ${item.createdByName}`
        .toLowerCase()
        .includes(q)
    );
  }, [links, searchQuery]);

  const recruitmentMemberOptions = useMemo(() => {
    // Primary authoritative source: Department Directory filtered to Recruitment ("Recruitment Directory")
    const directoryRecruitmentNames = departmentDirectory
      .filter((entry) => isRecruitmentDepartment(entry.department))
      .map((entry) => entry.name);

    const liveHrNames = [...masterHrEmployees, ...masterHrTempIds]
      .filter((emp) => isRecruitmentDepartment(emp.department))
      .map((emp) => emp.name);

    const activeList =
      directoryRecruitmentNames.length > 0
        ? directoryRecruitmentNames
        : liveHrNames.length > 0
          ? liveHrNames
          : fetchedHrRecruitmentNames.length > 0
            ? fetchedHrRecruitmentNames
            : RECRUITMENT_DEPARTMENT_MEMBERS;

    return mergeUniqueDropdownOptions(activeList).sort((a, b) => a.localeCompare(b));
  }, [departmentDirectory, masterHrEmployees, masterHrTempIds, fetchedHrRecruitmentNames]);

  if (!isOpen) return null;

  function isLinkCreator(item: SharedLinkRecord): boolean {
    if (item.ownerKey && item.ownerKey === ownerKey) return true;
    if (firebaseUser?.uid && item.createdBy === firebaseUser.uid) return true;
    return false;
  }

  function openAddForm() {
    setEditingTarget(null);
    setTitle('');
    setLinkPath('');
    setCategory('');
    setNotes('');
    let defaultMember = '';
    if (typeof window !== 'undefined') {
      try {
        const stored = window.localStorage.getItem(SHARED_ADDED_BY_STORAGE_KEY) || '';
        const matched = recruitmentMemberOptions.find(
          (m) => m.toLowerCase() === stored.trim().toLowerCase()
        );
        if (matched) defaultMember = matched;
      } catch {
        // Ignore storage access errors
      }
    }
    if (!defaultMember && firebaseUser?.email && profile?.displayName) {
      const matchedProfile = recruitmentMemberOptions.find(
        (m) => m.toLowerCase() === profile.displayName.trim().toLowerCase()
      );
      if (matchedProfile) defaultMember = matchedProfile;
    }
    setAddedByName(defaultMember);
    setFormError(null);
    setBrowseHint(null);
    setFormOpen(true);
  }

  function openEditForm(item: SharedLinkRecord) {
    if (!isLinkCreator(item)) return;
    setEditingTarget(item);
    setTitle(item.title);
    setLinkPath(item.linkPath);
    setCategory(item.category);
    setNotes(item.notes);
    setAddedByName(item.createdByName || profile?.displayName || '');
    setFormError(null);
    setBrowseHint(null);
    setFormOpen(true);
  }

  function applyPickedFolder(folderName: string, nativeFullPath?: string | null) {
    if (folderName && !title.trim()) {
      setTitle(folderName);
    }

    if (nativeFullPath) {
      setLinkPath(nativeFullPath);
      setBrowseHint(`Folder path placed: ${nativeFullPath}`);
      return;
    }

    const baseFolder = getRememberedBaseFolder(linkPath, links);
    if (baseFolder && folderName) {
      const baseSegments = baseFolder.split(/[\\/]+/).filter(Boolean);
      const lastSeg = baseSegments[baseSegments.length - 1] || '';
      const resolvedPath =
        lastSeg.toLowerCase() === folderName.toLowerCase()
          ? baseFolder
          : `${baseFolder.replace(/[\\/]+$/, '')}\\${folderName}`;
      setLinkPath(resolvedPath);
      setBrowseHint(
        `Placed "${resolvedPath}" using your saved shared folder location. Verify it matches Windows Explorer before saving.`
      );
      return;
    }

    setBrowseHint(
      folderName
        ? `Selected "${folderName}". For your very first network link, browsers hide the server prefix (e.g. \\\\KSA-VFS-01\\Recruitment OOK) — paste the full address from Windows Explorer (Ctrl+L → Ctrl+C) once, and future folders will auto-fill automatically.`
        : 'Browsers hide network server prefixes for security. Copy the path from Windows Explorer (Ctrl+L → Ctrl+C) or paste a SharePoint https:// link below.'
    );
    linkPathInputRef.current?.focus();
  }

  async function handleBrowseButtonClick() {
    type DirectoryPickerWindow = Window & {
      showDirectoryPicker?: () => Promise<{ name: string }>;
    };
    const win = window as DirectoryPickerWindow;
    const canUseDirectoryPicker =
      typeof window !== 'undefined' &&
      window.self === window.top &&
      typeof win.showDirectoryPicker === 'function';

    if (canUseDirectoryPicker && win.showDirectoryPicker) {
      try {
        const handle = await win.showDirectoryPicker();
        if (handle?.name) {
          applyPickedFolder(handle.name);
        }
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        // Fall through to input[webkitdirectory]
      }
    }
    folderPickerRef.current?.click();
  }

  function handleBrowseFolderPick(e: ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const first = files[0] as File & { webkitRelativePath?: string; path?: string };
    const rel = first.webkitRelativePath || '';
    const folderName = rel.split('/')[0]?.trim() || '';

    let nativeFullPath: string | null = null;
    if (typeof first.path === 'string' && first.path.trim()) {
      const normalizedNative = first.path.replace(/\//g, '\\');
      const relBackslash = rel.replace(/\//g, '\\');
      const relWithoutRoot = relBackslash.includes('\\')
        ? relBackslash.slice(relBackslash.indexOf('\\'))
        : '';
      if (relWithoutRoot && normalizedNative.endsWith(relWithoutRoot)) {
        nativeFullPath = normalizedNative.slice(0, normalizedNative.length - relWithoutRoot.length);
      }
    }

    applyPickedFolder(folderName, nativeFullPath);
    e.target.value = '';
  }

  async function handlePasteFromClipboard() {
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
        linkPathInputRef.current?.focus();
        setBrowseHint('Click inside the field above and press Ctrl+V to paste the path.');
        return;
      }
      const raw = await navigator.clipboard.readText();
      const cleaned = cleanPastedPath(raw);
      if (!cleaned) {
        setBrowseHint('Clipboard is empty. Copy the folder address from Windows Explorer (Ctrl+L → Ctrl+C) first.');
        return;
      }
      setLinkPath(cleaned);
      if (!title.trim()) {
        const inferred = extractFolderTitleFromPath(cleaned);
        if (inferred) setTitle(inferred);
      }
      setBrowseHint(`Pasted path "${cleaned}".`);
    } catch {
      linkPathInputRef.current?.focus();
      setBrowseHint('Browser blocked clipboard read — click the path box and press Ctrl+V.');
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!profile) return;
    if (editingTarget && !isLinkCreator(editingTarget)) {
      setFormError('Only the user who added this link can edit it.');
      return;
    }
    const normalizedPath = cleanPastedPath(linkPath);
    setFormError(null);
    setSaving(true);
    try {
      await saveSharedLink(
        profile,
        {
          title,
          linkPath: normalizedPath,
          category,
          notes,
          createdByName: addedByName,
        },
        ownerKey,
        editingTarget
      );
      const savedBase = extractParentNetworkFolder(normalizedPath);
      if (typeof window !== 'undefined') {
        try {
          if (savedBase) {
            window.localStorage.setItem(SHARED_BASE_FOLDER_STORAGE_KEY, savedBase);
          }
          if (addedByName.trim()) {
            window.localStorage.setItem(SHARED_ADDED_BY_STORAGE_KEY, addedByName.trim());
          }
        } catch {
          // Ignore storage errors
        }
      }
      notify('success', editingTarget ? 'Shared link updated.' : 'Shared link saved for Recruitment team.');
      setFormOpen(false);
      setEditingTarget(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : formatFriendlyFirestoreError(err));
    } finally {
      setSaving(false);
    }
  }

  async function copyToClipboard(text: string): Promise<boolean> {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      return true;
    } catch {
      return false;
    }
  }

  async function handleCopyPath(item: SharedLinkRecord) {
    const ok = await copyToClipboard(item.linkPath);
    if (ok) {
      setCopiedId(item.id);
      setLastOpenedNetworkItem(item.linkType === 'network' ? item : null);
      notify(
        'success',
        item.linkType === 'network'
          ? `Copied "${item.linkPath}". Press Win+R (or Ctrl+L in Explorer), paste Ctrl+V, and press Enter.`
          : 'Web link copied to clipboard.'
      );
      setTimeout(() => {
        setCopiedId((prev) => (prev === item.id ? null : prev));
      }, 2500);
    } else {
      notify('error', 'Could not copy automatically. Please select and copy the path manually.');
    }
  }

  function handleDownloadRemoveReg() {
    downloadRemoveWindowsOpenerRegFile();
    notify(
      'success',
      'Downloaded Remove-Applus-Network-Folders.reg to clean up the old registry entry.'
    );
  }

  function handleOpenNetworkItem(item: SharedLinkRecord) {
    void copyToClipboard(item.linkPath).then((ok) => {
      if (ok) {
        setCopiedId(item.id);
        setLastOpenedNetworkItem(item);
        notify(
          'success',
          `Copied "${item.linkPath}". Press Win + R, paste Ctrl + V, and press Enter to open.`
        );
        setTimeout(() => {
          setCopiedId((prev) => (prev === item.id ? null : prev));
        }, 2500);
      }
    });
  }

  async function handleDelete(item: SharedLinkRecord) {
    if (!isLinkCreator(item)) return;
    setDeletingId(item.id);
    try {
      await deleteSharedLink(item.id);
      setConfirmDeleteId(null);
      notify('success', `Deleted "${item.title}".`);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1E1E22]/65 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shared-links-modal-title"
    >
      <div className="w-full max-w-3xl bg-white border border-[#E3E3E3] rounded-2xl shadow-2xl my-auto flex flex-col max-h-[90vh] overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-[#2C2C31] text-white flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#FF6900]/20 text-[#FF8C3B] flex items-center justify-center shrink-0">
              <FolderOpen className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 id="shared-links-modal-title" className="font-display text-base font-bold text-white truncate">
                Recruitment Shared Folders &amp; Quick Links
              </h2>
              <p className="text-[11px] text-zinc-300 truncate">
                All Recruitment team members can view and open links · Only the creator can edit or delete their link
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-zinc-300 hover:text-white hover:bg-white/10 rounded-lg cursor-pointer shrink-0"
            aria-label="Close Shared Folders"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="px-6 py-3.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search folder name, network path, SharePoint URL, or added by..."
              className="w-full pl-9 pr-8 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#FF6900]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#111111] cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {!formOpen && (
            <button
              type="button"
              onClick={openAddForm}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add New Link
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-4">
          {/* Add / Edit Form */}
          {formOpen && (
            <form
              onSubmit={handleSave}
              className="rounded-xl border border-[#FFD9BE] bg-[#FFFBF7] p-4 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-[#111111]">
                  {editingTarget ? 'Edit Saved Link' : 'Save New Shared Folder or Web Link'}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setFormOpen(false);
                    setEditingTarget(null);
                    setFormError(null);
                  }}
                  className="text-[11px] font-semibold text-[#64748B] hover:text-[#111111] cursor-pointer"
                >
                  Cancel
                </button>
              </div>

              {formError && (
                <div className="px-3 py-2 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs font-medium text-[#B91C1C]">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Folder / Link Title <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. 2. CR or Recruitment OOK"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Folder Group / Category
                  </label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="e.g. Recruitment OOK, SharePoint, Templates"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label className="text-[11px] font-semibold text-[#334155]">
                    Shared Folder Path or SharePoint URL <span className="text-[#DC2626]">*</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      ref={folderPickerRef}
                      type="file"
                      {...({ webkitdirectory: '' } as Record<string, string>)}
                      onChange={handleBrowseFolderPick}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => void handleBrowseButtonClick()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#C84D00] bg-white hover:bg-[#FFF4ED] border border-[#FFD9BE] rounded-md cursor-pointer"
                    >
                      <FolderSearch className="w-3.5 h-3.5" />
                      Browse Folder
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePasteFromClipboard()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#334155] bg-white hover:bg-[#F1F5F9] border border-[#CBD5E1] rounded-md cursor-pointer"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" />
                      Paste Path
                    </button>
                  </div>
                </div>
                <input
                  ref={linkPathInputRef}
                  type="text"
                  required
                  dir="ltr"
                  value={linkPath}
                  onChange={(e) => setLinkPath(e.target.value)}
                  onBlur={() => {
                    const cleaned = cleanPastedPath(linkPath);
                    if (cleaned !== linkPath) setLinkPath(cleaned);
                  }}
                  placeholder="\\KSA-VFS-01\Recruitment OOK\2. CR  or  https://..."
                  className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#FF6900]"
                />
                {browseHint ? (
                  <p className="mt-1.5 text-[11px] text-[#9A3412] bg-white border border-[#FED7AA] rounded-md px-2.5 py-1.5">
                    {browseHint}
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] text-[#64748B]">
                    Tip: Paste a Windows share path (in Explorer press <kbd className="px-1 py-0.5 bg-white border border-[#CBD5E1] rounded text-[10px]">Ctrl+L</kbd> then <kbd className="px-1 py-0.5 bg-white border border-[#CBD5E1] rounded text-[10px]">Ctrl+C</kbd>) or a SharePoint <code className="text-[10px]">https://</code> link for direct 1-click opening.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Added By <span className="text-[#DC2626]">*</span>
                  </label>
                  <SmartDroplistControl
                    required
                    allowCustom={false}
                    value={addedByName}
                    options={recruitmentMemberOptions}
                    placeholder="Select Recruitment team member..."
                    onChange={setAddedByName}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Notes (Optional)
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Candidate Resumes & Critical Roles folder"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setFormOpen(false);
                    setEditingTarget(null);
                  }}
                  className="px-3.5 py-2 text-xs font-semibold text-[#475569] bg-white border border-[#CBD5E1] hover:bg-[#F8FAFC] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  {editingTarget ? 'Save Changes' : 'Save Link'}
                </button>
              </div>
            </form>
          )}

          {/* Network Folder Access Info Bar */}
          {links.some((l) => l.linkType === 'network') && (
            <div className="rounded-xl border border-[#FFD9BE] bg-[#FFFBF7] px-4 py-2.5 text-xs text-[#7C2D12] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Monitor className="w-4 h-4 shrink-0" />
                <span className="font-medium">
                  Click <strong>Open</strong> on any network path to copy it — press{' '}
                  <kbd className="px-1 py-0.5 bg-white border border-[#FDBA74] rounded text-[10px] font-bold">Win + R</kbd> →{' '}
                  <kbd className="px-1 py-0.5 bg-white border border-[#FDBA74] rounded text-[10px] font-bold">Ctrl + V</kbd> → <strong>Enter</strong> to open in Explorer (web links open directly).
                </span>
              </div>
              <button
                type="button"
                onClick={handleDownloadRemoveReg}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-white hover:bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] rounded-md cursor-pointer shrink-0"
                title="Optional cleanup .reg to remove any older protocol registry entry"
              >
                <Download className="w-3.5 h-3.5" />
                Remove Old .reg
              </button>
            </div>
          )}

          {/* Windows Explorer fallback notice when opening UNC path */}
          {lastOpenedNetworkItem && (
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-xs text-[#334155] flex items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div>
                  <strong>Folder ready:</strong>{' '}
                  <code className="font-mono text-[11px] break-all">{lastOpenedNetworkItem.linkPath}</code>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#64748B]">
                  <span>
                    Copied to clipboard — quick fallback: <kbd className="px-1.5 py-0.5 bg-white border border-[#CBD5E1] rounded text-[10px] font-bold">Win + R</kbd> → <kbd className="px-1.5 py-0.5 bg-white border border-[#CBD5E1] rounded text-[10px] font-bold">Ctrl + V</kbd> → <strong>Enter</strong>.
                  </span>
                  {getSafeOpenHref(lastOpenedNetworkItem) && (
                    <a
                      href={getSafeOpenHref(lastOpenedNetworkItem) || undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#C84D00] font-semibold hover:underline"
                    >
                      Try browser file:// tab
                    </a>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLastOpenedNetworkItem(null)}
                className="p-1 text-[#64748B] hover:text-[#111111] cursor-pointer shrink-0"
                aria-label="Dismiss tip"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Links List */}
          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#64748B]">
              <Loader2 className="w-4 h-4 animate-spin text-[#FF6900]" />
              Loading shared folders &amp; links...
            </div>
          ) : filteredLinks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-8 text-center space-y-2.5">
              <FolderOpen className="w-8 h-8 text-[#94A3B8] mx-auto" />
              <p className="text-xs font-semibold text-[#334155]">
                {searchQuery.trim()
                  ? `No saved links match "${searchQuery}".`
                  : 'No shared folder links saved yet.'}
              </p>
              <p className="text-[11px] text-[#64748B] max-w-md mx-auto">
                Save frequently used network folders like <code className="font-mono">\\KSA-VFS-01\Recruitment OOK\2. CR</code> or SharePoint links so everyone in Recruitment can access them quickly.
              </p>
              {!formOpen && !searchQuery.trim() && (
                <button
                  type="button"
                  onClick={openAddForm}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer mt-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add First Shared Link
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-xl overflow-hidden bg-white">
              {filteredLinks.map((item) => {
                const isCreator = isLinkCreator(item);
                const webUrl = item.linkType === 'web' ? getSafeWebUrl(item.linkPath) : null;
                const fallbackFileHref = !webUrl ? getSafeOpenHref(item) : null;
                const isCopied = copiedId === item.id;
                const isConfirmDelete = confirmDeleteId === item.id;

                return (
                  <div
                    key={item.id}
                    className="p-3.5 sm:p-4 hover:bg-[#FAFAFA] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div
                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                          webUrl
                            ? 'bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]'
                            : 'bg-[#FFF4ED] text-[#C84D00] border border-[#FFD9BE]'
                        }`}
                      >
                        {webUrl ? <Globe className="w-4 h-4" /> : <FolderOpen className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-xs font-bold text-[#111111]">
                            {item.title}
                          </span>
                          {item.category && (
                            <span className="px-2 py-0.5 text-[10px] font-semibold bg-[#F1F5F9] text-[#475569] border border-[#E2E8F0] rounded">
                              {item.category}
                            </span>
                          )}
                          <span className="text-[10px] text-[#64748B]">
                            Added by <strong className="text-[#334155]">{item.createdByName || 'Recruitment'}</strong>
                            {isCreator ? ' (You)' : ''}
                          </span>
                        </div>

                        {webUrl ? (
                          <a
                            href={webUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            dir="ltr"
                            className="inline-flex items-center gap-1.5 text-[11px] font-mono font-medium text-[#1D4ED8] hover:underline bg-[#EFF6FF] border border-[#BFDBFE] rounded px-2 py-1 break-all"
                          >
                            <Link2 className="w-3 h-3 shrink-0" />
                            <span>{item.linkPath}</span>
                          </a>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleOpenNetworkItem(item)}
                            dir="ltr"
                            className="inline-flex items-center gap-1.5 text-left text-[11px] font-mono font-medium text-[#C84D00] hover:text-[#9A3412] hover:underline bg-[#FFFBF7] border border-[#FFD9BE] rounded px-2 py-1 break-all cursor-pointer"
                          >
                            <Link2 className="w-3 h-3 shrink-0" />
                            <span>{item.linkPath}</span>
                          </button>
                        )}

                        {item.notes && (
                          <p className="text-[11px] text-[#64748B]">{item.notes}</p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {webUrl ? (
                        <a
                          href={webUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg"
                          title="Open web link in new tab"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open
                        </a>
                      ) : fallbackFileHref ? (
                        <button
                          type="button"
                          onClick={() => handleOpenNetworkItem(item)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
                          title="Copy folder path to open in Explorer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          Copy & Open
                        </button>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => void handleCopyPath(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#334155] bg-white hover:bg-[#F1F5F9] border border-[#CBD5E1] rounded-lg cursor-pointer"
                        title="Copy path or URL"
                      >
                        {isCopied ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
                        {isCopied ? 'Copied' : 'Copy'}
                      </button>

                      {isCreator && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditForm(item)}
                            className="p-1.5 text-[#475569] hover:text-[#111111] hover:bg-[#F1F5F9] border border-[#E2E8F0] rounded-lg cursor-pointer"
                            title="Edit link"
                            aria-label={`Edit ${item.title}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>

                          {isConfirmDelete ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingId === item.id}
                                onClick={() => void handleDelete(item)}
                                className="px-2 py-1 text-[11px] font-bold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-md cursor-pointer disabled:opacity-60"
                              >
                                {deletingId === item.id ? 'Deleting...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 text-[11px] font-semibold text-[#475569] bg-white border border-[#CBD5E1] rounded-md cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              className="p-1.5 text-[#DC2626] hover:bg-[#FEF2F2] border border-[#FECACA] rounded-lg cursor-pointer"
                              title="Delete link"
                              aria-label={`Delete ${item.title}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
