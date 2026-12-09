'use client';

import React, { useState } from 'react';
import { useStore } from '@/lib/context/StoreContext';
import { useLanguage } from '@/lib/context/LanguageContext';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useDialog } from '@/components/ui/ConfirmDialog';
import {
    Check,
    X,
    Gavel,
    Clock,
    Search,
    ShieldCheck,
    CalendarCheck,
    Award,
    Plus,
} from 'lucide-react';
import styles from './page.module.css';

type HubTab = 'APPEALS' | 'LEAVES' | 'QUESTS';

export default function AppealsPage() {
    const {
        appeals,
        members,
        auditLogs,
        updateAppealStatus,
        deleteTransaction,
        leaveRequests,
        reviewLeaveRequest,
        pointQuests,
        addPointQuest,
        completePointQuest,
        cancelPointQuest,
        currentUser,
        isLoaded
    } = useStore();
    const { t, language } = useLanguage();
    const { confirm, alert } = useDialog();
    const isAdmin = currentUser?.role === 'ADMIN';

    const [hubTab, setHubTab] = useState<HubTab>('APPEALS');
    const [filter, setFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('PENDING');
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedEvidence, setSelectedEvidence] = useState<{ src: string; title: string } | null>(null);

    // Restorative Quest creation modal state
    const [isQuestModalOpen, setIsQuestModalOpen] = useState(false);
    const [questMemberId, setQuestMemberId] = useState('');
    const [questTitle, setQuestTitle] = useState('');
    const [questDescription, setQuestDescription] = useState('');
    const [questPoints, setQuestPoints] = useState(10);

    if (!isLoaded) return <div className={styles.loading}>{t.common.loading}</div>;

    const pendingAppealsCount = appeals.filter(a => a.status === 'PENDING').length;
    const pendingLeavesCount = leaveRequests.filter(l => l.status === 'PENDING').length;
    const activeQuestsCount = pointQuests.filter(q => q.status === 'ACTIVE').length;

    const filteredAppeals = (appeals || [])
        .filter(a => filter === 'ALL' ? true : a.status === filter)
        .filter(a => {
            const member = members.find(m => m.id === a.memberId);
            return (member?.name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
                a.id.toLowerCase().includes(searchQuery.toLowerCase());
        });

    const filteredLeaves = (leaveRequests || [])
        .filter(l => filter === 'ALL' ? true : l.status === filter)
        .filter(l => {
            const member = members.find(m => m.id === l.memberId);
            return (member?.name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
                l.memberId.toLowerCase().includes(searchQuery.toLowerCase()) ||
                l.date.includes(searchQuery);
        });

    const filteredQuests = (pointQuests || [])
        .filter(q => {
            const member = members.find(m => m.id === q.memberId);
            return (member?.name || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
                q.title.toLowerCase().includes(searchQuery.toLowerCase());
        });

    const handleAction = async (id: string, status: 'APPROVED' | 'REJECTED') => {
        const isApproved = status === 'APPROVED';
        const confirmed = await confirm({
            title: isApproved ? t.transactions.approved : t.transactions.rejected,
            message: isApproved
                ? (language === 'id'
                    ? 'Menyetujui banding ini akan otomatis mengembalikan/membatalkan poin transaksi terkait. Lanjutkan?'
                    : 'Approving this appeal will automatically revert the associated points. Are you sure?')
                : (language === 'id'
                    ? 'Yakin ingin menolak pengajuan banding ini?'
                    : 'Are you sure you want to reject this appeal?'),
            confirmLabel: isApproved ? t.transactions.approved : t.transactions.rejected,
            cancelLabel: t.common.cancel,
            variant: isApproved ? 'success' : 'danger'
        });

        if (!confirmed) return;

        const appeal = appeals.find(a => a.id === id);
        if (!appeal) return;

        if (isApproved) {
            deleteTransaction(appeal.transactionId, t.transactions.appealApprovedInfo);
        }

        updateAppealStatus(id, status, status === 'REJECTED' ? t.transactions.appealRejectedInfo : undefined);
    };

    const handleReviewLeave = async (id: string, status: 'APPROVED' | 'REJECTED') => {
        if (!isAdmin) {
            await alert({
                title: 'Akses Terbatas',
                message: 'Hanya Admin yang dapat menyetujui izin online agar catatan kehadiran presensi sinkron.',
                variant: 'warning',
            });
            return;
        }
        const ok = await confirm({
            title: status === 'APPROVED' ? 'Setujui Pengajuan Izin' : 'Tolak Pengajuan Izin',
            message: status === 'APPROVED'
                ? 'Menyetujui pengajuan ini akan otomatis mencatat status IZIN / SAKIT pada daftar kehadiran tanggal tersebut.'
                : 'Yakin ingin menolak pengajuan izin siswa ini?',
            variant: status === 'APPROVED' ? 'success' : 'danger',
            confirmLabel: status === 'APPROVED' ? 'Setujui' : 'Tolak',
            cancelLabel: t.common.cancel,
        });
        if (ok) {
            reviewLeaveRequest(id, status);
        }
    };

    const handleCreateQuest = (e: React.FormEvent) => {
        e.preventDefault();
        if (!questMemberId || !questTitle.trim()) return;
        addPointQuest({
            memberId: questMemberId,
            title: questTitle.trim(),
            description: questDescription.trim() || questTitle.trim(),
            rewardPoints: Math.max(1, Number(questPoints) || 10),
        });
        setIsQuestModalOpen(false);
        setQuestMemberId('');
        setQuestTitle('');
        setQuestDescription('');
        setQuestPoints(10);
    };

    const handleCompleteQuest = async (questId: string, memberName: string, rewardPoints: number) => {
        const ok = await confirm({
            title: 'Selesaikan Misi Pemulihan',
            message: `Tandai misi selesai dan tambahkan +${rewardPoints} poin pemulihan ke ${memberName}?`,
            variant: 'success',
            confirmLabel: 'Selesai & Beri Poin',
            cancelLabel: t.common.cancel,
        });
        if (ok) {
            completePointQuest(questId);
        }
    };

    const sortedMembersForQuest = [...members].sort((a, b) => a.totalPoints - b.totalPoints);

    return (
        <div className={styles.page}>
            <header className={styles.header}>
                <div className={styles.headerTitle}>
                    <Gavel className={styles.headerIcon} size={22} />
                    <div>
                        <h1>{language === 'id' ? 'Banding, Izin & Pemulihan' : t.transactions.appeals}</h1>
                        <p>{language === 'id' ? 'Kelola banding poin, pengajuan izin online siswa, dan misi pemulihan karakter.' : t.sidebar.appealsManagement}</p>
                    </div>
                </div>
            </header>

            {/* Hub Sub-Tabs */}
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
                <Button
                    variant={hubTab === 'APPEALS' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setHubTab('APPEALS')}
                >
                    <Gavel size={14} /> Banding Poin ({pendingAppealsCount})
                </Button>
                <Button
                    variant={hubTab === 'LEAVES' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setHubTab('LEAVES')}
                >
                    <CalendarCheck size={14} /> Izin / Sakit Online ({pendingLeavesCount})
                </Button>
                <Button
                    variant={hubTab === 'QUESTS' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setHubTab('QUESTS')}
                >
                    <Award size={14} /> Misi Pemulihan ({activeQuestsCount})
                </Button>
            </div>

            <div className={styles.controls}>
                <div className={styles.searchBox}>
                    <Search size={16} />
                    <input
                        type="text"
                        placeholder={t.sidebar.searchMemberPlaceholder}
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                    />
                </div>
                {hubTab !== 'QUESTS' ? (
                    <div className={styles.filterGroup}>
                        <Button
                            variant={filter === 'ALL' ? 'primary' : 'secondary'}
                            size="sm"
                            onClick={() => setFilter('ALL')}
                        >
                            {t.sidebar.allFilter}
                        </Button>
                        <Button
                            variant={filter === 'PENDING' ? 'primary' : 'secondary'}
                            size="sm"
                            onClick={() => setFilter('PENDING')}
                        >
                            {t.transactions.pending}
                        </Button>
                        <Button
                            variant={filter === 'APPROVED' ? 'primary' : 'secondary'}
                            size="sm"
                            onClick={() => setFilter('APPROVED')}
                        >
                            {t.transactions.approved}
                        </Button>
                        <Button
                            variant={filter === 'REJECTED' ? 'primary' : 'secondary'}
                            size="sm"
                            onClick={() => setFilter('REJECTED')}
                        >
                            {t.transactions.rejected}
                        </Button>
                    </div>
                ) : (
                    <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                            if (sortedMembersForQuest.length > 0 && !questMemberId) {
                                setQuestMemberId(sortedMembersForQuest[0].id);
                            }
                            setIsQuestModalOpen(true);
                        }}
                    >
                        <Plus size={15} /> Beri Misi Pemulihan
                    </Button>
                )}
            </div>

            {/* TAB 1: BANDING POIN */}
            {hubTab === 'APPEALS' && (
                <div className={styles.grid}>
                    {filteredAppeals.length > 0 ? (
                        filteredAppeals.map(appeal => {
                            const member = members.find(m => m.id === appeal.memberId);
                            const log = auditLogs.find(l => l.id === appeal.transactionId);

                            return (
                                <div key={appeal.id} className={styles.card}>
                                    <div className={styles.cardHeader}>
                                        <div className={styles.memberInfo}>
                                            <div className={styles.avatar}>
                                                {member?.name.charAt(0).toUpperCase()}
                                            </div>
                                            <div>
                                                <h3>{member?.name}</h3>
                                                <span className={styles.memberId}>{appeal.memberId}</span>
                                            </div>
                                        </div>
                                        <div className={`${styles.statusBadge} ${styles[appeal.status.toLowerCase()]}`}>
                                            {appeal.status === 'PENDING' ? t.transactions.pending : appeal.status === 'APPROVED' ? t.transactions.approved : t.transactions.rejected}
                                        </div>
                                    </div>

                                    <div className={styles.appealContent}>
                                        <div className={styles.infoRow}>
                                            <Clock size={14} />
                                            <span>{new Date(appeal.timestamp).toLocaleString()}</span>
                                        </div>
                                        <div className={styles.reasonBox}>
                                            <p>&ldquo;{appeal.reason}&rdquo;</p>
                                        </div>

                                        {appeal.evidence && (
                                            <div className={styles.evidencePreview}>
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedEvidence({ src: appeal.evidence!, title: t.dashboard.appealEvidence })}
                                                    aria-label={language === 'id' ? `Lihat bukti banding ${member?.name || ''}` : `View appeal evidence ${member?.name || ''}`}
                                                    style={{ padding: 0, border: 'none', background: 'none', cursor: 'pointer', display: 'inline-block' }}
                                                >
                                                    <img
                                                        src={appeal.evidence}
                                                        alt="Bukti Banding"
                                                        className={styles.evidenceThumb}
                                                    />
                                                </button>
                                            </div>
                                        )}

                                        {log && (
                                            <div className={styles.transactionPreview}>
                                                <span className={styles.txLabel}>{t.sidebar.contestedTransaction}</span>
                                                <div className={styles.txInfo}>
                                                    <span className={styles.txDetails}>{log.details}</span>
                                                    <span className={`${styles.txPoints} ${log.points >= 0 ? styles.positive : styles.negative}`}>
                                                        {log.points >= 0 ? '+' : ''}{log.points} pts
                                                    </span>
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    {appeal.status === 'PENDING' && (
                                        <div className={styles.cardActions}>
                                            <Button
                                                variant="danger"
                                                className={styles.actionBtn}
                                                onClick={() => handleAction(appeal.id, 'REJECTED')}
                                            >
                                                <X size={15} /> {t.transactions.rejected}
                                            </Button>
                                            <Button
                                                variant="primary"
                                                className={styles.actionBtn}
                                                onClick={() => handleAction(appeal.id, 'APPROVED')}
                                            >
                                                <Check size={15} /> {t.transactions.approved}
                                            </Button>
                                        </div>
                                    )}
                                </div>
                            );
                        })
                    ) : (
                        <div className={styles.emptyState}>
                            <ShieldCheck size={48} />
                            <p>{t.sidebar.noAppealsFound}</p>
                        </div>
                    )}
                </div>
            )}

            {/* TAB 2: IZIN / SAKIT ONLINE */}
            {hubTab === 'LEAVES' && (
                <div className={styles.grid}>
                    {filteredLeaves.length > 0 ? (
                        filteredLeaves.map((leave) => {
                            const member = members.find(m => m.id === leave.memberId);
                            return (
                                <div key={leave.id} className={styles.card}>
                                    <div className={styles.cardHeader}>
                                        <div className={styles.memberInfo}>
                                            <div className={styles.avatar}>
                                                {member?.name?.charAt(0).toUpperCase() || '?'}
                                            </div>
                                            <div>
                                                <h3>{member?.name || leave.memberId}</h3>
                                                <span className={styles.memberId}>
                                                    {member?.division || ''} • Tanggal {leave.date} • <strong>{leave.type}</strong>
                                                </span>
                                            </div>
                                        </div>
                                        <div className={`${styles.statusBadge} ${styles[leave.status.toLowerCase()]}`}>
                                            {leave.status === 'PENDING' ? t.transactions.pending : leave.status === 'APPROVED' ? t.transactions.approved : t.transactions.rejected}
                                        </div>
                                    </div>

                                    <div className={styles.appealContent}>
                                        <div className={styles.infoRow}>
                                            <Clock size={14} />
                                            <span>Diajukan {new Date(leave.timestamp).toLocaleString()}</span>
                                        </div>
                                        <div className={styles.reasonBox}>
                                            <p>&ldquo;{leave.reason}&rdquo;</p>
                                        </div>

                                        {leave.evidence && (
                                            <div className={styles.evidencePreview}>
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedEvidence({ src: leave.evidence!, title: `Surat ${leave.type} • ${member?.name || leave.memberId}` })}
                                                    aria-label={`Lihat surat keterangan ${member?.name || leave.memberId}`}
                                                    style={{ padding: 0, border: 'none', background: 'none', cursor: 'pointer', display: 'inline-block' }}
                                                >
                                                    <img
                                                        src={leave.evidence}
                                                        alt="Surat Keterangan"
                                                        className={styles.evidenceThumb}
                                                    />
                                                </button>
                                            </div>
                                        )}
                                    </div>

                                    {leave.status === 'PENDING' && isAdmin && (
                                        <div className={styles.cardActions}>
                                            <Button
                                                variant="danger"
                                                className={styles.actionBtn}
                                                onClick={() => handleReviewLeave(leave.id, 'REJECTED')}
                                            >
                                                <X size={15} /> Tolak
                                            </Button>
                                            <Button
                                                variant="primary"
                                                className={styles.actionBtn}
                                                onClick={() => handleReviewLeave(leave.id, 'APPROVED')}
                                            >
                                                <Check size={15} /> Setujui ({leave.type})
                                            </Button>
                                        </div>
                                    )}
                                </div>
                            );
                        })
                    ) : (
                        <div className={styles.emptyState}>
                            <CalendarCheck size={48} />
                            <p>Belum ada pengajuan izin atau sakit online untuk filter ini.</p>
                        </div>
                    )}
                </div>
            )}

            {/* TAB 3: MISI PEMULIHAN POIN */}
            {hubTab === 'QUESTS' && (
                <div className={styles.grid}>
                    {filteredQuests.length > 0 ? (
                        filteredQuests.map((quest) => {
                            const member = members.find(m => m.id === quest.memberId);
                            const badgeStatus =
                                quest.status === 'COMPLETED'
                                    ? 'approved'
                                    : quest.status === 'CANCELLED'
                                      ? 'rejected'
                                      : 'pending';
                            return (
                                <div key={quest.id} className={styles.card}>
                                    <div className={styles.cardHeader}>
                                        <div className={styles.memberInfo}>
                                            <div className={styles.avatar}>
                                                {member?.name?.charAt(0).toUpperCase() || '?'}
                                            </div>
                                            <div>
                                                <h3>{member?.name || quest.memberId}</h3>
                                                <span className={styles.memberId}>
                                                    {member?.division || ''} • Bonus +{quest.rewardPoints} poin
                                                </span>
                                            </div>
                                        </div>
                                        <div className={`${styles.statusBadge} ${styles[badgeStatus]}`}>
                                            {quest.status === 'COMPLETED' ? 'Selesai' : quest.status === 'CANCELLED' ? 'Dibatalkan' : 'Aktif'}
                                        </div>
                                    </div>

                                    <div className={styles.appealContent}>
                                        <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--color-text-main)' }}>
                                            {quest.title}
                                        </div>
                                        <div className={styles.reasonBox}>
                                            <p>{quest.description}</p>
                                        </div>
                                        <div className={styles.infoRow}>
                                            <Clock size={14} />
                                            <span>Oleh {quest.assignedBy} • {new Date(quest.createdAt).toLocaleDateString()}</span>
                                        </div>
                                    </div>

                                    {quest.status === 'ACTIVE' && (
                                        <div className={styles.cardActions}>
                                            <Button
                                                variant="secondary"
                                                className={styles.actionBtn}
                                                onClick={() => cancelPointQuest(quest.id)}
                                            >
                                                <X size={15} /> Batalkan
                                            </Button>
                                            <Button
                                                variant="primary"
                                                className={styles.actionBtn}
                                                onClick={() => handleCompleteQuest(quest.id, member?.name || quest.memberId, quest.rewardPoints)}
                                            >
                                                <Check size={15} /> Selesai (+{quest.rewardPoints})
                                            </Button>
                                        </div>
                                    )}
                                </div>
                            );
                        })
                    ) : (
                        <div className={styles.emptyState}>
                            <Award size={48} />
                            <p>Belum ada misi pemulihan poin. Klik &ldquo;Beri Misi Pemulihan&rdquo; untuk memulai pembinaan positif.</p>
                        </div>
                    )}
                </div>
            )}

            <Modal
                isOpen={!!selectedEvidence}
                onClose={() => setSelectedEvidence(null)}
                title={selectedEvidence?.title || 'Bukti Lampiran'}
            >
                {selectedEvidence && (
                    <div className={styles.evidenceModalContent}>
                        <img src={selectedEvidence.src} alt="Full Bukti" className={styles.evidenceFullImg} />
                        <Button variant="secondary" onClick={() => setSelectedEvidence(null)} className="w-full">
                            {t.dashboard.close}
                        </Button>
                    </div>
                )}
            </Modal>

            <Modal
                isOpen={isQuestModalOpen}
                onClose={() => setIsQuestModalOpen(false)}
                title="Beri Misi Pemulihan Poin"
                maxWidth="480px"
            >
                <form onSubmit={handleCreateQuest} style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    <div>
                        <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                            Pilih Anggota (Diurutkan Poin Terendah)
                        </label>
                        <select
                            required
                            value={questMemberId}
                            onChange={(e) => setQuestMemberId(e.target.value)}
                            style={{
                                width: '100%',
                                padding: '0.6rem 0.75rem',
                                borderRadius: '8px',
                                border: '1px solid var(--color-border)',
                                background: 'var(--color-surface)',
                                color: 'var(--color-text-main)',
                            }}
                        >
                            <option value="">-- Pilih Anggota --</option>
                            {sortedMembersForQuest.map((m) => (
                                <option key={m.id} value={m.id}>
                                    {m.name} ({m.division}) • {m.totalPoints} pts
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                            Judul Misi Pembinaan
                        </label>
                        <input
                            type="text"
                            required
                            placeholder="Contoh: Piket Perpustakaan / Membantu Kebersihan Lab"
                            value={questTitle}
                            onChange={(e) => setQuestTitle(e.target.value)}
                            style={{
                                width: '100%',
                                padding: '0.6rem 0.75rem',
                                borderRadius: '8px',
                                border: '1px solid var(--color-border)',
                                background: 'var(--color-surface)',
                                color: 'var(--color-text-main)',
                            }}
                        />
                    </div>

                    <div>
                        <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                            Deskripsi / Syarat Penyelesaian
                        </label>
                        <textarea
                            rows={3}
                            placeholder="Jelaskan tugas yang perlu diselesaikan siswa untuk memulihkan poin..."
                            value={questDescription}
                            onChange={(e) => setQuestDescription(e.target.value)}
                            style={{
                                width: '100%',
                                padding: '0.6rem 0.75rem',
                                borderRadius: '8px',
                                border: '1px solid var(--color-border)',
                                background: 'var(--color-surface)',
                                color: 'var(--color-text-main)',
                                fontFamily: 'inherit',
                            }}
                        />
                    </div>

                    <div>
                        <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                            Poin Pemulihan (+)
                        </label>
                        <input
                            type="number"
                            min={1}
                            max={100}
                            required
                            value={questPoints}
                            onChange={(e) => setQuestPoints(Number(e.target.value))}
                            style={{
                                width: '100%',
                                padding: '0.6rem 0.75rem',
                                borderRadius: '8px',
                                border: '1px solid var(--color-border)',
                                background: 'var(--color-surface)',
                                color: 'var(--color-text-main)',
                            }}
                        />
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.25rem' }}>
                        <Button type="button" variant="secondary" onClick={() => setIsQuestModalOpen(false)}>
                            {t.common.cancel}
                        </Button>
                        <Button type="submit" variant="primary">
                            <Award size={15} /> Simpan Misi
                        </Button>
                    </div>
                </form>
            </Modal>
        </div>
    );
}
