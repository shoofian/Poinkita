'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useStore } from '@/lib/context/StoreContext';
import { useLanguage } from '@/lib/context/LanguageContext';
import { Menu, Home, BarChart3, ScanFace, Users, MoreHorizontal, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { CraftedCredit } from '@/components/ui/CraftedCredit';
import styles from './Layout.module.css';

interface DashboardLayoutProps {
    children: React.ReactNode;
}

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({ children }) => {
    const [isSidebarOpen, setIsSidebarOpen] = useState(false);
    const pathname = usePathname();
    const router = useRouter();
    const { currentUser, isLoaded, syncStatus, retrySync } = useStore();
    const { t, language } = useLanguage();

    useEffect(() => {
        if (isLoaded && !currentUser) {
            router.replace('/');
            return;
        }
    }, [pathname, currentUser, isLoaded, router]);

    if (!isLoaded) {
        return (
            <div style={{
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                height: '100vh',
                background: 'var(--color-bg)',
                color: 'var(--color-text-main)',
                fontFamily: 'sans-serif'
            }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1rem' }}>
                    <div style={{
                        width: '32px',
                        height: '32px',
                        border: '3px solid var(--color-primary-light)',
                        borderTopColor: 'var(--color-primary)',
                        borderRadius: '50%',
                        animation: 'spin 1s linear infinite'
                    }} />
                    <span style={{ fontSize: '0.875rem', fontWeight: 500, color: 'var(--color-text-muted)' }}>Memuat...</span>
                </div>
                <style>{`
                    @keyframes spin {
                        from { transform: rotate(0deg); }
                        to { transform: rotate(360deg); }
                    }
                `}</style>
            </div>
        );
    }

    const mobileTabs = [
        { label: t.sidebar.dashboard, href: '/dashboard', icon: Home },
        { label: t.sidebar.transactions, href: '/dashboard/transactions', icon: BarChart3 },
        { label: t.sidebar.attendance, href: '/dashboard/attendance', icon: ScanFace },
        { label: t.sidebar.members, href: '/dashboard/members', icon: Users },
    ];

    return (
        <div className={styles.container}>
            {/* Mobile Header */}
            <header className={styles.mobileHeader}>
                <div className={styles.mobileHeaderLeft}>
                    <button
                        type="button"
                        className={styles.hamburgerBtn}
                        onClick={() => setIsSidebarOpen(true)}
                        aria-label={language === 'id' ? 'Buka menu' : 'Open menu'}
                    >
                        <Menu size={18} />
                    </button>
                    <Link href="/dashboard" className={styles.mobileLogo}>Poinkita</Link>
                    {syncStatus === 'saving' && (
                        <span className={styles.mobileSyncPill} role="status" aria-live="polite">
                            <Loader2 size={12} className="animate-spin" />
                            <span>{language === 'id' ? 'Menyimpan' : 'Saving'}</span>
                        </span>
                    )}
                    {syncStatus === 'saved' && (
                        <span className={`${styles.mobileSyncPill} ${styles.mobileSyncSaved}`} role="status" aria-live="polite">
                            <CheckCircle2 size={12} />
                            <span>{language === 'id' ? 'Tersimpan' : 'Saved'}</span>
                        </span>
                    )}
                    {syncStatus === 'error' && (
                        <button type="button" onClick={retrySync} className={`${styles.mobileSyncPill} ${styles.mobileSyncError}`}>
                            <AlertCircle size={12} />
                            <span>{language === 'id' ? 'Gagal • Coba' : 'Failed • Retry'}</span>
                        </button>
                    )}
                </div>

                {currentUser && (
                    <Link href="/dashboard/profile" className={styles.mobileUserBadge}>
                        <span className={styles.mobileUserAvatar}>
                            {currentUser.name?.charAt(0)?.toUpperCase() || 'U'}
                        </span>
                        <span className={styles.mobileUserName}>{currentUser.name}</span>
                    </Link>
                )}
            </header>

            <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />

            {isSidebarOpen && (
                <div
                    className={styles.overlay}
                    onClick={() => setIsSidebarOpen(false)}
                />
            )}

            <main className={styles.main}>
                {syncStatus === 'error' && (
                    <div className={`${styles.globalSyncErrorBar} no-print`} role="alert">
                        <div className={styles.globalSyncErrorText}>
                            <AlertCircle size={16} />
                            <span>
                                {language === 'id'
                                    ? 'Gagal menyinkronkan perubahan ke server. Periksa koneksi internet sebelum menutup halaman.'
                                    : 'Failed to sync changes to server. Check your internet connection before leaving.'}
                            </span>
                        </div>
                        <button type="button" className={styles.globalSyncRetryBtn} onClick={retrySync}>
                            {language === 'id' ? 'Coba Simpan Lagi' : 'Retry Save'}
                        </button>
                    </div>
                )}
                <div className={styles.mainContent}>
                    {children}
                </div>
                <footer className={`${styles.globalFooter} no-print`}>
                    <span>&copy; {new Date().getFullYear()} Poinkita</span>
                    <CraftedCredit compact />
                </footer>
            </main>

            {/* Mobile Bottom Navigation */}
            <nav className={styles.mobileBottomNav} aria-label="Navigasi Mobile">
                {mobileTabs.map((tab) => {
                    const Icon = tab.icon;
                    const isActive = pathname === tab.href;
                    return (
                        <Link
                            key={tab.href}
                            href={tab.href}
                            className={`${styles.bottomNavItem} ${isActive ? styles.bottomNavItemActive : ''}`}
                        >
                            <Icon size={18} />
                            <span>{tab.label}</span>
                        </Link>
                    );
                })}
                <button
                    type="button"
                    className={styles.bottomNavItem}
                    onClick={() => setIsSidebarOpen(true)}
                >
                    <MoreHorizontal size={18} />
                    <span>Menu</span>
                </button>
            </nav>
        </div>
    );
};
