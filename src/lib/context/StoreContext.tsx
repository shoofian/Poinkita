'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { INITIAL_MEMBERS, INITIAL_RULES, INITIAL_USERS, INITIAL_WARNING_RULES, DEFAULT_ATTENDANCE_SETTINGS, Member, Rule, Transaction, User, AuditLog, Archive, ArchiveMember, WarningRule, Appeal, AppealStatus, AttendanceRecord, AttendanceSettings } from '@/lib/store';

/* eslint-disable react-hooks/set-state-in-effect */

interface StoreContextType {
    members: Member[];
    rules: Rule[];
    warningRules: WarningRule[];
    transactions: Transaction[];
    auditLogs: AuditLog[];
    archives: Archive[];
    users: User[];
    appeals: Appeal[];
    attendanceRecords: AttendanceRecord[];
    attendanceSettings: AttendanceSettings;
    currentUser: User | null;
    isLoaded: boolean;
    setCurrentUser: (user: User | null) => void;
    loginUser: (username: string, password: string) => { success: boolean; error?: string; user?: User };
    addMember: (member: Omit<Member, 'adminId'> & { adminId?: string }) => void;
    addMembers: (members: (Omit<Member, 'adminId'> & { adminId?: string })[]) => void;
    updateMemberPoints: (id: string, points: number) => void;
    deleteMember: (id: string) => void;
    deleteMembers: (ids: string[]) => void;
    addRule: (rule: Omit<Rule, 'adminId'> & { adminId?: string }) => void;
    addRules: (rules: (Omit<Rule, 'adminId'> & { adminId?: string })[]) => void;
    updateRule: (id: string, updates: Partial<Rule>) => void;
    deleteRule: (id: string) => void;
    deleteRules: (ids: string[]) => void;
    addWarningRule: (rule: Omit<WarningRule, 'adminId'> & { adminId?: string }) => void;
    updateWarningRule: (id: string, updates: Partial<WarningRule>) => void;
    deleteWarningRule: (id: string) => void;
    addTransaction: (transaction: Omit<Transaction, 'adminId'> & { adminId?: string }) => void;
    deleteTransaction: (id: string, reason?: string) => void;
    addAuditLogs: (logs: AuditLog[]) => void;
    createArchive: (title: string) => void;
    deleteArchive: (id: string) => void;
    registerUser: (user: User) => void;
    registerUsers: (users: User[]) => void;
    updateUser: (id: string, updates: Partial<User>) => void;
    deleteUser: (id: string) => void;
    addAppeal: (appeal: Omit<Appeal, 'id' | 'status' | 'timestamp'>) => void;
    updateAppealStatus: (id: string, status: AppealStatus, reason?: string) => void;
    deleteAppeal: (id: string) => void;
    updateMembers: (ids: string[], updates: Partial<Member>) => void;
    generateId: (prefix: 'USR' | 'MEM' | 'RUL' | 'TX' | 'ACT' | 'ARC' | 'WRN' | 'APL', type?: 'ACH' | 'VIO') => string;
    lookupMemberPublic: (id: string, birthDate: string) => Member | null;
    lookupUser: (id: string) => User | undefined;
    lookupLogsPublic: (memberId: string) => AuditLog[];
    lookupAppealsPublic: (memberId: string) => Appeal[];
    lookupRulesPublic: (adminId: string) => Rule[];
    upsertAttendanceRecord: (record: Omit<AttendanceRecord, 'adminId'> & { adminId?: string }) => void;
    deleteAttendanceRecord: (id: string) => void;
    saveAttendanceSettings: (updates: Partial<AttendanceSettings>) => void;
}

const StoreContext = createContext<StoreContextType | undefined>(undefined);

