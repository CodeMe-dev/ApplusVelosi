export type Division =
  | 'Energy & Industry'
  | 'Laboratories'
  | 'Automotive'
  | 'IDIADA'
  | 'Corporate & Digital';

export type JobStatus = 'Open' | 'Draft' | 'Closed';

export type WorkMode = 'On-site' | 'Hybrid' | 'Remote';

export type EmploymentType = 'Full-time' | 'Contract' | 'Graduate Program';

export type ApplicationStage =
  | 'Applied'
  | 'Screening'
  | 'Technical Interview'
  | 'Final Review'
  | 'Offer'
  | 'Hired'
  | 'Rejected';

export const DIVISIONS: Division[] = [
  'Energy & Industry',
  'Laboratories',
  'Automotive',
  'IDIADA',
  'Corporate & Digital',
];

export const APPLICATION_STAGES: ApplicationStage[] = [
  'Applied',
  'Screening',
  'Technical Interview',
  'Final Review',
  'Offer',
  'Hired',
  'Rejected',
];

export interface JobPosting {
  id: number;
  requisitionCode: string;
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
  createdAt: string;
  updatedAt: string;
  applicantCount?: number;
}

export interface ApplicationRecord {
  id: number;
  referenceCode: string;
  jobId: number;
  jobTitle?: string;
  jobDivision?: Division;
  jobRequisitionCode?: string;
  jobLocation?: string;
  fullName: string;
  email: string;
  phone: string;
  location: string;
  yearsExperience: number;
  currentRole: string;
  linkedinUrl: string;
  coverLetter: string;
  resumeOriginalName: string | null;
  hasResume: boolean;
  stage: ApplicationStage;
  rating: number | null;
  interviewDate: string | null;
  interviewLocation: string | null;
  hrNotes: string;
  candidateMessage: string;
  createdAt: string;
  updatedAt: string;
}

export interface TrackedApplication {
  referenceCode: string;
  fullName: string;
  jobTitle: string;
  jobDivision: Division;
  jobLocation: string;
  jobRequisitionCode: string;
  stage: ApplicationStage;
  interviewDate: string | null;
  interviewLocation: string | null;
  candidateMessage: string;
  submittedAt: string;
  updatedAt: string;
}

export interface AuthStatus {
  mode: 'env_passcode' | 'claimed' | 'needs_setup';
  adminEmailHint?: string;
}

export interface HrUser {
  id: number;
  name: string;
  email: string;
  role: string;
}

export interface DashboardOverview {
  openJobs: number;
  totalJobs: number;
  totalApplications: number;
  inInterview: number;
  offersAndHired: number;
  stageCounts: Record<ApplicationStage, number>;
  divisionCounts: Array<{ division: Division; openJobs: number; applications: number }>;
  recentApplications: ApplicationRecord[];
}
