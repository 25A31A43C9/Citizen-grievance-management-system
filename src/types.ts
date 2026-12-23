export type UserRole = 'citizen' | 'officer' | 'admin';

export interface AppUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  role: UserRole;
  preferredLanguage: string;
  phone: string | null;
  officerProfile: {
    id: number;
    departmentId: number;
    employeeCode: string;
    designation: string;
    jurisdictionZone: string;
    jurisdictionType: string;
    isSenior: boolean;
  } | null;
}

export interface Department {
  id: number;
  code: string;
  name: string;
  description: string;
  jurisdictionScope: string;
  contactEmail: string | null;
  defaultSlaHours: number;
  isActive: boolean;
}

export interface Category {
  id: number;
  slug: string;
  name: string;
  description: string;
  defaultDepartmentId: number | null;
  defaultSlaHours: number;
  isActive: boolean;
}

export interface DepartmentMapping {
  id: number;
  categoryId: number;
  departmentId: number;
  jurisdictionType: string;
  keywordPattern: string;
  priorityWeight: number;
  notes: string;
  isActive: boolean;
}

export interface EscalationRule {
  id: number;
  priority: string;
  slaHours: number;
  escalateAfterHours: number;
  notifySenior: boolean;
  isActive: boolean;
}

export type WorkUpdateCategory =
  | 'work_completed'
  | 'work_not_completed'
  | 'delay_reason'
  | 'progress_update';

export interface WorkUpdateItem {
  id: number;
  complaintId: number;
  authorUserId?: number;
  authorName: string;
  authorRole: string;
  officerName?: string;
  updateCategory: WorkUpdateCategory;
  delayReason: string | null;
  remarks: string;
  assignedPersonnelName: string | null;
  assignedPersonnelDesignation: string | null;
  assignedTeam: string | null;
  expectedCompletionDate: string | null;
  visibleToCitizen: boolean;
  createdAt: string;
}

export interface ComplaintItem {
  id: number;
  referenceNumber: string;
  citizenId: number;
  citizenName?: string;
  title: string;
  originalText: string;
  originalLanguage: string;
  translatedText: string | null;
  categoryId: number | null;
  categoryName?: string | null;
  citizenSelectedDepartmentId?: number | null;
  citizenSelectedDepartmentName?: string | null;
  departmentMismatchFlag?: boolean;
  departmentVerificationStatus?: 'matched' | 'mismatch' | 'ai_unavailable' | 'not_specified';
  departmentVerificationNote?: string | null;
  initialAiDepartmentId: number | null;
  initialAiDepartmentName?: string | null;
  assignedDepartmentId: number | null;
  assignedDepartmentName?: string | null;
  assignedOfficerId: number | null;
  assignedOfficerName?: string | null;
  submissionChannel: 'text' | 'voice' | 'image' | 'camera';
  status: string;
  priority: 'critical' | 'high' | 'medium' | 'low';
  priorityReasons: string[];
  confidenceScore: number | null;
  routingBasis: string;
  aiRoutingVerifiedStatus?: 'unverified' | 'confirmed_correct' | 'corrected';
  appliedFeedbackId: number | null;
  needsHumanReview: boolean;
  aiStatus: string;
  aiError: string | null;
  isOverdue: boolean;
  slaDeadlineAt: string | null;
  assignedAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  reopenCount: number;
  addressLabel: string | null;
  localityType: string;
  wardOrVillage: string | null;
  latitude: number | null;
  longitude: number | null;
  isDemo: boolean;
  remarksCount?: number;
  latestRemark?: WorkUpdateItem | null;
  createdAt: string;
  updatedAt: string;
}

export interface RoutingFeedbackItem {
  id: number;
  complaintId: number;
  complaintRef?: string;
  complaintTitle?: string;
  categoryName?: string;
  originalDepartmentId: number;
  originalDepartmentName: string;
  correctedDepartmentId: number;
  correctedDepartmentName: string;
  officerName: string;
  correctionReason: string;
  confidenceBefore: number | null;
  confidenceAfter: number | null;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  adminNote: string | null;
  localityType: string;
  keywords: string[];
  complaintSnippet: string;
  timesApplied: number;
  hasEmbedding?: boolean;
  createdAt: string;
  reviewedAt: string | null;
}

export interface NotificationItem {
  id: number;
  complaintId: number | null;
  title: string;
  message: string;
  notificationType: string;
  isRead: boolean;
  createdAt: string;
}
