import { NextResponse } from 'next/server';
import { getServerSession } from '@/lib/server/session';
import {
    getAttendanceRecordById,
    getAttendanceSettingsByAdmin,
    upsertSingleAttendanceRecord,
    deleteSingleAttendanceRecord,
} from '@/lib/server/db';
import {
    AttendanceRecord,
    AttendanceStatus,
    DEFAULT_ATTENDANCE_SETTINGS,
} from '@/lib/store';

function getServerLocalParts(now: Date, timeZone: string): { dateStr: string; hours: number; minutes: number } {
    let validTz = 'Asia/Jakarta';
    try {
        Intl.DateTimeFormat('en-CA', { timeZone }).format(now);
        validTz = timeZone;
    } catch {
        // fallback to Asia/Jakarta
    }

    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: validTz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    }).formatToParts(now);

    const map: Record<string, string> = {};
    for (const p of parts) {
        map[p.type] = p.value;
    }

    const dateStr = `${map.year}-${map.month}-${map.day}`;
    const hours = parseInt(map.hour || '0', 10) % 24;
    const minutes = parseInt(map.minute || '0', 10);
    return { dateStr, hours, minutes };
}

function hhmmToMinutes(hhmm: string): number {
    const [h, m] = hhmm.split(':').map((n) => parseInt(n, 10));
    return (Number.isNaN(h) ? 0 : h) * 60 + (Number.isNaN(m) ? 0 : m);
}

