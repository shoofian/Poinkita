import { NextResponse } from 'next/server';
import { getStoreData } from '@/lib/server/db';
import { computeAttendanceSummary } from '@/lib/attendanceUtils';

export async function POST(req: Request) {
    try {
        const { id, birthDate } = await req.json();
        if (typeof id !== 'string' || typeof birthDate !== 'string') {
            return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
        }

        const searchId = id.trim().toLowerCase();
        const searchDate = birthDate.trim();
        const data = await getStoreData();

        const member = data.members.find(
            (m) => m.id.toLowerCase() === searchId && m.birthDate === searchDate
        );

        if (!member) {
            return NextResponse.json({ found: false }, { status: 404 });
        }

        // Never expose biometric faceDescriptor on public lookup
        const { faceDescriptor: _fd, ...safeMember } = member;

        const logs = data.auditLogs.filter((l) => l.memberId === member.id);
        const appeals = data.appeals.filter((a) => a.memberId === member.id);
        const rules = data.rules.filter((r) => r.adminId === member.adminId);
        const memberAttendance = data.attendanceRecords
            .filter((r) => r.memberId === member.id)
            .sort((a, b) => b.date.localeCompare(a.date));
        const attendanceSummary = computeAttendanceSummary(memberAttendance);
        // Strip photo blobs from public attendance payload to keep response lightweight
        const safeAttendanceRecords = memberAttendance.slice(0, 60).map(
            ({ checkInEvidence: _ce, checkOutEvidence: _oe, ...rest }) => rest
        );
        const leaveRequests = (data.leaveRequests || [])
            .filter((lr) => lr.memberId === member.id)
            .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
        const pointQuests = (data.pointQuests || [])
            .filter((pq) => pq.memberId === member.id)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

        const contributors: Record<string, string> = {};
        for (const u of data.users) {
            if (u.id === member.adminId || u.adminId === member.adminId) {
                contributors[u.id] = u.name;
            }
        }

        return NextResponse.json({
            found: true,
            member: safeMember,
            logs,
            appeals,
            rules,
            contributors,
            attendanceRecords: safeAttendanceRecords,
            attendanceSummary,
            leaveRequests,
            pointQuests,
        });
    } catch (err) {
        console.error('Public lookup error:', err);
        return NextResponse.json({ error: 'Lookup failed' }, { status: 500 });
    }
}
