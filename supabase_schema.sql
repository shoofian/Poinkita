-- Create tables matching the Interfaces

-- 1. Users
CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  username TEXT NOT NULL,
  password TEXT,
  role TEXT DEFAULT 'CONTRIBUTOR',
  email TEXT,
  phone TEXT,
  "adminId" TEXT
);

-- 2. Members
CREATE TABLE IF NOT EXISTS public.members (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  division TEXT,
  "birthDate" TEXT,
  "totalPoints" INTEGER DEFAULT 0,
  "adminId" TEXT,
  "faceDescriptor" JSONB
);

-- Migration if table already exists:
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS "faceDescriptor" JSONB;

-- 3. Rules
CREATE TABLE IF NOT EXISTS public.rules (
  id TEXT PRIMARY KEY,
  description TEXT,
  type TEXT,
  points INTEGER,
  "adminId" TEXT
);

-- 4. Warning Rules
CREATE TABLE IF NOT EXISTS public."warningRules" (
  id TEXT PRIMARY KEY,
  name TEXT,
  threshold INTEGER,
  message TEXT,
  action TEXT,
  "textColor" TEXT,
  "backgroundColor" TEXT,
  "adminId" TEXT
);

-- 5. Transactions
CREATE TABLE IF NOT EXISTS public.transactions (
  id TEXT PRIMARY KEY,
  "memberId" TEXT,
  "contributorId" TEXT,
  "ruleId" TEXT,
  timestamp TIMESTAMPTZ,
  "pointsSnapshot" INTEGER,
  "adminId" TEXT
);

-- 6. Audit Logs
CREATE TABLE IF NOT EXISTS public."auditLogs" (
  id TEXT PRIMARY KEY,
  timestamp TIMESTAMPTZ,
  action TEXT,
  "memberId" TEXT,
  "contributorId" TEXT,
  details TEXT,
  points INTEGER,
  "adminId" TEXT
);

-- 7. Archives (Store memberSnapshots as JSON)
CREATE TABLE IF NOT EXISTS public.archives (
  id TEXT PRIMARY KEY,
  title TEXT,
  timestamp TIMESTAMPTZ,
  "memberSnapshots" JSONB,
  "adminId" TEXT
);

-- Enable RLS (Optional/Recommended but kept open for simplicity as API handles auth via logic)
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."warningRules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."auditLogs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.archives ENABLE ROW LEVEL SECURITY;

-- Allow public access for now (since we use internal API logic, or service_role key if needed)
-- But for anon key to work we need policies
CREATE POLICY "Enable read access for all users" ON public.users FOR ALL USING (true);
CREATE POLICY "Enable read access for all users" ON public.members FOR ALL USING (true);
CREATE POLICY "Enable read access for all users" ON public.rules FOR ALL USING (true);
CREATE POLICY "Enable read access for all users" ON public."warningRules" FOR ALL USING (true);
CREATE POLICY "Enable read access for all users" ON public.transactions FOR ALL USING (true);
CREATE POLICY "Enable read access for all users" ON public."auditLogs" FOR ALL USING (true);
CREATE POLICY "Enable read access for all users" ON public.archives FOR ALL USING (true);

-- 8. Attendance Records (Daily Check-In / Check-Out)
CREATE TABLE IF NOT EXISTS public."attendanceRecords" (
  id TEXT PRIMARY KEY,
  "memberId" TEXT NOT NULL,
  date TEXT NOT NULL,
  "checkInTime" TIMESTAMPTZ,
  "checkOutTime" TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'HADIR',
  "lateMinutes" INTEGER DEFAULT 0,
  "earlyLeaveMinutes" INTEGER DEFAULT 0,
  "checkInEvidence" TEXT,
  "checkOutEvidence" TEXT,
  note TEXT,
  "recordedBy" TEXT,
  "adminId" TEXT NOT NULL
);

-- 9. Attendance Settings (Per Admin / Institution)
CREATE TABLE IF NOT EXISTS public."attendanceSettings" (
  id TEXT PRIMARY KEY,
  "adminId" TEXT NOT NULL,
  "checkInDeadline" TEXT DEFAULT '07:30',
  "lateToleranceMinutes" INTEGER DEFAULT 15,
  "checkOutStart" TEXT DEFAULT '15:00',
  "minCheckoutIntervalMinutes" INTEGER DEFAULT 30,
  "onTimeRuleId" TEXT,
  "lateRuleId" TEXT,
  "checkOutRuleId" TEXT,
  holidays JSONB DEFAULT '[]'::jsonb
);

ALTER TABLE public."attendanceSettings" ADD COLUMN IF NOT EXISTS holidays JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public."attendanceSettings" ADD COLUMN IF NOT EXISTS "streakMilestoneDays" INTEGER DEFAULT 5;
ALTER TABLE public."attendanceSettings" ADD COLUMN IF NOT EXISTS "streakRewardRuleId" TEXT;

ALTER TABLE public."attendanceRecords" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."attendanceSettings" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Enable read access for all users" ON public."attendanceRecords" FOR ALL USING (true);
CREATE POLICY "Enable read access for all users" ON public."attendanceSettings" FOR ALL USING (true);

-- 10. Student Leave Requests (Online Izin / Sakit)
CREATE TABLE IF NOT EXISTS public."leaveRequests" (
  id TEXT PRIMARY KEY,
  "memberId" TEXT NOT NULL,
  date TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'IZIN',
  reason TEXT NOT NULL,
  evidence TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING',
  timestamp TIMESTAMPTZ NOT NULL,
  "adminId" TEXT NOT NULL,
  "reviewedBy" TEXT
);

ALTER TABLE public."leaveRequests" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON public."leaveRequests" FOR ALL USING (true);

-- 11. Restorative Point Quests (Misi Pemulihan Poin)
CREATE TABLE IF NOT EXISTS public."pointQuests" (
  id TEXT PRIMARY KEY,
  "memberId" TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  "rewardPoints" INTEGER NOT NULL DEFAULT 10,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMPTZ NOT NULL,
  "completedAt" TIMESTAMPTZ,
  "assignedBy" TEXT NOT NULL,
  "adminId" TEXT NOT NULL
);

ALTER TABLE public."pointQuests" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Enable read access for all users" ON public."pointQuests" FOR ALL USING (true);
