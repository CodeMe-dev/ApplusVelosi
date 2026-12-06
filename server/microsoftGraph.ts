import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';

const GRAPH_BASE_URL = 'https://graph.microsoft.com/v1.0';
const OAUTH_SCOPES = 'openid profile email offline_access User.Read Mail.ReadWrite Mail.Send';
const STATE_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_ATTACHMENT_BASE64_LEN = 4 * 1024 * 1024; // ~3 MB binary limit for simple Graph attachment

interface PendingOAuthState {
  codeVerifier: string;
  redirectUri: string;
  createdAt: number;
}

interface MicrosoftSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  createdAt: number;
  user: {
    displayName: string;
    email: string;
  };
}

const pendingStates = new Map<string, PendingOAuthState>();
const microsoftSessions = new Map<string, MicrosoftSession>();

function getMicrosoftConfig() {
  const clientId = (process.env.MICROSOFT_CLIENT_ID || '').trim();
  const clientSecret = (process.env.MICROSOFT_CLIENT_SECRET || '').trim();
  const tenantId = (process.env.MICROSOFT_TENANT_ID || 'common').trim() || 'common';
  return {
    clientId,
    clientSecret,
    tenantId,
    configured: Boolean(clientId && clientSecret),
  };
}

function getCallbackUrl(): string {
  const rawAppUrl = (process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`).trim();
  const baseUrl = rawAppUrl.replace(/\/+$/, '');
  return `${baseUrl}/auth/microsoft/callback`;
}

function purgeExpiredEntries(): void {
  const now = Date.now();
  for (const [key, val] of pendingStates.entries()) {
    if (now - val.createdAt > STATE_TTL_MS) {
      pendingStates.delete(key);
    }
  }
  for (const [key, val] of microsoftSessions.entries()) {
    if (now - val.createdAt > SESSION_TTL_MS) {
      microsoftSessions.delete(key);
    }
  }
}

function extractMsBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

function parseEmailList(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return raw
    .split(/[;,]/)
    .map((s) => s.trim())
    .filter((s) => s.length <= 200 && emailRegex.test(s))
    .slice(0, 50);
}

function safeJsonForInlineScript(payload: unknown): string {
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function exchangeToken(params: URLSearchParams, tenantId: string): Promise<{
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
}> {
  const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`;
  const resp = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  const data = (await resp.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  if (!resp.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || 'Microsoft token exchange failed.');
  }
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_in: data.expires_in,
  };
}

async function ensureFreshAccessToken(sessionId: string): Promise<MicrosoftSession | null> {
  const session = microsoftSessions.get(sessionId);
  if (!session) return null;

  // Refresh proactively if within 60 seconds of expiry
  if (Date.now() < session.expiresAt - 60_000) {
    return session;
  }

  if (!session.refreshToken) {
    microsoftSessions.delete(sessionId);
    return null;
  }

  const cfg = getMicrosoftConfig();
  if (!cfg.configured) return null;

  try {
    const refreshed = await exchangeToken(
      new URLSearchParams({
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        grant_type: 'refresh_token',
        refresh_token: session.refreshToken,
        scope: OAUTH_SCOPES,
      }),
      cfg.tenantId
    );
    session.accessToken = refreshed.access_token;
    if (refreshed.refresh_token) {
      session.refreshToken = refreshed.refresh_token;
    }
    session.expiresAt = Date.now() + (refreshed.expires_in ?? 3600) * 1000;
    return session;
  } catch {
    microsoftSessions.delete(sessionId);
    return null;
  }
}

