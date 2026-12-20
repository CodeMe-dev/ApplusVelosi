import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Timestamp,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import type { RoleCriteriaInput, RoleCriteriaProfile } from '../types/cvEvaluation';

const STORAGE_KEY = 'applus_cv_fit_criteria_v1';
const COLLECTION_NAME = 'cv_fit_criteria';

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
  if (cleaned) return cleaned;
  return `crit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function generateCriteriaId(positionTitle: string): string {
  const slug = positionTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  const rand = Math.random().toString(36).slice(2, 8);
  return sanitizeId(`${slug || 'role'}_${Date.now().toString(36)}_${rand}`);
}

export function parseTagList(raw: string | string[], maxItems = 25, maxLen = 100): string[] {
  const parts = Array.isArray(raw) ? raw : raw.split(/[,;\n]+/);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const cleaned = String(part || '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out;
}

function formatTagField(val: string, maxLen: number): string {
  return val.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function toIsoString(val: unknown): string {
  if (typeof val === 'string' && val.trim()) return val;
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as Timestamp).toDate === 'function') {
    try {
      return (val as Timestamp).toDate().toISOString();
    } catch {
      return new Date().toISOString();
    }
  }
  return new Date().toISOString();
}

function normalizeProfile(raw: Partial<RoleCriteriaProfile> & { id?: string }): RoleCriteriaProfile | null {
  const positionTitle = formatTagField(String(raw.positionTitle || ''), 160);
  if (positionTitle.length < 2) return null;
  const now = new Date().toISOString();
  const id = raw.id ? sanitizeId(String(raw.id)) : generateCriteriaId(positionTitle);
  return {
    id,
    positionTitle,
    department: formatTagField(String(raw.department || ''), 120),
    minYearsExperience: formatTagField(String(raw.minYearsExperience || ''), 60),
    mustHaveCerts: parseTagList(Array.isArray(raw.mustHaveCerts) ? raw.mustHaveCerts : [], 25, 100),
    preferredCerts: parseTagList(Array.isArray(raw.preferredCerts) ? raw.preferredCerts : [], 25, 100),
    requiredSkills: parseTagList(Array.isArray(raw.requiredSkills) ? raw.requiredSkills : [], 30, 120),
    education: formatTagField(String(raw.education || ''), 240),
    clientApproval: formatTagField(String(raw.clientApproval || ''), 240),
    jobDescription: String(raw.jobDescription || '').replace(/\r\n/g, '\n').trim().slice(0, 5000),
    createdBy: sanitizeId(String(raw.createdBy || 'local_recruiter')),
    updatedBy: sanitizeId(String(raw.updatedBy || 'local_recruiter')),
    createdAt: toIsoString(raw.createdAt || now),
    updatedAt: toIsoString(raw.updatedAt || now),
    syncStatus: raw.syncStatus === 'synced' ? 'synced' : 'local',
  };
}

function isQuotaOrNetworkError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('quota') ||
    msg.includes('resource-exhausted') ||
    msg.includes('offline') ||
    msg.includes('unavailable') ||
    msg.includes('permission') ||
    msg.includes('network')
  );
}

function getActorId(actorHint?: string): string {
  const uid = auth.currentUser?.uid;
  if (uid) return sanitizeId(uid);
  if (actorHint) return sanitizeId(actorHint);
  return 'workspace_user';
}

export function loadLocalRoleCriteria(): RoleCriteriaProfile[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const items = parsed
      .map((item) =>
        item && typeof item === 'object' ? normalizeProfile(item as Partial<RoleCriteriaProfile>) : null
      )
      .filter((x): x is RoleCriteriaProfile => x !== null);
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch {
    return [];
  }
}

function saveLocalRoleCriteria(list: RoleCriteriaProfile[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const sorted = [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sorted));
  } catch {
    // Ignore storage quota errors silently
  }
}

export async function syncRoleCriteriaFromCloud(): Promise<{
  items: RoleCriteriaProfile[];
  cloudStatus: 'synced' | 'local_fallback';
}> {
  const localItems = loadLocalRoleCriteria();
  try {
    const snap = await getDocs(collection(db, COLLECTION_NAME));
    const merged = new Map<string, RoleCriteriaProfile>();

    // Preserve any local-only unsynced entries
    for (const loc of localItems) {
      merged.set(loc.id, loc);
    }

    snap.forEach((docSnap) => {
      const data = docSnap.data() as Record<string, unknown>;
      const normalized = normalizeProfile({
        id: docSnap.id,
        positionTitle: String(data.positionTitle || ''),
        department: String(data.department || ''),
        minYearsExperience: String(data.minYearsExperience || ''),
        mustHaveCerts: Array.isArray(data.mustHaveCerts) ? (data.mustHaveCerts as string[]) : [],
        preferredCerts: Array.isArray(data.preferredCerts) ? (data.preferredCerts as string[]) : [],
        requiredSkills: Array.isArray(data.requiredSkills) ? (data.requiredSkills as string[]) : [],
        education: String(data.education || ''),
        clientApproval: String(data.clientApproval || ''),
        jobDescription: String(data.jobDescription || ''),
        createdBy: String(data.createdBy || 'workspace_user'),
        updatedBy: String(data.updatedBy || 'workspace_user'),
        createdAt: toIsoString(data.createdAt),
        updatedAt: toIsoString(data.updatedAt),
        syncStatus: 'synced',
      });
      if (!normalized) return;
      const existing = merged.get(normalized.id);
      if (!existing || normalized.updatedAt >= existing.updatedAt || existing.syncStatus !== 'local') {
        merged.set(normalized.id, normalized);
      }
    });

    const items = Array.from(merged.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    saveLocalRoleCriteria(items);
    return { items, cloudStatus: 'synced' };
  } catch (err) {
    if (!isQuotaOrNetworkError(err)) {
      console.warn('Could not sync CV criteria from Firestore:', err);
    }
    return { items: localItems, cloudStatus: 'local_fallback' };
  }
}

export async function upsertRoleCriteria(
  input: RoleCriteriaInput,
  options?: { id?: string; actorId?: string }
): Promise<{ profile: RoleCriteriaProfile; all: RoleCriteriaProfile[]; syncedToCloud: boolean }> {
  const positionTitle = formatTagField(input.positionTitle, 160);
  if (positionTitle.length < 2) {
    throw new Error('Role / Position Title must be at least 2 characters.');
  }

  const localItems = loadLocalRoleCriteria();
  const existing = options?.id ? localItems.find((x) => x.id === options.id) : undefined;
  const id = existing ? existing.id : options?.id ? sanitizeId(options.id) : generateCriteriaId(positionTitle);
  const now = new Date().toISOString();
  const actor = getActorId(options?.actorId);

  const profile: RoleCriteriaProfile = {
    id,
    positionTitle,
    department: formatTagField(input.department || '', 120),
    minYearsExperience: formatTagField(input.minYearsExperience || '', 60),
    mustHaveCerts: parseTagList(input.mustHaveCerts || [], 25, 100),
    preferredCerts: parseTagList(input.preferredCerts || [], 25, 100),
    requiredSkills: parseTagList(input.requiredSkills || [], 30, 120),
    education: formatTagField(input.education || '', 240),
    clientApproval: formatTagField(input.clientApproval || '', 240),
    jobDescription: String(input.jobDescription || '').replace(/\r\n/g, '\n').trim().slice(0, 5000),
    createdBy: existing?.createdBy || actor,
    updatedBy: actor,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    syncStatus: 'local',
  };

  // Write to localStorage immediately so it works offline & under Firestore quota limits
  const nextLocal = [profile, ...localItems.filter((x) => x.id !== id)];
  saveLocalRoleCriteria(nextLocal);

  // Best-effort cloud save to Firestore
  let syncedToCloud = false;
  try {
    const ref = doc(db, COLLECTION_NAME, id);
    const payload = {
      positionTitle: profile.positionTitle,
      department: profile.department,
      minYearsExperience: profile.minYearsExperience,
      mustHaveCerts: profile.mustHaveCerts,
      preferredCerts: profile.preferredCerts,
      requiredSkills: profile.requiredSkills,
      education: profile.education,
      clientApproval: profile.clientApproval,
      jobDescription: profile.jobDescription,
      updatedBy: profile.updatedBy,
      updatedAt: serverTimestamp(),
    };
    if (existing && existing.syncStatus === 'synced') {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        ...payload,
        createdBy: profile.createdBy,
        createdAt: serverTimestamp(),
      });
    }
    syncedToCloud = true;
    profile.syncStatus = 'synced';
    saveLocalRoleCriteria([profile, ...localItems.filter((x) => x.id !== id)]);
  } catch (err) {
    if (!isQuotaOrNetworkError(err)) {
      console.warn('Saved role criteria locally; cloud sync skipped:', err);
    }
  }

  const all = loadLocalRoleCriteria();
  return { profile, all, syncedToCloud };
}

export async function removeRoleCriteria(
  id: string
): Promise<{ all: RoleCriteriaProfile[]; deletedFromCloud: boolean }> {
  const safeId = sanitizeId(id);
  const localItems = loadLocalRoleCriteria();
  const nextLocal = localItems.filter((x) => x.id !== safeId);
  saveLocalRoleCriteria(nextLocal);

  let deletedFromCloud = false;
  try {
    await deleteDoc(doc(db, COLLECTION_NAME, safeId));
    deletedFromCloud = true;
  } catch (err) {
    if (!isQuotaOrNetworkError(err)) {
      console.warn('Deleted role criteria locally; cloud delete skipped:', err);
    }
  }

  return { all: nextLocal, deletedFromCloud };
}

export function matchCriteriaForPosition(
  criteriaList: ReadonlyArray<RoleCriteriaProfile>,
  positionApplied?: string
): RoleCriteriaProfile | null {
  const target = (positionApplied || '').trim().toLowerCase();
  if (!target || criteriaList.length === 0) return null;

  // Exact match first
  const exact = criteriaList.find((c) => c.positionTitle.trim().toLowerCase() === target);
  if (exact) return exact;

  // Substring / keyword overlap match
  const targetWords = target
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);
  if (targetWords.length === 0) return null;

  let best: RoleCriteriaProfile | null = null;
  let bestScore = 0;

  for (const c of criteriaList) {
    const title = c.positionTitle.trim().toLowerCase();
    if (title.includes(target) || target.includes(title)) {
      const score = 100 - Math.abs(title.length - target.length);
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
      continue;
    }
    const cWords = title.split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
    const overlap = targetWords.filter((w) => cWords.includes(w)).length;
    const ratio = overlap / Math.max(targetWords.length, cWords.length);
    if (overlap >= 1 && ratio >= 0.5 && ratio * 50 > bestScore) {
      bestScore = ratio * 50;
      best = c;
    }
  }

  return best;
}

export function exportCriteriaAsJson(criteriaList: ReadonlyArray<RoleCriteriaProfile>): void {
  const payload = criteriaList.map(({ syncStatus: _sync, ...rest }) => rest);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `applus-role-criteria-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importCriteriaFromJsonFile(
  file: File,
  actorId?: string
): Promise<{ importedCount: number; all: RoleCriteriaProfile[] }> {
  const text = await file.text();
  const parsed = JSON.parse(text) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error('Invalid JSON file. Expected an array of saved role criteria profiles.');
  }

  let importedCount = 0;
  for (const raw of parsed) {
    if (!raw || typeof raw !== 'object') continue;
    const normalized = normalizeProfile(raw as Partial<RoleCriteriaProfile>);
    if (!normalized) continue;
    await upsertRoleCriteria(
      {
        positionTitle: normalized.positionTitle,
        department: normalized.department,
        minYearsExperience: normalized.minYearsExperience,
        mustHaveCerts: normalized.mustHaveCerts,
        preferredCerts: normalized.preferredCerts,
        requiredSkills: normalized.requiredSkills,
        education: normalized.education,
        clientApproval: normalized.clientApproval,
        jobDescription: normalized.jobDescription,
      },
      { id: normalized.id, actorId }
    );
    importedCount += 1;
  }

  if (importedCount === 0) {
    throw new Error('No valid role criteria profiles were found in this file.');
  }

  return { importedCount, all: loadLocalRoleCriteria() };
}
