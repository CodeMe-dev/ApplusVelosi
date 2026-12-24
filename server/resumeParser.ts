import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import type { Express, Request, Response } from 'express';
import mammoth from 'mammoth';
import multer from 'multer';
import {
  callOnlineBackupAiJson,
  extractResumeTextFromBlocks,
  parseResumeOfflineFallback,
} from './aiFallbackEngine.ts';

const MAX_RESUME_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_EXTS = new Set(['.pdf', '.docx', '.txt', '.png', '.jpg', '.jpeg', '.webp']);
const ALLOWED_MIMES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/octet-stream',
]);
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

// Simple sliding-window rate limiter per IP (supports multi-CV batch uploads)
const RATE_WINDOW_MS = 5 * 60 * 1000;
const RATE_MAX_REQUESTS = 150;
const rateBuckets = new Map<string, number[]>();

export interface ParsedWorkHistoryEntry {
  companyName: string;
  position: string;
  country: string;
  startDate: string;
  endDate: string;
}

export interface ParsedResumeData {
  candidateName: string;
  nationality: string;
  birthday: string;
  age: string;
  totalYearsExperience: string;
  education: string;
  email: string;
  contactNumber: string;
  driverLicense: string;
  recruitmentCvReviewRemarks: string;
  currentLocation: string;
  yearsExperience: string;
  certifications: string[];
  workHistory: ParsedWorkHistoryEntry[];
  fileName: string;
}

const uploadResumeMemory = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_RESUME_BYTES,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (ext === '.doc') {
      cb(
        new Error(
          'Legacy .doc files cannot be parsed automatically. Please save or export the CV as .pdf or .docx.'
        )
      );
      return;
    }
    if (!ALLOWED_EXTS.has(ext) || !ALLOWED_MIMES.has(file.mimetype)) {
      cb(
        new Error(
          'Unsupported file type. Upload a PDF, DOCX, TXT, PNG, JPG, or WEBP resume (max 10 MB).'
        )
      );
      return;
    }
    cb(null, true);
  },
});

function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('Resume auto-fill service is not configured (missing server API key).');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sanitizeField(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function sanitizeStringArray(val: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(val)) return [];
  const out: string[] = [];
  for (const item of val) {
    const cleaned = sanitizeField(item, maxLen);
    if (cleaned && !out.includes(cleaned)) {
      out.push(cleaned);
    }
    if (out.length >= maxItems) break;
  }
  return out;
}

function sanitizeWorkHistory(val: unknown): ParsedWorkHistoryEntry[] {
  if (!Array.isArray(val)) return [];
  const out: ParsedWorkHistoryEntry[] = [];
  for (const item of val) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const companyName = sanitizeField(row.companyName, 160);
    const position = sanitizeField(row.position, 160);
    const country = sanitizeField(row.country, 80);
    const startDate = sanitizeField(row.startDate, 40);
    const endDate = sanitizeField(row.endDate, 40);
    if (!companyName && !position) continue;
    out.push({ companyName, position, country, startDate, endDate });
    if (out.length >= 15) break;
  }
  return out;
}

function validateFileMagicBytes(ext: string, buf: Buffer): string | null {
  if (buf.length === 0) return 'Uploaded resume file is empty.';
  if (ext === '.pdf') {
    if (buf.subarray(0, 4).toString('ascii') !== '%PDF') {
      return 'File does not appear to be a valid PDF document.';
    }
    return null;
  }
  if (ext === '.docx') {
    if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b || buf[2] !== 0x03 || buf[3] !== 0x04) {
      return 'File does not appear to be a valid DOCX document.';
    }
    return null;
  }
  if (ext === '.png') {
    if (
      buf.length < 8 ||
      buf[0] !== 0x89 ||
      buf[1] !== 0x50 ||
      buf[2] !== 0x4e ||
      buf[3] !== 0x47
    ) {
      return 'File does not appear to be a valid PNG image.';
    }
    return null;
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    if (buf.length < 3 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
      return 'File does not appear to be a valid JPEG image.';
    }
    return null;
  }
  if (ext === '.webp') {
    if (
      buf.length < 12 ||
      buf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
      buf.subarray(8, 12).toString('ascii') !== 'WEBP'
    ) {
      return 'File does not appear to be a valid WEBP image.';
    }
    return null;
  }
  if (ext === '.txt') {
    if (buf.includes(0x00)) {
      return 'Text resume contains invalid binary content.';
    }
    return null;
  }
  return 'Unsupported resume format.';
}

