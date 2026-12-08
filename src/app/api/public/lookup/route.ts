import { NextResponse } from 'next/server';
import { getStoreData } from '@/lib/server/db';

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
        });
    } catch (err) {
        console.error('Public lookup error:', err);
        return NextResponse.json({ error: 'Lookup failed' }, { status: 500 });
    }
}
