import { createClient } from '@supabase/supabase-js';
import {
    Member, Rule, WarningRule, Transaction, AuditLog, Archive, User, Appeal,
    AttendanceRecord, AttendanceSettings,
    INITIAL_MEMBERS, INITIAL_RULES, INITIAL_USERS, INITIAL_WARNING_RULES
} from '@/lib/store';

// Initialize Supabase Client (Admin/Server Context)
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

// Fallback to memory/file if no keys (prevents crash during setup)
const isSupabaseConfigured = !!supabaseUrl && !!supabaseKey;

const supabase = isSupabaseConfigured
    ? createClient(supabaseUrl, supabaseKey)
    : null;

export interface StoreData {
    members: Member[];
    rules: Rule[];
    warningRules: WarningRule[];
    transactions: Transaction[];
    auditLogs: AuditLog[];
    archives: Archive[];
    users: User[];
    appeals: Appeal[];
    attendanceRecords: AttendanceRecord[];
    attendanceSettings: AttendanceSettings[];
}

const DEFAULT_DATA: StoreData = {
    members: INITIAL_MEMBERS,
    rules: INITIAL_RULES,
    warningRules: INITIAL_WARNING_RULES,
    transactions: [],
    auditLogs: [],
    archives: [],
    users: INITIAL_USERS,
    appeals: [],
    attendanceRecords: [],
    attendanceSettings: [],
};

export const getStoreData = async (): Promise<StoreData> => {
    if (!supabase) {
        console.warn('Supabase not configured. Returning default data.');
        return DEFAULT_DATA;
    }

    try {
        const [
            membersRes,
            rulesRes,
            warningRulesRes,
            transactionsRes,
            auditLogsRes,
            archivesRes,
            usersRes,
            appealsRes,
            attendanceRecordsRes,
            attendanceSettingsRes
        ] = await Promise.all([
            supabase.from('members').select('*'),
            supabase.from('rules').select('*'),
            supabase.from('warningRules').select('*'),
            supabase.from('transactions').select('*'),
            supabase.from('auditLogs').select('*'),
            supabase.from('archives').select('*'),
            supabase.from('users').select('*'),
            supabase.from('appeals').select('*'),
            supabase.from('attendanceRecords').select('*'),
            supabase.from('attendanceSettings').select('*')
        ]);

        const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;
        const fetchedUsers = usersRes.data || [];
        const validUsers = fetchedUsers.filter((u: any) => USERNAME_REGEX.test(u.username));
        const invalidUsers = fetchedUsers.filter((u: any) => !USERNAME_REGEX.test(u.username));

        if (invalidUsers.length > 0 && supabase) {
            console.log(`Deleting ${invalidUsers.length} invalid users...`);
            await Promise.all(invalidUsers.map((u: any) => supabase!.from('users').delete().eq('id', u.id)));
        }

        return {
            members: (membersRes.data || []).map((m: any) => ({
                ...m,
                faceDescriptor: typeof m.faceDescriptor === 'string'
                    ? JSON.parse(m.faceDescriptor)
                    : (m.faceDescriptor ?? undefined)
            })),
            rules: rulesRes.data || [],
            warningRules: warningRulesRes.data || [],
            transactions: transactionsRes.data || [],
            auditLogs: auditLogsRes.data || [],
            archives: (archivesRes.data || []).map((a: any) => ({
                ...a,
                memberSnapshots: typeof a.memberSnapshots === 'string'
                    ? JSON.parse(a.memberSnapshots)
                    : a.memberSnapshots
            })),
            users: validUsers,
            appeals: appealsRes.data || [],
            attendanceRecords: attendanceRecordsRes.error ? [] : (attendanceRecordsRes.data || []),
            attendanceSettings: attendanceSettingsRes.error ? [] : (attendanceSettingsRes.data || []),
        };
    } catch (error) {
        console.error('Error fetching data from Supabase:', error);
        return DEFAULT_DATA;
    }
};

