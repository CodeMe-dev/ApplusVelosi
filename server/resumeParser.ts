import path from 'node:path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { Express, Request, Response } from 'express';
import mammoth from 'mammoth';
import multer from 'multer';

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

// Simple sliding-window rate limiter per IP (max 25 parses per 5 minutes)
const RATE_WINDOW_MS = 5 * 60 * 1000;
const RATE_MAX_REQUESTS = 25;
const rateBuckets = new Map<string, number[]>();

export interface ParsedResumeData {
  candidateName: string;
  nationality: string;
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

async function callGeminiWithRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isTransient = msg.includes('429') || msg.includes('503') || msg.includes('UNAVAILABLE');
    if (!isTransient) throw err;
    await new Promise((r) => setTimeout(r, 900));
    return await fn();
  }
}

export function registerResumeParserRoutes(app: Express): void {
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

      try {
        const ai = getGeminiClient();

        const currentYear = new Date().getFullYear();
        const systemInstruction = [
          'You are an HR recruitment assistant parsing an uploaded candidate file.',
          'The uploaded document may be a standalone Resume/CV OR a combined packet containing a Resume/CV plus supporting candidate documents (such as passport copies, national IDs/Iqama, degree certificates, training certificates, medical reports, visas, or employer experience letters).',
          'STRICT FOCUS RULE: Focus ONLY on the Resume / CV pages or Resume / CV section of the file.',
          'Do NOT extract contacts, emails, phone numbers, names, or addresses from passports, visas, medical clinics, universities, testing centers, or former employers on experience letters.',
          'Extract ONLY factual candidate details explicitly present in the Resume/CV:',
          '- candidateName: Candidate full name in clean Title Case (no honorifics like Mr./Ms./Eng.).',
          '- nationality: Candidate nationality adjective (e.g., "Indian", "Filipino", "Saudi", "Pakistani", "Egyptian", "British") if explicitly stated in the CV; otherwise "".',
          `- age: Candidate age (e.g., "32") if explicitly stated in the CV or accurately calculated from Date of Birth (DOB) stated in the CV using current year ${currentYear}; otherwise "".`,
          '- totalYearsExperience: Total years of professional experience stated in the CV or summed from CV work history dates (e.g., "8 years", "10+ years"); otherwise "".',
          '- education: Highest or primary educational qualification/degree from the CV (e.g., "B.E. Mechanical Engineering", "Diploma in Civil Engineering", max 200 chars); otherwise "".',
          '- email: Candidate personal email from the CV header/contact section; otherwise "".',
          '- contactNumber: Candidate mobile/phone number from the CV header/contact section; otherwise "".',
          '- driverLicense: Normalized driver license from the CV ("Valid KSA", "Valid UAE", "Valid GCC", "International", "Home Country", "None"), or "" if not mentioned in the CV.',
          '- recruitmentCvReviewRemarks: One concise factual line (max 200 chars) summarizing key technical certifications, inspection/industry background, and current location from the CV.',
          'STRICT EXCLUSION RULE: NEVER extract or guess SALT numbers, target Applus+ departments, or target applied positions — HR staff assign those manually.',
          'Never invent or fabricate missing values; return "" or [] if not clearly stated in the Resume/CV.',
        ].join(' ');

        const promptText =
          'Locate the Resume / CV section inside this uploaded file (ignoring any attached passport, ID, medical, visa, or certificate pages) and extract only the candidate CV Tracker details including age, total years experience, and education. Leave out SALT, target department, and position applied.';

        const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];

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
          parts.push({
            text: `${promptText}\n\n--- RESUME CONTENT ---\n${rawText.slice(0, 60000)}`,
          });
        } else if (ext === '.txt') {
          const rawText = file.buffer.toString('utf8').trim();
          if (rawText.length < 20) {
            res.status(400).json({ error: 'The uploaded text resume is too short to parse.' });
            return;
          }
          parts.push({
            text: `${promptText}\n\n--- RESUME CONTENT ---\n${rawText.slice(0, 60000)}`,
          });
        } else {
          // PDF or Image (PNG/JPG/WEBP) sent natively via inlineData
          parts.push({
            inlineData: {
              mimeType: getInlineMimeType(ext),
              data: file.buffer.toString('base64'),
            },
          });
          parts.push({ text: promptText });
        }

        const response = await callGeminiWithRetry(() =>
          ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: { parts },
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  candidateName: {
                    type: Type.STRING,
                    description: 'Full name of the candidate in Title Case.',
                  },
                  nationality: {
                    type: Type.STRING,
                    description:
                      'Candidate nationality adjective (e.g. Indian, Filipino, Saudi, Pakistani) if stated, otherwise empty string.',
                  },
                  age: {
                    type: Type.STRING,
                    description:
                      'Candidate age in years (e.g. "32") from stated age or DOB on the CV, or empty string if not stated.',
                  },
                  totalYearsExperience: {
                    type: Type.STRING,
                    description:
                      'Total years of work experience (e.g. "8 years", "10+ years") from the CV, or empty string.',
                  },
                  education: {
                    type: Type.STRING,
                    description:
                      'Highest or primary educational degree/qualification from the CV (e.g. "B.E. Mechanical Engineering"), or empty string.',
                  },
                  email: {
                    type: Type.STRING,
                    description: 'Primary email address, or empty string.',
                  },
                  contactNumber: {
                    type: Type.STRING,
                    description: 'Primary mobile/phone number with country code if present, or empty string.',
                  },
                  driverLicense: {
                    type: Type.STRING,
                    description:
                      'Normalized driver license ("Valid KSA", "Valid UAE", "Valid GCC", "International", "Home Country", "None"), or empty string if not mentioned.',
                  },
                  currentLocation: {
                    type: Type.STRING,
                    description: 'Current city and country if mentioned on the CV, or empty string.',
                  },
                  yearsExperience: {
                    type: Type.STRING,
                    description: 'Approximate total years of work experience (e.g. "9 years"), or empty string.',
                  },
                  certifications: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: 'Up to 6 key technical certifications, licenses, or degrees found in the resume.',
                  },
                  recruitmentCvReviewRemarks: {
                    type: Type.STRING,
                    description:
                      'One concise factual summary line (under 200 characters): key certifications, industry background, and current location.',
                  },
                },
                required: [
                  'candidateName',
                  'nationality',
                  'age',
                  'totalYearsExperience',
                  'education',
                  'email',
                  'contactNumber',
                  'driverLicense',
                  'currentLocation',
                  'yearsExperience',
                  'certifications',
                  'recruitmentCvReviewRemarks',
                ],
              },
            },
          })
        );

        const rawJson = (response.text ?? '{}').trim();
        let parsed: Record<string, unknown> = {};
        try {
          parsed = JSON.parse(rawJson) as Record<string, unknown>;
        } catch {
          res.status(502).json({ error: 'Resume parser returned an unreadable response. Please retry.' });
          return;
        }

        const totalExp =
          sanitizeField(parsed.totalYearsExperience, 60) ||
          sanitizeField(parsed.yearsExperience, 60);

        const result: ParsedResumeData = {
          candidateName: sanitizeField(parsed.candidateName, 140),
          nationality: sanitizeField(parsed.nationality, 80),
          age: sanitizeField(parsed.age, 20),
          totalYearsExperience: totalExp,
          education: sanitizeField(parsed.education, 240),
          email: sanitizeField(parsed.email, 160).toLowerCase(),
          contactNumber: sanitizeField(parsed.contactNumber, 60),
          driverLicense: normalizeDriverLicense(sanitizeField(parsed.driverLicense, 60)),
          recruitmentCvReviewRemarks: sanitizeField(parsed.recruitmentCvReviewRemarks, 260),
          currentLocation: sanitizeField(parsed.currentLocation, 120),
          yearsExperience: totalExp,
          certifications: sanitizeStringArray(parsed.certifications, 6, 80),
          fileName: sanitizeField(file.originalname, 180),
        };

        res.json({ data: result });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to parse resume.';
        console.error('Resume parser error:', msg);
        if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
          res.status(502).json({
            error: 'Server API key is invalid or unauthorized. Please verify GEMINI_API_KEY in Settings > Secrets.',
          });
          return;
        }
        if (msg.includes('not configured')) {
          res.status(503).json({ error: msg });
          return;
        }
        res.status(500).json({ error: 'Unable to extract resume details. Please try another file or enter manually.' });
      }
    });
  });
}