function getInlineMimeType(ext: string): string {
  switch (ext) {
    case '.pdf':
      return 'application/pdf';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    default:
      return 'application/octet-stream';
  }
}

async function tryExtractPdfTextServer(buf: Buffer): Promise<string> {
  try {
    const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = pdfjsLib.getDocument({
      data: new Uint8Array(buf),
      useSystemFonts: true,
      disableFontFace: true,
    });
    const doc = await task.promise;
    try {
      const limit = Math.min(doc.numPages, 12);
      const chunks: string[] = [];
      for (let i = 1; i <= limit; i++) {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        const text = content.items
          .map((item) =>
            'str' in item && typeof (item as { str?: unknown }).str === 'string'
              ? (item as { str: string }).str
              : ''
          )
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (text) chunks.push(text);
        page.cleanup();
      }
      return chunks.join('\n').slice(0, 60000).trim();
    } finally {
      await task.destroy();
    }
  } catch {
    return '';
  }
}

function isAllowedOriginOrAjax(req: Request): boolean {
  const xrw = req.headers['x-requested-with'];
  if (typeof xrw === 'string' && xrw.toLowerCase() === 'xmlhttprequest') {
    return true;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      return originHost === host;
    } catch {
      return false;
    }
  }
  return false;
}

function checkRateLimit(ipKey: string): boolean {
  const now = Date.now();
  const prev = (rateBuckets.get(ipKey) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (prev.length >= RATE_MAX_REQUESTS) {
    rateBuckets.set(ipKey, prev);
    return false;
  }
  prev.push(now);
  rateBuckets.set(ipKey, prev);
  return true;
}

function normalizeDriverLicense(raw: string): string {
  const v = raw.trim().toLowerCase();
  if (!v) return '';
  if (v.includes('ksa') || v.includes('saudi')) return 'Valid KSA';
  if (v.includes('uae') || v.includes('dubai') || v.includes('abu dhabi')) return 'Valid UAE';
  if (v.includes('gcc') || v.includes('qatar') || v.includes('bahrain') || v.includes('oman') || v.includes('kuwait')) {
    return 'Valid GCC';
  }
  if (v.includes('international')) return 'International';
  if (v.includes('home') || v.includes('valid') || v.includes('yes') || v.includes('license')) {
    return 'Home Country';
  }
  if (v === 'none' || v === 'no') return 'None';
  return sanitizeField(raw, 60);
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function normalizeBirthdayToIso(raw: string): string {
  const s = raw.trim();
  if (!s) return '';

  let m = s.match(/^(\d{4})[-/.\s](\d{1,2})[-/.\s](\d{1,2})$/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (isValidCalendarDate(y, mo, d)) return `${y}-${pad2(mo)}-${pad2(d)}`;
    return '';
  }

  m = s.match(/^(\d{1,2})[-/.\s,]+([A-Za-z]+)[-/. ,\s]+(\d{4})$/);
  if (m) {
    const d = Number(m[1]);
    const mo = MONTH_NAME_MAP[m[2].toLowerCase()];
    const y = Number(m[3]);
    if (mo && isValidCalendarDate(y, mo, d)) return `${y}-${pad2(mo)}-${pad2(d)}`;
    return '';
  }

  m = s.match(/^([A-Za-z]+)[-/. ,\s]+(\d{1,2})(?:st|nd|rd|th)?[-/. ,\s]+(\d{4})$/i);
  if (m) {
    const mo = MONTH_NAME_MAP[m[1].toLowerCase()];
    const d = Number(m[2]);
    const y = Number(m[3]);
    if (mo && isValidCalendarDate(y, mo, d)) return `${y}-${pad2(mo)}-${pad2(d)}`;
    return '';
  }

  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const y = Number(m[3]);
    if (a > 12 && isValidCalendarDate(y, b, a)) return `${y}-${pad2(b)}-${pad2(a)}`;
    if (b > 12 && isValidCalendarDate(y, a, b)) return `${y}-${pad2(a)}-${pad2(b)}`;
    if (isValidCalendarDate(y, b, a)) return `${y}-${pad2(b)}-${pad2(a)}`;
  }

  return '';
}

function calculateAgeFromBirthday(birthdayIso: string): string {
  const iso = normalizeBirthdayToIso(birthdayIso);
  if (!iso) return '';
  const [yStr, mStr, dStr] = iso.split('-');
  const birthYear = Number(yStr);
  const birthMonth = Number(mStr);
  const birthDay = Number(dStr);
  const now = new Date();
  let age = now.getFullYear() - birthYear;
  const currentMonth = now.getMonth() + 1;
  const currentDay = now.getDate();
  if (currentMonth < birthMonth || (currentMonth === birthMonth && currentDay < birthDay)) {
    age -= 1;
  }
  if (age < 14 || age > 95) return '';
  return String(age);
}

function getErrorStatus(err: unknown): number | undefined {
  if (err && typeof err === 'object' && 'status' in err && typeof (err as { status?: unknown }).status === 'number') {
    return (err as { status: number }).status;
  }
  return undefined;
}

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`TIMEOUT:${label}`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function runParseInteraction(
  ai: GoogleGenAI,
  inputBlocks: Array<
    | { type: 'text'; text: string }
    | { type: 'document'; mime_type: string; data: string }
    | { type: 'image'; mime_type: string; data: string }
  >,
  systemInstruction: string,
  responseSchema: Record<string, unknown>
) {
  // Primary: gemini-3.5-flash-lite (~1-2s latency, avoids proxy timeouts).
  // Fallback: gemini-helium if flash-lite hits a transient error.
  const models = [
    { id: 'gemini-3.5-flash-lite', timeoutMs: 22000 },
    { id: 'gemini-helium', timeoutMs: 22000 },
  ];

  let lastErr: unknown;
  for (let i = 0; i < models.length; i++) {
    const attemptModel = models[i];
    try {
      return await withTimeout(
        ai.interactions.create({
          model: attemptModel.id,
          input: inputBlocks,
          system_instruction: systemInstruction,
          generation_config: {
            thinking_level: 'minimal',
          },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: responseSchema,
          },
        }),
        attemptModel.timeoutMs,
        attemptModel.id
      );
    } catch (err) {
      lastErr = err;
      const status = getErrorStatus(err);
      const msg = err instanceof Error ? err.message : String(err);
      const isAuthError =
        status === 403 ||
        msg.includes('API_KEY_INVALID') ||
        msg.includes('PERMISSION_DENIED');
      if (isAuthError) throw err;
      if (i < models.length - 1) {
        console.warn(`Resume parser model ${attemptModel.id} failed (${status ?? msg}), trying fallback...`);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export function registerResumeParserRoutes(app: Express): void {
  const PARSE_SCHEMA: Record<string, unknown> = {
    type: 'object',
    properties: {
      candidateName: {
        type: 'string',
        description: 'Full name of the candidate in Title Case.',
      },
      nationality: {
        type: 'string',
        description:
          'Candidate nationality adjective (e.g. Indian, Filipino, Saudi, Pakistani) if stated, otherwise empty string.',
      },
      birthday: {
        type: 'string',
        description:
          'Candidate Date of Birth / Birthday formatted strictly as ISO YYYY-MM-DD (e.g. "1994-05-18") if explicitly stated on the CV, otherwise empty string.',
      },
      age: {
        type: 'string',
        description:
          'Candidate age in years (e.g. "32") from DOB or stated age on the CV, or empty string if not stated.',
      },
      totalYearsExperience: {
        type: 'string',
        description:
          'Total years of work experience (e.g. "8 years", "10+ years") from the CV, or empty string.',
      },
      education: {
        type: 'string',
        description:
          'Highest or primary educational degree/qualification from the CV (e.g. "B.E. Mechanical Engineering"), or empty string.',
      },
      email: {
        type: 'string',
        description: 'Primary email address, or empty string.',
      },
      contactNumber: {
        type: 'string',
        description: 'Primary mobile/phone number with country code if present, or empty string.',
      },
      driverLicense: {
        type: 'string',
        description:
          'Normalized driver license ("Valid KSA", "Valid UAE", "Valid GCC", "International", "Home Country", "None"), or empty string if not mentioned.',
      },
      currentLocation: {
        type: 'string',
        description: 'Current city and country if mentioned on the CV, or empty string.',
      },
      yearsExperience: {
        type: 'string',
        description: 'Approximate total years of work experience (e.g. "9 years"), or empty string.',
      },
      certifications: {
        type: 'array',
        items: { type: 'string' },
        description: 'Up to 6 key technical certifications, licenses, or degrees found in the resume.',
      },
      workHistory: {
        type: 'array',
        description:
          'Chronological employment / work history from the CV ordered from current or most recent employer first (up to 15 roles).',
        items: {
          type: 'object',
          properties: {
            companyName: {
              type: 'string',
              description: 'Employer / company name.',
            },
            position: {
              type: 'string',
              description: 'Job title / position held.',
            },
            country: {
              type: 'string',
              description: 'Country (or city, country) of the role, or empty string.',
            },
            startDate: {
              type: 'string',
              description: 'Start date (e.g., "03/2020" or "2020"), or empty string.',
            },
            endDate: {
              type: 'string',
              description: 'End date (e.g., "11/2023" or "Present" if ongoing), or empty string.',
            },
          },
          required: ['companyName', 'position', 'country', 'startDate', 'endDate'],
        },
      },
      recruitmentCvReviewRemarks: {
        type: 'string',
        description:
          'One concise factual summary line (under 200 characters): key certifications, industry background, and current location.',
      },
    },
    required: [
      'candidateName',
      'nationality',
      'birthday',
      'age',
      'totalYearsExperience',
      'education',
      'email',
      'contactNumber',
      'driverLicense',
      'currentLocation',
      'yearsExperience',
      'certifications',
      'workHistory',
      'recruitmentCvReviewRemarks',
    ],
  };

  async function executeParseAndRespond(
    res: Response,
    fileName: string,
    inputBlocks: Array<
      | { type: 'text'; text: string }
      | { type: 'document'; mime_type: string; data: string }
      | { type: 'image'; mime_type: string; data: string }
    >,
    systemInstruction: string
  ) {
    try {
      let parsed: Record<string, unknown> | null = null;
      let geminiError: unknown = null;
      let providerUsed: 'gemini' | 'online_backup' | 'offline_fallback' = 'gemini';

      // Tier 1 (Default): Gemini API
      if ((process.env.GEMINI_API_KEY || '').trim()) {
        try {
          const ai = getGeminiClient();
          const interaction = await runParseInteraction(
            ai,
            inputBlocks,
            systemInstruction,
            PARSE_SCHEMA
          );
          const rawJson = (interaction.output_text ?? '{}')
            .trim()
            .replace(/^```(?:json)?\s*/i, '')
            .replace(/\s*```$/, '');
          parsed = JSON.parse(rawJson) as Record<string, unknown>;
          providerUsed = 'gemini';
        } catch (err) {
          geminiError = err;
          console.warn(
            'CV Auto-Fill Tier 1 (Gemini) unavailable, switching to backup:',
            err instanceof Error ? err.message : err
          );
        }
      }

      const plainResumeText = extractResumeTextFromBlocks(inputBlocks);

      // Tier 2: Online Open-Source AI Backup (Groq / OpenRouter / Custom / Ollama)
      if (!parsed && plainResumeText.length >= 20) {
        const schemaHint =
          'Return JSON with exact keys: candidateName, nationality, birthday (YYYY-MM-DD or ""), age, totalYearsExperience, education, email, contactNumber, driverLicense, currentLocation, yearsExperience, certifications (string[]), workHistory ([{companyName, position, country, startDate, endDate}]), recruitmentCvReviewRemarks.';
        const backupRes = await callOnlineBackupAiJson({
          systemInstruction: `${systemInstruction}\n${schemaHint}`,
          userPrompt: `Extract candidate details from this Resume/CV:\n\n${plainResumeText}`,
        });
        if (backupRes) {
          parsed = backupRes.parsed;
          providerUsed = 'online_backup';
        }
      }

      // Tier 3: Built-In Offline Zero-Token Parser (always available online & offline)
      if (!parsed && plainResumeText.length >= 15) {
        parsed = parseResumeOfflineFallback(plainResumeText, fileName);
        providerUsed = 'offline_fallback';
      }

      if (!parsed) {
        if (geminiError) throw geminiError;
        res.status(503).json({
          error:
            'Scanned image-only CV requires primary AI vision, which is currently unavailable. Please upload a text PDF/DOCX or convert the scan using PDF Tools first.',
        });
        return;
      }

      const totalExp =
        sanitizeField(parsed.totalYearsExperience, 60) ||
        sanitizeField(parsed.yearsExperience, 60);
      const rawBirthday = sanitizeField(parsed.birthday, 40);
      const birthdayIso = normalizeBirthdayToIso(rawBirthday);
      const computedAge = birthdayIso
        ? calculateAgeFromBirthday(birthdayIso)
        : sanitizeField(parsed.age, 20);

      const result: ParsedResumeData = {
        candidateName: sanitizeField(parsed.candidateName, 140),
        nationality: sanitizeField(parsed.nationality, 80),
        birthday: birthdayIso || '',
        age: computedAge,
        totalYearsExperience: totalExp,
        education: sanitizeField(parsed.education, 240),
        email: sanitizeField(parsed.email, 160).toLowerCase(),
        contactNumber: sanitizeField(parsed.contactNumber, 60),
        driverLicense: normalizeDriverLicense(sanitizeField(parsed.driverLicense, 60)),
        recruitmentCvReviewRemarks: sanitizeField(parsed.recruitmentCvReviewRemarks, 260),
        currentLocation: sanitizeField(parsed.currentLocation, 120),
        yearsExperience: totalExp,
        certifications: sanitizeStringArray(parsed.certifications, 6, 80),
        workHistory: sanitizeWorkHistory(parsed.workHistory),
        fileName: sanitizeField(fileName, 180),
      };

      res.json({ data: result, provider: providerUsed });
    } catch (err) {
      const status = getErrorStatus(err);
      const msg = err instanceof Error ? err.message : 'Failed to parse resume.';
      console.error('Resume parser error:', status ?? '', msg);
      if (
        status === 403 ||
        msg.includes('API_KEY_INVALID') ||
        msg.includes('PERMISSION_DENIED')
      ) {
        res.status(502).json({
          error: 'Server API key is invalid or unauthorized. Please verify GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }
      if (msg.startsWith('TIMEOUT:')) {
        res.status(504).json({
          error: 'Resume parsing timed out on this file. Please click Retry, or enter details manually.',
        });
        return;
      }
      if (msg.includes('not configured')) {
        res.status(503).json({ error: msg });
        return;
      }
      if (status === 429 || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota')) {
        res.status(429).json({
          error: 'Resume parsing rate limit or quota reached. Please wait a moment and click Retry.',
        });
        return;
      }
      if (
        status === 503 ||
        status === 504 ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('high demand') ||
        msg.includes('overloaded')
      ) {
        res.status(503).json({
          error: 'The parsing service is temporarily busy. Please wait a few seconds and click Retry.',
        });
        return;
      }
      if (status === 400 || msg.includes('INVALID_ARGUMENT')) {
        res.status(400).json({
          error: 'This file could not be read by the parser. Please try a different PDF or image, or enter details manually.',
        });
        return;
      }
      res.status(500).json({ error: 'Unable to extract resume details. Please try another file or enter manually.' });
    }
  }

  app.post('/api/cv-tracker/parse-resume', (req: Request, res: Response) => {
    if (!isAllowedOriginOrAjax(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }

    const clientIp = (req.ip || req.socket.remoteAddress || 'unknown').toString();
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({ error: 'Too many resume parses. Please wait a minute and try again.' });
      return;
    }

    const currentYear = new Date().getFullYear();
    const systemInstruction = [
      'You are an HR recruitment assistant parsing an uploaded candidate file.',
      'The uploaded document may be a standalone Resume/CV OR a combined packet containing a Resume/CV plus supporting candidate documents (such as passport copies, national IDs/Iqama, degree certificates, training certificates, medical reports, visas, or employer experience letters).',
      'STRICT FOCUS RULE: Focus ONLY on the Resume / CV pages or Resume / CV section of the file.',
      'Do NOT extract contacts, emails, phone numbers, names, or addresses from passports, visas, medical clinics, universities, testing centers, or former employers on experience letters.',
      'Extract ONLY factual candidate details explicitly present in the Resume/CV:',
      '- candidateName: Candidate full name in clean Title Case (no honorifics like Mr./Ms./Eng.).',
      '- nationality: Candidate nationality adjective (e.g., "Indian", "Filipino", "Saudi", "Pakistani", "Egyptian", "British") if explicitly stated in the CV; otherwise "".',
      '- email: Candidate personal email from the CV header/contact section; otherwise "".',
      '- contactNumber: Candidate mobile/phone number from the CV header/contact section; otherwise "".',
      '- totalYearsExperience: Total years of professional experience stated in the CV or summed from CV work history dates (e.g., "8 years", "10+ years"); otherwise "".',
      '- driverLicense: Normalized driver license from the CV ("Valid KSA", "Valid UAE", "Valid GCC", "International", "Home Country", "None"), or "" if not mentioned in the CV.',
      '- education: Highest or primary educational qualification/degree from the CV (e.g., "B.E. Mechanical Engineering", "Diploma in Civil Engineering", max 200 chars); otherwise "".',
      '- birthday: Candidate Date of Birth / Birthday explicitly stated in the CV, formatted strictly as ISO YYYY-MM-DD (e.g., "1994-05-18"); otherwise "".',
      `- age: Candidate age in whole years (e.g., "32") calculated from birthday using current year ${currentYear} if birthday is stated, or stated age on the CV; otherwise "".`,
      '- workHistory: Array of employment history roles explicitly stated in the CV Work Experience section, ordered from current / most recent employer first (max 15): { companyName, position, country, startDate, endDate }. Use "Present" for ongoing current roles, and MM/YYYY or YYYY for dates.',
      '- recruitmentCvReviewRemarks: One concise factual line (max 200 chars) summarizing key technical certifications, inspection/industry background, and current location from the CV.',
      'STRICT EXCLUSION RULE: NEVER extract or guess Position Applied, Position Level, Departments, Priority, or SALT numbers — recruiters assign those manually.',
      'Never invent or fabricate missing values; return "" or [] if not clearly stated in the Resume/CV.',
    ].join(' ');

    const promptText =
      'Locate the Resume / CV section inside this uploaded file (ignoring any attached passport, ID, medical, visa, or certificate pages) and extract Candidate Name, Nationality, Email, Contact Number, Total Years of Experience, Driver License, Education, Birthday (YYYY-MM-DD), Age, Certifications, and Work Experience / Employment History (companyName, position, country, startDate, endDate). Leave out Position Applied, Position Level, Departments, Priority, and SALT Number.';

    const contentType = (req.headers['content-type'] || '').toLowerCase();
    if (contentType.includes('application/json')) {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const fileName = sanitizeField(body.fileName, 180) || 'resume.pdf';
      const extractedText = typeof body.extractedText === 'string' ? body.extractedText.trim().slice(0, 62000) : '';
      const rawImages = Array.isArray(body.pageImages) ? body.pageImages.slice(0, 5) : [];

      const inputBlocks: Array<
        | { type: 'text'; text: string }
        | { type: 'document'; mime_type: string; data: string }
        | { type: 'image'; mime_type: string; data: string }
      > = [];

      for (const img of rawImages) {
        if (!img || typeof img !== 'object') continue;
        const mime = sanitizeField((img as { mimeType?: unknown }).mimeType, 40).toLowerCase();
        const data = typeof (img as { data?: unknown }).data === 'string' ? (img as { data: string }).data.trim() : '';
        if (ALLOWED_IMAGE_MIMES.has(mime) && data.length > 0 && data.length <= 2_600_000) {
          inputBlocks.push({ type: 'image', mime_type: mime, data });
        }
      }

      if (extractedText.length < 20 && inputBlocks.length === 0) {
        res.status(400).json({ error: 'Could not extract readable CV text from this file.' });
        return;
      }

      inputBlocks.push({
        type: 'text',
        text: extractedText
          ? `${promptText}\n\n--- RESUME CONTENT ---\n${extractedText}`
          : promptText,
      });

      void executeParseAndRespond(res, fileName, inputBlocks, systemInstruction);
      return;
    }

    uploadResumeMemory.single('resume')(req, res, async (uploadErr) => {
      if (uploadErr) {
        res.status(400).json({
          error: uploadErr instanceof Error ? uploadErr.message : 'Resume upload failed.',
        });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Please select a resume file to upload.' });
        return;
      }

      const ext = path.extname(file.originalname || '').toLowerCase();
      const magicErr = validateFileMagicBytes(ext, file.buffer);
      if (magicErr) {
        res.status(400).json({ error: magicErr });
        return;
      }

      const inputBlocks: Array<
        | { type: 'text'; text: string }
        | { type: 'document'; mime_type: string; data: string }
        | { type: 'image'; mime_type: string; data: string }
      > = [];

      if (ext === '.docx') {
        const extracted = await mammoth.extractRawText({ buffer: file.buffer });
        const rawText = (extracted.value || '').trim();
        if (rawText.length < 20) {
          res.status(400).json({
            error:
              'Could not read text from this DOCX file (it may only contain embedded images). Please export it as a PDF and try again.',
          });
          return;
        }
        inputBlocks.push({
          type: 'text',
          text: `${promptText}\n\n--- RESUME CONTENT ---\n${rawText.slice(0, 60000)}`,
        });
      } else if (ext === '.txt') {
        const rawText = file.buffer.toString('utf8').trim();
        if (rawText.length < 20) {
          res.status(400).json({ error: 'The uploaded text resume is too short to parse.' });
          return;
        }
        inputBlocks.push({
          type: 'text',
          text: `${promptText}\n\n--- RESUME CONTENT ---\n${rawText.slice(0, 60000)}`,
        });
      } else if (ext === '.pdf') {
        const pdfText = await tryExtractPdfTextServer(file.buffer);
        if (pdfText.length >= 120) {
          inputBlocks.push({
            type: 'text',
            text: `${promptText}\n\n--- RESUME CONTENT ---\n${pdfText}`,
          });
        } else {
          inputBlocks.push({
            type: 'document',
            mime_type: 'application/pdf',
            data: file.buffer.toString('base64'),
          });
          inputBlocks.push({ type: 'text', text: promptText });
        }
      } else {
        inputBlocks.push({
          type: 'image',
          mime_type: getInlineMimeType(ext),
          data: file.buffer.toString('base64'),
        });
        inputBlocks.push({ type: 'text', text: promptText });
      }

      await executeParseAndRespond(res, file.originalname, inputBlocks, systemInstruction);
    });
  });
}
