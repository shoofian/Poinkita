'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Modal } from './Modal';
import { Button } from './Button';
import { Loader2, QrCode } from 'lucide-react';

interface QrScannerModalProps {
    isOpen: boolean;
    onClose: () => void;
    onScanSuccess: (decodedText: string) => void;
    title?: string;
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
    isOpen,
    onClose,
    onScanSuccess,
    title = 'Scan QR Kartu Anggota',
}) => {
    const rawId = useId();
    const containerId = `qr-reader-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const [statusMsg, setStatusMsg] = useState('Menyiapkan kamera...');
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const onScanRef = useRef(onScanSuccess);
    const onCloseRef = useRef(onClose);

    useEffect(() => {
        onScanRef.current = onScanSuccess;
        onCloseRef.current = onClose;
    }, [onScanSuccess, onClose]);

    useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;
        let html5Qr: import('html5-qrcode').Html5Qrcode | null = null;

        const startScanner = async () => {
            const resetTimer = window.setTimeout(() => {
                setErrorMsg(null);
                setStatusMsg('Menyiapkan kamera...');
            }, 0);

            try {
                const { Html5Qrcode } = await import('html5-qrcode');
                if (cancelled) return;
                window.clearTimeout(resetTimer);

                // Wait one tick for modal DOM node mount
                await new Promise((r) => window.setTimeout(r, 150));
                if (cancelled) return;

                const el = document.getElementById(containerId);
                if (!el) return;

                html5Qr = new Html5Qrcode(containerId);
                await html5Qr.start(
                    { facingMode: 'environment' },
                    { fps: 10, qrbox: { width: 220, height: 220 } },
                    (decodedText) => {
                        if (cancelled) return;
                        cancelled = true;
                        const cleaned = decodedText.trim();
                        if (html5Qr) {
                            html5Qr.stop().catch(() => {}).finally(() => {
                                onScanRef.current(cleaned);
                                onCloseRef.current();
                            });
                        } else {
                            onScanRef.current(cleaned);
                            onCloseRef.current();
                        }
                    },
                    () => {
                        // ignore frame decode miss
                    }
                );
                if (!cancelled) {
                    setStatusMsg('Arahkan QR Code kartu anggota ke kotak kamera');
                }
            } catch (err) {
                if (cancelled) return;
                console.error('QR Scanner error:', err);
                setErrorMsg(
                    'Kamera tidak dapat diakses. Pastikan izin kamera aktif dan halaman menggunakan HTTPS.'
                );
            }
        };

        void startScanner();

        return () => {
            cancelled = true;
            if (html5Qr) {
                html5Qr.stop().catch(() => {});
            }
        };
    }, [isOpen, containerId]);

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={title}
            maxWidth="440px"
            footer={
                <Button variant="secondary" onClick={onClose}>
                    Tutup
                </Button>
            }
        >
            <div style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem', alignItems: 'center' }}>
                <div
                    id={containerId}
                    style={{
                        width: '100%',
                        maxWidth: '320px',
                        minHeight: '240px',
                        borderRadius: '14px',
                        overflow: 'hidden',
                        background: '#0f172a',
                        border: '1px solid var(--color-border)',
                    }}
                />
                {errorMsg ? (
                    <div
                        style={{
                            width: '100%',
                            padding: '0.7rem 0.9rem',
                            borderRadius: '10px',
                            background: 'var(--color-danger-light)',
                            color: 'var(--color-danger)',
                            fontSize: '0.83rem',
                            textAlign: 'center',
                        }}
                    >
                        {errorMsg}
                    </div>
                ) : (
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.45rem',
                            fontSize: '0.83rem',
                            color: 'var(--color-text-muted)',
                            textAlign: 'center',
                        }}
                    >
                        {statusMsg.includes('Menyiapkan') ? (
                            <Loader2 size={14} className="animate-spin" />
                        ) : (
                            <QrCode size={15} color="var(--color-primary)" />
                        )}
                        <span>{statusMsg}</span>
                    </div>
                )}
            </div>
        </Modal>
    );
};
