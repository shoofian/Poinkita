
import React from 'react';
import { motion } from 'framer-motion';
import { Home, CheckSquare, User } from 'lucide-react';
import styles from './BottomNav.module.css';

interface BottomNavProps {
    activeTab: string;
    onTabChange: (tab: string) => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({ activeTab, onTabChange }) => {
    return (
        <div className={styles.bottomNav}>
            <button 
                className={`${styles.navItem} ${activeTab === 'HOME' ? styles.active : ''}`}
                onClick={() => onTabChange('HOME')}
            >
                <Home size={24} />
                <span>Beranda</span>
            </button>
            <button 
                className={`${styles.navItem} ${activeTab === 'CHECK' ? styles.active : ''}`}
                onClick={() => onTabChange('CHECK')}
            >
                <CheckSquare size={24} />
                <span>Cek Poin</span>
            </button>
            <button 
                className={`${styles.navItem} ${activeTab === 'PROFILE' ? styles.active : ''}`}
                onClick={() => onTabChange('PROFILE')}
            >
                <User size={24} />
                <span>Profil</span>
            </button>
        </div>
    );
};
