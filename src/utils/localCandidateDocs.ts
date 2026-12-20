import {
  UNDERPROCESS_CANDIDATE_SUBFOLDERS,
  type CandidateFolderStage,
  sanitizeFolderSegment,
  sanitizeLocalFileName,
} from './candidateFolder';

export interface StoredCandidateDoc {
  id: string;
  cvTrackerId: string;
  fileName: string;
  mimeType: string;
  size: number;
  role: 'resume' | 'document';
  savedLocation: string;
  addedAt: string;
  blob: Blob;
}

export interface CandidateDocSummary {
  hasResume: boolean;
  resumeName?: string;
  totalCount: number;
  docCount: number;
}

export interface LocalDirEntryLike {
  kind: 'file' | 'directory';
  name: string;
  getFile?: () => Promise<File>;
  getDirectoryHandle?: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<LocalDirHandleLike>;
  getFileHandle?: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<{
    createWritable: () => Promise<{
      write: (data: Blob) => Promise<void>;
      close: () => Promise<void>;
    }>;
    getFile?: () => Promise<File>;
  }>;
  values?: () => AsyncIterable<LocalDirEntryLike>;
  removeEntry?: (name: string, options?: { recursive?: boolean }) => Promise<void>;
}

export interface LocalDirHandleLike {
  name: string;
  queryPermission?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  getDirectoryHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<LocalDirHandleLike>;
  getFileHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<{
    createWritable: () => Promise<{
      write: (data: Blob) => Promise<void>;
      close: () => Promise<void>;
    }>;
    getFile?: () => Promise<File>;
  }>;
  values?: () => AsyncIterable<LocalDirEntryLike>;
  removeEntry?: (name: string, options?: { recursive?: boolean }) => Promise<void>;
}

const DB_NAME = 'applus_candidate_vault_v1';
const DB_VERSION = 1;
const STORE_FILES = 'candidate_files';
const STORE_SETTINGS = 'settings';
const BASE_DIR_KEY = 'local_base_dir_handle';
const CV_PIPELINE_DIR_KEY = 'cv_pipeline_base_dir_handle';
const JOINED_DIR_KEY = 'joined_base_dir_handle';
const REJECTED_DIR_KEY = 'rejected_base_dir_handle';
const RECRUITMENT_OOK_ROOT_KEY = 'recruitment_ook_root_dir_handle';

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Local IndexedDB storage is not available in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        const store = db.createObjectStore(STORE_FILES, { keyPath: 'id' });
        store.createIndex('by_candidate', 'cvTrackerId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open local candidate file store.'));
  });
}

