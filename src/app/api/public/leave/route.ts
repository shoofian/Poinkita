import { NextResponse } from 'next/server';
import { getStoreData, upsertSingleLeaveRequest } from '@/lib/server/db';
import { LeaveRequest } from '@/lib/store';

export async function POST(req: Request) {
    try {
        const { memberId, birthDate, date, type, reason, evidence } = await req.json();

        if (
            typeof memberId !== 'string' ||
            typeof birthDate !== 'string' ||
            typeof date !== 'string' ||
            (type !== 'IZIN' && type !== 'SAKIT') ||
            typeof reason !== 'string' ||
            !reason.trim()
        ) {
            return NextResponse.json({ error: 'Data pengajuan izin tidak lengkap' }, { status: 400 });
        }

        const data = await getStoreData();
        const member = data.members.find(
            (m) => m.id.toLowerCase() === memberId.trim().toLowerCase() && m.birthDate === birthDate.trim()
        );

        if (!member) {
            return NextResponse.json({ error: 'Verifikasi ID anggota dan tanggal lahir gagal' }, { status: 403 });
        }

        const now = new Date();
        const yyyymmdd = now.toISOString().slice(0, 10).replace(/-/g, '');
        const randomSuffix = Math.floor(100 + Math.random() * 900);
        const id = `LVR-${yyyymmdd}-${randomSuffix}`;

        const leaveRequest: LeaveRequest = {
            id,
            memberId: member.id,
            date: date.trim(),
            type,
            reason: reason.trim(),
            evidence: typeof evidence === 'string' && evidence.startsWith('data:image/') ? evidence : undefined,
            status: 'PENDING',
            timestamp: now.toISOString(),
            adminId: member.adminId,
        };

        await upsertSingleLeaveRequest(leaveRequest);

        return NextResponse.json({ success: true, leaveRequest });
    } catch (err) {
        console.error('Public leave request error:', err);
        return NextResponse.json({ error: 'Gagal mengirim pengajuan izin' }, { status: 500 });
    }
}
