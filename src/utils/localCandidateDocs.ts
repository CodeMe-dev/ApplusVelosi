import { sanitizeFolderSegment, sanitizeLocalFileName } from './candidateFolder';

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
  values?: () => AsyncIterable<{
    kind: 'file' | 'directory';
    name: string;
    getFile?: () => Promise<File>;
  }>;
}

const DB_NAME = 'applus_candidate_vault_v1';
const DB_VERSION = 1;
const STORE_FILES = 'candidate_files';
const STORE_SETTINGS = 'settings';
const BASE_DIR_KEY = 'local_base_dir_handle';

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

export async function saveLocalBaseDirHandle(handle: LocalDirHandleLike | null): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SETTINGS, 'readwrite');
      const store = tx.objectStore(STORE_SETTINGS);
      if (handle) {
        store.put({ key: BASE_DIR_KEY, value: handle });
      } else {
        store.delete(BASE_DIR_KEY);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Some environments disallow persisting FileSystemHandle; ignore gracefully
  }
}

export async function loadLocalBaseDirHandle(): Promise<LocalDirHandleLike | null> {
  try {
    const db = await openVaultDb();
    return await new Promise<LocalDirHandleLike | null>((resolve, reject) => {
      const tx = db.transaction(STORE_SETTINGS, 'readonly');
      const req = tx.objectStore(STORE_SETTINGS).get(BASE_DIR_KEY);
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

export async function readCandidateFilesFromLocalDir(
  baseHandle: LocalDirHandleLike,
  department: string,
  candidateName: string
): Promise<File[]> {
  if (!baseHandle) return [];
  if (typeof baseHandle.queryPermission === 'function') {
    let perm = await baseHandle.queryPermission({ mode: 'read' });
    if (perm !== 'granted' && typeof baseHandle.requestPermission === 'function') {
      perm = await baseHandle.requestPermission({ mode: 'read' });
    }
    if (perm !== 'granted') return [];
  }

  const deptSeg = sanitizeFolderSegment(department || '');
  const candSeg = sanitizeFolderSegment(candidateName || '');
  let targetDir: LocalDirHandleLike = baseHandle;

  // Try <Department>/<Candidate>, then <Candidate>, then directly in baseHandle if it matches candidate name
  if (candSeg && baseHandle.name.toLowerCase() !== candSeg.toLowerCase()) {
    let found = false;
    if (deptSeg && baseHandle.name.toLowerCase() !== deptSeg.toLowerCase()) {
      try {
        const deptDir = await baseHandle.getDirectoryHandle(deptSeg, { create: false });
        targetDir = await deptDir.getDirectoryHandle(candSeg, { create: false });
        found = true;
      } catch {
        // Try directly under baseHandle next
      }
    }
    if (!found) {
      try {
        targetDir = await baseHandle.getDirectoryHandle(candSeg, { create: false });
        found = true;
      } catch {
        return [];
      }
    }
  }

  if (typeof targetDir.values !== 'function') return [];
  const files: File[] = [];
  for await (const entry of targetDir.values()) {
    if (entry.kind === 'file' && typeof entry.getFile === 'function') {
      try {
        files.push(await entry.getFile());
      } catch {
        // Skip unreadable entry
      }
    }
  }
  return files;
}

export function storedDocToFile(doc: StoredCandidateDoc): File {
  if (doc.blob instanceof File) return doc.blob;
  return new File([doc.blob], sanitizeLocalFileName(doc.fileName), {
    type: doc.mimeType || 'application/octet-stream',
  });
}