export async function POST(req: Request) {
    try {
        const session = await getServerSession();
        if (!session) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const body = await req.json();
        const mode: 'KIOSK_SCAN' | 'MANUAL' = body.mode === 'MANUAL' ? 'MANUAL' : 'KIOSK_SCAN';

        if (mode === 'MANUAL') {
            if (session.role !== 'ADMIN') {
                return NextResponse.json({ error: 'Forbidden: Admin only' }, { status: 403 });
            }
            const rec = body.record as AttendanceRecord | undefined;
            if (!rec || !rec.id || !rec.memberId || !rec.date || !rec.status) {
                return NextResponse.json({ error: 'Invalid record' }, { status: 400 });
            }
            const safeRecord: AttendanceRecord = {
                ...rec,
                adminId: session.adminId,
                recordedBy: rec.recordedBy || session.userId,
            };
            const res = await upsertSingleAttendanceRecord(safeRecord);
            return NextResponse.json({ success: true, record: safeRecord, ...res });
        }

        // KIOSK_SCAN mode: server computes authoritative timestamp & late/early minutes
        const { memberId, scanMode = 'AUTO', evidence, timeZone = 'Asia/Jakarta', clientSettings } = body;
        if (typeof memberId !== 'string' || !memberId) {
            return NextResponse.json({ error: 'Missing memberId' }, { status: 400 });
        }

        const now = new Date();
        const { dateStr, hours, minutes } = getServerLocalParts(now, typeof timeZone === 'string' ? timeZone : 'Asia/Jakarta');
        const currentMinutesOfDay = hours * 60 + minutes;
        const recordId = `ATT__${memberId}__${dateStr}`;

        const [existing, dbSettings] = await Promise.all([
            getAttendanceRecordById(recordId),
            getAttendanceSettingsByAdmin(session.adminId),
        ]);

        const cfg = dbSettings || clientSettings || DEFAULT_ATTENDANCE_SETTINGS;

        let actionType: 'CHECK_IN' | 'CHECK_OUT';
        if (scanMode === 'CHECK_IN') {
            actionType = 'CHECK_IN';
        } else if (scanMode === 'CHECK_OUT') {
            actionType = 'CHECK_OUT';
        } else {
            actionType = existing?.checkInTime ? 'CHECK_OUT' : 'CHECK_IN';
        }

        if (actionType === 'CHECK_IN') {
            if (existing?.checkInTime) {
                return NextResponse.json({
                    success: true,
                    alreadyDone: true,
                    actionType: 'CHECK_IN',
                    record: existing,
                });
            }

            const deadlineMins = hhmmToMinutes(cfg.checkInDeadline || '07:30');
            const tolerance = Number(cfg.lateToleranceMinutes) || 0;
            const diffMins = currentMinutesOfDay - deadlineMins;
            const isLate = diffMins > tolerance;
            const status: AttendanceStatus = isLate ? 'TERLAMBAT' : 'HADIR';
            const lateMinutes = isLate ? diffMins : 0;

            const newRecord: AttendanceRecord = {
                id: recordId,
                memberId,
                date: dateStr,
                checkInTime: now.toISOString(),
                checkOutTime: existing?.checkOutTime,
                status,
                lateMinutes,
                earlyLeaveMinutes: existing?.earlyLeaveMinutes,
                checkInEvidence: typeof evidence === 'string' ? evidence : undefined,
                checkOutEvidence: existing?.checkOutEvidence,
                note: existing?.note,
                recordedBy: session.userId,
                adminId: session.adminId,
            };

            const dbRes = await upsertSingleAttendanceRecord(newRecord);
            return NextResponse.json({
                success: true,
                alreadyDone: false,
                actionType: 'CHECK_IN',
                record: newRecord,
                appliedRuleId: isLate ? cfg.lateRuleId : cfg.onTimeRuleId,
                ...dbRes,
            });
        }

        // CHECK_OUT
        if (existing?.checkOutTime) {
            return NextResponse.json({
                success: true,
                alreadyDone: true,
                actionType: 'CHECK_OUT',
                record: existing,
            });
        }

        if (scanMode === 'AUTO' && existing?.checkInTime) {
            const elapsedMins = Math.floor((now.getTime() - new Date(existing.checkInTime).getTime()) / 60000);
            const minInterval = Number(cfg.minCheckoutIntervalMinutes) || 0;
            if (elapsedMins < minInterval) {
                return NextResponse.json({
                    success: true,
                    tooEarlyForAutoCheckout: true,
                    waitLeftMinutes: minInterval - elapsedMins,
                    actionType: 'CHECK_OUT',
                    record: existing,
                });
            }
        }

        const outStartMins = hhmmToMinutes(cfg.checkOutStart || '15:00');
        const earlyLeaveMinutes = Math.max(0, outStartMins - currentMinutesOfDay);

        const updatedRecord: AttendanceRecord = {
            id: recordId,
            memberId,
            date: dateStr,
            checkInTime: existing?.checkInTime,
            checkOutTime: now.toISOString(),
            status: existing?.status || 'HADIR',
            lateMinutes: existing?.lateMinutes || 0,
            earlyLeaveMinutes,
            checkInEvidence: existing?.checkInEvidence,
            checkOutEvidence: typeof evidence === 'string' ? evidence : undefined,
            note: existing?.note,
            recordedBy: session.userId,
            adminId: session.adminId,
        };

        const dbRes = await upsertSingleAttendanceRecord(updatedRecord);
        return NextResponse.json({
            success: true,
            alreadyDone: false,
            actionType: 'CHECK_OUT',
            record: updatedRecord,
            appliedRuleId: cfg.checkOutRuleId,
            ...dbRes,
        });
    } catch (err) {
        console.error('Attendance API POST error:', err);
        return NextResponse.json({ error: 'Attendance save failed' }, { status: 500 });
    }
}

export async function DELETE(req: Request) {
    try {
        const session = await getServerSession();
        if (!session) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }
        if (session.role !== 'ADMIN') {
            return NextResponse.json({ error: 'Forbidden: Admin only' }, { status: 403 });
        }

        const { searchParams } = new URL(req.url);
        const id = searchParams.get('id');
        if (!id) {
            return NextResponse.json({ error: 'Missing id' }, { status: 400 });
        }

        const res = await deleteSingleAttendanceRecord(id, session.adminId);
        return NextResponse.json({ success: true, ...res });
    } catch (err) {
        console.error('Attendance API DELETE error:', err);
        return NextResponse.json({ error: 'Delete failed' }, { status: 500 });
    }
}