export async function getCandidateLocalFiles(cvTrackerId: string): Promise<StoredCandidateDoc[]> {
  if (!cvTrackerId) return [];
  try {
    const db = await openVaultDb();
    return await new Promise<StoredCandidateDoc[]>((resolve, reject) => {
      const tx = db.transaction(STORE_FILES, 'readonly');
      const index = tx.objectStore(STORE_FILES).index('by_candidate');
      const req = index.getAll(cvTrackerId);
      req.onsuccess = () => {
        const items = (req.result || []) as StoredCandidateDoc[];
        items.sort((a, b) => {
          if (a.role !== b.role) return a.role === 'resume' ? -1 : 1;
          return (b.addedAt || '').localeCompare(a.addedAt || '');
        });
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function replaceCandidateLocalFiles(
  cvTrackerId: string,
  docs: Array<{ id: string; file: File; role: 'resume' | 'document'; savedLocation?: string }>
): Promise<void> {
  if (!cvTrackerId) return;
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, 'readwrite');
    const store = tx.objectStore(STORE_FILES);
    const index = store.index('by_candidate');
    const existingReq = index.getAllKeys(cvTrackerId);

    existingReq.onsuccess = () => {
      const keys = existingReq.result || [];
      for (const k of keys) {
        store.delete(k);
      }
      const now = new Date().toISOString();
      for (const docItem of docs) {
        const entry: StoredCandidateDoc = {
          id: docItem.id || `${cvTrackerId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          cvTrackerId,
          fileName: docItem.file.name,
          mimeType: docItem.file.type || '',
          size: docItem.file.size,
          role: docItem.role,
          savedLocation: docItem.savedLocation || '',
          addedAt: now,
          blob: docItem.file,
        };
        store.put(entry);
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function addOrReplaceResumeLocalFile(
  cvTrackerId: string,
  file: File,
  savedLocation = ''
): Promise<StoredCandidateDoc> {
  const existing = await getCandidateLocalFiles(cvTrackerId);
  const nextDocs: Array<{
    id: string;
    file: File;
    role: 'resume' | 'document';
    savedLocation?: string;
  }> = existing
    .filter((d) => !(d.fileName === file.name && d.size === file.size))
    .map((d) => ({
      id: d.id,
      file:
        d.blob instanceof File
          ? d.blob
          : new File([d.blob], d.fileName, { type: d.mimeType || 'application/octet-stream' }),
      role: 'document' as const,
      savedLocation: d.savedLocation,
    }));

  const newId = `${cvTrackerId}_resume_${Date.now()}`;
  nextDocs.unshift({
    id: newId,
    file,
    role: 'resume',
    savedLocation,
  });

  await replaceCandidateLocalFiles(cvTrackerId, nextDocs);
  return {
    id: newId,
    cvTrackerId,
    fileName: file.name,
    mimeType: file.type || '',
    size: file.size,
    role: 'resume',
    savedLocation,
    addedAt: new Date().toISOString(),
    blob: file,
  };
}

export async function appendCandidateLocalDocuments(
  cvTrackerId: string,
  files: File[]
): Promise<StoredCandidateDoc[]> {
  if (!cvTrackerId || files.length === 0) return [];
  const existing = await getCandidateLocalFiles(cvTrackerId);
  const merged = existing.map((d) => ({
    id: d.id,
    file:
      d.blob instanceof File
        ? d.blob
        : new File([d.blob], d.fileName, { type: d.mimeType || 'application/octet-stream' }),
    role: d.role,
    savedLocation: d.savedLocation,
  }));

  for (const f of files) {
    const idx = merged.findIndex((m) => m.file.name === f.name && m.file.size === f.size);
    if (idx >= 0) {
      merged[idx] = { ...merged[idx], file: f };
    } else {
      merged.push({
        id: `${cvTrackerId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        file: f,
        role: 'document',
        savedLocation: '',
      });
    }
  }

  await replaceCandidateLocalFiles(cvTrackerId, merged);
  return getCandidateLocalFiles(cvTrackerId);
}

export async function setCandidateDocAsResume(
  cvTrackerId: string,
  docId: string
): Promise<StoredCandidateDoc[]> {
  const existing = await getCandidateLocalFiles(cvTrackerId);
  const updated = existing.map((d) => ({
    id: d.id,
    file:
      d.blob instanceof File
        ? d.blob
        : new File([d.blob], d.fileName, { type: d.mimeType || 'application/octet-stream' }),
    role: (d.id === docId ? 'resume' : 'document') as 'resume' | 'document',
    savedLocation: d.savedLocation,
  }));
  await replaceCandidateLocalFiles(cvTrackerId, updated);
  return getCandidateLocalFiles(cvTrackerId);
}

export async function deleteSingleCandidateLocalDoc(docId: string): Promise<void> {
  if (!docId) return;
  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, 'readwrite');
    tx.objectStore(STORE_FILES).delete(docId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteCandidateLocalFiles(cvTrackerId: string): Promise<void> {
  if (!cvTrackerId) return;
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_FILES, 'readwrite');
      const store = tx.objectStore(STORE_FILES);
      const req = store.index('by_candidate').getAllKeys(cvTrackerId);
      req.onsuccess = () => {
        for (const k of req.result || []) {
          store.delete(k);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore cleanup errors if IndexedDB is unavailable
  }
}

export async function getCandidateDocSummaryMap(): Promise<Record<string, CandidateDocSummary>> {
  try {
    const db = await openVaultDb();
    return await new Promise<Record<string, CandidateDocSummary>>((resolve, reject) => {
      const tx = db.transaction(STORE_FILES, 'readonly');
      const req = tx.objectStore(STORE_FILES).getAll();
      req.onsuccess = () => {
        const items = (req.result || []) as StoredCandidateDoc[];
        const map: Record<string, CandidateDocSummary> = {};
        for (const item of items) {
          const cur = map[item.cvTrackerId] || {
            hasResume: false,
            totalCount: 0,
            docCount: 0,
          };
          cur.totalCount += 1;
          if (item.role === 'resume') {
            cur.hasResume = true;
            cur.resumeName = item.fileName;
          } else {
            cur.docCount += 1;
          }
          map[item.cvTrackerId] = cur;
        }
        resolve(map);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return {};
  }
}

async function saveHandleSetting(key: string, handle: LocalDirHandleLike | null): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SETTINGS, 'readwrite');
      const store = tx.objectStore(STORE_SETTINGS);
      if (handle) {
        store.put({ key, value: handle });
      } else {
        store.delete(key);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore when FileSystemHandle cannot be serialized
  }
}

async function loadHandleSetting(key: string): Promise<LocalDirHandleLike | null> {
  try {
    const db = await openVaultDb();
    return await new Promise<LocalDirHandleLike | null>((resolve, reject) => {
      const tx = db.transaction(STORE_SETTINGS, 'readonly');
      const req = tx.objectStore(STORE_SETTINGS).get(key);
      req.onsuccess = () => {
        const record = req.result as { key: string; value?: LocalDirHandleLike } | undefined;
        resolve(record?.value ?? null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export function saveLocalBaseDirHandle(handle: LocalDirHandleLike | null): Promise<void> {
  return saveHandleSetting(BASE_DIR_KEY, handle);
}

export function loadLocalBaseDirHandle(): Promise<LocalDirHandleLike | null> {
  return loadHandleSetting(BASE_DIR_KEY);
}

export function saveCVPipelineBaseDirHandle(handle: LocalDirHandleLike | null): Promise<void> {
  return saveHandleSetting(CV_PIPELINE_DIR_KEY, handle);
}

export function loadCVPipelineBaseDirHandle(): Promise<LocalDirHandleLike | null> {
  return loadHandleSetting(CV_PIPELINE_DIR_KEY);
}

export function saveJoinedBaseDirHandle(handle: LocalDirHandleLike | null): Promise<void> {
  return saveHandleSetting(JOINED_DIR_KEY, handle);
}

export function loadJoinedBaseDirHandle(): Promise<LocalDirHandleLike | null> {
  return loadHandleSetting(JOINED_DIR_KEY);
}

export function saveRejectedBaseDirHandle(handle: LocalDirHandleLike | null): Promise<void> {
  return saveHandleSetting(REJECTED_DIR_KEY, handle);
}

export function loadRejectedBaseDirHandle(): Promise<LocalDirHandleLike | null> {
  return loadHandleSetting(REJECTED_DIR_KEY);
}

export function saveRecruitmentOOKRootDirHandle(handle: LocalDirHandleLike | null): Promise<void> {
  return saveHandleSetting(RECRUITMENT_OOK_ROOT_KEY, handle);
}

export function loadRecruitmentOOKRootDirHandle(): Promise<LocalDirHandleLike | null> {
  return loadHandleSetting(RECRUITMENT_OOK_ROOT_KEY);
}

export async function ensureDirPermission(
  handle: LocalDirHandleLike | null,
  mode: 'read' | 'readwrite' = 'readwrite',
  requestIfNeeded = true
): Promise<boolean> {
  if (!handle) return false;
  if (typeof handle.queryPermission !== 'function') return true;
  try {
    let perm = await handle.queryPermission({ mode });
    if (perm !== 'granted' && requestIfNeeded && typeof handle.requestPermission === 'function') {
      perm = await handle.requestPermission({ mode });
    }
    return perm === 'granted';
  } catch {
    return false;
  }
}

export function isEmbeddedInIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function isCrossOriginPickerError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /cross[\s-]*origin|sub[\s-]*frames?|not allowed to show a file picker/i.test(msg);
}

export function triggerBrowserFileDownload(file: Blob, fileName: string): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = sanitizeLocalFileName(fileName);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function copyCandidateLocalFiles(
  sourceCandidateId: string,
  targetCandidateId: string,
  savedLocationOverride?: string
): Promise<number> {
  if (!sourceCandidateId || !targetCandidateId || sourceCandidateId === targetCandidateId) {
    return 0;
  }
  const sourceDocs = await getCandidateLocalFiles(sourceCandidateId);
  if (sourceDocs.length === 0) return 0;

  const existingTargetDocs = await getCandidateLocalFiles(targetCandidateId);
  const existingKeys = new Set(existingTargetDocs.map((d) => `${d.fileName}::${d.size}`));
  const combined: Array<{ id: string; file: File; role: 'resume' | 'document'; savedLocation?: string }> =
    existingTargetDocs.map((d) => ({
      id: d.id,
      file: storedDocToFile(d),
      role: d.role,
      savedLocation: d.savedLocation,
    }));

  let added = 0;
  for (const src of sourceDocs) {
    const key = `${src.fileName}::${src.size}`;
    if (existingKeys.has(key)) continue;
    combined.push({
      id: `${targetCandidateId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      file: storedDocToFile(src),
      role: src.role,
      savedLocation: savedLocationOverride ?? src.savedLocation,
    });
    existingKeys.add(key);
    added += 1;
  }

  if (added > 0) {
    await replaceCandidateLocalFiles(targetCandidateId, combined);
  }
  return added;
}

async function resolveExistingCandidateDir(
  baseHandle: LocalDirHandleLike,
  department: string,
  candidateName: string
): Promise<LocalDirHandleLike | null> {
  const deptSeg = sanitizeFolderSegment(department || '');
  const candSeg = sanitizeFolderSegment(candidateName || '');
  let targetDir: LocalDirHandleLike = baseHandle;

  if (candSeg && baseHandle.name.toLowerCase() !== candSeg.toLowerCase()) {
    let found = false;
    if (deptSeg && baseHandle.name.toLowerCase() !== deptSeg.toLowerCase()) {
      try {
        const deptDir = await baseHandle.getDirectoryHandle(deptSeg, { create: false });
        targetDir = await deptDir.getDirectoryHandle(candSeg, { create: false });
        found = true;
      } catch {
        // Fallback: try <Candidate> directly under baseHandle
      }
    }
    if (!found) {
      try {
        targetDir = await baseHandle.getDirectoryHandle(candSeg, { create: false });
        found = true;
      } catch {
        return null;
      }
    }
  }
  return targetDir;
}

export async function readCandidateFilesFromLocalDir(
  baseHandle: LocalDirHandleLike,
  department: string,
  candidateName: string
): Promise<File[]> {
  const structured = await readStructuredCandidateFilesFromLocalDir(
    baseHandle,
    department,
    candidateName
  );
  return structured.map((item) => item.file);
}

export async function readStructuredCandidateFilesFromLocalDir(
  baseHandle: LocalDirHandleLike,
  department: string,
  candidateName: string
): Promise<Array<{ file: File; role: 'resume' | 'document' }>> {
  if (!baseHandle) return [];
  if (typeof baseHandle.queryPermission === 'function') {
    let perm = await baseHandle.queryPermission({ mode: 'read' });
    if (perm !== 'granted' && typeof baseHandle.requestPermission === 'function') {
      perm = await baseHandle.requestPermission({ mode: 'read' });
    }
    if (perm !== 'granted') return [];
  }

  const targetDir = await resolveExistingCandidateDir(baseHandle, department, candidateName);
  if (!targetDir || typeof targetDir.values !== 'function') return [];

  const collected: Array<{ file: File; role: 'resume' | 'document' }> = [];
  for await (const entry of targetDir.values()) {
    if (entry.kind === 'file' && typeof entry.getFile === 'function') {
      try {
        collected.push({ file: await entry.getFile(), role: 'resume' });
      } catch {
        // Skip unreadable entry
      }
    }
  }

  try {
    const docsDir = await targetDir.getDirectoryHandle('Documents', { create: false });
    if (typeof docsDir.values === 'function') {
      for await (const entry of docsDir.values()) {
        if (entry.kind === 'file' && typeof entry.getFile === 'function') {
          try {
            collected.push({ file: await entry.getFile(), role: 'document' });
          } catch {
            // Skip unreadable entry
          }
        }
      }
    }
  } catch {
    // Documents subfolder may not exist yet
  }

  return collected;
}

export async function writeCVPipelineDocsToLocalDir(params: {
  baseHandle: LocalDirHandleLike;
  department: string;
  candidateName: string;
  organizeSubfolders: boolean;
  docs: Array<{ file: File; role: 'resume' | 'document' }>;
}): Promise<{ folderLabel: string; documentsLabel: string; resumeCount: number; docCount: number }> {
  const { baseHandle, department, candidateName, organizeSubfolders, docs } = params;

  let targetHandle: LocalDirHandleLike = baseHandle;
  const pathSegments: string[] = [baseHandle.name];

  // Resolve to "...\CV Pipeline" regardless of whether user picked ApplusGlobal, Recruitment Team - Documents, or CV Pipeline
  const lowerBaseName = baseHandle.name.trim().toLowerCase();
  const isSharePointDocsRoot =
    lowerBaseName === 'recruitment team - documents' ||
    lowerBaseName === 'recruitment team - documentos compartidos' ||
    lowerBaseName === 'documentos compartidos';
  if (lowerBaseName === 'applusglobal') {
    try {
      targetHandle = await targetHandle.getDirectoryHandle('Recruitment Team - Documents', {
        create: false,
      });
      pathSegments.push('Recruitment Team - Documents');
    } catch {
      targetHandle = await targetHandle.getDirectoryHandle('Recruitment Team - Documentos compartidos', {
        create: false,
      });
      pathSegments.push('Recruitment Team - Documentos compartidos');
    }
    targetHandle = await targetHandle.getDirectoryHandle('CV Pipeline', { create: true });
    pathSegments.push('CV Pipeline');
  } else if (isSharePointDocsRoot) {
    targetHandle = await targetHandle.getDirectoryHandle('CV Pipeline', { create: true });
    pathSegments.push('CV Pipeline');
  }

  if (organizeSubfolders) {
    const deptSeg = sanitizeFolderSegment(department || '');
    const candSeg = sanitizeFolderSegment(candidateName || '');

    // If department folder is not available inside CV Pipeline, create it; otherwise open existing
    if (deptSeg && targetHandle.name.toLowerCase() !== deptSeg.toLowerCase()) {
      try {
        targetHandle = await targetHandle.getDirectoryHandle(deptSeg, { create: false });
      } catch {
        targetHandle = await targetHandle.getDirectoryHandle(deptSeg, { create: true });
      }
      pathSegments.push(deptSeg);
    }

    // Create/open <Candidate Name> folder inside Department (or baseHandle if no dept)
    if (candSeg && targetHandle.name.toLowerCase() !== candSeg.toLowerCase()) {
      try {
        targetHandle = await targetHandle.getDirectoryHandle(candSeg, { create: false });
      } catch {
        targetHandle = await targetHandle.getDirectoryHandle(candSeg, { create: true });
      }
      pathSegments.push(candSeg);
    }
  }

  // Always ensure a "Documents" folder exists inside the candidate folder
  const documentsHandle = await targetHandle.getDirectoryHandle('Documents', { create: true });
  const folderLabel = pathSegments.join('\\');
  const documentsLabel = `${folderLabel}\\Documents`;

  let resumeCount = 0;
  let docCount = 0;

  for (const docItem of docs) {
    const safeFileName = sanitizeLocalFileName(docItem.file.name);
    const destHandle = docItem.role === 'document' ? documentsHandle : targetHandle;
    const fileHandle = await destHandle.getFileHandle(safeFileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(docItem.file);
    await writable.close();
    if (docItem.role === 'document') {
      docCount += 1;
    } else {
      resumeCount += 1;
    }
  }

  return { folderLabel, documentsLabel, resumeCount, docCount };
}

export async function resolveStageDirFromHandle(
  baseHandle: LocalDirHandleLike,
  stage: CandidateFolderStage,
  createMissingStageFolders = false
): Promise<LocalDirHandleLike | null> {
  const lowerName = baseHandle.name.trim().toLowerCase();
  const stageFolderName =
    stage === 'cv_pipeline'
      ? 'CV Pipeline'
      : stage === 'underprocess'
        ? '4. Mobilization'
        : stage === 'newly_joined'
          ? '5. Joined Candidates'
          : '6. Rejected Candidates';

  if (lowerName === stageFolderName.toLowerCase()) {
    return baseHandle;
  }

  try {
    if (lowerName === 'applusglobal') {
      if (stage !== 'cv_pipeline') return null;
      const docsDir = await baseHandle.getDirectoryHandle('Recruitment Team - Documents', {
        create: createMissingStageFolders,
      });
      return await docsDir.getDirectoryHandle('CV Pipeline', {
        create: createMissingStageFolders,
      });
    }

    if (
      lowerName === 'recruitment team - documents' ||
      lowerName === 'recruitment team - documentos compartidos' ||
      lowerName === 'documentos compartidos'
    ) {
      if (stage !== 'cv_pipeline') return null;
      return await baseHandle.getDirectoryHandle('CV Pipeline', {
        create: createMissingStageFolders,
      });
    }

    if (lowerName === '16. hr file - new hire') {
      if (stage === 'cv_pipeline') return null;
      return await baseHandle.getDirectoryHandle(stageFolderName, {
        create: createMissingStageFolders,
      });
    }

    if (lowerName === 'recruitment ook') {
      if (stage === 'cv_pipeline') {
        return null;
      }
      const hrNewHire = await baseHandle.getDirectoryHandle('16. HR File - New hire', {
        create: createMissingStageFolders,
      });
      return await hrNewHire.getDirectoryHandle(stageFolderName, {
        create: createMissingStageFolders,
      });
    }
  } catch {
    return null;
  }

  // User picked a direct stage folder (possibly custom named on their PC)
  return baseHandle;
}

export async function resolveConnectedStageBaseHandle(
  stage: CandidateFolderStage,
  createMissingStageFolders = false
): Promise<LocalDirHandleLike | null> {
  const rootHandle = await loadRecruitmentOOKRootDirHandle();
  if (rootHandle) {
    const resolved = await resolveStageDirFromHandle(rootHandle, stage, createMissingStageFolders);
    if (resolved) return resolved;
  }

  const directLoader =
    stage === 'cv_pipeline'
      ? loadCVPipelineBaseDirHandle
      : stage === 'underprocess'
        ? loadLocalBaseDirHandle
        : stage === 'newly_joined'
          ? loadJoinedBaseDirHandle
          : loadRejectedBaseDirHandle;

  const direct = await directLoader();
  if (!direct) return null;
  return resolveStageDirFromHandle(direct, stage, createMissingStageFolders);
}

async function copyDirectoryContentsRecursive(
  sourceDir: LocalDirHandleLike,
  destDir: LocalDirHandleLike
): Promise<number> {
  if (typeof sourceDir.values !== 'function') return 0;
  let copiedCount = 0;

  for await (const entry of sourceDir.values()) {
    if (entry.kind === 'file' && typeof entry.getFile === 'function') {
      const file = await entry.getFile();
      const targetFileHandle = await destDir.getFileHandle(sanitizeLocalFileName(entry.name), {
        create: true,
      });
      const writable = await targetFileHandle.createWritable();
      await writable.write(file);
      await writable.close();
      copiedCount += 1;
    } else if (entry.kind === 'directory') {
      const childSource =
        typeof entry.values === 'function'
          ? (entry as unknown as LocalDirHandleLike)
          : await sourceDir.getDirectoryHandle(entry.name, { create: false });
      const childDest = await destDir.getDirectoryHandle(entry.name, { create: true });
      copiedCount += await copyDirectoryContentsRecursive(childSource, childDest);
    }
  }

  return copiedCount;
}

async function resolveOrCreateCandidateDir(
  baseHandle: LocalDirHandleLike,
  department: string,
  candidateName: string
): Promise<{
  candidateDir: LocalDirHandleLike;
  parentDir: LocalDirHandleLike;
  candSegment: string;
  pathLabel: string;
}> {
  const deptSeg = sanitizeFolderSegment(department || '');
  const candSeg = sanitizeFolderSegment(candidateName || '') || 'Candidate';
  const segments = [baseHandle.name];
  let parentHandle = baseHandle;

  if (deptSeg && baseHandle.name.toLowerCase() !== deptSeg.toLowerCase()) {
    parentHandle = await baseHandle.getDirectoryHandle(deptSeg, { create: true });
    segments.push(deptSeg);
  }

  const candidateDir =
    parentHandle.name.toLowerCase() === candSeg.toLowerCase()
      ? parentHandle
      : await parentHandle.getDirectoryHandle(candSeg, { create: true });

  if (parentHandle.name.toLowerCase() !== candSeg.toLowerCase()) {
    segments.push(candSeg);
  }

  return {
    candidateDir,
    parentDir: parentHandle,
    candSegment: candSeg,
    pathLabel: segments.join('\\'),
  };
}

export interface StageFolderTransferResult {
  status: 'transferred' | 'initialized_from_cache' | 'created_structure';
  movedFilesCount: number;
  createdSubfoldersCount: number;
  destPathLabel: string;
  removedSource: boolean;
}

export async function transferCandidateStageFolder(params: {
  sourceBaseHandle?: LocalDirHandleLike | null;
  destBaseHandle: LocalDirHandleLike;
  department: string;
  candidateName: string;
  requiredSubfolders?: readonly string[];
  fallbackDocs?: StoredCandidateDoc[];
  removeSourceAfterCopy?: boolean;
}): Promise<StageFolderTransferResult> {
  const {
    sourceBaseHandle,
    destBaseHandle,
    department,
    candidateName,
    requiredSubfolders = [],
    fallbackDocs = [],
    removeSourceAfterCopy = true,
  } = params;

  const { candidateDir: destCandDir, pathLabel: destPathLabel } =
    await resolveOrCreateCandidateDir(destBaseHandle, department, candidateName);

  // Create any required stage subfolders (e.g. the 9 Underprocess folders)
  let createdSubfoldersCount = 0;
  for (const sub of requiredSubfolders) {
    const cleanSub = sanitizeFolderSegment(sub);
    if (!cleanSub) continue;
    await destCandDir.getDirectoryHandle(cleanSub, { create: true });
    createdSubfoldersCount += 1;
  }

  let movedFilesCount = 0;
  let removedSource = false;

  if (sourceBaseHandle) {
    const deptSeg = sanitizeFolderSegment(department || '');
    const candSeg = sanitizeFolderSegment(candidateName || '');
    let sourceParent: LocalDirHandleLike | null = null;
    let sourceCandDir: LocalDirHandleLike | null = null;

    if (deptSeg && sourceBaseHandle.name.toLowerCase() !== deptSeg.toLowerCase()) {
      try {
        sourceParent = await sourceBaseHandle.getDirectoryHandle(deptSeg, { create: false });
        if (candSeg) {
          sourceCandDir = await sourceParent.getDirectoryHandle(candSeg, { create: false });
        }
      } catch {
        sourceParent = null;
        sourceCandDir = null;
      }
    }

    if (!sourceCandDir && candSeg) {
      try {
        sourceParent = sourceBaseHandle;
        sourceCandDir = await sourceBaseHandle.getDirectoryHandle(candSeg, { create: false });
      } catch {
        sourceCandDir = null;
      }
    }

    if (sourceCandDir) {
      movedFilesCount = await copyDirectoryContentsRecursive(sourceCandDir, destCandDir);
      if (
        removeSourceAfterCopy &&
        sourceParent &&
        candSeg &&
        typeof sourceParent.removeEntry === 'function'
      ) {
        try {
          await sourceParent.removeEntry(candSeg, { recursive: true });
          removedSource = true;
        } catch {
          removedSource = false;
        }
      }
      return {
        status: 'transferred',
        movedFilesCount,
        createdSubfoldersCount,
        destPathLabel,
        removedSource,
      };
    }
  }

  if (fallbackDocs.length > 0) {
    let documentsDir: LocalDirHandleLike | null = null;
    for (const docItem of fallbackDocs) {
      const safeName = sanitizeLocalFileName(docItem.fileName);
      let targetFolder = destCandDir;
      if (docItem.role === 'document') {
        if (!documentsDir) {
          documentsDir = await destCandDir.getDirectoryHandle('Documents', { create: true });
        }
        targetFolder = documentsDir;
      }
      const fh = await targetFolder.getFileHandle(safeName, { create: true });
      const writable = await fh.createWritable();
      await writable.write(storedDocToFile(docItem));
      await writable.close();
      movedFilesCount += 1;
    }
    return {
      status: 'initialized_from_cache',
      movedFilesCount,
      createdSubfoldersCount,
      destPathLabel,
      removedSource: false,
    };
  }

  return {
    status: 'created_structure',
    movedFilesCount: 0,
    createdSubfoldersCount,
    destPathLabel,
    removedSource: false,
  };
}

export async function ensureUnderprocessSubfoldersInLocalDir(params: {
  baseHandle: LocalDirHandleLike;
  department: string;
  candidateName: string;
  fallbackDocs?: StoredCandidateDoc[];
}): Promise<StageFolderTransferResult> {
  return transferCandidateStageFolder({
    destBaseHandle: params.baseHandle,
    department: params.department,
    candidateName: params.candidateName,
    requiredSubfolders: UNDERPROCESS_CANDIDATE_SUBFOLDERS,
    fallbackDocs: params.fallbackDocs,
    removeSourceAfterCopy: false,
  });
}

export function storedDocToFile(doc: StoredCandidateDoc): File {
  if (doc.blob instanceof File) return doc.blob;
  return new File([doc.blob], sanitizeLocalFileName(doc.fileName), {
    type: doc.mimeType || 'application/octet-stream',
  });
}
