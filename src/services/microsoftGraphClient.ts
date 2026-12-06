export interface MicrosoftUser {
  displayName: string;
  email: string;
}

export interface MicrosoftStatusResponse {
  configured: boolean;
  tenantId: string;
  callbackUrl: string;
  connected: boolean;
  user: MicrosoftUser | null;
}

export interface CreateOutlookDraftInput {
  to: string;
  cc?: string;
  subject: string;
  htmlBody: string;
  attachmentFileName?: string;
  attachmentBase64?: string;
  sendImmediately?: boolean;
}

export interface CreateOutlookDraftResult {
  ok: true;
  mode: 'draft' | 'sent';
  draftId: string;
  webLink?: string;
  senderEmail: string;
}

async function parseJsonSafe<T>(resp: Response): Promise<T & { error?: string }> {
  try {
    return (await resp.json()) as T & { error?: string };
  } catch {
    return {} as T & { error?: string };
  }
}

export async function fetchMicrosoftStatus(
  sessionToken: string | null
): Promise<MicrosoftStatusResponse> {
  const headers: Record<string, string> = {};
  if (sessionToken) {
    headers.Authorization = `Bearer ${sessionToken}`;
  }
  const resp = await fetch('/api/microsoft/status', { headers });
  const data = await parseJsonSafe<MicrosoftStatusResponse>(resp);
  if (!resp.ok) {
    throw new Error(data.error || 'Failed to check Microsoft 365 Outlook status.');
  }
  return data;
}

export async function fetchMicrosoftAuthUrl(): Promise<{ url: string; callbackUrl: string }> {
  const resp = await fetch('/api/microsoft/auth-url');
  const data = await parseJsonSafe<{ url: string; callbackUrl: string }>(resp);
  if (!resp.ok || !data.url) {
    throw new Error(data.error || 'Microsoft 365 sign-in is not configured on the server yet.');
  }
  return data;
}

export async function disconnectMicrosoftSession(sessionToken: string | null): Promise<void> {
  if (!sessionToken) return;
  await fetch('/api/microsoft/disconnect', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${sessionToken}`,
    },
  }).catch(() => {});
}

export async function createMicrosoftOutlookMessage(
  sessionToken: string,
  input: CreateOutlookDraftInput
): Promise<CreateOutlookDraftResult> {
  const resp = await fetch('/api/microsoft/create-draft', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${sessionToken}`,
    },
    body: JSON.stringify(input),
  });
  const data = await parseJsonSafe<CreateOutlookDraftResult>(resp);
  if (!resp.ok || !data.ok) {
    throw new Error(
      data.error || 'Failed to create Outlook message via Microsoft 365 Graph API.'
    );
  }
  return data;
}
