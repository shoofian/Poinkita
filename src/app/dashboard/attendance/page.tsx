'use client';

import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useStore } from '@/lib/context/StoreContext';
import { useLanguage } from '@/lib/context/LanguageContext';
import { useDialog } from '@/components/ui/ConfirmDialog';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { FaceEnrollModal } from '@/components/face/FaceEnrollModal';
import { PinnedClassSelector } from '@/components/ui/PinnedClassSelector';
import { ParentReportModal } from '@/components/members/ParentReportModal';
import { computeOnTimeStreak } from '@/lib/attendanceUtils';
import { AttendanceRecord, AttendanceSettings, AttendanceStatus, Member } from '@/lib/store';
import {
    loadFaceModels,
    detectAllFaces,
    matchFaceDescriptor,
    captureVideoFrame,
    FaceDetectionResult,
} from '@/lib/faceRecognition';
import * as XLSX from 'xlsx';
import {
    ScanFace,
    Camera,
    CameraOff,
    RefreshCw,
    CheckCircle2,
    AlertTriangle,
    Users,
    Loader2,
    ShieldCheck,
    Maximize2,
    Minimize2,
    LogIn,
    LogOut,
    Clock,
    CalendarDays,
    FileSpreadsheet,
    Settings,
    Edit3,
    Trash2,
    Save,
    X,
    WifiOff,
    UploadCloud,
    MessageCircle,
    Flame,
    CheckCheck,
} from 'lucide-react';
import styles from './page.module.css';

type MainTab = 'SCAN' | 'DAILY' | 'RECAP' | 'SETTINGS';
type ScanMode = 'AUTO' | 'CHECK_IN' | 'CHECK_OUT';
type AntiSpoofMode = 'ADAPTIVE' | '3D_PASSIVE' | 'CHALLENGE' | 'OFF';
type MotionChallengeType = 'TURN_LEFT' | 'TURN_RIGHT' | 'SMILE';

interface ScanToast {
    type: 'success' | 'warning' | 'error';
    message: string;
}

interface LivenessSample {
    timestamp: number;
    yawRatio: number;
    pitchRatio: number;
    ear: number;
    mar: number;
    centerX: number;
    centerY: number;
    boxWidth: number;
}

