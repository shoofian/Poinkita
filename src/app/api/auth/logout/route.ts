import { NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/server/session';

export async function POST() {
    const res = NextResponse.json({ success: true });
    res.cookies.set(SESSION_COOKIE_NAME, '', {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 0,
    });
    return res;
}
