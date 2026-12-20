export type FitTier = 'Strong Match' | 'Good Match' | 'Partial Match' | 'Weak Match';
export type FitRecommendation = 'Shortlist' | 'Review' | 'Hold';
export type CriterionStatus = 'Met' | 'Partial' | 'Missing';

export interface RoleCriteriaProfile {
  id: string;
  positionTitle: string;
  department: string;
  minYearsExperience: string;
  mustHaveCerts: string[];
  preferredCerts: string[];
  requiredSkills: string[];
  education: string;
  clientApproval: string;
  jobDescription: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
  syncStatus?: 'synced' | 'local';
}

export type RoleCriteriaInput = Omit<
  RoleCriteriaProfile,
  'id' | 'createdBy' | 'updatedBy' | 'createdAt' | 'updatedAt' | 'syncStatus'
>;

export interface CategoryScores {
  experience: number;
  certifications: number;
  technicalSkills: number;
  education: number;
  clientRelevance: number;
}

export interface MustHaveCheck {
  criterion: string;
  status: CriterionStatus;
  evidence: string;
}

export type VerificationMatchStatus =
  | 'Matched'
  | 'Mismatch'
  | 'Partial'
  | 'Missing Certificate'
  | 'Unverified';

export type VerificationCheckType = 'Employment' | 'Education' | 'Certification';

export interface EmploymentCertificateCheck {
  checkType?: VerificationCheckType;
  employerOrIssuer: string;
  cvPositionTitle: string;
  cvPeriodAndYears: string;
  certificatePositionTitle: string;
  certificatePeriodAndYears: string;
  certificateEvidence: string;
  status: VerificationMatchStatus;
  discrepancyNote: string;
}

export interface CertificateVerificationSummary {
  certificatesDetectedInFile: boolean;
  certificatePagesDetected: string;
  verifiedCount: number;
  mismatchCount: number;
  missingCount: number;
  verdict: string;
  employmentChecks: EmploymentCertificateCheck[];
  missingCertificates: string[];
}

export interface CVEvaluationResult {
  overallScore: number;
  fitTier: FitTier;
  recommendation: FitRecommendation;
  evaluatedPosition: string;
  usedCriteriaTitle: string;
  usedCriteriaMode: 'custom' | 'industry_standard';
  candidateNameDetected: string;
  totalYearsDetected: string;
  summary: string;
  categoryScores: CategoryScores;
  mustHaveChecks: MustHaveCheck[];
  strengths: string[];
  gaps: string[];
  interviewQuestions: string[];
  certificateVerification: CertificateVerificationSummary;
  fileName: string;
  evaluatedAt: string;
}
