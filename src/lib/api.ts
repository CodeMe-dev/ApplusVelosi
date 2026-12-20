import type {
  ApplicationRecord,
  ApplicationStage,
  AuthStatus,
  DashboardOverview,
  Division,
  EmploymentType,
  HrUser,
  JobPosting,
  JobStatus,
  TrackedApplication,
  WorkMode,
} from '../types/recruitment';

export const IMAGE_ASSETS = {
  hero: '/src/assets/images/hero_applus_engineering_1796548528535.jpg',
  energy: '/src/assets/images/division_energy_industry_1796548530904.jpg',
  laboratories: '/src/assets/images/division_laboratories_1796548529563.jpg',
  automotive: '/src/assets/images/division_idiada_automotive_1796548531049.jpg',
} as const;

export const APPLUS_MAIN_SITE_URL = 'https://www.applus.com/global/en/';

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed with status ${res.status}`;
    throw new Error(message);
  }
  return data as T;
}

function authHeaders(token: string | null): HeadersInit {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function fetchPublicJobs(params: {
  q?: string;
  division?: string;
  workMode?: string;
  employmentType?: string;
}): Promise<{ jobs: JobPosting[]; divisionCounts: Record<string, number> }> {
  const qs = new URLSearchParams();
  if (params.q) qs.set('q', params.q);
  if (params.division && params.division !== 'All') qs.set('division', params.division);
  if (params.workMode && params.workMode !== 'All') qs.set('workMode', params.workMode);
  if (params.employmentType && params.employmentType !== 'All') {
    qs.set('employmentType', params.employmentType);
  }
  const url = `/api/jobs${qs.toString() ? `?${qs.toString()}` : ''}`;
  const res = await fetch(url);
  return parseJsonResponse(res);
}

export async function submitApplication(formData: FormData): Promise<{
  id: number;
  referenceCode: string;
  jobTitle: string;
  jobDivision: Division;
  jobRequisitionCode: string;
  submittedAt: string;
}> {
  const res = await fetch('/api/applications', {
    method: 'POST',
    body: formData,
  });
  return parseJsonResponse(res);
}

export async function trackApplicationStatus(
  referenceCode: string,
  email: string
): Promise<{ application: TrackedApplication }> {
  const res = await fetch('/api/applications/track', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ referenceCode, email }),
  });
  return parseJsonResponse(res);
}

export async function fetchAuthStatus(): Promise<AuthStatus> {
  const res = await fetch('/api/auth/status');
  return parseJsonResponse(res);
}

export async function setupHrAdmin(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<{ token: string; user: HrUser }> {
  const res = await fetch('/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse(res);
}

export async function loginHrAdmin(payload: {
  email?: string;
  password: string;
}): Promise<{ token: string; user: HrUser }> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse(res);
}

export async function logoutHrAdmin(token: string): Promise<void> {
  await fetch('/api/auth/logout', {
    method: 'POST',
    headers: authHeaders(token),
  }).catch(() => {});
}

export async function fetchAdminOverview(token: string): Promise<DashboardOverview> {
  const res = await fetch('/api/admin/overview', {
    headers: authHeaders(token),
  });
  return parseJsonResponse(res);
}

export async function fetchAdminJobs(token: string): Promise<{ jobs: JobPosting[] }> {
  const res = await fetch('/api/admin/jobs', {
    headers: authHeaders(token),
  });
  return parseJsonResponse(res);
}

export interface JobInputPayload {
  title: string;
  division: Division;
  department: string;
  location: string;
  country: string;
  workMode: WorkMode;
  employmentType: EmploymentType;
  experienceLevel: string;
  salaryRange: string;
  summary: string;
  responsibilities: string[];
  requirements: string[];
  certifications: string[];
  status: JobStatus;
}

export async function createAdminJob(
  token: string,
  payload: JobInputPayload
): Promise<{ job: JobPosting }> {
  const res = await fetch('/api/admin/jobs', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(token),
    },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse(res);
}

export async function updateAdminJob(
  token: string,
  id: number,
  payload: Partial<JobInputPayload>
): Promise<{ job: JobPosting }> {
  const res = await fetch(`/api/admin/jobs/${id}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(token),
    },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse(res);
}

export async function deleteAdminJob(token: string, id: number): Promise<void> {
  const res = await fetch(`/api/admin/jobs/${id}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
  await parseJsonResponse(res);
}

export async function fetchAdminApplications(
  token: string,
  params: { stage?: string; jobId?: number | null; q?: string }
): Promise<{ applications: ApplicationRecord[] }> {
  const qs = new URLSearchParams();
  if (params.stage && params.stage !== 'All') qs.set('stage', params.stage);
  if (params.jobId) qs.set('jobId', String(params.jobId));
  if (params.q) qs.set('q', params.q);
  const url = `/api/admin/applications${qs.toString() ? `?${qs.toString()}` : ''}`;
  const res = await fetch(url, {
    headers: authHeaders(token),
  });
  return parseJsonResponse(res);
}

export async function updateAdminApplication(
  token: string,
  id: number,
  payload: {
    stage?: ApplicationStage;
    rating?: number | null;
    interviewDate?: string | null;
    interviewLocation?: string | null;
    hrNotes?: string;
    candidateMessage?: string;
  }
): Promise<{ application: ApplicationRecord }> {
  const res = await fetch(`/api/admin/applications/${id}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(token),
    },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse(res);
}

export async function deleteAdminApplication(token: string, id: number): Promise<void> {
  const res = await fetch(`/api/admin/applications/${id}`, {
    method: 'DELETE',
    headers: authHeaders(token),
  });
  await parseJsonResponse(res);
}

export async function downloadCandidateResume(
  token: string,
  applicationId: number,
  fallbackFileName: string
): Promise<void> {
  const res = await fetch(`/api/admin/applications/${applicationId}/resume`, {
    headers: authHeaders(token),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Resume download failed.' }));
    throw new Error(err.error || 'Resume download failed.');
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fallbackFileName || 'candidate-resume.pdf';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Not scheduled';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const hours24 = date.getHours();
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 || 12;
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}, ${hours12}:${minutes} ${period}`;
}