export const saveStoreData = async (data: StoreData): Promise<{ faceColumnMissing?: boolean; attendanceTablesMissing?: boolean }> => {
    if (!supabase) return {};

    try {
        let faceColumnMissing = false;
        let attendanceTablesMissing = false;
        const normalizedMembers = data.members.map(m => ({
            ...m,
            faceDescriptor: m.faceDescriptor ?? null
        }));

        let membersResult = await supabase.from('members').upsert(normalizedMembers);
        if (membersResult.error && membersResult.error.message.toLowerCase().includes('facedescriptor')) {
            // Column not yet added in Supabase; strip faceDescriptor so other member updates still succeed
            faceColumnMissing = true;
            const strippedMembers = data.members.map(({ faceDescriptor: _fd, ...rest }) => rest);
            membersResult = await supabase.from('members').upsert(strippedMembers);
        }

        const results = await Promise.all([
            Promise.resolve(membersResult),
            supabase.from('rules').upsert(data.rules),
            supabase.from('warningRules').upsert(data.warningRules),
            supabase.from('transactions').upsert(data.transactions),
            supabase.from('auditLogs').upsert(data.auditLogs),
            supabase.from('archives').upsert(data.archives.map(a => ({
                ...a,
                memberSnapshots: a.memberSnapshots
            }))),
            supabase.from('users').upsert(data.users),
            supabase.from('appeals').upsert(data.appeals)
        ]);

        for (let i = 0; i < results.length; i++) {
            const { error } = results[i];
            if (error) {
                console.error(`Supabase upsert failed at index ${i}:`, error);
                throw new Error(`Database save error: ${error.message}`);
            }
        }

        // Sync attendance tables safely (do not fail core sync if tables aren't migrated yet)
        if (data.attendanceRecords.length > 0) {
            const attRes = await supabase.from('attendanceRecords').upsert(data.attendanceRecords);
            if (attRes.error) {
                attendanceTablesMissing = true;
                console.warn('attendanceRecords upsert skipped:', attRes.error.message);
            }
        }
        if (data.attendanceSettings.length > 0) {
            const setRes = await supabase.from('attendanceSettings').upsert(data.attendanceSettings);
            if (setRes.error) {
                attendanceTablesMissing = true;
                console.warn('attendanceSettings upsert skipped:', setRes.error.message);
            }
        }

        const deleteMissing = async (table: string, items: any[]) => {
            const currentIds = items.map(x => x.id);
            const { data: existingData, error } = await supabase!.from(table).select('id');
            if (error) {
                console.error(`Select existing IDs failed for ${table}:`, error);
                throw new Error(`Database select error: ${error.message}`);
            }
            if (!existingData) return;

            const existingIds = existingData.map(d => d.id);
            const missingIds = existingIds.filter(id => !currentIds.includes(id));

            if (missingIds.length > 0) {
                const chunkSize = 100;
                for (let i = 0; i < missingIds.length; i += chunkSize) {
                    const chunk = missingIds.slice(i, i + chunkSize);
                    const { error: delError } = await supabase!.from(table).delete().in('id', chunk);
                    if (delError) {
                        console.error(`Delete missing failed for ${table}:`, delError);
                        throw new Error(`Database delete error: ${delError.message}`);
                    }
                }
            }
        };

        await Promise.all([
            deleteMissing('members', data.members),
            deleteMissing('rules', data.rules),
            deleteMissing('warningRules', data.warningRules),
            deleteMissing('transactions', data.transactions),
            deleteMissing('auditLogs', data.auditLogs),
            deleteMissing('archives', data.archives),
            deleteMissing('users', data.users),
            deleteMissing('appeals', data.appeals)
        ]);

        if (!attendanceTablesMissing) {
            await Promise.all([
                deleteMissing('attendanceRecords', data.attendanceRecords).catch(() => { attendanceTablesMissing = true; }),
                deleteMissing('attendanceSettings', data.attendanceSettings).catch(() => { attendanceTablesMissing = true; }),
            ]);
        }

        return { faceColumnMissing, attendanceTablesMissing };
    } catch (error) {
        console.error('Error saving data to Supabase:', error);
        throw error;
    }
};
