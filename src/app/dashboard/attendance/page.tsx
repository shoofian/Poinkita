'use client';

import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useStore } from '@/lib/context/StoreContext';
import { useLanguage } from '@/lib/context/LanguageContext';
import { useDialog } from '@/components/ui/ConfirmDialog';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { FaceEnrollModal } from '@/components/face/FaceEnrollModal';
import { AttendanceRecord, AttendanceSettings, AttendanceStatus, Member } from '@/lib/store';
import {
    loadFaceModels,
    detectAllFaces,
    matchFaceDescriptor,
    captureVideoFrame,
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
} from 'lucide-react';
import styles from './page.module.css';

type MainTab = 'SCAN' | 'DAILY' | 'RECAP' | 'SETTINGS';
type ScanMode = 'AUTO' | 'CHECK_IN' | 'CHECK_OUT';

interface ScanToast {
    type: 'success' | 'warning' | 'error';
    message: string;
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
        deleteAttendanceRecord,
        saveAttendanceSettings,
        generateId,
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
    const [recapDivision, setRecapDivision] = useState<string>('');
    const [recapSearch, setRecapSearch] = useState<string>('');

    // Face Enrollment & Settings state
    const [memberFilter, setMemberFilter] = useState('');
    const [faceStatusFilter, setFaceStatusFilter] = useState<'ALL' | 'UNENROLLED' | 'ENROLLED'>('ALL');
    const [faceEnrollMember, setFaceEnrollMember] = useState<Member | null>(null);
    const [zoomImage, setZoomImage] = useState<string | null>(null);
    const [settingsDraft, setSettingsDraft] = useState<AttendanceSettings>(attendanceSettings);

    useEffect(() => {
        setSettingsDraft(attendanceSettings);
    }, [attendanceSettings]);

    // Turn off camera when switching away from SCAN tab
    useEffect(() => {
        if (activeTab !== 'SCAN' && isCameraActive) {
            setIsCameraActive(false);
        }
    }, [activeTab, isCameraActive]);

    // Refs for live detection loop
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const scanTimerRef = useRef<number | null>(null);
    const toastTimerRef = useRef<number | null>(null);

    const cooldownMapRef = useRef<Map<string, number>>(new Map());
    const localWindowDoneRef = useRef<Map<string, { label: string; time: string }>>(new Map());

