import { NextResponse } from 'next/server';
import { getStoreData, saveStoreData } from '@/lib/server/db';
import { User } from '@/lib/store';

const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;

export async function POST(req: Request) {
    try {
        const { name, username, email, password } = await req.json();
        if (typeof name !== 'string' || !name.trim() || typeof username !== 'string' || typeof password !== 'string') {
            return NextResponse.json({ error: 'Invalid registration data' }, { status: 400 });
        }

        const normalizedUsername = username.trim().toLowerCase();
        if (!USERNAME_REGEX.test(normalizedUsername)) {
            return NextResponse.json({ error: 'INVALID_USERNAME' }, { status: 400 });
        }

        const currentData = await getStoreData();
        if (currentData.users.some((u) => u.username.toLowerCase() === normalizedUsername)) {
            return NextResponse.json({ error: 'USERNAME_TAKEN' }, { status: 409 });
        }

        const date = new Date();
        const yyyymmdd =
            date.getFullYear().toString() +
            (date.getMonth() + 1).toString().padStart(2, '0') +
            date.getDate().toString().padStart(2, '0');
        const prefix = `USR-${yyyymmdd}-`;
        const seqs = currentData.users
            .map((u) => u.id)
            .filter((id) => id.startsWith(prefix))
            .map((id) => parseInt(id.split('-').pop() || '0', 10))
            .filter((n) => !Number.isNaN(n));
        const nextSeq = seqs.length > 0 ? Math.max(...seqs) + 1 : 1;
        const newId = `${prefix}${nextSeq.toString().padStart(3, '0')}`;

        const newUser: User = {
            id: newId,
            name: name.trim(),
            username: normalizedUsername,
            email: typeof email === 'string' ? email.trim() : undefined,
            password,
            role: 'ADMIN',
            adminId: newId,
        };

        await saveStoreData(
            {
                ...currentData,
                users: [...currentData.users, newUser],
            },
            newId
        );

        return NextResponse.json({ success: true, user: newUser });
    } catch (err) {
        console.error('Register API error:', err);
        return NextResponse.json({ error: 'Registration failed' }, { status: 500 });
    }
}
