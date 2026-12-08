import { NextResponse } from 'next/server';
import { getStoreData } from '@/lib/server/db';
import { createSessionToken, SESSION_COOKIE_NAME } from '@/lib/server/session';

export async function POST(req: Request) {
    try {
        const { username, password, biometricId } = await req.json();
        const data = await getStoreData();

        let user;
        if (typeof biometricId === 'string' && biometricId.length > 0) {
            user = data.users.find((u) => u.biometricEnabled && u.biometricId === biometricId);
            if (!user) {
                return NextResponse.json({ error: 'BIOMETRIC_NOT_SET' }, { status: 401 });
            }
        } else {
            if (typeof username !== 'string' || typeof password !== 'string') {
                return NextResponse.json({ error: 'Invalid credentials' }, { status: 400 });
            }
            const normalized = username.trim().toLowerCase();
            user = data.users.find((u) => u.username.toLowerCase() === normalized);
            if (!user || user.password !== password) {
                return NextResponse.json({ error: 'INVALID_CREDENTIALS' }, { status: 401 });
            }
        }

        const adminId = user.role === 'ADMIN' ? user.id : (user.adminId || user.id);
        const token = createSessionToken({
            userId: user.id,
            role: user.role,
            adminId,
        });

        const res = NextResponse.json({
            success: true,
            user: { ...user, adminId },
        });
        res.cookies.set(SESSION_COOKIE_NAME, token, {
            httpOnly: true,
            sameSite: 'lax',
            path: '/',
            secure: process.env.NODE_ENV === 'production',
            maxAge: 7 * 24 * 60 * 60,
        });
        return res;
    } catch (err) {
        console.error('Login API error:', err);
        return NextResponse.json({ error: 'Login failed' }, { status: 500 });
    }
}
