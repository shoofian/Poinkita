'use client';

import React, { createContext, useContext, useState, useCallback, useEffect, useId, useRef } from 'react';
import styles from './ConfirmDialog.module.css';

type DialogVariant = 'warning' | 'danger' | 'info' | 'success';

interface DialogOptions {
    title: string;
    message: string;
    variant?: DialogVariant;
    confirmLabel?: string;
    cancelLabel?: string;
}

interface AlertOptions {
    title: string;
    message: string;
    variant?: DialogVariant;
    okLabel?: string;
}

interface DialogContextType {
    confirm: (options: DialogOptions) => Promise<boolean>;
    alert: (options: AlertOptions) => Promise<void>;
}

const DialogContext = createContext<DialogContextType | undefined>(undefined);

export const useDialog = () => {
    const context = useContext(DialogContext);
    if (!context) {
        throw new Error('useDialog must be used within a DialogProvider');
    }
    return context;
};

interface DialogState {
    type: 'confirm' | 'alert';
    options: DialogOptions | AlertOptions;
    resolve: (value: boolean) => void;
}

export const DialogProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [dialog, setDialog] = useState<DialogState | null>(null);
    const titleId = useId();
    const descId = useId();
    const dialogRef = useRef<HTMLDivElement | null>(null);
    const previousFocusRef = useRef<HTMLElement | null>(null);

    const confirm = useCallback((options: DialogOptions): Promise<boolean> => {
        return new Promise<boolean>((resolve) => {
            setDialog({ type: 'confirm', options, resolve });
        });
    }, []);

    const alertFn = useCallback((options: AlertOptions): Promise<void> => {
        return new Promise<void>((resolve) => {
            setDialog({ type: 'alert', options, resolve: () => resolve() });
        });
    }, []);

    const handleConfirm = useCallback(() => {
        setDialog((curr) => {
            curr?.resolve(true);
            return null;
        });
    }, []);

    const handleCancel = useCallback(() => {
        setDialog((curr) => {
            curr?.resolve(false);
            return null;
        });
    }, []);

    const isDialogOpen = !!dialog;
    const dialogVariant = dialog?.options.variant || 'warning';
    const dialogType = dialog?.type;

    useEffect(() => {
        if (!isDialogOpen) return;

        previousFocusRef.current = document.activeElement as HTMLElement | null;

        const focusTimer = window.setTimeout(() => {
            const container = dialogRef.current;
            if (!container) return;
            const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('button:not([disabled])'));
            if (dialogType === 'confirm' && dialogVariant === 'danger' && buttons.length > 0) {
                // Default focus on Cancel for destructive dialogs (Error Prevention)
                buttons[0].focus();
            } else if (buttons.length > 0) {
                buttons[buttons.length - 1].focus();
            } else {
                container.focus();
            }
        }, 10);

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                handleCancel();
                return;
            }
            if (e.key === 'Tab' && dialogRef.current) {
                const buttons = Array.from(
                    dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex]:not([tabindex="-1"])')
                );
                if (buttons.length === 0) {
                    e.preventDefault();
                    dialogRef.current.focus();
                    return;
                }
                const first = buttons[0];
                const last = buttons[buttons.length - 1];
                if (e.shiftKey && document.activeElement === first) {
                    e.preventDefault();
                    last.focus();
                } else if (!e.shiftKey && document.activeElement === last) {
                    e.preventDefault();
                    first.focus();
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.clearTimeout(focusTimer);
            window.removeEventListener('keydown', handleKeyDown);
            previousFocusRef.current?.focus?.();
        };
    }, [isDialogOpen, dialogType, dialogVariant, handleCancel]);

    const variant = dialog?.options.variant || 'warning';
    const iconMap: Record<DialogVariant, string> = {
        warning: '⚠️',
        danger: '🗑️',
        info: 'ℹ️',
        success: '✅',
    };
    const variantClassMap: Record<DialogVariant, string> = {
        warning: styles.iconWarning,
        danger: styles.iconDanger,
        info: styles.iconInfo,
        success: styles.iconSuccess,
    };

    return (
        <DialogContext.Provider value={{ confirm, alert: alertFn }}>
            {children}
            {dialog && (
                <div className={styles.overlay} onClick={(e) => {
                    if (e.target === e.currentTarget) handleCancel();
                }}>
                    <div
                        ref={dialogRef}
                        className={styles.dialog}
                        role="alertdialog"
                        aria-modal="true"
                        aria-labelledby={titleId}
                        aria-describedby={descId}
                        tabIndex={-1}
                    >
                        <div className={styles.body}>
                            <div className={`${styles.icon} ${variantClassMap[variant]}`} aria-hidden="true">
                                {iconMap[variant]}
                            </div>
                            <div id={titleId} className={styles.title}>{dialog.options.title}</div>
                            <div id={descId} className={styles.message}>{dialog.options.message}</div>
                        </div>
                        <div className={styles.footer}>
                            {dialog.type === 'confirm' ? (
                                <>
                                    <button type="button" className={`${styles.btn} ${styles.btnCancel}`} onClick={handleCancel}>
                                        {(dialog.options as DialogOptions).cancelLabel || 'Cancel'}
                                    </button>
                                    <button
                                        type="button"
                                        className={`${styles.btn} ${variant === 'danger' ? styles.btnDanger : styles.btnConfirm}`}
                                        onClick={handleConfirm}
                                    >
                                        {(dialog.options as DialogOptions).confirmLabel || 'Confirm'}
                                    </button>
                                </>
                            ) : (
                                <button type="button" className={`${styles.btn} ${styles.btnOk}`} onClick={handleConfirm}>
                                    {(dialog.options as AlertOptions).okLabel || 'OK'}
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </DialogContext.Provider>
    );
};