function getLocalDateStr(d: Date = new Date()): string {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function getMonthStartStr(): string {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
}

function formatTimeHHMM(iso?: string): string {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

function toTimeInputValue(iso?: string): string {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function parseDateAndHHMM(dateStr: string, hhmm: string): Date {
    const [y, m, d] = dateStr.split('-').map(Number);
    const [hh, mm] = hhmm.split(':').map(Number);
    return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0);
}

function formatDurationMinutes(totalMinutes: number): string {
    if (totalMinutes <= 0) return '—';
    const hrs = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    if (hrs === 0) return `${mins}m`;
    return `${hrs}j ${mins}m`;
}

function getDurationMinutes(checkInIso?: string, checkOutIso?: string): number {
    if (!checkInIso || !checkOutIso) return 0;
    const start = new Date(checkInIso).getTime();
    const end = new Date(checkOutIso).getTime();
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return 0;
    return Math.round((end - start) / 60000);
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
        // ignore audio policy block
    }
}

export default function FaceAttendancePage() {
    const {
        members,
        rules,
        transactions,
        attendanceRecords,
        attendanceSettings,
        currentUser,
        addTransaction,
        updateMembers,
        upsertAttendanceRecord,
        recordKioskAttendance,
        deleteAttendanceRecord,
        saveAttendanceSettings,
        generateId,
        offlineQueueCount,
        isFlushingOfflineQueue,
        flushOfflineAttendanceQueue,
    } = useStore();
    const { t } = useLanguage();
    const { alert, confirm } = useDialog();

    const isAdmin = currentUser?.role === 'ADMIN';
    const todayDate = getLocalDateStr();

    // Main tab state
    const [activeTab, setActiveTab] = useState<MainTab>('SCAN');

    // Scan / Camera state
    const [scanMode, setScanMode] = useState<ScanMode>('AUTO');
    const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
    const [antiSpoofMode, setAntiSpoofMode] = useState<AntiSpoofMode>('ADAPTIVE');
    const [reportMember, setReportMember] = useState<Member | null>(null);
    const [saveEvidence, setSaveEvidence] = useState(true);
    const [isKioskMode, setIsKioskMode] = useState(false);
    const [isCameraActive, setIsCameraActive] = useState(false);
    const [isModelLoading, setIsModelLoading] = useState(false);
    const [isCameraReady, setIsCameraReady] = useState(false);
    const [hudStatus, setHudStatus] = useState<{
        tone: 'neutral' | 'success' | 'warning' | 'liveness';
        text: string;
    }>({ tone: 'neutral', text: 'Kamera belum aktif' });
    const [toast, setToast] = useState<ScanToast | null>(null);

    // Daily list & manual input state
    const [dailyDate, setDailyDate] = useState<string>(todayDate);
    const [dailyDivision, setDailyDivision] = useState<string>('');
    const [dailyStatusFilter, setDailyStatusFilter] = useState<string>('ALL');
    const [dailySearch, setDailySearch] = useState<string>('');
    const [dailyPage, setDailyPage] = useState<number>(1);
    const [dailyPageSize, setDailyPageSize] = useState<number>(10);
    const [quickUndo, setQuickUndo] = useState<{
        recordId: string;
        memberName: string;
        date: string;
        actionLabel: string;
        previousRecord: AttendanceRecord | null;
    } | null>(null);
    const quickUndoTimerRef = useRef<number | null>(null);
    const [editingMember, setEditingMember] = useState<Member | null>(null);
    const [editForm, setEditForm] = useState<{
        status: AttendanceStatus;
        checkInTime: string;
        checkOutTime: string;
        note: string;
    }>({
        status: 'HADIR',
        checkInTime: '07:30',
        checkOutTime: '',
        note: '',
    });

    // Recap & Export state
    const [recapStart, setRecapStart] = useState<string>(getMonthStartStr());
    const [recapEnd, setRecapEnd] = useState<string>(todayDate);
    const [recapPreset, setRecapPreset] = useState<'TODAY' | 'WEEK' | 'MONTH' | 'PREV_MONTH' | 'CUSTOM'>('MONTH');
    const [recapView, setRecapView] = useState<'DIVISION' | 'MEMBER' | 'DATE'>('DIVISION');
    const [recapDivision, setRecapDivision] = useState<string>('');
    const [recapCategory, setRecapCategory] = useState<'ALL' | 'HIGH' | 'LOW' | 'LATE' | 'ALPA' | 'LEAVE' | 'PERFECT'>('ALL');
    const [recapSort, setRecapSort] = useState<'NAME_ASC' | 'PCT_DESC' | 'PCT_ASC' | 'LATE_DESC' | 'ALPA_DESC' | 'HOURS_DESC'>('PCT_DESC');
    const [recapSearch, setRecapSearch] = useState<string>('');

    // Face Enrollment & Settings state
    const [memberFilter, setMemberFilter] = useState('');
    const [faceStatusFilter, setFaceStatusFilter] = useState<'ALL' | 'UNENROLLED' | 'ENROLLED'>('ALL');
    const [faceEnrollMember, setFaceEnrollMember] = useState<Member | null>(null);
    const [zoomImage, setZoomImage] = useState<string | null>(null);
    const [settingsDraft, setSettingsDraft] = useState<AttendanceSettings>(attendanceSettings);
    const [holidayInput, setHolidayInput] = useState<string>('');

    useEffect(() => {
        setSettingsDraft(attendanceSettings);
    }, [attendanceSettings]);

    // Turn off camera when switching away from SCAN tab
    useEffect(() => {
        if (activeTab !== 'SCAN' && isCameraActive) {
            setIsCameraActive(false);
        }
    }, [activeTab, isCameraActive]);

    // Refs for live detection loop & fullscreen kiosk
    const kioskCardRef = useRef<HTMLDivElement | null>(null);
    const enteredNativeFsRef = useRef<boolean>(false);
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const scanTimerRef = useRef<number | null>(null);
    const toastTimerRef = useRef<number | null>(null);

    const toggleKioskMode = useCallback(async () => {
        if (!isKioskMode) {
            setIsKioskMode(true);
            document.body.style.overflow = 'hidden';
            const el = kioskCardRef.current as any;
            if (el) {
                try {
                    if (el.requestFullscreen) {
                        await el.requestFullscreen();
                        enteredNativeFsRef.current = true;
                    } else if (el.webkitRequestFullscreen) {
                        await el.webkitRequestFullscreen();
                        enteredNativeFsRef.current = true;
                    }
                } catch {
                    // Fallback to fixed viewport fullscreen CSS overlay
                    enteredNativeFsRef.current = false;
                }
            }
        } else {
            setIsKioskMode(false);
            document.body.style.overflow = '';
            enteredNativeFsRef.current = false;
            try {
                if (document.fullscreenElement) {
                    await document.exitFullscreen();
                } else if ((document as any).webkitFullscreenElement) {
                    await (document as any).webkitExitFullscreen?.();
                }
            } catch {
                // ignore
            }
        }
    }, [isKioskMode]);

    useEffect(() => {
        const handleFullscreenChange = () => {
            const fsEl = document.fullscreenElement || (document as any).webkitFullscreenElement;
            if (!fsEl && enteredNativeFsRef.current) {
                enteredNativeFsRef.current = false;
                setIsKioskMode(false);
                document.body.style.overflow = '';
            }
        };
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && isKioskMode) {
                setIsKioskMode(false);
                document.body.style.overflow = '';
                enteredNativeFsRef.current = false;
            }
        };
        document.addEventListener('fullscreenchange', handleFullscreenChange);
        document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
        window.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('fullscreenchange', handleFullscreenChange);
            document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
            window.removeEventListener('keydown', handleKeyDown);
            document.body.style.overflow = '';
        };
    }, [isKioskMode]);

    const cooldownMapRef = useRef<Map<string, number>>(new Map());
    const localWindowDoneRef = useRef<Map<string, { label: string; time: string }>>(new Map());
    const livenessWindowRef = useRef<Map<string, LivenessSample[]>>(new Map());
    const challengeMapRef = useRef<Map<string, { type: MotionChallengeType; baseYaw: number; baseMar: number; createdAt: number }>>(new Map());

    const latestRef = useRef({
        members,
        rules,
        transactions,
        attendanceRecords,
        attendanceSettings,
        scanMode,
        antiSpoofMode,
        saveEvidence,
        facingMode,
        currentUser,
    });

    useEffect(() => {
        latestRef.current = {
            members,
            rules,
            transactions,
            attendanceRecords,
            attendanceSettings,
            scanMode,
            antiSpoofMode,
            saveEvidence,
            facingMode,
            currentUser,
        };
    }, [
        members,
        rules,
        transactions,
        attendanceRecords,
        attendanceSettings,
        scanMode,
        antiSpoofMode,
        saveEvidence,
        facingMode,
        currentUser,
    ]);

    const enrolledMembers = useMemo(
        () => members.filter((m) => Array.isArray(m.faceDescriptor) && m.faceDescriptor.length === 128),
        [members]
    );

    const divisions = useMemo(
        () => Array.from(new Set(members.map((m) => m.division))).sort(),
        [members]
    );

    const showToast = useCallback((nextToast: ScanToast) => {
        setToast(nextToast);
        if (toastTimerRef.current !== null) {
            window.clearTimeout(toastTimerRef.current);
        }
        toastTimerRef.current = window.setTimeout(() => {
            setToast(null);
        }, 4200);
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
        livenessWindowRef.current.clear();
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
            console.error('Attendance camera error:', err);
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
        if (isCameraActive && activeTab === 'SCAN') {
            startCamera();
        } else {
            stopCamera();
        }
        return () => {
            stopCamera();
        };
    }, [isCameraActive, activeTab, facingMode, startCamera, stopCamera]);

    const applyOptionalPointRule = useCallback(
        (member: Member, ruleId: string | undefined, evidencePhoto?: string) => {
            if (!ruleId) return;
            const { rules: currRules, transactions: currTx, currentUser: currUser } = latestRef.current;
            if (!currUser) return;
            const rule = currRules.find((r) => r.id === ruleId);
            if (!rule) return;

            const todayLocal = new Date().toLocaleDateString();
            if (rule.oncePerDay) {
                const existsToday = currTx.some(
                    (tx) =>
                        tx.memberId === member.id &&
                        tx.ruleId === rule.id &&
                        new Date(tx.timestamp).toLocaleDateString() === todayLocal
                );
                if (existsToday) return;
            }

            addTransaction({
                id: generateId('TX', rule.type === 'ACHIEVEMENT' ? 'ACH' : 'VIO'),
                memberId: member.id,
                contributorId: currUser.id,
                ruleId: rule.id,
                timestamp: new Date().toISOString(),
                pointsSnapshot: rule.points,
                adminId: currUser.adminId || currUser.id,
                evidence: evidencePhoto,
            });
        },
        [addTransaction, generateId]
    );

    const processFaceMatch = useCallback(
        async (member: Member, confidence: number) => {
            const {
                scanMode: mode,
                saveEvidence: shouldSaveEvidence,
            } = latestRef.current;

            const nowMs = Date.now();
            const lastMs = cooldownMapRef.current.get(member.id) || 0;
            if (nowMs - lastMs < 5000) return;

            // Reserve cooldown immediately so concurrent scan ticks don't double-submit
            cooldownMapRef.current.set(member.id, nowMs);

            const evidencePhoto =
                shouldSaveEvidence && videoRef.current ? captureVideoFrame(videoRef.current, 360, 0.55) || undefined : undefined;

            const res = await recordKioskAttendance({
                memberId: member.id,
                memberName: member.name,
                scanMode: mode,
                evidence: evidencePhoto,
            });

            if (res.queuedOffline) {
                const dateStr = getLocalDateStr();
                const timeLabel = formatTimeHHMM(new Date().toISOString());
                const keyType = res.actionType === 'CHECK_OUT' ? 'CHECK_OUT' : 'CHECK_IN';
                localWindowDoneRef.current.set(`${member.id}:${dateStr}:${keyType}`, {
                    label: 'Tersimpan Offline',
                    time: timeLabel,
                });
                playSuccessBeep();
                const offlineMsg = `Tersimpan Offline: ${member.name} (${timeLabel}) — Menunggu koneksi untuk sinkronisasi`;
                setHudStatus({ tone: 'warning', text: offlineMsg });
                showToast({ type: 'warning', message: offlineMsg });
                return;
            }

            if (!res.success || !res.record) {
                cooldownMapRef.current.delete(member.id);
                const errMsg = res.error || 'Gagal mencatat presensi ke server.';
                setHudStatus({ tone: 'warning', text: errMsg });
                showToast({ type: 'error', message: errMsg });
                return;
            }

            const rec = res.record;
            const dateStr = rec.date;

            if (res.alreadyDone) {
                const timeText = res.actionType === 'CHECK_OUT'
                    ? formatTimeHHMM(rec.checkOutTime)
                    : formatTimeHHMM(rec.checkInTime);
                const label = res.actionType === 'CHECK_OUT' ? 'sudah absen pulang' : 'sudah absen masuk';
                setHudStatus({
                    tone: 'warning',
                    text: `${member.name} ${label} (${timeText})`,
                });
                showToast({
                    type: 'warning',
                    message: `${member.name} sudah tercatat ${res.actionType === 'CHECK_OUT' ? 'pulang' : 'masuk'} hari ini pukul ${timeText}.`,
                });
                return;
            }

            if (res.tooEarlyForAutoCheckout) {
                const waitLeft = res.waitLeftMinutes || 1;
                setHudStatus({
                    tone: 'warning',
                    text: `${member.name} baru masuk (${formatTimeHHMM(rec.checkInTime)})`,
                });
                showToast({
                    type: 'warning',
                    message: `${member.name} baru saja absen masuk. Tunggu ${waitLeft} menit lagi untuk mode Otomatis atau pilih mode "Pulang".`,
                });
                return;
            }

            if (res.actionType === 'CHECK_IN') {
                applyOptionalPointRule(member, res.appliedRuleId, evidencePhoto);
                const cfg = latestRef.current.attendanceSettings;
                const currRecs = latestRef.current.attendanceRecords;
                const timeLabel = formatTimeHHMM(rec.checkInTime);
                localWindowDoneRef.current.set(`${member.id}:${dateStr}:CHECK_IN`, {
                    label: 'Sudah Presensi Masuk',
                    time: timeLabel,
                });
                playSuccessBeep();

                const isLate = rec.status === 'TERLAMBAT';
                let streakNote = '';
                if (!isLate) {
                    const updatedMemberRecs = [rec, ...currRecs.filter((r) => r.memberId === member.id && r.id !== rec.id)];
                    const streak = computeOnTimeStreak(updatedMemberRecs);
                    const milestone = Number(cfg.streakMilestoneDays) || 5;
                    if (streak > 0 && milestone > 0 && streak % milestone === 0) {
                        if (cfg.streakRewardRuleId) {
                            applyOptionalPointRule(member, cfg.streakRewardRuleId);
                        }
                        streakNote = ` • 🔥 Streak ${streak} hari!`;
                    }
                }
                const detailMsg = isLate
                    ? `Masuk Tercatat: ${member.name} (${timeLabel}) — Terlambat ${rec.lateMinutes || 0} menit`
                    : `Masuk Tepat Waktu: ${member.name} (${timeLabel}) • ${confidence}%${streakNote}`;
                setHudStatus({
                    tone: isLate ? 'warning' : 'success',
                    text: detailMsg,
                });
                showToast({
                    type: isLate ? 'warning' : 'success',
                    message: detailMsg,
                });
                return;
            }

            // CHECK_OUT
            applyOptionalPointRule(member, res.appliedRuleId, evidencePhoto);
            const timeLabel = formatTimeHHMM(rec.checkOutTime);
            localWindowDoneRef.current.set(`${member.id}:${dateStr}:CHECK_OUT`, {
                label: 'Sudah Presensi Pulang',
                time: timeLabel,
            });
            playSuccessBeep();

            const durationMins = getDurationMinutes(rec.checkInTime, rec.checkOutTime);
            const outMsg = durationMins > 0
                ? `Pulang Tercatat: ${member.name} (${timeLabel}) — Durasi ${formatDurationMinutes(durationMins)}`
                : `Pulang Tercatat: ${member.name} (${timeLabel})`;

            setHudStatus({ tone: 'success', text: outMsg });
            showToast({ type: 'success', message: outMsg });
        },
        [recordKioskAttendance, applyOptionalPointRule, showToast]
    );

    const drawOverlayBoxes = (
        items: Array<{
            box: { x: number; y: number; width: number; height: number };
            label: string;
            color: string;
        }>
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

        if (items.length === 0) return;

        const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
        const offsetX = (canvas.width - video.videoWidth * scale) / 2;
        const offsetY = (canvas.height - video.videoHeight * scale) / 2;

        items.forEach(({ box, label, color }) => {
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
                ctx.font = '600 12px sans-serif';
                const textWidth = ctx.measureText(label).width;
                const pillW = textWidth + 16;
                const pillH = 24;
                const pillX = Math.max(8, Math.min(canvas.width - pillW - 8, drawX));
                const pillY = Math.max(8, drawY - pillH - 6);

                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.roundRect(pillX, pillY, pillW, pillH, 8);
                ctx.fill();

                ctx.fillStyle = '#ffffff';
                ctx.fillText(label, pillX + 8, pillY + 16);
            }
        });
    };

    const getMemberWindowStatus = (
        memberId: string,
        mode: ScanMode,
        records: AttendanceRecord[],
        cfg: AttendanceSettings,
        now: Date
    ): { alreadyDone: boolean; label: string; time: string } | null => {
        const dateStr = getLocalDateStr(now);
        const recordId = `ATT__${memberId}__${dateStr}`;
        const existing = records.find(
            (r) => r.id === recordId || (r.memberId === memberId && r.date === dateStr)
        );

        if (mode === 'CHECK_IN') {
            if (existing?.checkInTime) {
                return {
                    alreadyDone: true,
                    label: 'Sudah Presensi Masuk',
                    time: formatTimeHHMM(existing.checkInTime),
                };
            }
            const localCheckIn = localWindowDoneRef.current.get(`${memberId}:${dateStr}:CHECK_IN`);
            if (localCheckIn) return { alreadyDone: true, ...localCheckIn };
            return null;
        }

        if (mode === 'CHECK_OUT') {
            if (existing?.checkOutTime) {
                return {
                    alreadyDone: true,
                    label: 'Sudah Presensi Pulang',
                    time: formatTimeHHMM(existing.checkOutTime),
                };
            }
            const localCheckOut = localWindowDoneRef.current.get(`${memberId}:${dateStr}:CHECK_OUT`);
            if (localCheckOut) return { alreadyDone: true, ...localCheckOut };
            return null;
        }

        // AUTO mode
        if (existing?.checkInTime && existing?.checkOutTime) {
            return {
                alreadyDone: true,
                label: 'Sudah Presensi Hari Ini',
                time: formatTimeHHMM(existing.checkOutTime),
            };
        }
        const localCheckOut = localWindowDoneRef.current.get(`${memberId}:${dateStr}:CHECK_OUT`);
        if (localCheckOut) return { alreadyDone: true, ...localCheckOut };

        if (existing?.checkInTime && !existing?.checkOutTime) {
            const elapsedMins = Math.floor((now.getTime() - new Date(existing.checkInTime).getTime()) / 60000);
            const minInterval = Number(cfg.minCheckoutIntervalMinutes) || 0;
            if (elapsedMins < minInterval) {
                return {
                    alreadyDone: true,
                    label: 'Sudah Presensi Masuk',
                    time: formatTimeHHMM(existing.checkInTime),
                };
            }
            return null;
        }

        const localCheckIn = localWindowDoneRef.current.get(`${memberId}:${dateStr}:CHECK_IN`);
        if (localCheckIn) return { alreadyDone: true, ...localCheckIn };
        return null;
    };

    const evaluateChallengeLiveness = (
        memberId: string,
        detection: FaceDetectionResult,
        nowMs: number,
        camFacing: 'user' | 'environment'
    ): { passed: boolean; promptText: string } => {
        let ch = challengeMapRef.current.get(memberId);
        if (!ch || nowMs - ch.createdAt > 12000) {
            const types: MotionChallengeType[] = ['TURN_LEFT', 'TURN_RIGHT', 'SMILE'];
            const type = types[Math.floor(Math.random() * types.length)];
            ch = {
                type,
                baseYaw: detection.liveness.yawRatio,
                baseMar: detection.liveness.mar,
                createdAt: nowMs,
            };
            challengeMapRef.current.set(memberId, ch);
        }

        const yawDelta = detection.liveness.yawRatio - ch.baseYaw;
        const marDelta = detection.liveness.mar - ch.baseMar;

        if (ch.type === 'TURN_LEFT') {
            const ok = camFacing === 'user' ? yawDelta >= 0.085 : yawDelta <= -0.085;
            if (ok) {
                challengeMapRef.current.delete(memberId);
                return { passed: true, promptText: 'Terverifikasi ✓' };
            }
            return { passed: false, promptText: 'Toleh Kiri ←' };
        }

        if (ch.type === 'TURN_RIGHT') {
            const ok = camFacing === 'user' ? yawDelta <= -0.085 : yawDelta >= 0.085;
            if (ok) {
                challengeMapRef.current.delete(memberId);
                return { passed: true, promptText: 'Terverifikasi ✓' };
            }
            return { passed: false, promptText: 'Toleh Kanan →' };
        }

        // SMILE / OPEN MOUTH
        if (marDelta >= 0.05 || detection.liveness.mar >= 0.19) {
            challengeMapRef.current.delete(memberId);
            return { passed: true, promptText: 'Terverifikasi ✓' };
        }
        return { passed: false, promptText: 'Senyum / Buka Mulut' };
    };

    const evaluatePassive3DLiveness = (
        memberId: string,
        detection: FaceDetectionResult,
        nowMs: number
    ): 'PASS' | 'CHECKING' | 'STATIC_WAIT' | 'SPOOF_2D' => {
        const existing = (livenessWindowRef.current.get(memberId) || []).filter(
            (s) => nowMs - s.timestamp <= 3500
        );

        // Reset window if the person was absent for > 1.5s
        const lastSample = existing[existing.length - 1];
        const baseSamples = lastSample && nowMs - lastSample.timestamp > 1500 ? [] : existing;

        const nextSample: LivenessSample = {
            timestamp: nowMs,
            yawRatio: detection.liveness.yawRatio,
            pitchRatio: detection.liveness.pitchRatio,
            ear: detection.liveness.ear,
            mar: detection.liveness.mar,
            centerX: detection.box.x + detection.box.width / 2,
            centerY: detection.box.y + detection.box.height / 2,
            boxWidth: Math.max(1, detection.box.width),
        };

        const samples = [...baseSamples, nextSample].slice(-14);
        livenessWindowRef.current.set(memberId, samples);

        const elapsedMs = nowMs - samples[0].timestamp;
        if (samples.length < 3 || elapsedMs < 450) {
            return 'CHECKING';
        }

        let minYaw = Infinity, maxYaw = -Infinity;
        let minPitch = Infinity, maxPitch = -Infinity;
        let minEar = Infinity, maxEar = -Infinity;
        let minMar = Infinity, maxMar = -Infinity;
        let minCx = Infinity, maxCx = -Infinity;
        let minCy = Infinity, maxCy = -Infinity;
        let sumW = 0;

        for (const s of samples) {
            if (s.yawRatio < minYaw) minYaw = s.yawRatio;
            if (s.yawRatio > maxYaw) maxYaw = s.yawRatio;
            if (s.pitchRatio < minPitch) minPitch = s.pitchRatio;
            if (s.pitchRatio > maxPitch) maxPitch = s.pitchRatio;
            if (s.ear < minEar) minEar = s.ear;
            if (s.ear > maxEar) maxEar = s.ear;
            if (s.mar < minMar) minMar = s.mar;
            if (s.mar > maxMar) maxMar = s.mar;
            if (s.centerX < minCx) minCx = s.centerX;
            if (s.centerX > maxCx) maxCx = s.centerX;
            if (s.centerY < minCy) minCy = s.centerY;
            if (s.centerY > maxCy) maxCy = s.centerY;
            sumW += s.boxWidth;
        }

        const avgW = sumW / samples.length;
        const yawRange = maxYaw - minYaw;
        const pitchRange = maxPitch - minPitch;
        const earRange = maxEar - minEar;
        const marRange = maxMar - minMar;

        const pose3DDelta = yawRange + pitchRange;
        const microExprDelta = earRange + marRange;
        const planarMove = (maxCx - minCx + (maxCy - minCy)) / Math.max(1, avgW);

        // Real 3D faces naturally exhibit subtle 3D parallax (yaw/pitch) or micro-expression shifts
        if (
            pose3DDelta >= 0.017 ||
            microExprDelta >= 0.026 ||
            pose3DDelta * 1.4 + microExprDelta >= 0.030
        ) {
            livenessWindowRef.current.delete(memberId);
            return 'PASS';
        }

        // Flat 2D photo moved in front of camera: high 2D translation with rigid 3D pose ratios
        if (planarMove > 0.075 && pose3DDelta < 0.015) {
            return 'SPOOF_2D';
        }

        if (elapsedMs >= 1600) {
            return 'STATIC_WAIT';
        }

        return 'CHECKING';
    };

    // Continuous multi-face recognition loop
    useEffect(() => {
        if (!isCameraActive || !isCameraReady || activeTab !== 'SCAN') return;
        let cancelled = false;

        const scanTick = async () => {
            if (cancelled) return;
            const video = videoRef.current;

            if (video && video.readyState >= 2) {
                try {
                    const detections = await detectAllFaces(video, {
                        inputSize: 416,
                        scoreThreshold: 0.48,
                    });

                    if (cancelled) return;

                    if (detections.length === 0) {
                        drawOverlayBoxes([]);
                        setHudStatus({ tone: 'neutral', text: 'Arahkan wajah ke kamera...' });
                    } else {
                        const {
                            members: currMembers,
                            attendanceRecords: currRecords,
                            attendanceSettings: cfg,
                            scanMode: mode,
                            antiSpoofMode: spoofMode,
                            facingMode: camFacing,
                        } = latestRef.current;

                        const enrolled = currMembers.filter(
                            (m) => Array.isArray(m.faceDescriptor) && m.faceDescriptor.length === 128
                        );

                        const now = new Date();
                        const nowMs = now.getTime();
                        const overlayItems: Array<{
                            box: { x: number; y: number; width: number; height: number };
                            label: string;
                            color: string;
                        }> = [];

                        let newlyRecordedCount = 0;
                        let alreadyDoneCount = 0;
                        let checkingCount = 0;
                        let challengePrompt = '';
                        let spoofSuspectCount = 0;
                        let unknownCount = 0;
                        const seenMemberIdsThisFrame = new Set<string>();

                        detections.forEach((detection) => {
                            const match = matchFaceDescriptor(detection.descriptor, enrolled, 0.48);

                            if (!match) {
                                unknownCount++;
                                overlayItems.push({
                                    box: detection.box,
                                    label: 'Wajah Belum Terdaftar',
                                    color: '#f59e0b',
                                });
                                return;
                            }

                            if (match.ambiguous) {
                                unknownCount++;
                                overlayItems.push({
                                    box: detection.box,
                                    label: 'Wajah Terlalu Mirip — Dekatkan Kamera',
                                    color: '#f59e0b',
                                });
                                return;
                            }

                            const { member, confidence } = match;
                            if (seenMemberIdsThisFrame.has(member.id)) {
                                overlayItems.push({
                                    box: detection.box,
                                    label: `${member.name} ✓`,
                                    color: '#10b981',
                                });
                                return;
                            }
                            seenMemberIdsThisFrame.add(member.id);

                            const lastTime = cooldownMapRef.current.get(member.id) || 0;
                            if (nowMs - lastTime < 5000) {
                                overlayItems.push({
                                    box: detection.box,
                                    label: `${member.name} • Sudah Presensi ✓`,
                                    color: '#10b981',
                                });
                                alreadyDoneCount++;
                                return;
                            }

                            const windowState = getMemberWindowStatus(member.id, mode, currRecords, cfg, now);
                            if (windowState?.alreadyDone) {
                                alreadyDoneCount++;
                                overlayItems.push({
                                    box: detection.box,
                                    label: `${member.name} • ${windowState.label} (${windowState.time})`,
                                    color: '#0ea5e9',
                                });
                                return;
                            }

                            if (spoofMode === 'CHALLENGE') {
                                const chRes = evaluateChallengeLiveness(member.id, detection, nowMs, camFacing);
                                if (!chRes.passed) {
                                    checkingCount++;
                                    challengePrompt = chRes.promptText;
                                    overlayItems.push({
                                        box: detection.box,
                                        label: `${member.name} • ${chRes.promptText}`,
                                        color: '#6366f1',
                                    });
                                    return;
                                }
                            } else if (spoofMode === 'ADAPTIVE') {
                                const isBorderline = match.distance > 0.41;
                                const passiveRes = evaluatePassive3DLiveness(member.id, detection, nowMs);
                                const needsChallenge =
                                    isBorderline || passiveRes === 'SPOOF_2D' || passiveRes === 'STATIC_WAIT';

                                if (needsChallenge) {
                                    const chRes = evaluateChallengeLiveness(member.id, detection, nowMs, camFacing);
                                    if (!chRes.passed) {
                                        checkingCount++;
                                        challengePrompt = chRes.promptText;
                                        overlayItems.push({
                                            box: detection.box,
                                            label: `${member.name} • ${chRes.promptText}`,
                                            color: '#6366f1',
                                        });
                                        return;
                                    }
                                } else if (passiveRes === 'CHECKING') {
                                    checkingCount++;
                                    overlayItems.push({
                                        box: detection.box,
                                        label: `${member.name} • Verifikasi Cepat...`,
                                        color: '#3b82f6',
                                    });
                                    return;
                                }
                            } else if (spoofMode === '3D_PASSIVE') {
                                const livenessResult = evaluatePassive3DLiveness(member.id, detection, nowMs);
                                if (livenessResult === 'CHECKING') {
                                    checkingCount++;
                                    overlayItems.push({
                                        box: detection.box,
                                        label: `${member.name} • Verifikasi 3D...`,
                                        color: '#3b82f6',
                                    });
                                    return;
                                }
                                if (livenessResult === 'SPOOF_2D') {
                                    spoofSuspectCount++;
                                    overlayItems.push({
                                        box: detection.box,
                                        label: `${member.name} • Terindikasi Foto (2D)`,
                                        color: '#ef4444',
                                    });
                                    return;
                                }
                                if (livenessResult === 'STATIC_WAIT') {
                                    spoofSuspectCount++;
                                    overlayItems.push({
                                        box: detection.box,
                                        label: `${member.name} • Foto Statis? Gerakkan Kepala`,
                                        color: '#f59e0b',
                                    });
                                    return;
                                }
                            }

                            // Eligible for check-in or check-out right now
                            newlyRecordedCount++;
                            overlayItems.push({
                                box: detection.box,
                                label: `${member.name} (${confidence}%) ✓`,
                                color: '#10b981',
                            });
                            processFaceMatch(member, confidence);
                        });

                        drawOverlayBoxes(overlayItems);

                        if (newlyRecordedCount > 0) {
                            if (detections.length > 1) {
                                setHudStatus({
                                    tone: 'success',
                                    text: `${detections.length} wajah: ${newlyRecordedCount} dicatat${alreadyDoneCount > 0 ? `, ${alreadyDoneCount} sudah presensi` : ''}`,
                                });
                            }
                        } else if (spoofSuspectCount > 0) {
                            setHudStatus({
                                tone: 'warning',
                                text: 'Terindikasi gambar statis/2D — hadapkan wajah asli & gerak ringan',
                            });
                        } else if (checkingCount > 0) {
                            setHudStatus({
                                tone: 'liveness',
                                text: challengePrompt ? `Ikuti Instruksi: ${challengePrompt}` : 'Memverifikasi gerakan alami 3D...',
                            });
                        } else if (alreadyDoneCount > 0) {
                            setHudStatus({
                                tone: 'liveness',
                                text:
                                    detections.length === 1
                                        ? `${overlayItems[0].label}`
                                        : `${detections.length} wajah: ${alreadyDoneCount} sudah presensi`,
                            });
                        } else if (unknownCount > 0) {
                            setHudStatus({
                                tone: 'warning',
                                text: `${unknownCount} wajah belum terdaftar di database`,
                            });
                        }
                    }
                } catch {
                    // ignore transient frame errors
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
    }, [isCameraActive, isCameraReady, activeTab, processFaceMatch]);

    // Today's records & stats
    const todayRecords = useMemo(() => {
        return attendanceRecords
            .filter((r) => r.date === todayDate)
            .sort((a, b) => {
                const tA = new Date(a.checkOutTime || a.checkInTime || 0).getTime();
                const tB = new Date(b.checkOutTime || b.checkInTime || 0).getTime();
                return tB - tA;
            });
    }, [attendanceRecords, todayDate]);

    const todaySummary = useMemo(() => {
        let hadir = 0;
        let terlambat = 0;
        let pulang = 0;
        let izinSakit = 0;
        let alpa = 0;
        todayRecords.forEach((r) => {
            if (r.status === 'HADIR') hadir++;
            else if (r.status === 'TERLAMBAT') terlambat++;
            else if (r.status === 'IZIN' || r.status === 'SAKIT') izinSakit++;
            else if (r.status === 'ALPA') alpa++;
            if (r.checkOutTime) pulang++;
        });
        const belum = Math.max(0, members.length - todayRecords.length);
        return { hadir, terlambat, pulang, izinSakit, alpa, belum };
    }, [todayRecords, members.length]);

    // Daily tab rows (all members joined with selected dailyDate record)
    const dailyRows = useMemo(() => {
        const q = dailySearch.trim().toLowerCase();
        const recordMap = new Map<string, AttendanceRecord>();
        attendanceRecords
            .filter((r) => r.date === dailyDate)
            .forEach((r) => recordMap.set(r.memberId, r));

        return members
            .filter((m) => {
                const matchesDiv = !dailyDivision || m.division === dailyDivision;
                const matchesSearch =
                    !q ||
                    m.name.toLowerCase().includes(q) ||
                    m.id.toLowerCase().includes(q);
                const rec = recordMap.get(m.id);
                const effectiveStatus = rec ? rec.status : 'BELUM';
                const matchesStatus =
                    dailyStatusFilter === 'ALL' || effectiveStatus === dailyStatusFilter;
                return matchesDiv && matchesSearch && matchesStatus;
            })
            .map((m) => ({
                member: m,
                record: recordMap.get(m.id) || null,
            }));
    }, [members, attendanceRecords, dailyDate, dailyDivision, dailySearch, dailyStatusFilter]);

    const dailyStats = useMemo(() => {
        const recs = attendanceRecords.filter((r) => r.date === dailyDate);
        return {
            hadir: recs.filter((r) => r.status === 'HADIR').length,
            terlambat: recs.filter((r) => r.status === 'TERLAMBAT').length,
            izin: recs.filter((r) => r.status === 'IZIN').length,
            sakit: recs.filter((r) => r.status === 'SAKIT').length,
            alpa: recs.filter((r) => r.status === 'ALPA').length,
            belum: Math.max(0, members.length - recs.length),
        };
    }, [attendanceRecords, dailyDate, members.length]);

    const totalDailyPages = Math.max(1, Math.ceil(dailyRows.length / dailyPageSize));
    const safeDailyPage = Math.min(dailyPage, totalDailyPages);
    const paginatedDailyRows = useMemo(() => {
        const start = (safeDailyPage - 1) * dailyPageSize;
        return dailyRows.slice(start, start + dailyPageSize);
    }, [dailyRows, safeDailyPage, dailyPageSize]);

    // Recap calculation (excluding configured holidays)
    const holidaySet = useMemo(
        () => new Set(attendanceSettings.holidays || []),
        [attendanceSettings.holidays]
    );

    const holidaysInRangeCount = useMemo(
        () => (attendanceSettings.holidays || []).filter((d) => d >= recapStart && d <= recapEnd).length,
        [attendanceSettings.holidays, recapStart, recapEnd]
    );

    const recapPeriodRecords = useMemo(() => {
        return attendanceRecords.filter(
            (r) => r.date >= recapStart && r.date <= recapEnd && !holidaySet.has(r.date)
        );
    }, [attendanceRecords, recapStart, recapEnd, holidaySet]);

    const activeDatesCount = useMemo(() => {
        const uniqueDates = new Set(recapPeriodRecords.map((r) => r.date));
        return Math.max(1, uniqueDates.size);
    }, [recapPeriodRecords]);

    const recapRows = useMemo(() => {
        const q = recapSearch.trim().toLowerCase();
        const base = members
            .filter((m) => {
                const matchesDiv = !recapDivision || m.division === recapDivision;
                const matchesSearch =
                    !q ||
                    m.name.toLowerCase().includes(q) ||
                    m.id.toLowerCase().includes(q);
                return matchesDiv && matchesSearch;
            })
            .map((m) => {
                const mRecs = recapPeriodRecords.filter((r) => r.memberId === m.id);
                let hadir = 0;
                let terlambat = 0;
                let totalLateMinutes = 0;
                let izin = 0;
                let sakit = 0;
                let alpa = 0;
                let totalWorkMinutes = 0;

                mRecs.forEach((r) => {
                    if (r.status === 'HADIR') hadir++;
                    else if (r.status === 'TERLAMBAT') {
                        terlambat++;
                        totalLateMinutes += r.lateMinutes || 0;
                    } else if (r.status === 'IZIN') izin++;
                    else if (r.status === 'SAKIT') sakit++;
                    else if (r.status === 'ALPA') alpa++;

                    totalWorkMinutes += getDurationMinutes(r.checkInTime, r.checkOutTime);
                });

                const presentCount = hadir + terlambat;
                const denominator = Math.max(activeDatesCount, mRecs.length);
                const attendancePct =
                    recapPeriodRecords.length === 0
                        ? 0
                        : Math.min(100, Math.round((presentCount / denominator) * 100));

                const streakDays = computeOnTimeStreak(attendanceRecords.filter((r) => r.memberId === m.id));

                return {
                    member: m,
                    hadir,
                    terlambat,
                    totalLateMinutes,
                    izin,
                    sakit,
                    alpa,
                    totalWorkMinutes,
                    attendancePct,
                    streakDays,
                };
            })
            .filter((row) => {
                if (recapCategory === 'HIGH') return row.attendancePct >= 80;
                if (recapCategory === 'LOW') return row.attendancePct < 80;
                if (recapCategory === 'LATE') return row.terlambat > 0;
                if (recapCategory === 'ALPA') return row.alpa > 0;
                if (recapCategory === 'LEAVE') return row.izin + row.sakit > 0;
                if (recapCategory === 'PERFECT') return row.attendancePct === 100 && row.terlambat === 0 && row.hadir > 0;
                return true;
            });

        return [...base].sort((a, b) => {
            if (recapSort === 'PCT_DESC') return b.attendancePct - a.attendancePct || a.member.name.localeCompare(b.member.name);
            if (recapSort === 'PCT_ASC') return a.attendancePct - b.attendancePct || a.member.name.localeCompare(b.member.name);
            if (recapSort === 'LATE_DESC') return b.terlambat - a.terlambat || b.totalLateMinutes - a.totalLateMinutes;
            if (recapSort === 'ALPA_DESC') return b.alpa - a.alpa || a.attendancePct - b.attendancePct;
            if (recapSort === 'HOURS_DESC') return b.totalWorkMinutes - a.totalWorkMinutes;
            return a.member.name.localeCompare(b.member.name);
        });
    }, [members, attendanceRecords, recapPeriodRecords, recapDivision, recapSearch, activeDatesCount, recapCategory, recapSort]);

    // Division-level attendance recap
    const divisionRecapRows = useMemo(() => {
        const q = recapSearch.trim().toLowerCase();
        const base = divisions
            .filter((div) => {
                if (recapDivision && div !== recapDivision) return false;
                if (q && !div.toLowerCase().includes(q)) return false;
                return true;
            })
            .map((div) => {
                const divMembers = members.filter((m) => m.division === div);
                const divMemberIds = new Set(divMembers.map((m) => m.id));
                const divRecs = recapPeriodRecords.filter((r) => divMemberIds.has(r.memberId));

                let hadir = 0;
                let terlambat = 0;
                let totalLateMinutes = 0;
                let izin = 0;
                let sakit = 0;
                let alpa = 0;
                let totalWorkMinutes = 0;

                divRecs.forEach((r) => {
                    if (r.status === 'HADIR') hadir++;
                    else if (r.status === 'TERLAMBAT') {
                        terlambat++;
                        totalLateMinutes += r.lateMinutes || 0;
                    } else if (r.status === 'IZIN') izin++;
                    else if (r.status === 'SAKIT') sakit++;
                    else if (r.status === 'ALPA') alpa++;
                    totalWorkMinutes += getDurationMinutes(r.checkInTime, r.checkOutTime);
                });

                const presentCount = hadir + terlambat;
                const totalSlots = divMembers.length * activeDatesCount;
                const attendancePct =
                    recapPeriodRecords.length === 0 || totalSlots === 0
                        ? 0
                        : Math.min(100, Math.round((presentCount / Math.max(totalSlots, divRecs.length)) * 100));
                const onTimePct =
                    presentCount === 0 ? 0 : Math.round((hadir / presentCount) * 100);

                return {
                    division: div,
                    memberCount: divMembers.length,
                    hadir,
                    terlambat,
                    totalLateMinutes,
                    izin,
                    sakit,
                    alpa,
                    totalWorkMinutes,
                    attendancePct,
                    onTimePct,
                };
            })
            .filter((d) => {
                if (recapCategory === 'HIGH') return d.attendancePct >= 80;
                if (recapCategory === 'LOW') return d.attendancePct < 80;
                if (recapCategory === 'LATE') return d.terlambat > 0;
                if (recapCategory === 'ALPA') return d.alpa > 0;
                if (recapCategory === 'LEAVE') return d.izin + d.sakit > 0;
                if (recapCategory === 'PERFECT') return d.attendancePct === 100 && d.terlambat === 0 && d.hadir > 0;
                return true;
            });

        return [...base].sort((a, b) => {
            if (recapSort === 'PCT_DESC') return b.attendancePct - a.attendancePct || a.division.localeCompare(b.division);
            if (recapSort === 'PCT_ASC') return a.attendancePct - b.attendancePct || a.division.localeCompare(b.division);
            if (recapSort === 'LATE_DESC') return b.terlambat - a.terlambat || b.totalLateMinutes - a.totalLateMinutes;
            if (recapSort === 'ALPA_DESC') return b.alpa - a.alpa || a.attendancePct - b.attendancePct;
            if (recapSort === 'HOURS_DESC') return b.totalWorkMinutes - a.totalWorkMinutes;
            return a.division.localeCompare(b.division);
        });
    }, [divisions, members, recapPeriodRecords, activeDatesCount, recapDivision, recapSearch, recapCategory, recapSort]);

    // Date-level daily trend recap (respecting division filter if selected)
    const dateRecapRows = useMemo(() => {
        const targetMembers = recapDivision
            ? members.filter((m) => m.division === recapDivision)
            : members;
        const targetIds = new Set(targetMembers.map((m) => m.id));
        const grouped = new Map<string, AttendanceRecord[]>();

        recapPeriodRecords
            .filter((r) => targetIds.has(r.memberId))
            .forEach((r) => {
                const list = grouped.get(r.date) || [];
                list.push(r);
                grouped.set(r.date, list);
            });

        return Array.from(grouped.entries())
            .sort((a, b) => b[0].localeCompare(a[0]))
            .map(([date, recs]) => {
                const hadir = recs.filter((r) => r.status === 'HADIR').length;
                const terlambat = recs.filter((r) => r.status === 'TERLAMBAT').length;
                const izin = recs.filter((r) => r.status === 'IZIN').length;
                const sakit = recs.filter((r) => r.status === 'SAKIT').length;
                const alpa = recs.filter((r) => r.status === 'ALPA').length;
                const presentCount = hadir + terlambat;
                const attendancePct =
                    targetMembers.length === 0
                        ? 0
                        : Math.min(100, Math.round((presentCount / targetMembers.length) * 100));
                return {
                    date,
                    totalMembers: targetMembers.length,
                    hadir,
                    terlambat,
                    izin,
                    sakit,
                    alpa,
                    belum: Math.max(0, targetMembers.length - recs.length),
                    attendancePct,
                };
            });
    }, [members, recapPeriodRecords, recapDivision]);

    // Executive summary over currently filtered members
    const recapSummary = useMemo(() => {
        if (recapRows.length === 0) {
            return { avgPct: 0, totalHadir: 0, totalLate: 0, totalLeave: 0, totalAlpa: 0, totalMinutes: 0, totalLateMins: 0 };
        }
        let sumPct = 0;
        let totalHadir = 0;
        let totalLate = 0;
        let totalLeave = 0;
        let totalAlpa = 0;
        let totalMinutes = 0;
        let totalLateMins = 0;

        recapRows.forEach((r) => {
            sumPct += r.attendancePct;
            totalHadir += r.hadir;
            totalLate += r.terlambat;
            totalLeave += r.izin + r.sakit;
            totalAlpa += r.alpa;
            totalMinutes += r.totalWorkMinutes;
            totalLateMins += r.totalLateMinutes;
        });

        return {
            avgPct: Math.round(sumPct / recapRows.length),
            totalHadir,
            totalLate,
            totalLeave,
            totalAlpa,
            totalMinutes,
            totalLateMins,
        };
    }, [recapRows]);

    const handleBatchMarkDaily = async (targetStatus: 'HADIR' | 'ALPA') => {
        if (!isAdmin) return;
        const pendingRows = dailyRows.filter((row) => !row.record);
        if (pendingRows.length === 0) {
            alert({
                title: 'Semua Sudah Tercatat',
                message: 'Tidak ada anggota dengan status "Belum Hadir" pada filter dan tanggal ini.',
                variant: 'info',
            });
            return;
        }
        const ok = await confirm({
            title: targetStatus === 'HADIR' ? 'Hadir Serentak' : 'Tandai Belum Hadir → Alpa',
            message: `Tandai ${pendingRows.length} anggota yang belum absen pada ${dailyDate}${dailyDivision ? ` (${dailyDivision})` : ''} sebagai ${targetStatus}?`,
            variant: targetStatus === 'ALPA' ? 'danger' : 'warning',
            confirmLabel: `Ya, Tandai ${pendingRows.length} Anggota`,
            cancelLabel: t.common.cancel,
        });
        if (!ok) return;

        const nowIso = new Date().toISOString();
        pendingRows.forEach(({ member }) => {
            upsertAttendanceRecord({
                id: `ATT__${member.id}__${dailyDate}`,
                memberId: member.id,
                date: dailyDate,
                status: targetStatus,
                checkInTime: targetStatus === 'HADIR' ? nowIso : undefined,
                lateMinutes: 0,
                note: targetStatus === 'HADIR' ? 'Hadir serentak oleh Admin' : 'Alpa massal oleh Admin',
                recordedBy: currentUser?.id,
            });
        });

        showToast({
            type: targetStatus === 'HADIR' ? 'success' : 'warning',
            message: `${pendingRows.length} anggota berhasil ditandai ${targetStatus}.`,
        });
    };

    const handleQuickSetStatus = (member: Member, status: AttendanceStatus) => {
        if (!isAdmin) return;
        const recordId = `ATT__${member.id}__${dailyDate}`;
        const existing = attendanceRecords.find((r) => r.id === recordId);
        const now = new Date();
        const isPresent = status === 'HADIR' || status === 'TERLAMBAT';

        upsertAttendanceRecord({
            id: recordId,
            memberId: member.id,
            date: dailyDate,
            status,
            checkInTime: isPresent ? (existing?.checkInTime || now.toISOString()) : undefined,
            checkOutTime: isPresent ? existing?.checkOutTime : undefined,
            lateMinutes: status === 'TERLAMBAT' ? (existing?.lateMinutes || 1) : 0,
            earlyLeaveMinutes: existing?.earlyLeaveMinutes,
            checkInEvidence: existing?.checkInEvidence,
            checkOutEvidence: existing?.checkOutEvidence,
            note: existing?.note || (isPresent ? 'Input manual' : `Status: ${status}`),
            recordedBy: currentUser?.id,
        });

        if (quickUndoTimerRef.current !== null) {
            window.clearTimeout(quickUndoTimerRef.current);
        }
        setQuickUndo({
            recordId,
            memberName: member.name,
            date: dailyDate,
            actionLabel: `diubah ke ${status}`,
            previousRecord: existing ? { ...existing } : null,
        });
        quickUndoTimerRef.current = window.setTimeout(() => {
            setQuickUndo(null);
            quickUndoTimerRef.current = null;
        }, 8000);
    };

    const handleUndoQuickStatus = () => {
        if (!quickUndo) return;
        if (quickUndoTimerRef.current !== null) {
            window.clearTimeout(quickUndoTimerRef.current);
            quickUndoTimerRef.current = null;
        }
        if (quickUndo.previousRecord) {
            upsertAttendanceRecord(quickUndo.previousRecord);
        } else {
            deleteAttendanceRecord(quickUndo.recordId);
        }
        setQuickUndo(null);
    };

    const handleDismissUndo = () => {
        if (quickUndoTimerRef.current !== null) {
            window.clearTimeout(quickUndoTimerRef.current);
            quickUndoTimerRef.current = null;
        }
        setQuickUndo(null);
    };

    const openEditModal = (member: Member, record: AttendanceRecord | null) => {
        setEditingMember(member);
        setEditForm({
            status: record?.status || 'HADIR',
            checkInTime: record?.checkInTime ? toTimeInputValue(record.checkInTime) : attendanceSettings.checkInDeadline,
            checkOutTime: record?.checkOutTime ? toTimeInputValue(record.checkOutTime) : '',
            note: record?.note || '',
        });
    };

    const handleSaveManualEdit = () => {
        if (!isAdmin || !editingMember) return;
        const recordId = `ATT__${editingMember.id}__${dailyDate}`;
        const existing = attendanceRecords.find((r) => r.id === recordId);

        const isPresent = editForm.status === 'HADIR' || editForm.status === 'TERLAMBAT';
        const checkInDate =
            isPresent && editForm.checkInTime
                ? parseDateAndHHMM(dailyDate, editForm.checkInTime)
                : null;
        const checkOutDate =
            isPresent && editForm.checkOutTime
                ? parseDateAndHHMM(dailyDate, editForm.checkOutTime)
                : null;

        let lateMinutes = 0;
        if (editForm.status === 'TERLAMBAT' && checkInDate) {
            const deadline = parseDateAndHHMM(dailyDate, attendanceSettings.checkInDeadline);
            lateMinutes = Math.max(1, Math.floor((checkInDate.getTime() - deadline.getTime()) / 60000));
        }

        let earlyLeaveMinutes = 0;
        if (checkOutDate) {
            const outStart = parseDateAndHHMM(dailyDate, attendanceSettings.checkOutStart);
            earlyLeaveMinutes = Math.max(0, Math.floor((outStart.getTime() - checkOutDate.getTime()) / 60000));
        }

        upsertAttendanceRecord({
            id: recordId,
            memberId: editingMember.id,
            date: dailyDate,
            status: editForm.status,
            checkInTime: checkInDate ? checkInDate.toISOString() : undefined,
            checkOutTime: checkOutDate ? checkOutDate.toISOString() : undefined,
            lateMinutes,
            earlyLeaveMinutes,
            checkInEvidence: existing?.checkInEvidence,
            checkOutEvidence: existing?.checkOutEvidence,
            note: editForm.note.trim() || undefined,
            recordedBy: currentUser?.id,
        });

        setEditingMember(null);
    };

    const handleDeleteDailyRecord = async (recordId: string, memberName: string) => {
        if (!isAdmin) return;
        const existing = attendanceRecords.find((r) => r.id === recordId);
        const ok = await confirm({
            title: 'Hapus Catatan Presensi',
            message: `Hapus catatan presensi ${memberName} pada tanggal ${dailyDate}?`,
            variant: 'danger',
            confirmLabel: t.common.delete,
            cancelLabel: t.common.cancel,
        });
        if (ok) {
            deleteAttendanceRecord(recordId);
            setEditingMember(null);
            if (existing) {
                if (quickUndoTimerRef.current !== null) {
                    window.clearTimeout(quickUndoTimerRef.current);
                }
                setQuickUndo({
                    recordId,
                    memberName,
                    date: existing.date || dailyDate,
                    actionLabel: 'dihapus',
                    previousRecord: { ...existing },
                });
                quickUndoTimerRef.current = window.setTimeout(() => {
                    setQuickUndo(null);
                    quickUndoTimerRef.current = null;
                }, 8000);
            }
        }
    };

    const handleExportExcel = () => {
        const summarySheetData = recapRows.map((row, idx) => ({
            No: idx + 1,
            'ID Anggota': row.member.id,
            Nama: row.member.name,
            Divisi: row.member.division,
            'Hadir (Tepat)': row.hadir,
            Terlambat: row.terlambat,
            'Total Menit Telat': row.totalLateMinutes,
            Izin: row.izin,
            Sakit: row.sakit,
            Alpa: row.alpa,
            'Total Jam Hadir': formatDurationMinutes(row.totalWorkMinutes),
            'Kehadiran (%)': `${row.attendancePct}%`,
        }));

        const detailSheetData = recapPeriodRecords
            .filter((r) => {
                const m = members.find((mem) => mem.id === r.memberId);
                if (!m) return false;
                if (recapDivision && m.division !== recapDivision) return false;
                const q = recapSearch.trim().toLowerCase();
                if (q && !m.name.toLowerCase().includes(q) && !m.id.toLowerCase().includes(q)) return false;
                return true;
            })
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((r) => {
                const m = members.find((mem) => mem.id === r.memberId);
                const dur = getDurationMinutes(r.checkInTime, r.checkOutTime);
                return {
                    Tanggal: r.date,
                    'ID Anggota': r.memberId,
                    Nama: m?.name || r.memberId,
                    Divisi: m?.division || '-',
                    Status: r.status,
                    'Jam Masuk': formatTimeHHMM(r.checkInTime),
                    'Jam Pulang': formatTimeHHMM(r.checkOutTime),
                    Durasi: formatDurationMinutes(dur),
                    'Telat (Menit)': r.lateMinutes || 0,
                    Catatan: r.note || '',
                };
            });

        const divisionSheetData = divisionRecapRows.map((d, idx) => ({
            No: idx + 1,
            Divisi: d.division,
            'Jumlah Anggota': d.memberCount,
            'Hadir (Tepat)': d.hadir,
            Terlambat: d.terlambat,
            'Total Menit Telat': d.totalLateMinutes,
            Izin: d.izin,
            Sakit: d.sakit,
            Alpa: d.alpa,
            'Total Jam Hadir': formatDurationMinutes(d.totalWorkMinutes),
            'Ketepatan Waktu (%)': `${d.onTimePct}%`,
            'Kehadiran Divisi (%)': `${d.attendancePct}%`,
        }));

        const wb = XLSX.utils.book_new();
        const wsSummary = XLSX.utils.json_to_sheet(
            summarySheetData.length > 0
                ? summarySheetData
                : [{ Info: 'Tidak ada data anggota sesuai filter.' }]
        );
        const wsDivision = XLSX.utils.json_to_sheet(
            divisionSheetData.length > 0
                ? divisionSheetData
                : [{ Info: 'Tidak ada data divisi.' }]
        );
        const wsDetail = XLSX.utils.json_to_sheet(
            detailSheetData.length > 0
                ? detailSheetData
                : [{ Info: 'Tidak ada log presensi pada rentang tanggal yang dipilih.' }]
        );

        XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan Anggota');
        XLSX.utils.book_append_sheet(wb, wsDivision, 'Ringkasan Divisi');
        XLSX.utils.book_append_sheet(wb, wsDetail, 'Detail Harian');
        XLSX.writeFile(wb, `Rekap_Presensi_Poinkita_${recapStart}_sd_${recapEnd}.xlsx`);
    };

    const handleSaveSettings = () => {
        saveAttendanceSettings({
            checkInDeadline: settingsDraft.checkInDeadline || '07:30',
            lateToleranceMinutes: Math.max(0, Number(settingsDraft.lateToleranceMinutes) || 0),
            checkOutStart: settingsDraft.checkOutStart || '15:00',
            minCheckoutIntervalMinutes: Math.max(1, Number(settingsDraft.minCheckoutIntervalMinutes) || 30),
            onTimeRuleId: settingsDraft.onTimeRuleId || undefined,
            lateRuleId: settingsDraft.lateRuleId || undefined,
            checkOutRuleId: settingsDraft.checkOutRuleId || undefined,
            holidays: settingsDraft.holidays || [],
            streakMilestoneDays: Math.max(1, Number(settingsDraft.streakMilestoneDays) || 5),
            streakRewardRuleId: settingsDraft.streakRewardRuleId || undefined,
        });
        alert({
            title: t.common.success,
            message: 'Pengaturan jadwal presensi berhasil disimpan.',
            variant: 'success',
        });
    };

    const handleSaveFaceDescriptor = (memberId: string, descriptor: number[] | undefined) => {
        if (!isAdmin) return;
        updateMembers([memberId], { faceDescriptor: descriptor });
        alert({
            title: t.common.success,
            message: descriptor ? 'Data wajah anggota berhasil disimpan.' : 'Data wajah anggota telah dihapus.',
            variant: 'success',
        });
    };

    const filteredFaceMembers = useMemo(() => {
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

    const renderStatusBadge = (status: AttendanceStatus | 'BELUM', lateMinutes = 0) => {
        if (status === 'HADIR') {
            return <span className={`${styles.statusBadge} ${styles.badgeHadir}`}>Hadir</span>;
        }
        if (status === 'TERLAMBAT') {
            return (
                <span className={`${styles.statusBadge} ${styles.badgeTerlambat}`}>
                    Terlambat {lateMinutes > 0 ? `+${lateMinutes}m` : ''}
                </span>
            );
        }
        if (status === 'IZIN') return <span className={`${styles.statusBadge} ${styles.badgeIzin}`}>Izin</span>;
        if (status === 'SAKIT') return <span className={`${styles.statusBadge} ${styles.badgeSakit}`}>Sakit</span>;
        if (status === 'ALPA') return <span className={`${styles.statusBadge} ${styles.badgeAlpa}`}>Alpa</span>;
        return <span className={`${styles.statusBadge} ${styles.badgeBelum}`}>Belum Hadir</span>;
    };

    return (
        <div className={styles.container}>
            {/* Header */}
            <div className={styles.header}>
                <div>
                    <h1 className={styles.title}>
                        <ScanFace size={26} color="var(--color-primary)" />
                        Presensi Harian Wajah
                    </h1>
                    <p className={styles.subtitle}>
                        Sistem absensi masuk &amp; pulang berbasis pengenalan wajah dengan rekapitulasi harian &amp; bulanan.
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
                        <span className={styles.statLabel}>Masuk Hari Ini</span>
                        <span className={styles.statValue}>
                            {todaySummary.hadir + todaySummary.terlambat}
                        </span>
                    </div>
                    <div className={styles.statPill}>
                        <span className={styles.statLabel}>Pulang Hari Ini</span>
                        <span className={styles.statValue}>{todaySummary.pulang}</span>
                    </div>
                </div>
            </div>

            {enrolledMembers.length === 0 && (
                <div className={styles.warningCallout}>
                    <span>
                        <strong>Belum ada wajah anggota yang terdaftar.</strong>{' '}
                        {isAdmin
                            ? 'Daftarkan wajah anggota di tab Wajah & Pengaturan agar kamera dapat mengenali anggota.'
                            : 'Hubungi Admin untuk mendaftarkan wajah anggota terlebih dahulu.'}
                    </span>
                    {isAdmin && (
                        <Button variant="secondary" onClick={() => setActiveTab('SETTINGS')}>
                            <Users size={15} /> Daftar Wajah Sekarang
                        </Button>
                    )}
                </div>
            )}

            {/* Main 4 Tabs */}
            <div className={styles.topNavTabs}>
                <button
                    type="button"
                    className={`${styles.topNavTab} ${activeTab === 'SCAN' ? styles.topNavTabActive : ''}`}
                    onClick={() => setActiveTab('SCAN')}
                >
                    <Camera size={16} /> Kamera Presensi
                </button>
                <button
                    type="button"
                    className={`${styles.topNavTab} ${activeTab === 'DAILY' ? styles.topNavTabActive : ''}`}
                    onClick={() => setActiveTab('DAILY')}
                >
                    <CalendarDays size={16} /> Daftar Harian
                </button>
                <button
                    type="button"
                    className={`${styles.topNavTab} ${activeTab === 'RECAP' ? styles.topNavTabActive : ''}`}
                    onClick={() => setActiveTab('RECAP')}
                >
                    <FileSpreadsheet size={16} /> Rekap &amp; Ekspor
                </button>
                <button
                    type="button"
                    className={`${styles.topNavTab} ${activeTab === 'SETTINGS' ? styles.topNavTabActive : ''}`}
                    onClick={() => setActiveTab('SETTINGS')}
                >
                    <Settings size={16} /> Wajah &amp; Jadwal
                </button>
            </div>

            {/* TAB 1: KIOSK CAMERA SCAN */}
            {activeTab === 'SCAN' && (
                <div className={`${styles.mainGrid} ${isKioskMode ? styles.mainGridKiosk : ''}`}>
                    <div
                        ref={kioskCardRef}
                        className={`${styles.card} ${isKioskMode ? styles.kioskFullscreen : ''}`}
                    >
                        <div className={styles.cardHeader}>
                            <h2 className={styles.cardTitle}>
                                <Camera size={18} color="var(--color-primary)" /> Kiosk Kamera Masuk / Pulang
                            </h2>
                            <div className={styles.cameraActions}>
                                <Button
                                    variant="secondary"
                                    onClick={toggleKioskMode}
                                    title={isKioskMode ? 'Keluar Fullscreen' : 'Mode Kiosk Layar Penuh'}
                                >
                                    {isKioskMode ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                                    {isKioskMode ? 'Keluar Kiosk' : 'Kiosk Fullscreen'}
                                </Button>
                                {isCameraActive ? (
                                    <Button variant="danger" onClick={() => setIsCameraActive(false)}>
                                        <CameraOff size={16} /> Hentikan
                                    </Button>
                                ) : (
                                    <Button variant="primary" onClick={() => setIsCameraActive(true)}>
                                        <Camera size={16} /> Mulai Presensi
                                    </Button>
                                )}
                            </div>
                        </div>

                        <div className={styles.cardBody}>
                            {/* Scan Mode Switch */}
                            <div className={styles.scanModeSwitch}>
                                <button
                                    type="button"
                                    className={`${styles.scanModeBtn} ${scanMode === 'AUTO' ? styles.scanModeBtnActive : ''}`}
                                    onClick={() => setScanMode('AUTO')}
                                >
                                    <Clock size={14} /> Otomatis
                                </button>
                                <button
                                    type="button"
                                    className={`${styles.scanModeBtn} ${scanMode === 'CHECK_IN' ? styles.scanModeBtnActive : ''}`}
                                    onClick={() => setScanMode('CHECK_IN')}
                                >
                                    <LogIn size={14} /> Masuk
                                </button>
                                <button
                                    type="button"
                                    className={`${styles.scanModeBtn} ${scanMode === 'CHECK_OUT' ? styles.scanModeBtnActive : ''}`}
                                    onClick={() => setScanMode('CHECK_OUT')}
                                >
                                    <LogOut size={14} /> Pulang
                                </button>
                            </div>

                            <div className={styles.scheduleBanner}>
                                <span>
                                    Jadwal: <strong>Masuk ≤ {attendanceSettings.checkInDeadline}</strong> (toleransi{' '}
                                    {attendanceSettings.lateToleranceMinutes}m) •{' '}
                                    <strong>Pulang ≥ {attendanceSettings.checkOutStart}</strong>
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('SETTINGS')}
                                    style={{
                                        background: 'none',
                                        border: 'none',
                                        color: 'var(--color-primary)',
                                        fontWeight: 600,
                                        fontSize: '0.76rem',
                                        cursor: 'pointer',
                                        padding: 0,
                                    }}
                                >
                                    Ubah Jadwal
                                </button>
                            </div>

                            <div className={styles.togglesRow}>
                                <button
                                    type="button"
                                    className={`${styles.toggleChip} ${antiSpoofMode !== 'OFF' ? styles.toggleChipActive : ''}`}
                                    onClick={() => {
                                        livenessWindowRef.current.clear();
                                        challengeMapRef.current.clear();
                                        setAntiSpoofMode((prev) =>
                                            prev === 'ADAPTIVE'
                                                ? '3D_PASSIVE'
                                                : prev === '3D_PASSIVE'
                                                  ? 'CHALLENGE'
                                                  : prev === 'CHALLENGE'
                                                    ? 'OFF'
                                                    : 'ADAPTIVE'
                                        );
                                    }}
                                    title="Klik untuk ganti mode: Pintar (Adaptif Gerbang), Anti-Foto 3D, Tantangan Gerak, atau Instan"
                                >
                                    <ScanFace size={14} />{' '}
                                    {antiSpoofMode === 'ADAPTIVE'
                                        ? 'Pintar (Gerbang)'
                                        : antiSpoofMode === '3D_PASSIVE'
                                          ? 'Anti-Foto 3D: Aktif'
                                          : antiSpoofMode === 'CHALLENGE'
                                            ? 'Tantangan Gerak (Anti-Video)'
                                            : 'Keamanan: Instan'}
                                </button>
                                <button
                                    type="button"
                                    className={`${styles.toggleChip} ${saveEvidence ? styles.toggleChipActive : ''}`}
                                    onClick={() => setSaveEvidence((v) => !v)}
                                >
                                    <ShieldCheck size={14} /> Foto Bukti: {saveEvidence ? 'Simpan' : 'Tidak'}
                                </button>
                            </div>

                            {offlineQueueCount > 0 && (
                                <div
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: '0.75rem',
                                        flexWrap: 'wrap',
                                        padding: '0.6rem 0.85rem',
                                        borderRadius: '10px',
                                        background: '#fef3c7',
                                        border: '1px solid #f59e0b',
                                        color: '#92400e',
                                        fontSize: '0.82rem',
                                        fontWeight: 600,
                                    }}
                                >
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                                        <WifiOff size={15} /> {offlineQueueCount} scan presensi tersimpan lokal (mode offline)
                                    </span>
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        isLoading={isFlushingOfflineQueue}
                                        onClick={() => void flushOfflineAttendanceQueue()}
                                    >
                                        <UploadCloud size={14} /> Sinkronkan Sekarang
                                    </Button>
                                </div>
                            )}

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
                                            title="Ganti Kamera Depan/Belakang"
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
                                                    Mode Kiosk Presensi ({scanMode === 'AUTO' ? 'Otomatis Masuk/Pulang' : scanMode === 'CHECK_IN' ? 'Khusus Masuk' : 'Khusus Pulang'})
                                                </div>
                                                <div style={{ fontSize: '0.82rem', color: '#cbd5e1', maxWidth: '330px' }}>
                                                    {enrolledMembers.length > 0
                                                        ? 'Tekan "Mulai Presensi" untuk mengaktifkan kamera dan mencatat jam masuk / pulang anggota.'
                                                        : 'Daftarkan minimal 1 wajah anggota di tab Wajah & Jadwal terlebih dahulu.'}
                                                </div>
                                                <Button variant="primary" onClick={() => setIsCameraActive(true)}>
                                                    <Camera size={16} /> Mulai Presensi
                                                </Button>
                                            </>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Right Column: Live Today Feed */}
                    {!isKioskMode && (
                        <div className={styles.card}>
                            <div className={styles.cardHeader}>
                                <h2 className={styles.cardTitle}>
                                    <Clock size={17} color="var(--color-primary)" /> Aktivitas Hari Ini ({todayDate})
                                </h2>
                                <Button variant="ghost" onClick={() => setActiveTab('DAILY')}>
                                    Lihat Semua
                                </Button>
                            </div>
                            <div className={styles.cardBody}>
                                <div className={styles.summaryMiniGrid}>
                                    <div className={styles.summaryMiniBox}>
                                        <span>Tepat Waktu</span>
                                        <strong style={{ color: 'var(--color-success)' }}>{todaySummary.hadir}</strong>
                                    </div>
                                    <div className={styles.summaryMiniBox}>
                                        <span>Terlambat</span>
                                        <strong style={{ color: '#d97706' }}>{todaySummary.terlambat}</strong>
                                    </div>
                                    <div className={styles.summaryMiniBox}>
                                        <span>Sudah Pulang</span>
                                        <strong style={{ color: 'var(--color-primary)' }}>{todaySummary.pulang}</strong>
                                    </div>
                                    <div className={styles.summaryMiniBox}>
                                        <span>Belum Hadir</span>
                                        <strong>{todaySummary.belum}</strong>
                                    </div>
                                </div>

                                <div className={styles.listContainer}>
                                    {todayRecords.length === 0 ? (
                                        <div className={styles.emptyState}>
                                            Belum ada catatan masuk atau pulang hari ini.
                                        </div>
                                    ) : (
                                        todayRecords.map((rec) => {
                                            const m = members.find((mem) => mem.id === rec.memberId);
                                            const thumb = rec.checkOutEvidence || rec.checkInEvidence;
                                            const dur = getDurationMinutes(rec.checkInTime, rec.checkOutTime);
                                            return (
                                                <div key={rec.id} className={styles.listItem}>
                                                    <div className={styles.listItemLeft}>
                                                        {thumb ? (
                                                            <img
                                                                src={thumb}
                                                                alt={m?.name || 'Bukti'}
                                                                className={styles.thumb}
                                                                onClick={() => setZoomImage(thumb)}
                                                            />
                                                        ) : (
                                                            <div className={styles.avatar}>
                                                                {m?.name?.charAt(0)?.toUpperCase() || '?'}
                                                            </div>
                                                        )}
                                                        <div style={{ minWidth: 0 }}>
                                                            <div className={styles.itemName}>{m?.name || rec.memberId}</div>
                                                            <div className={styles.itemMeta}>
                                                                Masuk: <strong>{formatTimeHHMM(rec.checkInTime)}</strong> • Pulang:{' '}
                                                                <strong>{formatTimeHHMM(rec.checkOutTime)}</strong>
                                                                {dur > 0 ? ` (${formatDurationMinutes(dur)})` : ''}
                                                            </div>
                                                        </div>
                                                    </div>
                                                    {renderStatusBadge(rec.status, rec.lateMinutes)}
                                                </div>
                                            );
                                        })
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* TAB 2: DAILY LIST & MANUAL INPUT */}
            {activeTab === 'DAILY' && (
                <div className={styles.card}>
                    <div className={styles.cardHeader}>
                        <h2 className={styles.cardTitle}>
                            <CalendarDays size={18} color="var(--color-primary)" /> Daftar Kehadiran Harian
                        </h2>
                        <div className={styles.filterPills}>
                            <span className={`${styles.statusBadge} ${styles.badgeHadir}`}>Hadir: {dailyStats.hadir}</span>
                            <span className={`${styles.statusBadge} ${styles.badgeTerlambat}`}>Telat: {dailyStats.terlambat}</span>
                            <span className={`${styles.statusBadge} ${styles.badgeIzin}`}>Izin: {dailyStats.izin}</span>
                            <span className={`${styles.statusBadge} ${styles.badgeSakit}`}>Sakit: {dailyStats.sakit}</span>
                            <span className={`${styles.statusBadge} ${styles.badgeAlpa}`}>Alpa: {dailyStats.alpa}</span>
                            <span className={`${styles.statusBadge} ${styles.badgeBelum}`}>Belum: {dailyStats.belum}</span>
                        </div>
                    </div>

                    <div className={styles.cardBody}>
                        <PinnedClassSelector
                            divisions={divisions}
                            selectedDivision={dailyDivision}
                            onSelectDivision={(div) => {
                                setDailyDivision(div);
                                setDailyPage(1);
                            }}
                            compact
                        />

                        {isAdmin && (
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                                <span className={styles.itemMeta}>Aksi Kilat Kelas ({dailyDivision || 'Semua'}):</span>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                                    <Button type="button" variant="secondary" size="sm" onClick={() => void handleBatchMarkDaily('HADIR')}>
                                        <CheckCheck size={14} /> Hadir Serentak (Belum Absen)
                                    </Button>
                                    <Button type="button" variant="ghost" size="sm" style={{ color: 'var(--color-danger)' }} onClick={() => void handleBatchMarkDaily('ALPA')}>
                                        Tandai Belum Hadir → Alpa
                                    </Button>
                                </div>
                            </div>
                        )}

                        <div className={styles.filtersBar}>
                            <input
                                type="date"
                                className={styles.inputControl}
                                value={dailyDate}
                                onChange={(e) => {
                                    setDailyDate(e.target.value);
                                    setDailyPage(1);
                                }}
                            />
                            <input
                                type="text"
                                className={styles.inputControl}
                                placeholder="Cari nama / ID..."
                                value={dailySearch}
                                onChange={(e) => {
                                    setDailySearch(e.target.value);
                                    setDailyPage(1);
                                }}
                                style={{ flex: 1, minWidth: '160px' }}
                            />
                            <select
                                className={styles.selectControl}
                                value={dailyDivision}
                                onChange={(e) => {
                                    setDailyDivision(e.target.value);
                                    setDailyPage(1);
                                }}
                            >
                                <option value="">Semua Divisi</option>
                                {divisions.map((div) => (
                                    <option key={div} value={div}>{div}</option>
                                ))}
                            </select>
                            <select
                                className={styles.selectControl}
                                value={dailyStatusFilter}
                                onChange={(e) => {
                                    setDailyStatusFilter(e.target.value);
                                    setDailyPage(1);
                                }}
                            >
                                <option value="ALL">Semua Status</option>
                                <option value="BELUM">Belum Hadir</option>
                                <option value="HADIR">Hadir</option>
                                <option value="TERLAMBAT">Terlambat</option>
                                <option value="IZIN">Izin</option>
                                <option value="SAKIT">Sakit</option>
                                <option value="ALPA">Alpa</option>
                            </select>
                        </div>

                        {quickUndo && (
                            <div
                                role="status"
                                aria-live="polite"
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    gap: '0.75rem',
                                    flexWrap: 'wrap',
                                    padding: '0.65rem 0.9rem',
                                    marginBottom: '0.75rem',
                                    borderRadius: '10px',
                                    background: 'var(--color-primary-light)',
                                    border: '1px solid var(--color-primary)',
                                    fontSize: '0.85rem',
                                }}
                            >
                                <span>
                                    Catatan <strong>{quickUndo.memberName}</strong> ({quickUndo.date}) {quickUndo.actionLabel}.
                                </span>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                                    <Button type="button" variant="secondary" size="sm" onClick={handleUndoQuickStatus}>
                                        <RefreshCw size={13} /> Batalkan (Undo)
                                    </Button>
                                    <button
                                        type="button"
                                        onClick={handleDismissUndo}
                                        aria-label="Tutup notifikasi undo"
                                        style={{
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            padding: '0.3rem',
                                            borderRadius: '6px',
                                            border: '1px solid var(--color-border)',
                                            background: 'var(--color-surface)',
                                            color: 'var(--color-text-muted)',
                                            cursor: 'pointer',
                                        }}
                                    >
                                        <X size={14} />
                                    </button>
                                </div>
                            </div>
                        )}

                        {/* Mobile Cards */}
                        <div className={styles.mobileCards}>
                            {paginatedDailyRows.length === 0 ? (
                                <div className={styles.emptyState}>Tidak ada anggota yang sesuai filter.</div>
                            ) : (
                                paginatedDailyRows.map(({ member, record }) => {
                                    const dur = getDurationMinutes(record?.checkInTime, record?.checkOutTime);
                                    return (
                                        <div key={`daily-card-${member.id}`} className={styles.mobileRecordCard}>
                                            <div className={styles.mobileRecordTop}>
                                                <div>
                                                    <div className={styles.itemName}>{member.name}</div>
                                                    <div className={styles.itemMeta}>{member.division} • {member.id}</div>
                                                </div>
                                                {renderStatusBadge(record ? record.status : 'BELUM', record?.lateMinutes)}
                                            </div>

                                            <div className={styles.timeGrid}>
                                                <div>
                                                    <span className={styles.timeCellLabel}>Masuk</span>
                                                    <span className={styles.timeCellVal}>{formatTimeHHMM(record?.checkInTime)}</span>
                                                </div>
                                                <div>
                                                    <span className={styles.timeCellLabel}>Pulang</span>
                                                    <span className={styles.timeCellVal}>{formatTimeHHMM(record?.checkOutTime)}</span>
                                                </div>
                                                <div>
                                                    <span className={styles.timeCellLabel}>Durasi</span>
                                                    <span className={styles.timeCellVal}>{formatDurationMinutes(dur)}</span>
                                                </div>
                                            </div>

                                            {record?.note && (
                                                <div className={styles.itemMeta}>Catatan: {record.note}</div>
                                            )}

                                            <div className={styles.quickActionStrip}>
                                                {isAdmin && !record && (
                                                    <>
                                                        <button type="button" className={styles.miniBtn} onClick={() => handleQuickSetStatus(member, 'HADIR')}>Hadir</button>
                                                        <button type="button" className={styles.miniBtn} onClick={() => handleQuickSetStatus(member, 'IZIN')}>Izin</button>
                                                        <button type="button" className={styles.miniBtn} onClick={() => handleQuickSetStatus(member, 'SAKIT')}>Sakit</button>
                                                        <button type="button" className={styles.miniBtn} onClick={() => handleQuickSetStatus(member, 'ALPA')}>Alpa</button>
                                                    </>
                                                )}
                                                {isAdmin && (
                                                    <button type="button" className={styles.miniBtn} onClick={() => openEditModal(member, record)}>
                                                        <Edit3 size={12} /> {record ? 'Ubah / Pulang' : 'Input Manual'}
                                                    </button>
                                                )}
                                                {(record?.checkInEvidence || record?.checkOutEvidence) && (
                                                    <button
                                                        type="button"
                                                        className={styles.miniBtn}
                                                        onClick={() => setZoomImage(record.checkOutEvidence || record.checkInEvidence || null)}
                                                    >
                                                        Foto Bukti
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>

                        {/* Desktop Table */}
                        <div className={styles.desktopTableWrap}>
                            <table className={styles.table}>
                                <thead>
                                    <tr>
                                        <th>Anggota</th>
                                        <th>Divisi</th>
                                        <th>Status</th>
                                        <th>Jam Masuk</th>
                                        <th>Jam Pulang</th>
                                        <th>Durasi</th>
                                        <th>Catatan / Bukti</th>
                                        <th>Aksi</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {paginatedDailyRows.length === 0 ? (
                                        <tr>
                                            <td colSpan={8} className={styles.emptyState}>
                                                Tidak ada anggota yang sesuai filter.
                                            </td>
                                        </tr>
                                    ) : (
                                        paginatedDailyRows.map(({ member, record }) => {
                                            const dur = getDurationMinutes(record?.checkInTime, record?.checkOutTime);
                                            const thumb = record?.checkOutEvidence || record?.checkInEvidence;
                                            return (
                                                <tr key={`daily-row-${member.id}`}>
                                                    <td>
                                                        <div style={{ fontWeight: 700 }}>{member.name}</div>
                                                        <div className={styles.itemMeta}>{member.id}</div>
                                                    </td>
                                                    <td>{member.division}</td>
                                                    <td>{renderStatusBadge(record ? record.status : 'BELUM', record?.lateMinutes)}</td>
                                                    <td style={{ fontWeight: 600 }}>{formatTimeHHMM(record?.checkInTime)}</td>
                                                    <td style={{ fontWeight: 600 }}>{formatTimeHHMM(record?.checkOutTime)}</td>
                                                    <td>{formatDurationMinutes(dur)}</td>
                                                    <td>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                                                            {thumb && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setZoomImage(thumb)}
                                                                    aria-label={`Lihat foto bukti ${member.name}`}
                                                                    style={{
                                                                        padding: 0,
                                                                        border: 'none',
                                                                        background: 'none',
                                                                        cursor: 'pointer',
                                                                        display: 'inline-flex',
                                                                        borderRadius: '6px',
                                                                    }}
                                                                >
                                                                    <img
                                                                        src={thumb}
                                                                        alt={`Bukti ${member.name}`}
                                                                        className={styles.thumb}
                                                                        style={{ width: '30px', height: '30px' }}
                                                                    />
                                                                </button>
                                                            )}
                                                            <span className={styles.itemMeta}>{record?.note || '—'}</span>
                                                        </div>
                                                    </td>
                                                    <td>
                                                        <div className={styles.quickActionStrip}>
                                                            {isAdmin ? (
                                                                <>
                                                                    {!record && (
                                                                        <>
                                                                            <button type="button" className={styles.miniBtn} onClick={() => handleQuickSetStatus(member, 'HADIR')}>Hadir</button>
                                                                            <button type="button" className={styles.miniBtn} onClick={() => handleQuickSetStatus(member, 'IZIN')}>Izin</button>
                                                                            <button type="button" className={styles.miniBtn} onClick={() => handleQuickSetStatus(member, 'SAKIT')}>Sakit</button>
                                                                            <button type="button" className={styles.miniBtn} onClick={() => handleQuickSetStatus(member, 'ALPA')}>Alpa</button>
                                                                        </>
                                                                    )}
                                                                    <button type="button" className={styles.miniBtn} onClick={() => openEditModal(member, record)}>
                                                                        <Edit3 size={12} /> Edit
                                                                    </button>
                                                                </>
                                                            ) : (
                                                                <span className={styles.itemMeta}>Hanya Admin</span>
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {/* Daily List Pagination */}
                        <div className={styles.paginationBar}>
                            <div className={styles.paginationMeta}>
                                <span>{t.common.rowsPerPage}:</span>
                                <select
                                    className={styles.selectControl}
                                    value={dailyPageSize}
                                    onChange={(e) => {
                                        setDailyPageSize(Number(e.target.value));
                                        setDailyPage(1);
                                    }}
                                    style={{ padding: '0.3rem 0.55rem', minHeight: '34px' }}
                                >
                                    {[10, 20, 50, 100].map((size) => (
                                        <option key={size} value={size}>{size}</option>
                                    ))}
                                </select>
                                <span>
                                    Menampilkan {dailyRows.length === 0 ? 0 : (safeDailyPage - 1) * dailyPageSize + 1}–
                                    {Math.min(safeDailyPage * dailyPageSize, dailyRows.length)} dari {dailyRows.length} siswa
                                </span>
                            </div>
                            <div className={styles.paginationBtns}>
                                <Button
                                    variant="secondary"
                                    onClick={() => setDailyPage((p) => Math.max(1, p - 1))}
                                    disabled={safeDailyPage <= 1}
                                >
                                    {t.common.previous}
                                </Button>
                                <span className={styles.pageIndicator}>
                                    {safeDailyPage} / {totalDailyPages}
                                </span>
                                <Button
                                    variant="secondary"
                                    onClick={() => setDailyPage((p) => Math.min(totalDailyPages, p + 1))}
                                    disabled={safeDailyPage >= totalDailyPages}
                                >
                                    {t.common.next}
                                </Button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* TAB 3: RECAP & EXPORT */}
            {activeTab === 'RECAP' && (
                <div className={styles.card}>
                    <div className={styles.cardHeader}>
                        <h2 className={styles.cardTitle}>
                            <FileSpreadsheet size={18} color="var(--color-primary)" /> Rekapitulasi Presensi
                        </h2>
                        <Button variant="primary" onClick={handleExportExcel}>
                            <FileSpreadsheet size={16} /> Ekspor Excel (.xlsx)
                        </Button>
                    </div>

                    <div className={styles.cardBody}>
                        <PinnedClassSelector
                            divisions={divisions}
                            selectedDivision={recapDivision}
                            onSelectDivision={(div) => setRecapDivision(div)}
                            compact
                        />

                        {/* Multi-Filter Panel */}
                        <div className={styles.filtersGrid}>
                            <div className={styles.filtersRow}>
                                <div className={styles.filterPills}>
                                    <button
                                        type="button"
                                        className={`${styles.filterPill} ${recapPreset === 'TODAY' ? styles.filterPillActive : ''}`}
                                        onClick={() => {
                                            setRecapPreset('TODAY');
                                            setRecapStart(todayDate);
                                            setRecapEnd(todayDate);
                                        }}
                                    >
                                        Hari Ini
                                    </button>
                                    <button
                                        type="button"
                                        className={`${styles.filterPill} ${recapPreset === 'WEEK' ? styles.filterPillActive : ''}`}
                                        onClick={() => {
                                            const d = new Date();
                                            d.setDate(d.getDate() - 6);
                                            setRecapPreset('WEEK');
                                            setRecapStart(getLocalDateStr(d));
                                            setRecapEnd(todayDate);
                                        }}
                                    >
                                        7 Hari
                                    </button>
                                    <button
                                        type="button"
                                        className={`${styles.filterPill} ${recapPreset === 'MONTH' ? styles.filterPillActive : ''}`}
                                        onClick={() => {
                                            setRecapPreset('MONTH');
                                            setRecapStart(getMonthStartStr());
                                            setRecapEnd(todayDate);
                                        }}
                                    >
                                        Bulan Ini
                                    </button>
                                    <button
                                        type="button"
                                        className={`${styles.filterPill} ${recapPreset === 'PREV_MONTH' ? styles.filterPillActive : ''}`}
                                        onClick={() => {
                                            const now = new Date();
                                            const firstPrev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
                                            const lastPrev = new Date(now.getFullYear(), now.getMonth(), 0);
                                            setRecapPreset('PREV_MONTH');
                                            setRecapStart(getLocalDateStr(firstPrev));
                                            setRecapEnd(getLocalDateStr(lastPrev));
                                        }}
                                    >
                                        Bulan Lalu
                                    </button>
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                    <input
                                        type="date"
                                        className={styles.inputControl}
                                        value={recapStart}
                                        onChange={(e) => {
                                            setRecapPreset('CUSTOM');
                                            setRecapStart(e.target.value);
                                        }}
                                    />
                                    <span className={styles.itemMeta}>s/d</span>
                                    <input
                                        type="date"
                                        className={styles.inputControl}
                                        value={recapEnd}
                                        onChange={(e) => {
                                            setRecapPreset('CUSTOM');
                                            setRecapEnd(e.target.value);
                                        }}
                                    />
                                </div>

                                <input
                                    type="month"
                                    className={styles.inputControl}
                                    title="Pilih Bulan Cepat"
                                    value={recapStart.slice(0, 7)}
                                    onChange={(e) => {
                                        if (!e.target.value) return;
                                        const [yy, mm] = e.target.value.split('-').map(Number);
                                        const first = new Date(yy, mm - 1, 1);
                                        const last = new Date(yy, mm, 0);
                                        setRecapPreset('CUSTOM');
                                        setRecapStart(getLocalDateStr(first));
                                        setRecapEnd(getLocalDateStr(last));
                                    }}
                                />
                            </div>

                            <div className={styles.filtersRow}>
                                <input
                                    type="text"
                                    className={styles.inputControl}
                                    placeholder="Cari nama / ID anggota..."
                                    value={recapSearch}
                                    onChange={(e) => setRecapSearch(e.target.value)}
                                    style={{ flex: 1, minWidth: '160px' }}
                                />
                                <select
                                    className={styles.selectControl}
                                    value={recapDivision}
                                    onChange={(e) => setRecapDivision(e.target.value)}
                                >
                                    <option value="">Semua Divisi</option>
                                    {divisions.map((div) => (
                                        <option key={div} value={div}>{div}</option>
                                    ))}
                                </select>
                                <select
                                    className={styles.selectControl}
                                    value={recapCategory}
                                    onChange={(e) => setRecapCategory(e.target.value as any)}
                                >
                                    <option value="ALL">Semua Kategori</option>
                                    <option value="HIGH">Kehadiran ≥ 80%</option>
                                    <option value="LOW">Perlu Perhatian (&lt; 80%)</option>
                                    <option value="PERFECT">Sempurna (100% &amp; 0 Telat)</option>
                                    <option value="LATE">Pernah Terlambat</option>
                                    <option value="ALPA">Pernah Alpa</option>
                                    <option value="LEAVE">Pernah Izin / Sakit</option>
                                </select>
                                <select
                                    className={styles.selectControl}
                                    value={recapSort}
                                    onChange={(e) => setRecapSort(e.target.value as any)}
                                >
                                    <option value="PCT_DESC">Urut: % Hadir Tertinggi</option>
                                    <option value="PCT_ASC">Urut: % Hadir Terendah</option>
                                    <option value="LATE_DESC">Urut: Terlambat Terbanyak</option>
                                    <option value="ALPA_DESC">Urut: Alpa Terbanyak</option>
                                    <option value="HOURS_DESC">Urut: Total Jam Tertinggi</option>
                                    <option value="NAME_ASC">Urut: Nama (A-Z)</option>
                                </select>
                                {(recapDivision || recapCategory !== 'ALL' || recapSearch) && (
                                    <button
                                        type="button"
                                        className={styles.filterPill}
                                        onClick={() => {
                                            setRecapDivision('');
                                            setRecapCategory('ALL');
                                            setRecapSearch('');
                                        }}
                                    >
                                        Reset Filter
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Period Executive Summary */}
                        <div className={styles.recapSummaryGrid}>
                            <div className={styles.recapSummaryCard}>
                                <span className={styles.recapSummaryLabel}>Rata-rata Kehadiran</span>
                                <span
                                    className={styles.recapSummaryValue}
                                    style={{
                                        color:
                                            recapSummary.avgPct >= 80
                                                ? 'var(--color-success)'
                                                : recapSummary.avgPct >= 50
                                                  ? '#d97706'
                                                  : 'var(--color-danger)',
                                    }}
                                >
                                    {recapSummary.avgPct}%
                                </span>
                                <span className={styles.recapSummarySub}>
                                    {recapRows.length} anggota • {recapPeriodRecords.length === 0 ? 0 : activeDatesCount} hari aktif
                                    {holidaysInRangeCount > 0 ? ` • ${holidaysInRangeCount} hari libur` : ''}
                                </span>
                            </div>
                            <div className={styles.recapSummaryCard}>
                                <span className={styles.recapSummaryLabel}>Total Kehadiran</span>
                                <span className={styles.recapSummaryValue} style={{ color: 'var(--color-success)' }}>
                                    {recapSummary.totalHadir + recapSummary.totalLate}
                                </span>
                                <span className={styles.recapSummarySub}>
                                    {recapSummary.totalHadir} tepat waktu • {recapSummary.totalLate} telat
                                </span>
                            </div>
                            <div className={styles.recapSummaryCard}>
                                <span className={styles.recapSummaryLabel}>Tidak Hadir</span>
                                <span className={styles.recapSummaryValue} style={{ color: recapSummary.totalAlpa > 0 ? 'var(--color-danger)' : 'var(--color-text-main)' }}>
                                    {recapSummary.totalLeave + recapSummary.totalAlpa}
                                </span>
                                <span className={styles.recapSummarySub}>
                                    {recapSummary.totalLeave} izin/sakit • {recapSummary.totalAlpa} alpa
                                </span>
                            </div>
                            <div className={styles.recapSummaryCard}>
                                <span className={styles.recapSummaryLabel}>Total Jam Hadir</span>
                                <span className={styles.recapSummaryValue}>
                                    {formatDurationMinutes(recapSummary.totalMinutes)}
                                </span>
                                <span className={styles.recapSummarySub}>
                                    Akumulasi telat: {recapSummary.totalLateMins} menit
                                </span>
                            </div>
                        </div>

                        {/* Recap View Switcher (Division Percentage First) */}
                        <div className={styles.recapSubTabs}>
                            <button
                                type="button"
                                className={`${styles.recapSubTab} ${recapView === 'DIVISION' ? styles.recapSubTabActive : ''}`}
                                onClick={() => setRecapView('DIVISION')}
                            >
                                <FileSpreadsheet size={14} /> Per Divisi ({divisionRecapRows.length})
                            </button>
                            <button
                                type="button"
                                className={`${styles.recapSubTab} ${recapView === 'MEMBER' ? styles.recapSubTabActive : ''}`}
                                onClick={() => setRecapView('MEMBER')}
                            >
                                <Users size={14} /> Per Anggota ({recapRows.length})
                            </button>
                            <button
                                type="button"
                                className={`${styles.recapSubTab} ${recapView === 'DATE' ? styles.recapSubTabActive : ''}`}
                                onClick={() => setRecapView('DATE')}
                            >
                                <CalendarDays size={14} /> Per Tanggal ({dateRecapRows.length})
                            </button>
                        </div>

                        {/* VIEW 1: PER MEMBER */}
                        {recapView === 'MEMBER' && (
                            <>
                                {/* Mobile Recap Cards */}
                                <div className={styles.mobileCards}>
                                    {recapRows.length === 0 ? (
                                        <div className={styles.emptyState}>Tidak ada anggota yang sesuai filter.</div>
                                    ) : (
                                        recapRows.map((row) => (
                                            <div key={`recap-card-${row.member.id}`} className={styles.mobileRecordCard}>
                                                <div className={styles.mobileRecordTop}>
                                                    <div>
                                                        <div className={styles.itemName}>
                                                            {row.member.name}
                                                            {row.streakDays > 0 && (
                                                                <span style={{ marginLeft: '0.4rem', fontSize: '0.72rem', color: '#ea580c', fontWeight: 700 }}>
                                                                    🔥 {row.streakDays}h
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className={styles.itemMeta}>{row.member.division} • Total Jam: {formatDurationMinutes(row.totalWorkMinutes)}</div>
                                                    </div>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                                                        <strong style={{ fontSize: '0.95rem', color: row.attendancePct >= 80 ? 'var(--color-success)' : row.attendancePct >= 50 ? '#d97706' : 'var(--color-danger)' }}>
                                                            {row.attendancePct}%
                                                        </strong>
                                                        <button
                                                            type="button"
                                                            className={styles.miniBtn}
                                                            onClick={() => setReportMember(row.member)}
                                                            title="Laporan Wali Murid"
                                                        >
                                                            <MessageCircle size={12} /> Wali
                                                        </button>
                                                    </div>
                                                </div>
                                                <div className={styles.filterPills}>
                                                    <span className={`${styles.statusBadge} ${styles.badgeHadir}`}>Hadir: {row.hadir}</span>
                                                    <span className={`${styles.statusBadge} ${styles.badgeTerlambat}`}>
                                                        Telat: {row.terlambat} {row.totalLateMinutes > 0 ? `(${row.totalLateMinutes}m)` : ''}
                                                    </span>
                                                    <span className={`${styles.statusBadge} ${styles.badgeIzin}`}>Izin: {row.izin}</span>
                                                    <span className={`${styles.statusBadge} ${styles.badgeSakit}`}>Sakit: {row.sakit}</span>
                                                    <span className={`${styles.statusBadge} ${styles.badgeAlpa}`}>Alpa: {row.alpa}</span>
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>

                                {/* Desktop Recap Table */}
                                <div className={styles.desktopTableWrap}>
                                    <table className={styles.table}>
                                        <thead>
                                            <tr>
                                                <th>Anggota</th>
                                                <th>Divisi</th>
                                                <th>Hadir</th>
                                                <th>Terlambat</th>
                                                <th>Izin</th>
                                                <th>Sakit</th>
                                                <th>Alpa</th>
                                                <th>Total Jam</th>
                                                <th>Kehadiran</th>
                                                <th>Laporan</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {recapRows.length === 0 ? (
                                                <tr>
                                                    <td colSpan={10} className={styles.emptyState}>Tidak ada anggota yang sesuai filter.</td>
                                                </tr>
                                            ) : (
                                                recapRows.map((row) => {
                                                    const barColor =
                                                        row.attendancePct >= 80
                                                            ? 'var(--color-success)'
                                                            : row.attendancePct >= 50
                                                              ? '#f59e0b'
                                                              : 'var(--color-danger)';
                                                    return (
                                                        <tr key={`recap-row-${row.member.id}`}>
                                                            <td>
                                                                <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                                                                    <span>{row.member.name}</span>
                                                                    {row.streakDays > 0 && (
                                                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.18rem', fontSize: '0.7rem', padding: '0.1rem 0.42rem', borderRadius: '999px', background: '#fff7ed', color: '#ea580c', fontWeight: 700 }}>
                                                                            <Flame size={11} /> {row.streakDays}h
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <div className={styles.itemMeta}>{row.member.id}</div>
                                                            </td>
                                                            <td>{row.member.division}</td>
                                                            <td style={{ fontWeight: 700, color: 'var(--color-success)' }}>{row.hadir}</td>
                                                            <td>
                                                                <span style={{ fontWeight: 700, color: row.terlambat > 0 ? '#d97706' : 'inherit' }}>
                                                                    {row.terlambat}
                                                                </span>
                                                                {row.totalLateMinutes > 0 && (
                                                                    <div className={styles.itemMeta}>{row.totalLateMinutes} mnt</div>
                                                                )}
                                                            </td>
                                                            <td>{row.izin}</td>
                                                            <td>{row.sakit}</td>
                                                            <td style={{ color: row.alpa > 0 ? 'var(--color-danger)' : 'inherit', fontWeight: row.alpa > 0 ? 700 : 400 }}>{row.alpa}</td>
                                                            <td>{formatDurationMinutes(row.totalWorkMinutes)}</td>
                                                            <td>
                                                                <div className={styles.progressWrap}>
                                                                    <div className={styles.progressBar}>
                                                                        <div
                                                                            className={styles.progressFill}
                                                                            style={{ width: `${row.attendancePct}%`, background: barColor }}
                                                                        />
                                                                    </div>
                                                                    <strong style={{ fontSize: '0.8rem' }}>{row.attendancePct}%</strong>
                                                                </div>
                                                            </td>
                                                            <td>
                                                                <button
                                                                    type="button"
                                                                    className={styles.miniBtn}
                                                                    onClick={() => setReportMember(row.member)}
                                                                >
                                                                    <MessageCircle size={12} /> WA Wali
                                                                </button>
                                                            </td>
                                                        </tr>
                                                    );
                                                })
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </>
                        )}

                        {/* VIEW 2: PER DIVISION */}
                        {recapView === 'DIVISION' && (
                            <>
                                <div className={styles.mobileCards}>
                                    {divisionRecapRows.length === 0 ? (
                                        <div className={styles.emptyState}>Belum ada data divisi.</div>
                                    ) : (
                                        divisionRecapRows.map((d) => (
                                            <div key={`div-card-${d.division}`} className={styles.mobileRecordCard}>
                                                <div className={styles.mobileRecordTop}>
                                                    <div>
                                                        <div className={styles.itemName}>{d.division}</div>
                                                        <div className={styles.itemMeta}>{d.memberCount} anggota • Tepat waktu: {d.onTimePct}% • Total Jam: {formatDurationMinutes(d.totalWorkMinutes)}</div>
                                                    </div>
                                                    <strong style={{ fontSize: '0.95rem', color: d.attendancePct >= 80 ? 'var(--color-success)' : d.attendancePct >= 50 ? '#d97706' : 'var(--color-danger)' }}>
                                                        {d.attendancePct}%
                                                    </strong>
                                                </div>
                                                <div className={styles.filterPills}>
                                                    <span className={`${styles.statusBadge} ${styles.badgeHadir}`}>Hadir: {d.hadir}</span>
                                                    <span className={`${styles.statusBadge} ${styles.badgeTerlambat}`}>Telat: {d.terlambat}</span>
                                                    <span className={`${styles.statusBadge} ${styles.badgeIzin}`}>Izin: {d.izin}</span>
                                                    <span className={`${styles.statusBadge} ${styles.badgeSakit}`}>Sakit: {d.sakit}</span>
                                                    <span className={`${styles.statusBadge} ${styles.badgeAlpa}`}>Alpa: {d.alpa}</span>
                                                </div>
                                                <div className={styles.progressBar}>
                                                    <div
                                                        className={styles.progressFill}
                                                        style={{
                                                            width: `${d.attendancePct}%`,
                                                            background:
                                                                d.attendancePct >= 80
                                                                    ? 'var(--color-success)'
                                                                    : d.attendancePct >= 50
                                                                      ? '#f59e0b'
                                                                      : 'var(--color-danger)',
                                                        }}
                                                    />
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>

                                <div className={styles.desktopTableWrap}>
                                    <table className={styles.table}>
                                        <thead>
                                            <tr>
                                                <th>Divisi</th>
                                                <th>Anggota</th>
                                                <th>Hadir</th>
                                                <th>Terlambat</th>
                                                <th>Izin</th>
                                                <th>Sakit</th>
                                                <th>Alpa</th>
                                                <th>Total Jam</th>
                                                <th>Tepat Waktu</th>
                                                <th>Kehadiran Divisi</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {divisionRecapRows.length === 0 ? (
                                                <tr>
                                                    <td colSpan={10} className={styles.emptyState}>Belum ada data divisi.</td>
                                                </tr>
                                            ) : (
                                                divisionRecapRows.map((d) => {
                                                    const barColor =
                                                        d.attendancePct >= 80
                                                            ? 'var(--color-success)'
                                                            : d.attendancePct >= 50
                                                              ? '#f59e0b'
                                                              : 'var(--color-danger)';
                                                    return (
                                                        <tr key={`div-row-${d.division}`}>
                                                            <td style={{ fontWeight: 700 }}>{d.division}</td>
                                                            <td>{d.memberCount}</td>
                                                            <td style={{ fontWeight: 700, color: 'var(--color-success)' }}>{d.hadir}</td>
                                                            <td>
                                                                <span style={{ fontWeight: 700, color: d.terlambat > 0 ? '#d97706' : 'inherit' }}>
                                                                    {d.terlambat}
                                                                </span>
                                                                {d.totalLateMinutes > 0 && (
                                                                    <div className={styles.itemMeta}>{d.totalLateMinutes} mnt</div>
                                                                )}
                                                            </td>
                                                            <td>{d.izin}</td>
                                                            <td>{d.sakit}</td>
                                                            <td style={{ color: d.alpa > 0 ? 'var(--color-danger)' : 'inherit', fontWeight: d.alpa > 0 ? 700 : 400 }}>{d.alpa}</td>
                                                            <td>{formatDurationMinutes(d.totalWorkMinutes)}</td>
                                                            <td>{d.onTimePct}%</td>
                                                            <td>
                                                                <div className={styles.progressWrap}>
                                                                    <div className={styles.progressBar}>
                                                                        <div
                                                                            className={styles.progressFill}
                                                                            style={{ width: `${d.attendancePct}%`, background: barColor }}
                                                                        />
                                                                    </div>
                                                                    <strong style={{ fontSize: '0.8rem' }}>{d.attendancePct}%</strong>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    );
                                                })
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </>
                        )}

                        {/* VIEW 3: PER DATE */}
                        {recapView === 'DATE' && (
                            <>
                                <div className={styles.mobileCards}>
                                    {dateRecapRows.length === 0 ? (
                                        <div className={styles.emptyState}>Belum ada catatan presensi pada periode ini.</div>
                                    ) : (
                                        dateRecapRows.map((dr) => (
                                            <div key={`date-card-${dr.date}`} className={styles.mobileRecordCard}>
                                                <div className={styles.mobileRecordTop}>
                                                    <div>
                                                        <div className={styles.itemName}>{dr.date}</div>
                                                        <div className={styles.itemMeta}>{dr.hadir + dr.terlambat} dari {dr.totalMembers} anggota hadir</div>
                                                    </div>
                                                    <strong style={{ fontSize: '0.95rem', color: dr.attendancePct >= 80 ? 'var(--color-success)' : dr.attendancePct >= 50 ? '#d97706' : 'var(--color-danger)' }}>
                                                        {dr.attendancePct}%
                                                    </strong>
                                                </div>
                                                <div className={styles.filterPills}>
                                                    <span className={`${styles.statusBadge} ${styles.badgeHadir}`}>Hadir: {dr.hadir}</span>
                                                    <span className={`${styles.statusBadge} ${styles.badgeTerlambat}`}>Telat: {dr.terlambat}</span>
                                                    <span className={`${styles.statusBadge} ${styles.badgeIzin}`}>Izin: {dr.izin}</span>
                                                    <span className={`${styles.statusBadge} ${styles.badgeSakit}`}>Sakit: {dr.sakit}</span>
                                                    <span className={`${styles.statusBadge} ${styles.badgeAlpa}`}>Alpa: {dr.alpa}</span>
                                                    <span className={`${styles.statusBadge} ${styles.badgeBelum}`}>Belum: {dr.belum}</span>
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>

                                <div className={styles.desktopTableWrap}>
                                    <table className={styles.table}>
                                        <thead>
                                            <tr>
                                                <th>Tanggal</th>
                                                <th>Hadir</th>
                                                <th>Terlambat</th>
                                                <th>Izin</th>
                                                <th>Sakit</th>
                                                <th>Alpa</th>
                                                <th>Belum Tercatat</th>
                                                <th>Kehadiran</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {dateRecapRows.length === 0 ? (
                                                <tr>
                                                    <td colSpan={8} className={styles.emptyState}>Belum ada catatan presensi pada periode ini.</td>
                                                </tr>
                                            ) : (
                                                dateRecapRows.map((dr) => {
                                                    const barColor =
                                                        dr.attendancePct >= 80
                                                            ? 'var(--color-success)'
                                                            : dr.attendancePct >= 50
                                                              ? '#f59e0b'
                                                              : 'var(--color-danger)';
                                                    return (
                                                        <tr key={`date-row-${dr.date}`}>
                                                            <td style={{ fontWeight: 700 }}>{dr.date}</td>
                                                            <td style={{ fontWeight: 700, color: 'var(--color-success)' }}>{dr.hadir}</td>
                                                            <td style={{ fontWeight: 700, color: dr.terlambat > 0 ? '#d97706' : 'inherit' }}>{dr.terlambat}</td>
                                                            <td>{dr.izin}</td>
                                                            <td>{dr.sakit}</td>
                                                            <td style={{ color: dr.alpa > 0 ? 'var(--color-danger)' : 'inherit', fontWeight: dr.alpa > 0 ? 700 : 400 }}>{dr.alpa}</td>
                                                            <td>{dr.belum}</td>
                                                            <td>
                                                                <div className={styles.progressWrap}>
                                                                    <div className={styles.progressBar}>
                                                                        <div
                                                                            className={styles.progressFill}
                                                                            style={{ width: `${dr.attendancePct}%`, background: barColor }}
                                                                        />
                                                                    </div>
                                                                    <strong style={{ fontSize: '0.8rem' }}>{dr.attendancePct}%</strong>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    );
                                                })
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}

            {/* TAB 4: FACE ENROLLMENT & SCHEDULE SETTINGS */}
            {activeTab === 'SETTINGS' && (
                <div className={styles.settingsGrid}>
                    {/* Schedule & Points Settings */}
                    <div className={styles.card}>
                        <div className={styles.cardHeader}>
                            <h2 className={styles.cardTitle}>
                                <Settings size={17} color="var(--color-primary)" /> Jadwal &amp; Poin Otomatis
                            </h2>
                        </div>
                        <div className={styles.cardBody}>
                            <div className={styles.twoCol}>
                                <div className={styles.formField}>
                                    <label className={styles.fieldLabel}>Jam Batas Masuk</label>
                                    <input
                                        type="time"
                                        className={styles.inputControl}
                                        value={settingsDraft.checkInDeadline}
                                        disabled={!isAdmin}
                                        onChange={(e) => setSettingsDraft({ ...settingsDraft, checkInDeadline: e.target.value })}
                                    />
                                </div>
                                <div className={styles.formField}>
                                    <label className={styles.fieldLabel}>Toleransi Telat (menit)</label>
                                    <input
                                        type="number"
                                        min={0}
                                        className={styles.inputControl}
                                        value={settingsDraft.lateToleranceMinutes}
                                        disabled={!isAdmin}
                                        onChange={(e) => setSettingsDraft({ ...settingsDraft, lateToleranceMinutes: Number(e.target.value) })}
                                    />
                                </div>
                            </div>

                            <div className={styles.twoCol}>
                                <div className={styles.formField}>
                                    <label className={styles.fieldLabel}>Jam Mulai Pulang</label>
                                    <input
                                        type="time"
                                        className={styles.inputControl}
                                        value={settingsDraft.checkOutStart}
                                        disabled={!isAdmin}
                                        onChange={(e) => setSettingsDraft({ ...settingsDraft, checkOutStart: e.target.value })}
                                    />
                                </div>
                                <div className={styles.formField}>
                                    <label className={styles.fieldLabel}>Jeda Otomatis Masuk→Pulang (mnt)</label>
                                    <input
                                        type="number"
                                        min={1}
                                        className={styles.inputControl}
                                        value={settingsDraft.minCheckoutIntervalMinutes}
                                        disabled={!isAdmin}
                                        onChange={(e) => setSettingsDraft({ ...settingsDraft, minCheckoutIntervalMinutes: Number(e.target.value) })}
                                    />
                                </div>
                            </div>

                            <div className={styles.formField}>
                                <label className={styles.fieldLabel}>Poin Otomatis: Hadir Tepat Waktu (Opsional)</label>
                                <select
                                    className={styles.selectControl}
                                    value={settingsDraft.onTimeRuleId || ''}
                                    disabled={!isAdmin}
                                    onChange={(e) => setSettingsDraft({ ...settingsDraft, onTimeRuleId: e.target.value || undefined })}
                                >
                                    <option value="">-- Tidak ada poin otomatis --</option>
                                    {rules.map((r) => (
                                        <option key={r.id} value={r.id}>
                                            {r.description} ({r.points > 0 ? `+${r.points}` : r.points} pts)
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className={styles.formField}>
                                <label className={styles.fieldLabel}>Poin Otomatis: Terlambat (Opsional)</label>
                                <select
                                    className={styles.selectControl}
                                    value={settingsDraft.lateRuleId || ''}
                                    disabled={!isAdmin}
                                    onChange={(e) => setSettingsDraft({ ...settingsDraft, lateRuleId: e.target.value || undefined })}
                                >
                                    <option value="">-- Tidak ada penalti poin otomatis --</option>
                                    {rules.map((r) => (
                                        <option key={r.id} value={r.id}>
                                            {r.description} ({r.points > 0 ? `+${r.points}` : r.points} pts)
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className={styles.formField}>
                                <label className={styles.fieldLabel}>Poin Otomatis: Absen Pulang (Opsional)</label>
                                <select
                                    className={styles.selectControl}
                                    value={settingsDraft.checkOutRuleId || ''}
                                    disabled={!isAdmin}
                                    onChange={(e) => setSettingsDraft({ ...settingsDraft, checkOutRuleId: e.target.value || undefined })}
                                >
                                    <option value="">-- Tidak ada poin otomatis --</option>
                                    {rules.map((r) => (
                                        <option key={r.id} value={r.id}>
                                            {r.description} ({r.points > 0 ? `+${r.points}` : r.points} pts)
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className={styles.twoCol}>
                                <div className={styles.formField}>
                                    <label className={styles.fieldLabel}>Target Streak Tepat Waktu (Hari)</label>
                                    <input
                                        type="number"
                                        min={1}
                                        className={styles.inputControl}
                                        value={settingsDraft.streakMilestoneDays ?? 5}
                                        disabled={!isAdmin}
                                        onChange={(e) => setSettingsDraft({ ...settingsDraft, streakMilestoneDays: Number(e.target.value) })}
                                    />
                                </div>
                                <div className={styles.formField}>
                                    <label className={styles.fieldLabel}>Bonus Poin Streak (Opsional)</label>
                                    <select
                                        className={styles.selectControl}
                                        value={settingsDraft.streakRewardRuleId || ''}
                                        disabled={!isAdmin}
                                        onChange={(e) => setSettingsDraft({ ...settingsDraft, streakRewardRuleId: e.target.value || undefined })}
                                    >
                                        <option value="">-- Hanya lencana streak --</option>
                                        {rules.filter((r) => r.type === 'ACHIEVEMENT').map((r) => (
                                            <option key={r.id} value={r.id}>
                                                {r.description} (+{r.points} pts)
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            <div className={styles.formField}>
                                <label className={styles.fieldLabel}>Hari Libur / Tanggal Dikecualikan dari Rekap</label>
                                {isAdmin && (
                                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                                        <input
                                            type="date"
                                            className={styles.inputControl}
                                            value={holidayInput}
                                            onChange={(e) => setHolidayInput(e.target.value)}
                                            style={{ flex: 1, minWidth: '160px' }}
                                        />
                                        <Button
                                            variant="secondary"
                                            onClick={() => {
                                                if (!holidayInput) return;
                                                const current = settingsDraft.holidays || [];
                                                if (!current.includes(holidayInput)) {
                                                    setSettingsDraft({
                                                        ...settingsDraft,
                                                        holidays: [...current, holidayInput].sort(),
                                                    });
                                                }
                                                setHolidayInput('');
                                            }}
                                        >
                                            Tambah Libur
                                        </Button>
                                    </div>
                                )}
                                <div className={styles.filterPills} style={{ marginTop: '0.4rem' }}>
                                    {(settingsDraft.holidays || []).length === 0 ? (
                                        <span className={styles.itemMeta}>Belum ada tanggal libur diatur.</span>
                                    ) : (
                                        (settingsDraft.holidays || []).map((d) => (
                                            <span key={d} className={styles.filterPill} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                                {d}
                                                {isAdmin && (
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setSettingsDraft({
                                                                ...settingsDraft,
                                                                holidays: (settingsDraft.holidays || []).filter((x) => x !== d),
                                                            })
                                                        }
                                                        style={{
                                                            background: 'none',
                                                            border: 'none',
                                                            color: 'var(--color-danger)',
                                                            cursor: 'pointer',
                                                            fontWeight: 700,
                                                            padding: 0,
                                                            lineHeight: 1,
                                                        }}
                                                        aria-label={`Hapus ${d}`}
                                                    >
                                                        ×
                                                    </button>
                                                )}
                                            </span>
                                        ))
                                    )}
                                </div>
                            </div>

                            {isAdmin ? (
                                <Button variant="primary" onClick={handleSaveSettings}>
                                    <Save size={16} /> Simpan Pengaturan Jadwal
                                </Button>
                            ) : (
                                <div className={styles.fieldHint}>
                                    Hanya Admin yang dapat mengubah jadwal dan integrasi poin.
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Face Enrollment Directory */}
                    <div className={styles.card}>
                        <div className={styles.cardHeader}>
                            <h2 className={styles.cardTitle}>
                                <Users size={17} color="var(--color-primary)" /> Data Wajah ({enrolledMembers.length}/{members.length})
                            </h2>
                        </div>
                        <div className={styles.cardBody}>
                            <input
                                type="text"
                                className={styles.inputControl}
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
                                {filteredFaceMembers.length === 0 ? (
                                    <div className={styles.emptyState}>Anggota tidak ditemukan.</div>
                                ) : (
                                    filteredFaceMembers.map((m) => {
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
                                                {isAdmin ? (
                                                    <Button
                                                        variant={hasFace ? 'secondary' : 'primary'}
                                                        onClick={() => setFaceEnrollMember(m)}
                                                    >
                                                        <ScanFace size={15} /> {hasFace ? 'Ubah' : 'Daftar'}
                                                    </Button>
                                                ) : (
                                                    <span className={`${styles.statusBadge} ${hasFace ? styles.badgeHadir : styles.badgeBelum}`}>
                                                        {hasFace ? 'Terdaftar' : 'Belum'}
                                                    </span>
                                                )}
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Manual Edit / Input Attendance Modal */}
            <Modal
                isOpen={!!editingMember}
                onClose={() => setEditingMember(null)}
                title={editingMember ? `Presensi ${editingMember.name} (${dailyDate})` : 'Edit Presensi'}
                footer={
                    editingMember && (
                        <>
                            {isAdmin && attendanceRecords.some((r) => r.id === `ATT__${editingMember.id}__${dailyDate}`) && (
                                <Button
                                    variant="ghost"
                                    style={{ color: 'var(--color-danger)', marginRight: 'auto' }}
                                    onClick={() =>
                                        handleDeleteDailyRecord(
                                            `ATT__${editingMember.id}__${dailyDate}`,
                                            editingMember.name
                                        )
                                    }
                                >
                                    <Trash2 size={15} /> Hapus
                                </Button>
                            )}
                            <Button variant="secondary" onClick={() => setEditingMember(null)}>
                                {t.common.cancel}
                            </Button>
                            {isAdmin && (
                                <Button variant="primary" onClick={handleSaveManualEdit}>
                                    <Save size={15} /> {t.common.save}
                                </Button>
                            )}
                        </>
                    )
                }
            >
                <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    <div className={styles.formField}>
                        <label className={styles.fieldLabel}>Status Kehadiran</label>
                        <select
                            className={styles.selectControl}
                            value={editForm.status}
                            onChange={(e) => setEditForm({ ...editForm, status: e.target.value as AttendanceStatus })}
                        >
                            <option value="HADIR">Hadir (Tepat Waktu)</option>
                            <option value="TERLAMBAT">Terlambat</option>
                            <option value="IZIN">Izin</option>
                            <option value="SAKIT">Sakit</option>
                            <option value="ALPA">Alpa (Tanpa Keterangan)</option>
                        </select>
                    </div>

                    {(editForm.status === 'HADIR' || editForm.status === 'TERLAMBAT') && (
                        <div className={styles.twoCol}>
                            <div className={styles.formField}>
                                <label className={styles.fieldLabel}>Jam Masuk</label>
                                <input
                                    type="time"
                                    className={styles.inputControl}
                                    value={editForm.checkInTime}
                                    onChange={(e) => setEditForm({ ...editForm, checkInTime: e.target.value })}
                                />
                            </div>
                            <div className={styles.formField}>
                                <label className={styles.fieldLabel}>Jam Pulang (Opsional)</label>
                                <input
                                    type="time"
                                    className={styles.inputControl}
                                    value={editForm.checkOutTime}
                                    onChange={(e) => setEditForm({ ...editForm, checkOutTime: e.target.value })}
                                />
                            </div>
                        </div>
                    )}

                    <div className={styles.formField}>
                        <label className={styles.fieldLabel}>Catatan / Keterangan</label>
                        <input
                            type="text"
                            className={styles.inputControl}
                            placeholder="Contoh: Izin acara keluarga / Surat dokter..."
                            value={editForm.note}
                            onChange={(e) => setEditForm({ ...editForm, note: e.target.value })}
                        />
                    </div>
                </div>
            </Modal>

            <FaceEnrollModal
                isOpen={!!faceEnrollMember}
                member={faceEnrollMember}
                existingMembers={members}
                onClose={() => setFaceEnrollMember(null)}
                onSave={handleSaveFaceDescriptor}
            />

            <Modal isOpen={!!zoomImage} onClose={() => setZoomImage(null)} title="Bukti Foto Presensi">
                <div style={{ padding: '1rem', display: 'flex', justifyContent: 'center' }}>
                    <img
                        src={zoomImage || ''}
                        alt="Bukti presensi"
                        style={{ maxWidth: '100%', borderRadius: '8px' }}
                    />
                </div>
            </Modal>

            <ParentReportModal
                isOpen={!!reportMember}
                onClose={() => setReportMember(null)}
                member={reportMember}
            />
        </div>
    );
}
