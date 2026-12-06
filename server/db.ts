import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ApplicationRecord,
  ApplicationStage,
  Division,
  EmploymentType,
  JobPosting,
  JobStatus,
  WorkMode,
} from '../src/types/recruitment.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const DB_PATH = path.resolve(DATA_DIR, 'recruitment.db');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS hr_admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'Talent Acquisition Administrator',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    requisition_code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    division TEXT NOT NULL,
    department TEXT NOT NULL,
    location TEXT NOT NULL,
    country TEXT NOT NULL,
    work_mode TEXT NOT NULL,
    employment_type TEXT NOT NULL,
    experience_level TEXT NOT NULL,
    salary_range TEXT NOT NULL,
    summary TEXT NOT NULL,
    responsibilities_json TEXT NOT NULL,
    requirements_json TEXT NOT NULL,
    certifications_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Open',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS applications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reference_code TEXT NOT NULL UNIQUE,
    job_id INTEGER NOT NULL,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    location TEXT NOT NULL,
    years_experience INTEGER NOT NULL DEFAULT 0,
    current_role TEXT NOT NULL DEFAULT '',
    linkedin_url TEXT NOT NULL DEFAULT '',
    cover_letter TEXT NOT NULL DEFAULT '',
    resume_stored_name TEXT,
    resume_original_name TEXT,
    stage TEXT NOT NULL DEFAULT 'Applied',
    rating INTEGER,
    interview_date TEXT,
    interview_location TEXT,
    hr_notes TEXT NOT NULL DEFAULT '',
    candidate_message TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_jobs_division ON jobs(division);
  CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
  CREATE INDEX IF NOT EXISTS idx_applications_job_id ON applications(job_id);
  CREATE INDEX IF NOT EXISTS idx_applications_stage ON applications(stage);
  CREATE INDEX IF NOT EXISTS idx_applications_ref ON applications(reference_code);
