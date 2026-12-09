'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { INITIAL_MEMBERS, INITIAL_RULES, INITIAL_USERS, INITIAL_WARNING_RULES, DEFAULT_ATTENDANCE_SETTINGS, Member, Rule, Transaction, User, AuditLog, Archive, ArchiveMember, WarningRule, Appeal, AppealStatus, AttendanceRecord, AttendanceSettings } from '@/lib/store';

/* eslint-disable react-hooks/set-state-in-effect */

export type SyncStatus = 'idle' | 'saving' | 'saved' | 'error';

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
    syncStatus: SyncStatus;
    syncError: string | null;
    retrySync: () => void;
    setCurrentUser: (user: User | null) => void;
    loginUser: (username: string, password: string) => Promise<{ success: boolean; error?: string; user?: User }>;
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
    recordKioskAttendance: (params: {
        memberId: string;
        scanMode: 'AUTO' | 'CHECK_IN' | 'CHECK_OUT';
        evidence?: string;
        timeZone?: string;
    }) => Promise<{
        success: boolean;
        alreadyDone?: boolean;
        tooEarlyForAutoCheckout?: boolean;
        waitLeftMinutes?: number;
        actionType?: 'CHECK_IN' | 'CHECK_OUT';
        record?: AttendanceRecord;
        appliedRuleId?: string;
        error?: string;
    }>;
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
    const [currentUser, setCurrentUserState] = useState<User | null>(null);
    const [isLoaded, setIsLoaded] = useState(false);
    const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
    const [syncError, setSyncError] = useState<string | null>(null);

    const hydratedSnapshotRef = useRef<string | null>(null);
    const savedResetTimerRef = useRef<number | null>(null);

    const hydrateFromServerData = (serverData: {
        members: Member[];
        rules: Rule[];
        warningRules: WarningRule[];
        transactions: Transaction[];
        auditLogs: AuditLog[];
        archives: Archive[];
        users: User[];
        appeals: Appeal[];
        attendanceRecords?: AttendanceRecord[];
        attendanceSettings?: AttendanceSettings[];
    }) => {
        const storedMembers = localStorage.getItem('members');
        const localFaceMap = new Map<string, number[]>();
        try {
            const localMembersList: Member[] = storedMembers ? JSON.parse(storedMembers) : [];
            if (Array.isArray(localMembersList)) {
                localMembersList.forEach(lm => {
                    if (lm && Array.isArray(lm.faceDescriptor) && lm.faceDescriptor.length > 0) {
                        localFaceMap.set(lm.id, lm.faceDescriptor);
                    }
                });
            }
        } catch {
            // ignore corrupt local backup
        }

        const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;
        const migratedUsers = (serverData.users || [])
            .filter((u: User) => USERNAME_REGEX.test(u.username))
            .map((u: User) => {
                if (u.adminId) return u;
                if (u.role === 'ADMIN') return { ...u, adminId: u.id };
                return { ...u, adminId: DEFAULT_ADMIN_ID };
            });

        const migratedMembers = (serverData.members || []).map((m: Member) => {
            const withBirthDate = m.birthDate ? m : { ...m, birthDate: '2000-01-01' };
            if (!withBirthDate.faceDescriptor && localFaceMap.has(withBirthDate.id)) {
                return { ...withBirthDate, faceDescriptor: localFaceMap.get(withBirthDate.id) };
            }
            return withBirthDate;
        });

        setMembers(migratedMembers);
        setRules(serverData.rules || []);
        setWarningRules(serverData.warningRules || []);
        setTransactions(serverData.transactions || []);
        setAuditLogs(serverData.auditLogs || []);
        setArchives(serverData.archives || []);
        setUsers(migratedUsers);
        setAppeals(serverData.appeals || []);
        setAttendanceRecords(serverData.attendanceRecords || []);
        setAttendanceSettingsList(serverData.attendanceSettings || []);

        hydratedSnapshotRef.current = JSON.stringify({
            members: migratedMembers,
            rules: serverData.rules || [],
            warningRules: serverData.warningRules || [],
            transactions: serverData.transactions || [],
            auditLogs: serverData.auditLogs || [],
            archives: serverData.archives || [],
            users: migratedUsers,
            appeals: serverData.appeals || [],
            attendanceSettings: serverData.attendanceSettings || [],
        });

        return migratedUsers;
    };

    // Load from Server (API) on mount only when a session exists
    useEffect(() => {
        const loadStore = async () => {
            try {
                const storedCurrentUser = localStorage.getItem('currentUser');
                if (!storedCurrentUser) {
                    setIsLoaded(true);
                    return;
                }

                const response = await fetch('/api/data');
                if (response.status === 401) {
                    localStorage.removeItem('currentUser');
                    setCurrentUserState(null);
                    setIsLoaded(true);
                    return;
                }
                if (!response.ok) throw new Error('Failed to fetch data');

                const serverData: {
                    members: Member[], rules: Rule[], warningRules: WarningRule[],
                    transactions: Transaction[], auditLogs: AuditLog[], archives: Archive[], users: User[], appeals: Appeal[],
                    attendanceRecords?: AttendanceRecord[], attendanceSettings?: AttendanceSettings[]
                } = await response.json();

                const freshUsers = hydrateFromServerData(serverData);

                try {
                    const parsed = JSON.parse(storedCurrentUser);
                    if (parsed && typeof parsed === 'object' && parsed.id) {
                        const freshUser = freshUsers.find((u: User) => u.id === parsed.id);
                        if (freshUser) {
                            setCurrentUserState(freshUser);
                        } else {
                            localStorage.removeItem('currentUser');
                        }
                    }
                } catch {
                    localStorage.removeItem('currentUser');
                }

                setIsLoaded(true);
            } catch (error) {
                console.error('Failed to load store from API:', error);
                setIsLoaded(true);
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

    const markSyncSuccess = useCallback(() => {
        if (savedResetTimerRef.current !== null) {
            window.clearTimeout(savedResetTimerRef.current);
        }
        setSyncStatus('saved');
        setSyncError(null);
        savedResetTimerRef.current = window.setTimeout(() => {
            setSyncStatus('idle');
            savedResetTimerRef.current = null;
        }, 2500);
    }, []);

    const markSyncError = useCallback((message: string) => {
        if (savedResetTimerRef.current !== null) {
            window.clearTimeout(savedResetTimerRef.current);
            savedResetTimerRef.current = null;
        }
        setSyncStatus('error');
        setSyncError(message);
    }, []);

    const syncStoreToServer = useCallback(async () => {
        if (!currentUser) return;
        setSyncStatus('saving');
        setSyncError(null);
        try {
            const payload = {
                members,
                rules,
                warningRules,
                transactions,
                auditLogs,
                archives,
                users,
                appeals,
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
                markSyncError(errBody.error || 'Gagal menyimpan ke server');
                return;
            }
            markSyncSuccess();
        } catch (err) {
            console.error('Failed to sync to server', err);
            markSyncError('Koneksi terputus saat menyimpan');
        }
    }, [members, rules, warningRules, transactions, auditLogs, archives, users, appeals, attendanceSettingsList, currentUser, markSyncError, markSyncSuccess]);

    const retrySync = useCallback(() => {
        void syncStoreToServer();
    }, [syncStoreToServer]);

    // Persistence Effect (Sync to Server only when authenticated; attendanceRecords syncs atomically via /api/attendance)
    useEffect(() => {
        if (!isLoaded || !currentUser) return;

        try {
            localStorage.setItem('currentUser', JSON.stringify(currentUser));
            localStorage.setItem('members', JSON.stringify(members));
            localStorage.setItem('attendanceSettings', JSON.stringify(attendanceSettingsList));
        } catch {
            // ignore localStorage quota limits
        }

        const currentSnapshot = JSON.stringify({
            members,
            rules,
            warningRules,
            transactions,
            auditLogs,
            archives,
            users,
            appeals,
            attendanceSettings: attendanceSettingsList,
        });

        if (hydratedSnapshotRef.current === currentSnapshot) {
            return;
        }
        hydratedSnapshotRef.current = null;

        setSyncStatus('saving');
        const timeout = setTimeout(() => {
            void syncStoreToServer();
        }, 1000);
        return () => clearTimeout(timeout);

    }, [members, rules, warningRules, transactions, auditLogs, archives, users, appeals, attendanceSettingsList, currentUser, isLoaded, syncStoreToServer]);

    // Warn before closing/reloading tab while unsaved changes are pending or failed
    useEffect(() => {
        if (syncStatus !== 'saving' && syncStatus !== 'error') return;
        const handleBeforeUnload = (e: BeforeUnloadEvent) => {
            e.preventDefault();
            e.returnValue = '';
        };
        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, [syncStatus]);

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
        setAttendanceRecords(prev => prev.filter(r => r.memberId !== id));
    };

    const deleteMembers = (ids: string[]) => {
        setMembers(prev => prev.filter(m => !ids.includes(m.id)));
        setTransactions(prev => prev.filter(t => !ids.includes(t.memberId)));
        setAuditLogs(prev => prev.filter(l => !ids.includes(l.memberId)));
        setAttendanceRecords(prev => prev.filter(r => !ids.includes(r.memberId)));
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
            setCurrentUserState(prev => prev ? { ...prev, ...updates } : null);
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

    const handleSetCurrentUser = (user: User | null) => {
        if (!user) {
            setCurrentUserState(null);
            localStorage.removeItem('currentUser');
            setMembers([]);
            setRules([]);
            setWarningRules([]);
            setTransactions([]);
            setAuditLogs([]);
            setArchives([]);
            setUsers([]);
            setAppeals([]);
            setAttendanceRecords([]);
            setAttendanceSettingsList([]);
            fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
            return;
        }
        try {
            localStorage.setItem('currentUser', JSON.stringify(user));
        } catch {
            // ignore storage errors
        }
        setCurrentUserState(user);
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
        setSyncStatus('saving');
        fetch('/api/attendance', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mode: 'MANUAL', record: fullRecord }),
        })
            .then(res => {
                if (res.ok) markSyncSuccess();
                else markSyncError('Gagal menyimpan presensi');
            })
            .catch(err => {
                console.error('Failed to upsert attendance record:', err);
                markSyncError('Koneksi terputus saat menyimpan presensi');
            });
    };

    const recordKioskAttendance = async (params: {
        memberId: string;
        scanMode: 'AUTO' | 'CHECK_IN' | 'CHECK_OUT';
        evidence?: string;
        timeZone?: string;
    }) => {
        setSyncStatus('saving');
        try {
            const timeZone = params.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Jakarta';
            const res = await fetch('/api/attendance', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    mode: 'KIOSK_SCAN',
                    memberId: params.memberId,
                    scanMode: params.scanMode,
                    evidence: params.evidence,
                    timeZone,
                    clientSettings: currentAttendanceSettings,
                }),
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
                markSyncError(data.error || 'Gagal menyimpan presensi');
                return { success: false, error: data.error || 'Gagal menyimpan presensi' };
            }
            if (data.record) {
                const savedRec: AttendanceRecord = data.record;
                setAttendanceRecords(prev => {
                    const idx = prev.findIndex(r => r.id === savedRec.id);
                    if (idx >= 0) {
                        const next = [...prev];
                        next[idx] = savedRec;
                        return next;
                    }
                    return [savedRec, ...prev];
                });
            }
            markSyncSuccess();
            return data;
        } catch {
            markSyncError('Koneksi bermasalah saat menyimpan presensi');
            return { success: false, error: 'Koneksi bermasalah saat menyimpan presensi' };
        }
    };

    const deleteAttendanceRecord = (id: string) => {
        setAttendanceRecords(prev => prev.filter(r => r.id !== id));
        setSyncStatus('saving');
        fetch(`/api/attendance?id=${encodeURIComponent(id)}`, {
            method: 'DELETE',
        })
            .then(res => {
                if (res.ok) markSyncSuccess();
                else markSyncError('Gagal menghapus presensi');
            })
            .catch(err => {
                console.error('Failed to delete attendance record:', err);
                markSyncError('Koneksi terputus saat menghapus presensi');
            });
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

    const loginUser = async (username: string, password: string): Promise<{ success: boolean; error?: string; user?: User }> => {
        try {
            const res = await fetch('/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password }),
            });
            const data = await res.json();
            if (!res.ok || !data.success || !data.user) {
                return { success: false, error: data.error || 'INVALID_CREDENTIALS' };
            }

            const storeRes = await fetch('/api/data');
            if (storeRes.ok) {
                const serverData = await storeRes.json();
                hydrateFromServerData(serverData);
            }

            try {
                localStorage.setItem('currentUser', JSON.stringify(data.user));
            } catch {
                // ignore quota issues
            }
            setCurrentUserState(data.user);
            setIsLoaded(true);
            return { success: true, user: data.user };
        } catch {
            return { success: false, error: 'NETWORK_ERROR' };
        }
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
            syncStatus,
            syncError,
            retrySync,
            setCurrentUser: handleSetCurrentUser,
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
            upsertAttendanceRecord, recordKioskAttendance, deleteAttendanceRecord, saveAttendanceSettings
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
