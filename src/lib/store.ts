export type UserRole = 'ADMIN' | 'CONTRIBUTOR';

export interface User {
  id: string;
  name: string;
  username: string;
  role: UserRole;
  password?: string; // Optional for mock
  email?: string;
  phone?: string;
  adminId?: string; // Creators ID for contributors
  biometricEnabled?: boolean;
  biometricId?: string; // Mock credential identifier
}

export interface Member {
  id: string;
  name: string;
  division: string;
  birthDate: string; // Add birthDate field
  totalPoints: number;
  adminId: string;
  faceDescriptor?: number[]; // 128-d face embedding vector
}

export interface Rule {
  id: string;
  description: string;
  type: 'ACHIEVEMENT' | 'VIOLATION';
  points: number;
  adminId: string;
  oncePerDay?: boolean;
}

export interface Transaction {
  id: string;
  memberId: string;
  contributorId: string;
  ruleId: string;
  timestamp: string;
  pointsSnapshot: number;
  adminId: string;
  evidence?: string; // Base64 encoded compressed image
}

export interface AuditLog {
  id: string;
  timestamp: string;
  action: 'CREATE' | 'DELETE' | 'UPDATE';
  memberId: string;
  contributorId: string;
  details: string;
  points: number;
  adminId: string;
  evidence?: string; // Path/Base64
  transactionId?: string;
}

export type AppealStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface Appeal {
  id: string;
  transactionId: string;
  memberId: string;
  reason: string;
  status: AppealStatus;
  timestamp: string;
  adminId: string;
  evidence?: string;
}

export interface ArchiveHistoryEntry {
  timestamp: string;
  details: string;
  points: number;
  contributorId: string;
  contributorName: string;
  action: 'CREATE' | 'DELETE' | 'UPDATE';
}

export interface ArchiveMember {
  id: string;
  name: string;
  division: string;
  points: number;
  history?: ArchiveHistoryEntry[];
}

export interface Archive {
  id: string;
  title: string;
  timestamp: string;
  memberSnapshots: ArchiveMember[];
  adminId: string;
}

export interface WarningRule {
  id: string;
  name: string;
  threshold: number;
  message: string;
  action: string;
  textColor: string;
  backgroundColor: string;
  adminId: string;
}

export type AttendanceStatus = 'HADIR' | 'TERLAMBAT' | 'IZIN' | 'SAKIT' | 'ALPA';

export interface AttendanceRecord {
  id: string;
  memberId: string;
  date: string; // YYYY-MM-DD (local date)
  checkInTime?: string; // ISO timestamp
  checkOutTime?: string; // ISO timestamp
  status: AttendanceStatus;
  lateMinutes: number;
  earlyLeaveMinutes?: number;
  checkInEvidence?: string;
  checkOutEvidence?: string;
  note?: string;
  recordedBy?: string;
  adminId: string;
}

export interface AttendanceSettings {
  id: string; // same as adminId
  adminId: string;
  checkInDeadline: string; // HH:mm, e.g. '07:30'
  lateToleranceMinutes: number; // e.g. 15
  checkOutStart: string; // HH:mm, e.g. '15:00'
  minCheckoutIntervalMinutes: number; // e.g. 30
  onTimeRuleId?: string;
  lateRuleId?: string;
  checkOutRuleId?: string;
  holidays?: string[]; // YYYY-MM-DD dates excluded from recap denominators
  streakMilestoneDays?: number; // consecutive on-time days needed for streak bonus
  streakRewardRuleId?: string; // optional achievement rule applied when milestone hit
}

export type LeaveRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface LeaveRequest {
  id: string;
  memberId: string;
  date: string; // YYYY-MM-DD
  type: 'IZIN' | 'SAKIT';
  reason: string;
  evidence?: string;
  status: LeaveRequestStatus;
  timestamp: string;
  adminId: string;
  reviewedBy?: string;
}

export type PointQuestStatus = 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

export interface PointQuest {
  id: string;
  memberId: string;
  title: string;
  description: string;
  rewardPoints: number;
  status: PointQuestStatus;
  createdAt: string;
  completedAt?: string;
  assignedBy: string;
  adminId: string;
}

export const DEFAULT_ATTENDANCE_SETTINGS: Omit<AttendanceSettings, 'id' | 'adminId'> = {
  checkInDeadline: '07:30',
  lateToleranceMinutes: 15,
  checkOutStart: '15:00',
  minCheckoutIntervalMinutes: 30,
  holidays: [],
  streakMilestoneDays: 5,
};

export const INITIAL_WARNING_RULES: WarningRule[] = [];

export const INITIAL_MEMBERS: Member[] = [
  { id: 'MEM-20260210-001', name: 'Alice Smith', division: 'Divisi A', birthDate: '2005-01-15', totalPoints: 10, adminId: 'USR-20260210-001' },
  { id: 'MEM-20260210-002', name: 'Bob Jones', division: 'Divisi B', birthDate: '2004-05-20', totalPoints: -5, adminId: 'USR-20260210-001' },
  { id: 'MEM-20260210-003', name: 'Charlie Brown', division: 'Divisi A', birthDate: '2005-08-10', totalPoints: 50, adminId: 'USR-20260210-001' },
];

export const INITIAL_RULES: Rule[] = [
  { id: 'RUL-ACH-20260210-001', description: 'Homework Completion', type: 'ACHIEVEMENT', points: 10, adminId: 'USR-20260210-001' },
  { id: 'RUL-VIO-20260210-002', description: 'Late Arrival', type: 'VIOLATION', points: -5, adminId: 'USR-20260210-001' },
  { id: 'RUL-ACH-20260210-003', description: 'Helping Others', type: 'ACHIEVEMENT', points: 5, adminId: 'USR-20260210-001' },
];

export const DEFAULT_ADMIN_ID = 'USR-20260210-001';

export const INITIAL_USERS: User[] = [
  { id: 'USR-20260210-001', name: 'Admin User', username: 'admin', role: 'ADMIN', password: 'admin123', adminId: 'USR-20260210-001' },
  { id: 'USR-20260210-002', name: 'Teacher 1', username: 'teacher', role: 'CONTRIBUTOR', password: 'teacher123', adminId: 'USR-20260210-001' },
];