`);

interface JobRow {
  id: number;
  requisition_code: string;
  title: string;
  division: string;
  department: string;
  location: string;
  country: string;
  work_mode: string;
  employment_type: string;
  experience_level: string;
  salary_range: string;
  summary: string;
  responsibilities_json: string;
  requirements_json: string;
  certifications_json: string;
  status: string;
  created_at: string;
  updated_at: string;
  applicant_count?: number;
}

interface ApplicationRow {
  id: number;
  reference_code: string;
  job_id: number;
  job_title?: string;
  job_division?: string;
  job_requisition_code?: string;
  job_location?: string;
  full_name: string;
  email: string;
  phone: string;
  location: string;
  years_experience: number;
  current_role: string;
  linkedin_url: string;
  cover_letter: string;
  resume_stored_name: string | null;
  resume_original_name: string | null;
  stage: string;
  rating: number | null;
  interview_date: string | null;
  interview_location: string | null;
  hr_notes: string;
  candidate_message: string;
  created_at: string;
  updated_at: string;
}

function safeParseStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function mapJobRow(row: JobRow): JobPosting {
  return {
    id: row.id,
    requisitionCode: row.requisition_code,
    title: row.title,
    division: row.division as Division,
    department: row.department,
    location: row.location,
    country: row.country,
    workMode: row.work_mode as WorkMode,
    employmentType: row.employment_type as EmploymentType,
    experienceLevel: row.experience_level,
    salaryRange: row.salary_range,
    summary: row.summary,
    responsibilities: safeParseStringArray(row.responsibilities_json),
    requirements: safeParseStringArray(row.requirements_json),
    certifications: safeParseStringArray(row.certifications_json),
    status: row.status as JobStatus,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    applicantCount: typeof row.applicant_count === 'number' ? row.applicant_count : undefined,
  };
}

export function mapApplicationRow(row: ApplicationRow): ApplicationRecord {
  return {
    id: row.id,
    referenceCode: row.reference_code,
    jobId: row.job_id,
    jobTitle: row.job_title,
    jobDivision: row.job_division as Division | undefined,
    jobRequisitionCode: row.job_requisition_code,
    jobLocation: row.job_location,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    location: row.location,
    yearsExperience: row.years_experience,
    currentRole: row.current_role,
    linkedinUrl: row.linkedin_url,
    coverLetter: row.cover_letter,
    resumeOriginalName: row.resume_original_name,
    hasResume: Boolean(row.resume_stored_name),
    stage: row.stage as ApplicationStage,
    rating: row.rating,
    interviewDate: row.interview_date,
    interviewLocation: row.interview_location,
    hrNotes: row.hr_notes,
    candidateMessage: row.candidate_message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function seedInitialData(): void {
  const countRow = db.prepare('SELECT COUNT(*) as total FROM jobs').get() as { total: number };
  if (countRow.total > 0) {
    return;
  }

  const now = new Date();
  const daysAgo = (days: number) => new Date(now.getTime() - days * 86400_000).toISOString();

  const initialJobs = [
    {
      requisition_code: 'REQ-EI-2401',
      title: 'Senior Non-Destructive Testing (NDT) Inspection Engineer',
      division: 'Energy & Industry',
      department: 'Asset Integrity & Renewables',
      location: 'Rotterdam, Netherlands',
      country: 'Netherlands',
      work_mode: 'On-site',
      employment_type: 'Full-time',
      experience_level: '5+ years',
      salary_range: '€64,000 – €78,000 / year',
      summary:
        'Lead advanced phased-array ultrasonic and structural integrity inspections for offshore wind foundations and energy transition infrastructure across Northern Europe.',
      responsibilities: [
        'Execute and supervise PAUT, TOFD, and electromagnetic inspection campaigns on offshore and onshore energy structures.',
        'Author ISO 9712 compliant technical assessment reports and fitness-for-service evaluations for client engineering teams.',
        'Mentor Level II inspection technicians and uphold Applus+ zero-incident HSE protocols across active sites.',
        'Collaborate with digital inspection teams to integrate automated scanner telemetry into asset lifecycle platforms.',
      ],
      requirements: [
        'B.Sc. in Mechanical Engineering, Materials Science, or Industrial Engineering.',
        'ISO 9712 or ASNT Level II / Level III certification in UT, PAUT, or RT.',
        'Minimum 5 years of field inspection experience in renewables, power generation, or heavy steel structures.',
        'Fluency in English; working knowledge of Dutch or German is advantageous.',
      ],
      certifications: ['ISO 9712 Level II/III', 'GWO Basic Safety Training', 'VCA-VOL'],
      status: 'Open',
      created_at: daysAgo(12),
    },
    {
      requisition_code: 'REQ-LAB-2408',
      title: 'Aerospace Materials & Structural Testing Specialist',
      division: 'Laboratories',
      department: 'Aerospace & Composite Testing',
      location: 'Bellaterra, Barcelona',
      country: 'Spain',
      work_mode: 'On-site',
      employment_type: 'Full-time',
      experience_level: '3–6 years',
      salary_range: '€48,000 – €60,000 / year',
      summary:
        'Manage static, fatigue, and environmental qualification test programs for carbon-fiber aerospace structures inside our NADCAP-accredited Barcelona testing complex.',
      responsibilities: [
        'Configure hydraulic actuator rigs, strain-gauge instrumentation, and thermal conditioning chambers for airframe components.',
        'Validate test procedures against ASTM, EN, and OEM aerospace qualification standards.',
        'Analyze mechanical failure modes and deliver certified test dossiers under ISO/IEC 17025 quality management.',
        'Interface directly with international aerospace OEM program managers during witness testing.',
      ],
      requirements: [
        'Degree in Aerospace, Mechanical, or Materials Engineering.',
        '3+ years working in mechanical testing laboratories or composite structural validation.',
        'Hands-on proficiency with digital data acquisition (DAQ) systems and fatigue analysis tools.',
        'Strong technical writing skills in English and Spanish.',
      ],
      certifications: ['ISO/IEC 17025 Awareness', 'NADCAP Materials Testing'],
      status: 'Open',
      created_at: daysAgo(9),
    },
    {
      requisition_code: 'REQ-IDI-2414',
      title: 'ADAS & Homologation Validation Engineer',
      division: 'IDIADA',
      department: 'Active Safety & Connected Mobility',
      location: 'L’Albornar, Tarragona',
      country: 'Spain',
      work_mode: 'Hybrid',
      employment_type: 'Full-time',
      experience_level: '3+ years',
      salary_range: '€50,000 – €64,000 / year',
      summary:
        'Conduct Euro NCAP and UNECE regulatory proving-ground validation for next-generation automated driving and emergency braking systems.',
      responsibilities: [
        'Plan and execute track-based ADAS test scenarios using driving robots, DGPS positioning, and soft vehicle targets.',
        'Evaluate radar, lidar, and vision sensor fusion performance against UNECE R152, R157, and Euro NCAP 2026 protocols.',
        'Prepare official homologation test documentation for European and international type-approval authorities.',
        'Support simulation-to-track correlation workflows alongside IDIADA virtual engineering specialists.',
      ],
      requirements: [
        'M.Sc. or B.Sc. in Automotive, Electronics, Mechatronics, or Telecommunications Engineering.',
        'Experience with CAN/FlexRay telemetry tools (CANoe, Dewesoft, or MATLAB/Simulink).',
        'Valid European driving license and comfort operating instrumented test vehicles on proving tracks.',
        'Fluent English; additional European language is a plus.',
      ],
      certifications: ['ISO 26262 Functional Safety', 'Proving Ground High-Speed License'],
      status: 'Open',
      created_at: daysAgo(7),
    },
    {
      requisition_code: 'REQ-AUT-2419',
      title: 'Regional Operations Manager — Statutory Vehicle Inspection',
      division: 'Automotive',
      department: 'Station Operations & Compliance',
      location: 'Dublin, Ireland',
      country: 'Ireland',
      work_mode: 'Hybrid',
      employment_type: 'Full-time',
      experience_level: '6+ years',
      salary_range: '€72,000 – €86,000 / year',
      summary:
        'Oversee multi-station statutory vehicle inspection operations, quality audits, equipment calibration compliance, and customer service excellence across Leinster.',
      responsibilities: [
        'Lead a network of 8 inspection centers and 95+ certified vehicle testers, ensuring SLA adherence and throughput targets.',
        'Maintain strict compliance with national road safety regulations and ISO 17020 inspection body accreditation.',
        'Drive operational reliability across emissions analyzers, brake dynamometers, and EV safety inspection lanes.',
        'Own regional P&L budgeting, workforce scheduling, and continuous safety training programs.',
      ],
      requirements: [
        '6+ years of multi-site operations leadership in automotive, regulated testing, or technical services.',
        'Demonstrated track record managing accredited quality frameworks (ISO 9001 / ISO 17020).',
        'Strong data literacy for operational KPI forecasting and station capacity planning.',
      ],
      certifications: ['ISO 17020 Lead Auditor', 'EV High-Voltage Safety Level 3'],
      status: 'Open',
      created_at: daysAgo(6),
    },
    {
      requisition_code: 'REQ-LAB-2422',
      title: 'Cybersecurity Hardware & IoT Certification Evaluator',
      division: 'Laboratories',
      department: 'Cybersecurity & Common Criteria',
      location: 'Madrid, Spain',
      country: 'Spain',
      work_mode: 'Hybrid',
      employment_type: 'Full-time',
      experience_level: '4+ years',
      salary_range: '€56,000 – €72,000 / year',
      summary:
        'Perform penetration testing, side-channel analysis, and Common Criteria / EUCC security evaluations for payment terminals, industrial IoT gateways, and smart-grid controllers.',
      responsibilities: [
        'Execute vulnerability assessments covering firmware reverse engineering, cryptographic implementation review, and fault injection.',
        'Author independent laboratory evaluation reports aligned with ISO/IEC 15408 (Common Criteria) and IEC 62443.',
        'Advise R&D security architects on remediation strategies for embedded hardware and secure boot chains.',
      ],
      requirements: [
        'Degree in Computer Science, Cybersecurity, or Electrical Engineering.',
        '4+ years in embedded security testing, hardware assurance, or Common Criteria evaluation labs.',
        'Proficiency in C/C++, Python, ARM/RISC-V disassembly, and oscilloscope/logic analyzer diagnostics.',
      ],
      certifications: ['IEC 62443 Specialist', 'OSCP or Equivalent'],
      status: 'Open',
      created_at: daysAgo(4),
    },
    {
      requisition_code: 'REQ-COR-2427',
      title: 'Enterprise Full-Stack Software Engineer (Inspection Platforms)',
      division: 'Corporate & Digital',
      department: 'Global Digital Solutions',
      location: 'Madrid or Barcelona',
      country: 'Spain',
      work_mode: 'Remote',
      employment_type: 'Full-time',
      experience_level: '4+ years',
      salary_range: '€54,000 – €68,000 / year',
      summary:
        'Build internal and client-facing web applications that digitize inspection workflows, certificate issuance, and global operational reporting across 65+ countries.',
      responsibilities: [
        'Design and ship TypeScript/React frontends and Node.js/SQL backend APIs with strong security and auditability.',
        'Partner with field inspection leaders to translate complex regulatory checklists into fast offline-capable tools.',
        'Maintain automated test coverage, CI/CD pipelines, and performance budgets across high-volume reporting dashboards.',
      ],
      requirements: [
        '4+ years building production full-stack web applications with TypeScript, React, and relational databases.',
        'Experience designing role-based access control, document workflows, and REST APIs.',
        'Clear English communication for collaborating with distributed engineering teams.',
      ],
      certifications: ['ISO 27001 Secure Coding Awareness'],
      status: 'Open',
      created_at: daysAgo(2),
    },
    {
      requisition_code: 'REQ-EI-2431',
      title: 'Graduate Quality & HSE Field Engineer',
      division: 'Energy & Industry',
      department: 'Global Graduate Program',
      location: 'Houston, Texas',
      country: 'United States',
      work_mode: 'On-site',
      employment_type: 'Graduate Program',
      experience_level: '0–2 years',
      salary_range: '$68,000 – $78,000 / year',
      summary:
        'Join our 18-month rotational engineering track covering vendor surveillance, renewable energy QA/QC, and industrial safety compliance across North America.',
      responsibilities: [
        'Rotate across vendor inspection, nondestructive evaluation support, and project quality assurance teams.',
        'Assist senior inspectors with ASME code compliance audits, welding procedure reviews, and material traceability.',
        'Complete structured technical certifications sponsored by Applus+ Global Training Academy.',
      ],
      requirements: [
        'Recent B.Sc. graduate in Mechanical, Industrial, Civil, or Chemical Engineering.',
        'Willingness to travel regionally for client facility and fabrication yard audits.',
        'Strong analytical rigor and commitment to industrial safety standards.',
      ],
      certifications: ['OSHA 30 (Provided)', 'AWS CWI Track'],
      status: 'Open',
      created_at: daysAgo(1),
    },
  ];

  const insertJob = db.prepare(`
    INSERT INTO jobs (
      requisition_code, title, division, department, location, country,
      work_mode, employment_type, experience_level, salary_range, summary,
      responsibilities_json, requirements_json, certifications_json,
      status, created_at, updated_at
    ) VALUES (
      @requisition_code, @title, @division, @department, @location, @country,
      @work_mode, @employment_type, @experience_level, @salary_range, @summary,
      @responsibilities_json, @requirements_json, @certifications_json,
      @status, @created_at, @updated_at
    )
  `);

  const jobIds: number[] = [];
  const tx = db.transaction(() => {
    for (const job of initialJobs) {
      const info = insertJob.run({
        requisition_code: job.requisition_code,
        title: job.title,
        division: job.division,
        department: job.department,
        location: job.location,
        country: job.country,
        work_mode: job.work_mode,
        employment_type: job.employment_type,
        experience_level: job.experience_level,
        salary_range: job.salary_range,
        summary: job.summary,
        responsibilities_json: JSON.stringify(job.responsibilities),
        requirements_json: JSON.stringify(job.requirements),
        certifications_json: JSON.stringify(job.certifications),
        status: job.status,
        created_at: job.created_at,
        updated_at: job.created_at,
      });
      jobIds.push(Number(info.lastInsertRowid));
    }

    const initialApps = [
      {
        reference_code: 'APP-2026-1042',
        job_id: jobIds[0],
        full_name: 'Hendrik van der Berg',
        email: 'hendrik.vdberg@example.com',
        phone: '+31 6 4821 9034',
        location: 'Delft, Netherlands',
        years_experience: 7,
        current_role: 'Lead PAUT Inspector at NorthSea Integrity BV',
        linkedin_url: 'https://www.linkedin.com/in/hendrik-vdberg',
        cover_letter:
          'Seven years leading offshore wind monopile phased-array inspections across the North Sea. Holding ISO 9712 Level III UT/PAUT and current GWO offshore certificates.',
        stage: 'Technical Interview',
        rating: 5,
        interview_date: new Date(now.getTime() + 3 * 86400_000).toISOString().slice(0, 16),
        interview_location: 'Rotterdam Technical Hub — Room B2 (or Teams)',
        hr_notes: 'Strong technical credentials and active Level III certifications. Technical panel confirmed.',
        candidate_message:
          'Your technical panel interview with the Rotterdam Asset Integrity lead is confirmed. Please bring copies of your ISO 9712 certificates.',
        created_at: daysAgo(5),
      },
      {
        reference_code: 'APP-2026-1089',
        job_id: jobIds[1],
        full_name: 'Clara Puigdomènech',
        email: 'clara.puig@example.com',
        phone: '+34 612 504 819',
        location: 'Sabadell, Spain',
        years_experience: 5,
        current_role: 'Composite Test Engineer at AeroStruct Iberia',
        linkedin_url: 'https://www.linkedin.com/in/clara-puigdomenech',
        cover_letter:
          'Experienced in CFRP fatigue qualification campaigns under ISO/IEC 17025 and NADCAP protocols, including multi-axial servo-hydraulic rig instrumentation.',
        stage: 'Final Review',
        rating: 5,
        interview_date: new Date(now.getTime() + 2 * 86400_000).toISOString().slice(0, 16),
        interview_location: 'Bellaterra Campus — Aerospace Lab Building',
        hr_notes: 'Excellent lab tour feedback. Pending final compensation sign-off from Lab Director.',
        candidate_message:
          'Thank you for completing the technical lab assessment. Your candidacy is currently in final review with our Aerospace Division director.',
        created_at: daysAgo(4),
      },
      {
        reference_code: 'APP-2026-1124',
        job_id: jobIds[2],
        full_name: 'Matteo Lombardi',
        email: 'm.lombardi@example.com',
        phone: '+39 347 891 2240',
        location: 'Turin, Italy',
        years_experience: 4,
        current_role: 'Active Safety Validation Engineer',
        linkedin_url: 'https://www.linkedin.com/in/matteo-lombardi-adas',
        cover_letter:
          'Focused on Euro NCAP AEB and LSS track testing using AB Dynamics robots and Dewesoft telemetry. Ready to relocate to Tarragona.',
        stage: 'Screening',
        rating: 4,
        interview_date: null,
        interview_location: null,
        hr_notes: 'Direct match for UNECE R152/R157 requirements. Schedule initial recruiter call.',
        candidate_message:
          'Our Talent Acquisition team is currently reviewing your proving-ground validation experience.',
        created_at: daysAgo(3),
      },
      {
        reference_code: 'APP-2026-1158',
        job_id: jobIds[4],
        full_name: 'Sofía Morales Navarro',
        email: 'sofia.morales@example.com',
        phone: '+34 689 331 045',
        location: 'Madrid, Spain',
        years_experience: 6,
        current_role: 'Senior Embedded Security Analyst',
        linkedin_url: 'https://www.linkedin.com/in/sofia-morales-sec',
        cover_letter:
          'Six years executing Common Criteria EAL4+ and IEC 62443 assessments on industrial PLC firmware and secure bootloaders.',
        stage: 'Offer',
        rating: 5,
        interview_date: null,
        interview_location: null,
        hr_notes: 'Formal offer packet issued for Madrid Cybersecurity lab.',
        candidate_message:
          'We are pleased to extend a formal offer to join Applus+ Laboratories in Madrid. Please review your offer letter sent via email.',
        created_at: daysAgo(6),
      },
      {
        reference_code: 'APP-2026-1193',
        job_id: jobIds[5],
        full_name: 'Daniel Okafor',
        email: 'daniel.okafor@example.com',
        phone: '+34 654 218 773',
        location: 'Valencia, Spain',
        years_experience: 5,
        current_role: 'Full-Stack TypeScript Engineer',
        linkedin_url: 'https://www.linkedin.com/in/daniel-okafor-dev',
        cover_letter:
          'Specialized in resilient TypeScript, React, and SQLite/PostgreSQL operational applications for logistics and compliance teams.',
        stage: 'Applied',
        rating: null,
        interview_date: null,
        interview_location: null,
        hr_notes: '',
        candidate_message: 'Application received. Our recruiting team will review your profile shortly.',
        created_at: daysAgo(1),
      },
    ];

    const insertApp = db.prepare(`
      INSERT INTO applications (
        reference_code, job_id, full_name, email, phone, location,
        years_experience, current_role, linkedin_url, cover_letter,
        resume_stored_name, resume_original_name, stage, rating,
        interview_date, interview_location, hr_notes, candidate_message,
        created_at, updated_at
      ) VALUES (
        @reference_code, @job_id, @full_name, @email, @phone, @location,
        @years_experience, @current_role, @linkedin_url, @cover_letter,
        NULL, NULL, @stage, @rating,
        @interview_date, @interview_location, @hr_notes, @candidate_message,
        @created_at, @updated_at
      )
    `);

    for (const app of initialApps) {
      insertApp.run({
        ...app,
        updated_at: app.created_at,
      });
    }
  });

  tx();
}

seedInitialData();
