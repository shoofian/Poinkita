'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useStore } from '@/lib/context/StoreContext';
import { useLanguage } from '@/lib/context/LanguageContext';
import { FaBars, FaHome, FaChartBar, FaUserCheck, FaUsers, FaEllipsisH } from 'react-icons/fa';
import { Sidebar } from './Sidebar';
import styles from './Layout.module.css';

interface DashboardLayoutProps {
    children: React.ReactNode;
}

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({ children }) => {
    const [isSidebarOpen, setIsSidebarOpen] = useState(false);
    const pathname = usePathname();
    const router = useRouter();
    const { currentUser, isLoaded } = useStore();
    const { t } = useLanguage();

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
        { label: t.sidebar.dashboard, href: '/dashboard', icon: FaHome },
        { label: t.sidebar.transactions, href: '/dashboard/transactions', icon: FaChartBar },
        { label: 'Presensi', href: '/dashboard/attendance', icon: FaUserCheck },
        { label: t.sidebar.members, href: '/dashboard/members', icon: FaUsers },
    ];

    return (
        <div className={styles.container}>
            {/* Mobile Header */}
            <header className={styles.mobileHeader}>
                <div className={styles.mobileHeaderLeft}>
                    <button
                        className={styles.hamburgerBtn}
                        onClick={() => setIsSidebarOpen(true)}
                        aria-label="Buka menu"
                    >
                        <FaBars />
                    </button>
                    <Link href="/dashboard" className={styles.mobileLogo}>Poinkita</Link>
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
                {children}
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
                    <FaEllipsisH size={18} />
                    <span>Menu</span>
                </button>
            </nav>
        </div>
    );
};
