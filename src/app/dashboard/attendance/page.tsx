'use client';

import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useStore } from '@/lib/context/StoreContext';
import { useLanguage } from '@/lib/context/LanguageContext';
import { useDialog } from '@/components/ui/ConfirmDialog';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { FaceEnrollModal } from '@/components/face/FaceEnrollModal';
import { Member } from '@/lib/store';
import {
    loadFaceModels,
    detectSingleFace,
    matchFaceDescriptor,
    captureVideoFrame,
} from '@/lib/faceRecognition';
import {
    ScanFace,
    Camera,
    CameraOff,
    RefreshCw,
    Eye,
    CheckCircle2,
    AlertTriangle,
    Users,
    History,
    Plus,
    Loader2,
    ShieldCheck,
    Maximize2,
    Minimize2,
} from 'lucide-react';
import styles from './page.module.css';

interface ScanToast {
    type: 'success' | 'warning' | 'error';
    message: string;
}

interface LivenessTracker {
    memberId: string;
    maxEar: number;
    sawOpen: boolean;
    sawBlink: boolean;
    expiresAt: number;
}

function playSuccessBeep() {
    try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.12);
        gain.gain.setValueAtTime(0.08, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.22);
    } catch {
        // Ignore audio errors if blocked by browser policy
    }
}

