import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import type { Express, Request, Response } from 'express';
import mammoth from 'mammoth';
import multer from 'multer';
import type {
  CVEvaluationResult,
  CertificateVerificationSummary,
  CriterionStatus,
  EmploymentCertificateCheck,
  FitRecommendation,
  FitTier,
  MustHaveCheck,
  VerificationCheckType,
  VerificationMatchStatus,
} from '../src/types/cvEvaluation.ts';
import {
  callOnlineBackupAiJson,
  evaluateCvOfflineFallback,
  extractResumeTextFromBlocks,
  type OfflineCriteriaInput,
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

// Sliding-window rate limiter per IP
const RATE_WINDOW_MS = 5 * 60 * 1000;
const RATE_MAX_REQUESTS = 60;
const rateBuckets = new Map<string, number[]>();

const uploadEvalMemory = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_RESUME_BYTES,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (ext === '.doc') {
      cb(
        new Error(
          'Legacy .doc files cannot be evaluated automatically. Please export or save the CV as .pdf or .docx.'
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

interface IncomingCriteriaPayload {
  positionTitle?: unknown;
  department?: unknown;
  minYearsExperience?: unknown;
  mustHaveCerts?: unknown;
  preferredCerts?: unknown;
  requiredSkills?: unknown;
  education?: unknown;
  clientApproval?: unknown;
  jobDescription?: unknown;
}

type InteractionInputBlock =
  | { type: 'text'; text: string }
  | { type: 'document'; mime_type: string; data: string }
  | { type: 'image'; mime_type: string; data: string };

function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('CV evaluation service is not configured (missing server API key).');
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

function sanitizeMultiline(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/\r\n/g, '\n').trim().slice(0, maxLen);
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

function clampScore(val: unknown): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function normalizeFitTier(val: unknown, score: number): FitTier {
  const s = typeof val === 'string' ? val.trim() : '';
  if (s === 'Strong Match' || s === 'Good Match' || s === 'Partial Match' || s === 'Weak Match') {
    return s;
  }
  if (score >= 82) return 'Strong Match';
  if (score >= 65) return 'Good Match';
  if (score >= 45) return 'Partial Match';
  return 'Weak Match';
}

function normalizeRecommendation(val: unknown, score: number): FitRecommendation {
  const s = typeof val === 'string' ? val.trim() : '';
  if (s === 'Shortlist' || s === 'Review' || s === 'Hold') return s;
  if (score >= 75) return 'Shortlist';
  if (score >= 50) return 'Review';
  return 'Hold';
}

function normalizeCriterionStatus(val: unknown): CriterionStatus {
  const s = typeof val === 'string' ? val.trim().toLowerCase() : '';
  if (s === 'met') return 'Met';
  if (s === 'partial') return 'Partial';
  return 'Missing';
}

function normalizeVerificationMatchStatus(val: unknown): VerificationMatchStatus {
  const s = typeof val === 'string' ? val.trim().toLowerCase() : '';
  if (s === 'matched' || s === 'match' || s === 'verified') return 'Matched';
  if (s === 'mismatch' || s === 'conflict' || s === 'not matched' || s === 'not match') {
    return 'Mismatch';
  }
  if (s === 'partial') return 'Partial';
  if (s.includes('missing')) return 'Missing Certificate';
  return 'Unverified';
}

function normalizeVerificationCheckType(val: unknown): VerificationCheckType {
  const s = typeof val === 'string' ? val.trim().toLowerCase() : '';
  if (s === 'education' || s === 'academic' || s === 'degree') return 'Education';
  if (s === 'certification' || s === 'training' || s === 'certificate' || s === 'approval') {
    return 'Certification';
  }
  return 'Employment';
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
      const limit = Math.min(doc.numPages, 25);
      const chunks: string[] = [];
      for (let i = 1; i <= limit; i++) {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        const text = content.items
          .map((item) => ('str' in item && typeof (item as { str?: unknown }).str === 'string' ? (item as { str: string }).str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (text) chunks.push(`[Page ${i}]\n${text}`);
        page.cleanup();
      }
      return chunks.join('\n\n').slice(0, 82000).trim();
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
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '')
    .toString()
    .split(',')[0]
    .trim();
  if (origin && host) {
    try {
      return new URL(origin).host === host;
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

function getErrorStatus(err: unknown): number | undefined {
  if (
    err &&
    typeof err === 'object' &&
    'status' in err &&
    typeof (err as { status?: unknown }).status === 'number'
  ) {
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

async function runEvaluationInteraction(
  ai: GoogleGenAI,
  inputBlocks: InteractionInputBlock[],
  systemInstruction: string,
  responseSchema: Record<string, unknown>
) {
  const models = [
    { id: 'gemini-3.5-flash-lite', timeoutMs: 26000 },
    { id: 'gemini-helium', timeoutMs: 14000 },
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
            thinking_level: 'low',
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
        console.warn(`CV evaluator model ${attemptModel.id} failed (${status ?? msg}), trying fallback...`);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

const EVALUATION_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    overallScore: { type: 'number', description: 'Overall fit score from 0 to 100.' },
    fitTier: {
      type: 'string',
      enum: ['Strong Match', 'Good Match', 'Partial Match', 'Weak Match'],
    },
    recommendation: {
      type: 'string',
      enum: ['Shortlist', 'Review', 'Hold'],
    },
    candidateNameDetected: {
      type: 'string',
      description: 'Candidate name as written on the CV, or empty string.',
    },
    totalYearsDetected: {
      type: 'string',
      description: 'Estimated total relevant experience stated in the CV (e.g. "9 years").',
    },
    summary: {
      type: 'string',
      description:
        '1-2 concise recruiter summary sentences focused strictly on the candidate roles, years of experience, domain/client fit, and core strengths or skill gaps for the target role. Do NOT state that certificate files are unattached here (keep attachment status in certificateVerification).',
    },
    categoryScores: {
      type: 'object',
      properties: {
        experience: { type: 'number' },
        certifications: { type: 'number' },
        technicalSkills: { type: 'number' },
        education: { type: 'number' },
        clientRelevance: { type: 'number' },
      },
      required: [
        'experience',
        'certifications',
        'technicalSkills',
        'education',
        'clientRelevance',
      ],
    },
    mustHaveChecks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          criterion: { type: 'string' },
          status: { type: 'string', enum: ['Met', 'Partial', 'Missing'] },
          evidence: { type: 'string' },
        },
        required: ['criterion', 'status', 'evidence'],
      },
    },
    strengths: {
      type: 'array',
      items: { type: 'string' },
    },
    gaps: {
      type: 'array',
      items: { type: 'string' },
    },
    interviewQuestions: {
      type: 'array',
      items: { type: 'string' },
    },
    certificateVerification: {
      type: 'object',
      description:
        'Cross-verification comparing employment history (employers, job titles, years), education (university/institute, degree/diploma, graduation year), and technical certifications written in the CV against any certificate / degree / experience-letter pages attached in the same PDF or supporting documents.',
      properties: {
        certificatesDetectedInFile: {
          type: 'boolean',
          description:
            'True if any employment/experience letter, degree/diploma/education certificate, trade certificate, or approval card pages were found attached alongside or after the CV.',
        },
        certificatePagesDetected: {
          type: 'string',
          description:
            'Summary of which pages or filenames contain certificates (e.g. "Pages 4-11" or "No certificates or training attached").',
        },
        verdict: {
          type: 'string',
          description:
            '1-2 clear sentences summarizing whether employment titles, education qualifications, experience years, and certifications match attached certificates or if mismatches/missing certificates were found.',
        },
        employmentChecks: {
          type: 'array',
          description:
            'One entry per claimed employer/role, education degree/diploma, or key certification when certificates are attached, comparing CV claim & dates against attached certificate/degree/letter.',
          items: {
            type: 'object',
            properties: {
              checkType: {
                type: 'string',
                enum: ['Employment', 'Education', 'Certification'],
              },
              employerOrIssuer: {
                type: 'string',
                description:
                  'Employer name (for Employment), University/Institute (for Education), or Issuing Body (for Certification).',
              },
              cvPositionTitle: {
                type: 'string',
                description:
                  'Job title claimed on CV, OR Degree/Diploma & major claimed on CV (e.g. "B.E. Mechanical Engineering"), OR Certification claimed.',
              },
              cvPeriodAndYears: {
                type: 'string',
                description: 'Employment dates/years OR graduation year/study period claimed on CV.',
              },
              certificatePositionTitle: {
                type: 'string',
                description:
                  'Position/designation, Degree/Diploma title, or Certification printed on the attached certificate, or "No certificate attached".',
              },
              certificatePeriodAndYears: {
                type: 'string',
                description:
                  'Dates/duration or graduation year printed on the attached certificate, or "Not available".',
              },
              certificateEvidence: {
                type: 'string',
                description:
                  'Specific certificate citation including page number/file if available.',
              },
              status: {
                type: 'string',
                enum: ['Matched', 'Mismatch', 'Partial', 'Missing Certificate', 'Unverified'],
              },
              discrepancyNote: {
                type: 'string',
                description:
                  'Clear explanation of any conflict (e.g. "CV claims Mechanical Inspector (2020-2024), certificate states Technician" or "CV claims B.E. Mechanical (2016), certificate states Diploma in Mechanical (2015)") or missing document.',
              },
            },
            required: [
              'checkType',
              'employerOrIssuer',
              'cvPositionTitle',
              'cvPeriodAndYears',
              'certificatePositionTitle',
              'certificatePeriodAndYears',
              'certificateEvidence',
              'status',
              'discrepancyNote',
            ],
          },
        },
        missingCertificates: {
          type: 'array',
          description:
            'List of employment experience letters, education degree/diploma certificates, trade/inspection certificates, or client approvals claimed in the CV or required for the role that have NO certificate attached.',
          items: { type: 'string' },
        },
      },
      required: [
        'certificatesDetectedInFile',
        'certificatePagesDetected',
        'verdict',
        'employmentChecks',
        'missingCertificates',
      ],
    },
  },
  required: [
    'overallScore',
    'fitTier',
    'recommendation',
    'candidateNameDetected',
    'totalYearsDetected',
    'summary',
    'categoryScores',
    'mustHaveChecks',
    'strengths',
    'gaps',
    'interviewQuestions',
    'certificateVerification',
  ],
};

async function evaluateWithBlocks(params: {
  res: Response;
  inputBlocks: InteractionInputBlock[];
  fileName: string;
  positionTitle: string;
  hasCustomCriteria: boolean;
  systemInstruction: string;
  offlineCriteria: OfflineCriteriaInput;
}): Promise<void> {
  const {
    res,
    inputBlocks,
    fileName,
    positionTitle,
    hasCustomCriteria,
    systemInstruction,
    offlineCriteria,
  } = params;
  try {
    let parsed: Record<string, unknown> | null = null;
    let geminiError: unknown = null;
    let providerUsed: 'gemini' | 'online_backup' | 'offline_fallback' = 'gemini';

    // Tier 1 (Default): Gemini API
    if ((process.env.GEMINI_API_KEY || '').trim()) {
      try {
        const ai = getGeminiClient();
        const interaction = await runEvaluationInteraction(
          ai,
          inputBlocks,
          systemInstruction,
          EVALUATION_SCHEMA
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
          'CV Fit Evaluator Tier 1 (Gemini) unavailable, switching to backup:',
          err instanceof Error ? err.message : err
        );
      }
    }

    const plainResumeText = extractResumeTextFromBlocks(inputBlocks);

    // Tier 2: Online Open-Source AI Backup (Groq / OpenRouter / Custom / Ollama)
    if (!parsed && plainResumeText.length >= 20) {
      const textPrompt = inputBlocks
        .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
        .map((b) => b.text)
        .join('\n\n');
      const jsonKeysHint =
        'Return a single valid JSON object with keys: overallScore (0-100), fitTier ("Strong Match"|"Good Match"|"Partial Match"|"Weak Match"), recommendation ("Shortlist"|"Review"|"Hold"), candidateNameDetected, totalYearsDetected, summary, categoryScores ({experience, certifications, technicalSkills, education, clientRelevance}), mustHaveChecks ([{criterion, status, evidence}]), strengths (string[]), gaps (string[]), interviewQuestions (string[]), certificateVerification ({certificatesDetectedInFile, certificatePagesDetected, verdict, employmentChecks, missingCertificates}).';
      const backupRes = await callOnlineBackupAiJson({
        systemInstruction: `${systemInstruction}\n${jsonKeysHint}`,
        userPrompt: textPrompt,
      });
      if (backupRes) {
        parsed = backupRes.parsed;
        providerUsed = 'online_backup';
      }
    }

    // Tier 3: Built-In Offline Zero-Token Evaluator (always available online & offline)
    if (!parsed && plainResumeText.length >= 15) {
      const offlineResult = evaluateCvOfflineFallback({
        rawText: plainResumeText,
        fileName: sanitizeField(fileName, 180),
        criteria: offlineCriteria,
      });
      res.json({ data: offlineResult, provider: 'offline_fallback' });
      return;
    }

    if (!parsed) {
      if (geminiError) throw geminiError;
      res.status(503).json({
        error:
          'Scanned image-only CV requires primary AI vision, which is currently unavailable. Please upload a text PDF/DOCX or convert the scan using PDF Tools first.',
      });
      return;
    }

    const overallScore = clampScore(parsed.overallScore);
    const rawCats = (parsed.categoryScores && typeof parsed.categoryScores === 'object'
      ? parsed.categoryScores
      : {}) as Record<string, unknown>;

    const mustHaveChecks: MustHaveCheck[] = Array.isArray(parsed.mustHaveChecks)
      ? parsed.mustHaveChecks
          .slice(0, 15)
          .map((item) => {
            const obj = (item && typeof item === 'object' ? item : {}) as Record<
              string,
              unknown
            >;
            const criterion = sanitizeField(obj.criterion, 160);
            if (!criterion) return null;
            return {
              criterion,
              status: normalizeCriterionStatus(obj.status),
              evidence: sanitizeField(obj.evidence, 240) || 'Not clearly stated in CV.',
            };
          })
          .filter((x): x is MustHaveCheck => x !== null)
      : [];

      const rawVerification = (
        parsed.certificateVerification && typeof parsed.certificateVerification === 'object'
          ? parsed.certificateVerification
          : {}
      ) as Record<string, unknown>;

      const employmentChecks: EmploymentCertificateCheck[] = Array.isArray(
        rawVerification.employmentChecks
      )
        ? rawVerification.employmentChecks
            .slice(0, 15)
            .map((item): EmploymentCertificateCheck | null => {
              const obj = (item && typeof item === 'object' ? item : {}) as Record<
                string,
                unknown
              >;
              const employerOrIssuer = sanitizeField(obj.employerOrIssuer, 160);
              const cvPositionTitle = sanitizeField(obj.cvPositionTitle, 140);
              if (!employerOrIssuer && !cvPositionTitle) return null;
              return {
                checkType: normalizeVerificationCheckType(obj.checkType),
                employerOrIssuer: employerOrIssuer || 'Employer / Institution / Issuer',
                cvPositionTitle: cvPositionTitle || 'Not stated in CV',
                cvPeriodAndYears: sanitizeField(obj.cvPeriodAndYears, 90) || 'Not specified',
                certificatePositionTitle:
                  sanitizeField(obj.certificatePositionTitle, 140) || 'No certificate attached',
                certificatePeriodAndYears:
                  sanitizeField(obj.certificatePeriodAndYears, 90) || 'Not available',
                certificateEvidence:
                  sanitizeField(obj.certificateEvidence, 220) || 'No attached certificate found.',
                status: normalizeVerificationMatchStatus(obj.status),
                discrepancyNote: sanitizeField(obj.discrepancyNote, 260),
              };
            })
            .filter((x): x is EmploymentCertificateCheck => x !== null)
        : [];

      const missingCertificates = sanitizeStringArray(rawVerification.missingCertificates, 15, 180);
      const certificatesDetectedInFile = Boolean(rawVerification.certificatesDetectedInFile);
      const effectiveEmploymentChecks = !certificatesDetectedInFile ? [] : employmentChecks;
      const verifiedCount = effectiveEmploymentChecks.filter((c) => c.status === 'Matched').length;
      const mismatchCount = effectiveEmploymentChecks.filter((c) => c.status === 'Mismatch').length;
      const missingCheckCount = effectiveEmploymentChecks.filter(
        (c) => c.status === 'Missing Certificate' || c.status === 'Unverified'
      ).length;

      const certificateVerification: CertificateVerificationSummary = {
        certificatesDetectedInFile,
        certificatePagesDetected:
          sanitizeField(rawVerification.certificatePagesDetected, 160) ||
          (certificatesDetectedInFile
            ? 'Detected inside candidate document'
            : 'No certificates or training attached'),
        verifiedCount,
        mismatchCount,
        missingCount: certificatesDetectedInFile
          ? Math.max(missingCheckCount, missingCertificates.length)
          : missingCertificates.length,
        verdict:
          sanitizeField(rawVerification.verdict, 400) ||
          (!certificatesDetectedInFile
            ? 'No experience or training certificates attached with this CV. Attach certificates below to verify roles, dates, and credentials.'
            : mismatchCount > 0
              ? `Found ${mismatchCount} position or duration mismatch(es) between CV and attached certificates.`
              : missingCheckCount > 0 || missingCertificates.length > 0
                ? 'Some claimed employers or credentials do not have supporting certificates attached.'
                : 'No certificate discrepancies detected.'),
        employmentChecks: effectiveEmploymentChecks,
        missingCertificates,
      };

      const result: CVEvaluationResult = {
      overallScore,
      fitTier: normalizeFitTier(parsed.fitTier, overallScore),
      recommendation: normalizeRecommendation(parsed.recommendation, overallScore),
      evaluatedPosition: positionTitle,
      usedCriteriaTitle: hasCustomCriteria
        ? `${positionTitle} (Saved Criteria)`
        : `${positionTitle} (Industry Standard)`,
      usedCriteriaMode: hasCustomCriteria ? 'custom' : 'industry_standard',
      candidateNameDetected: sanitizeField(parsed.candidateNameDetected, 140),
      totalYearsDetected: sanitizeField(parsed.totalYearsDetected, 60),
      summary: sanitizeField(parsed.summary, 500),
      categoryScores: {
        experience: clampScore(rawCats.experience),
        certifications: clampScore(rawCats.certifications),
        technicalSkills: clampScore(rawCats.technicalSkills),
        education: clampScore(rawCats.education),
        clientRelevance: clampScore(rawCats.clientRelevance),
      },
      mustHaveChecks,
      strengths: sanitizeStringArray(parsed.strengths, 6, 200),
      gaps: sanitizeStringArray(parsed.gaps, 6, 200),
      interviewQuestions: sanitizeStringArray(parsed.interviewQuestions, 3, 240),
      certificateVerification,
      fileName: sanitizeField(fileName, 180),
      evaluatedAt: new Date().toISOString(),
    };

    res.json({ data: result, provider: providerUsed });
  } catch (err) {
    const status = getErrorStatus(err);
    const msg = err instanceof Error ? err.message : 'Failed to evaluate CV.';
    console.error('CV evaluator error:', status ?? '', msg);
    if (
      status === 403 ||
      msg.includes('API_KEY_INVALID') ||
      msg.includes('PERMISSION_DENIED')
    ) {
      res.status(502).json({
        error:
          'Server API key is invalid or unauthorized. Please verify GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }
    if (msg.startsWith('TIMEOUT:')) {
      res.status(504).json({
        error:
          'CV evaluation took too long to respond. Please click Evaluate again or try a smaller PDF/DOCX file.',
      });
      return;
    }
    if (msg.includes('not configured')) {
      res.status(503).json({ error: msg });
      return;
    }
    if (status === 429 || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota')) {
      res.status(429).json({
        error: 'CV evaluation rate limit or quota reached. Please wait a moment and retry.',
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
        error: 'The evaluation service is temporarily busy. Please wait a few seconds and retry.',
      });
      return;
    }
    if (status === 400 || msg.includes('INVALID_ARGUMENT')) {
      res.status(400).json({
        error:
          'This resume file could not be read by the evaluator. Try exporting it as a clean PDF or DOCX.',
      });
      return;
    }
    res
      .status(500)
      .json({ error: 'Unable to evaluate this CV right now. Please try another file or retry.' });
  }
}

function buildCriteriaContext(params: {
  criteriaRaw: unknown;
  positionFallbackRaw: unknown;
  departmentFallbackRaw: unknown;
}):
  | { error: string }
  | {
      positionTitle: string;
      hasCustomCriteria: boolean;
      promptPrefix: string;
      systemInstruction: string;
      offlineCriteria: OfflineCriteriaInput;
    } {
  const positionFallback = sanitizeField(params.positionFallbackRaw, 160);
  const departmentFallback = sanitizeField(params.departmentFallbackRaw, 120);

  let criteriaObj: IncomingCriteriaPayload | null = null;
  if (typeof params.criteriaRaw === 'string' && params.criteriaRaw.trim()) {
    try {
      const parsed = JSON.parse(params.criteriaRaw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        criteriaObj = parsed as IncomingCriteriaPayload;
      }
    } catch {
      return { error: 'Invalid criteria JSON payload.' };
    }
  } else if (
    params.criteriaRaw &&
    typeof params.criteriaRaw === 'object' &&
    !Array.isArray(params.criteriaRaw)
  ) {
    criteriaObj = params.criteriaRaw as IncomingCriteriaPayload;
  }

  const positionTitle =
    sanitizeField(criteriaObj?.positionTitle, 160) || positionFallback;
  const department =
    sanitizeField(criteriaObj?.department, 120) || departmentFallback;
  const minYearsExperience = sanitizeField(criteriaObj?.minYearsExperience, 60);
  const mustHaveCerts = sanitizeStringArray(criteriaObj?.mustHaveCerts, 25, 100);
  const preferredCerts = sanitizeStringArray(criteriaObj?.preferredCerts, 25, 100);
  const requiredSkills = sanitizeStringArray(criteriaObj?.requiredSkills, 30, 120);
  const education = sanitizeField(criteriaObj?.education, 240);
  const clientApproval = sanitizeField(criteriaObj?.clientApproval, 240);
  const jobDescription = sanitizeMultiline(criteriaObj?.jobDescription, 5000);

  if (!positionTitle) {
    return {
      error: 'Please enter a target Position Title or select a saved Role Criteria profile.',
    };
  }

  const hasCustomCriteria = Boolean(
    criteriaObj &&
      (minYearsExperience ||
        mustHaveCerts.length > 0 ||
        preferredCerts.length > 0 ||
        requiredSkills.length > 0 ||
        education ||
        clientApproval ||
        jobDescription)
  );

  const criteriaBlock = hasCustomCriteria
    ? [
        `TARGET POSITION: ${positionTitle}`,
        department ? `DEPARTMENT: ${department}` : '',
        minYearsExperience ? `MINIMUM YEARS EXPERIENCE: ${minYearsExperience}` : '',
        mustHaveCerts.length > 0 ? `MUST-HAVE CERTIFICATIONS: ${mustHaveCerts.join(', ')}` : '',
        preferredCerts.length > 0
          ? `PREFERRED CERTIFICATIONS: ${preferredCerts.join(', ')}`
          : '',
        requiredSkills.length > 0
          ? `REQUIRED TECHNICAL SKILLS & EXPERIENCE: ${requiredSkills.join('; ')}`
          : '',
        education ? `EDUCATION REQUIREMENT: ${education}` : '',
        clientApproval ? `CLIENT / APPROVAL REQUIREMENT: ${clientApproval}` : '',
        jobDescription ? `JOB DESCRIPTION / ADDITIONAL NOTES:\n${jobDescription}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    : [
        `TARGET POSITION: ${positionTitle}`,
        department ? `DEPARTMENT: ${department}` : '',
        `NO CUSTOM CRITERIA PROVIDED: Benchmark strictly against realistic international and GCC Engineering / Construction / Oil & Gas / TIC industry expectations for THIS specific role ("${positionTitle}"). Match requirements to the actual discipline: inspection/engineering roles emphasize API/CSWIP/NDT/engineering degrees and approvals; HR/Recruitment/Talent Acquisition/Coordinator/Admin roles emphasize end-to-end sourcing, visa/POLO/mobilization & labor-law compliance, stakeholder/agency management, HRIS/ATS & reporting, and relevant degree/HR trainings (do NOT penalize non-technical roles for lacking inspection licenses or optional memberships like SHRM/CIPD).`,
      ]
        .filter(Boolean)
        .join('\n');

  const systemInstruction = [
    'You are a senior technical recruiter and lead compliance assessor for an international Engineering, Construction, Oil & Gas, and TIC services company (GCC & global projects).',
    'Objectively evaluate how strong the candidate CV is against the target position and criteria.',
    'STRICT EVIDENCE RULE: Base every claim, check, strength, gap, and score STRICTLY on factual evidence explicitly written in the CV and attached certificate pages. Never invent credentials.',
    'SCORING INDEPENDENCE RULE (CRITICAL): Evaluate overallScore, fitTier, recommendation, categoryScores, mustHaveChecks, strengths, gaps, and summary STRICTLY on the candidate qualifications, roles, years of experience, skills, education, and trainings WRITTEN in the CV. Resumes during initial screening normally do NOT include scanned attachments. NEVER reduce overallScore, categoryScores, or mustHaveChecks—and NEVER complain about missing scanned files in summary or gaps—simply because experience letters, diplomas, or certificates are not attached to the PDF. Report unattached documents ONLY inside certificateVerification.',
    'CONTRADICTION PENALTY RULE: Only reduce overallScore or flag a discrepancy in gaps/summary if an ATTACHED certificate directly CONTRADICTS the CV (e.g., CV claims "Mechanical Inspector" while attached certificate proves "Technician", or CV claims "Bachelor Degree" while attached certificate proves "Diploma").',
    'CERTIFICATE, EMPLOYMENT & EDUCATION CROSS-CHECK: Candidate PDFs sometimes include scanned or text employment experience letters, education degree/diploma/transcript certificates, and trade/inspection certificates on later pages (plus any separate supporting files):',
    '- CASE 1 (NO CERTIFICATES ATTACHED): If the file contains ONLY the CV/resume with NO attached experience letters, education degrees/diplomas, or training/qualification certificates anywhere in the pages or separate files, set certificatesDetectedInFile to false, certificatePagesDetected to "No certificates or training attached", employmentChecks to [] (empty array), verdict to "No experience, education, or training certificates attached with this CV.", and list key claimed employers, degrees/diplomas, and certifications needing proof in missingCertificates.',
    '- CASE 2 (CERTIFICATES ATTACHED): Cross-check THREE categories using checkType ("Employment" | "Education" | "Certification") against attached certificate pages/files:',
    '  1) Employment: Compare EVERY claimed employer, job position title, and employment period/years.',
    '  2) Education: Compare claimed degree/diploma level & major, university/institute name, and graduation year/dates against attached degree/diploma/marksheet certificates.',
    '  3) Certification/Training: Compare key trade/inspection or professional certifications and validity/dates against attached certificates.',
    '  * If CV claims a higher/different role title, different degree level/major, or different years/dates than an attached certificate, set status to "Mismatch" and clearly explain the discrepancy with page/file evidence.',
    '  * If CV claims an employer, degree/diploma, or key certification while other certificates exist, but no certificate covers that item, set status to "Missing Certificate" and list it in missingCertificates.',
    '  * If title/degree, employer/institution, and dates match an attached certificate, set status to "Matched" and cite the page/certificate.',
    'SCORING RUBRIC & CALIBRATION: Score each category (0-100) consistently across closely related role titles (e.g., Recruitment Specialist, Recruitment Officer, Talent Acquisition, Recruitment Coordinator):',
    '- Keep overallScore closely aligned with the weighted categoryScores: experience (35%), technicalSkills (25%), clientRelevance (20%), certifications (10%, or 25% when custom criteria/role mandates statutory licenses), education (10%).',
    '- For roles without mandatory statutory licenses (e.g., Recruitment, Talent Acquisition, Coordinator, Admin), score certifications fairly based on relevant degree, specialized trainings/certificates, and regulatory compliance mastery (e.g., visa/POLO/labor law/mobilization) written in the CV.',
    '- 82-100 Strong Match (Shortlist): Meets or exceeds experience depth with direct role responsibilities, strong industry/regional alignment (e.g., Saudi/GCC, Aramco/Ma\'aden/SABIC/TIC), and relevant education/skills.',
    '- 65-81 Good Match (Shortlist): Solid relevant experience and skills covering most core responsibilities with only minor gaps.',
    '- 45-64 Partial Match (Review): Transferable background or partial years/scope missing key role requirements.',
    '- 0-44 Weak Match (Hold): Unrelated background or far below required experience.',
    'mustHaveChecks: Include every custom requirement/cert/education, or 4-6 core realistic role requirements if none provided, with status Met/Partial/Missing based strictly on CV text (plus contradiction check if certificates are attached).',
  ].join(' ');

  const promptPrefix = `Evaluate this candidate's CV and cross-verify their claimed employment history (titles & years), education (degrees/diplomas, university/institute & graduation years), and certifications against any attached certificate pages in this file (or supporting documents) and return structured JSON.\n\n--- EVALUATION CRITERIA ---\n${criteriaBlock}`;

  return {
    positionTitle,
    hasCustomCriteria,
    promptPrefix,
    systemInstruction,
    offlineCriteria: {
      positionTitle,
      department,
      minYearsExperience,
      mustHaveCerts,
      preferredCerts,
      requiredSkills,
      education,
      clientApproval,
      jobDescription,
      hasCustomCriteria,
    },
  };
}

export function registerCvEvaluatorRoutes(app: Express): void {
  app.post('/api/cv-tracker/evaluate-resume', (req: Request, res: Response) => {
    if (!isAllowedOriginOrAjax(req)) {
      res.status(403).json({ error: 'Invalid request origin.' });
      return;
    }

    const clientIp = (req.ip || req.socket.remoteAddress || 'unknown').toString();
    if (!checkRateLimit(clientIp)) {
      res
        .status(429)
        .json({ error: 'Too many CV evaluations. Please wait a minute and try again.' });
      return;
    }

    const contentType = (req.headers['content-type'] || '').toLowerCase();

    // Fast path: pre-extracted JSON payload (tiny, ~1-2s Gemini response)
    if (contentType.includes('application/json')) {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const fileName = sanitizeField(body.fileName, 180) || 'candidate_resume.pdf';
      const extractedText = sanitizeMultiline(body.extractedText, 85000);
      const rawImages = Array.isArray(body.pageImages) ? body.pageImages.slice(0, 14) : [];

      const criteriaRes = buildCriteriaContext({
        criteriaRaw: body.criteria,
        positionFallbackRaw: body.positionFallback,
        departmentFallbackRaw: body.departmentFallback,
      });
      if ('error' in criteriaRes) {
        res.status(400).json({ error: criteriaRes.error });
        return;
      }

      const inputBlocks: InteractionInputBlock[] = [];
      for (const img of rawImages) {
        if (!img || typeof img !== 'object') continue;
        const mime = sanitizeField((img as { mimeType?: unknown }).mimeType, 40).toLowerCase();
        const data = typeof (img as { data?: unknown }).data === 'string' ? (img as { data: string }).data.trim() : '';
        if (ALLOWED_IMAGE_MIMES.has(mime) && data.length > 0 && data.length <= 2_600_000) {
          inputBlocks.push({ type: 'image', mime_type: mime, data });
        }
      }

      if (extractedText.length < 20 && inputBlocks.length === 0) {
        res.status(400).json({
          error: 'Could not find readable CV content in this file. Try a clearer PDF, DOCX, or image.',
        });
        return;
      }

      inputBlocks.push({
        type: 'text',
        text: extractedText
          ? `${criteriaRes.promptPrefix}\n\n--- RESUME CONTENT ---\n${extractedText}`
          : criteriaRes.promptPrefix,
      });

      void evaluateWithBlocks({
        res,
        inputBlocks,
        fileName,
        positionTitle: criteriaRes.positionTitle,
        hasCustomCriteria: criteriaRes.hasCustomCriteria,
        systemInstruction: criteriaRes.systemInstruction,
        offlineCriteria: criteriaRes.offlineCriteria,
      });
      return;
    }

    // Standard multipart upload path
    uploadEvalMemory.single('resume')(req, res, async (uploadErr) => {
      if (uploadErr) {
        res.status(400).json({
          error: uploadErr instanceof Error ? uploadErr.message : 'Resume upload failed.',
        });
        return;
      }

      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Please select a resume file to evaluate.' });
        return;
      }

      const ext = path.extname(file.originalname || '').toLowerCase();
      const magicErr = validateFileMagicBytes(ext, file.buffer);
      if (magicErr) {
        res.status(400).json({ error: magicErr });
        return;
      }

      const criteriaRes = buildCriteriaContext({
        criteriaRaw: req.body?.criteria,
        positionFallbackRaw: req.body?.positionFallback,
        departmentFallbackRaw: req.body?.departmentFallback,
      });
      if ('error' in criteriaRes) {
        res.status(400).json({ error: criteriaRes.error });
        return;
      }

      const inputBlocks: InteractionInputBlock[] = [];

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
          text: `${criteriaRes.promptPrefix}\n\n--- RESUME CONTENT ---\n${rawText.slice(0, 65000)}`,
        });
      } else if (ext === '.txt') {
        const rawText = file.buffer.toString('utf8').trim();
        if (rawText.length < 20) {
          res.status(400).json({ error: 'The uploaded text resume is too short to evaluate.' });
          return;
        }
        inputBlocks.push({
          type: 'text',
          text: `${criteriaRes.promptPrefix}\n\n--- RESUME CONTENT ---\n${rawText.slice(0, 65000)}`,
        });
      } else if (ext === '.pdf') {
        // Extract PDF text on server first so text PDFs evaluate in ~1-2s
        const pdfText = await tryExtractPdfTextServer(file.buffer);
        if (pdfText.length >= 120) {
          inputBlocks.push({
            type: 'text',
            text: `${criteriaRes.promptPrefix}\n\n--- RESUME CONTENT ---\n${pdfText}`,
          });
        } else {
          inputBlocks.push({
            type: 'document',
            mime_type: 'application/pdf',
            data: file.buffer.toString('base64'),
          });
          inputBlocks.push({ type: 'text', text: criteriaRes.promptPrefix });
        }
      } else {
        inputBlocks.push({
          type: 'image',
          mime_type: getInlineMimeType(ext),
          data: file.buffer.toString('base64'),
        });
        inputBlocks.push({ type: 'text', text: criteriaRes.promptPrefix });
      }

      await evaluateWithBlocks({
        res,
        inputBlocks,
        fileName: file.originalname,
        positionTitle: criteriaRes.positionTitle,
        hasCustomCriteria: criteriaRes.hasCustomCriteria,
        systemInstruction: criteriaRes.systemInstruction,
        offlineCriteria: criteriaRes.offlineCriteria,
      });
    });
  });
}
