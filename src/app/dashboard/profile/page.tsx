'use client';

import React, { useState, useEffect } from 'react';
import { useStore } from '@/lib/context/StoreContext';
import { useLanguage } from '@/lib/context/LanguageContext';
import { useDialog } from '@/components/ui/ConfirmDialog';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Save, CheckCircle2, UserPlus, Users, Edit3, Trash2, FileSpreadsheet, Download, Moon, Sun, Fingerprint, Lock, Zap } from 'lucide-react';
import * as XLSX from 'xlsx';
import { User, UserRole } from '@/lib/store';
import { useTheme } from '@/lib/context/ThemeContext';

const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;

export default function AccountSettingsPage() {
    const { currentUser, updateUser, deleteUser, registerUser, registerUsers, users, generateId, syncStatus } = useStore();
    const { t, language } = useLanguage();
    const { alert, confirm } = useDialog();
    const { theme, toggleTheme } = useTheme();

    const [activeTab, setActiveTab] = useState<'profile' | 'register' | 'manage'>('profile');

    // Profile State (strictly personal info, decoupled from password)
    const [profileData, setProfileData] = useState({
        name: '',
        username: '',
        email: '',
        phone: ''
    });
    const [isProfileLoading, setIsProfileLoading] = useState(false);
    const [isProfileSuccess, setIsProfileSuccess] = useState(false);

    // Separate Password Change State
    const [passwordData, setPasswordData] = useState({
        currentPassword: '',
        newPassword: '',
        confirmNewPassword: '',
    });
    const [isPasswordLoading, setIsPasswordLoading] = useState(false);
    const [isPasswordSuccess, setIsPasswordSuccess] = useState(false);

    // UX Preference: Fast Route Transitions
    const [fastTransition, setFastTransition] = useState(false);
    const [awaitingSyncType, setAwaitingSyncType] = useState<'profile' | 'password' | null>(null);

    // Register State
    const [registerData, setRegisterData] = useState({
        name: '',
        username: '',
        password: '',
        role: 'CONTRIBUTOR' as UserRole,
        email: '',
        phone: ''
    });
    const [isRegisterLoading, setIsRegisterLoading] = useState(false);

    const generateRandomPassword = () => {
        const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*";
        let password = "";
        for (let i = 0; i < 10; i++) {
            password += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        return password;
    };

    const handleGenerateRandomPassword = () => {
        setRegisterData(prev => ({ ...prev, password: generateRandomPassword() }));
    };

    // Manage Users State
    const [editingUser, setEditingUser] = useState<User | null>(null);
    const [editUserData, setEditUserData] = useState({ name: '', username: '', password: '', email: '', phone: '' });
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);

    useEffect(() => {
        if (!currentUser) return;
        const timer = window.setTimeout(() => {
            setProfileData({
                name: currentUser.name || '',
                username: currentUser.username || '',
                email: currentUser.email || '',
                phone: currentUser.phone || ''
            });
        }, 0);
        return () => window.clearTimeout(timer);
    }, [currentUser]);

    useEffect(() => {
        const timer = window.setTimeout(() => {
            try {
                setFastTransition(localStorage.getItem('poinkita_fast_transition') === 'true');
            } catch {
                // ignore storage read error
            }
        }, 0);
        return () => window.clearTimeout(timer);
    }, []);

    const handleToggleFastTransition = () => {
        const nextVal = !fastTransition;
        setFastTransition(nextVal);
        try {
            localStorage.setItem('poinkita_fast_transition', nextVal ? 'true' : 'false');
        } catch {
            // ignore storage write error
        }
    };

    useEffect(() => {
        if (!awaitingSyncType) return;
        if (syncStatus === 'saved') {
            const doneTimer = window.setTimeout(() => {
                if (awaitingSyncType === 'profile') {
                    setIsProfileLoading(false);
                    setIsProfileSuccess(true);
                    window.setTimeout(() => setIsProfileSuccess(false), 3000);
                    alert({ title: t.common.success, message: t.auth.profileUpdated || "Profile updated successfully!", variant: 'success' });
                } else {
                    setIsPasswordLoading(false);
                    setIsPasswordSuccess(true);
                    setPasswordData({ currentPassword: '', newPassword: '', confirmNewPassword: '' });
                    window.setTimeout(() => setIsPasswordSuccess(false), 3000);
                    alert({
                        title: t.common.success,
                        message: language === 'id' ? 'Kata sandi berhasil diperbarui!' : 'Password updated successfully!',
                        variant: 'success'
                    });
                }
                setAwaitingSyncType(null);
            }, 0);
            return () => window.clearTimeout(doneTimer);
        }
        if (syncStatus === 'error') {
            const errTimer = window.setTimeout(() => {
                setIsProfileLoading(false);
                setIsPasswordLoading(false);
                setAwaitingSyncType(null);
                alert({
                    title: t.common.error,
                    message: language === 'id'
                        ? 'Gagal menyinkronkan ke server. Periksa koneksi lalu coba lagi.'
                        : 'Failed to sync changes to server. Please check your connection and try again.',
                    variant: 'danger'
                });
            }, 0);
            return () => window.clearTimeout(errTimer);
        }
    }, [syncStatus, awaitingSyncType, alert, language, t.auth.profileUpdated, t.common.error, t.common.success]);

    const handleSaveProfile = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!currentUser) return;

        if (!USERNAME_REGEX.test(profileData.username)) {
            alert({ title: "Error", message: t.auth.usernameInvalid, variant: 'danger' });
            return;
        }

        const hasChanges =
            profileData.name !== (currentUser.name || '') ||
            profileData.username !== (currentUser.username || '') ||
            profileData.email !== (currentUser.email || '') ||
            profileData.phone !== (currentUser.phone || '');

        if (!hasChanges) {
            setIsProfileSuccess(true);
            window.setTimeout(() => setIsProfileSuccess(false), 2500);
            return;
        }

        setIsProfileLoading(true);
        setIsProfileSuccess(false);
        setAwaitingSyncType('profile');
        updateUser(currentUser.id, {
            name: profileData.name,
            username: profileData.username,
            email: profileData.email,
            phone: profileData.phone
        });
    };

    const handleChangePassword = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!currentUser) return;

        if (passwordData.currentPassword !== currentUser.password) {
            alert({
                title: t.common.error,
                message: language === 'id' ? 'Kata sandi saat ini tidak sesuai.' : 'Current password is incorrect.',
                variant: 'danger'
            });
            return;
        }

        if (passwordData.newPassword.length < 4) {
            alert({
                title: t.common.error,
                message: language === 'id' ? 'Kata sandi baru minimal 4 karakter.' : 'New password must be at least 4 characters.',
                variant: 'danger'
            });
            return;
        }

        if (passwordData.newPassword !== passwordData.confirmNewPassword) {
            alert({ title: t.common.error, message: t.auth.passwordsDoNotMatch || "Passwords do not match.", variant: 'danger' });
            return;
        }

        if (passwordData.newPassword === currentUser.password) {
            alert({
                title: t.common.error,
                message: language === 'id' ? 'Kata sandi baru sama dengan kata sandi saat ini.' : 'New password must be different from current password.',
                variant: 'warning'
            });
            return;
        }

        setIsPasswordLoading(true);
        setIsPasswordSuccess(false);
        setAwaitingSyncType('password');
        updateUser(currentUser.id, { password: passwordData.newPassword });
    };

    const handleRegister = (e: React.FormEvent) => {
        e.preventDefault();
        setIsRegisterLoading(true);

        if (users.some(u => u.username === registerData.username)) {
            alert({ title: "Error", message: t.auth.usernameTaken, variant: 'danger' });
            setIsRegisterLoading(false);
            return;
        }

        if (!USERNAME_REGEX.test(registerData.username)) {
            alert({ title: "Error", message: t.auth.usernameInvalid, variant: 'danger' });
            setIsRegisterLoading(false);
            return;
        }

        setTimeout(async () => {
            const newUser = {
                id: generateId('USR'),
                name: registerData.name,
                username: registerData.username,
                password: registerData.password,
                role: registerData.role,
                email: registerData.email,
                phone: registerData.phone
            };
            registerUser(newUser);
            setIsRegisterLoading(false);
            setRegisterData({ name: '', username: '', password: '', role: 'CONTRIBUTOR', email: '', phone: '' });
            await alert({
                title: t.auth.registerTitle,
                message: t.auth.accountCreated,
                variant: 'success'
            });
            setActiveTab('manage');
        }, 800);
    };

    const handleImportExcel = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = (evt) => {
            try {
                const bstr = evt.target?.result;
                const wb = XLSX.read(bstr, { type: 'binary' });
                const wsname = wb.SheetNames[0];
                const ws = wb.Sheets[wsname];
                const data = XLSX.utils.sheet_to_json(ws) as any[];

                const importedUsers: User[] = [];
                const importedCredentials: { name: string, username: string, password: string }[] = [];

                data.forEach((row) => {
                    const name = row.Name || row.Nama || row.name || row.nama;
                    const username = row.Username || row["Nama Pengguna"] || row.username || row.nama_pengguna;
                    const email = row.Email || row.email;
                    const phone = row.Phone || row["Nomor Telepon"] || row.phone || row.no_telp;
                    const role = (row.Role || row.Peran || 'CONTRIBUTOR').toUpperCase() as UserRole;

                    if (!name || !username) return;
                    if (!USERNAME_REGEX.test(username)) return;
                    if (users.some(u => u.username === username) || importedUsers.some(u => u.username === username)) return;

                    const password = generateRandomPassword();
                    const newUser: User = {
                        id: generateId('USR'),
                        name,
                        username,
                        password,
                        role,
                        email: email || '',
                        phone: phone || ''
                    };

                    importedUsers.push(newUser);
                    importedCredentials.push({ name, username, password });
                });

                if (importedUsers.length > 0) {
                    registerUsers(importedUsers);
                    alert({
                        title: "Import Success",
                        message: t.auth.importUserSuccess.replace('{0}', importedUsers.length.toString()),
                        variant: 'success'
                    });

                    // Automatically download the credentials file
                    const wsCreds = XLSX.utils.json_to_sheet(importedCredentials);
                    const wbCreds = XLSX.utils.book_new();
                    XLSX.utils.book_append_sheet(wbCreds, wsCreds, "Credentials");
                    XLSX.writeFile(wbCreds, `Poinkita_New_User_Credentials_${new Date().getTime()}.xlsx`);

                    setActiveTab('manage');
                } else {
                    alert({
                        title: "Import Failed",
                        message: t.auth.noValidUserData || "No valid and unique user data found.",
                        variant: 'danger'
                    });
                }
            } catch (error) {
                console.error("Excel Import Error:", error);
                alert({ title: t.common.error, message: t.transactions?.processImageError || "Failed to process Excel file.", variant: 'danger' });
            }
            if (e.target) e.target.value = '';
        };
        reader.readAsBinaryString(file);
    };

    const downloadUserTemplate = () => {
        const templateData = [
            { Nama: "John Doe", Username: "johndoe", Email: "john@example.com", "Nomor Telepon": "081234567890", Peran: "CONTRIBUTOR" },
            { Nama: "Jane Admin", Username: "janeadmin", Email: "jane@example.com", "Nomor Telepon": "081298765432", Peran: "ADMIN" },
        ];
        const ws = XLSX.utils.json_to_sheet(templateData);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Users Template");
        XLSX.writeFile(wb, "Poinkita_User_Template.xlsx");
    };

    const handleDeleteUser = async (user: User) => {
        const ok = await confirm({
            title: t.auth.deleteUserConfirm,
            message: `Account: ${user.name} (${user.username})`,
            variant: 'danger' as const,
            confirmLabel: t.common.delete,
            cancelLabel: t.common.cancel
        });

        if (ok) {
            deleteUser(user.id);
            alert({ title: "Success", message: t.auth.userDeleted, variant: 'success' });
        }
    };

    const handleOpenEdit = (user: User) => {
        setEditingUser(user);
        setEditUserData({
            name: user.name || '',
            username: user.username || '',
            password: '',
            email: user.email || '',
            phone: user.phone || ''
        });
        setIsEditModalOpen(true);
    };

    const handleSaveEditUser = () => {
        if (!editingUser) return;
        if (!USERNAME_REGEX.test(editUserData.username)) {
            alert({ title: "Error", message: t.auth.usernameInvalid, variant: 'danger' });
            return;
        }
        const updates: Partial<User> = {
            name: editUserData.name,
            username: editUserData.username,
            email: editUserData.email,
            phone: editUserData.phone,
        };
        if (editUserData.password.trim().length > 0) {
            updates.password = editUserData.password;
        }
        updateUser(editingUser.id, updates);
        setIsEditModalOpen(false);
        setEditingUser(null);
        alert({ title: "Success", message: t.auth.editUserSuccess, variant: 'success' });
    };

    const handleEnableBiometric = async () => {
        if (typeof window === 'undefined' || !window.PublicKeyCredential) {
            alert({ title: "Not Supported", message: t.auth.biometricNotSupported || "Biometric is not supported on this browser.", variant: 'info' });
            return;
        }

        try {
            const available = await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
            if (!available) {
                alert({ title: "Hardware Required", message: t.auth.biometricHardwareNotFound || "Biometric hardware not found or not supported on this device.", variant: 'info' });
                return;
            }

            const challenge = new Uint8Array(32);
            window.crypto.getRandomValues(challenge);

            // RP ID must match the domain exactly. Defaulting to window.location.hostname
            const rpId = window.location.hostname;

            const credential = await navigator.credentials.create({
                publicKey: {
                    challenge,
                    rp: {
                        name: "Poinkita",
                        id: rpId
                    },
                    user: {
                        id: Uint8Array.from(currentUser?.id || 'user', c => c.charCodeAt(0)),
                        name: currentUser?.username || 'user',
                        displayName: currentUser?.name || 'User'
                    },
                    pubKeyCredParams: [
                        { alg: -7, type: "public-key" }, // ES256
                        { alg: -257, type: "public-key" } // RS256
                    ],
                    authenticatorSelection: {
                        userVerification: "required",
                        residentKey: "required",
                        requireResidentKey: true
                    },
                    timeout: 60000
                }
            }) as PublicKeyCredential;

            if (credential) {
                updateUser(currentUser!.id, {
                    biometricEnabled: true,
                    biometricId: credential.id
                });
                alert({ title: "Success", message: t.auth.biometricSuccess, variant: 'success' });
            }
        } catch (err) {
            console.error("Biometric registration error:", err);
            if ((err as any).name !== 'NotAllowedError') {
                alert({ title: "Error", message: t.auth.biometricFailed, variant: 'danger' });
            }
        }
    };

    const handleDisableBiometric = () => {
        updateUser(currentUser!.id, { biometricEnabled: false });
        alert({ title: "Removed", message: t.auth.biometricDisabledMessage || "Biometric login disabled.", variant: 'info' });
    };

    if (!currentUser) {
        return <div className="p-8 text-center text-gray-500">{t.auth.loginToViewSettings || "Please login to view settings."}</div>;
    }

    const isAdmin = currentUser.role === 'ADMIN';

    return (
        <div style={{ maxWidth: '800px', margin: '0 auto', padding: '1rem', width: '100%', boxSizing: 'border-box' }}>
            <div style={{ marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                <div style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '50%',
                    background: 'var(--color-primary)',
                    color: 'white',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '1.25rem'
                }}>
                    <Users size={20} />
                </div>
                <h1 style={{ fontSize: '1.5rem', fontWeight: 'bold' }}>{t.sidebar.accountSettings || 'Account Settings'}</h1>
            </div>

            {isAdmin && (
                <div style={{ display: 'flex', gap: '0.25rem', marginBottom: '1.5rem', borderBottom: '1px solid var(--color-border)', overflowX: 'auto', WebkitOverflowScrolling: 'touch' as any }}>
                    <button
                        onClick={() => setActiveTab('profile')}
                        style={{
                            padding: '0.6rem 0.75rem',
                            whiteSpace: 'nowrap' as const,
                            fontSize: '0.85rem',
                            border: 'none',
                            background: 'none',
                            borderBottom: activeTab === 'profile' ? '2px solid var(--color-primary)' : '2px solid transparent',
                            color: activeTab === 'profile' ? 'var(--color-primary)' : 'var(--color-text-muted)',
                            fontWeight: activeTab === 'profile' ? 'bold' : 'normal',
                            cursor: 'pointer'
                        }}
                    >
                        {t.auth.myProfile || 'My Profile'}
                    </button>
                    <button
                        onClick={() => setActiveTab('register')}
                        style={{
                            padding: '0.6rem 0.75rem',
                            whiteSpace: 'nowrap' as const,
                            fontSize: '0.85rem',
                            border: 'none',
                            background: 'none',
                            borderBottom: activeTab === 'register' ? '2px solid var(--color-primary)' : '2px solid transparent',
                            color: activeTab === 'register' ? 'var(--color-primary)' : 'var(--color-text-muted)',
                            fontWeight: activeTab === 'register' ? 'bold' : 'normal',
                            cursor: 'pointer'
                        }}
                    >
                        {t.auth.registerTitle || 'Create New Account'}
                    </button>
                    <button
                        onClick={() => setActiveTab('manage')}
                        style={{
                            padding: '0.6rem 0.75rem',
                            whiteSpace: 'nowrap' as const,
                            fontSize: '0.85rem',
                            border: 'none',
                            background: 'none',
                            borderBottom: activeTab === 'manage' ? '2px solid var(--color-primary)' : '2px solid transparent',
                            color: activeTab === 'manage' ? 'var(--color-primary)' : 'var(--color-text-muted)',
                            fontWeight: activeTab === 'manage' ? 'bold' : 'normal',
                            cursor: 'pointer'
                        }}
                    >
                        {t.auth.manageAccounts || 'Manage Accounts'}
                    </button>
                </div>
            )}

            {activeTab === 'profile' && (
                <>
                <Card>
                    <CardHeader>
                        <CardTitle>{t.auth.name || 'Personal Information'}</CardTitle>
                        <CardDescription>{t.auth.updateProfileDesc || "Update your display name and contact credentials."}</CardDescription>
                    </CardHeader>
                    <form onSubmit={handleSaveProfile}>
                        <CardContent style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(250px, 100%), 1fr))', gap: '1.25rem' }}>
                                <Input
                                    label={t.auth.name || 'Full Name'}
                                    value={profileData.name}
                                    onChange={(e) => setProfileData({ ...profileData, name: e.target.value })}
                                    required
                                />
                                <Input
                                    label={t.auth.username || 'Username'}
                                    value={profileData.username}
                                    onChange={(e) => setProfileData({ ...profileData, username: e.target.value })}
                                    required
                                />
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(250px, 100%), 1fr))', gap: '1.25rem' }}>
                                <Input
                                    label={t.auth.email || 'Email Address'}
                                    type="email"
                                    placeholder="admin@example.com"
                                    value={profileData.email}
                                    onChange={(e) => setProfileData({ ...profileData, email: e.target.value })}
                                />
                                <Input
                                    label={t.auth.phone || 'Phone Number'}
                                    type="tel"
                                    placeholder="081234567890"
                                    value={profileData.phone}
                                    onChange={(e) => setProfileData({ ...profileData, phone: e.target.value })}
                                />
                            </div>

                            <div style={{ borderTop: '1px solid var(--color-border)', margin: '0.5rem 0', paddingTop: '1rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
                                <div>
                                    <h4 className="font-semibold text-lg">{theme === 'light' ? 'Dark Mode' : 'Light Mode'}</h4>
                                    <p className="text-sm text-gray-500">{t.auth.themeDesc || "Switch between light and dark themes."}</p>
                                </div>
                                <Button
                                    type="button"
                                    onClick={toggleTheme}
                                    variant="secondary"
                                    style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
                                >
                                    {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
                                    {theme === 'light' ? (t.auth.enableDarkMode || "Enable Dark Mode") : (t.auth.enableLightMode || "Enable Light Mode")}
                                </Button>
                            </div>

                            <div style={{ borderTop: '1px solid var(--color-border)', margin: '0.5rem 0', paddingTop: '1rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
                                <div>
                                    <h4 className="font-semibold text-lg">
                                        {language === 'id' ? 'Mode Transisi Cepat' : 'Fast Navigation Mode'}
                                    </h4>
                                    <p className="text-sm text-gray-500">
                                        {language === 'id'
                                            ? 'Lewati tirai transisi saat berpindah antar halaman dashboard.'
                                            : 'Skip route transition curtains when switching between dashboard pages.'}
                                    </p>
                                </div>
                                <Button
                                    type="button"
                                    onClick={handleToggleFastTransition}
                                    variant={fastTransition ? 'primary' : 'secondary'}
                                    style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
                                >
                                    <Zap size={16} />
                                    {fastTransition
                                        ? (language === 'id' ? 'Aktif (Tanpa Jeda)' : 'Enabled (Instant)')
                                        : (language === 'id' ? 'Normal (Seimbang)' : 'Normal (Balanced)')}
                                </Button>
                            </div>

                            {false && (
                            <div style={{ borderTop: '1px solid var(--color-border)', margin: '0.5rem 0', paddingTop: '1rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
                                <div>
                                    <h4 className="font-semibold text-lg" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                        <Fingerprint size={18} /> {t.auth.biometricLogin}
                                    </h4>
                                    <p className="text-sm text-gray-500">{t.auth.biometricDesc}</p>
                                </div>
                                <Button
                                    type="button"
                                    onClick={currentUser?.biometricEnabled ? handleDisableBiometric : handleEnableBiometric}
                                    variant={currentUser?.biometricEnabled ? "secondary" : "primary"}
                                    style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
                                >
                                    {currentUser?.biometricEnabled ? <CheckCircle2 size={16} /> : <Fingerprint size={16} />}
                                    {currentUser?.biometricEnabled ? t.auth.biometricSuccess.split(' ')[0] : t.auth.enableBiometric}
                                </Button>
                            </div>
                            )}
                        </CardContent>
                        <CardFooter style={{ justifyContent: 'flex-end', gap: '1rem', flexWrap: 'wrap' }}>
                            {isProfileSuccess && (
                                <span style={{ color: 'var(--color-success)', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.875rem' }}>
                                    <CheckCircle2 size={16} /> {language === 'id' ? 'Tersimpan!' : 'Saved!'}
                                </span>
                            )}
                            <Button type="submit" isLoading={isProfileLoading} className="flex items-center gap-2">
                                <Save size={16} /> {t.common.save}
                            </Button>
                        </CardFooter>
                    </form>
                </Card>

                <Card style={{ marginTop: '1.25rem' }}>
                    <CardHeader>
                        <CardTitle style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <Lock size={18} /> {language === 'id' ? 'Keamanan & Ubah Kata Sandi' : 'Security & Change Password'}
                        </CardTitle>
                        <CardDescription>
                            {language === 'id'
                                ? 'Masukkan kata sandi saat ini untuk mengubah kata sandi akun Anda.'
                                : 'Verify your current password before setting a new password.'}
                        </CardDescription>
                    </CardHeader>
                    <form onSubmit={handleChangePassword}>
                        <CardContent style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                            <Input
                                label={language === 'id' ? 'Kata Sandi Saat Ini' : 'Current Password'}
                                type="password"
                                placeholder="••••••••"
                                value={passwordData.currentPassword}
                                onChange={(e) => setPasswordData({ ...passwordData, currentPassword: e.target.value })}
                                required
                            />
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(250px, 100%), 1fr))', gap: '1.25rem' }}>
                                <Input
                                    label={language === 'id' ? 'Kata Sandi Baru' : 'New Password'}
                                    type="password"
                                    placeholder="••••••••"
                                    value={passwordData.newPassword}
                                    onChange={(e) => setPasswordData({ ...passwordData, newPassword: e.target.value })}
                                    required
                                />
                                <Input
                                    label={t.auth.confirmPassword || 'Confirm Password'}
                                    type="password"
                                    placeholder="••••••••"
                                    value={passwordData.confirmNewPassword}
                                    onChange={(e) => setPasswordData({ ...passwordData, confirmNewPassword: e.target.value })}
                                    required
                                />
                            </div>
                        </CardContent>
                        <CardFooter style={{ justifyContent: 'flex-end', gap: '1rem', flexWrap: 'wrap' }}>
                            {isPasswordSuccess && (
                                <span style={{ color: 'var(--color-success)', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.875rem' }}>
                                    <CheckCircle2 size={16} /> {language === 'id' ? 'Kata sandi diperbarui!' : 'Password updated!'}
                                </span>
                            )}
                            <Button type="submit" variant="secondary" isLoading={isPasswordLoading} className="flex items-center gap-2">
                                <Lock size={16} /> {language === 'id' ? 'Perbarui Kata Sandi' : 'Update Password'}
                            </Button>
                        </CardFooter>
                    </form>
                </Card>
                </>
            )}

            {activeTab === 'register' && (
                <Card>
                    <CardHeader>
                        <CardTitle>{t.auth.registerTitle}</CardTitle>
                        <CardDescription>{t.auth.registerDesc}</CardDescription>
                    </CardHeader>
                    <form onSubmit={handleRegister}>
                        <CardContent style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(250px, 100%), 1fr))', gap: '1.25rem' }}>
                                <Input
                                    label={t.auth.name}
                                    placeholder="e.g. John Doe"
                                    value={registerData.name}
                                    onChange={(e) => setRegisterData({ ...registerData, name: e.target.value })}
                                    required
                                />
                                <Input
                                    label={t.auth.username}
                                    placeholder="e.g. johndoe"
                                    value={registerData.username}
                                    onChange={(e) => setRegisterData({ ...registerData, username: e.target.value })}
                                    required
                                />
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(250px, 100%), 1fr))', gap: '1.25rem' }}>
                                <Input
                                    label={t.auth.email}
                                    type="email"
                                    placeholder="user@example.com"
                                    value={registerData.email}
                                    onChange={(e) => setRegisterData({ ...registerData, email: e.target.value })}
                                />
                                <Input
                                    label={t.auth.phone}
                                    type="tel"
                                    placeholder="0812..."
                                    value={registerData.phone}
                                    onChange={(e) => setRegisterData({ ...registerData, phone: e.target.value })}
                                />
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(250px, 100%), 1fr))', gap: '1.25rem' }}>
                                <Input
                                    label={t.auth.password}
                                    type="password"
                                    placeholder="••••••••"
                                    value={registerData.password}
                                    onChange={(e) => setRegisterData({ ...registerData, password: e.target.value })}
                                    required
                                />
                                <div className="flex flex-col gap-1" style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                                    <label className="text-sm font-medium text-gray-500">{t.auth.role}</label>
                                    <select
                                        className="p-2 border rounded-md"
                                        value={registerData.role}
                                        onChange={(e) => setRegisterData({ ...registerData, role: e.target.value as UserRole })}
                                        style={{
                                            padding: '0.75rem 0.875rem',
                                            borderRadius: 'var(--radius-md)',
                                            border: '1px solid var(--color-border)',
                                            background: 'var(--color-surface)',
                                            color: 'var(--color-text-main)',
                                            fontSize: '0.875rem'
                                        }}
                                    >
                                        <option value="ADMIN">{t.auth.admin}</option>
                                        <option value="CONTRIBUTOR">{t.auth.contributor}</option>
                                    </select>
                                </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginTop: '0.5rem' }}>
                                <Button
                                    type="button"
                                    variant="secondary"
                                    onClick={handleGenerateRandomPassword}
                                    style={{ fontSize: '0.8rem', padding: '0.5rem 0.75rem' }}
                                >
                                    {t.auth.generateRandomPassword}
                                </Button>
                                <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                                    {t.auth.randomPasswordDesc}
                                </span>
                            </div>
                        </CardContent>
                        <CardFooter style={{ justifyContent: 'space-between', borderTop: '1px solid var(--color-border)', paddingTop: '1.25rem', flexWrap: 'wrap', gap: '0.75rem' }}>
                            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                                <Button type="button" variant="secondary" onClick={downloadUserTemplate} className="flex items-center gap-2">
                                    <Download size={15} /> {t.auth.importUserTemplate}
                                </Button>
                                <label style={{ display: 'inline-block' }}>
                                    <input
                                        type="file"
                                        accept=".xlsx, .xls"
                                        onChange={handleImportExcel}
                                        style={{ display: 'none' }}
                                    />
                                    <div style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '0.5rem',
                                        padding: '0.75rem 1rem',
                                        borderRadius: 'var(--radius-md)',
                                        border: '1px solid var(--color-border)',
                                        background: 'var(--color-surface)',
                                        color: 'var(--color-text-main)',
                                        fontSize: '0.875rem',
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                        height: '100%',
                                        boxSizing: 'border-box'
                                    }}>
                                        <FileSpreadsheet size={16} style={{ color: '#107c10' }} />
                                        {t.common.importExcel}
                                    </div>
                                </label>
                            </div>
                            <Button type="submit" isLoading={isRegisterLoading} className="flex items-center gap-2">
                                <UserPlus size={16} /> {t.auth.createAccount}
                            </Button>
                        </CardFooter>
                    </form>
                </Card>
            )}

            {activeTab === 'manage' && (
                <Card>
                    <CardHeader>
                        <CardTitle>{t.auth.userList}</CardTitle>
                        <CardDescription>{t.auth.manageAccountsDesc || "Manage contributor and admin accounts."}</CardDescription>
                    </CardHeader>
                    <CardContent style={{ padding: 0 }}>
                        <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' as any }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem', minWidth: '500px' }}>
                                <thead style={{ background: 'var(--color-bg)', textAlign: 'left' }}>
                                    <tr>
                                        <th style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--color-border)' }}>{t.auth.name}</th>
                                        <th style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--color-border)' }}>{t.auth.username}</th>
                                        <th style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--color-border)' }}>{t.auth.role}</th>
                                        <th style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--color-border)' }}>{t.common.actions}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {users.filter(u => u.id !== currentUser.id).map(user => (
                                        <tr key={user.id} style={{ borderBottom: '1px solid var(--color-border)' }}>
                                            <td style={{ padding: '0.75rem 1rem' }}>
                                                <div style={{ fontWeight: 600 }}>{user.name}</div>
                                                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{user.email || '-'}</div>
                                            </td>
                                            <td style={{ padding: '0.75rem 1rem' }}>{user.username}</td>
                                            <td style={{ padding: '0.75rem 1rem' }}>
                                                <span style={{
                                                    padding: '0.25rem 0.5rem',
                                                    borderRadius: '4px',
                                                    background: user.role === 'ADMIN' ? 'var(--color-primary-bg)' : 'var(--color-surface)',
                                                    color: user.role === 'ADMIN' ? 'var(--color-primary)' : 'inherit',
                                                    fontSize: '0.75rem',
                                                    fontWeight: 'bold'
                                                }}>
                                                    {user.role}
                                                </span>
                                            </td>
                                            <td style={{ padding: '0.75rem 1rem' }}>
                                                <div style={{ display: 'flex', gap: '0.5rem' }}>
                                                    <Button variant="ghost" onClick={() => handleOpenEdit(user)} style={{ padding: '0.25rem' }} aria-label={`Edit ${user.name}`}>
                                                        <Edit3 size={15} />
                                                    </Button>
                                                    <Button variant="ghost" onClick={() => handleDeleteUser(user)} style={{ padding: '0.25rem', color: 'var(--color-danger)' }} aria-label={`Hapus ${user.name}`}>
                                                        <Trash2 size={15} />
                                                    </Button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </CardContent>
                </Card>
            )}

            {/* Edit User Modal */}
            <Modal
                isOpen={isEditModalOpen}
                onClose={() => setIsEditModalOpen(false)}
                title={t.auth.editUser}
                footer={
                    <>
                        <Button variant="secondary" onClick={() => setIsEditModalOpen(false)}>{t.common.cancel}</Button>
                        <Button onClick={handleSaveEditUser}>{t.common.save}</Button>
                    </>
                }
            >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: '1.25rem' }}>
                        <Input
                            label={t.auth.name}
                            value={editUserData.name}
                            onChange={(e) => setEditUserData({ ...editUserData, name: e.target.value })}
                        />
                        <Input
                            label={t.auth.username}
                            value={editUserData.username}
                            onChange={(e) => setEditUserData({ ...editUserData, username: e.target.value })}
                        />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: '1.25rem' }}>
                        <Input
                            label={t.auth.email}
                            value={editUserData.email}
                            onChange={(e) => setEditUserData({ ...editUserData, email: e.target.value })}
                        />
                        <Input
                            label={t.auth.phone}
                            value={editUserData.phone}
                            onChange={(e) => setEditUserData({ ...editUserData, phone: e.target.value })}
                        />
                    </div>
                    <Input
                        label={language === 'id' ? 'Kata Sandi Baru (Opsional)' : 'New Password (Optional)'}
                        type="password"
                        placeholder={language === 'id' ? 'Kosongkan jika tidak mengubah sandi' : 'Leave blank to keep current password'}
                        value={editUserData.password}
                        onChange={(e) => setEditUserData({ ...editUserData, password: e.target.value })}
                    />
                </div>
            </Modal>
        </div>
    );
}
