import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { db, mapApplicationRow, mapJobRow, UPLOADS_DIR } from './server/db.ts';
import { registerMicrosoftGraphRoutes } from './server/microsoftGraph.ts';
import { registerResumeParserRoutes } from './server/resumeParser.ts';
import { registerCvEvaluatorRoutes } from './server/cvEvaluator.ts';
import { registerAiInterpreterRoutes } from './server/aiInterpreter.ts';
import {
  APPLICATION_STAGES,
  DIVISIONS,
  type ApplicationStage,
  type Division,
  type HrUser,
} from './src/types/recruitment.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Ephemeral in-memory signing secret fallback if SESSION_SECRET is unset
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const revokedTokens = new Set<string>();

interface SessionPayload {
  id: number;
  name: string;
  email: string;
  role: string;
  exp: number;
  jti: string;
}

interface AuthedRequest extends Request {
  hrUser?: HrUser;
  authToken?: string;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function timingSafeStringCompare(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function signSessionToken(user: HrUser): string {
  const payload: SessionPayload = {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    exp: Date.now() + TOKEN_TTL_MS,
    jti: crypto.randomUUID(),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  if (!token || revokedTokens.has(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  if (!timingSafeStringCompare(sig, expectedSig)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!payload || typeof payload.exp !== 'number' || payload.exp < Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

function requireHrAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  req.hrUser = {
    id: payload.id,
    name: payload.name,
    email: payload.email,
    role: payload.role,
  };
  req.authToken = token;
  next();
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validateSafeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

function parseStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => sanitizeText(String(item), 300))
      .filter(Boolean)
      .slice(0, 20);
  }
  if (typeof value === 'string') {
    return value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 20);
  }
  return [];
}

function generateReferenceCode(): string {
  const year = new Date().getFullYear();
  const suffix = crypto.randomInt(1000, 9999);
  return `APP-${year}-${suffix}`;
}

function generateRequisitionCode(division: Division): string {
  const prefixMap: Record<Division, string> = {
    'Energy & Industry': 'EI',
    Laboratories: 'LAB',
    Automotive: 'AUT',
    IDIADA: 'IDI',
    'Corporate & Digital': 'COR',
  };
  const prefix = prefixMap[division] || 'APP';
  const num = crypto.randomInt(2500, 9999);
  return `REQ-${prefix}-${num}`;
}

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.doc', '.docx']);
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/octet-stream',
]);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, UPLOADS_DIR);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.pdf';
      cb(null, `${crypto.randomUUID()}${safeExt}`);
    },
  }),
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(new Error('Only PDF, DOC, and DOCX resume files up to 5 MB are allowed.'));
      return;
    }
    cb(null, true);
  },
});

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '8mb' }));

  // Microsoft 365 Entra ID OAuth & Graph Mail Draft / Direct Send routes
  registerMicrosoftGraphRoutes(app);

  // Resume / CV extraction route for CV Tracker auto-fill
  registerResumeParserRoutes(app);

  // Resume / CV fit & strength evaluation route combining saved role criteria + AI
  registerCvEvaluatorRoutes(app);

  // AI Table & Form Prompt aiInterpreter routes
  registerAiInterpreterRoutes(app);

  // =========================================================================
  // AUTH ROUTES (First-Run Local Setup OR Server-Side HR_ADMIN_PASSCODE)
  // =========================================================================

  app.get('/api/auth/status', (_req, res) => {
    const envPasscode = (process.env.HR_ADMIN_PASSCODE || '').trim();
    if (envPasscode.length > 0) {
      res.json({ mode: 'env_passcode' });
      return;
    }
    const admin = db
      .prepare('SELECT email FROM hr_admins ORDER BY id ASC LIMIT 1')
      .get() as { email: string } | undefined;
    if (admin) {
      res.json({ mode: 'claimed', adminEmailHint: admin.email });
      return;
    }
    res.json({ mode: 'needs_setup' });
  });

  app.post('/api/auth/setup', (req, res) => {
    const envPasscode = (process.env.HR_ADMIN_PASSCODE || '').trim();
    if (envPasscode.length > 0) {
      res.status(403).json({
        error: 'HR Admin passcode is configured via server environment variables.',
      });
      return;
    }

    const name = sanitizeText(req.body?.name, 100);
    const email = sanitizeText(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (name.length < 2) {
      res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid work email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const passwordHash = hashPassword(password);
    const createdAt = new Date().toISOString();

    const createInitialAdmin = db.transaction(() => {
      const existing = db.prepare('SELECT COUNT(*) as total FROM hr_admins').get() as {
        total: number;
      };
      if (existing.total > 0) {
        return null;
      }
      const result = db
        .prepare(
          `INSERT INTO hr_admins (name, email, password_hash, role, created_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(name, email, passwordHash, 'Talent Acquisition Administrator', createdAt);
      return Number(result.lastInsertRowid);
    });

    const newAdminId = createInitialAdmin.immediate();
    if (newAdminId === null) {
      res.status(409).json({
        error: 'An HR administrator account has already been configured. Please sign in.',
      });
      return;
    }

    const user: HrUser = {
      id: newAdminId,
      name,
      email,
      role: 'Talent Acquisition Administrator',
    };
    const token = signSessionToken(user);
    res.status(201).json({ token, user });
  });

  app.post('/api/auth/login', (req, res) => {
    const envPasscode = (process.env.HR_ADMIN_PASSCODE || '').trim();
    if (envPasscode.length > 0) {
      const provided = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!provided || !timingSafeStringCompare(provided, envPasscode)) {
        res.status(401).json({ error: 'Invalid HR administrator passcode.' });
        return;
      }
      const user: HrUser = {
        id: 0,
        name: 'Applus+ HR Administrator',
        email: sanitizeText(req.body?.email, 160) || 'hr-admin@applus.local',
        role: 'Talent Acquisition Administrator',
      };
      const token = signSessionToken(user);
      res.json({ token, user });
      return;
    }

    const email = sanitizeText(req.body?.email, 160).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const admin = db
      .prepare('SELECT id, name, email, password_hash, role FROM hr_admins WHERE email = ?')
      .get(email) as
      | { id: number; name: string; email: string; password_hash: string; role: string }
      | undefined;

    if (!admin || !verifyPassword(password, admin.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const user: HrUser = {
      id: admin.id,
      name: admin.name,
      email: admin.email,
      role: admin.role,
    };
    const token = signSessionToken(user);
    res.json({ token, user });
  });

  app.get('/api/auth/me', requireHrAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.hrUser });
  });

  app.post('/api/auth/logout', requireHrAuth, (req: AuthedRequest, res) => {
    if (req.authToken) {
      revokedTokens.add(req.authToken);
    }
    res.json({ ok: true });
  });

  // =========================================================================
  // PUBLIC CAREERS & CANDIDATE ROUTES
  // =========================================================================

  app.get('/api/jobs', (req, res) => {
    const q = sanitizeText(req.query.q, 120).toLowerCase();
    const division = sanitizeText(req.query.division, 60);
    const workMode = sanitizeText(req.query.workMode, 30);
    const employmentType = sanitizeText(req.query.employmentType, 40);

    const conditions: string[] = ["status = 'Open'"];
    const params: unknown[] = [];

    if (division && division !== 'All') {
      conditions.push('division = ?');
      params.push(division);
    }
    if (workMode && workMode !== 'All') {
      conditions.push('work_mode = ?');
      params.push(workMode);
    }
    if (employmentType && employmentType !== 'All') {
      conditions.push('employment_type = ?');
      params.push(employmentType);
    }
    if (q) {
      conditions.push(
        '(LOWER(title) LIKE ? OR LOWER(location) LIKE ? OR LOWER(department) LIKE ? OR LOWER(requisition_code) LIKE ? OR LOWER(summary) LIKE ?)'
      );
      const pattern = `%${q}%`;
      params.push(pattern, pattern, pattern, pattern, pattern);
    }

    const sql = `
      SELECT * FROM jobs
      WHERE ${conditions.join(' AND ')}
      ORDER BY created_at DESC
    `;

    const rows = db.prepare(sql).all(...params) as Parameters<typeof mapJobRow>[0][];
    const jobs = rows.map(mapJobRow);

    const divisionSummaryRows = db
      .prepare("SELECT division, COUNT(*) as count FROM jobs WHERE status = 'Open' GROUP BY division")
      .all() as Array<{ division: string; count: number }>;

    const divisionCounts: Record<string, number> = {};
    for (const d of DIVISIONS) {
      divisionCounts[d] = 0;
    }
    for (const row of divisionSummaryRows) {
      divisionCounts[row.division] = row.count;
    }

    res.json({ jobs, divisionCounts });
  });

  app.get('/api/jobs/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid job identifier.' });
      return;
    }
    const row = db
      .prepare("SELECT * FROM jobs WHERE id = ? AND status = 'Open'")
      .get(id) as Parameters<typeof mapJobRow>[0] | undefined;

    if (!row) {
      res.status(404).json({ error: 'Job requisition not found or no longer accepting applications.' });
      return;
    }
    res.json({ job: mapJobRow(row) });
  });

  app.post('/api/applications', (req, res) => {
    upload.single('resume')(req, res, (uploadErr) => {
      if (uploadErr) {
        res.status(400).json({
          error: uploadErr instanceof Error ? uploadErr.message : 'Resume upload failed.',
        });
        return;
      }

      const jobId = Number(req.body?.jobId);
      const fullName = sanitizeText(req.body?.fullName, 120);
      const email = sanitizeText(req.body?.email, 160).toLowerCase();
      const phone = sanitizeText(req.body?.phone, 50);
      const location = sanitizeText(req.body?.location, 120);
      const yearsExperience = Math.max(0, Math.min(60, Number(req.body?.yearsExperience) || 0));
      const currentRole = sanitizeText(req.body?.currentRole, 140);
      const linkedinRaw = sanitizeText(req.body?.linkedinUrl, 250);
      const linkedinUrl = validateSafeUrl(linkedinRaw);
      const coverLetter = sanitizeText(req.body?.coverLetter, 4000);

      const cleanupUploadedFile = () => {
        if (req.file?.path) {
          fs.unlink(req.file.path, () => {});
        }
      };

      if (!Number.isInteger(jobId) || jobId <= 0) {
        cleanupUploadedFile();
        res.status(400).json({ error: 'Please select a valid open position.' });
        return;
      }
      if (fullName.length < 2) {
        cleanupUploadedFile();
        res.status(400).json({ error: 'Full name is required.' });
        return;
      }
      if (!isValidEmail(email)) {
        cleanupUploadedFile();
        res.status(400).json({ error: 'Please provide a valid email address.' });
        return;
      }
      if (phone.length < 6) {
        cleanupUploadedFile();
        res.status(400).json({ error: 'Please provide a valid phone number.' });
        return;
      }
      if (location.length < 2) {
        cleanupUploadedFile();
        res.status(400).json({ error: 'Current city / location is required.' });
        return;
      }
      if (linkedinRaw && !linkedinUrl) {
        cleanupUploadedFile();
        res.status(400).json({ error: 'Portfolio or LinkedIn URL must start with http:// or https://.' });
        return;
      }

      const job = db
        .prepare("SELECT id, title, division, location, requisition_code FROM jobs WHERE id = ? AND status = 'Open'")
        .get(jobId) as
        | { id: number; title: string; division: string; location: string; requisition_code: string }
        | undefined;

      if (!job) {
        cleanupUploadedFile();
        res.status(404).json({ error: 'This position is no longer accepting applications.' });
        return;
      }

      let referenceCode = generateReferenceCode();
      for (let attempt = 0; attempt < 5; attempt++) {
        const exists = db
          .prepare('SELECT 1 FROM applications WHERE reference_code = ?')
          .get(referenceCode);
        if (!exists) break;
        referenceCode = generateReferenceCode();
      }

      const now = new Date().toISOString();
      const defaultCandidateMessage =
        'Application received. Our Talent Acquisition team will review your qualifications and update this tracker.';

      const info = db
        .prepare(
          `INSERT INTO applications (
            reference_code, job_id, full_name, email, phone, location,
            years_experience, current_role, linkedin_url, cover_letter,
            resume_stored_name, resume_original_name, stage, rating,
            interview_date, interview_location, hr_notes, candidate_message,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Applied', NULL, NULL, NULL, '', ?, ?, ?)`
        )
        .run(
          referenceCode,
          jobId,
          fullName,
          email,
          phone,
          location,
          yearsExperience,
          currentRole,
          linkedinUrl,
          coverLetter,
          req.file ? req.file.filename : null,
          req.file ? sanitizeText(req.file.originalname, 180) : null,
          defaultCandidateMessage,
          now,
          now
        );

      res.status(201).json({
        id: Number(info.lastInsertRowid),
        referenceCode,
        jobTitle: job.title,
        jobDivision: job.division,
        jobRequisitionCode: job.requisition_code,
        submittedAt: now,
      });
    });
  });

  app.post('/api/applications/track', (req, res) => {
    const referenceCode = sanitizeText(req.body?.referenceCode, 40).toUpperCase();
    const email = sanitizeText(req.body?.email, 160).toLowerCase();

    if (!referenceCode || !isValidEmail(email)) {
      res.status(400).json({ error: 'Enter both your application reference code and email address.' });
      return;
    }

    const row = db
      .prepare(
        `SELECT
          a.reference_code, a.full_name, a.stage, a.interview_date,
          a.interview_location, a.candidate_message, a.created_at, a.updated_at,
          j.title as job_title, j.division as job_division,
          j.location as job_location, j.requisition_code as job_requisition_code
         FROM applications a
         JOIN jobs j ON j.id = a.job_id
         WHERE UPPER(a.reference_code) = ? AND LOWER(a.email) = ?`
      )
      .get(referenceCode, email) as
      | {
          reference_code: string;
          full_name: string;
          stage: ApplicationStage;
          interview_date: string | null;
          interview_location: string | null;
          candidate_message: string;
          created_at: string;
          updated_at: string;
          job_title: string;
          job_division: Division;
          job_location: string;
          job_requisition_code: string;
        }
      | undefined;

    if (!row) {
      res.status(404).json({
        error: 'No matching application found. Verify your reference code and email address.',
      });
      return;
    }

    res.json({
      application: {
        referenceCode: row.reference_code,
        fullName: row.full_name,
        jobTitle: row.job_title,
        jobDivision: row.job_division,
        jobLocation: row.job_location,
        jobRequisitionCode: row.job_requisition_code,
        stage: row.stage,
        interviewDate: row.interview_date,
        interviewLocation: row.interview_location,
        candidateMessage: row.candidate_message,
        submittedAt: row.created_at,
        updatedAt: row.updated_at,
      },
    });
  });

  // =========================================================================
  // PROTECTED HR ADMINISTRATOR API
  // =========================================================================

  app.get('/api/admin/overview', requireHrAuth, (_req, res) => {
    const jobStats = db
      .prepare(
        `SELECT
          COUNT(*) as totalJobs,
          SUM(CASE WHEN status = 'Open' THEN 1 ELSE 0 END) as openJobs
         FROM jobs`
      )
      .get() as { totalJobs: number; openJobs: number | null };

    const stageRows = db
      .prepare('SELECT stage, COUNT(*) as count FROM applications GROUP BY stage')
      .all() as Array<{ stage: ApplicationStage; count: number }>;

    const stageCounts = {} as Record<ApplicationStage, number>;
    for (const st of APPLICATION_STAGES) {
      stageCounts[st] = 0;
    }
    let totalApplications = 0;
    for (const r of stageRows) {
      if (r.stage in stageCounts) {
        stageCounts[r.stage] = r.count;
      }
      totalApplications += r.count;
    }

    const divRows = db
      .prepare(
        `SELECT
          j.division as division,
          COUNT(DISTINCT CASE WHEN j.status = 'Open' THEN j.id END) as openJobs,
          COUNT(a.id) as applications
         FROM jobs j
         LEFT JOIN applications a ON a.job_id = j.id
         GROUP BY j.division`
      )
      .all() as Array<{ division: Division; openJobs: number; applications: number }>;

    const divMap = new Map(divRows.map((d) => [d.division, d]));
    const divisionCounts = DIVISIONS.map((division) => ({
      division,
      openJobs: divMap.get(division)?.openJobs ?? 0,
      applications: divMap.get(division)?.applications ?? 0,
    }));

    const recentRows = db
      .prepare(
        `SELECT
          a.*,
          j.title as job_title,
          j.division as job_division,
          j.requisition_code as job_requisition_code,
          j.location as job_location
         FROM applications a
         JOIN jobs j ON j.id = a.job_id
         ORDER BY a.created_at DESC
         LIMIT 6`
      )
      .all() as Parameters<typeof mapApplicationRow>[0][];

    res.json({
      openJobs: jobStats.openJobs ?? 0,
      totalJobs: jobStats.totalJobs ?? 0,
      totalApplications,
      inInterview: stageCounts['Technical Interview'] + stageCounts['Final Review'],
      offersAndHired: stageCounts.Offer + stageCounts.Hired,
      stageCounts,
      divisionCounts,
      recentApplications: recentRows.map(mapApplicationRow),
    });
  });

  app.get('/api/admin/jobs', requireHrAuth, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT j.*, COUNT(a.id) as applicant_count
         FROM jobs j
         LEFT JOIN applications a ON a.job_id = j.id
         GROUP BY j.id
         ORDER BY j.created_at DESC`
      )
      .all() as Parameters<typeof mapJobRow>[0][];

    res.json({ jobs: rows.map(mapJobRow) });
  });

  app.post('/api/admin/jobs', requireHrAuth, (req, res) => {
    const title = sanitizeText(req.body?.title, 160);
    const division = sanitizeText(req.body?.division, 60) as Division;
    const department = sanitizeText(req.body?.department, 120);
    const location = sanitizeText(req.body?.location, 120);
    const country = sanitizeText(req.body?.country, 80);
    const workMode = sanitizeText(req.body?.workMode, 30) || 'On-site';
    const employmentType = sanitizeText(req.body?.employmentType, 40) || 'Full-time';
    const experienceLevel = sanitizeText(req.body?.experienceLevel, 60) || '3+ years';
    const salaryRange = sanitizeText(req.body?.salaryRange, 80) || 'Competitive';
    const summary = sanitizeText(req.body?.summary, 1500);
    const responsibilities = parseStringList(req.body?.responsibilities);
    const requirements = parseStringList(req.body?.requirements);
    const certifications = parseStringList(req.body?.certifications);
    const statusRaw = sanitizeText(req.body?.status, 20);
    const status = ['Open', 'Draft', 'Closed'].includes(statusRaw) ? statusRaw : 'Open';

    if (title.length < 3) {
      res.status(400).json({ error: 'Job title must be at least 3 characters.' });
      return;
    }
    if (!DIVISIONS.includes(division)) {
      res.status(400).json({ error: 'Please choose a valid Applus+ division.' });
      return;
    }
    if (!location || !summary) {
      res.status(400).json({ error: 'Location and role summary are required.' });
      return;
    }

    const requisitionCode = generateRequisitionCode(division);
    const now = new Date().toISOString();

    const info = db
      .prepare(
        `INSERT INTO jobs (
          requisition_code, title, division, department, location, country,
          work_mode, employment_type, experience_level, salary_range, summary,
          responsibilities_json, requirements_json, certifications_json,
          status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        requisitionCode,
        title,
        division,
        department || division,
        location,
        country || location.split(',').pop()?.trim() || 'International',
        workMode,
        employmentType,
        experienceLevel,
        salaryRange,
        summary,
        JSON.stringify(responsibilities),
        JSON.stringify(requirements),
        JSON.stringify(certifications),
        status,
        now,
        now
      );

    const created = db
      .prepare('SELECT *, 0 as applicant_count FROM jobs WHERE id = ?')
      .get(Number(info.lastInsertRowid)) as Parameters<typeof mapJobRow>[0];

    res.status(201).json({ job: mapJobRow(created) });
  });

  app.patch('/api/admin/jobs/:id', requireHrAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }

    const existing = db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as
      | Parameters<typeof mapJobRow>[0]
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Job requisition not found.' });
      return;
    }

    const title = req.body?.title !== undefined ? sanitizeText(req.body.title, 160) : existing.title;
    const divisionCandidate =
      req.body?.division !== undefined ? sanitizeText(req.body.division, 60) : existing.division;
    const division = DIVISIONS.includes(divisionCandidate as Division)
      ? divisionCandidate
      : existing.division;
    const department =
      req.body?.department !== undefined
        ? sanitizeText(req.body.department, 120)
        : existing.department;
    const location =
      req.body?.location !== undefined ? sanitizeText(req.body.location, 120) : existing.location;
    const country =
      req.body?.country !== undefined ? sanitizeText(req.body.country, 80) : existing.country;
    const workMode =
      req.body?.workMode !== undefined ? sanitizeText(req.body.workMode, 30) : existing.work_mode;
    const employmentType =
      req.body?.employmentType !== undefined
        ? sanitizeText(req.body.employmentType, 40)
        : existing.employment_type;
    const experienceLevel =
      req.body?.experienceLevel !== undefined
        ? sanitizeText(req.body.experienceLevel, 60)
        : existing.experience_level;
    const salaryRange =
      req.body?.salaryRange !== undefined
        ? sanitizeText(req.body.salaryRange, 80)
        : existing.salary_range;
    const summary =
      req.body?.summary !== undefined ? sanitizeText(req.body.summary, 1500) : existing.summary;
    const responsibilitiesJson =
      req.body?.responsibilities !== undefined
        ? JSON.stringify(parseStringList(req.body.responsibilities))
        : existing.responsibilities_json;
    const requirementsJson =
      req.body?.requirements !== undefined
        ? JSON.stringify(parseStringList(req.body.requirements))
        : existing.requirements_json;
    const certificationsJson =
      req.body?.certifications !== undefined
        ? JSON.stringify(parseStringList(req.body.certifications))
        : existing.certifications_json;
    const statusRaw =
      req.body?.status !== undefined ? sanitizeText(req.body.status, 20) : existing.status;
    const status = ['Open', 'Draft', 'Closed'].includes(statusRaw) ? statusRaw : existing.status;

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE jobs SET
        title = ?, division = ?, department = ?, location = ?, country = ?,
        work_mode = ?, employment_type = ?, experience_level = ?, salary_range = ?,
        summary = ?, responsibilities_json = ?, requirements_json = ?, certifications_json = ?,
        status = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      title,
      division,
      department,
      location,
      country,
      workMode,
      employmentType,
      experienceLevel,
      salaryRange,
      summary,
      responsibilitiesJson,
      requirementsJson,
      certificationsJson,
      status,
      now,
      id
    );

    const updated = db
      .prepare(
        `SELECT j.*, COUNT(a.id) as applicant_count
         FROM jobs j
         LEFT JOIN applications a ON a.job_id = j.id
         WHERE j.id = ?
         GROUP BY j.id`
      )
      .get(id) as Parameters<typeof mapJobRow>[0];

    res.json({ job: mapJobRow(updated) });
  });

  app.delete('/api/admin/jobs/:id', requireHrAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }

    const resumeRows = db
      .prepare('SELECT resume_stored_name FROM applications WHERE job_id = ? AND resume_stored_name IS NOT NULL')
      .all(id) as Array<{ resume_stored_name: string }>;

    const result = db.prepare('DELETE FROM jobs WHERE id = ?').run(id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Job requisition not found.' });
      return;
    }

    for (const r of resumeRows) {
      const target = path.resolve(UPLOADS_DIR, path.basename(r.resume_stored_name));
      if (target.startsWith(UPLOADS_DIR + path.sep)) {
        fs.unlink(target, () => {});
      }
    }

    res.json({ ok: true });
  });

  app.get('/api/admin/applications', requireHrAuth, (req, res) => {
    const stage = sanitizeText(req.query.stage, 40);
    const jobId = Number(req.query.jobId);
    const q = sanitizeText(req.query.q, 120).toLowerCase();

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (stage && stage !== 'All') {
      conditions.push('a.stage = ?');
      params.push(stage);
    }
    if (Number.isInteger(jobId) && jobId > 0) {
      conditions.push('a.job_id = ?');
      params.push(jobId);
    }
    if (q) {
      conditions.push(
        '(LOWER(a.full_name) LIKE ? OR LOWER(a.email) LIKE ? OR LOWER(a.reference_code) LIKE ? OR LOWER(j.title) LIKE ?)'
      );
      const pattern = `%${q}%`;
      params.push(pattern, pattern, pattern, pattern);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT
          a.*,
          j.title as job_title,
          j.division as job_division,
          j.requisition_code as job_requisition_code,
          j.location as job_location
         FROM applications a
         JOIN jobs j ON j.id = a.job_id
         ${whereClause}
         ORDER BY a.created_at DESC`
      )
      .all(...params) as Parameters<typeof mapApplicationRow>[0][];

    res.json({ applications: rows.map(mapApplicationRow) });
  });

  app.patch('/api/admin/applications/:id', requireHrAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid application ID.' });
      return;
    }

    const existing = db.prepare('SELECT * FROM applications WHERE id = ?').get(id) as
      | Parameters<typeof mapApplicationRow>[0]
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }

    const stageCandidate =
      req.body?.stage !== undefined ? sanitizeText(req.body.stage, 40) : existing.stage;
    const stage = APPLICATION_STAGES.includes(stageCandidate as ApplicationStage)
      ? stageCandidate
      : existing.stage;

    let rating = existing.rating;
    if (req.body?.rating !== undefined) {
      if (req.body.rating === null || req.body.rating === '') {
        rating = null;
      } else {
        const parsed = Number(req.body.rating);
        if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 5) {
          rating = parsed;
        }
      }
    }

    const interviewDate =
      req.body?.interviewDate !== undefined
        ? sanitizeText(req.body.interviewDate, 40) || null
        : existing.interview_date;

    const interviewLocation =
      req.body?.interviewLocation !== undefined
        ? sanitizeText(req.body.interviewLocation, 160) || null
        : existing.interview_location;

    const hrNotes =
      req.body?.hrNotes !== undefined ? sanitizeText(req.body.hrNotes, 3000) : existing.hr_notes;

    const candidateMessage =
      req.body?.candidateMessage !== undefined
        ? sanitizeText(req.body.candidateMessage, 1500)
        : existing.candidate_message;

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE applications SET
        stage = ?, rating = ?, interview_date = ?, interview_location = ?,
        hr_notes = ?, candidate_message = ?, updated_at = ?
       WHERE id = ?`
    ).run(stage, rating, interviewDate, interviewLocation, hrNotes, candidateMessage, now, id);

    const updated = db
      .prepare(
        `SELECT
          a.*,
          j.title as job_title,
          j.division as job_division,
          j.requisition_code as job_requisition_code,
          j.location as job_location
         FROM applications a
         JOIN jobs j ON j.id = a.job_id
         WHERE a.id = ?`
      )
      .get(id) as Parameters<typeof mapApplicationRow>[0];

    res.json({ application: mapApplicationRow(updated) });
  });

  app.delete('/api/admin/applications/:id', requireHrAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid application ID.' });
      return;
    }

    const existing = db
      .prepare('SELECT resume_stored_name FROM applications WHERE id = ?')
      .get(id) as { resume_stored_name: string | null } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Application not found.' });
      return;
    }

    db.prepare('DELETE FROM applications WHERE id = ?').run(id);

    if (existing.resume_stored_name) {
      const target = path.resolve(UPLOADS_DIR, path.basename(existing.resume_stored_name));
      if (target.startsWith(UPLOADS_DIR + path.sep)) {
        fs.unlink(target, () => {});
      }
    }

    res.json({ ok: true });
  });

  app.get('/api/admin/applications/:id/resume', requireHrAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid application ID.' });
      return;
    }

    const row = db
      .prepare('SELECT resume_stored_name, resume_original_name FROM applications WHERE id = ?')
      .get(id) as { resume_stored_name: string | null; resume_original_name: string | null } | undefined;

    if (!row || !row.resume_stored_name) {
      res.status(404).json({ error: 'No resume file attached to this application.' });
      return;
    }

    const safeBaseName = path.basename(row.resume_stored_name);
    const resolvedPath = path.resolve(UPLOADS_DIR, safeBaseName);
    if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
      res.status(404).json({ error: 'Resume file could not be located on disk.' });
      return;
    }

    const downloadName = (row.resume_original_name || 'candidate-resume.pdf').replace(
      /[^a-zA-Z0-9._ -]/g,
      '_'
    );
    res.download(resolvedPath, downloadName);
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // =========================================================================
  // VITE DEV MIDDLEWARE OR PRODUCTION STATIC SERVING
  // =========================================================================

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Recruitment System listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
