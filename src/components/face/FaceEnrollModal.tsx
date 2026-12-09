'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Member } from '@/lib/store';
import {
    averageDescriptors,
    detectSingleFace,
    evaluateFaceQuality,
    FaceQualityCheck,
    loadFaceModels,
    matchFaceDescriptor,
    sampleVideoBrightness,
} from '@/lib/faceRecognition';
import { Camera, RefreshCw, Upload, CheckCircle2, Trash2, Loader2, ScanFace } from 'lucide-react';
import styles from './FaceEnrollModal.module.css';

interface FaceEnrollModalProps {
    isOpen: boolean;
    member: Member | null;
    existingMembers?: Member[];
    onClose: () => void;
    onSave: (memberId: string, descriptor: number[] | undefined) => void;
}

export const FaceEnrollModal: React.FC<FaceEnrollModalProps> = ({
    isOpen,
    member,
    existingMembers = [],
    onClose,
    onSave,
}) => {
    const [mode, setMode] = useState<'CAMERA' | 'UPLOAD'>('CAMERA');
    const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
    const [isModelLoading, setIsModelLoading] = useState(false);
    const [isCameraReady, setIsCameraReady] = useState(false);
    const [faceDetected, setFaceDetected] = useState(false);
    const [detectedScore, setDetectedScore] = useState<number>(0);
    const [quality, setQuality] = useState<FaceQualityCheck>({
        lightingOk: true,
        distanceOk: false,
        clarityOk: false,
        hint: 'Arahkan wajah ke bingkai',
    });
    const [isCapturing, setIsCapturing] = useState(false);
    const [burstProgress, setBurstProgress] = useState<string>('');
    const [errorMsg, setErrorMsg] = useState<string | null>(null);

    // Upload mode states
    const [uploadedPreview, setUploadedPreview] = useState<string | null>(null);
    const [uploadedDescriptor, setUploadedDescriptor] = useState<number[] | null>(null);
    const [isProcessingUpload, setIsProcessingUpload] = useState(false);

    const videoRef = useRef<HTMLVideoElement | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const detectTimerRef = useRef<number | null>(null);

    const stopCamera = useCallback(() => {
        if (detectTimerRef.current !== null) {
            window.clearTimeout(detectTimerRef.current);
            detectTimerRef.current = null;
        }
        if (streamRef.current) {
            streamRef.current.getTracks().forEach((track) => track.stop());
            streamRef.current = null;
        }
        if (videoRef.current) {
            videoRef.current.srcObject = null;
        }
        setIsCameraReady(false);
        setFaceDetected(false);
    }, []);

    useEffect(() => {
        if (!isOpen) {
            stopCamera();
            setErrorMsg(null);
            setUploadedPreview(null);
            setUploadedDescriptor(null);
            return;
        }
        if (mode !== 'CAMERA') {
            stopCamera();
            return;
        }

        let cancelled = false;

        const startCameraAndModels = async () => {
            setErrorMsg(null);
            setIsModelLoading(true);
            try {
                await loadFaceModels();
                if (cancelled) return;
                setIsModelLoading(false);

                if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                    setErrorMsg('Browser tidak mendukung akses kamera atau halaman belum menggunakan HTTPS.');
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

                if (cancelled) {
                    stream.getTracks().forEach((t) => t.stop());
                    return;
                }

                streamRef.current = stream;
                if (videoRef.current) {
                    videoRef.current.srcObject = stream;
                    await videoRef.current.play();
                    setIsCameraReady(true);
                }
            } catch (err: unknown) {
                if (cancelled) return;
                setIsModelLoading(false);
                console.error('Face enroll camera error:', err);
                const errName = err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
                setErrorMsg(
                    errName === 'NotAllowedError'
                        ? 'Izin kamera ditolak. Harap izinkan akses kamera di pengaturan browser.'
                        : 'Gagal membuka kamera atau memuat model deteksi wajah.'
                );
            }
        };

        startCameraAndModels();

        return () => {
            cancelled = true;
            stopCamera();
        };
    }, [isOpen, mode, facingMode, stopCamera]);

    // Lightweight live face presence polling while camera is active
    useEffect(() => {
        if (!isOpen || mode !== 'CAMERA' || !isCameraReady) return;
        let cancelled = false;

        const pollFace = async () => {
            if (cancelled) return;
            if (videoRef.current && videoRef.current.readyState >= 2) {
                try {
                    const res = await detectSingleFace(videoRef.current, {
                        inputSize: 224,
                        scoreThreshold: 0.5,
                    });
                    if (!cancelled && videoRef.current) {
                        const brightness = sampleVideoBrightness(videoRef.current);
                        setFaceDetected(!!res);
                        setDetectedScore(res ? Math.round(res.score * 100) : 0);
                        setQuality(evaluateFaceQuality(res, videoRef.current.videoWidth || 640, brightness));
                    }
                } catch {
                    // ignore transient frame errors
                }
            }
            if (!cancelled) {
                detectTimerRef.current = window.setTimeout(pollFace, 350);
            }
        };

        detectTimerRef.current = window.setTimeout(pollFace, 250);

        return () => {
            cancelled = true;
            if (detectTimerRef.current !== null) {
                window.clearTimeout(detectTimerRef.current);
                detectTimerRef.current = null;
            }
        };
    }, [isOpen, mode, isCameraReady]);

    const findDuplicateMember = useCallback(
        (descriptor: number[]) => {
            if (!member) return null;
            const otherMembers = existingMembers.filter(
                (m) => m.id !== member.id && Array.isArray(m.faceDescriptor) && m.faceDescriptor.length === 128
            );
            return matchFaceDescriptor(descriptor, otherMembers, 0.5);
        },
        [existingMembers, member]
    );

    const handleCaptureAndSave = async () => {
        if (!member || !videoRef.current) return;
        setIsCapturing(true);
        setBurstProgress('Menyiapkan burst 1/4...');
        setErrorMsg(null);
        try {
            const samples: number[][] = [];
            const targetSamples = 4;
            for (let i = 0; i < 6 && samples.length < targetSamples; i++) {
                if (!videoRef.current) break;
                const result = await detectSingleFace(videoRef.current, {
                    inputSize: 320,
                    scoreThreshold: 0.5,
                });
                if (result) {
                    samples.push(result.descriptor);
                    setBurstProgress(`Sampel ${samples.length}/${targetSamples}...`);
                }
                if (samples.length < targetSamples) {
                    await new Promise((r) => window.setTimeout(r, 200));
                }
            }

            if (samples.length === 0) {
                setErrorMsg('Wajah belum terdeteksi jelas. Pastikan pencahayaan cukup dan wajah berada di dalam bingkai.');
                return;
            }

            const averagedDescriptor = samples.length === 1 ? samples[0] : averageDescriptors(samples);
            const duplicate = findDuplicateMember(averagedDescriptor);
            if (duplicate) {
                setErrorMsg(
                    `Wajah duplikat terdeteksi! Wajah ini cocok (${duplicate.confidence}%) dengan "${duplicate.member.name}" (${duplicate.member.id} • ${duplicate.member.division}). Gunakan wajah lain atau perbarui data anggota tersebut.`
                );
                return;
            }
            onSave(member.id, averagedDescriptor);
            stopCamera();
            onClose();
        } catch (err) {
            console.error(err);
            setErrorMsg('Gagal mengekstrak data wajah. Silakan coba lagi.');
        } finally {
            setIsCapturing(false);
            setBurstProgress('');
        }
    };

    const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setErrorMsg(null);
        setUploadedDescriptor(null);
        setIsProcessingUpload(true);

        try {
            await loadFaceModels();
            const dataUrl = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result as string);
                reader.onerror = reject;
                reader.readAsDataURL(file);
            });
            setUploadedPreview(dataUrl);

            const img = new Image();
            img.src = dataUrl;
            await new Promise<void>((resolve, reject) => {
                img.onload = () => resolve();
                img.onerror = () => reject(new Error('Image load error'));
            });

            const result = await detectSingleFace(img, {
                inputSize: 416,
                scoreThreshold: 0.45,
            });

            if (!result) {
                setErrorMsg('Wajah tidak ditemukan di foto ini. Gunakan foto menghadap depan dengan pencahayaan jelas.');
                return;
            }

            const duplicate = findDuplicateMember(result.descriptor);
            if (duplicate) {
                setErrorMsg(
                    `Wajah duplikat terdeteksi! Foto ini cocok (${duplicate.confidence}%) dengan "${duplicate.member.name}" (${duplicate.member.id} • ${duplicate.member.division}). Satu wajah tidak boleh didaftarkan ke lebih dari satu anggota.`
                );
                return;
            }

            setUploadedDescriptor(result.descriptor);
        } catch (err) {
            console.error(err);
            setErrorMsg('Gagal memproses foto wajah.');
        } finally {
            setIsProcessingUpload(false);
        }
    };

    const handleSaveUpload = () => {
        if (!member || !uploadedDescriptor) return;
        onSave(member.id, uploadedDescriptor);
        onClose();
    };

    const handleRemoveFace = () => {
        if (!member) return;
        onSave(member.id, undefined);
        stopCamera();
        onClose();
    };

    if (!member) return null;

    const isEnrolled = Array.isArray(member.faceDescriptor) && member.faceDescriptor.length === 128;

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title="Pendaftaran Wajah Anggota"
            maxWidth="820px"
        >
            <div className={styles.wrapper}>
                <div className={styles.memberBanner}>
                    <div>
                        <div className={styles.memberName}>{member.name}</div>
                        <div className={styles.memberMeta}>
                            {member.id} • {member.division}
                        </div>
                    </div>
                    <span className={`${styles.statusBadge} ${isEnrolled ? styles.statusEnrolled : styles.statusPending}`}>
                        {isEnrolled ? 'Wajah Terdaftar' : 'Belum Terdaftar'}
                    </span>
                </div>

                <div className={styles.modeTabs}>
                    <button
                        type="button"
                        className={`${styles.modeTab} ${mode === 'CAMERA' ? styles.modeTabActive : ''}`}
                        onClick={() => setMode('CAMERA')}
                    >
                        <Camera size={16} /> Kamera Langsung
                    </button>
                    <button
                        type="button"
                        className={`${styles.modeTab} ${mode === 'UPLOAD' ? styles.modeTabActive : ''}`}
                        onClick={() => setMode('UPLOAD')}
                    >
                        <Upload size={16} /> Unggah Foto
                    </button>
                </div>

                <div className={styles.mediaBox}>
                    {mode === 'CAMERA' ? (
                        <div className={styles.cameraStage}>
                            <video
                                ref={videoRef}
                                playsInline
                                muted
                                className={`${styles.video} ${facingMode === 'user' ? styles.videoMirrored : ''}`}
                            />

                            <div className={`${styles.guideFrame} ${faceDetected ? styles.guideFrameReady : ''}`} />

                            <div className={styles.cameraOverlayTop}>
                                <span className={`${styles.pillStatus} ${faceDetected ? styles.pillDetected : ''}`}>
                                    {faceDetected ? (
                                        <>
                                            <CheckCircle2 size={14} /> Wajah Terdeteksi ({detectedScore}%)
                                        </>
                                    ) : (
                                        <>
                                            <ScanFace size={14} /> Arahkan wajah ke bingkai
                                        </>
                                    )}
                                </span>
                                <button
                                    type="button"
                                    className={styles.switchCamBtn}
                                    onClick={() => setFacingMode((prev) => (prev === 'user' ? 'environment' : 'user'))}
                                    title="Ganti Kamera Depan/Belakang"
                                >
                                    <RefreshCw size={16} />
                                </button>
                            </div>

                            {(isModelLoading || !isCameraReady) && !errorMsg && (
                                <div className={styles.loadingCenter}>
                                    <Loader2 size={28} className="animate-spin" />
                                    <span>{isModelLoading ? 'Memuat model deteksi wajah...' : 'Menyiapkan kamera...'}</span>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div style={{ width: '100%' }}>
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept="image/*"
                                style={{ display: 'none' }}
                                onChange={handleUploadImage}
                            />
                            <div className={styles.uploadBox} onClick={() => fileInputRef.current?.click()}>
                                {uploadedPreview ? (
                                    <img src={uploadedPreview} alt="Preview wajah" className={styles.uploadPreview} />
                                ) : (
                                    <>
                                        <Upload size={28} color="var(--color-primary)" />
                                        <div style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--color-text-main)' }}>
                                            Pilih Foto Wajah Anggota
                                        </div>
                                        <div style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>
                                            Pastikan wajah menghadap depan, jelas, dan tidak tertutup masker/kacamata gelap.
                                        </div>
                                    </>
                                )}
                                {isProcessingUpload && (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--color-primary)', fontSize: '0.85rem' }}>
                                        <Loader2 size={16} className="animate-spin" /> Menganalisis wajah...
                                    </div>
                                )}
                                {uploadedDescriptor && !isProcessingUpload && (
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--color-success)', fontSize: '0.85rem', fontWeight: 600 }}>
                                        <CheckCircle2 size={16} /> Wajah berhasil diekstrak &amp; siap disimpan
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                <div className={styles.sideFooter}>
                    <div className={styles.desktopTips}>
                        <span className={styles.desktopTipsTitle}>Pemeriksaan Kualitas Real-Time (Burst 4-Frame)</span>
                        {mode === 'CAMERA' ? (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginTop: '0.15rem' }}>
                                <span style={{ fontSize: '0.74rem', padding: '0.2rem 0.5rem', borderRadius: '999px', background: quality.lightingOk ? 'var(--color-success-light)' : 'var(--color-danger-light)', color: quality.lightingOk ? 'var(--color-success)' : 'var(--color-danger)', fontWeight: 600 }}>
                                    {quality.lightingOk ? '✓ Cahaya' : '✗ Cahaya'}
                                </span>
                                <span style={{ fontSize: '0.74rem', padding: '0.2rem 0.5rem', borderRadius: '999px', background: quality.distanceOk ? 'var(--color-success-light)' : 'var(--color-bg-hover)', color: quality.distanceOk ? 'var(--color-success)' : 'var(--color-text-muted)', fontWeight: 600 }}>
                                    {quality.distanceOk ? '✓ Jarak' : '• Dekatkan'}
                                </span>
                                <span style={{ fontSize: '0.74rem', padding: '0.2rem 0.5rem', borderRadius: '999px', background: quality.clarityOk ? 'var(--color-success-light)' : 'var(--color-bg-hover)', color: quality.clarityOk ? 'var(--color-success)' : 'var(--color-text-muted)', fontWeight: 600 }}>
                                    {quality.clarityOk ? '✓ Fokus' : '• Tahan'}
                                </span>
                                <span style={{ fontSize: '0.74rem', color: 'var(--color-text-muted)', width: '100%', marginTop: '0.15rem' }}>
                                    {burstProgress || quality.hint}
                                </span>
                            </div>
                        ) : (
                            <>
                                <span>• Pastikan hanya ada satu wajah menghadap depan.</span>
                                <span>• Pencahayaan merata tanpa bayangan gelap atau silau.</span>
                                <span>• Sistem otomatis menolak jika wajah sudah terdaftar di anggota lain.</span>
                            </>
                        )}
                    </div>

                    {errorMsg && <div className={styles.errorBanner}>{errorMsg}</div>}

                    <div className={styles.actionsRow}>
                        {isEnrolled && (
                            <Button variant="ghost" onClick={handleRemoveFace} style={{ color: 'var(--color-danger)' }}>
                                <Trash2 size={16} /> Hapus
                            </Button>
                        )}
                        <div className={styles.rightActions}>
                            <Button variant="secondary" onClick={onClose}>
                                Batal
                            </Button>
                            {mode === 'CAMERA' ? (
                                <Button
                                    variant="primary"
                                    onClick={handleCaptureAndSave}
                                    disabled={!isCameraReady || isCapturing}
                                    isLoading={isCapturing}
                                >
                                    <ScanFace size={16} /> {burstProgress || (isEnrolled ? 'Perbarui (4x Burst)' : 'Simpan Wajah (4x Burst)')}
                                </Button>
                            ) : (
                                <Button
                                    variant="primary"
                                    onClick={handleSaveUpload}
                                    disabled={!uploadedDescriptor || isProcessingUpload}
                                >
                                    <CheckCircle2 size={16} /> Simpan Wajah
                                </Button>
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </Modal>
    );
};