    const latestRef = useRef({
        members,
        rules,
        transactions,
        attendanceRecords,
        attendanceSettings,
        scanMode,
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
        (member: Member, confidence: number) => {
            const {
                attendanceRecords: currRecords,
                attendanceSettings: cfg,
                scanMode: mode,
                saveEvidence: shouldSaveEvidence,
                currentUser: currUser,
            } = latestRef.current;

            const nowMs = Date.now();
            const lastMs = cooldownMapRef.current.get(member.id) || 0;
            if (nowMs - lastMs < 5000) return;

            const now = new Date();
            const dateStr = getLocalDateStr(now);
            const recordId = `ATT__${member.id}__${dateStr}`;
            const existing = currRecords.find(
                (r) => r.id === recordId || (r.memberId === member.id && r.date === dateStr)
            );

            // Decide CHECK_IN vs CHECK_OUT
            let actionType: 'CHECK_IN' | 'CHECK_OUT';
            if (mode === 'CHECK_IN') {
                actionType = 'CHECK_IN';
            } else if (mode === 'CHECK_OUT') {
                actionType = 'CHECK_OUT';
            } else {
                // AUTO mode
                actionType = existing?.checkInTime ? 'CHECK_OUT' : 'CHECK_IN';
            }

            const evidencePhoto =
                shouldSaveEvidence && videoRef.current ? captureVideoFrame(videoRef.current, 480, 0.65) || undefined : undefined;

            if (actionType === 'CHECK_IN') {
                if (existing?.checkInTime) {
                    cooldownMapRef.current.set(member.id, nowMs);
                    setHudStatus({
                        tone: 'warning',
                        text: `${member.name} sudah absen masuk (${formatTimeHHMM(existing.checkInTime)})`,
                    });
                    showToast({
                        type: 'warning',
                        message: `${member.name} sudah tercatat masuk hari ini pukul ${formatTimeHHMM(existing.checkInTime)}.`,
                    });
                    return;
                }

                const deadline = parseDateAndHHMM(dateStr, cfg.checkInDeadline || '07:30');
                const diffMins = Math.floor((now.getTime() - deadline.getTime()) / 60000);
                const tolerance = Number(cfg.lateToleranceMinutes) || 0;
                const isLate = diffMins > tolerance;
                const status: AttendanceStatus = isLate ? 'TERLAMBAT' : 'HADIR';
                const lateMinutes = isLate ? diffMins : 0;

                upsertAttendanceRecord({
                    id: recordId,
                    memberId: member.id,
                    date: dateStr,
                    checkInTime: now.toISOString(),
                    checkOutTime: existing?.checkOutTime,
                    status,
                    lateMinutes,
                    earlyLeaveMinutes: existing?.earlyLeaveMinutes,
                    checkInEvidence: evidencePhoto,
                    checkOutEvidence: existing?.checkOutEvidence,
                    note: existing?.note,
                    recordedBy: currUser?.id,
                });

                applyOptionalPointRule(
                    member,
                    isLate ? cfg.lateRuleId : cfg.onTimeRuleId,
                    evidencePhoto
                );

                cooldownMapRef.current.set(member.id, nowMs);
                localWindowDoneRef.current.set(`${member.id}:${dateStr}:CHECK_IN`, {
                    label: 'Sudah Presensi Masuk',
                    time: formatTimeHHMM(now.toISOString()),
                });
                playSuccessBeep();

                const timeLabel = formatTimeHHMM(now.toISOString());
                const detailMsg = isLate
                    ? `Masuk Tercatat: ${member.name} (${timeLabel}) — Terlambat ${lateMinutes} menit`
                    : `Masuk Tepat Waktu: ${member.name} (${timeLabel}) • ${confidence}%`;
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

            // CHECK_OUT flow
            if (existing?.checkOutTime) {
                cooldownMapRef.current.set(member.id, nowMs);
                setHudStatus({
                    tone: 'warning',
                    text: `${member.name} sudah absen pulang (${formatTimeHHMM(existing.checkOutTime)})`,
                });
                showToast({
                    type: 'warning',
                    message: `${member.name} sudah tercatat pulang hari ini pukul ${formatTimeHHMM(existing.checkOutTime)}.`,
                });
                return;
            }

            if (mode === 'AUTO' && existing?.checkInTime) {
                const elapsedMins = Math.floor((now.getTime() - new Date(existing.checkInTime).getTime()) / 60000);
                const minInterval = Number(cfg.minCheckoutIntervalMinutes) || 0;
                if (elapsedMins < minInterval) {
                    cooldownMapRef.current.set(member.id, nowMs);
                    const waitLeft = minInterval - elapsedMins;
                    setHudStatus({
                        tone: 'warning',
                        text: `${member.name} baru masuk (${formatTimeHHMM(existing.checkInTime)})`,
                    });
                    showToast({
                        type: 'warning',
                        message: `${member.name} baru saja absen masuk. Tunggu ${waitLeft} menit lagi untuk mode Otomatis atau pilih mode "Pulang".`,
                    });
                    return;
                }
            }

            const checkOutStart = parseDateAndHHMM(dateStr, cfg.checkOutStart || '15:00');
            const earlyMins = Math.max(0, Math.floor((checkOutStart.getTime() - now.getTime()) / 60000));

            upsertAttendanceRecord({
                id: recordId,
                memberId: member.id,
                date: dateStr,
                checkInTime: existing?.checkInTime,
                checkOutTime: now.toISOString(),
                status: existing?.status || 'HADIR',
                lateMinutes: existing?.lateMinutes || 0,
                earlyLeaveMinutes: earlyMins,
                checkInEvidence: existing?.checkInEvidence,
                checkOutEvidence: evidencePhoto,
                note: existing?.note,
                recordedBy: currUser?.id,
            });

            applyOptionalPointRule(member, cfg.checkOutRuleId, evidencePhoto);

            cooldownMapRef.current.set(member.id, nowMs);
            localWindowDoneRef.current.set(`${member.id}:${dateStr}:CHECK_OUT`, {
                label: 'Sudah Presensi Pulang',
                time: formatTimeHHMM(now.toISOString()),
            });
            playSuccessBeep();

            const durationMins = getDurationMinutes(existing?.checkInTime, now.toISOString());
            const timeLabel = formatTimeHHMM(now.toISOString());
            const outMsg = durationMins > 0
                ? `Pulang Tercatat: ${member.name} (${timeLabel}) — Durasi ${formatDurationMinutes(durationMins)}`
                : `Pulang Tercatat: ${member.name} (${timeLabel})`;

            setHudStatus({ tone: 'success', text: outMsg });
            showToast({ type: 'success', message: outMsg });
        },
        [upsertAttendanceRecord, applyOptionalPointRule, showToast]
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
                            // processFaceMatch already sets detailed toast & HUD; for multi-face add count summary if >1
                            if (detections.length > 1) {
                                setHudStatus({
                                    tone: 'success',
                                    text: `${detections.length} wajah: ${newlyRecordedCount} dicatat${alreadyDoneCount > 0 ? `, ${alreadyDoneCount} sudah presensi` : ''}`,
                                });
                            }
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
                scanTimerRef.current = window.setTimeout(scanTick, 240);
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

    // Recap calculation
    const recapPeriodRecords = useMemo(() => {
        return attendanceRecords.filter((r) => r.date >= recapStart && r.date <= recapEnd);
    }, [attendanceRecords, recapStart, recapEnd]);

    const activeDatesCount = useMemo(() => {
        const uniqueDates = new Set(recapPeriodRecords.map((r) => r.date));
        return Math.max(1, uniqueDates.size);
    }, [recapPeriodRecords]);

    const recapRows = useMemo(() => {
        const q = recapSearch.trim().toLowerCase();
        return members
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
                };
            });
    }, [members, recapPeriodRecords, recapDivision, recapSearch, activeDatesCount]);

