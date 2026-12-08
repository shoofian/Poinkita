import { NextResponse } from 'next/server';
import { getStoreData, saveStoreData } from '@/lib/server/db';
import { Appeal } from '@/lib/store';

export async function POST(req: Request) {
    try {
        const { transactionId, memberId, reason, adminId, evidence } = await req.json();
        if (
            typeof transactionId !== 'string' ||
            typeof memberId !== 'string' ||
            typeof reason !== 'string' ||
            !reason.trim() ||
            typeof adminId !== 'string'
        ) {
            return NextResponse.json({ error: 'Invalid appeal data' }, { status: 400 });
        }

        const currentData = await getStoreData();
        const member = currentData.members.find((m) => m.id === memberId && m.adminId === adminId);
        if (!member) {
            return NextResponse.json({ error: 'Member not found' }, { status: 404 });
        }

        const date = new Date();
        const yyyymmdd =
            date.getFullYear().toString() +
            (date.getMonth() + 1).toString().padStart(2, '0') +
            date.getDate().toString().padStart(2, '0');
        const prefix = `APL-${yyyymmdd}-`;
        const seqs = currentData.appeals
            .map((a) => a.id)
            .filter((id) => id.startsWith(prefix))
            .map((id) => parseInt(id.split('-').pop() || '0', 10))
            .filter((n) => !Number.isNaN(n));
        const nextSeq = seqs.length > 0 ? Math.max(...seqs) + 1 : 1;
        const appealId = `${prefix}${nextSeq.toString().padStart(3, '0')}`;

        const newAppeal: Appeal = {
            id: appealId,
            transactionId,
            memberId,
            reason: reason.trim(),
            status: 'PENDING',
            timestamp: date.toISOString(),
            adminId,
            evidence: typeof evidence === 'string' ? evidence : undefined,
        };

        await saveStoreData(
            {
                ...currentData,
                appeals: [newAppeal, ...currentData.appeals],
            },
            adminId
        );

        return NextResponse.json({ success: true, appeal: newAppeal });
    } catch (err) {
        console.error('Public appeal error:', err);
        return NextResponse.json({ error: 'Failed to submit appeal' }, { status: 500 });
    }
}
