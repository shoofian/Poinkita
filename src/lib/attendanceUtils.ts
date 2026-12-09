import type { AttendanceRecord } from './store';

export interface MemberAttendanceSummary {
  hadir: number;
  terlambat: number;
  izin: number;
  sakit: number;
  alpa: number;
  streakDays: number;
}

/**
 * Counts consecutive HADIR (on-time) attendance days starting from the member's
 * most recent recorded attendance date backwards. IZIN/SAKIT do not grant a streak
 * day, while TERLAMBAT or ALPA immediately break the streak.
 */
export function computeOnTimeStreak(records: AttendanceRecord[]): number {
  if (!records || records.length === 0) return 0;

  // Deduplicate by date (keep latest) and sort descending by YYYY-MM-DD
  const byDate = new Map<string, AttendanceRecord>();
  for (const r of records) {
    if (!r.date) continue;
    byDate.set(r.date, r);
  }
  const sortedDates = Array.from(byDate.keys()).sort((a, b) => b.localeCompare(a));

  let streak = 0;
  for (const date of sortedDates) {
    const rec = byDate.get(date);
    if (!rec) break;
    if (rec.status === 'HADIR') {
      streak++;
    } else if (rec.status === 'IZIN' || rec.status === 'SAKIT') {
      // Excused absence does not increment streak, pause at boundary
      continue;
    } else {
      // TERLAMBAT or ALPA ends current streak
      break;
    }
  }
  return streak;
}

export function computeAttendanceSummary(records: AttendanceRecord[]): MemberAttendanceSummary {
  let hadir = 0;
  let terlambat = 0;
  let izin = 0;
  let sakit = 0;
  let alpa = 0;

  for (const r of records) {
    if (r.status === 'HADIR') hadir++;
    else if (r.status === 'TERLAMBAT') terlambat++;
    else if (r.status === 'IZIN') izin++;
    else if (r.status === 'SAKIT') sakit++;
    else if (r.status === 'ALPA') alpa++;
  }

  return {
    hadir,
    terlambat,
    izin,
    sakit,
    alpa,
    streakDays: computeOnTimeStreak(records),
  };
}
