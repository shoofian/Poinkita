'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useStore } from '@/lib/context/StoreContext';
import { useLanguage } from '@/lib/context/LanguageContext';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ShieldCheck,
  History,
  Users,
  Search,
  CheckCircle2,
  UserPlus,
  LogIn,
  Languages,
  CircleHelp,
  Moon,
  Sun,
  Zap,
  Lock,
  Mail,
  Fingerprint,
  Scale,
  MessageSquare,
  Image as ImageIcon,
  Camera,
  Loader2,
  X,
  XCircle,
  Clock,
  Menu,
  QrCode,
  Flame,
  CalendarCheck,
  Award,
  FilePlus2
} from 'lucide-react';
import styles from './page.module.css';
import { CraftedCredit } from '@/components/ui/CraftedCredit';
import { QrScannerModal } from '@/components/ui/QrScannerModal';
import { useTheme } from '@/lib/context/ThemeContext';

const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;

function LandingContent() {
  const router = useRouter();
  // ... (omitting unchanged lines for brevity in thought process, but tool needs exact content for block)
  // I will use multi_replace to be precise.

  const searchParams = useSearchParams();
  const { t, language, setLanguage } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const {
    currentUser,
    loginUser,
    isLoaded
  } = useStore();

  // Modals State
  const [activeModal, setActiveModal] = useState<'LOGIN' | 'REGISTER' | 'PRICING' | null>(null);


  // Login Form State
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [isLoginLoading, setIsLoginLoading] = useState(false);

  // Register Form State
  const [regName, setRegName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [regError, setRegError] = useState('');
  const [regSuccess, setRegSuccess] = useState(false);
  const [isRegLoading, setIsRegLoading] = useState(false);

  // Point Checker State
  const [checkId, setCheckId] = useState('');
  const [checkBirthDate, setCheckBirthDate] = useState('');
  const [checkResult, setCheckResult] = useState<any | null>(null);
  const [checkError, setCheckError] = useState(false);
  const [checkNetworkError, setCheckNetworkError] = useState(false);
  const [isCheckingPoints, setIsCheckingPoints] = useState(false);
  const [memberLogs, setMemberLogs] = useState<any[]>([]);
  const [memberAppeals, setMemberAppeals] = useState<any[]>([]);
  const [memberAttendance, setMemberAttendance] = useState<any[]>([]);
  const [attendanceSummary, setAttendanceSummary] = useState<{ hadir: number; terlambat: number; izin: number; sakit: number; alpa: number; streakDays: number } | null>(null);
  const [memberLeaves, setMemberLeaves] = useState<any[]>([]);
  const [memberQuests, setMemberQuests] = useState<any[]>([]);
  const [portalTab, setPortalTab] = useState<'POINTS' | 'ATTENDANCE' | 'QUESTS'>('POINTS');
  const [contributorNames, setContributorNames] = useState<Record<string, string>>({});
  const [isQrScanOpen, setIsQrScanOpen] = useState(false);

  // Student Leave Request Modal State
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false);
  const [leaveType, setLeaveType] = useState<'IZIN' | 'SAKIT'>('IZIN');
  const [leaveDate, setLeaveDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [leaveReason, setLeaveReason] = useState('');
  const [leaveEvidence, setLeaveEvidence] = useState<string | null>(null);
  const [isLeaveSubmitting, setIsLeaveSubmitting] = useState(false);
  const [leaveSuccess, setLeaveSuccess] = useState(false);
  const [leaveError, setLeaveError] = useState('');

  // Appeal Modal State
  const [isAppealModalOpen, setIsAppealModalOpen] = useState(false);
  const [selectedTransactionId, setSelectedTransactionId] = useState<string | null>(null);
  const [appealReason, setAppealReason] = useState('');
  const [appealEvidence, setAppealEvidence] = useState<string | null>(null);
  const [isCompressing, setIsCompressing] = useState(false);
  const [appealSuccess, setAppealSuccess] = useState(false);

  // Rules Modal State
  const [isRulesModalOpen, setIsRulesModalOpen] = useState(false);
  const [memberRules, setMemberRules] = useState<any[]>([]);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Image compression helper
  const compressImage = (file: File, maxWidth = 800, quality = 0.7): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = (event) => {
        const img = new Image();
        img.src = event.target?.result as string;
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;

          if (width > height) {
            if (width > maxWidth) {
              height *= maxWidth / width;
              width = maxWidth;
            }
          } else {
            if (height > maxWidth) {
              width *= maxWidth / height;
              height = maxWidth;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) return reject('Canvas context not available');
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
      };
      reader.onerror = (error) => reject(error);
    });
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsCompressing(true);
    try {
      const compressed = await compressImage(file);
      setAppealEvidence(compressed);
    } catch (err) {
      console.error('Compression failed:', err);
    } finally {
      setIsCompressing(false);
    }
  };

  // Check Redirect if already logged in
  useEffect(() => {
    if (currentUser) {
      router.push(currentUser.role === 'ADMIN' ? '/dashboard' : '/dashboard/transactions');
    }
  }, [currentUser, router]);

  // Handle Query Params for Auth Modals
  useEffect(() => {
    const authType = searchParams.get('auth');
    if (authType === 'login') {
      setActiveModal('LOGIN');
    } else if (authType === 'register') {
      setActiveModal('REGISTER');
    }
  }, [searchParams]);

  // Handlers
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoginLoading(true);
    setLoginError('');

    const result = await loginUser(loginUsername, loginPassword);

    if (result.success) {
      return;
    }

    if (result.error === 'DATA_NOT_LOADED') {
      setLoginError(t.auth.dataLoading || 'Data is still loading, please wait a moment and try again.');
    } else {
      setLoginError(t.auth.invalidCredentials);
    }
    setIsLoginLoading(false);
  };

  const handleBiometricLogin = async () => {
    setLoginError('');
    if (typeof window === 'undefined' || !window.PublicKeyCredential) {
      setLoginError("Biometric authentication is not supported by your browser.");
      setActiveModal('LOGIN');
      return;
    }

    try {
      const challenge = new Uint8Array(32);
      window.crypto.getRandomValues(challenge);

      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge,
          rpId: window.location.hostname,
          timeout: 60000,
          userVerification: "required"
        }
      });

      if (assertion) {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ biometricId: assertion.id }),
        });
        const data = await res.json();

        if (res.ok && data.success && data.user) {
          try {
            localStorage.setItem('currentUser', JSON.stringify(data.user));
          } catch {
            // ignore storage errors
          }
          window.location.href = '/dashboard/transactions';
        } else {
          setLoginError(t.auth.biometricNotSet);
          setActiveModal('LOGIN');
        }
      }
    } catch (err: any) {
      console.error("Biometric login error:", err);
      // If it's a real failure (not cancellation), show feedback
      if (err.name === 'SecurityError') {
        setLoginError("Biometrics require a secure connection (HTTPS or localhost).");
      } else if (err.name !== 'NotAllowedError') {
        setLoginError(t.auth.biometricFailed);
      }

      if (err.name !== 'NotAllowedError') {
        setActiveModal('LOGIN');
      }
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsRegLoading(true);
    setRegError('');

    if (regPassword !== regConfirmPassword) {
      setRegError(t.auth.passwordsDoNotMatch);
      setIsRegLoading(false);
      return;
    }

    const normalizedUsername = regUsername.trim().toLowerCase();
    if (!USERNAME_REGEX.test(normalizedUsername)) {
      setRegError(t.auth.usernameInvalid);
      setIsRegLoading(false);
      return;
    }

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: regName,
          username: normalizedUsername,
          email: regEmail,
          password: regPassword,
        }),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        if (data.error === 'USERNAME_TAKEN') {
          setRegError(t.auth.usernameTaken);
        } else if (data.error === 'INVALID_USERNAME') {
          setRegError(t.auth.usernameInvalid);
        } else {
          setRegError(data.error || 'Registration failed');
        }
        setIsRegLoading(false);
        return;
      }

      setRegSuccess(true);
      setIsRegLoading(false);

      setTimeout(() => {
        setActiveModal('LOGIN');
        setRegSuccess(false);
        setLoginUsername(normalizedUsername);
        setRegName('');
        setRegUsername('');
        setRegEmail('');
        setRegPassword('');
        setRegConfirmPassword('');
      }, 1500);
    } catch {
      setRegError('Koneksi bermasalah. Silakan coba lagi.');
      setIsRegLoading(false);
    }
  };

  const handleCheckPoints = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCheckingPoints(true);
    setCheckNetworkError(false);
    try {
      const res = await fetch('/api/public/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: checkId.trim(), birthDate: checkBirthDate }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.found && data.member) {
          setCheckResult(data.member);
          setCheckError(false);
          setMemberLogs(data.logs || []);
          setMemberAppeals(data.appeals || []);
          setMemberRules(data.rules || []);
          setMemberAttendance(data.attendanceRecords || []);
          setAttendanceSummary(data.attendanceSummary || null);
          setMemberLeaves(data.leaveRequests || []);
          setMemberQuests(data.pointQuests || []);
          setContributorNames(data.contributors || {});
          return;
        }
      }
      setCheckResult(null);
      setCheckError(true);
      setMemberLogs([]);
      setMemberAppeals([]);
      setMemberRules([]);
      setMemberAttendance([]);
      setAttendanceSummary(null);
      setMemberLeaves([]);
      setMemberQuests([]);
      setContributorNames({});
    } catch (err) {
      console.error('Public lookup failed:', err);
      setCheckResult(null);
      setCheckError(true);
      setCheckNetworkError(true);
      setMemberLogs([]);
      setMemberAppeals([]);
      setMemberRules([]);
      setMemberAttendance([]);
      setAttendanceSummary(null);
      setMemberLeaves([]);
      setMemberQuests([]);
      setContributorNames({});
    } finally {
      setIsCheckingPoints(false);
    }
  };

  const handleLeaveFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setIsCompressing(true);
      const compressed = await compressImage(file, 640, 0.65);
      setLeaveEvidence(compressed);
    } catch (err) {
      console.error('Failed to compress leave photo:', err);
    } finally {
      setIsCompressing(false);
    }
  };

  const handleLeaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkResult) return;
    setIsLeaveSubmitting(true);
    setLeaveError('');
    try {
      const res = await fetch('/api/public/leave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          memberId: checkResult.id,
          birthDate: checkBirthDate,
          date: leaveDate,
          type: leaveType,
          reason: leaveReason,
          evidence: leaveEvidence || undefined,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success && data.leaveRequest) {
        setMemberLeaves(prev => [data.leaveRequest, ...prev]);
        setLeaveSuccess(true);
        setLeaveReason('');
        setLeaveEvidence(null);
        window.setTimeout(() => {
          setIsLeaveModalOpen(false);
          setLeaveSuccess(false);
          setPortalTab('ATTENDANCE');
        }, 1400);
      } else {
        setLeaveError(data.error || 'Gagal mengirim pengajuan izin');
      }
    } catch {
      setLeaveError('Koneksi bermasalah. Silakan coba lagi.');
    } finally {
      setIsLeaveSubmitting(false);
    }
  };

  const handleAppealClick = (txId: string) => {
    setSelectedTransactionId(txId);
    setAppealReason('');
    setAppealEvidence(null);
    setAppealSuccess(false);
    setIsAppealModalOpen(true);
  };

  const handleAppealSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTransactionId || !checkResult) return;

    try {
      const res = await fetch('/api/public/appeal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transactionId: selectedTransactionId,
          memberId: checkResult.id,
          reason: appealReason,
          adminId: checkResult.adminId,
          evidence: appealEvidence || undefined,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success && data.appeal) {
        setMemberAppeals(prev => [data.appeal, ...prev]);
        setAppealSuccess(true);
        setTimeout(() => {
          setIsAppealModalOpen(false);
          setAppealSuccess(false);
        }, 1500);
      }
    } catch (err) {
      console.error('Appeal submit failed:', err);
    }
  };

  const toggleLanguage = () => {
    setLanguage(language === 'en' ? 'id' : 'en');
  };

  return (
    <div className={styles.page}>
      {/* Navbar */}
      <motion.header
        className={styles.navbar}
        initial={{ y: -100 }}
        animate={{ y: 0 }}
        transition={{ type: 'spring', stiffness: 100, damping: 20 }}
      >
        <div className={styles.navLogo}>
          Poinkita
        </div>
        <div className={styles.navActions}>
          <Button variant="ghost" className={styles.langBtn} onClick={toggleLanguage}>
            <Languages size={18} />
            {language.toUpperCase()}
          </Button>
          <Button variant="ghost" className={styles.langBtn} onClick={toggleTheme}>
            {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
          </Button>
          <Button variant="ghost" className={styles.pricingBtn} onClick={() => setActiveModal('PRICING')}>
            {t.landing.pricing || 'Pricing'}
          </Button>
          <Button variant="secondary" onClick={() => { setActiveModal('LOGIN'); setLoginError(''); }}>
            {t.landing.loginBtn}
          </Button>
          <Button variant="primary" onClick={() => { setActiveModal('REGISTER'); setRegError(''); setRegSuccess(false); }}>
            {t.landing.registerBtn}
          </Button>
        </div>
        <div className={styles.mobileTopActions}>
          <button
            type="button"
            className={styles.mobileIconBtn}
            onClick={toggleLanguage}
            aria-label="Ganti Bahasa"
          >
            <Languages size={18} />
          </button>
          <button
            type="button"
            className={styles.mobileIconBtn}
            onClick={toggleTheme}
            aria-label="Ganti Tema"
          >
            {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
          </button>
          <button
            type="button"
            className={styles.mobileMenuBtn}
            onClick={() => setIsMobileMenuOpen(true)}
            aria-label="Menu"
          >
            <Menu size={20} />
          </button>
        </div>
      </motion.header>

      {/* Mobile Menu */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <motion.div
            className={`${styles.mobileMenu} ${styles.active}`}
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
          >
            <div className={styles.mobileMenuHeader}>
              <div className={styles.navLogo}>
                Poinkita
              </div>
              <button type="button" className={styles.mobileMenuBtn} onClick={() => setIsMobileMenuOpen(false)} aria-label={language === 'id' ? 'Tutup menu' : 'Close menu'}>
                <X size={24} />
              </button>
            </div>
            <div className={styles.mobileMenuActions}>
              <Button variant="ghost" className={styles.langBtn} onClick={toggleLanguage}>
                <Languages size={18} />
                {language === 'id' ? 'Bahasa' : 'Language'}: {language.toUpperCase()}
              </Button>
              <Button variant="ghost" className={styles.langBtn} onClick={toggleTheme}>
                {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
                {theme === 'light' ? 'Dark Mode' : 'Light Mode'}
              </Button>
              <Button variant="ghost" className={styles.pricingBtn} onClick={() => { setActiveModal('PRICING'); setIsMobileMenuOpen(false); }}>
                {t.landing.pricing || 'Pricing'}
              </Button>
              <Button variant="secondary" onClick={() => { setActiveModal('LOGIN'); setLoginError(''); setIsMobileMenuOpen(false); }}>
                {t.landing.loginBtn}
              </Button>
              <Button variant="primary" onClick={() => { setActiveModal('REGISTER'); setRegError(''); setRegSuccess(false); setIsMobileMenuOpen(false); }}>
                {t.landing.registerBtn}
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Hero Section */}
      <section className={styles.hero}>
        <div className={styles.heroBg} />
        <motion.div
          className={styles.heroContent}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2, duration: 0.8 }}
        >
          <motion.div
            className={styles.heroBadge}
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', delay: 0.5 }}
          >
            <ShieldCheck size={16} /> {t.landing.heroTitle}
          </motion.div>
          <h1 className={styles.heroTitle}>
            {t.landing.heroSubtitle.split(' ').map((word, i, arr) => (
              <React.Fragment key={i}>
                {i === arr.length - 1 ? <span className={styles.heroTitleAccent}>{word}</span> : word}{' '}
              </React.Fragment>
            ))}
          </h1>
          <p className={styles.heroDesc}>
            {t.landing.heroDesc}
          </p>
          <div className={styles.heroCta}>
            <Button variant="primary" size="lg" className={styles.ctaPrimary} onClick={() => setActiveModal('REGISTER')}>
              <UserPlus size={20} /> {t.landing.registerBtn}
            </Button>
            {false && (
            <Button variant="secondary" size="lg" className={`${styles.ctaSecondary} ${styles.ctaBiometric}`} onClick={handleBiometricLogin}>
              <Fingerprint size={20} /> {t.auth.biometricLogin}
            </Button>
            )}
            <Button variant="ghost" size="lg" className={styles.ctaTertiary} onClick={() => {
              const checker = document.getElementById('point-checker');
              checker?.scrollIntoView({ behavior: 'smooth' });
            }}>
              <Search size={20} /> {t.landing.checkBtn}
            </Button>
          </div>
        </motion.div>
      </section>

      {/* Features Section */}
      <section className={styles.features}>
        <motion.div
          className={styles.featureCard}
          whileHover={{ y: -10 }}
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ delay: 0.1 }}
        >
          <div className={`${styles.featureIcon} ${styles.featureIconBlue}`}>
            <History size={24} />
          </div>
          <h3 className={styles.featureTitle}>{t.landing.feature1Title}</h3>
          <p className={styles.featureDesc}>{t.landing.feature1Desc}</p>
        </motion.div>
        <motion.div
          className={styles.featureCard}
          whileHover={{ y: -10 }}
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ delay: 0.2 }}
        >
          <div className={`${styles.featureIcon} ${styles.featureIconGreen}`}>
            <Zap size={24} />
          </div>
          <h3 className={styles.featureTitle}>{t.landing.feature2Title}</h3>
          <p className={styles.featureDesc}>{t.landing.feature2Desc}</p>
        </motion.div>
        <motion.div
          className={styles.featureCard}
          whileHover={{ y: -10 }}
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ delay: 0.3 }}
        >
          <div className={`${styles.featureIcon} ${styles.featureIconPurple}`}>
            <Users size={24} />
          </div>
          <h3 className={styles.featureTitle}>{t.landing.feature3Title}</h3>
          <p className={styles.featureDesc}>{t.landing.feature3Desc}</p>
        </motion.div>
      </section>

      {/* Point Checker Section */}
      <section id="point-checker" className={styles.checkerSection}>
        <motion.div
          className={styles.checkerCard}
          initial={{ opacity: 0, scale: 0.95 }}
          whileInView={{ opacity: 1, scale: 1 }}
          viewport={{ once: true }}
        >
          <h2 className={styles.checkerTitle}>{t.landing.checkerTitle}</h2>
          <p className={styles.checkerDesc}>{t.landing.checkerDesc}</p>
          <form className={styles.checkerForm} onSubmit={handleCheckPoints}>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-end', width: '100%' }}>
              <div style={{ flex: 1 }}>
                <Input
                  label={t.landing.memberId}
                  placeholder="e.g. MEM-20260210-001"
                  required
                  value={checkId}
                  onChange={(e) => setCheckId(e.target.value)}
                  icon={<ShieldCheck size={18} />}
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setIsQrScanOpen(true)}
                title={language === 'id' ? 'Scan QR Kartu Anggota' : 'Scan Member Card QR'}
                style={{ minHeight: '42px', whiteSpace: 'nowrap' }}
              >
                <QrCode size={18} /> {language === 'id' ? 'Scan QR' : 'Scan QR'}
              </Button>
            </div>
            <Input
              type="date"
              label={t.landing.birthDate || 'Tanggal Lahir'}
              required
              value={checkBirthDate}
              onChange={(e) => setCheckBirthDate(e.target.value)}
              icon={<Users size={18} />}
            />
            <Button type="submit" variant="primary" isLoading={isCheckingPoints} className="w-full">
              <Search size={18} /> {isCheckingPoints ? (language === 'id' ? 'Memeriksa...' : 'Checking...') : t.landing.checkBtn}
            </Button>
          </form>

          <AnimatePresence>
            {checkResult && (
              <motion.div
                className={styles.checkerResult}
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
              >
                <div className={styles.resultGrid}>
                  <div className={styles.resultItem}>
                    <span className={styles.resultLabel}>{t.landing.resultName}</span>
                    <span className={styles.resultValue}>{checkResult.name}</span>
                  </div>
                  <div className={styles.resultItem}>
                    <span className={styles.resultLabel}>{t.landing.resultDivision}</span>
                    <span className={styles.resultValue}>{checkResult.division}</span>
                  </div>
                  <div className={styles.resultPoints}>
                    <span className={styles.resultLabel}>{t.landing.resultPoints}</span>
                    <div className={`${styles.resultPointsValue} ${checkResult.totalPoints >= 0 ? styles.pointsPositive : styles.pointsNegative}`}>
                      {checkResult.totalPoints} {t.transactions.pts}
                    </div>
                    {attendanceSummary && attendanceSummary.streakDays > 0 && (
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', marginTop: '0.35rem', padding: '0.2rem 0.6rem', borderRadius: '9999px', background: '#fff7ed', color: '#ea580c', fontSize: '0.75rem', fontWeight: 700 }}>
                        <Flame size={13} /> Streak Tepat Waktu: {attendanceSummary.streakDays} hari
                      </div>
                    )}
                  </div>
                  <div className={styles.resultActions} style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setLeaveError('');
                        setLeaveSuccess(false);
                        setIsLeaveModalOpen(true);
                      }}
                    >
                      <FilePlus2 size={15} /> {language === 'id' ? 'Ajukan Izin / Sakit' : 'Request Leave'}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setIsRulesModalOpen(true)}
                      className={styles.viewRulesBtn}
                    >
                      <ShieldCheck size={16} /> {t.landing.viewRules}
                    </Button>
                  </div>
                </div>

                {/* Portal Sub-Tabs */}
                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginTop: '1rem', marginBottom: '0.75rem' }}>
                  <button
                    type="button"
                    onClick={() => setPortalTab('POINTS')}
                    style={{
                      padding: '0.4rem 0.85rem',
                      borderRadius: '9999px',
                      border: '1px solid var(--color-border)',
                      background: portalTab === 'POINTS' ? 'var(--color-primary)' : 'var(--color-surface)',
                      color: portalTab === 'POINTS' ? '#fff' : 'var(--color-text-secondary)',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                    }}
                  >
                    <History size={14} /> {language === 'id' ? `Riwayat Poin (${memberLogs.length})` : `Points History (${memberLogs.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPortalTab('ATTENDANCE')}
                    style={{
                      padding: '0.4rem 0.85rem',
                      borderRadius: '9999px',
                      border: '1px solid var(--color-border)',
                      background: portalTab === 'ATTENDANCE' ? 'var(--color-primary)' : 'var(--color-surface)',
                      color: portalTab === 'ATTENDANCE' ? '#fff' : 'var(--color-text-secondary)',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                    }}
                  >
                    <CalendarCheck size={14} /> {language === 'id' ? `Kehadiran (${memberAttendance.length})` : `Attendance (${memberAttendance.length})`}
                  </button>
                  {memberQuests.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPortalTab('QUESTS')}
                      style={{
                        padding: '0.4rem 0.85rem',
                        borderRadius: '9999px',
                        border: '1px solid var(--color-border)',
                        background: portalTab === 'QUESTS' ? 'var(--color-primary)' : 'var(--color-surface)',
                        color: portalTab === 'QUESTS' ? '#fff' : 'var(--color-text-secondary)',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                      }}
                    >
                      <Award size={14} /> {language === 'id' ? `Misi Pemulihan (${memberQuests.length})` : `Quests (${memberQuests.length})`}
                    </button>
                  )}
                </div>

                {portalTab === 'POINTS' && memberLogs.length === 0 && (
                  <div className={styles.publicHistory}>
                    <div style={{ fontSize: '0.83rem', color: 'var(--color-text-muted)', padding: '0.6rem 0' }}>
                      Belum ada riwayat transaksi poin.
                    </div>
                  </div>
                )}

                {portalTab === 'POINTS' && memberLogs.length > 0 && (
                  <div className={styles.publicHistory}>
                    <h4 className={styles.historyTitle}>
                      <History size={16} /> {t.members.historyTitle}
                    </h4>
                    <div className={styles.historyList}>
                      {memberLogs.map(log => {
                        const hasAppeal = memberAppeals.some(a => a.transactionId === log.id || (log.transactionId && a.transactionId === log.transactionId));
                        return (
                          <div key={log.id} className={`${styles.historyItem} ${log.action === 'DELETE' ? styles.historyItemDeleted : ''}`}>
                            <div className={styles.historyMain}>
                              <div className={styles.historyMeta}>
                                <span className={styles.historyDate}>{new Date(log.timestamp).toLocaleDateString()}</span>
                                <span className={styles.historyContributor}>
                                  • {t.members.changedBy} {contributorNames[log.contributorId] || 'Admin'}
                                </span>
                              </div>
                              <span className={styles.historyDetails}>{log.details}</span>
                            </div>
                            <div className={styles.historySide}>
                              <span className={`${styles.historyPoints} ${log.action === 'DELETE' ? styles.pointsNeutral : (log.points >= 0 ? styles.pointsPositive : styles.pointsNegative)}`}>
                                {log.points >= 0 ? '+' : ''}{log.points}
                              </span>
                              {!hasAppeal && (
                                <button
                                  className={styles.appealBtn}
                                  onClick={() => handleAppealClick(log.transactionId || log.id)}
                                  title={t.transactions.appeal}
                                >
                                  <Scale size={14} />
                                </button>
                              )}
                              {hasAppeal && (() => {
                                const appeal = memberAppeals.find(a => a.transactionId === log.id || (log.transactionId && a.transactionId === log.transactionId));
                                if (appeal?.status === 'APPROVED') {
                                  return (
                                    <span className={`${styles.appealBadge} ${styles.appealApproved}`} title={t.transactions.approved}>
                                      <CheckCircle2 size={14} />
                                    </span>
                                  );
                                }
                                if (appeal?.status === 'REJECTED') {
                                  return (
                                    <span className={`${styles.appealBadge} ${styles.appealRejected}`} title={t.transactions.rejected}>
                                      <XCircle size={14} />
                                    </span>
                                  );
                                }
                                return (
                                  <span className={styles.appealBadge} title={t.transactions.pending}>
                                    <Clock size={14} />
                                  </span>
                                );
                              })()}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {portalTab === 'ATTENDANCE' && (
                  <div className={styles.publicHistory}>
                    {attendanceSummary && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginBottom: '0.75rem' }}>
                        <span style={{ padding: '0.25rem 0.6rem', borderRadius: '8px', background: 'var(--color-success-light)', color: 'var(--color-success)', fontSize: '0.76rem', fontWeight: 700 }}>
                          Hadir: {attendanceSummary.hadir}
                        </span>
                        <span style={{ padding: '0.25rem 0.6rem', borderRadius: '8px', background: '#fef3c7', color: '#d97706', fontSize: '0.76rem', fontWeight: 700 }}>
                          Terlambat: {attendanceSummary.terlambat}
                        </span>
                        <span style={{ padding: '0.25rem 0.6rem', borderRadius: '8px', background: '#e0f2fe', color: '#0284c7', fontSize: '0.76rem', fontWeight: 700 }}>
                          Izin: {attendanceSummary.izin}
                        </span>
                        <span style={{ padding: '0.25rem 0.6rem', borderRadius: '8px', background: '#f3e8ff', color: '#7e22ce', fontSize: '0.76rem', fontWeight: 700 }}>
                          Sakit: {attendanceSummary.sakit}
                        </span>
                        <span style={{ padding: '0.25rem 0.6rem', borderRadius: '8px', background: 'var(--color-danger-light)', color: 'var(--color-danger)', fontSize: '0.76rem', fontWeight: 700 }}>
                          Alpa: {attendanceSummary.alpa}
                        </span>
                      </div>
                    )}

                    {memberLeaves.length > 0 && (
                      <div style={{ marginBottom: '0.85rem' }}>
                        <h4 className={styles.historyTitle}>
                          <FilePlus2 size={15} /> Pengajuan Izin / Sakit Saya
                        </h4>
                        <div className={styles.historyList}>
                          {memberLeaves.map((lv) => (
                            <div key={lv.id} className={styles.historyItem}>
                              <div className={styles.historyMain}>
                                <div className={styles.historyMeta}>
                                  <span className={styles.historyDate}>{lv.date}</span>
                                  <span className={styles.historyContributor}>• {lv.type}</span>
                                </div>
                                <span className={styles.historyDetails}>{lv.reason}</span>
                              </div>
                              <div className={styles.historySide}>
                                <span style={{
                                  fontSize: '0.72rem',
                                  fontWeight: 700,
                                  padding: '0.2rem 0.55rem',
                                  borderRadius: '9999px',
                                  background: lv.status === 'APPROVED' ? 'var(--color-success-light)' : lv.status === 'REJECTED' ? 'var(--color-danger-light)' : '#fef3c7',
                                  color: lv.status === 'APPROVED' ? 'var(--color-success)' : lv.status === 'REJECTED' ? 'var(--color-danger)' : '#d97706',
                                }}>
                                  {lv.status === 'APPROVED' ? 'Disetujui' : lv.status === 'REJECTED' ? 'Ditolak' : 'Menunggu'}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <h4 className={styles.historyTitle}>
                      <CalendarCheck size={15} /> Riwayat Presensi Terbaru
                    </h4>
                    {memberAttendance.length === 0 ? (
                      <div style={{ fontSize: '0.83rem', color: 'var(--color-text-muted)', padding: '0.6rem 0' }}>
                        Belum ada catatan presensi.
                      </div>
                    ) : (
                      <div className={styles.historyList}>
                        {memberAttendance.slice(0, 20).map((rec) => (
                          <div key={rec.id} className={styles.historyItem}>
                            <div className={styles.historyMain}>
                              <div className={styles.historyMeta}>
                                <span className={styles.historyDate}>{rec.date}</span>
                                {rec.checkInTime && (
                                  <span className={styles.historyContributor}>
                                    • Masuk {new Date(rec.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                  </span>
                                )}
                                {rec.checkOutTime && (
                                  <span className={styles.historyContributor}>
                                    • Pulang {new Date(rec.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                  </span>
                                )}
                              </div>
                              {rec.note && <span className={styles.historyDetails}>{rec.note}</span>}
                            </div>
                            <div className={styles.historySide}>
                              <span style={{
                                fontSize: '0.73rem',
                                fontWeight: 700,
                                padding: '0.2rem 0.55rem',
                                borderRadius: '9999px',
                                background: rec.status === 'HADIR' ? 'var(--color-success-light)' : rec.status === 'ALPA' ? 'var(--color-danger-light)' : '#fef3c7',
                                color: rec.status === 'HADIR' ? 'var(--color-success)' : rec.status === 'ALPA' ? 'var(--color-danger)' : '#d97706',
                              }}>
                                {rec.status}{rec.lateMinutes > 0 ? ` (${rec.lateMinutes}m)` : ''}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {portalTab === 'QUESTS' && (
                  <div className={styles.publicHistory}>
                    <h4 className={styles.historyTitle}>
                      <Award size={15} /> Misi Pemulihan Poin
                    </h4>
                    <div className={styles.historyList}>
                      {memberQuests.map((q) => (
                        <div key={q.id} className={styles.historyItem}>
                          <div className={styles.historyMain}>
                            <div className={styles.historyMeta}>
                              <span className={styles.historyDate}>{q.title}</span>
                              <span className={styles.historyContributor}>• Oleh {q.assignedBy}</span>
                            </div>
                            <span className={styles.historyDetails}>{q.description}</span>
                          </div>
                          <div className={styles.historySide}>
                            <span className={`${styles.historyPoints} ${styles.pointsPositive}`}>+{q.rewardPoints}</span>
                            <span style={{
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              padding: '0.2rem 0.5rem',
                              borderRadius: '9999px',
                              background: q.status === 'COMPLETED' ? 'var(--color-success-light)' : '#e0e7ff',
                              color: q.status === 'COMPLETED' ? 'var(--color-success)' : '#4338ca',
                            }}>
                              {q.status === 'COMPLETED' ? 'Selesai ✓' : q.status === 'CANCELLED' ? 'Batal' : 'Aktif'}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {checkError && (
            <motion.div
              className={styles.checkerNotFound}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
            >
              {checkNetworkError
                ? (language === 'id' ? 'Gagal terhubung ke server. Periksa koneksi internet Anda lalu coba lagi.' : 'Failed to connect to server. Check your connection and try again.')
                : t.landing.notFound}
            </motion.div>
          )}
        </motion.div>
      </section>

      {/* Footer */}
      <footer className={styles.footer}>
        <p>&copy; {new Date().getFullYear()} Poinkita • {t.landing.heroSubtitle}</p>
        <div style={{ marginTop: '0.5rem' }}>
          <CraftedCredit />
        </div>
      </footer>

      {/* Login Modal */}
      <Modal
        isOpen={activeModal === 'LOGIN'}
        onClose={() => setActiveModal(null)}
        title={t.auth.loginTitle}
      >
        <form onSubmit={handleLogin} className={styles.formBody}>
          {loginError && <div className={styles.formError}>{loginError}</div>}
          <Input
            label={t.auth.username}
            placeholder="admin"
            required
            value={loginUsername}
            onChange={(e) => setLoginUsername(e.target.value)}
            icon={<Users size={18} />}
          />
          <Input
            type="password"
            label={t.auth.password}
            placeholder="••••••••"
            required
            value={loginPassword}
            onChange={(e) => setLoginPassword(e.target.value)}
            icon={<Lock size={18} />}
          />
          <Button type="submit" variant="primary" isLoading={isLoginLoading} disabled={!isLoaded} className="w-full">
            <LogIn size={18} /> {!isLoaded ? (t.auth.dataLoading || 'Loading...') : t.auth.signIn}
          </Button>

          {false && (
          <>
          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', margin: '0.5rem 0' }}>
            <div style={{ flex: 1, height: '1px', background: 'var(--color-border)' }} />
            <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', textTransform: 'uppercase' }}>OR</span>
            <div style={{ flex: 1, height: '1px', background: 'var(--color-border)' }} />
          </div>

          <Button
            type="button"
            variant="secondary"
            className="w-full"
            onClick={handleBiometricLogin}
            disabled={!isLoaded}
          >
            <Fingerprint size={18} /> {t.auth.biometricLogin}
          </Button>
          </>
          )}
          <div className={styles.formLink}>
            {t.auth.alreadyHaveAccount ? "" : t.landing.registerBtn}
            <button type="button" className={styles.formLinkBtn} onClick={() => setActiveModal('REGISTER')}>
              {t.auth.createAccount}
            </button>
          </div>
          <div className={styles.helpSection}>
            <button
              type="button"
              className={styles.helpBtn}
              onClick={() => window.open('https://api.whatsapp.com/send?phone=6285157544004', '_blank')}
            >
              <CircleHelp size={14} /> {t.auth.needHelp}
            </button>
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: '0.25rem' }}>
            <CraftedCredit compact />
          </div>
        </form>
      </Modal>

      {/* Register Modal */}
      <Modal
        isOpen={activeModal === 'REGISTER'}
        onClose={() => setActiveModal(null)}
        title={t.auth.registerTitle}
      >
        <form onSubmit={handleRegister} className={styles.formBody}>
          {regError && <div className={styles.formError}>{regError}</div>}
          {regSuccess && <div className={styles.formSuccess}><CheckCircle2 size={18} /> {t.auth.accountCreated}</div>}

          <Input
            label={t.auth.name}
            placeholder="Full Name"
            required
            value={regName}
            onChange={(e) => setRegName(e.target.value)}
            disabled={regSuccess}
            icon={<Users size={18} />}
          />
          <Input
            label={t.auth.username}
            placeholder="username"
            required
            value={regUsername}
            onChange={(e) => setRegUsername(e.target.value)}
            disabled={regSuccess}
            icon={<Users size={18} />}
          />
          <Input
            type="email"
            label={t.auth.email}
            placeholder="yourname@example.com"
            required
            value={regEmail}
            onChange={(e) => setRegEmail(e.target.value)}
            disabled={regSuccess}
            icon={<Mail size={18} />}
          />
          <Input
            type="password"
            label={t.auth.password}
            placeholder="••••••••"
            required
            value={regPassword}
            onChange={(e) => setRegPassword(e.target.value)}
            disabled={regSuccess}
            icon={<Lock size={18} />}
          />
          <Input
            type="password"
            label={t.auth.confirmPassword}
            placeholder="••••••••"
            required
            value={regConfirmPassword}
            onChange={(e) => setRegConfirmPassword(e.target.value)}
            disabled={regSuccess}
            icon={<Lock size={18} />}
          />
          <Button type="submit" variant="primary" isLoading={isRegLoading} disabled={regSuccess || !isLoaded} className="w-full">
            <UserPlus size={18} /> {!isLoaded ? (t.auth.dataLoading || 'Loading...') : t.auth.createAccount}
          </Button>
          <div className={styles.formLink}>
            {t.auth.alreadyHaveAccount}
            <button type="button" className={styles.formLinkBtn} onClick={() => setActiveModal('LOGIN')}>
              {t.auth.signIn}
            </button>
          </div>
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: '0.25rem' }}>
            <CraftedCredit compact />
          </div>
        </form>
      </Modal>

      {/* Appeal Modal */}
      <Modal
        isOpen={isAppealModalOpen}
        onClose={() => setIsAppealModalOpen(false)}
        title={t.transactions.appealTitle}
      >
        <form onSubmit={handleAppealSubmit} className={styles.formBody}>
          {appealSuccess && (
            <div className={styles.formSuccess}>
              <CheckCircle2 size={18} /> {t.transactions.appealSuccess}
            </div>
          )}
          <div className={styles.appealInfo}>
            <MessageSquare size={20} />
            <p>{t.transactions.appealReason}</p>
          </div>
          <textarea
            className={styles.appealTextArea}
            placeholder="..."
            required
            value={appealReason}
            onChange={(e) => setAppealReason(e.target.value)}
            disabled={appealSuccess}
            rows={4}
          />

          <div className={styles.evidenceSection}>
            <label className={styles.evidenceLabel}>
              <ImageIcon size={16} /> {t.transactions.evidence || 'Evidence (Optional)'}
            </label>

            {isCompressing ? (
              <div className={styles.compressingStatus}>
                <Loader2 size={20} className={styles.compressingIcon} />
                <span>{t.transactions.compressing || 'Compressing photo...'}</span>
              </div>
            ) : appealEvidence ? (
              <div className={styles.previewContainer}>
                <img src={appealEvidence} alt="Evidence Preview" className={styles.previewImage} />
                <button
                  type="button"
                  className={styles.removeBtn}
                  onClick={() => setAppealEvidence(null)}
                >
                  <X size={14} />
                </button>
              </div>
            ) : (
              <label className={styles.uploadBox}>
                <Camera size={24} />
                <p>{t.transactions.uploadLabel}</p>
                <span>{t.transactions.uploadHint}</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleFileChange}
                  style={{ display: 'none' }}
                />
              </label>
            )}
          </div>
          <Button type="submit" variant="primary" isLoading={appealSuccess || isCompressing} disabled={appealSuccess || isCompressing} className="w-full">
            <Scale size={18} /> {t.transactions.submitAppeal}
          </Button>
        </form>
      </Modal>

      {/* QR Scanner Modal for Student Card */}
      <QrScannerModal
        isOpen={isQrScanOpen}
        onClose={() => setIsQrScanOpen(false)}
        onScanSuccess={(decoded) => setCheckId(decoded)}
      />

      {/* Online Leave Request Modal */}
      <Modal
        isOpen={isLeaveModalOpen}
        onClose={() => setIsLeaveModalOpen(false)}
        title={language === 'id' ? 'Ajukan Izin / Sakit Online' : 'Submit Leave / Sick Request'}
      >
        <form onSubmit={handleLeaveSubmit} className={styles.formBody}>
          {leaveSuccess && (
            <div className={styles.formSuccess}>
              <CheckCircle2 size={18} /> Pengajuan izin berhasil dikirim &amp; menunggu persetujuan guru!
            </div>
          )}
          {leaveError && <div className={styles.formError}>{leaveError}</div>}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <div>
              <label className={styles.textareaLabel}>Jenis</label>
              <select
                value={leaveType}
                onChange={(e) => setLeaveType(e.target.value as 'IZIN' | 'SAKIT')}
                disabled={leaveSuccess}
                style={{
                  width: '100%',
                  padding: '0.6rem 0.75rem',
                  borderRadius: '8px',
                  border: '1px solid var(--color-border)',
                  background: 'var(--color-surface)',
                  color: 'var(--color-text-main)',
                }}
              >
                <option value="IZIN">Izin</option>
                <option value="SAKIT">Sakit</option>
              </select>
            </div>
            <Input
              type="date"
              label="Tanggal"
              value={leaveDate}
              onChange={(e) => setLeaveDate(e.target.value)}
              disabled={leaveSuccess}
              required
            />
          </div>

          <div className={styles.textareaGroup}>
            <label className={styles.textareaLabel}>Alasan / Keterangan</label>
            <textarea
              className={styles.textarea}
              placeholder="Contoh: Demam tinggi, surat dokter terlampir"
              required
              rows={3}
              value={leaveReason}
              onChange={(e) => setLeaveReason(e.target.value)}
              disabled={leaveSuccess}
            />
          </div>

          <div className={styles.evidenceGroup}>
            <label className={styles.textareaLabel}>Foto Surat Keterangan (Opsional)</label>
            {leaveEvidence ? (
              <div className={styles.evidencePreview}>
                <img src={leaveEvidence} alt="Surat Keterangan" className={styles.previewImg} />
                <button
                  type="button"
                  className={styles.removeBtn}
                  onClick={() => setLeaveEvidence(null)}
                >
                  <X size={14} />
                </button>
              </div>
            ) : (
              <label className={styles.uploadBox}>
                <Camera size={24} />
                <p>Unggah foto surat izin / surat dokter</p>
                <span>Format gambar, otomatis dikompres</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleLeaveFileChange}
                  style={{ display: 'none' }}
                />
              </label>
            )}
          </div>

          <Button type="submit" variant="primary" isLoading={isLeaveSubmitting || isCompressing} disabled={leaveSuccess || isCompressing} className="w-full">
            <FilePlus2 size={17} /> Kirim Pengajuan
          </Button>
        </form>
      </Modal>

      {/* Rules Modal */}
      <Modal
        isOpen={isRulesModalOpen}
        onClose={() => setIsRulesModalOpen(false)}
        title={t.rules.title}
      >
        <div className={styles.rulesList}>
          {memberRules.length > 0 ? (
            memberRules.map(rule => (
              <div key={rule.id} className={styles.ruleItem}>
                <div className={styles.ruleHeader}>
                  <div className={styles.ruleContent}>
                    <span className={styles.ruleCode}>{rule.id}</span>
                    <span className={styles.ruleName}>{rule.description}</span>
                  </div>
                  <span className={`${styles.ruleBadge} ${rule.points >= 0 ? styles.pointsPositive : styles.pointsNegative}`}>
                    {rule.points >= 0 ? '+' : ''}{rule.points} {t.transactions.pts}
                  </span>
                </div>
              </div>
            ))
          ) : (
            <div className={styles.noData}>{t.rules.noRules || 'No rules available.'}</div>
          )}
        </div>
      </Modal>
      {/* Pricing Modal */}
      <Modal
        isOpen={activeModal === 'PRICING'}
        onClose={() => setActiveModal(null)}
        title={t.landing.pricing || 'Pricing'}
        maxWidth="1000px"
      >
        <div className={styles.pricingModalContent}>
          <div className={styles.pricingGrid}>
            {/* Starter Plan */}
            <div className={`${styles.pricingCard} ${styles.cardStarter}`}>
              <div className={styles.tierHeader}>
                <div className={`${styles.tierIconWrapper} ${styles.iconStarter}`}>
                  <ShieldCheck size={28} className={styles.tierIcon} />
                </div>
                <h3 className={styles.tierName}>Starter</h3>
                <div className={styles.tierPrice}>
                  <span className={styles.currency}>Rp</span>
                  <span className={styles.amount}>0</span>
                  <span className={styles.period}>/gratis</span>
                </div>
              </div>
              <ul className={styles.featureList}>
                <li><CheckCircle2 size={16} className={styles.checkIcon} /><span>Kapasitas: <b>Hingga 20 Member</b></span></li>
                <li><CheckCircle2 size={16} className={styles.checkIcon} /><span>Kontributor: <b>Single Admin</b></span></li>
                <li><XCircle size={16} className={styles.timesIcon} /><span className={styles.disabledFeature}>Bukti Transaksi</span></li>
                <li><CheckCircle2 size={16} className={styles.checkIcon} /><span>Laporan & Arsip: <b>Di Landing Page</b></span></li>
                <li><XCircle size={16} className={styles.timesIcon} /><span className={styles.disabledFeature}>Notifikasi</span></li>
                <li><XCircle size={16} className={styles.timesIcon} /><span className={styles.disabledFeature}>Fitur Banding</span></li>
              </ul>
            </div>

            {/* Pro Plan */}
            <div className={`${styles.pricingCard} ${styles.popularPlan} ${styles.cardPro}`}>
              <div className={styles.popularBadge}>Populer</div>
              <div className={styles.tierHeader}>
                <div className={`${styles.tierIconWrapper} ${styles.iconPro}`}>
                  <Zap size={28} className={styles.tierIcon} />
                </div>
                <h3 className={styles.tierName}>Pro</h3>
                <div className={styles.tierPrice}>
                  <span className={styles.currency}>Rp</span>
                  <span className={styles.amount}>500</span>
                  <span className={styles.thousands}>rb</span>
                  <span className={styles.period}>/tahun</span>
                </div>
              </div>
              <ul className={styles.featureList}>
                <li><CheckCircle2 size={16} className={styles.checkIcon} /><span>Kapasitas: <b>Hingga 250 Member</b></span></li>
                <li><CheckCircle2 size={16} className={styles.checkIcon} /><span>Kontributor: <b>Hingga 5 Admin</b></span></li>
                <li><CheckCircle2 size={16} className={styles.checkIcon} /><span>Bukti Transaksi: <b>Foto/Gambar</b></span></li>
                <li><CheckCircle2 size={16} className={styles.checkIcon} /><span>Laporan & Arsip: <b>Export Excel</b></span></li>
                <li><CheckCircle2 size={16} className={styles.checkIcon} /><span>Notifikasi: <b>Email</b></span></li>
                <li><CheckCircle2 size={16} className={styles.checkIcon} /><span>Fitur Banding: <b>Tersedia</b></span></li>
              </ul>
            </div>

            {/* Enterprise Plan */}
            <div className={`${styles.pricingCard} ${styles.cardEnterprise}`}>
              <div className={styles.tierHeader}>
                <div className={`${styles.tierIconWrapper} ${styles.iconEnterprise}`}>
                  <Users size={28} className={styles.tierIcon} />
                </div>
                <h3 className={styles.tierName}>Enterprise</h3>
                <div className={styles.tierPrice}>
                  <span className={styles.currency}>Rp</span>
                  <span className={styles.amount}>1,3</span>
                  <span className={styles.thousands}>jt</span>
                  <span className={styles.period}>/tahun</span>
                </div>
              </div>
              <ul className={styles.featureList}>
                <li><CheckCircle2 size={16} className={styles.checkIcon} /><span>Kapasitas: <b>Unlimited</b></span></li>
                <li><CheckCircle2 size={16} className={styles.checkIcon} /><span>Kontributor: <b>Unlimited</b></span></li>
                <li><CheckCircle2 size={16} className={styles.checkIcon} /><span>Bukti Transaksi: <b>Foto & PDF</b></span></li>
                <li><CheckCircle2 size={16} className={styles.checkIcon} /><span>Laporan & Arsip: <b>Excel, PDF, Cetak</b></span></li>
                <li><CheckCircle2 size={16} className={styles.checkIcon} /><span>Notifikasi: <b>WhatsApp Gateway</b></span></li>
                <li><CheckCircle2 size={16} className={styles.checkIcon} /><span>Fitur Banding: <b>Tersedia</b></span></li>
              </ul>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default function LandingPage() {
  return (
    <Suspense fallback={<div className={styles.loadingScreen}>Loading...</div>}>
      <LandingContent />
    </Suspense>
  );
}