// Default Admin used for public registrations or as a fallback
const DEFAULT_ADMIN_ID = 'USR-20260210-001';

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [members, setMembers] = useState<Member[]>(INITIAL_MEMBERS);
    const [rules, setRules] = useState<Rule[]>(INITIAL_RULES);
    const [warningRules, setWarningRules] = useState<WarningRule[]>(INITIAL_WARNING_RULES);
    const [transactions, setTransactions] = useState<Transaction[]>([]);
    const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
    const [archives, setArchives] = useState<Archive[]>([]);
    const [users, setUsers] = useState<User[]>(INITIAL_USERS);
    const [appeals, setAppeals] = useState<Appeal[]>([]);
    const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([]);
    const [attendanceSettingsList, setAttendanceSettingsList] = useState<AttendanceSettings[]>([]);
    const [currentUser, setCurrentUser] = useState<User | null>(null);
    const [isLoaded, setIsLoaded] = useState(false);

    // Load from Server (API) on mount
    useEffect(() => {
        const loadStore = async () => {
            try {
                // 1. Fetch data from Server ID
                const response = await fetch('/api/data');
                if (!response.ok) throw new Error('Failed to fetch data');
                const serverData: {
                    members: Member[], rules: Rule[], warningRules: WarningRule[],
                    transactions: Transaction[], auditLogs: AuditLog[], archives: Archive[], users: User[], appeals: Appeal[],
                    attendanceRecords?: AttendanceRecord[], attendanceSettings?: AttendanceSettings[]
                } = await response.json();

                // 2. Check LocalStorage for migration/session
                const storedCurrentUser = localStorage.getItem('currentUser');
                const storedMembers = localStorage.getItem('members');
                const storedTransactions = localStorage.getItem('transactions');

                // Helper to check if we should migrate: 
                // If Server has no transactions but LocalStorage does, likely we need to push LocalStorage to Server.
                // Or if Server members are just default but LocalStorage has more.
                let dataToUse = serverData;
                let shoudMigrate = false;

                // Simple heuristic: If server transactions are empty AND local transactions exist, use local and push.
                if (serverData.transactions.length === 0 && storedTransactions) {
                    const localTx = JSON.parse(storedTransactions);
                    if (Array.isArray(localTx) && localTx.length > 0) {
                        shoudMigrate = true;
                    }
                }

                if (shoudMigrate) {
                    console.log('Migrating LocalStorage to Server...');
                    const parse = (key: string) => {
                        const item = localStorage.getItem(key);
                        return item ? JSON.parse(item) : undefined;
                    };

                    dataToUse = {
                        members: parse('members') || serverData.members,
                        rules: parse('rules') || serverData.rules,
                        warningRules: parse('warningRules') || serverData.warningRules,
                        transactions: parse('transactions') || serverData.transactions,
                        auditLogs: parse('auditLogs') || serverData.auditLogs,
                        archives: parse('archives') || serverData.archives,
                        users: parse('users') || serverData.users,
                        appeals: parse('appeals') || serverData.appeals,
                    };
                }

                // Migrasi data lama: pastikan SEMUA user punya adminId
                // - ADMIN tanpa adminId → self-reference (instansi baru)
                // - CONTRIBUTOR tanpa adminId → DEFAULT_ADMIN_ID (fallback)
                const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;
                const migratedUsers = (dataToUse.users || [])
                    .filter((u: User) => USERNAME_REGEX.test(u.username))
                    .map((u: User) => {
                        if (u.adminId) return u; // sudah punya, tidak perlu migrasi
                        if (u.role === 'ADMIN') return { ...u, adminId: u.id };
                        return { ...u, adminId: DEFAULT_ADMIN_ID };
                    });

                dataToUse.users = migratedUsers;

                // Migration: give old members a default birthDate & preserve local faceDescriptor if DB column is not yet migrated
                const localMembersList: Member[] = storedMembers ? JSON.parse(storedMembers) : [];
                const localFaceMap = new Map<string, number[]>();
                if (Array.isArray(localMembersList)) {
                    localMembersList.forEach(lm => {
                        if (lm && Array.isArray(lm.faceDescriptor) && lm.faceDescriptor.length > 0) {
                            localFaceMap.set(lm.id, lm.faceDescriptor);
                        }
                    });
                }

                const migratedMembers = (dataToUse.members || []).map((m: Member) => {
                    const withBirthDate = m.birthDate ? m : { ...m, birthDate: '2000-01-01' };
                    if (!withBirthDate.faceDescriptor && localFaceMap.has(withBirthDate.id)) {
                        return { ...withBirthDate, faceDescriptor: localFaceMap.get(withBirthDate.id) };
                    }
                    return withBirthDate;
                });
                dataToUse.members = migratedMembers;

                if (shoudMigrate) {
                    console.log('Pushing Migration Data to Server...');
                    // Push to server immediately
                    await fetch('/api/data', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(dataToUse),
                    });
                }

                setMembers(dataToUse.members || []);
                setRules(dataToUse.rules || []);
                setWarningRules(dataToUse.warningRules || []);
                setTransactions(dataToUse.transactions || []);
                setAuditLogs(dataToUse.auditLogs || []);
                setArchives(dataToUse.archives || []);
                setUsers(dataToUse.users);
                setAppeals(dataToUse.appeals || []);

                const storedAttRecords = localStorage.getItem('attendanceRecords');
                const storedAttSettings = localStorage.getItem('attendanceSettings');
                const serverAttRecords = dataToUse.attendanceRecords || [];
                const serverAttSettings = dataToUse.attendanceSettings || [];
                setAttendanceRecords(
                    serverAttRecords.length > 0
                        ? serverAttRecords
                        : (storedAttRecords ? JSON.parse(storedAttRecords) : [])
                );
                setAttendanceSettingsList(
                    serverAttSettings.length > 0
                        ? serverAttSettings
                        : (storedAttSettings ? JSON.parse(storedAttSettings) : [])
                );

                // Load User Session — ALWAYS re-validate against fresh server data
                // so any updated fields (e.g. adminId) are reflected correctly.
                if (storedCurrentUser) {
                    const parsed = JSON.parse(storedCurrentUser);
                    if (parsed && typeof parsed === 'object' && parsed.id) {
                        // Find the canonical, up-to-date version from the server list
                        const freshUser = (dataToUse.users || []).find((u: User) => u.id === parsed.id);
                        if (freshUser) {
                            setCurrentUser(freshUser);
                        } else {
                            // User no longer exists on server — clear stale session
                            localStorage.removeItem('currentUser');
                        }
                    }
                }

                setIsLoaded(true);
            } catch (error) {
                console.error('Failed to load store from API:', error);
            }
        };

        loadStore();
    }, []);

    const effectiveAdminId = currentUser?.role === 'ADMIN' ? currentUser.id : currentUser?.adminId;

    // Derived "Queries"
    const filteredMembers = members.filter(m => m.adminId === effectiveAdminId);
    const filteredRules = rules.filter(r => r.adminId === effectiveAdminId);
    const filteredWarningRules = warningRules.filter(r => r.adminId === effectiveAdminId);
    const filteredTransactions = transactions.filter(t => t.adminId === effectiveAdminId);
    const filteredAuditLogs = auditLogs.filter(l => l.adminId === effectiveAdminId);
    const filteredArchives = archives.filter(a => a.adminId === effectiveAdminId);
    // filteredUsers: the logged-in user sees only themselves + people whose adminId
    // points to the current effectiveAdminId. This prevents any cross-instance leakage
    // (e.g., Admin B must never see Admin A or Admin A's contributors).
    const filteredUsers = currentUser
        ? users.filter(u =>
            u.id === currentUser.id ||                        // diri sendiri
            u.adminId === effectiveAdminId                    // contributor/admin di instansi yg sama
        )
        : users;
    const filteredAppeals = appeals.filter(a => a.adminId === effectiveAdminId);
    const filteredAttendanceRecords = attendanceRecords.filter(r => r.adminId === effectiveAdminId);
    const currentAttendanceSettings: AttendanceSettings = attendanceSettingsList.find(s => s.adminId === effectiveAdminId) || {
        id: effectiveAdminId || DEFAULT_ADMIN_ID,
        adminId: effectiveAdminId || DEFAULT_ADMIN_ID,
        ...DEFAULT_ATTENDANCE_SETTINGS,
    };

    // Persistence Effect (Sync to Server)
    useEffect(() => {
        if (!isLoaded) return;

        // Persist Session Locally
        if (currentUser) {
            localStorage.setItem('currentUser', JSON.stringify(currentUser));
        } else {
            localStorage.removeItem('currentUser');
        }

        // Backup to LocalStorage
        localStorage.setItem('members', JSON.stringify(members));
        localStorage.setItem('users', JSON.stringify(users));
        localStorage.setItem('warningRules', JSON.stringify(warningRules));
        localStorage.setItem('auditLogs', JSON.stringify(auditLogs));
        localStorage.setItem('attendanceRecords', JSON.stringify(attendanceRecords));
        localStorage.setItem('attendanceSettings', JSON.stringify(attendanceSettingsList));

        // Persist Data Globally
        const saveData = async () => {
            try {
                // SANGAT PENTING: Kirim 'users' asli, bukan 'filteredUsers'
                const payload = {
                    members,
                    rules,
                    warningRules,
                    transactions,
                    auditLogs,
                    archives,
                    users, // Ini daftar lengkap semua user
                    appeals,
                    attendanceRecords,
                    attendanceSettings: attendanceSettingsList,
                };

                const res = await fetch('/api/data', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });

                if (!res.ok) {
                    const errBody = await res.json().catch(() => ({}));
                    console.error('Sync failed:', res.status, errBody.error || '');
                }
            } catch (err) {
                console.error('Failed to sync to server', err);
            }
        };

        const timeout = setTimeout(saveData, 1000);
        return () => clearTimeout(timeout);

    }, [members, rules, warningRules, transactions, auditLogs, archives, users, appeals, attendanceRecords, attendanceSettingsList, currentUser, isLoaded]);

    const generateId = (prefix: 'USR' | 'MEM' | 'RUL' | 'TX' | 'ACT' | 'ARC' | 'WRN' | 'APL', type?: 'ACH' | 'VIO'): string => {
        const date = new Date();
        const yyyymmdd = date.getFullYear().toString() +
            (date.getMonth() + 1).toString().padStart(2, '0') +
            date.getDate().toString().padStart(2, '0');

        let targetList: { id: string }[] = [];
        switch (prefix) {
            case 'USR': targetList = users; break;
            case 'MEM': targetList = members; break;
            case 'RUL': targetList = rules; break;
            case 'WRN': targetList = warningRules; break;
            case 'TX': targetList = transactions; break;
            case 'ACT': targetList = auditLogs; break;
            case 'ARC': targetList = archives; break;
            case 'APL': targetList = appeals; break;
        }

        const typeCode = type ? `${type}-` : '';
        const prefixWithDate = `${prefix}-${typeCode}${yyyymmdd}-`;
        const relevantIds = targetList
            .map(item => item.id)
            .filter(id => id.startsWith(prefixWithDate));

        let nextSeq = 1;
        if (relevantIds.length > 0) {
            const seqs = relevantIds.map(id => {
                const parts = id.split('-');
                const seqStr = parts[parts.length - 1];
                return parseInt(seqStr, 10);
            }).filter(s => !isNaN(s));
            if (seqs.length > 0) {
                nextSeq = Math.max(...seqs) + 1;
            }
        }

        return `${prefixWithDate}${nextSeq.toString().padStart(3, '0')}`;
    };

    const addMember = (member: Omit<Member, 'adminId'> & { adminId?: string }) => {
        const adminId = effectiveAdminId || DEFAULT_ADMIN_ID;
        setMembers(prev => [...prev, { ...member, adminId }]);
    };

    const addMembers = (newMembers: (Omit<Member, 'adminId'> & { adminId?: string })[]) => {
        const adminId = effectiveAdminId || DEFAULT_ADMIN_ID;
        const membersWithAdmin = newMembers.map(m => ({ ...m, adminId: m.adminId || adminId }));
        setMembers(prev => [...prev, ...membersWithAdmin]);
    };

    const updateMemberPoints = (id: string, points: number) => {
        setMembers(prev => prev.map(m =>
            m.id === id ? { ...m, totalPoints: m.totalPoints + points } : m
        ));
    };

    const deleteMember = (id: string) => {
        setMembers(prev => prev.filter(m => m.id !== id));
        setTransactions(prev => prev.filter(t => t.memberId !== id));
        setAuditLogs(prev => prev.filter(l => l.memberId !== id));
    };

    const deleteMembers = (ids: string[]) => {
        setMembers(prev => prev.filter(m => !ids.includes(m.id)));
        setTransactions(prev => prev.filter(t => !ids.includes(t.memberId)));
        setAuditLogs(prev => prev.filter(l => !ids.includes(l.memberId)));
    };

    const addRule = (rule: Omit<Rule, 'adminId'> & { adminId?: string }) => {
        const adminId = effectiveAdminId || DEFAULT_ADMIN_ID;
        setRules(prev => [...prev, { ...rule, adminId }]);
    };

    const addRules = (newRules: (Omit<Rule, 'adminId'> & { adminId?: string })[]) => {
        const adminId = effectiveAdminId || DEFAULT_ADMIN_ID;
        const rulesWithAdmin = newRules.map(r => ({ ...r, adminId: r.adminId || adminId }));
        setRules(prev => [...prev, ...rulesWithAdmin]);
    };

    const updateRule = (id: string, updates: Partial<Rule>) => {
        setRules(prev => prev.map(r => r.id === id ? { ...r, ...updates } : r));
    };

    const deleteRule = (id: string) => setRules(prev => prev.filter(r => r.id !== id));
    const deleteRules = (ids: string[]) => setRules(prev => prev.filter(r => !ids.includes(r.id)));

    const addWarningRule = (rule: Omit<WarningRule, 'adminId'> & { adminId?: string }) => {
        const adminId = effectiveAdminId || DEFAULT_ADMIN_ID;
        setWarningRules(prev => [...prev, { ...rule, adminId }]);
    };

    const updateWarningRule = (id: string, updates: Partial<WarningRule>) => {
        setWarningRules(prev => prev.map(r => r.id === id ? { ...r, ...updates } : r));
    };

    const deleteWarningRule = (id: string) => setWarningRules(prev => prev.filter(r => r.id !== id));

    const addTransaction = (transaction: Omit<Transaction, 'adminId'> & { adminId?: string }) => {
        const adminId = effectiveAdminId || DEFAULT_ADMIN_ID;
        const transactionWithAdmin = { ...transaction, adminId };
        setTransactions(prev => [transactionWithAdmin, ...prev]);
        updateMemberPoints(transaction.memberId, transaction.pointsSnapshot);

        const rule = rules.find(r => r.id === transaction.ruleId);

        const nextLogId = generateId('ACT', rule?.type === 'ACHIEVEMENT' ? 'ACH' : 'VIO');
        const log: AuditLog = {
            id: nextLogId,
            timestamp: transaction.timestamp,
            action: 'CREATE',
            memberId: transaction.memberId,
            contributorId: transaction.contributorId,
            details: rule ? rule.description : 'Unknown Rule',
            points: transaction.pointsSnapshot,
            adminId,
            evidence: transaction.evidence, // Include evidence in logs
            transactionId: transaction.id
        };
        setAuditLogs(prev => [log, ...prev]);
    };

    const deleteTransaction = (id: string, reason?: string) => {
        let transaction = transactions.find(t => t.id === id);

        // If not found by transaction ID, try finding via AuditLog transactionId
        if (!transaction) {
            const logEntry = auditLogs.find(l => l.id === id);
            if (logEntry && logEntry.transactionId) {
                transaction = transactions.find(t => t.id === logEntry.transactionId);
            }
        }

        if (!transaction) return;

        const pointValue = transaction.pointsSnapshot;
        updateMemberPoints(transaction.memberId, -pointValue);

        const nextLogId = generateId('ACT', pointValue > 0 ? 'VIO' : 'ACH');
        const log: AuditLog = {
            id: nextLogId,
            timestamp: new Date().toISOString(),
            action: 'DELETE',
            memberId: transaction.memberId,
            contributorId: currentUser ? currentUser.id : 'unknown',
            details: reason || `Deleted transaction: ${transaction.id}`,
            points: -pointValue,
            adminId: transaction.adminId,
            transactionId: transaction.id,
            // We usually don't need evidence for deletion log unless specifically asked
        };
        setAuditLogs(prev => [log, ...prev]);
        setTransactions(prev => prev.filter(t => t.id !== (transaction?.id || id)));
    };

    const addAuditLogs = (newLogs: AuditLog[]) => {
        const adminId = effectiveAdminId || DEFAULT_ADMIN_ID;
        const logsWithAdmin = newLogs.map(l => ({ ...l, adminId: l.adminId || adminId }));
        setAuditLogs(prev => [...logsWithAdmin, ...prev]);
    };

    const createArchive = (title: string) => {
        const id = generateId('ARC');
        const timestamp = new Date().toISOString();
        const snapshotsWithAdmin = members.map(m => {
            const memberLogs = auditLogs.filter(log => log.memberId === m.id);
            return {
                id: m.id,
                name: m.name,
                division: m.division,
                points: m.totalPoints,
                history: memberLogs.map(log => {
                    const contributor = users.find(u => u.id === log.contributorId);
                    return {
                        timestamp: log.timestamp,
                        details: log.details,
                        points: log.points,
                        contributorId: log.contributorId,
                        contributorName: contributor?.name || log.contributorId,
                        action: log.action
                    };
                })
            };
        });

        const adminId = effectiveAdminId || DEFAULT_ADMIN_ID;
        setArchives(prev => [{ id, title, timestamp, memberSnapshots: snapshotsWithAdmin, adminId }, ...prev]);
    };

    const deleteArchive = (id: string) => {
        setArchives(prev => prev.filter(a => a.id !== id));
    };

    const registerUser = (user: User) => {
        const newUser = { ...user };
        if (currentUser?.role === 'ADMIN') {
            newUser.adminId = currentUser.id;
        } else if (!newUser.adminId) {
            // Jika user baru adalah ADMIN (dari landing page), maka jadikan ID-nya sebagai adminId-nya sendiri
            // sehingga membentuk "instansi" baru yang terisolasi.
            if (newUser.role === 'ADMIN') {
                newUser.adminId = newUser.id;
            } else {
                newUser.adminId = DEFAULT_ADMIN_ID;
            }
        }
        setUsers(prev => [...prev, newUser]);
    };

    const registerUsers = (newUsers: User[]) => {
        const adminId = currentUser?.role === 'ADMIN' ? currentUser.id : DEFAULT_ADMIN_ID;
        const usersWithAdmin = newUsers.map(u => ({ ...u, adminId: u.adminId || adminId }));
        setUsers(prev => [...prev, ...usersWithAdmin]);
    };

    const updateUser = (id: string, updates: Partial<User>) => {
        setUsers(prev => prev.map(u => u.id === id ? { ...u, ...updates } : u));
        if (currentUser?.id === id) {
            setCurrentUser(prev => prev ? { ...prev, ...updates } : null);
        }
    };

    const deleteUser = (id: string) => {
        setUsers(prev => prev.filter(u => u.id !== id));
    };

    const updateMembers = (ids: string[], updates: Partial<Member>) => {
        setMembers(prev => prev.map(m => ids.includes(m.id) ? { ...m, ...updates } : m));
    };

    const addAppeal = (appeal: Omit<Appeal, 'id' | 'status' | 'timestamp'>) => {
        const id = generateId('APL');
        const timestamp = new Date().toISOString();
        const newAppeal: Appeal = { ...appeal, id, status: 'PENDING', timestamp };
        setAppeals(prev => [newAppeal, ...prev]);
    };

    const updateAppealStatus = (id: string, status: AppealStatus, reason?: string) => {
        const appeal = appeals.find(a => a.id === id);
        if (appeal && status === 'REJECTED' && appeal.status !== 'REJECTED') {
            const nextLogId = generateId('ACT', 'VIO');
            const log: AuditLog = {
                id: nextLogId,
                timestamp: new Date().toISOString(),
                action: 'UPDATE',
                memberId: appeal.memberId,
                contributorId: currentUser ? currentUser.id : 'unknown',
                details: reason || 'Appeal Rejected',
                points: 0,
                adminId: appeal.adminId,
                transactionId: appeal.transactionId
            };
            setAuditLogs(prev => [log, ...prev]);
        }
        setAppeals(prev => prev.map(a => a.id === id ? { ...a, status } : a));
    };

    const deleteAppeal = (id: string) => {
        setAppeals(prev => prev.filter(a => a.id !== id));
    };

    const lookupMemberPublic = (id: string, birthDate: string): Member | null => {
        const searchId = id.trim().toLowerCase();
        const searchDate = birthDate.trim();
        return members.find(m =>
            m.id.toLowerCase() === searchId &&
            m.birthDate === searchDate
        ) || null;
    };

    const lookupUser = (id: string): User | undefined => {
        return users.find(u => u.id === id);
    };

    const lookupLogsPublic = (memberId: string): AuditLog[] => {
        return auditLogs.filter(l => l.memberId === memberId);
    };

    const lookupAppealsPublic = (memberId: string): Appeal[] => {
        return appeals.filter(a => a.memberId === memberId);
    };

    const lookupRulesPublic = (adminId: string): Rule[] => {
        return rules.filter(r => r.adminId === adminId);
    };

    const upsertAttendanceRecord = (record: Omit<AttendanceRecord, 'adminId'> & { adminId?: string }) => {
        const adminId = record.adminId || effectiveAdminId || DEFAULT_ADMIN_ID;
        const fullRecord: AttendanceRecord = { ...record, adminId };
        setAttendanceRecords(prev => {
            const idx = prev.findIndex(r => r.id === fullRecord.id);
            if (idx >= 0) {
                const next = [...prev];
                next[idx] = { ...prev[idx], ...fullRecord };
                return next;
            }
            return [fullRecord, ...prev];
        });
    };

    const deleteAttendanceRecord = (id: string) => {
        setAttendanceRecords(prev => prev.filter(r => r.id !== id));
    };

    const saveAttendanceSettings = (updates: Partial<AttendanceSettings>) => {
        const adminId = effectiveAdminId || DEFAULT_ADMIN_ID;
        setAttendanceSettingsList(prev => {
            const existing = prev.find(s => s.adminId === adminId);
            if (existing) {
                return prev.map(s => s.adminId === adminId ? { ...s, ...updates } : s);
            }
            return [...prev, {
                id: adminId,
                adminId,
                ...DEFAULT_ATTENDANCE_SETTINGS,
                ...updates,
            }];
        });
    };

    // Login function that validates against the FULL (unfiltered) user list
    const loginUser = (username: string, password: string): { success: boolean; error?: string; user?: User } => {
        if (!isLoaded) {
            return { success: false, error: 'DATA_NOT_LOADED' };
        }

        const normalizedUsername = username.trim().toLowerCase();
        // Search in the FULL users array, not the filtered one
        const user = users.find(u => u.username.toLowerCase() === normalizedUsername);

        if (user && user.password === password) {
            setCurrentUser(user);
            return { success: true, user };
        }

        return { success: false, error: 'INVALID_CREDENTIALS' };
    };

    return (
        <StoreContext.Provider value={{
            members: filteredMembers,
            rules: filteredRules,
            warningRules: filteredWarningRules,
            transactions: filteredTransactions,
            auditLogs: filteredAuditLogs,
            archives: filteredArchives,
            users: filteredUsers,
            appeals: filteredAppeals,
            attendanceRecords: filteredAttendanceRecords,
            attendanceSettings: currentAttendanceSettings,
            currentUser,
            isLoaded,
            setCurrentUser,
            loginUser,
            addMember, addMembers, updateMemberPoints, deleteMember, deleteMembers,
            addRule,
            addRules,
            updateRule,
            deleteRule, deleteRules, addWarningRule, updateWarningRule, deleteWarningRule,
            addTransaction, deleteTransaction,
            addAuditLogs, createArchive, deleteArchive,
            registerUser, registerUsers, updateUser, deleteUser, addAppeal, updateAppealStatus, deleteAppeal, updateMembers, generateId,
            lookupMemberPublic, lookupUser, lookupLogsPublic, lookupAppealsPublic, lookupRulesPublic,
            upsertAttendanceRecord, deleteAttendanceRecord, saveAttendanceSettings
        }}>
            {children}
        </StoreContext.Provider>
    );
};

export const useStore = () => {
    const context = useContext(StoreContext);
    if (context === undefined) {
        throw new Error('useStore must be used within a StoreProvider');
    }
    return context;
};
