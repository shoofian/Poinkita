'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
    Home,
    Users,
    BarChart3,
    LogOut,
    Settings,
    Globe,
    X,
    Archive,
    Moon,
    Sun,
    Gavel,
    ScanFace,
    Award,
    Loader2,
    CheckCircle2,
    AlertCircle,
    RefreshCw,
} from 'lucide-react';
import { useLanguage } from '@/lib/context/LanguageContext';
import { useStore } from '@/lib/context/StoreContext';
import { useTheme } from '@/lib/context/ThemeContext';
import { CraftedCredit } from '@/components/ui/CraftedCredit';
import styles from './Sidebar.module.css';

interface SidebarProps {
    isOpen: boolean;
    onClose: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ isOpen, onClose }) => {
    const pathname = usePathname();
    const router = useRouter();
    const { t, language, setLanguage } = useLanguage();
    const { theme, toggleTheme } = useTheme();
    const { currentUser, setCurrentUser, appeals, leaveRequests, syncStatus, syncError, retrySync } = useStore();
    const pendingAppealsCount =
        (appeals || []).filter(a => a.status === 'PENDING').length +
        (leaveRequests || []).filter(l => l.status === 'PENDING').length;

    const MENU_ITEMS = [
        { label: t.sidebar.dashboard, href: '/dashboard', icon: Home },
        { label: t.sidebar.transactions, href: '/dashboard/transactions', icon: BarChart3 },
        { label: t.sidebar.attendance, href: '/dashboard/attendance', icon: ScanFace },
        { label: t.sidebar.members, href: '/dashboard/members', icon: Users },
        { label: t.sidebar.rules, href: '/dashboard/rules', icon: Settings },
        { label: t.sidebar.recap, href: '/dashboard/recap', icon: Award },
        { label: t.sidebar.archive, href: '/dashboard/archive', icon: Archive },
        { label: t.sidebar.appeals, href: '/dashboard/appeals', icon: Gavel },
    ];

    const toggleLanguage = () => {
        setLanguage(language === 'en' ? 'id' : 'en');
    };

    const handleLogout = () => {
        setCurrentUser(null);
        router.push('/');
    };

    return (
        <aside className={`${styles.sidebar} ${isOpen ? styles.open : ''}`}>
            <div className={styles.logo}>
                <div className={styles.logoWrapper}>
                    <span className={styles.logoText}>Poinkita</span>
                </div>
                <button type="button" className={styles.closeBtn} onClick={onClose} aria-label={language === 'id' ? 'Tutup menu' : 'Close menu'}>
                    <X size={18} />
                </button>
            </div>

            <nav className={styles.nav} aria-label="Menu Utama">
                {MENU_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const isActive = pathname === item.href;
                    return (
                        <Link
                            key={item.href}
                            href={item.href}
                            className={`${styles.navLink} ${isActive ? styles.navLinkActive : ''}`}
                            onClick={onClose}
                        >
                            <Icon size={18} className={styles.navIcon} />
                            <span>{item.label}</span>
                            {item.href === '/dashboard/appeals' && pendingAppealsCount > 0 && (
                                <span className={styles.notificationDot} />
                            )}
                        </Link>
                    );
                })}
            </nav>

            <div className={styles.footer}>
                {syncStatus !== 'idle' && (
                    <div
                        className={`${styles.syncBanner} ${
                            syncStatus === 'error'
                                ? styles.syncError
                                : syncStatus === 'saved'
                                  ? styles.syncSaved
                                  : styles.syncSaving
                        }`}
                        role="status"
                        aria-live="polite"
                    >
                        {syncStatus === 'saving' && (
                            <>
                                <Loader2 size={13} className={styles.spinIcon} />
                                <span>{language === 'id' ? 'Menyimpan...' : 'Saving...'}</span>
                            </>
                        )}
                        {syncStatus === 'saved' && (
                            <>
                                <CheckCircle2 size={13} />
                                <span>{language === 'id' ? 'Semua tersimpan' : 'All saved'}</span>
                            </>
                        )}
                        {syncStatus === 'error' && (
                            <>
                                <AlertCircle size={13} />
                                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={syncError || undefined}>
                                    {language === 'id' ? 'Gagal menyimpan' : 'Save failed'}
                                </span>
                                <button type="button" className={styles.retryBtn} onClick={retrySync}>
                                    <RefreshCw size={11} /> {language === 'id' ? 'Coba' : 'Retry'}
                                </button>
                            </>
                        )}
                    </div>
                )}

                <Link href="/dashboard/profile" className={styles.userCardLink} onClick={onClose}>
                    <div className={styles.userCard}>
                        <div className={styles.userAvatar}>
                            {currentUser?.name?.charAt(0)?.toUpperCase() || 'U'}
                        </div>
                        <div className={styles.userDetails}>
                            <span className={styles.userName}>{currentUser?.name || 'User'}</span>
                            <span className={styles.userRole}>{currentUser?.role || 'Guest'}</span>
                        </div>
                    </div>
                </Link>

                <div className={styles.actions}>
                    <button type="button" onClick={toggleLanguage} className={styles.actionBtn} aria-label="Ganti bahasa">
                        <Globe size={15} />
                        <span>{language === 'en' ? 'ID' : 'EN'}</span>
                    </button>
                    <button type="button" onClick={toggleTheme} className={styles.actionBtn} aria-label="Ganti tema">
                        {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
                        <span>
                            {theme === 'light'
                                ? (language === 'id' ? 'Gelap' : 'Dark')
                                : (language === 'id' ? 'Terang' : 'Light')}
                        </span>
                    </button>
                    <button type="button" onClick={handleLogout} className={`${styles.actionBtn} ${styles.logoutBtn}`}>
                        <LogOut size={15} />
                        <span>{t.common.logout}</span>
                    </button>
                </div>

                <div className={styles.creditRow}>
                    <CraftedCredit compact />
                </div>
            </div>
        </aside>
    );
};