export default function FaceAttendancePage() {
    const {
        members,
        rules,
        transactions,
        currentUser,
        addRule,
        addTransaction,
        updateMembers,
        generateId,
    } = useStore();
    const { t } = useLanguage();
    const { alert } = useDialog();

    const isAdmin = currentUser?.role === 'ADMIN';

    // Attendance rules preference: highlight oncePerDay rules first
    const sortedRules = useMemo(() => {
        return [...rules].sort((a, b) => {
            if (a.oncePerDay && !b.oncePerDay) return -1;
            if (!a.oncePerDay && b.oncePerDay) return 1;
            return b.points - a.points;
        });
    }, [rules]);

    const [selectedRuleId, setSelectedRuleId] = useState<string>('');
    const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
    const [livenessEnabled, setLivenessEnabled] = useState(true);
    const [saveEvidence, setSaveEvidence] = useState(true);

    // Camera & AI states
    const [isCameraActive, setIsCameraActive] = useState(false);
    const [isModelLoading, setIsModelLoading] = useState(false);
    const [isCameraReady, setIsCameraReady] = useState(false);
    const [hudStatus, setHudStatus] = useState<{
        tone: 'neutral' | 'success' | 'warning' | 'liveness';
        text: string;
    }>({ tone: 'neutral', text: 'Kamera belum aktif' });
    const [toast, setToast] = useState<ScanToast | null>(null);

    // Right panel tabs & search
    const [rightTab, setRightTab] = useState<'TODAY' | 'ENROLL'>('TODAY');
    const [memberFilter, setMemberFilter] = useState('');
    const [faceStatusFilter, setFaceStatusFilter] = useState<'ALL' | 'UNENROLLED' | 'ENROLLED'>('ALL');
    const [isKioskMode, setIsKioskMode] = useState(false);
    const [faceEnrollMember, setFaceEnrollMember] = useState<Member | null>(null);
    const [zoomImage, setZoomImage] = useState<string | null>(null);

    // Refs for live detection loop without restarting stream on state updates
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const scanTimerRef = useRef<number | null>(null);
    const toastTimerRef = useRef<number | null>(null);

    const cooldownMapRef = useRef<Map<string, number>>(new Map());
    const localDailyLockRef = useRef<Set<string>>(new Set());
    const livenessRef = useRef<LivenessTracker | null>(null);

    const latestRef = useRef({
        members,
        rules,
        transactions,
        selectedRuleId,
        livenessEnabled,
        saveEvidence,
        facingMode,
        currentUser,
    });

    useEffect(() => {
        latestRef.current = {
            members,
            rules,
            transactions,
            selectedRuleId,
            livenessEnabled,
            saveEvidence,
            facingMode,
            currentUser,
        };
    }, [members, rules, transactions, selectedRuleId, livenessEnabled, saveEvidence, facingMode, currentUser]);

    // Auto-select default rule
    useEffect(() => {
        if (!selectedRuleId && sortedRules.length > 0) {
            setSelectedRuleId(sortedRules[0].id);
        } else if (selectedRuleId && !rules.some((r) => r.id === selectedRuleId)) {
            setSelectedRuleId(sortedRules[0]?.id || '');
        }
    }, [sortedRules, rules, selectedRuleId]);

    const enrolledMembers = useMemo(
        () => members.filter((m) => Array.isArray(m.faceDescriptor) && m.faceDescriptor.length === 128),
        [members]
    );

    const todayStr = new Date().toLocaleDateString();

    const todayAttendanceTx = useMemo(() => {
        return transactions.filter((tx) => {
            const txDate = new Date(tx.timestamp).toLocaleDateString();
            if (txDate !== todayStr) return false;
            if (selectedRuleId) return tx.ruleId === selectedRuleId;
            return true;
        });
    }, [transactions, todayStr, selectedRuleId]);

    const showToast = useCallback((nextToast: ScanToast) => {
        setToast(nextToast);
        if (toastTimerRef.current !== null) {
            window.clearTimeout(toastTimerRef.current);
        }
        toastTimerRef.current = window.setTimeout(() => {
            setToast(null);
        }, 3800);
    }, []);

    const stopCamera = useCallback(() => {
        if (scanTimerRef.current !== null) {
            window.clearTimeout(scanTimerRef.current);
            scanTimerRef.current = null;
        }
        if (streamRef.current) {
            streamRef.current.getTracks().forEach((track) => track.stop());
            streamRef.current = null;
        }
        if (videoRef.current) {
            videoRef.current.srcObject = null;
        }
        if (canvasRef.current) {
            const ctx = canvasRef.current.getContext('2d');
            ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
        }
        livenessRef.current = null;
        setIsCameraReady(false);
        setHudStatus({ tone: 'neutral', text: 'Kamera dijeda' });
    }, []);

    const startCamera = useCallback(async () => {
        stopCamera();
        setIsModelLoading(true);
        setHudStatus({ tone: 'neutral', text: 'Memuat model AI wajah...' });

        try {
            await loadFaceModels();
            setIsModelLoading(false);

            if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                setIsCameraActive(false);
                showToast({
                    type: 'error',
                    message: 'Browser tidak mendukung kamera atau halaman belum memakai HTTPS.',
                });
                return;
            }

            const stream = await navigator.mediaDevices.getUserMedia({
                video: {
                    facingMode,
                    width: { ideal: 640 },
                    height: { ideal: 480 },
                },
                audio: false,
            });

            streamRef.current = stream;
            if (videoRef.current) {
                videoRef.current.srcObject = stream;
                await videoRef.current.play();
                setIsCameraReady(true);
                setHudStatus({ tone: 'neutral', text: 'Arahkan wajah ke kamera...' });
            }
        } catch (err: any) {
            console.error('Attendance camera start error:', err);
            setIsModelLoading(false);
            setIsCameraActive(false);
            showToast({
                type: 'error',
                message:
                    err?.name === 'NotAllowedError'
                        ? 'Izin kamera ditolak. Harap aktifkan izin kamera di browser.'
                        : 'Gagal membuka kamera perangkat.',
            });
        }
    }, [facingMode, stopCamera, showToast]);

    useEffect(() => {
        if (isCameraActive) {
            startCamera();
        } else {
            stopCamera();
        }
        return () => {
            stopCamera();
        };
    }, [isCameraActive, facingMode, startCamera, stopCamera]);

    const drawOverlayBox = (
        box: { x: number; y: number; width: number; height: number } | null,
        label: string,
        color: string
    ) => {
        const canvas = canvasRef.current;
        const video = videoRef.current;
        if (!canvas || !video || !video.videoWidth || !video.videoHeight) return;

        if (canvas.width !== video.clientWidth || canvas.height !== video.clientHeight) {
            canvas.width = video.clientWidth;
            canvas.height = video.clientHeight;
        }

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        if (!box) return;

        // Calculate object-fit: cover mapping from video coordinates to displayed canvas
        const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
        const offsetX = (canvas.width - video.videoWidth * scale) / 2;
        const offsetY = (canvas.height - video.videoHeight * scale) / 2;

        let drawX = box.x * scale + offsetX;
        const drawY = box.y * scale + offsetY;
        const drawW = box.width * scale;
        const drawH = box.height * scale;

        if (latestRef.current.facingMode === 'user') {
            drawX = canvas.width - drawX - drawW;
        }

        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(drawX, drawY, drawW, drawH, 12);
        ctx.stroke();

        if (label) {
            ctx.font = '600 13px sans-serif';
            const textWidth = ctx.measureText(label).width;
            const pillW = textWidth + 16;
            const pillH = 26;
            const pillX = Math.max(8, Math.min(canvas.width - pillW - 8, drawX));
            const pillY = Math.max(8, drawY - pillH - 6);

            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.roundRect(pillX, pillY, pillW, pillH, 8);
            ctx.fill();

            ctx.fillStyle = '#ffffff';
            ctx.fillText(label, pillX + 8, pillY + 17);
        }
    };

    const recordMemberAttendance = useCallback(
        (member: Member, confidence: number) => {
            const { rules: currRules, selectedRuleId: currRuleId, transactions: currTx, currentUser: currUser, saveEvidence: shouldSaveEvidence } =
                latestRef.current;

            const activeRule = currRules.find((r) => r.id === currRuleId);
            if (!activeRule || !currUser) {
                showToast({
                    type: 'warning',
                    message: 'Pilih aturan presensi terlebih dahulu.',
                });
                return;
            }

            const now = Date.now();
            const lastTime = cooldownMapRef.current.get(member.id) || 0;
            if (now - lastTime < 5000) {
                return;
            }

            const todayLocal = new Date().toLocaleDateString();
            const lockKey = `${member.id}:${activeRule.id}:${todayLocal}`;

            if (activeRule.oncePerDay) {
                const alreadyRecorded =
                    localDailyLockRef.current.has(lockKey) ||
                    currTx.some((tx) => {
                        const txDate = new Date(tx.timestamp).toLocaleDateString();
                        return tx.memberId === member.id && tx.ruleId === activeRule.id && txDate === todayLocal;
                    });

                if (alreadyRecorded) {
                    cooldownMapRef.current.set(member.id, now);
                    setHudStatus({
                        tone: 'warning',
                        text: `${member.name} sudah presensi hari ini`,
                    });
                    showToast({
                        type: 'warning',
                        message: `${member.name} sudah tercatat untuk "${activeRule.description}" hari ini.`,
                    });
                    return;
                }
            }

            cooldownMapRef.current.set(member.id, now);
            localDailyLockRef.current.add(lockKey);

            const evidencePhoto =
                shouldSaveEvidence && videoRef.current ? captureVideoFrame(videoRef.current, 480, 0.65) : null;

            addTransaction({
                id: generateId('TX', activeRule.type === 'ACHIEVEMENT' ? 'ACH' : 'VIO'),
                memberId: member.id,
                contributorId: currUser.id,
                ruleId: activeRule.id,
                timestamp: new Date().toISOString(),
                pointsSnapshot: activeRule.points,
                adminId: currUser.adminId || currUser.id,
                evidence: evidencePhoto || undefined,
            });

            playSuccessBeep();
            const sign = activeRule.points > 0 ? '+' : '';
            setHudStatus({
                tone: 'success',
                text: `Tercatat: ${member.name} (${confidence}%)`,
            });
            showToast({
                type: 'success',
                message: `Presensi berhasil: ${member.name} (${sign}${activeRule.points} pts — ${activeRule.description})`,
            });
        },
        [addTransaction, generateId, showToast]
    );

    // Continuous scanning loop while camera is ready
    useEffect(() => {
        if (!isCameraActive || !isCameraReady) return;
        let cancelled = false;

        const scanTick = async () => {
            if (cancelled) return;
            const video = videoRef.current;

            if (video && video.readyState >= 2) {
                try {
                    const detection = await detectSingleFace(video, {
                        inputSize: 320,
                        scoreThreshold: 0.5,
                    });

                    if (cancelled) return;

                    if (!detection) {
                        drawOverlayBox(null, '', '#3b82f6');
                        if (livenessRef.current && Date.now() > livenessRef.current.expiresAt) {
                            livenessRef.current = null;
                        }
                        setHudStatus({ tone: 'neutral', text: 'Arahkan wajah ke kamera...' });
                    } else {
                        const enrolled = latestRef.current.members.filter(
                            (m) => Array.isArray(m.faceDescriptor) && m.faceDescriptor.length === 128
                        );
                        const match = matchFaceDescriptor(detection.descriptor, enrolled, 0.48);

                        if (!match) {
                            livenessRef.current = null;
                            drawOverlayBox(detection.box, 'Wajah Belum Terdaftar', '#f59e0b');
                            setHudStatus({ tone: 'warning', text: 'Wajah tidak dikenali di database' });
                        } else {
                            const { member, confidence } = match;
                            const now = Date.now();
                            const lastTime = cooldownMapRef.current.get(member.id) || 0;

                            if (now - lastTime < 5000) {
                                drawOverlayBox(detection.box, `${member.name} ✓`, '#10b981');
                                setHudStatus({ tone: 'success', text: `${member.name} sudah diproses` });
                            } else if (!latestRef.current.livenessEnabled) {
                                drawOverlayBox(detection.box, `${member.name} (${confidence}%)`, '#10b981');
                                recordMemberAttendance(member, confidence);
                            } else {
                                // Liveness check via natural Eye Aspect Ratio (EAR) blink
                                const currentEar = detection.ear;
                                let tracker = livenessRef.current;
                                if (!tracker || tracker.memberId !== member.id || now > tracker.expiresAt) {
                                    tracker = {
                                        memberId: member.id,
                                        maxEar: currentEar,
                                        sawOpen: currentEar >= 0.21,
                                        sawBlink: false,
                                        expiresAt: now + 6000,
                                    };
                                    livenessRef.current = tracker;
                                } else {
                                    tracker.maxEar = Math.max(tracker.maxEar, currentEar);
                                    if (currentEar >= 0.22) {
                                        tracker.sawOpen = true;
                                    }
                                    const blinked =
                                        currentEar < 0.205 ||
                                        (tracker.sawOpen && tracker.maxEar - currentEar >= 0.048 && currentEar < 0.24);
                                    if (blinked) {
                                        tracker.sawBlink = true;
                                    }
                                }

                                if (tracker.sawOpen && tracker.sawBlink) {
                                    livenessRef.current = null;
                                    drawOverlayBox(detection.box, `${member.name} ✓`, '#10b981');
                                    recordMemberAttendance(member, confidence);
                                } else {
                                    drawOverlayBox(
                                        detection.box,
                                        `${member.name} — Berkedip 1x`,
                                        '#3b82f6'
                                    );
                                    setHudStatus({
                                        tone: 'liveness',
                                        text: `${member.name} terdeteksi — silakan berkedip`,
                                    });
                                }
                            }
                        }
                    }
                } catch {
                    // Ignore single frame errors
                }
            }

            if (!cancelled) {
                scanTimerRef.current = window.setTimeout(scanTick, 220);
            }
        };

        scanTimerRef.current = window.setTimeout(scanTick, 200);

        return () => {
            cancelled = true;
            if (scanTimerRef.current !== null) {
                window.clearTimeout(scanTimerRef.current);
                scanTimerRef.current = null;
            }
        };
    }, [isCameraActive, isCameraReady, recordMemberAttendance]);

    const handleCreateDefaultAttendanceRule = () => {
        const newRuleId = generateId('RUL', 'ACH');
        addRule({
            id: newRuleId,
            description: 'Kehadiran Harian (Presensi Wajah)',
            type: 'ACHIEVEMENT',
            points: 5,
            oncePerDay: true,
        });
        setSelectedRuleId(newRuleId);
        showToast({
            type: 'success',
            message: 'Aturan "Kehadiran Harian (+5 pts, 1x/hari)" berhasil dibuat!',
        });
    };

    const handleSaveFaceDescriptor = (memberId: string, descriptor: number[] | undefined) => {
        updateMembers([memberId], { faceDescriptor: descriptor });
        alert({
            title: t.common.success,
            message: descriptor ? 'Data wajah anggota berhasil disimpan.' : 'Data wajah anggota telah dihapus.',
            variant: 'success',
        });
    };

    const filteredMembersList = useMemo(() => {
        const q = memberFilter.trim().toLowerCase();
        return members.filter((m) => {
            const matchesText =
                !q ||
                m.name.toLowerCase().includes(q) ||
                m.id.toLowerCase().includes(q) ||
                m.division.toLowerCase().includes(q);
            const hasFace = Array.isArray(m.faceDescriptor) && m.faceDescriptor.length === 128;
            const matchesFace =
                faceStatusFilter === 'ALL' ||
                (faceStatusFilter === 'ENROLLED' && hasFace) ||
                (faceStatusFilter === 'UNENROLLED' && !hasFace);
            return matchesText && matchesFace;
        });
    }, [members, memberFilter, faceStatusFilter]);

    return (
        <div className={styles.container}>
            <div className={styles.header}>
                <div>
                    <h1 className={styles.title}>
                        <ScanFace size={26} color="var(--color-primary)" />
                        {(t.sidebar as any).attendance || 'Presensi Wajah'}
                    </h1>
                    <p className={styles.subtitle}>
                        Catat kehadiran anggota secara otomatis menggunakan deteksi wajah langsung di kamera.
                    </p>
                </div>

                <div className={styles.statsRow}>
                    <div className={styles.statPill}>
                        <span className={styles.statLabel}>Wajah Terdaftar</span>
                        <span className={styles.statValue}>
                            {enrolledMembers.length} / {members.length}
                        </span>
                    </div>
                    <div className={styles.statPill}>
                        <span className={styles.statLabel}>Hadir Hari Ini</span>
                        <span className={styles.statValue}>{todayAttendanceTx.length}</span>
                    </div>
                </div>
            </div>

            {enrolledMembers.length === 0 && (
                <div className={styles.warningCallout}>
                    <span>
                        <strong>Belum ada wajah anggota yang terdaftar.</strong> Daftarkan wajah anggota terlebih dahulu di tab{' '}
                        <em>Data Wajah Anggota</em> atau melalui menu Anggota.
                    </span>
                    <Button variant="secondary" onClick={() => setRightTab('ENROLL')}>
                        <Users size={15} /> Daftar Wajah Sekarang
                    </Button>
                </div>
            )}

            <div className={`${styles.mainGrid} ${isKioskMode ? styles.mainGridKiosk : ''}`}>
                {/* Left Column: Kiosk Camera & Rule Settings */}
                <div className={styles.card}>
                    <div className={styles.cardHeader}>
                        <h2 className={styles.cardTitle}>
                            <Camera size={18} color="var(--color-primary)" /> Kamera Presensi
                        </h2>
                        <div className={styles.cameraActions}>
                            <Button
                                variant="secondary"
                                onClick={() => setIsKioskMode((v) => !v)}
                                title={isKioskMode ? 'Keluar Mode Kiosk' : 'Perluas Mode Kiosk'}
                            >
                                {isKioskMode ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                                {isKioskMode ? 'Normal' : 'Kiosk'}
                            </Button>
                            {isCameraActive ? (
                                <Button variant="danger" onClick={() => setIsCameraActive(false)}>
                                    <CameraOff size={16} /> Hentikan Kamera
                                </Button>
                            ) : (
                                <Button
                                    variant="primary"
                                    onClick={() => setIsCameraActive(true)}
                                    disabled={!selectedRuleId}
                                >
                                    <Camera size={16} /> Mulai Presensi
                                </Button>
                            )}
                        </div>
                    </div>

                    <div className={styles.cardBody}>
                        {/* Attendance Rule Selector */}
                        <div className={styles.ruleControls}>
                            <label className={styles.label}>Aturan Poin Kehadiran</label>
                            <div className={styles.selectRow}>
                                <select
                                    className={styles.select}
                                    value={selectedRuleId}
                                    onChange={(e) => setSelectedRuleId(e.target.value)}
                                >
                                    {sortedRules.length === 0 ? (
                                        <option value="">-- Belum ada aturan --</option>
                                    ) : (
                                        sortedRules.map((r) => (
                                            <option key={r.id} value={r.id}>
                                                {r.description} ({r.points > 0 ? `+${r.points}` : r.points} pts)
                                                {r.oncePerDay ? ' [1x/hari]' : ''}
                                            </option>
                                        ))
                                    )}
                                </select>
                                {isAdmin && (
                                    <Button
                                        variant="secondary"
                                        onClick={handleCreateDefaultAttendanceRule}
                                        title="Buat aturan kehadiran harian otomatis"
                                    >
                                        <Plus size={15} /> Aturan Hadir
                                    </Button>
                                )}
                            </div>
                        </div>

                        {/* Toggles */}
                        <div className={styles.togglesRow}>
                            <button
                                type="button"
                                className={`${styles.toggleChip} ${livenessEnabled ? styles.toggleChipActive : ''}`}
                                onClick={() => setLivenessEnabled((v) => !v)}
                            >
                                <Eye size={14} />
                                Liveness Kedip: {livenessEnabled ? 'Aktif' : 'Nonaktif'}
                            </button>
                            <button
                                type="button"
                                className={`${styles.toggleChip} ${saveEvidence ? styles.toggleChipActive : ''}`}
                                onClick={() => setSaveEvidence((v) => !v)}
                            >
                                <ShieldCheck size={14} />
                                Foto Bukti: {saveEvidence ? 'Simpan' : 'Tidak'}
                            </button>
                        </div>

                        {/* Camera Viewport */}
                        <div className={`${styles.cameraViewport} ${isKioskMode ? styles.cameraViewportKiosk : ''}`}>
                            <video
                                ref={videoRef}
                                playsInline
                                muted
                                className={`${styles.video} ${facingMode === 'user' ? styles.videoMirrored : ''}`}
                            />
                            <canvas ref={canvasRef} className={styles.overlayCanvas} />

                            <div className={styles.hudTop}>
                                <span
                                    className={`${styles.hudBadge} ${
                                        hudStatus.tone === 'success'
                                            ? styles.hudBadgeSuccess
                                            : hudStatus.tone === 'warning'
                                              ? styles.hudBadgeWarning
                                              : hudStatus.tone === 'liveness'
                                                ? styles.hudBadgeLiveness
                                                : ''
                                    }`}
                                >
                                    {hudStatus.text}
                                </span>

                                {isCameraActive && (
                                    <button
                                        type="button"
                                        className={styles.hudIconBtn}
                                        onClick={() =>
                                            setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'))
                                        }
                                        title="Ganti Kamera Depan / Belakang"
                                    >
                                        <RefreshCw size={16} />
                                    </button>
                                )}
                            </div>

                            {toast && (
                                <div className={styles.hudBottom}>
                                    <div
                                        className={`${styles.toastBanner} ${
                                            toast.type === 'success'
                                                ? styles.toastSuccess
                                                : toast.type === 'warning'
                                                  ? styles.toastWarning
                                                  : styles.toastError
                                        }`}
                                    >
                                        {toast.type === 'success' ? (
                                            <CheckCircle2 size={18} />
                                        ) : (
                                            <AlertTriangle size={18} />
                                        )}
                                        <span>{toast.message}</span>
                                    </div>
                                </div>
                            )}

                            {(!isCameraActive || isModelLoading) && (
                                <div className={styles.cameraIdle}>
                                    {isModelLoading ? (
                                        <>
                                            <Loader2 size={32} className="animate-spin" />
                                            <div>Memuat model AI deteksi wajah...</div>
                                        </>
                                    ) : (
                                        <>
                                            <ScanFace size={44} color="#60a5fa" />
                                            <div style={{ fontWeight: 700, fontSize: '1rem' }}>
                                                Mode Kiosk Presensi Wajah
                                            </div>
                                            <div style={{ fontSize: '0.82rem', color: '#cbd5e1', maxWidth: '320px' }}>
                                                {enrolledMembers.length > 0
                                                    ? 'Tekan "Mulai Presensi" untuk mengaktifkan kamera dan mendeteksi anggota.'
                                                    : 'Daftarkan minimal 1 wajah anggota di panel sebelah untuk mulai memindai.'}
                                            </div>
                                            <Button
                                                variant="primary"
                                                onClick={() => setIsCameraActive(true)}
                                                disabled={!selectedRuleId}
                                            >
                                                <Camera size={16} /> Mulai Presensi
                                            </Button>
                                        </>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Right Column: Today's Attendance Logs & Face Enrollment Directory */}
                {!isKioskMode && (
                <div className={styles.card}>
                    <div className={styles.cardHeader}>
                        <div className={styles.tabs}>
                            <button
                                type="button"
                                className={`${styles.tabBtn} ${rightTab === 'TODAY' ? styles.tabBtnActive : ''}`}
                                onClick={() => setRightTab('TODAY')}
                            >
                                <History size={15} /> Presensi Hari Ini ({todayAttendanceTx.length})
                            </button>
                            <button
                                type="button"
                                className={`${styles.tabBtn} ${rightTab === 'ENROLL' ? styles.tabBtnActive : ''}`}
                                onClick={() => setRightTab('ENROLL')}
                            >
                                <Users size={15} /> Data Wajah ({enrolledMembers.length}/{members.length})
                            </button>
                        </div>
                    </div>

                    <div className={styles.cardBody}>
                        {rightTab === 'TODAY' ? (
                            <div className={styles.listContainer}>
                                {todayAttendanceTx.length === 0 ? (
                                    <div className={styles.emptyState}>
                                        Belum ada presensi tercatat hari ini untuk aturan yang dipilih.
                                    </div>
                                ) : (
                                    todayAttendanceTx.map((tx) => {
                                        const m = members.find((mem) => mem.id === tx.memberId);
                                        const r = rules.find((rl) => rl.id === tx.ruleId);
                                        return (
                                            <div key={tx.id} className={styles.listItem}>
                                                <div className={styles.listItemLeft}>
                                                    {tx.evidence ? (
                                                        <img
                                                            src={tx.evidence}
                                                            alt={m?.name || 'Bukti'}
                                                            className={styles.thumb}
                                                            onClick={() => setZoomImage(tx.evidence || null)}
                                                        />
                                                    ) : (
                                                        <div className={styles.avatar}>
                                                            {m?.name?.charAt(0)?.toUpperCase() || '?'}
                                                        </div>
                                                    )}
                                                    <div style={{ minWidth: 0 }}>
                                                        <div className={styles.itemName}>{m?.name || tx.memberId}</div>
                                                        <div className={styles.itemMeta}>
                                                            {new Date(tx.timestamp).toLocaleTimeString([], {
                                                                hour: '2-digit',
                                                                minute: '2-digit',
                                                            })}{' '}
                                                            • {r?.description || tx.ruleId}
                                                        </div>
                                                    </div>
                                                </div>
                                                <span
                                                    className={
                                                        tx.pointsSnapshot >= 0
                                                            ? styles.pointsPositive
                                                            : styles.pointsNegative
                                                    }
                                                >
                                                    {tx.pointsSnapshot > 0 ? `+${tx.pointsSnapshot}` : tx.pointsSnapshot}{' '}
                                                    pts
                                                </span>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        ) : (
                            <>
                                <input
                                    type="text"
                                    className={styles.searchInput}
                                    placeholder="Cari nama, ID, atau divisi..."
                                    value={memberFilter}
                                    onChange={(e) => setMemberFilter(e.target.value)}
                                />
                                <div className={styles.filterPills}>
                                    <button
                                        type="button"
                                        className={`${styles.filterPill} ${faceStatusFilter === 'ALL' ? styles.filterPillActive : ''}`}
                                        onClick={() => setFaceStatusFilter('ALL')}
                                    >
                                        Semua ({members.length})
                                    </button>
                                    <button
                                        type="button"
                                        className={`${styles.filterPill} ${faceStatusFilter === 'UNENROLLED' ? styles.filterPillActive : ''}`}
                                        onClick={() => setFaceStatusFilter('UNENROLLED')}
                                    >
                                        Belum Daftar ({members.length - enrolledMembers.length})
                                    </button>
                                    <button
                                        type="button"
                                        className={`${styles.filterPill} ${faceStatusFilter === 'ENROLLED' ? styles.filterPillActive : ''}`}
                                        onClick={() => setFaceStatusFilter('ENROLLED')}
                                    >
                                        Terdaftar ({enrolledMembers.length})
                                    </button>
                                </div>
                                <div className={styles.listContainer}>
                                    {filteredMembersList.length === 0 ? (
                                        <div className={styles.emptyState}>Anggota tidak ditemukan.</div>
                                    ) : (
                                        filteredMembersList.map((m) => {
                                            const hasFace =
                                                Array.isArray(m.faceDescriptor) && m.faceDescriptor.length === 128;
                                            return (
                                                <div key={m.id} className={styles.listItem}>
                                                    <div className={styles.listItemLeft}>
                                                        <div className={styles.avatar}>
                                                            {m.name.charAt(0).toUpperCase()}
                                                        </div>
                                                        <div style={{ minWidth: 0 }}>
                                                            <div className={styles.itemName}>{m.name}</div>
                                                            <div className={styles.itemMeta}>
                                                                {m.id} • {m.division}
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <Button
                                                        variant={hasFace ? 'secondary' : 'primary'}
                                                        onClick={() => {
                                                            setIsCameraActive(false);
                                                            setFaceEnrollMember(m);
                                                        }}
                                                    >
                                                        <ScanFace size={15} /> {hasFace ? 'Ubah' : 'Daftar'}
                                                    </Button>
                                                </div>
                                            );
                                        })
                                    )}
                                </div>
                            </>
                        )}
                    </div>
                </div>
                )}
            </div>

            <FaceEnrollModal
                isOpen={!!faceEnrollMember}
                member={faceEnrollMember}
                onClose={() => setFaceEnrollMember(null)}
                onSave={handleSaveFaceDescriptor}
            />

            <Modal isOpen={!!zoomImage} onClose={() => setZoomImage(null)} title="Bukti Presensi Wajah">
                <div style={{ padding: '1rem', display: 'flex', justifyContent: 'center' }}>
                    <img
                        src={zoomImage || ''}
                        alt="Bukti presensi"
                        style={{ maxWidth: '100%', borderRadius: '8px' }}
                    />
                </div>
            </Modal>
        </div>
    );
}