    const handleQuickSetStatus = (member: Member, status: AttendanceStatus) => {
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
        if (!editingMember) return;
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

        const wb = XLSX.utils.book_new();
        const wsSummary = XLSX.utils.json_to_sheet(summarySheetData);
        const wsDetail = XLSX.utils.json_to_sheet(
            detailSheetData.length > 0
                ? detailSheetData
                : [{ Info: 'Tidak ada log presensi pada rentang tanggal yang dipilih.' }]
        );

        XLSX.utils.book_append_sheet(wb, wsSummary, 'Ringkasan Anggota');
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
        });
        alert({
            title: t.common.success,
            message: 'Pengaturan jadwal presensi berhasil disimpan.',
            variant: 'success',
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
                        <strong>Belum ada wajah anggota yang terdaftar.</strong> Daftarkan wajah anggota di tab{' '}
                        <em>Wajah &amp; Pengaturan</em> agar kamera dapat mengenali anggota.
                    </span>
                    <Button variant="secondary" onClick={() => setActiveTab('SETTINGS')}>
                        <Users size={15} /> Daftar Wajah Sekarang
                    </Button>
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
                    <div className={styles.card}>
                        <div className={styles.cardHeader}>
                            <h2 className={styles.cardTitle}>
                                <Camera size={18} color="var(--color-primary)" /> Kiosk Kamera Masuk / Pulang
                            </h2>
                            <div className={styles.cameraActions}>
                                <Button
                                    variant="secondary"
                                    onClick={() => setIsKioskMode((v) => !v)}
                                    title={isKioskMode ? 'Tampilan Normal' : 'Perluas Kiosk'}
                                >
                                    {isKioskMode ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                                    {isKioskMode ? 'Normal' : 'Kiosk'}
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
                                    className={`${styles.toggleChip} ${saveEvidence ? styles.toggleChipActive : ''}`}
                                    onClick={() => setSaveEvidence((v) => !v)}
                                >
                                    <ShieldCheck size={14} /> Foto Bukti: {saveEvidence ? 'Simpan' : 'Tidak'}
                                </button>
                            </div>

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
                        <div className={styles.filtersBar}>
                            <input
                                type="date"
                                className={styles.inputControl}
                                value={dailyDate}
                                onChange={(e) => setDailyDate(e.target.value)}
                            />
                            <input
                                type="text"
                                className={styles.inputControl}
                                placeholder="Cari nama / ID..."
                                value={dailySearch}
                                onChange={(e) => setDailySearch(e.target.value)}
                                style={{ flex: 1, minWidth: '160px' }}
                            />
                            <select
                                className={styles.selectControl}
                                value={dailyDivision}
                                onChange={(e) => setDailyDivision(e.target.value)}
                            >
                                <option value="">Semua Divisi</option>
                                {divisions.map((div) => (
                                    <option key={div} value={div}>{div}</option>
                                ))}
                            </select>
                            <select
                                className={styles.selectControl}
                                value={dailyStatusFilter}
                                onChange={(e) => setDailyStatusFilter(e.target.value)}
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

                        {/* Mobile Cards */}
                        <div className={styles.mobileCards}>
                            {dailyRows.length === 0 ? (
                                <div className={styles.emptyState}>Tidak ada anggota yang sesuai filter.</div>
                            ) : (
                                dailyRows.map(({ member, record }) => {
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
                                                {!record && (
                                                    <>
                                                        <button type="button" className={styles.miniBtn} onClick={() => handleQuickSetStatus(member, 'HADIR')}>Hadir</button>
                                                        <button type="button" className={styles.miniBtn} onClick={() => handleQuickSetStatus(member, 'IZIN')}>Izin</button>
                                                        <button type="button" className={styles.miniBtn} onClick={() => handleQuickSetStatus(member, 'SAKIT')}>Sakit</button>
                                                        <button type="button" className={styles.miniBtn} onClick={() => handleQuickSetStatus(member, 'ALPA')}>Alpa</button>
                                                    </>
                                                )}
                                                <button type="button" className={styles.miniBtn} onClick={() => openEditModal(member, record)}>
                                                    <Edit3 size={12} /> {record ? 'Ubah / Pulang' : 'Input Manual'}
                                                </button>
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
                                    {dailyRows.length === 0 ? (
                                        <tr>
                                            <td colSpan={8} className={styles.emptyState}>
                                                Tidak ada anggota yang sesuai filter.
                                            </td>
                                        </tr>
                                    ) : (
                                        dailyRows.map(({ member, record }) => {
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
                                                                <img
                                                                    src={thumb}
                                                                    alt="Bukti"
                                                                    className={styles.thumb}
                                                                    style={{ width: '30px', height: '30px' }}
                                                                    onClick={() => setZoomImage(thumb)}
                                                                />
                                                            )}
                                                            <span className={styles.itemMeta}>{record?.note || '—'}</span>
                                                        </div>
                                                    </td>
                                                    <td>
                                                        <div className={styles.quickActionStrip}>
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
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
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
                        <div className={styles.filtersBar}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                <input
                                    type="date"
                                    className={styles.inputControl}
                                    value={recapStart}
                                    onChange={(e) => setRecapStart(e.target.value)}
                                />
                                <span className={styles.itemMeta}>s/d</span>
                                <input
                                    type="date"
                                    className={styles.inputControl}
                                    value={recapEnd}
                                    onChange={(e) => setRecapEnd(e.target.value)}
                                />
                            </div>
                            <div className={styles.filterPills}>
                                <button
                                    type="button"
                                    className={styles.filterPill}
                                    onClick={() => { setRecapStart(todayDate); setRecapEnd(todayDate); }}
                                >
                                    Hari Ini
                                </button>
                                <button
                                    type="button"
                                    className={styles.filterPill}
                                    onClick={() => {
                                        const d = new Date();
                                        d.setDate(d.getDate() - 6);
                                        setRecapStart(getLocalDateStr(d));
                                        setRecapEnd(todayDate);
                                    }}
                                >
                                    7 Hari
                                </button>
                                <button
                                    type="button"
                                    className={styles.filterPill}
                                    onClick={() => { setRecapStart(getMonthStartStr()); setRecapEnd(todayDate); }}
                                >
                                    Bulan Ini
                                </button>
                            </div>
                            <input
                                type="text"
                                className={styles.inputControl}
                                placeholder="Cari nama / ID..."
                                value={recapSearch}
                                onChange={(e) => setRecapSearch(e.target.value)}
                                style={{ flex: 1, minWidth: '150px' }}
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
                        </div>

                        <div className={styles.itemMeta}>
                            Periode <strong>{recapStart}</strong> s/d <strong>{recapEnd}</strong> • Hari presensi tercatat:{' '}
                            <strong>{recapPeriodRecords.length === 0 ? 0 : activeDatesCount} hari</strong>
                        </div>

                        {/* Mobile Recap Cards */}
                        <div className={styles.mobileCards}>
                            {recapRows.length === 0 ? (
                                <div className={styles.emptyState}>Tidak ada data anggota.</div>
                            ) : (
                                recapRows.map((row) => (
                                    <div key={`recap-card-${row.member.id}`} className={styles.mobileRecordCard}>
                                        <div className={styles.mobileRecordTop}>
                                            <div>
                                                <div className={styles.itemName}>{row.member.name}</div>
                                                <div className={styles.itemMeta}>{row.member.division} • Total Jam: {formatDurationMinutes(row.totalWorkMinutes)}</div>
                                            </div>
                                            <strong style={{ fontSize: '0.95rem', color: row.attendancePct >= 80 ? 'var(--color-success)' : row.attendancePct >= 50 ? '#d97706' : 'var(--color-danger)' }}>
                                                {row.attendancePct}%
                                            </strong>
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
                                    </tr>
                                </thead>
                                <tbody>
                                    {recapRows.length === 0 ? (
                                        <tr>
                                            <td colSpan={9} className={styles.emptyState}>Tidak ada data anggota.</td>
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
                                                        <div style={{ fontWeight: 700 }}>{row.member.name}</div>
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
                                                </tr>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>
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
                                                <Button
                                                    variant={hasFace ? 'secondary' : 'primary'}
                                                    onClick={() => setFaceEnrollMember(m)}
                                                >
                                                    <ScanFace size={15} /> {hasFace ? 'Ubah' : 'Daftar'}
                                                </Button>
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
                            {attendanceRecords.some((r) => r.id === `ATT__${editingMember.id}__${dailyDate}`) && (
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
                            <Button variant="primary" onClick={handleSaveManualEdit}>
                                <Save size={15} /> {t.common.save}
                            </Button>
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
        </div>
    );
}
