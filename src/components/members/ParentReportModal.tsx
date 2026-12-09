'use client';

import React, { useMemo, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { useStore } from '@/lib/context/StoreContext';
import { Member } from '@/lib/store';
import { computeAttendanceSummary } from '@/lib/attendanceUtils';
import { Check, Copy, MessageCircle, Printer, Flame } from 'lucide-react';

interface ParentReportModalProps {
    isOpen: boolean;
    onClose: () => void;
    member: Member | null;
}

export const ParentReportModal: React.FC<ParentReportModalProps> = ({
    isOpen,
    onClose,
    member,
}) => {
    const { attendanceRecords, auditLogs, pointQuests } = useStore();
    const [period, setPeriod] = useState<'MONTH' | 'WEEK'>('MONTH');
    const [parentPhone, setParentPhone] = useState('');
    const [copied, setCopied] = useState(false);

    const reportData = useMemo(() => {
        if (!member) return null;

        const now = new Date();
        const startDate = new Date(now);
        if (period === 'WEEK') {
            startDate.setDate(now.getDate() - 7);
        } else {
            startDate.setDate(1);
        }
        const startStr = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, '0')}-${String(startDate.getDate()).padStart(2, '0')}`;

        const memberRecords = attendanceRecords.filter((r) => r.memberId === member.id);
        const periodRecords = memberRecords.filter((r) => r.date >= startStr);
        const summary = computeAttendanceSummary(periodRecords);
        const totalStreak = computeAttendanceSummary(memberRecords).streakDays;

        const periodLogs = auditLogs.filter(
            (l) => l.memberId === member.id && l.timestamp >= startDate.toISOString()
        );
        const achievements = periodLogs.filter((l) => l.points > 0);
        const violations = periodLogs.filter((l) => l.points < 0);
        const activeQuests = pointQuests.filter((q) => q.memberId === member.id && q.status === 'ACTIVE');

        const totalDays = periodRecords.length;
        const presentPct = totalDays > 0
            ? Math.round(((summary.hadir + summary.terlambat) / totalDays) * 100)
            : 100;

        const periodLabel = period === 'WEEK' ? '7 Hari Terakhir' : 'Bulan Berjalan';

        const defaultMsg = [
            `*LAPORAN PERKEMBANGAN ANGGOTA - POINKITA*`,
            `Periode: ${periodLabel}`,
            ``,
            `Nama: *${member.name}* (${member.id})`,
            `Kelas/Divisi: ${member.division}`,
            `Total Poin Saat Ini: *${member.totalPoints} poin*`,
            ``,
            `*Ringkasan Kehadiran (${periodLabel}):*`,
            `- Hadir Tepat Waktu: ${summary.hadir} hari`,
            `- Terlambat: ${summary.terlambat} hari`,
            `- Izin / Sakit: ${summary.izin + summary.sakit} hari`,
            `- Alpa: ${summary.alpa} hari`,
            `- Tingkat Kehadiran: ${presentPct}%`,
            totalStreak > 0 ? `- Streak Tepat Waktu: ${totalStreak} hari beruntun 🔥` : '',
            ``,
            `*Catatan Poin (${periodLabel}):*`,
            `- Pencapaian Positif: ${achievements.length} catatan`,
            `- Catatan Pelanggaran: ${violations.length} catatan`,
            activeQuests.length > 0
                ? `- Misi Pemulihan Aktif: ${activeQuests.map((q) => q.title).join(', ')}`
                : '',
            ``,
            `Terima kasih atas dukungan Bapak/Ibu dalam mendampingi kedisiplinan ${member.name}.`,
        ]
            .filter((line) => line !== undefined)
            .join('\n')
            .replace(/\n{3,}/g, '\n\n');

        return {
            summary,
            totalStreak,
            presentPct,
            achievementsCount: achievements.length,
            violationsCount: violations.length,
            activeQuests,
            defaultMsg,
            periodLabel,
        };
    }, [member, period, attendanceRecords, auditLogs, pointQuests]);

    const [customMessage, setCustomMessage] = useState<string | null>(null);

    if (!member || !reportData) return null;

    const finalText = customMessage !== null ? customMessage : reportData.defaultMsg;

    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(finalText);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2500);
        } catch {
            // fallback
        }
    };

    const handleOpenWhatsApp = () => {
        let digits = parentPhone.replace(/[^0-9]/g, '');
        if (digits.startsWith('0')) digits = '62' + digits.slice(1);
        const url = digits
            ? `https://wa.me/${digits}?text=${encodeURIComponent(finalText)}`
            : `https://wa.me/?text=${encodeURIComponent(finalText)}`;
        window.open(url, '_blank');
    };

    const handlePrintCard = () => {
        const win = window.open('', '_blank');
        if (!win) return;
        win.document.write(`
            <html>
            <head>
                <title>Rapor Karakter - ${member.name}</title>
                <style>
                    body { font-family: system-ui, -apple-system, sans-serif; padding: 32px; color: #111827; max-width: 720px; margin: 0 auto; }
                    .card { border: 2px solid #6d28d9; border-radius: 16px; padding: 28px; }
                    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #e5e7eb; padding-bottom: 16px; margin-bottom: 20px; }
                    .brand { font-size: 20px; font-weight: 800; color: #6d28d9; }
                    .sub { font-size: 13px; color: #6b7280; }
                    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin: 18px 0; }
                    .stat { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 10px; padding: 12px; text-align: center; }
                    .statVal { font-size: 22px; font-weight: 800; color: #111827; }
                    .statLabel { font-size: 12px; color: #6b7280; margin-top: 2px; }
                    .msg { white-space: pre-wrap; font-size: 13px; line-height: 1.6; background: #f5f3ff; padding: 16px; border-radius: 10px; }
                    @media print { .no-print { display: none; } }
                </style>
            </head>
            <body>
                <div class="card">
                    <div class="header">
                        <div>
                            <div class="brand">Poinkita • Rapor Karakter & Presensi</div>
                            <div class="sub">${member.name} (${member.id}) • ${member.division}</div>
                        </div>
                        <div class="sub">Periode: ${reportData.periodLabel}</div>
                    </div>
                    <div class="grid">
                        <div class="stat"><div class="statVal">${member.totalPoints}</div><div class="statLabel">Total Poin</div></div>
                        <div class="stat"><div class="statVal">${reportData.presentPct}%</div><div class="statLabel">Kehadiran</div></div>
                        <div class="stat"><div class="statVal">${reportData.totalStreak} hari</div><div class="statLabel">Streak Tepat Waktu</div></div>
                    </div>
                    <div class="msg">${finalText.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>
                    <div style="margin-top:20px; text-align:right;" class="no-print">
                        <button onclick="window.print()" style="padding:10px 18px; background:#6d28d9; color:#fff; border:none; border-radius:8px; cursor:pointer; font-weight:600;">Cetak / Simpan PDF</button>
                    </div>
                </div>
            </body>
            </html>
        `);
        win.document.close();
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={() => {
                setCustomMessage(null);
                onClose();
            }}
            title={`Laporan Wali Murid • ${member.name}`}
            maxWidth="580px"
            footer={
                <>
                    <Button variant="secondary" onClick={handlePrintCard}>
                        <Printer size={15} /> Cetak / PDF
                    </Button>
                    <Button variant="secondary" onClick={handleCopy}>
                        {copied ? <Check size={15} color="var(--color-success)" /> : <Copy size={15} />}
                        {copied ? 'Tersalin!' : 'Salin Teks'}
                    </Button>
                    <Button variant="primary" onClick={handleOpenWhatsApp}>
                        <MessageCircle size={15} /> Kirim WhatsApp
                    </Button>
                </>
            }
        >
            <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', gap: '0.4rem' }}>
                        <button
                            type="button"
                            onClick={() => {
                                setPeriod('MONTH');
                                setCustomMessage(null);
                            }}
                            style={{
                                padding: '0.35rem 0.75rem',
                                borderRadius: '9999px',
                                border: '1px solid var(--color-border)',
                                background: period === 'MONTH' ? 'var(--color-primary)' : 'var(--color-bg-subtle)',
                                color: period === 'MONTH' ? '#fff' : 'var(--color-text-secondary)',
                                fontSize: '0.8rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                            }}
                        >
                            Bulan Ini
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setPeriod('WEEK');
                                setCustomMessage(null);
                            }}
                            style={{
                                padding: '0.35rem 0.75rem',
                                borderRadius: '9999px',
                                border: '1px solid var(--color-border)',
                                background: period === 'WEEK' ? 'var(--color-primary)' : 'var(--color-bg-subtle)',
                                color: period === 'WEEK' ? '#fff' : 'var(--color-text-secondary)',
                                fontSize: '0.8rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                            }}
                        >
                            7 Hari Terakhir
                        </button>
                    </div>

                    {reportData.totalStreak > 0 && (
                        <span
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.3rem',
                                padding: '0.28rem 0.65rem',
                                borderRadius: '9999px',
                                background: '#fff7ed',
                                color: '#ea580c',
                                fontSize: '0.78rem',
                                fontWeight: 700,
                            }}
                        >
                            <Flame size={14} /> Streak {reportData.totalStreak} Hari
                        </span>
                    )}
                </div>

                <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '0.35rem' }}>
                        Nomor WhatsApp Orang Tua / Wali (Opsional)
                    </label>
                    <input
                        type="tel"
                        placeholder="Contoh: 081234567890 (kosongkan untuk pilih kontak di WA)"
                        value={parentPhone}
                        onChange={(e) => setParentPhone(e.target.value)}
                        style={{
                            width: '100%',
                            padding: '0.55rem 0.8rem',
                            borderRadius: '8px',
                            border: '1px solid var(--color-border)',
                            background: 'var(--color-bg-subtle)',
                            color: 'var(--color-text-main)',
                            fontSize: '0.85rem',
                        }}
                    />
                </div>

                <div>
                    <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-text-secondary)', marginBottom: '0.35rem' }}>
                        Pratinjau Pesan (Dapat Diedit)
                    </label>
                    <textarea
                        rows={11}
                        value={finalText}
                        onChange={(e) => setCustomMessage(e.target.value)}
                        style={{
                            width: '100%',
                            padding: '0.75rem',
                            borderRadius: '10px',
                            border: '1px solid var(--color-border)',
                            background: 'var(--color-bg-subtle)',
                            color: 'var(--color-text-main)',
                            fontSize: '0.82rem',
                            lineHeight: 1.5,
                            fontFamily: 'inherit',
                        }}
                    />
                </div>
            </div>
        </Modal>
    );
};