export function registerMicrosoftGraphRoutes(app: Express): void {
  // Status endpoint: tells UI whether server env vars are configured and whether caller has an active session
  app.get('/api/microsoft/status', (req: Request, res: Response) => {
    purgeExpiredEntries();
    const cfg = getMicrosoftConfig();
    const token = extractMsBearerToken(req);
    const session = token ? microsoftSessions.get(token) : undefined;

    res.json({
      configured: cfg.configured,
      tenantId: cfg.tenantId,
      callbackUrl: getCallbackUrl(),
      connected: Boolean(session),
      user: session ? session.user : null,
    });
  });

  // Returns direct Microsoft Entra ID authorization URL for popup OAuth
  app.get('/api/microsoft/auth-url', (_req: Request, res: Response) => {
    purgeExpiredEntries();
    const cfg = getMicrosoftConfig();
    if (!cfg.configured) {
      res.status(400).json({
        error:
          'Microsoft 365 OAuth is not configured yet. Add MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET to your server environment variables.',
        callbackUrl: getCallbackUrl(),
      });
      return;
    }

    const state = crypto.randomBytes(24).toString('base64url');
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto
      .createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');
    const redirectUri = getCallbackUrl();

    pendingStates.set(state, {
      codeVerifier,
      redirectUri,
      createdAt: Date.now(),
    });

    const params = new URLSearchParams({
      client_id: cfg.clientId,
      response_type: 'code',
      redirect_uri: redirectUri,
      response_mode: 'query',
      scope: OAUTH_SCOPES,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });

    const authUrl = `https://login.microsoftonline.com/${encodeURIComponent(cfg.tenantId)}/oauth2/v2.0/authorize?${params.toString()}`;
    res.json({ url: authUrl, callbackUrl: redirectUri });
  });

  // OAuth callback handler (handles both with and without trailing slash)
  const handleCallback = async (req: Request, res: Response) => {
    purgeExpiredEntries();
    const sendPopupResult = (payload: Record<string, unknown>, message: string) => {
      res
        .status(200)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(`<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Microsoft 365 Outlook Connection</title></head>
<body style="font-family:system-ui,sans-serif;padding:24px;color:#0f172a;">
  <p>${escapeHtmlText(message)}</p>
  <script>
    (function () {
      var data = ${safeJsonForInlineScript(payload)};
      if (window.opener) {
        window.opener.postMessage(data, '*');
        window.close();
      }
    })();
  </script>
</body>
</html>`);
    };

    const errParam = typeof req.query.error === 'string' ? req.query.error : '';
    const errDesc =
      typeof req.query.error_description === 'string' ? req.query.error_description : '';
    if (errParam) {
      sendPopupResult(
        {
          type: 'MICROSOFT_OAUTH_ERROR',
          error: errDesc || errParam,
        },
        `Microsoft sign-in failed: ${errDesc || errParam}`
      );
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const pending = state ? pendingStates.get(state) : undefined;
    if (state) pendingStates.delete(state);

    if (!code || !pending) {
      sendPopupResult(
        {
          type: 'MICROSOFT_OAUTH_ERROR',
          error: 'Invalid or expired OAuth state. Please try connecting again.',
        },
        'Invalid or expired sign-in session. You may close this window and try again.'
      );
      return;
    }

    const cfg = getMicrosoftConfig();
    if (!cfg.configured) {
      sendPopupResult(
        {
          type: 'MICROSOFT_OAUTH_ERROR',
          error: 'Microsoft 365 server credentials are missing.',
        },
        'Microsoft 365 server credentials are missing.'
      );
      return;
    }

    try {
      const tokenData = await exchangeToken(
        new URLSearchParams({
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          grant_type: 'authorization_code',
          code,
          redirect_uri: pending.redirectUri,
          code_verifier: pending.codeVerifier,
          scope: OAUTH_SCOPES,
        }),
        cfg.tenantId
      );

      // Fetch connected Outlook mailbox profile
      const meResp = await fetch(`${GRAPH_BASE_URL}/me?$select=displayName,mail,userPrincipalName`, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const meData = (await meResp.json()) as {
        displayName?: string;
        mail?: string;
        userPrincipalName?: string;
      };

      const user = {
        displayName: meData.displayName || 'Outlook User',
        email: meData.mail || meData.userPrincipalName || '',
      };

      const sessionToken = crypto.randomBytes(32).toString('hex');
      microsoftSessions.set(sessionToken, {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token || '',
        expiresAt: Date.now() + (tokenData.expires_in ?? 3600) * 1000,
        createdAt: Date.now(),
        user,
      });

      sendPopupResult(
        {
          type: 'MICROSOFT_OAUTH_SUCCESS',
          sessionToken,
          user,
        },
        'Connected to Microsoft 365 Outlook! This window will close automatically.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Microsoft authentication failed.';
      sendPopupResult({ type: 'MICROSOFT_OAUTH_ERROR', error: msg }, `Sign-in failed: ${msg}`);
    }
  };

  app.get(['/auth/microsoft/callback', '/auth/microsoft/callback/'], (req, res) => {
    void handleCallback(req, res);
  });

  // Disconnect Microsoft 365 session
  app.post('/api/microsoft/disconnect', (req: Request, res: Response) => {
    const token = extractMsBearerToken(req);
    if (token) {
      microsoftSessions.delete(token);
    }
    res.json({ ok: true });
  });

  // Create Outlook Draft (with full HTML table + Excel attachment) OR Send Immediately via Microsoft Graph
  app.post('/api/microsoft/create-draft', async (req: Request, res: Response) => {
    purgeExpiredEntries();
    const token = extractMsBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Connect your Microsoft 365 Outlook account first.' });
      return;
    }

    const session = await ensureFreshAccessToken(token);
    if (!session) {
      res.status(401).json({
        error: 'Your Microsoft 365 session expired. Please reconnect your Outlook account.',
      });
      return;
    }

    const toEmails = parseEmailList(req.body?.to);
    const ccEmails = parseEmailList(req.body?.cc);
    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim().slice(0, 255) : '';
    const htmlBody = typeof req.body?.htmlBody === 'string' ? req.body.htmlBody : '';
    const sendImmediately = Boolean(req.body?.sendImmediately);
    const attachmentFileName =
      typeof req.body?.attachmentFileName === 'string'
        ? req.body.attachmentFileName.replace(/[^a-zA-Z0-9._ -]/g, '_').slice(0, 160)
        : '';
    const attachmentBase64 =
      typeof req.body?.attachmentBase64 === 'string' ? req.body.attachmentBase64.trim() : '';

    if (toEmails.length === 0) {
      res.status(400).json({ error: 'At least one valid recipient email address is required.' });
      return;
    }
    if (!subject) {
      res.status(400).json({ error: 'Email subject is required.' });
      return;
    }
    if (!htmlBody || htmlBody.length > 500_000) {
      res.status(400).json({ error: 'Email body is invalid or exceeds maximum size.' });
      return;
    }
    if (attachmentBase64 && attachmentBase64.length > MAX_ATTACHMENT_BASE64_LEN) {
      res.status(400).json({ error: 'Excel attachment exceeds 3 MB limit.' });
      return;
    }

    const messagePayload: Record<string, unknown> = {
      subject,
      body: {
        contentType: 'HTML',
        content: htmlBody,
      },
      toRecipients: toEmails.map((address) => ({ emailAddress: { address } })),
      ...(ccEmails.length > 0
        ? { ccRecipients: ccEmails.map((address) => ({ emailAddress: { address } })) }
        : {}),
      ...(attachmentBase64 && attachmentFileName
        ? {
            attachments: [
              {
                '@odata.type': '#microsoft.graph.fileAttachment',
                name: attachmentFileName,
                contentType:
                  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                contentBytes: attachmentBase64,
              },
            ],
          }
        : {}),
    };

    try {
      const createResp = await fetch(`${GRAPH_BASE_URL}/me/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(messagePayload),
      });

      const created = (await createResp.json()) as {
        id?: string;
        webLink?: string;
        error?: { message?: string; code?: string };
      };

      if (!createResp.ok || !created.id) {
        const errMsg =
          created.error?.message || `Microsoft Graph failed (${createResp.status}).`;
        res.status(createResp.status >= 400 && createResp.status < 500 ? createResp.status : 502).json({
          error: errMsg,
        });
        return;
      }

      if (sendImmediately) {
        const sendResp = await fetch(
          `${GRAPH_BASE_URL}/me/messages/${encodeURIComponent(created.id)}/send`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${session.accessToken}`,
              'Content-Length': '0',
            },
          }
        );

        if (!sendResp.ok) {
          let errMsg = `Failed to send message (${sendResp.status}).`;
          try {
            const errBody = (await sendResp.json()) as { error?: { message?: string } };
            if (errBody.error?.message) errMsg = errBody.error.message;
          } catch {
            // Ignore JSON parse error on empty body
          }
          res.status(502).json({ error: errMsg });
          return;
        }

        res.json({
          ok: true,
          mode: 'sent',
          draftId: created.id,
          senderEmail: session.user.email,
        });
        return;
      }

      res.json({
        ok: true,
        mode: 'draft',
        draftId: created.id,
        webLink: created.webLink || '',
        senderEmail: session.user.email,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to communicate with Microsoft Graph.',
      });
    }
  });
}
